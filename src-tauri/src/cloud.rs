//! Paylaşım bağlantısı: klibi kullanıcının kendi depolamasına yükler.
//!
//! Hedefler:
//! - S3 uyumlu (AWS S3, Cloudflare R2, Backblaze B2, MinIO): AWS SigV4 ile imzalı PUT; herkese açık
//!   adres tanımlıysa bağlantı odur, değilse süreli imzalı (presigned) bağlantı üretilir.
//! - Kendi HTTP sunucun: dosya multipart POST ile gönderilir, yanıttaki bağlantı kullanılır.
//! Gizli anahtarlar Windows Kimlik Bilgisi Yöneticisi'nde (keyring) saklanır.

use std::collections::VecDeque;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use chrono::{DateTime, Utc};
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};

use crate::models::UserSettings;

const KEYRING_SERVICE: &str = "axt-capture";
/// SigV4 imzalı bağlantılar en fazla 7 gün geçerli olabilir.
const MAX_PRESIGN: u64 = 7 * 24 * 3600;

pub struct Uploaded {
    pub url: String,
    /// S3 nesne anahtarı (süresi dolunca silmek için); HTTP hedefinde boş.
    pub key: String,
    /// Nesnenin silineceği zaman (boş = kalıcı).
    pub delete_at: String,
    /// İmzalı bağlantının geçerlilik sonu (boş = süresiz adres).
    pub link_expires: String,
}

pub fn store_secret(name: &str, value: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, name).map_err(|e| e.to_string())?;
    if value.is_empty() {
        let _ = entry.delete_credential();
        Ok(())
    } else {
        entry.set_password(value).map_err(|e| e.to_string())
    }
}

fn secret(name: &str) -> String {
    keyring::Entry::new(KEYRING_SERVICE, name)
        .and_then(|e| e.get_password())
        .unwrap_or_default()
}

pub fn has_secret(name: &str) -> bool {
    !secret(name).is_empty()
}

/// FAZ G3 · Eskiden `settings.json`'da düz duran sırların keyring adları.
pub const DISCORD_WEBHOOK: &str = "discord-webhook";
pub const NIM_API_KEY: &str = "nim-api-key";
pub const STEAM_API_KEY: &str = "steam-api-key";
pub const OBS_PASSWORD: &str = "obs-password";
pub const YOUTUBE_CLIENT_SECRET: &str = "youtube-client-secret";

/// Keyring'deki değer; yoksa ayardaki değer (keyring'e yazılamadığı için bellekte kalmış olabilir).
pub fn secret_or(name: &str, fallback: &str) -> String {
    let value = secret(name);
    if value.is_empty() { fallback.trim().to_string() } else { value }
}

/// Ayarlardaki düz sırları keyring'e taşır; taşınan alan boşaltılır. Dosya yeniden yazılmalıysa `true`.
/// Keyring'e yazılamayan değer bellekte kalır (alanlar zaten diske/ön yüze yazılmaz).
pub fn migrate_secrets(settings: &mut UserSettings, store: impl Fn(&str, &str) -> Result<(), String>) -> bool {
    let mut moved = false;
    for (name, field) in [
        (DISCORD_WEBHOOK, &mut settings.discord_webhook),
        (NIM_API_KEY, &mut settings.nim_api_key),
        (STEAM_API_KEY, &mut settings.steam_api_key),
        (OBS_PASSWORD, &mut settings.obs_password),
        (YOUTUBE_CLIENT_SECRET, &mut settings.youtube_client_secret),
    ] {
        let value = field.trim().to_string();
        if value.is_empty() {
            continue;
        }
        match store(name, &value) {
            Ok(()) => {
                field.clear();
                moved = true;
            }
            Err(e) => eprintln!("[secrets] {name} keyring'e yazılamadı: {e}"),
        }
    }
    moved
}

/// Klibi ayarlardaki hedefe yükler.
pub fn upload(settings: &UserSettings, path: &Path, privacy: &str, expiry_days: u32) -> Result<Uploaded, String> {
    let expires_at = if expiry_days > 0 {
        (Utc::now() + chrono::Duration::days(expiry_days as i64)).to_rfc3339()
    } else {
        String::new()
    };
    match settings.share_target.as_str() {
        "s3" => s3_upload(settings, path, privacy, expiry_days, expires_at),
        "http" => http_upload(settings, path, privacy, expiry_days, expires_at),
        _ => Err("Paylaşım hedefi ayarlanmadı (Ayarlar → Paylaşım).".into()),
    }
}

// ---------------------------------------------------------------------------
// AWS Signature Version 4
// ---------------------------------------------------------------------------

type HmacSha256 = Hmac<Sha256>;

fn hmac(key: &[u8], data: &str) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC anahtarı");
    mac.update(data.as_bytes());
    mac.finalize().into_bytes().to_vec()
}

fn sha_hex(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

/// RFC 3986 kodlama (S3 kuralları: '/' yolda korunur).
pub fn uri_encode(text: &str, keep_slash: bool) -> String {
    let mut out = String::new();
    for b in text.bytes() {
        let c = b as char;
        if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~') || (keep_slash && c == '/') {
            out.push(c);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub struct Credentials<'a> {
    pub access_key: &'a str,
    pub secret_key: &'a str,
    pub region: &'a str,
}

/// İmza; `headers` küçük harfli ad → değer, `query` kodlanmamış ad → değer.
fn signature(
    creds: &Credentials,
    method: &str,
    path: &str,
    query: &[(String, String)],
    headers: &[(String, String)],
    payload_hash: &str,
    now: DateTime<Utc>,
) -> (String, String) {
    let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
    let day = now.format("%Y%m%d").to_string();
    let mut q: Vec<(String, String)> = query.iter().map(|(k, v)| (uri_encode(k, false), uri_encode(v, false))).collect();
    q.sort();
    let canonical_query = q.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("&");
    let mut h: Vec<(String, String)> = headers.iter().map(|(k, v)| (k.to_lowercase(), v.trim().to_string())).collect();
    h.sort();
    let canonical_headers: String = h.iter().map(|(k, v)| format!("{k}:{v}\n")).collect();
    let signed = h.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>().join(";");
    let canonical = format!("{method}\n{}\n{canonical_query}\n{canonical_headers}\n{signed}\n{payload_hash}", uri_encode(path, true));
    let scope = format!("{day}/{}/s3/aws4_request", creds.region);
    let to_sign = format!("AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}", sha_hex(canonical.as_bytes()));
    let mut key = hmac(format!("AWS4{}", creds.secret_key).as_bytes(), &day);
    key = hmac(&key, creds.region);
    key = hmac(&key, "s3");
    key = hmac(&key, "aws4_request");
    (hex::encode(hmac(&key, &to_sign)), signed)
}

fn authorization(creds: &Credentials, sig: &str, signed: &str, now: DateTime<Utc>) -> String {
    format!(
        "AWS4-HMAC-SHA256 Credential={}/{}/{}/s3/aws4_request, SignedHeaders={signed}, Signature={sig}",
        creds.access_key,
        now.format("%Y%m%d"),
        creds.region
    )
}

/// Süreli imzalı GET bağlantısı.
pub fn presign_get(creds: &Credentials, endpoint: &str, path: &str, expires: u64, now: DateTime<Utc>) -> String {
    let host = host_of(endpoint);
    let query = vec![
        ("X-Amz-Algorithm".to_string(), "AWS4-HMAC-SHA256".to_string()),
        ("X-Amz-Credential".to_string(), format!("{}/{}/{}/s3/aws4_request", creds.access_key, now.format("%Y%m%d"), creds.region)),
        ("X-Amz-Date".to_string(), now.format("%Y%m%dT%H%M%SZ").to_string()),
        ("X-Amz-Expires".to_string(), expires.min(MAX_PRESIGN).to_string()),
        ("X-Amz-SignedHeaders".to_string(), "host".to_string()),
    ];
    let (sig, _) = signature(creds, "GET", path, &query, &[("host".into(), host)], "UNSIGNED-PAYLOAD", now);
    let mut q: Vec<String> = query.iter().map(|(k, v)| format!("{}={}", uri_encode(k, false), uri_encode(v, false))).collect();
    q.push(format!("X-Amz-Signature={sig}"));
    format!("{}{}?{}", endpoint.trim_end_matches('/'), uri_encode(path, true), q.join("&"))
}

/// Klip ve erişim anahtarı şifresiz ağdan gönderilmez; http yalnızca bu bilgisayardaki sunucu için.
pub fn require_https(url: &str) -> Result<(), String> {
    let parsed = reqwest::Url::parse(url.trim()).ok();
    let local = |u: &reqwest::Url| matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    match parsed {
        Some(u) if u.scheme() == "https" || (u.scheme() == "http" && local(&u)) => Ok(()),
        _ => Err("Adres https:// ile başlamalı: şifresiz bağlantıda klip ve erişim anahtarı ağdan okunabilir.".into()),
    }
}

fn host_of(endpoint: &str) -> String {
    endpoint
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .split('/')
        .next()
        .unwrap_or("")
        .to_string()
}

fn s3_settings(settings: &UserSettings) -> Result<(String, String, String, String), String> {
    let endpoint = settings.s3_endpoint.trim().trim_end_matches('/').to_string();
    if !endpoint.is_empty() {
        require_https(&endpoint)?;
    }
    let bucket = settings.s3_bucket.trim().to_string();
    let access = settings.s3_access_key.trim().to_string();
    let secret_key = secret("s3-secret");
    if endpoint.is_empty() || bucket.is_empty() || access.is_empty() || secret_key.is_empty() {
        return Err("S3 ayarları eksik: uç nokta, kova, erişim anahtarı ve gizli anahtar gerekli.".into());
    }
    Ok((endpoint, bucket, access, secret_key))
}

fn region(settings: &UserSettings) -> String {
    let r = settings.s3_region.trim();
    if r.is_empty() { "auto".into() } else { r.into() }
}

fn object_key(path: &Path, privacy: &str) -> String {
    let name: String = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "klip.mp4".into())
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '-' })
        .collect();
    // Liste dışı/özel: tahmin edilemeyen önek.
    let token = if privacy == "public" { String::new() } else { format!("{}/", random_token()) };
    format!("axt/{}/{token}{name}", Utc::now().format("%Y%m"))
}

fn random_token() -> String {
    let mut bytes = [0u8; 16];
    let seed = format!("{:?}{}{:?}", std::time::SystemTime::now(), std::process::id(), std::thread::current().id());
    bytes.copy_from_slice(&Sha256::digest(seed.as_bytes())[..16]);
    hex::encode(bytes)
}

fn s3_upload(settings: &UserSettings, path: &Path, privacy: &str, expiry_days: u32, expires_at: String) -> Result<Uploaded, String> {
    let (endpoint, bucket, access, secret_key) = s3_settings(settings)?;
    let region = region(settings);
    let creds = Credentials { access_key: &access, secret_key: &secret_key, region: &region };
    let key = object_key(path, privacy);
    let object_path = format!("/{bucket}/{key}");
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let len = file.metadata().map_err(|e| e.to_string())?.len();
    let now = Utc::now();
    let host = host_of(&endpoint);
    let headers = vec![
        ("content-type".to_string(), "video/mp4".to_string()),
        ("host".to_string(), host),
        ("x-amz-content-sha256".to_string(), "UNSIGNED-PAYLOAD".to_string()),
        ("x-amz-date".to_string(), now.format("%Y%m%dT%H%M%SZ").to_string()),
    ];
    let (sig, signed) = signature(&creds, "PUT", &object_path, &[], &headers, "UNSIGNED-PAYLOAD", now);
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(60 * 30))
        .build()
        .map_err(|e| e.to_string())?;
    let mut request = client
        .put(format!("{endpoint}{}", uri_encode(&object_path, true)))
        .header("Authorization", authorization(&creds, &sig, &signed, now))
        .header("content-length", len.to_string());
    for (k, v) in headers.iter().filter(|(k, _)| k != "host") {
        request = request.header(k, v);
    }
    let response = request
        .body(reqwest::blocking::Body::sized(file, len))
        .send()
        .map_err(|e| format!("Yükleme başarısız: {e}"))?;
    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().unwrap_or_default();
        return Err(format!("Depolama yüklemeyi reddetti ({status}): {}", text.chars().take(200).collect::<String>()));
    }
    let public = settings.s3_public_base.trim().trim_end_matches('/');
    if privacy != "private" && !public.is_empty() {
        let url = format!("{public}/{}", uri_encode(&key, true));
        return Ok(Uploaded { url, key, delete_at: expires_at, link_expires: String::new() });
    }
    // Özel ya da herkese açık adres yoksa: süreli imzalı bağlantı (en fazla 7 gün, yenilenebilir).
    let seconds = if expiry_days == 0 { MAX_PRESIGN } else { (expiry_days as u64 * 86400).min(MAX_PRESIGN) };
    let link_expires = (now + chrono::Duration::seconds(seconds as i64)).to_rfc3339();
    let url = presign_get(&creds, &endpoint, &object_path, seconds, now);
    Ok(Uploaded { url, key, delete_at: expires_at, link_expires })
}

/// Süresi dolan nesneyi siler (yalnızca S3 hedefi).
pub fn s3_delete(settings: &UserSettings, key: &str) -> Result<(), String> {
    let (endpoint, bucket, access, secret_key) = s3_settings(settings)?;
    let region = region(settings);
    let creds = Credentials { access_key: &access, secret_key: &secret_key, region: &region };
    let object_path = format!("/{bucket}/{key}");
    let now = Utc::now();
    let headers = vec![
        ("host".to_string(), host_of(&endpoint)),
        ("x-amz-content-sha256".to_string(), "UNSIGNED-PAYLOAD".to_string()),
        ("x-amz-date".to_string(), now.format("%Y%m%dT%H%M%SZ").to_string()),
    ];
    let (sig, signed) = signature(&creds, "DELETE", &object_path, &[], &headers, "UNSIGNED-PAYLOAD", now);
    let mut request = reqwest::blocking::Client::new()
        .delete(format!("{endpoint}{}", uri_encode(&object_path, true)))
        .header("Authorization", authorization(&creds, &sig, &signed, now));
    for (k, v) in headers.iter().filter(|(k, _)| k != "host") {
        request = request.header(k, v);
    }
    let response = request.send().map_err(|e| e.to_string())?;
    if response.status().is_success() || response.status().as_u16() == 404 {
        Ok(())
    } else {
        Err(format!("Silinemedi: {}", response.status()))
    }
}

/// Videonun yanındaki önizleme sayfası ve kapak resmi (yalnızca herkese açık S3 paylaşımında).
pub fn companion_keys(key: &str) -> [String; 2] {
    let stem = key.strip_suffix(".mp4").unwrap_or(key);
    [format!("{stem}.html"), format!("{stem}.jpg")]
}

/// Herkese açık S3 paylaşımı için Open Graph etiketli küçük bir oynatıcı sayfası yükler; Discord ve
/// diğer uygulamalar linki video önizlemesiyle gösterir. Sayfanın adresini döner.
pub fn publish_page(settings: &UserSettings, key: &str, video_url: &str, title: &str, thumbnail: Option<&Path>, size: (u32, u32)) -> Result<String, String> {
    let public = settings.s3_public_base.trim().trim_end_matches('/');
    if settings.share_target != "s3" || public.is_empty() {
        return Err("Önizleme sayfası yalnızca herkese açık S3 adresiyle yapılabilir.".into());
    }
    let [page_key, image_key] = companion_keys(key);
    let mut image_url = String::new();
    if let Some(thumb) = thumbnail.filter(|p| p.exists()) {
        let bytes = std::fs::read(thumb).map_err(|e| e.to_string())?;
        s3_put(settings, &image_key, bytes, "image/jpeg")?;
        image_url = format!("{public}/{}", uri_encode(&image_key, true));
    }
    let html = og_page(title, video_url, &image_url, size);
    s3_put(settings, &page_key, html.into_bytes(), "text/html; charset=utf-8")?;
    Ok(format!("{public}/{}", uri_encode(&page_key, true)))
}

fn html_escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

pub fn og_page(title: &str, video: &str, image: &str, (width, height): (u32, u32)) -> String {
    let title = html_escape(title);
    let video = html_escape(video);
    let image = html_escape(image);
    let image_tags = if image.is_empty() {
        String::new()
    } else {
        format!("<meta property=\"og:image\" content=\"{image}\">\n<meta name=\"twitter:image\" content=\"{image}\">\n")
    };
    format!(
        "<!doctype html>\n<html lang=\"tr\"><head><meta charset=\"utf-8\">\n\
<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n\
<title>{title}</title>\n\
<meta property=\"og:site_name\" content=\"AxT Capture\">\n\
<meta property=\"og:title\" content=\"{title}\">\n\
<meta property=\"og:type\" content=\"video.other\">\n\
<meta property=\"og:video\" content=\"{video}\">\n\
<meta property=\"og:video:secure_url\" content=\"{video}\">\n\
<meta property=\"og:video:type\" content=\"video/mp4\">\n\
<meta property=\"og:video:width\" content=\"{width}\">\n\
<meta property=\"og:video:height\" content=\"{height}\">\n\
<meta name=\"twitter:card\" content=\"player\">\n\
{image_tags}\
<style>html,body{{margin:0;height:100%;background:#000;color:#fff;font-family:system-ui,sans-serif}}\
main{{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}}\
video{{max-width:100%;max-height:85vh}}</style>\n\
</head><body><main><video src=\"{video}\" controls autoplay playsinline></video><div>{title}</div></main></body></html>\n"
    )
}

/// Bayt dizisini S3'e koyar (küçük dosyalar: sayfa, kapak resmi).
fn s3_put(settings: &UserSettings, key: &str, body: Vec<u8>, content_type: &str) -> Result<(), String> {
    let (endpoint, bucket, access, secret_key) = s3_settings(settings)?;
    let region = region(settings);
    let creds = Credentials { access_key: &access, secret_key: &secret_key, region: &region };
    let object_path = format!("/{bucket}/{key}");
    let now = Utc::now();
    let headers = vec![
        ("content-type".to_string(), content_type.to_string()),
        ("host".to_string(), host_of(&endpoint)),
        ("x-amz-content-sha256".to_string(), "UNSIGNED-PAYLOAD".to_string()),
        ("x-amz-date".to_string(), now.format("%Y%m%dT%H%M%SZ").to_string()),
    ];
    let (sig, signed) = signature(&creds, "PUT", &object_path, &[], &headers, "UNSIGNED-PAYLOAD", now);
    let mut request = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?
        .put(format!("{endpoint}{}", uri_encode(&object_path, true)))
        .header("Authorization", authorization(&creds, &sig, &signed, now));
    for (k, v) in headers.iter().filter(|(k, _)| k != "host") {
        request = request.header(k, v);
    }
    let response = request.body(body).send().map_err(|e| format!("Yükleme başarısız: {e}"))?;
    if response.status().is_success() {
        Ok(())
    } else {
        Err(format!("Depolama yüklemeyi reddetti ({})", response.status()))
    }
}

/// Özel S3 bağlantısını yeniler (imzalı bağlantılar en fazla 7 gün geçerlidir).
pub fn refresh_link(settings: &UserSettings, key: &str) -> Result<(String, String), String> {
    let (endpoint, bucket, access, secret_key) = s3_settings(settings)?;
    let region = region(settings);
    let creds = Credentials { access_key: &access, secret_key: &secret_key, region: &region };
    let now = Utc::now();
    let url = presign_get(&creds, &endpoint, &format!("/{bucket}/{key}"), MAX_PRESIGN, now);
    Ok((url, (now + chrono::Duration::seconds(MAX_PRESIGN as i64)).to_rfc3339()))
}

// ---------------------------------------------------------------------------
// Kendi HTTP sunucun
// ---------------------------------------------------------------------------

fn http_upload(settings: &UserSettings, path: &Path, privacy: &str, expiry_days: u32, expires_at: String) -> Result<Uploaded, String> {
    let url = settings.share_http_url.trim();
    if url.is_empty() {
        return Err("Sunucu adresi ayarlanmadı.".into());
    }
    require_https(url)?;
    let part = reqwest::blocking::multipart::Part::file(path)
        .map_err(|e| e.to_string())?
        .mime_str("video/mp4")
        .map_err(|e| e.to_string())?;
    let form = reqwest::blocking::multipart::Form::new()
        .text("privacy", privacy.to_string())
        .text("expires_days", expiry_days.to_string())
        .part("file", part);
    let mut request = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(60 * 30))
        .build()
        .map_err(|e| e.to_string())?
        .post(url)
        .multipart(form);
    let token = secret("http-token");
    if !token.is_empty() {
        request = request.bearer_auth(token);
    }
    let response = request.send().map_err(|e| format!("Yükleme başarısız: {e}"))?;
    let status = response.status();
    let text = response.text().unwrap_or_default();
    if !status.is_success() {
        return Err(format!("Sunucu yüklemeyi reddetti ({status}): {}", text.chars().take(200).collect::<String>()));
    }
    let link = link_from_response(&text).ok_or("Sunucu yanıtında bağlantı yok (JSON \"url\" ya da düz metin bekleniyor).")?;
    // Sunucu süreyi kendisi uygular (expires_days alanı gönderildi).
    Ok(Uploaded { url: link, key: String::new(), delete_at: expires_at, link_expires: String::new() })
}

/// Yanıttan bağlantı: JSON `url`/`link` alanı ya da metindeki ilk http(s) adresi.
pub fn link_from_response(text: &str) -> Option<String> {
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(text) {
        for key in ["url", "link", "share_url", "shareUrl"] {
            if let Some(s) = value.get(key).and_then(|v| v.as_str()) {
                return Some(s.to_string());
            }
        }
    }
    text.split_whitespace()
        .find(|w| w.starts_with("https://") || w.starts_with("http://"))
        .map(|w| w.trim_matches(|c: char| c == '"' || c == '\'' || c == ',').to_string())
}

// ---------------------------------------------------------------------------
// Otomatik yükleme kuyruğu ("oyun kapanınca")
// ---------------------------------------------------------------------------

static PENDING: Mutex<VecDeque<String>> = Mutex::new(VecDeque::new());

pub fn queue_for_later(clip_id: &str) {
    if let Ok(mut q) = PENDING.lock() {
        if !q.iter().any(|id| id == clip_id) {
            q.push_back(clip_id.to_string());
        }
    }
}

pub fn take_pending() -> Vec<String> {
    PENDING.lock().map(|mut q| q.drain(..).collect()).unwrap_or_default()
}

/// Dosyayı Windows panosuna kopyalar (Discord'a / Gezgin'e yapıştırılabilir).
pub fn copy_file_to_clipboard(path: &str) -> Result<(), String> {
    let escaped = path.replace('\'', "''");
    let status = crate::capture::hidden("powershell")
        .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &format!("Set-Clipboard -LiteralPath '{escaped}'")])
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() { Ok(()) } else { Err("Panoya kopyalanamadı.".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    /// G3: düz sırlar keyring'e taşınır, dosyaya ve ön yüze (serileştirme) hiç yazılmaz.
    #[test]
    fn plain_secrets_move_to_keyring_and_never_serialize() {
        // Eski dosya: tüm ayarlar + düz sırlar.
        let mut raw = serde_json::to_value(UserSettings::default()).unwrap();
        let map = raw.as_object_mut().unwrap();
        map.insert("discordWebhook".into(), "https://discord.com/api/webhooks/1/x".into());
        map.insert("nimApiKey".into(), "nvapi-1".into());
        map.insert("steamApiKey".into(), " ABC ".into());
        map.insert("obsPassword".into(), "obs-gizli".into());
        map.insert("youtubeClientSecret".into(), "yt-gizli".into());
        let old = raw.to_string();
        let mut s: UserSettings = serde_json::from_str(&old).unwrap();
        assert_eq!(s.discord_webhook, "https://discord.com/api/webhooks/1/x");
        let stored = std::cell::RefCell::new(Vec::new());
        assert!(migrate_secrets(&mut s, |n, v| {
            stored.borrow_mut().push((n.to_string(), v.to_string()));
            Ok(())
        }));
        assert_eq!(stored.borrow().len(), 5);
        assert!(stored.borrow().contains(&(STEAM_API_KEY.to_string(), "ABC".to_string())));
        assert!(s.discord_webhook.is_empty() && s.nim_api_key.is_empty() && s.steam_api_key.is_empty());
        // İkinci açılış: taşınacak bir şey yok, dosya yeniden yazılmaz.
        assert!(!migrate_secrets(&mut s, |_, _| Ok(())));

        // Keyring'e yazılamazsa değer bellekte kalır ama yine de serileştirilmez.
        let mut s: UserSettings = serde_json::from_str(&old).unwrap();
        assert!(!migrate_secrets(&mut s, |_, _| Err("yok".into())));
        assert_eq!(s.nim_api_key, "nvapi-1");
        let text = serde_json::to_string(&s).unwrap();
        for key in ["discordWebhook", "nimApiKey", "steamApiKey", "obsPassword", "youtubeClientSecret", "nvapi-1", "webhooks", "gizli"] {
            assert!(!text.contains(key), "{key} serileştirilmemeli");
        }
    }

    fn example() -> (Credentials<'static>, DateTime<Utc>) {
        (
            Credentials {
                access_key: "AKIAIOSFODNN7EXAMPLE",
                secret_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
                region: "us-east-1",
            },
            Utc.with_ymd_and_hms(2013, 5, 24, 0, 0, 0).unwrap(),
        )
    }

    /// AWS belgelerindeki "GET Object" örneği (SigV4, başlıkla imza).
    #[test]
    fn sigv4_matches_aws_get_object_example() {
        let (creds, now) = example();
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
        let headers = vec![
            ("host".to_string(), "examplebucket.s3.amazonaws.com".to_string()),
            ("range".to_string(), "bytes=0-9".to_string()),
            ("x-amz-content-sha256".to_string(), empty.to_string()),
            ("x-amz-date".to_string(), "20130524T000000Z".to_string()),
        ];
        let (sig, signed) = signature(&creds, "GET", "/test.txt", &[], &headers, empty, now);
        assert_eq!(signed, "host;range;x-amz-content-sha256;x-amz-date");
        assert_eq!(sig, "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
    }

    /// AWS belgelerindeki imzalı bağlantı (presigned URL) örneği.
    #[test]
    fn presign_matches_aws_example() {
        let (creds, now) = example();
        let url = presign_get(&creds, "https://examplebucket.s3.amazonaws.com", "/test.txt", 86400, now);
        assert!(url.ends_with("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"), "{url}");
    }

    #[test]
    fn link_parsing() {
        assert_eq!(link_from_response("{\"url\":\"https://x.y/a.mp4\"}").as_deref(), Some("https://x.y/a.mp4"));
        assert_eq!(link_from_response("Tamam: https://x.y/b.mp4\n").as_deref(), Some("https://x.y/b.mp4"));
        assert_eq!(link_from_response("hata"), None);
    }

    #[test]
    fn uri_encoding_keeps_slash_in_paths() {
        assert_eq!(uri_encode("/b/axt/a b+c.mp4", true), "/b/axt/a%20b%2Bc.mp4");
        assert_eq!(uri_encode("a/b", false), "a%2Fb");
    }
}

#[cfg(test)]
mod live {
    use super::*;

    #[test]
    fn clips_and_keys_are_never_sent_over_plain_http() {
        for ok in ["https://sunucu.com/x", "http://127.0.0.1:9000", "http://localhost:80/a", "http://[::1]:9000"] {
            assert!(require_https(ok).is_ok(), "{ok}");
        }
        for bad in ["http://sunucu.com", "http://localhost.kotu.com", "http://127.0.0.1@kotu.com/", "ftp://x.com", "sunucu.com", ""] {
            assert!(require_https(bad).is_err(), "{bad}");
        }
        // Üç gönderim yolu da denetler. Adres kapalı: denetim olmasa hata "bağlanılamadı" olurdu.
        let url = "http://sunucu.invalid/yukle".to_string();
        let file = std::env::temp_dir().join(format!("axt-https-{}.mp4", std::process::id()));
        std::fs::write(&file, b"x").unwrap();
        let http = UserSettings { share_target: "http".into(), share_http_url: url.clone(), ..Default::default() };
        let s3 = UserSettings { share_target: "s3".into(), s3_endpoint: url.clone(), ..Default::default() };
        for (name, error) in [
            ("http", upload(&http, &file, "unlisted", 0).map(|_| ()).unwrap_err()),
            ("s3", upload(&s3, &file, "unlisted", 0).map(|_| ()).unwrap_err()),
            ("discord", crate::share::post_clip(&url, &file.to_string_lossy(), String::new()).unwrap_err()),
        ] {
            assert!(error.contains("https"), "{name}: {error}");
        }
        let _ = std::fs::remove_file(&file);
    }

    /// Yerel test sunucusuna gerçek yükleme (AXT_HTTP_TEST=<adres>, AXT_SAMPLE_CLIP=<mp4>).
    #[test]
    fn http_upload_round_trip() {
        let (Ok(url), Ok(sample)) = (std::env::var("AXT_HTTP_TEST"), std::env::var("AXT_SAMPLE_CLIP")) else { return };
        let mut settings = UserSettings::default();
        settings.share_target = "http".into();
        settings.share_http_url = url;
        let done = upload(&settings, Path::new(&sample), "unlisted", 14).expect("yükleme");
        println!("bağlantı: {} · silinme: {}", done.url, done.delete_at);
        assert!(done.url.starts_with("http://127.0.0.1"));
        assert!(!done.delete_at.is_empty());
    }
}
