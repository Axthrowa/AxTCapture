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
        let _ = post_clip(&hook, &file, format!("Klip hazır: {title}"));
    });
}

/// Yükleme istemcisi: reqwest'in 30 sn'lik varsayılan sınırı yavaş bağlantıda büyük klibi yarıda keser.
pub fn upload_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(60 * 60))
        .build()
        .map_err(|e| e.to_string())
}

/// Dosya belleğe alınmaz, gönderilirken diskten okunur.
pub fn video_part(path: &Path) -> Result<reqwest::blocking::multipart::Part, String> {
    reqwest::blocking::multipart::Part::file(path)
        .map_err(|e| e.to_string())?
        .mime_str("video/mp4")
        .map_err(|e| e.to_string())
}

/// Kullanıcı isteğiyle hemen gönder.
pub fn send_discord_now(settings: &UserSettings, path: &str, title: &str) -> Result<(), String> {
    let hook = crate::cloud::secret_or(crate::cloud::DISCORD_WEBHOOK, &settings.discord_webhook);
    if hook.is_empty() {
        return Err("Discord webhook adresi ayarlanmadı.".into());
    }
    post_clip(&hook, path, title.to_string())
}

pub(crate) fn post_clip(hook: &str, path: &str, content: String) -> Result<(), String> {
    crate::cloud::require_https(hook)?;
    let file = Path::new(path);
    let len = std::fs::metadata(file).map(|m| m.len()).map_err(|e| e.to_string())?;
    if len > DISCORD_LIMIT {
        return Err("Dosya Discord sınırından büyük (25 MB). Paylaş menüsünden boyuta sığdır ya da bağlantı oluştur.".into());
    }
    let form = reqwest::blocking::multipart::Form::new()
        .text("content", content)
        .part("file", video_part(file)?);
    let response = upload_client()?.post(hook).multipart(form).send().map_err(|e| e.to_string())?;
    if response.status().is_success() {
        Ok(())
    } else if response.status().as_u16() == 413 {
        Err("Dosya bu sunucunun sınırından büyük (takviyesiz sunucularda 10 MB). Paylaş menüsünden 10 MB’a sığdırıp yapıştır.".into())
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
