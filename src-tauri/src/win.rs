//! Windows işlevleri: geri dönüşüm kutusu, pano, dosya pencereleri, ses çalma, yönetici olarak başlatma.
//! PowerShell kullanılmaz: her açılışı 1–3 sn sürer ve betiğe yazılan dosya adı komut olarak çalışabilir.

use std::path::Path;
use windows::Win32::Foundation::{GlobalFree, HANDLE, HWND};
use windows::Win32::System::Com::*;
use windows::Win32::UI::Shell::*;
use windows::core::{HSTRING, PCWSTR};

/// Kabuk nesneleri tek iş parçacıklı COM ister; çağıranın iş parçacığı başka türde açılmış olabilir.
fn on_sta<T: Send>(work: impl FnOnce() -> windows::core::Result<T> + Send) -> Result<T, String> {
    let run = || unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE).ok()?;
        let result = work();
        CoUninitialize();
        result
    };
    std::thread::scope(|s| s.spawn(run).join())
        .map_err(|_| "Windows işlemi yarıda kaldı.".to_string())?
        .map_err(|e| e.message())
}

/// Kabuk yalnızca ters bölüyle yazılmış tam yolu kabul eder.
fn shell_path(path: &str) -> HSTRING {
    HSTRING::from(path.replace('/', "\\"))
}

/// Dosyayı Geri Dönüşüm Kutusu'na taşır.
pub fn recycle(path: &str) -> Result<(), String> {
    let path = shell_path(path);
    on_sta(|| unsafe {
        let operation: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)?;
        operation.SetOperationFlags(FOF_ALLOWUNDO | FOF_NO_UI | FOFX_RECYCLEONDELETE | FOFX_EARLYFAILURE)?;
        let item: IShellItem = SHCreateItemFromParsingName(&path, None)?;
        operation.DeleteItem(&item, None)?;
        operation.PerformOperations()
    })
}

pub fn copy_text(text: &str) -> Result<(), String> {
    const CF_UNICODETEXT: u32 = 13;
    let bytes: Vec<u8> = text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
    set_clipboard(CF_UNICODETEXT, &bytes)
}

/// Dosyayı panoya koyar (Discord'a / Gezgin'e yapıştırılabilir).
pub fn copy_file(path: &str) -> Result<(), String> {
    const CF_HDROP: u32 = 15;
    if !Path::new(path).is_file() {
        return Err("Dosya bulunamadı.".into());
    }
    // DROPFILES: yolların başladığı yer (20), konum (x, y), pencere dışı bayrağı, geniş karakter bayrağı.
    let mut bytes: Vec<u8> = [20u32, 0, 0, 0, 1].into_iter().flat_map(u32::to_le_bytes).collect();
    bytes.extend(path.replace('/', "\\").encode_utf16().chain([0, 0]).flat_map(u16::to_le_bytes));
    set_clipboard(CF_HDROP, &bytes)
}

fn set_clipboard(format: u32, bytes: &[u8]) -> Result<(), String> {
    use windows::Win32::System::DataExchange::*;
    use windows::Win32::System::Memory::*;
    let fail = |e: windows::core::Error| format!("Panoya kopyalanamadı: {}", e.message());
    // Pano o an başka bir programda açık olabilir; kısa süre beklenir.
    let mut tries = 0;
    while let Err(e) = unsafe { OpenClipboard(None) } {
        tries += 1;
        if tries == 20 {
            return Err(fail(e));
        }
        std::thread::sleep(std::time::Duration::from_millis(25));
    }
    let result = unsafe {
        GlobalAlloc(GMEM_MOVEABLE, bytes.len()).and_then(|memory| {
            let target = GlobalLock(memory) as *mut u8;
            if target.is_null() {
                let e = windows::core::Error::from_thread();
                let _ = GlobalFree(Some(memory));
                return Err(e);
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), target, bytes.len());
            let _ = GlobalUnlock(memory);
            // Başarılıysa bellek artık panonundur; değilse bırakmak bize düşer.
            EmptyClipboard().and_then(|_| SetClipboardData(format, Some(HANDLE(memory.0)))).map(|_| ()).inspect_err(|_| {
                let _ = GlobalFree(Some(memory));
            })
        })
    };
    let _ = unsafe { CloseClipboard() };
    result.map_err(fail)
}

/// WAV dosyasını çalar ve bitmesini bekler.
pub fn play_wav(path: &Path) -> bool {
    use windows::Win32::Media::Audio::{PlaySoundW, SND_FILENAME, SND_NODEFAULT, SND_SYNC};
    unsafe { PlaySoundW(&HSTRING::from(path), None, SND_FILENAME | SND_SYNC | SND_NODEFAULT) }.as_bool()
}

/// Programı UAC onayıyla yönetici olarak başlatır; onay verilmezse false.
pub fn run_as_admin(exe: &Path, args: &str) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let code = unsafe {
        ShellExecuteW(None, windows::core::w!("runas"), &HSTRING::from(exe), &HSTRING::from(args), PCWSTR::null(), SW_SHOWNORMAL)
    };
    code.0 as isize > 32
}

#[derive(Clone, Copy, PartialEq)]
pub enum Pick {
    File,
    Files,
    Folder,
    Save,
}

/// Dosya/klasör seçme penceresi.
pub struct Dialog<'a> {
    pub pick: Pick,
    pub title: &'a str,
    /// (ad, "*.mp4;*.mkv")
    pub filters: &'a [(&'a str, &'a str)],
    /// Kaydederken önerilen dosya adı.
    pub name: &'a str,
    /// Açılış klasörü; yoksa Windows son kullanılanı açar.
    pub folder: Option<&'a Path>,
}

impl Dialog<'_> {
    /// Seçilen yollar; iptalde boş.
    pub fn show(&self) -> Result<Vec<String>, String> {
        let owner = our_window().map(|w| w.0 as isize);
        on_sta(|| unsafe { self.run(owner.map(|w| HWND(w as _))) })
    }

    unsafe fn run(&self, owner: Option<HWND>) -> windows::core::Result<Vec<String>> {
        use Common::COMDLG_FILTERSPEC;
        use windows::Win32::Foundation::ERROR_CANCELLED;
        let class = if self.pick == Pick::Save { &FileSaveDialog } else { &FileOpenDialog };
        let dialog: IFileDialog = CoCreateInstance(class, None, CLSCTX_ALL)?;
        let mut options = dialog.GetOptions()? | FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR;
        match self.pick {
            Pick::Files => options |= FOS_ALLOWMULTISELECT,
            Pick::Folder => options |= FOS_PICKFOLDERS,
            Pick::File | Pick::Save => {}
        }
        dialog.SetOptions(options)?;
        dialog.SetTitle(&HSTRING::from(self.title))?;
        let filters: Vec<_> = self.filters.iter().map(|(name, spec)| (HSTRING::from(*name), HSTRING::from(*spec))).collect();
        // Klasör seçme penceresi süzgeç verilince hata döner.
        if !filters.is_empty() && self.pick != Pick::Folder {
            let specs: Vec<_> = filters.iter().map(|(n, s)| COMDLG_FILTERSPEC { pszName: PCWSTR(n.as_ptr()), pszSpec: PCWSTR(s.as_ptr()) }).collect();
            dialog.SetFileTypes(&specs)?;
        }
        if self.pick == Pick::Save {
            // Uzantısız yazılan ada ilk süzgecin uzantısı eklenir.
            if let Some((_, spec)) = self.filters.first() {
                dialog.SetDefaultExtension(&HSTRING::from(spec.trim_start_matches("*.")))?;
            }
        }
        if !self.name.is_empty() {
            dialog.SetFileName(&HSTRING::from(self.name))?;
        }
        if let Some(folder) = self.folder {
            if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(&shell_path(&folder.to_string_lossy()), None) {
                let _ = dialog.SetFolder(&item);
            }
        }
        match dialog.Show(owner) {
            Err(e) if e.code() == ERROR_CANCELLED.to_hresult() => return Ok(Vec::new()),
            shown => shown?,
        }
        if self.pick != Pick::Files {
            return Ok(vec![item_path(&dialog.GetResult()?)?]);
        }
        let items = windows::core::Interface::cast::<IFileOpenDialog>(&dialog)?.GetResults()?;
        (0..items.GetCount()?).map(|i| item_path(&items.GetItemAt(i)?)).collect()
    }
}

unsafe fn item_path(item: &IShellItem) -> windows::core::Result<String> {
    let raw = item.GetDisplayName(SIGDN_FILESYSPATH)?;
    let path = raw.to_string();
    CoTaskMemFree(Some(raw.0 as _));
    Ok(path?)
}

/// Öndeki pencere uygulamanınsa o: seçme penceresi onun üstünde açılır, arkasında kalmaz.
fn our_window() -> Option<HWND> {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    unsafe {
        let window = GetForegroundWindow();
        let mut pid = 0;
        GetWindowThreadProcessId(window, Some(&mut pid));
        (pid == std::process::id()).then_some(window)
    }
}

/// NVIDIA ekran kartları: `gpu_index` NVENC'e verilir, o yalnızca NVIDIA kartlarını sayar.
/// shortcut: sıra Windows'unki; birden çok farklı NVIDIA kartında NVENC'inki ayrı olabilir, bildirilirse NVML'den oku.
pub fn nvidia_cards() -> Vec<String> {
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};
    const NVIDIA: u32 = 0x10DE;
    let Ok(factory) = (unsafe { CreateDXGIFactory1::<IDXGIFactory1>() }) else { return Vec::new() };
    (0..)
        .map_while(|i| unsafe { factory.EnumAdapters1(i) }.ok())
        .filter_map(|card| unsafe { card.GetDesc1() }.ok())
        .filter(|card| card.VendorId == NVIDIA)
        .map(|card| String::from_utf16_lossy(&card.Description).trim_end_matches('\0').trim().to_string())
        .collect()
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::time::Instant;
    use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard};
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    /// PowerShell ’ (U+2019) işaretini de tırnak sayar: betiğe gömülen böyle bir ad komuta dönüşüyordu.
    const EVIL: &str = "a’,’OnlyErrorDialogs’,’SendToRecycleBin’); Set-Content axt-sizdi.txt 1; #’ 'b' [ğüş].mp4";

    fn temp_file(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("axt-win-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join(name);
        std::fs::write(&file, b"deneme").unwrap();
        file
    }

    /// Geri Dönüşüm Kutusu'nda bu yoldan gelen dosyanın kaydı ($I…) ve içeriği ($R…).
    fn in_recycle_bin(path: &Path) -> Option<(PathBuf, PathBuf)> {
        let drive: PathBuf = path.components().take(2).collect();
        let needle: Vec<u8> = path.to_string_lossy().encode_utf16().flat_map(u16::to_le_bytes).collect();
        let users = std::fs::read_dir(drive.join("$Recycle.Bin")).ok()?.flatten();
        let info = users
            .filter_map(|user| std::fs::read_dir(user.path()).ok())
            .flat_map(|files| files.flatten().map(|f| f.path()))
            .filter(|f| f.file_name().is_some_and(|n| n.to_string_lossy().starts_with("$I")))
            .find(|f| std::fs::read(f).is_ok_and(|data| data.windows(needle.len()).any(|w| w == needle)))?;
        let content = info.with_file_name(info.file_name()?.to_string_lossy().replacen("$I", "$R", 1));
        Some((info, content))
    }

    #[test]
    fn any_file_name_goes_to_the_recycle_bin() {
        for name in ["klip.mp4", EVIL] {
            let file = temp_file(name);
            // Kutu uzun yolu saklar; geçici klasör kısa adla (RUNNER~1) verilmiş olabilir.
            let long = file.canonicalize().unwrap().to_string_lossy().trim_start_matches(r"\\?\").to_string();
            let started = Instant::now();
            crate::engine::send_to_recycle_bin(&file.to_string_lossy().replace('\\', "/"));
            println!("geri dönüşüm: {:?}", started.elapsed());
            let leaked = std::fs::remove_file("axt-sizdi.txt").is_ok();
            assert!(!leaked, "dosya adı komut olarak çalıştı");
            assert!(!file.exists());
            let (info, content) = in_recycle_bin(Path::new(&long)).unwrap_or_else(|| panic!("geri alınamaz biçimde silindi: {name}"));
            assert_eq!(std::fs::read(&content).unwrap(), b"deneme");
            let _ = (std::fs::remove_file(info), std::fs::remove_file(content));
        }
        let _ = std::fs::remove_dir_all(std::env::temp_dir().join(format!("axt-win-{}", std::process::id())));
    }

    /// Pano denetimi ayrı süreçte ve ayrı bir pencere istasyonunda koşar: kullanıcının panosuna dokunmaz.
    #[test]
    fn clipboard_keeps_text_and_file_names_intact() {
        let out = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "win::tests::clipboard_child", "--nocapture"])
            .env("AXT_CLIPBOARD_CHILD", "1")
            .output()
            .unwrap();
        let text = String::from_utf8_lossy(&out.stdout).to_string() + &String::from_utf8_lossy(&out.stderr);
        assert!(out.status.success() && text.contains("pano tamam"), "{text}");
    }

    #[test]
    fn clipboard_child() {
        use windows::Win32::System::StationsAndDesktops::*;
        if std::env::var_os("AXT_CLIPBOARD_CHILD").is_none() {
            return;
        }
        unsafe {
            let station = CreateWindowStationW(None, 0, 0x37F, None).unwrap();
            SetProcessWindowStation(station).unwrap();
            let desktop = CreateDesktopW(windows::core::w!("axt"), None, None, DESKTOP_CONTROL_FLAGS(0), 0x1FF, None).unwrap();
            SetThreadDesktop(desktop).unwrap();
        }
        let started = Instant::now();
        crate::engine::copy_text("Ali'nin ’klibi’ ğüş\nC:\\x");
        println!("metin: {:?}", started.elapsed());
        assert_eq!(String::from_utf16(&read(13)).unwrap().trim_end_matches('\0'), "Ali'nin ’klibi’ ğüş\nC:\\x");
        let file = temp_file(EVIL);
        let started = Instant::now();
        super::copy_file(&file.to_string_lossy()).unwrap();
        println!("dosya: {:?}", started.elapsed());
        let _ = std::fs::remove_file("axt-sizdi.txt");
        // DROPFILES: 20 baytlık başlık, sonra yollar.
        assert_eq!(String::from_utf16(&read(15)[10..]).unwrap().trim_end_matches('\0'), file.to_string_lossy());
        assert!(super::copy_file("C:\\axt-olmayan.mp4").is_err());
        let _ = std::fs::remove_dir_all(file.parent().unwrap());
        println!("pano tamam");
    }

    fn read(format: u32) -> Vec<u16> {
        unsafe {
            OpenClipboard(None).unwrap();
            let data = windows::Win32::Foundation::HGLOBAL(GetClipboardData(format).unwrap().0);
            let out = std::slice::from_raw_parts(GlobalLock(data) as *const u16, GlobalSize(data) / 2).to_vec();
            let _ = GlobalUnlock(data);
            CloseClipboard().unwrap();
            out
        }
    }

    /// Pencereler ekranda kısa süre görünür: AXT_DIALOG_TEST=1 ile elle koşulur.
    #[test]
    fn dialogs_return_the_chosen_paths() {
        use super::{Dialog, Pick};
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, IDCANCEL, IDOK, PostMessageW, WM_COMMAND};
        if std::env::var_os("AXT_DIALOG_TEST").is_none() {
            return;
        }
        let started = Instant::now();
        println!("ekran kartları: {:?} {:?}", super::nvidia_cards(), started.elapsed());
        let (a, b) = (temp_file("a’'ğ.mp4"), temp_file("b.mp4"));
        let folder = a.parent().unwrap();
        let path = |p: &Path| p.to_string_lossy().to_string();
        let open = |pick, name: &str, ok: bool| {
            let title = format!("AxT deneme {}", chrono::Local::now().format("%H%M%S%f"));
            let find = windows::core::HSTRING::from(title.as_str());
            std::thread::spawn(move || {
                let deadline = Instant::now() + std::time::Duration::from_secs(20);
                while Instant::now() < deadline {
                    if let Ok(window) = unsafe { FindWindowW(None, &find) } {
                        std::thread::sleep(std::time::Duration::from_millis(1500));
                        let button = if ok { IDOK } else { IDCANCEL };
                        let _ = unsafe { PostMessageW(Some(window), WM_COMMAND, WPARAM(button.0 as usize), LPARAM(0)) };
                    }
                    std::thread::sleep(std::time::Duration::from_millis(500));
                }
            });
            Dialog { pick, title: &title, filters: &[("Video", "*.mp4"), ("Tüm dosyalar", "*.*")], name, folder: Some(folder) }.show().unwrap_or_else(|e| panic!("{name} {ok}: {e}"))
        };
        assert_eq!(open(Pick::File, "b.mp4", false), Vec::<String>::new());
        assert_eq!(open(Pick::File, "a’'ğ.mp4", true), [path(&a)]);
        assert_eq!(open(Pick::Files, "\"a’'ğ.mp4\" \"b.mp4\"", true), [path(&a), path(&b)]);
        assert_eq!(open(Pick::Save, "yeni", true), [path(&folder.join("yeni.mp4"))]);
        std::fs::create_dir(folder.join("alt ğ")).unwrap();
        assert_eq!(open(Pick::Folder, "alt ğ", true), [path(&folder.join("alt ğ"))]);
        let _ = std::fs::remove_dir_all(folder);
    }

    #[test]
    fn missing_file_is_not_reported_as_recycled() {
        assert!(super::recycle("C:\\axt-olmayan-dosya.mp4").is_err());
    }
}
