//! Kayıt cihazları ve sistem bilgisi: kameralar (DirectShow), ses çalan uygulamalar (WASAPI oturumları),
//! disk boş alanı. Oyun süreçlerine yalnızca PROCESS_QUERY_LIMITED_INFORMATION ile bakılır (ad okuma).

use std::path::Path;
use std::process::Stdio;

use serde::Serialize;

use crate::capture::hidden;

/// DirectShow video cihazları (ffmpeg `-list_devices`).
pub fn list_webcams() -> Vec<String> {
    let out = hidden("ffmpeg")
        .args(["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"])
        .stdin(Stdio::null())
        .output();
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
        .status()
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

#[cfg(test)]
mod tests {
    use super::*;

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
        println!("boş alan: {:?}", free_bytes(Path::new("C:\\Users")).map(|b| b / 1_000_000_000));
    }
}
