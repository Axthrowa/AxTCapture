//! FAZ C1 · Varlık paketleri ve çevrimiçi varlık arama (GIPHY, Pixabay).
//!
//! - Paket manifesti (`packs.json`) ayarlanabilir bir adresten okunur; her paket dosya listesi +
//!   zorunlu sha256 ile indirilir ve `<editör kökü>/assets/<paket>/` altına yazılır.
//! - GIPHY (GIF / sticker) ve Pixabay (yeşil ekran videoları) aramaları burada yapılır; sonuçlar
//!   tek bir biçime (`RemoteAsset`) çevrilir. Seçilen dosya yerele indirilir ki proje taşınabilir kalsın.
//! - Hiçbir varlık uygulamaya gömülmez; lisans/atıf bilgisi her dosyanın yanında saklanır.

use crate::engine::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PackFile {
    pub name: String,
    pub url: String,
    pub sha256: String,
    /// "video" | "gif" | "image" | "audio"
    pub kind: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Pack {
    pub id: String,
    pub name: String,
    /// "chroma" | "gif" | "sticker" | "sfx" | "music"
    pub category: String,
    pub version: String,
    pub license: String,
    pub author: String,
    pub source_url: String,
    pub thumbnail: String,
    pub size: u64,
    pub files: Vec<PackFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RemoteAsset {
    pub id: String,
    pub title: String,
    pub preview: String,
    /// Fareyle üzerine gelince oynatılacak küçük video (varsa)
    pub preview_video: String,
    pub url: String,
    pub width: u32,
    pub height: u32,
    pub duration: f64,
    pub kind: String,
    pub license: String,
    pub author: String,
    pub source: String,
}

fn assets_root(app: &AppHandle) -> PathBuf {
    let dir = app.state::<Engine>().editor_root().join("assets");
    let _ = fs::create_dir_all(&dir);
    dir
}

/// Dosya / klasör adını güvenli hale getirir (yol ayırıcı, `..`, Windows'ta yasak karakter yok).
pub fn safe_name(raw: &str) -> String {
    let mut out: String = raw
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | ' ') { c } else { '_' })
        .collect();
    while out.contains("..") {
        out = out.replace("..", ".");
    }
    let out = out.trim_matches(|c| c == '.' || c == ' ').to_string();
    if out.is_empty() { "dosya".into() } else { out.chars().take(120).collect() }
}

/// Yalnızca https adreslerinden indirilir.
pub fn check_url(url: &str) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Yalnızca https adreslerinden indirilebilir.".into());
    }
    Ok(())
}

/// İndirilen dosyanın özeti beklenenle aynı değilse dosyayı siler ve hata döner.
pub(crate) fn verify_sha256(path: &Path, sha: &str, label: &str) -> Result<(), String> {
    if sha256_file(path)?.eq_ignore_ascii_case(sha) {
        return Ok(());
    }
    let _ = fs::remove_file(path);
    Err(format!("Doğrulama başarısız (sha256 uyuşmuyor): {label}"))
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(hex::encode(h.finalize()))
}

/// Paket listesi herhangi bir adresten gelebilir: her dosyanın sha256 özeti verilmiş olmalı.
fn require_hashes(pack: &Pack) -> Result<(), String> {
    match pack.files.iter().find(|f| f.sha256.len() != 64 || !f.sha256.bytes().all(|b| b.is_ascii_hexdigit())) {
        Some(f) => Err(format!("Paket indirilmedi: \"{}\" için sha256 özeti yok ya da geçersiz.", f.name)),
        None => Ok(()),
    }
}

fn client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .user_agent("AxTCapture")
        .build()
        .map_err(|e| e.to_string())
}

fn get_json(url: &str) -> Result<serde_json::Value, String> {
    check_url(url)?;
    let resp = client()?.get(url).send().map_err(|e| format!("Bağlanılamadı: {e}"))?;
    let status = resp.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err("API anahtarı geçersiz ya da yetkisiz.".into());
    }
    if !status.is_success() {
        return Err(format!("Sunucu hatası ({status})"));
    }
    resp.json().map_err(|e| format!("Yanıt okunamadı: {e}"))
}

fn download_to(app: &AppHandle, url: &str, target: &Path, sha: &str, label: &str) -> Result<u64, String> {
    check_url(url)?;
    let mut resp = client()?.get(url).send().map_err(|e| format!("İndirilemedi: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("İndirilemedi ({}): {url}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    if let Some(dir) = target.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = target.with_extension("part");
    let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 256 * 1024];
    let mut got = 0u64;
    let mut last = std::time::Instant::now();
    loop {
        let n = resp.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        got += n as u64;
        if let Err(e) = crate::jobs::check() {
            drop(file);
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }
        if last.elapsed().as_millis() > 200 {
            last = std::time::Instant::now();
            let v = if total > 0 { got as f64 / total as f64 } else { 0.0 };
            crate::jobs::progress(v);
            let _ = app.emit("assets-progress", serde_json::json!({ "label": label, "value": v, "bytes": got }));
        }
    }
    drop(file);
    if !sha.is_empty() {
        verify_sha256(&tmp, sha, label)?;
    }
    fs::rename(&tmp, target).map_err(|e| e.to_string())?;
    Ok(got)
}

fn dir_size(dir: &Path) -> u64 {
    let mut total = 0;
    if let Ok(rd) = fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            total += if p.is_dir() { dir_size(&p) } else { e.metadata().map(|m| m.len()).unwrap_or(0) };
        }
    }
    total
}

// ---------------- GIPHY / Pixabay sonuç dönüştürme ----------------

/// GIPHY yanıtı → ortak biçim. Şeffaflık için animasyonlu WebP tercih edilir (GIF tek bit alfa).
pub fn parse_giphy(v: &serde_json::Value, kind: &str) -> Vec<RemoteAsset> {
    let s = |x: &serde_json::Value| x.as_str().unwrap_or("").to_string();
    let n = |x: &serde_json::Value| x.as_str().and_then(|t| t.parse::<u32>().ok()).unwrap_or(0);
    v["data"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|g| {
                    let orig = &g["images"]["original"];
                    let url = if orig["webp"].is_string() { s(&orig["webp"]) } else { s(&orig["url"]) };
                    if url.is_empty() {
                        return None;
                    }
                    let small = &g["images"]["fixed_width_small"];
                    let preview = [&small["webp"], &small["url"], &g["images"]["preview_gif"]["url"]]
                        .iter()
                        .map(|x| s(*x))
                        .find(|x| !x.is_empty())
                        .unwrap_or_else(|| url.clone());
                    Some(RemoteAsset {
                        id: s(&g["id"]),
                        title: s(&g["title"]),
                        preview,
                        preview_video: String::new(),
                        url,
                        width: n(&orig["width"]),
                        height: n(&orig["height"]),
                        duration: 0.0,
                        kind: kind.into(),
                        license: "GIPHY Kullanım Koşulları".into(),
                        author: s(&g["username"]),
                        source: s(&g["url"]),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Pixabay video yanıtı → ortak biçim (önizleme için en küçük kopya, indirme için "small"/"medium").
pub fn parse_pixabay_videos(v: &serde_json::Value) -> Vec<RemoteAsset> {
    let s = |x: &serde_json::Value| x.as_str().unwrap_or("").to_string();
    v["hits"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|h| {
                    let vids = &h["videos"];
                    let pick = ["medium", "small", "large", "tiny"].iter().map(|k| &vids[*k]).find(|x| x["url"].as_str().map(|u| !u.is_empty()).unwrap_or(false))?;
                    let tiny = &vids["tiny"];
                    let thumb = [&tiny["thumbnail"], &vids["small"]["thumbnail"], &vids["medium"]["thumbnail"]]
                        .iter()
                        .map(|x| s(*x))
                        .find(|x| !x.is_empty())
                        .unwrap_or_default();
                    Some(RemoteAsset {
                        id: h["id"].as_u64().map(|x| x.to_string()).unwrap_or_default(),
                        title: s(&h["tags"]),
                        preview: thumb,
                        preview_video: s(&tiny["url"]),
                        url: s(&pick["url"]),
                        width: pick["width"].as_u64().unwrap_or(0) as u32,
                        height: pick["height"].as_u64().unwrap_or(0) as u32,
                        duration: h["duration"].as_f64().unwrap_or(0.0),
                        kind: "video".into(),
                        license: "Pixabay İçerik Lisansı".into(),
                        author: s(&h["user"]),
                        source: s(&h["pageURL"]),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Freesound yanıtı → ortak biçim (yalnızca CC0 aranır; önizleme MP3'ü indirilir).
pub fn parse_freesound(v: &serde_json::Value, kind: &str) -> Vec<RemoteAsset> {
    let s = |x: &serde_json::Value| x.as_str().unwrap_or("").to_string();
    v["results"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|r| {
                    let p = &r["previews"];
                    let url = [&p["preview-hq-mp3"], &p["preview-lq-mp3"], &p["preview-hq-ogg"]].iter().map(|x| s(*x)).find(|x| !x.is_empty())?;
                    Some(RemoteAsset {
                        id: r["id"].as_u64().map(|x| x.to_string()).unwrap_or_default(),
                        title: s(&r["name"]),
                        preview: String::new(),
                        preview_video: String::new(),
                        url,
                        width: 0,
                        height: 0,
                        duration: r["duration"].as_f64().unwrap_or(0.0),
                        kind: kind.into(),
                        license: if s(&r["license"]).contains("publicdomain/zero") { "CC0".into() } else { s(&r["license"]) },
                        author: s(&r["username"]),
                        source: s(&r["url"]),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            b' ' => "+".to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

pub fn search_url(provider: &str, kind: &str, query: &str, key: &str, page: u32) -> Result<String, String> {
    if key.trim().is_empty() {
        return Err(match provider {
            "giphy" => "GIPHY API anahtarı gerekli (developers.giphy.com → ücretsiz anahtar).".into(),
            "freesound" => "Freesound API anahtarı gerekli (freesound.org/apiv2/apply → ücretsiz anahtar).".into(),
            _ => "Pixabay API anahtarı gerekli (pixabay.com/api/docs → ücretsiz anahtar).".into(),
        });
    }
    let q = query.trim();
    match provider {
        "giphy" => {
            let base = if kind == "sticker" { "stickers" } else { "gifs" };
            let offset = page.saturating_sub(1) * 24;
            Ok(if q.is_empty() {
                format!("https://api.giphy.com/v1/{base}/trending?api_key={}&limit=24&offset={offset}&rating=pg-13", enc(key))
            } else {
                format!("https://api.giphy.com/v1/{base}/search?api_key={}&q={}&limit=24&offset={offset}&rating=pg-13&lang=tr", enc(key), enc(q))
            })
        }
        "pixabay" => {
            let q = if q.is_empty() { "green screen".to_string() } else if q.to_lowercase().contains("green") || q.contains("yeşil") { q.to_string() } else { format!("green screen {q}") };
            Ok(format!("https://pixabay.com/api/videos/?key={}&q={}&per_page=24&page={}&safesearch=true", enc(key), enc(&q), page.max(1)))
        }
        "freesound" => {
            // Yalnızca CC0 (kamu malı): atıf zorunluluğu yok, videoda serbestçe kullanılır
            let mut filter = String::from("license:\"Creative Commons 0\"");
            if kind == "music" {
                filter.push_str(" duration:[15 TO 300]");
            } else {
                filter.push_str(" duration:[0 TO 15]");
            }
            let q = if q.is_empty() { if kind == "music" { "loop" } else { "whoosh" } } else { q };
            Ok(format!(
                "https://freesound.org/apiv2/search/text/?query={}&filter={}&fields=id,name,duration,username,license,previews,url&page_size=24&page={}&token={}",
                enc(q),
                enc(&filter),
                page.max(1),
                enc(key)
            ))
        }
        _ => Err(format!("Bilinmeyen kaynak: {provider}")),
    }
}

// ---------------- Komutlar ----------------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchArgs {
    pub provider: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub query: String,
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub page: u32,
}

#[tauri::command]
pub async fn assets_search(args: SearchArgs) -> Result<Vec<RemoteAsset>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let url = search_url(&args.provider, &args.kind, &args.query, &args.key, args.page)?;
        let v = get_json(&url)?;
        Ok(match args.provider.as_str() {
            "giphy" => parse_giphy(&v, if args.kind == "sticker" { "sticker" } else { "gif" }),
            "freesound" => parse_freesound(&v, if args.kind == "music" { "music" } else { "sfx" }),
            _ => parse_pixabay_videos(&v),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchArgs {
    pub url: String,
    /// "gif" | "sticker" | "chroma" — alt klasör
    pub folder: String,
    pub name: String,
    #[serde(default)]
    pub license: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub source: String,
}

/// Tek bir çevrimiçi varlığı yerele indirir; aynı dosya varsa yeniden indirmez. Dosya yolunu döner.
#[tauri::command]
pub async fn assets_fetch(app: AppHandle, args: FetchArgs) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ext = args.url.split('?').next().and_then(|u| u.rsplit('.').next()).filter(|e| e.len() <= 4).unwrap_or("bin").to_lowercase();
        let dir = assets_root(&app).join("online").join(safe_name(&args.folder));
        let target = dir.join(format!("{}.{ext}", safe_name(&args.name)));
        if !target.exists() {
            download_to(&app, &args.url, &target, "", &args.name)?;
            let meta = serde_json::json!({ "license": args.license, "author": args.author, "source": args.source, "url": args.url });
            let _ = fs::write(target.with_extension(format!("{ext}.json")), meta.to_string());
        }
        Ok(target.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn assets_manifest(url: String) -> Result<Vec<Pack>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let v = get_json(&url)?;
        let list = if v.is_array() { v } else { v["packs"].clone() };
        serde_json::from_value(list).map_err(|e| format!("Manifest biçimi hatalı: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPack {
    pub pack: Pack,
    pub path: String,
    pub size: u64,
}

fn installed(app: &AppHandle) -> Vec<InstalledPack> {
    let root = assets_root(app).join("packs");
    let mut out = Vec::new();
    if let Ok(rd) = fs::read_dir(&root) {
        for e in rd.flatten() {
            let p = e.path();
            let Ok(text) = fs::read_to_string(p.join("pack.json")) else { continue };
            let Ok(pack) = serde_json::from_str::<Pack>(&text) else { continue };
            out.push(InstalledPack { size: dir_size(&p), path: p.to_string_lossy().to_string(), pack });
        }
    }
    out.sort_by(|a, b| a.pack.name.cmp(&b.pack.name));
    out
}

#[tauri::command]
pub async fn assets_installed(app: AppHandle) -> Result<serde_json::Value, String> {
    let list = installed(&app);
    let online = dir_size(&assets_root(&app).join("online"));
    Ok(serde_json::json!({ "packs": list, "onlineBytes": online, "root": assets_root(&app) }))
}

#[tauri::command]
pub async fn assets_install(app: AppHandle, pack: Pack) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if pack.id.trim().is_empty() || pack.files.is_empty() {
            return Err("Paket boş ya da kimliği yok.".into());
        }
        require_hashes(&pack)?;
        crate::jobs::run("download", &pack.name, || {
            let dir = assets_root(&app).join("packs").join(safe_name(&pack.id));
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            for (i, f) in pack.files.iter().enumerate() {
                crate::jobs::step(i, pack.files.len())?;
                let target = dir.join(safe_name(&f.name));
                if target.exists() && sha256_file(&target).is_ok_and(|h| h.eq_ignore_ascii_case(&f.sha256)) {
                    continue;
                }
                let label = format!("{} ({}/{})", pack.name, i + 1, pack.files.len());
                download_to(&app, &f.url, &target, &f.sha256, &label)?;
            }
            let json = serde_json::to_string_pretty(&pack).map_err(|e| e.to_string())?;
            fs::write(dir.join("pack.json"), json).map_err(|e| e.to_string())?;
            Ok(dir.to_string_lossy().to_string())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn assets_remove(app: AppHandle, id: String) -> Result<(), String> {
    let dir = assets_root(&app).join("packs").join(safe_name(&id));
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// FAZ N · Lisanslar ekranı: indirilen çevrimiçi varlıkların yan dosyalarındaki (`*.json`) lisans/atıf
/// bilgisi kaynak + lisans başına toplanır. (kaynak, lisans, sayı, yazarlar)
pub fn summarize_licenses(metas: &[serde_json::Value]) -> Vec<serde_json::Value> {
    let mut groups: Vec<(String, String, usize, Vec<String>)> = Vec::new();
    for m in metas {
        let get = |k: &str| m.get(k).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        let (source, license, author) = (get("source"), get("license"), get("author"));
        let source = if source.is_empty() { "Bilinmeyen kaynak".to_string() } else { source };
        let license = if license.is_empty() { "Belirtilmemiş".to_string() } else { license };
        match groups.iter_mut().find(|g| g.0 == source && g.1 == license) {
            Some(g) => {
                g.2 += 1;
                if !author.is_empty() && !g.3.contains(&author) {
                    g.3.push(author);
                }
            }
            None => groups.push((source, license, 1, if author.is_empty() { vec![] } else { vec![author] })),
        }
    }
    groups.sort_by(|a, b| b.2.cmp(&a.2));
    groups
        .into_iter()
        .map(|(source, license, count, authors)| serde_json::json!({ "source": source, "license": license, "count": count, "authors": authors }))
        .collect()
}

#[tauri::command]
pub async fn assets_licenses(app: AppHandle) -> Result<serde_json::Value, String> {
    let root = assets_root(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let mut metas = Vec::new();
        let mut stack = vec![root.join("online")];
        while let Some(dir) = stack.pop() {
            let Ok(rd) = fs::read_dir(&dir) else { continue };
            for e in rd.flatten() {
                let p = e.path();
                if p.is_dir() {
                    stack.push(p);
                } else if p.extension().is_some_and(|x| x == "json") {
                    if let Some(v) = fs::read_to_string(&p).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()) {
                        metas.push(v);
                    }
                }
            }
        }
        let packs: Vec<serde_json::Value> = fs::read_dir(root.join("packs"))
            .map(|rd| {
                rd.flatten()
                    .filter_map(|e| fs::read_to_string(e.path().join("pack.json")).ok())
                    .filter_map(|t| serde_json::from_str::<Pack>(&t).ok())
                    .map(|p| serde_json::json!({ "name": p.name, "license": p.license, "author": p.author, "source": p.source_url, "files": p.files.len() }))
                    .collect()
            })
            .unwrap_or_default();
        serde_json::json!({ "online": summarize_licenses(&metas), "packs": packs })
    })
    .await
    .map_err(|e| e.to_string())
}

/// Sürüm ve kullanılan araçların sürümleri (Hakkında ekranı).
#[tauri::command]
pub async fn app_info() -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(|| {
        let probe = crate::ffmpeg::probe();
        serde_json::json!({ "version": env!("CARGO_PKG_VERSION"), "ffmpeg": probe.version, "ffmpegProbe": probe })
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_and_urls_are_sanitized() {
        assert_eq!(safe_name("../../evil\\x:y"), "_._evil_x_y");
        assert_eq!(safe_name("  "), "dosya");
        assert_eq!(safe_name("Patlama 01.mp4"), "Patlama 01.mp4");
        assert!(check_url("http://x.com/a").is_err());
        assert!(check_url("https://x.com/a").is_ok());
    }

    #[test]
    fn search_urls() {
        let u = search_url("giphy", "sticker", "gg wp", "K", 2).unwrap();
        assert!(u.starts_with("https://api.giphy.com/v1/stickers/search?api_key=K&q=gg+wp&limit=24&offset=24"), "{u}");
        let t = search_url("giphy", "gif", "", "K", 1).unwrap();
        assert!(t.contains("/gifs/trending"), "{t}");
        let p = search_url("pixabay", "video", "patlama", "K", 1).unwrap();
        assert!(p.contains("q=green+screen+patlama"), "{p}");
        assert!(search_url("giphy", "gif", "x", "", 1).is_err());
    }

    #[test]
    fn giphy_and_pixabay_responses_are_normalized() {
        let g = serde_json::json!({ "data": [
            { "id": "a1", "title": "GG", "username": "u", "url": "https://giphy.com/gifs/a1",
              "images": { "original": { "url": "https://media.giphy.com/a1.gif", "webp": "https://media.giphy.com/a1.webp", "width": "480", "height": "270" },
                          "fixed_width_small": { "url": "https://media.giphy.com/a1s.gif" } } },
            { "id": "bad", "images": {} }
        ]});
        let r = parse_giphy(&g, "sticker");
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].url, "https://media.giphy.com/a1.webp");
        assert_eq!(r[0].preview, "https://media.giphy.com/a1s.gif");
        assert_eq!((r[0].width, r[0].height), (480, 270));
        let p = serde_json::json!({ "hits": [ { "id": 7, "tags": "green screen, explosion", "duration": 6, "user": "x", "pageURL": "https://pixabay.com/videos/7",
            "videos": { "medium": { "url": "https://cdn.pixabay.com/m.mp4", "width": 1280, "height": 720, "thumbnail": "https://cdn.pixabay.com/m.jpg" },
                        "tiny": { "url": "https://cdn.pixabay.com/t.mp4", "thumbnail": "https://cdn.pixabay.com/t.jpg" } } } ] });
        let v = parse_pixabay_videos(&p);
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].url, "https://cdn.pixabay.com/m.mp4");
        assert_eq!(v[0].preview, "https://cdn.pixabay.com/t.jpg");
        assert_eq!(v[0].duration, 6.0);
        assert_eq!(v[0].preview_video, "https://cdn.pixabay.com/t.mp4");
    }

    #[test]
    fn freesound_search_and_parse() {
        let u = search_url("freesound", "sfx", "whoosh", "K", 2).unwrap();
        assert!(u.contains("query=whoosh"), "{u}");
        assert!(u.contains("Creative+Commons+0"), "{u}");
        assert!(u.contains("duration%3A%5B0+TO+15%5D"), "{u}");
        assert!(u.ends_with("page=2&token=K"), "{u}");
        let m = search_url("freesound", "music", "", "K", 1).unwrap();
        assert!(m.contains("query=loop") && m.contains("15+TO+300"), "{m}");
        let v = serde_json::json!({ "results": [
            { "id": 9, "name": "Whoosh 1", "duration": 1.2, "username": "a", "license": "http://creativecommons.org/publicdomain/zero/1.0/", "url": "https://freesound.org/s/9/",
              "previews": { "preview-hq-mp3": "https://cdn.freesound.org/p/9-hq.mp3" } },
            { "id": 10, "name": "no preview", "previews": {} }
        ]});
        let r = parse_freesound(&v, "sfx");
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].url, "https://cdn.freesound.org/p/9-hq.mp3");
        assert_eq!(r[0].license, "CC0");
        assert_eq!(r[0].duration, 1.2);
    }

    #[test]
    fn wrong_digest_is_rejected_and_removed() {
        let file = std::env::temp_dir().join(format!("axt-ozet-{}.part", std::process::id()));
        fs::write(&file, b"abc").unwrap();
        // "abc" metninin SHA-256 özeti (FIPS 180-2 örneği)
        verify_sha256(&file, "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD", "x").unwrap();
        assert!(file.exists());
        assert!(verify_sha256(&file, &"0".repeat(64), "x").is_err());
        assert!(!file.exists(), "doğrulanmayan dosya diskte kalmamalı");
    }

    #[test]
    fn pack_without_a_full_hash_is_refused() {
        let pack = |hash: &str| Pack { files: vec![PackFile { name: "boom.mp4".into(), sha256: hash.into(), ..Default::default() }], ..Default::default() };
        assert!(require_hashes(&pack(&"aB".repeat(32))).is_ok());
        for bad in ["", "abc", &"zz".repeat(32)] {
            assert!(require_hashes(&pack(bad)).unwrap_err().contains("boom.mp4"), "{bad}");
        }
    }

    #[test]
    fn pack_manifest_parses_with_defaults() {
        let packs: Vec<Pack> = serde_json::from_value(serde_json::json!([{ "id": "fx1", "name": "Efektler", "category": "chroma",
            "files": [{ "name": "boom.mp4", "url": "https://example.com/boom.mp4" }] }])).unwrap();
        assert_eq!(packs[0].files[0].sha256, "");
        assert_eq!(packs[0].files.len(), 1);
    }

    #[test]
    fn licenses_grouped_by_source() {
        let m = |s: &str, l: &str, a: &str| serde_json::json!({ "source": s, "license": l, "author": a });
        let r = summarize_licenses(&[m("GIPHY", "GIPHY Kullanım Koşulları", "x"), m("Freesound", "CC0", "a"), m("Freesound", "CC0", "b"), m("Freesound", "CC0", "a"), serde_json::json!({})]);
        assert_eq!(r[0]["source"], "Freesound");
        assert_eq!(r[0]["count"], 3);
        assert_eq!(r[0]["authors"].as_array().unwrap().len(), 2);
        assert_eq!(r.len(), 3);
        assert_eq!(r[2]["license"], "Belirtilmemiş");
    }
}
