use std::path::Path;

use crate::models::UserSettings;

pub fn queue_discord(settings: &UserSettings, path: &str, title: &str) {
    let hook = settings.discord_webhook.trim().to_string();
    if hook.is_empty() {
        return;
    }
    let file = path.to_string();
    let title = title.to_string();
    std::thread::spawn(move || {
        crate::affinity::pin_background();
        if games_open() {
            return;
        }
        let path = Path::new(&file);
        let bytes = match std::fs::read(path) {
            Ok(bytes) if bytes.len() < 8 * 1024 * 1024 => bytes,
            _ => return,
        };
        let part = reqwest::blocking::multipart::Part::bytes(bytes)
            .file_name(path.file_name().unwrap_or_default().to_string_lossy().to_string())
            .mime_str("video/mp4")
            .unwrap_or_else(|_| reqwest::blocking::multipart::Part::text(""));
        let form = reqwest::blocking::multipart::Form::new()
            .text("content", format!("Klip hazır: {title}"))
            .part("file", part);
        let _ = reqwest::blocking::Client::new().post(hook).multipart(form).send();
    });
}

pub fn games_open() -> bool {
    crate::games::list_windows().map(|v| !v.is_empty()).unwrap_or(false)
}
