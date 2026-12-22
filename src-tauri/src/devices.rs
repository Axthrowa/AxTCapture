//! Kayıt cihazları ve sistem bilgisi: kameralar (DirectShow), ses çalan uygulamalar (WASAPI oturumları),
//! disk boş alanı. Oyun süreçlerine yalnızca PROCESS_QUERY_LIMITED_INFORMATION ile bakılır (ad okuma).

use crate::tool::{QUICK, Tool};
use std::path::Path;
use std::process::Stdio;

use serde::Serialize;

use crate::capture::hidden;

/// DirectShow video cihazları (ffmpeg `-list_devices`).
pub fn list_webcams() -> Vec<String> {
    let out = hidden("ffmpeg")
        .args(["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"])
        .stdin(Stdio::null())
        .tool_output(QUICK);
    let Ok(out) = out else { return Vec::new() };
    let text = String::from_utf8_lossy(&out.stderr);
    let mut list = Vec::new();
    for line in text.lines() {
        if !line.contains("(video)") {
            continue;
        }
        if let (Some(a), Some(b)) = (line.find('"'), line.rfind('"')) {
            if b > a + 1 {
                let name = line[a + 1..b].to_string();
                if !list.contains(&name) {
                    list.push(name);
                }
            }
        }
    }
    list
}

/// ffmpeg dshow girişinde cihaz adındaki özel karakterlerden kaçış.
pub fn dshow_name(name: &str) -> String {
    format!("video={}", name.replace(':', "\\:"))
}

/// Kameradan tek kare (ayarlar ekranındaki önizleme için).
pub fn webcam_preview(device: &str, out: &Path) -> Result<(), String> {
    let status = hidden("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "dshow", "-i", &dshow_name(device)])
        .args(["-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", "-update", "1"])
        .arg(out)
        .stdin(Stdio::null())
        .tool_status(QUICK)
        .map_err(|e| e.to_string())?;
    if status.success() && out.exists() {
        Ok(())
    } else {
        Err("Kameradan görüntü alınamadı (başka bir uygulama kullanıyor olabilir).".into())
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioApp {
    pub exe: String,
    pub pid: u32,
}

/// Şu an ses oturumu açık olan uygulamalar (varsayılan çıkış cihazı).
pub fn audio_apps() -> Vec<AudioApp> {
    let mut out: Vec<AudioApp> = Vec::new();
    for pid in unsafe { session_pids() }.unwrap_or_default() {
        if pid == 0 || pid == std::process::id() {
            continue;
        }
        let exe = exe_name(pid);
        if exe.is_empty() || out.iter().any(|a| a.exe.eq_ignore_ascii_case(&exe)) {
            continue;
        }
        out.push(AudioApp { exe, pid });
    }
    out.sort_by(|a, b| a.exe.to_lowercase().cmp(&b.exe.to_lowercase()));
    out
}

/// Bir uygulamanın (exe adı) ses çalan süreç kimliği.
pub fn pid_for_exe(exe: &str) -> Option<u32> {
    audio_apps().into_iter().find(|a| a.exe.eq_ignore_ascii_case(exe)).map(|a| a.pid)
}

/// Tüm etkin çıkış cihazlarındaki ses oturumlarının süreç kimlikleri.
unsafe fn session_pids() -> Result<Vec<u32>, String> {
    use windows::core::Interface;
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::*;
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
    let devices = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE).map_err(|e| e.to_string())?;
    let mut pids = Vec::new();
    for d in 0..devices.GetCount().map_err(|e| e.to_string())? {
        let Ok(device) = devices.Item(d) else { continue };
        let Ok(manager) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
        let Ok(sessions) = manager.GetSessionEnumerator() else { continue };
        for i in 0..sessions.GetCount().unwrap_or(0) {
            let Ok(control) = sessions.GetSession(i) else { continue };
            let Ok(control2) = control.cast::<IAudioSessionControl2>() else { continue };
            if let Ok(pid) = control2.GetProcessId() {
                if !pids.contains(&pid) {
                    pids.push(pid);
                }
            }
        }
    }
    Ok(pids)
}

/// Süreç adı; yalnızca sınırlı sorgu yetkisi kullanılır (hile koruması dostu).
pub fn exe_name(pid: u32) -> String {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION};
    let Ok(handle) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }) else {
        return String::new();
    };
    let mut buf = [0u16; 1024];
    let mut size = buf.len() as u32;
    let name = unsafe {
        if QueryFullProcessImageNameW(handle, PROCESS_NAME_FORMAT(0), PWSTR(buf.as_mut_ptr()), &mut size).is_ok() {
            let path = String::from_utf16_lossy(&buf[..size as usize]);
            Path::new(&path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
        } else {
            String::new()
        }
    };
    let _ = unsafe { CloseHandle(handle) };
    name
}

/// Klasörün bulunduğu diskteki boş alan (bayt). Sorgu sürücü köküne yapılır (ör. `C:\`);
/// boş alan disk başına aynıdır ve uzun/karışık ayraçlı yollarda API hatası önlenir.
pub fn free_bytes(path: &Path) -> Option<u64> {
    use std::path::Component;
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let prefix = path.components().find_map(|c| match c {
        Component::Prefix(p) => Some(p.as_os_str().to_string_lossy().to_string()),
        _ => None,
    })?;
    let root = format!("{}\\", prefix.trim_end_matches(['\\', '/']));
    let mut free = 0u64;
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(root.as_str()), Some(&mut free), None, None) }.ok()?;
    Some(free)
}

/// FAZ K3 · Mikrofon (kayıt) uç noktası.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MicDevice {
    pub id: String,
    pub name: String,
    pub default: bool,
}

/// Etkin mikrofonlar (WASAPI). Ad, Windows Ses ayarlarında görünen addır.
pub fn list_mics() -> Vec<MicDevice> {
    unsafe { mics().unwrap_or_default() }
}

unsafe fn mics() -> Result<Vec<MicDevice>, String> {
    use windows::Win32::Foundation::*;
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::*;
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
    let default_id = enumerator
        .GetDefaultAudioEndpoint(eCapture, eConsole)
        .ok()
        .and_then(|d| d.GetId().ok())
        .map(|p| {
            let s = p.to_string().unwrap_or_default();
            CoTaskMemFree(Some(p.0 as _));
            s
        })
        .unwrap_or_default();
    let devices = enumerator.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE).map_err(|e| e.to_string())?;
    // PKEY_Device_FriendlyName
    let key = PROPERTYKEY { fmtid: windows::core::GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0), pid: 14 };
    let mut out = Vec::new();
    for i in 0..devices.GetCount().map_err(|e| e.to_string())? {
        let Ok(device) = devices.Item(i) else { continue };
        let Ok(raw) = device.GetId() else { continue };
        let id = raw.to_string().unwrap_or_default();
        CoTaskMemFree(Some(raw.0 as _));
        let name = device
            .OpenPropertyStore(STGM_READ)
            .ok()
            .and_then(|store| store.GetValue(&key).ok())
            .map(|v| v.to_string())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| format!("Mikrofon {}", i + 1));
        out.push(MicDevice { default: id == default_id, id, name });
    }
    Ok(out)
}

/// FAZ K2 · Anlık sistem yükü: işlemci (%), ekran kartı ve kodlayıcı (%; yalnızca NVIDIA), bellek.
pub fn perf_stats() -> serde_json::Value {
    let cpu = cpu_percent();
    let (gpu, encoder, vram_used, vram_total) = nvidia_stats().unwrap_or((-1.0, -1.0, 0.0, 0.0));
    let (ram_used, ram_total) = memory();
    serde_json::json!({
        "cpu": cpu,
        "gpu": gpu,
        "encoder": encoder,
        "vramUsedMb": vram_used,
        "vramTotalMb": vram_total,
        "ramUsedMb": ram_used,
        "ramTotalMb": ram_total,
        "cores": std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1),
    })
}

fn cpu_percent() -> f64 {
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Threading::GetSystemTimes;
    fn sample() -> Option<(u64, u64)> {
        let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
        unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
        let v = |t: FILETIME| ((t.dwHighDateTime as u64) << 32) | t.dwLowDateTime as u64;
        // çekirdek süresi boşta süreyi de içerir
        Some((v(idle), v(kernel) + v(user)))
    }
    let Some(a) = sample() else { return -1.0 };
    std::thread::sleep(std::time::Duration::from_millis(250));
    let Some(b) = sample() else { return -1.0 };
    cpu_busy(a, b)
}

/// İki (boşta, toplam) örneğinden meşguliyet yüzdesi.
pub fn cpu_busy(a: (u64, u64), b: (u64, u64)) -> f64 {
    let total = b.1.saturating_sub(a.1);
    if total == 0 {
        return 0.0;
    }
    let idle = b.0.saturating_sub(a.0).min(total);
    ((total - idle) as f64 * 100.0 / total as f64 * 10.0).round() / 10.0
}

fn memory() -> (f64, f64) {
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    if unsafe { GlobalMemoryStatusEx(&mut m) }.is_err() {
        return (0.0, 0.0);
    }
    let mb = |b: u64| (b / (1024 * 1024)) as f64;
    (mb(m.ullTotalPhys - m.ullAvailPhys), mb(m.ullTotalPhys))
}

fn nvidia_stats() -> Option<(f64, f64, f64, f64)> {
    let run = |fields: &str| {
        hidden("nvidia-smi")
            .args([&format!("--query-gpu={fields}"), "--format=csv,noheader,nounits"])
            .stdin(Stdio::null())
            .tool_output(QUICK)
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).lines().next().unwrap_or("").to_string())
    };
    // Eski sürücüler kodlayıcı kullanımını bilmez: o alan olmadan yeniden sor.
    if let Some(line) = run("utilization.gpu,utilization.encoder,memory.used,memory.total") {
        if let Some(v) = parse_smi(&line, 4) {
            return Some((v[0], v[1], v[2], v[3]));
        }
    }
    let line = run("utilization.gpu,memory.used,memory.total")?;
    let v = parse_smi(&line, 3)?;
    Some((v[0], -1.0, v[1], v[2]))
}

/// "37, 12, 2048, 12282" → sayılar ("[N/A]" alanı -1 olur).
pub fn parse_smi(line: &str, n: usize) -> Option<Vec<f64>> {
    let v: Vec<f64> = line.split(',').map(|p| p.trim().parse::<f64>().unwrap_or(-1.0)).collect();
    (v.len() == n && v[0] >= 0.0).then_some(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn perf_parsers() {
        assert_eq!(parse_smi("37, 12, 2048, 12282", 4), Some(vec![37.0, 12.0, 2048.0, 12282.0]));
        assert_eq!(parse_smi("37, [N/A], 2048, 12282", 4).unwrap()[1], -1.0);
        assert_eq!(parse_smi("", 4), None);
        assert_eq!(cpu_busy((100, 1000), (150, 1100)), 50.0);
        assert_eq!(cpu_busy((0, 0), (0, 0)), 0.0);
    }

    #[test]
    fn dshow_names_escape_colons() {
        assert_eq!(dshow_name("Cam: HD"), "video=Cam\\: HD");
    }

    #[test]
    fn local_device_probe() {
        if std::env::var("AXT_PROBE").as_deref() != Ok("devices") {
            return;
        }
        println!("kameralar: {:?}", list_webcams());
        println!("oturum pid: {:?}", unsafe { session_pids() });
        println!("ses uygulamaları: {:?}", audio_apps());
        println!("mikrofonlar: {:?}", list_mics());
        println!("yük: {}", perf_stats());
        println!("boş alan: {:?}", free_bytes(Path::new("C:\\Users")).map(|b| b / 1_000_000_000));
    }
}
