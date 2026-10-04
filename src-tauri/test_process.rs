
use windows::Win32::Foundation::{HWND, CloseHandle};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT};
use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
use windows::core::PWSTR;

pub fn safe_process_name(hwnd: u64) -> String {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(HWND(hwnd as _), Some(&mut pid)) };
    if pid == 0 { return String::new(); }
    
    let handle = match unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) } {
        Ok(h) => h,
        Err(_) => return String::new(),
    };
    
    let mut buf = [0u16; 1024];
    let mut size = buf.len() as u32;
    let name = unsafe {
        if QueryFullProcessImageNameW(handle, PROCESS_NAME_FORMAT(0), PWSTR(buf.as_mut_ptr()), &mut size).is_ok() {
            let path = String::from_utf16_lossy(&buf[..size as usize]);
            std::path::Path::new(&path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
        } else {
            String::new()
        }
    };
    unsafe { CloseHandle(handle) };
    name
}

