use crate::models::UserSettings;

pub fn should_delegate(settings: &UserSettings) -> bool {
    !settings.obs_url.trim().is_empty() && obs_running()
}

pub fn save_replay(settings: &UserSettings) -> Result<(), String> {
    let url = settings.obs_url.trim();
    if url.is_empty() {
        return Err("OBS adresi boş.".into());
    }
    let body = serde_json::json!({
        "op": 6,
        "d": {
            "requestType": "SaveReplayBuffer",
            "requestId": "axt-clip",
            "requestData": {}
        }
    });
    let response = reqwest::blocking::Client::new()
        .post(url)
        .json(&body)
        .basic_auth("", Some(crate::cloud::secret_or(crate::cloud::OBS_PASSWORD, &settings.obs_password)))
        .timeout(std::time::Duration::from_secs(3))
        .send()
        .map_err(|e| e.to_string())?;
    if response.status().is_success() {
        Ok(())
    } else {
        Err(format!("OBS yanıtı {}", response.status()))
    }
}

fn obs_running() -> bool {
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::core::BOOL;
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowTextLengthW, GetWindowTextW};

    #[repr(C)]
    struct State { found: bool }

    unsafe extern "system" fn callback(hwnd: HWND, data: LPARAM) -> BOOL {
        let state = &mut *(data.0 as *mut State);
        let len = GetWindowTextLengthW(hwnd) as usize;
        if len > 0 {
            let mut buf = vec![0u16; len + 1];
            GetWindowTextW(hwnd, &mut buf);
            let title = String::from_utf16_lossy(&buf).to_lowercase();
            if title.contains("obs") && title.contains("studio") {
                state.found = true;
                return BOOL(0);
            }
        }
        BOOL(1)
    }

    let mut state = State { found: false };
    unsafe {
        let _ = EnumWindows(Some(callback), LPARAM(&mut state as *mut _ as isize));
    }
    state.found
}
