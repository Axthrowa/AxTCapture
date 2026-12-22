use std::path::Path;

use crate::models::UserSettings;

pub fn queue_discord(settings: &UserSettings, path: &str, title: &str) {
    let hook = crate::cloud::secret_or(crate::cloud::DISCORD_WEBHOOK, &settings.discord_webhook);
    if hook.is_empty() {
        return;
    }
    let file = path.to_string();
    let title = title.to_string();
    std::thread::spawn(move || {
        crate::affinity::pin_background();
        // Oyun sırasında yükleme kare hızını düşürür; oyun kapanınca gönderilir.
        while games_open() {
            std::thread::sleep(std::time::Duration::from_secs(30));
        }
        let path = Path::new(&file);
        let bytes = match std::fs::read(path) {
            Ok(bytes) if (bytes.len() as u64) <= DISCORD_LIMIT => bytes,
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

/// Kullanıcı isteğiyle hemen gönder.
pub fn send_discord_now(settings: &UserSettings, path: &str, title: &str) -> Result<(), String> {
    let hook = crate::cloud::secret_or(crate::cloud::DISCORD_WEBHOOK, &settings.discord_webhook);
    if hook.is_empty() {
        return Err("Discord webhook adresi ayarlanmadı.".into());
    }
    let file = Path::new(path);
    let len = std::fs::metadata(file).map(|m| m.len()).map_err(|e| e.to_string())?;
    if len > DISCORD_LIMIT {
        return Err("Dosya Discord sınırından büyük (25 MB). Kırpıp ya da bağlantı oluşturup paylaş.".into());
    }
    let part = reqwest::blocking::multipart::Part::file(file)
        .map_err(|e| e.to_string())?
        .mime_str("video/mp4")
        .map_err(|e| e.to_string())?;
    let form = reqwest::blocking::multipart::Form::new()
        .text("content", title.to_string())
        .part("file", part);
    let response = reqwest::blocking::Client::new().post(hook).multipart(form).send().map_err(|e| e.to_string())?;
    if response.status().is_success() {
        Ok(())
    } else if response.status().as_u16() == 413 {
        Err("Dosya bu sunucunun sınırından büyük (takviyesiz sunucularda 10 MB). Discord (10 MB) ön ayarıyla dışa aktar.".into())
    } else {
        Err(format!("Discord reddetti: {}", response.status()))
    }
}

/// Bilinen bir oyun açık mı? (Kare hızını düşürecek işler ertelenir.) Sıradan pencereler sayılmaz.
pub fn games_open() -> bool {
    crate::games::detect_game().is_some()
}

/// Takviyeli sunucuların webhook sınırı; Nitro'suz sunucular 10 MB'ta reddeder (413).
const DISCORD_LIMIT: u64 = 25 * 1024 * 1024;
