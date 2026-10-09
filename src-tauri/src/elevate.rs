//! "Always Run as Administrator" ve "Disable Windows Game Mode" ayarlarının Windows tarafı.

use std::process::Command;

/// Yükseltilmiş kopya, eski süreç kapanana kadar bekler; yoksa tek örnek eklentisi onu kopya sayıp kapatır.
const AFTER_PID: &str = "--after-pid";

fn hidden(program: &str) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

#[cfg(windows)]
pub fn is_elevated() -> bool {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut elevation = TOKEN_ELEVATION::default();
        let mut len = 0u32;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some(&mut elevation as *mut TOKEN_ELEVATION as *mut _),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(token);
        ok && elevation.TokenIsElevated != 0
    }
}

#[cfg(not(windows))]
pub fn is_elevated() -> bool {
    false
}

/// Bu süreç bir yükseltme sonucu açıldıysa önceki kopyanın kapanmasını bekler (en çok 10 sn).
pub fn wait_for_previous() {
    let args: Vec<String> = std::env::args().collect();
    let Some(pid) = args.iter().position(|a| a == AFTER_PID).and_then(|i| args.get(i + 1)).and_then(|p| p.parse::<u32>().ok()) else {
        return;
    };
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE};
        if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            let _ = WaitForSingleObject(handle, 10_000);
            let _ = CloseHandle(handle);
        }
    }
}

/// Ayar açıksa ve yönetici değilsek UAC ile yeniden başlatır. true: yeni kopya açıldı, bu süreç çıkmalı.
/// UAC reddedilirse false döner ve uygulama normal yetkiyle sürer. Geliştirme derlemesinde atlanır.
pub fn relaunch_if_needed(run_as_admin: bool) -> bool {
    if !run_as_admin || cfg!(debug_assertions) || is_elevated() || std::env::args().any(|a| a == AFTER_PID) {
        return false;
    }
    let Ok(exe) = std::env::current_exe() else { return false };
    let exe = exe.to_string_lossy().replace('\'', "''");
    let script = format!(
        "Start-Process -FilePath '{exe}' -Verb RunAs -ArgumentList '{AFTER_PID}','{}'",
        std::process::id()
    );
    hidden("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

/// Windows Oyun Modu (Ayarlar → Oyun → Oyun Modu) için kullanıcı kayıt değerleri.
pub fn set_game_mode(enabled: bool) {
    let value = if enabled { "1" } else { "0" };
    for name in ["AutoGameModeEnabled", "AllowAutoGameMode"] {
        let _ = hidden("reg")
            .args(["add", r"HKCU\Software\Microsoft\GameBar", "/v", name, "/t", "REG_DWORD", "/d", value, "/f"])
            .status();
    }
}
