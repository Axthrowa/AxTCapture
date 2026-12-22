use std::fs;
use std::path::PathBuf;

use crate::models::{default_output_dir, UserSettings};

pub fn used_today() -> u32 {
    let path = quota_path();
    let Ok(text) = fs::read_to_string(path) else { return 0 };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) else { return 0 };
    let day = chrono::Local::now().format("%Y-%m-%d").to_string();
    if json.get("day").and_then(|v| v.as_str()) == Some(day.as_str()) {
        json.get("used").and_then(|v| v.as_u64()).unwrap_or(0) as u32
    } else {
        0
    }
}

pub fn note_upload() {
    let day = chrono::Local::now().format("%Y-%m-%d").to_string();
    let used = used_today() + 1;
    let _ = fs::write(quota_path(), serde_json::json!({"day": day, "used": used}).to_string());
}

fn quota_path() -> PathBuf {
    default_output_dir().join("youtube_quota.json")
}

pub fn enqueue(settings: &UserSettings, path: &str, title: &str) {
    if !settings.youtube_auto || settings.youtube_client_id.is_empty() {
        return;
    }
    if used_today() >= 6 {
        return;
    }
    let path = path.to_string();
    let title = title.to_string();
    let privacy = settings.youtube_privacy.clone();
    let id = settings.youtube_client_id.clone();
    let secret = crate::cloud::secret_or(crate::cloud::YOUTUBE_CLIENT_SECRET, &settings.youtube_client_secret);
    std::thread::spawn(move || {
        crate::affinity::pin_background();
        // Oyun sırasında yükleme kare hızını düşürür; oyun kapanınca yüklenir.
        while crate::share::games_open() {
            std::thread::sleep(std::time::Duration::from_secs(30));
        }
        let token = match keyring::Entry::new("axt-capture", "youtube") {
            Ok(entry) => entry.get_password().unwrap_or_default(),
            Err(_) => return,
        };
        if token.is_empty() {
            return;
        }
        let file = match std::fs::read(&path) {
            Ok(file) => file,
            Err(_) => return,
        };
        let meta = serde_json::json!({
            "snippet": { "title": title, "description": "AxT Capture" },
            "status": { "privacyStatus": privacy }
        });
        let part = reqwest::blocking::multipart::Part::bytes(file).file_name("clip.mp4").mime_str("video/mp4").ok();
        let Some(part) = part else { return };
        let form = reqwest::blocking::multipart::Form::new()
            .text("snippet", meta.to_string())
            .part("file", part);
        let ok = reqwest::blocking::Client::new()
            .post("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status")
            .bearer_auth(token)
            .multipart(form)
            .send()
            .map(|r| r.status().is_success())
            .unwrap_or(false);
        let _ = (id, secret);
        if ok {
            note_upload();
        }
    });
}

pub fn store_token(token: &str) -> Result<(), String> {
    let entry = keyring::Entry::new("axt-capture", "youtube").map_err(|e| e.to_string())?;
    entry.set_password(token).map_err(|e| e.to_string())
}
