//! Yerel depolama sınırı ve "şu kadar gün sonra sil" (Medal: Local Storage Limit).
//! FAZ K8: favoriler ve albümdeki klipler korunur, çok izli MKV'ler de sayılır, ayar açıksa
//! dosyalar Geri Dönüşüm Kutusu'na gider; küçük resim de videoyla birlikte kaldırılır.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::models::UserSettings;

const VIDEO: [&str; 4] = ["mp4", "mkv", "mov", "webm"];

/// Aday (yol, boyut, değişiklik zamanı) listesinden silinecekleri seçer: önce yaşı geçenler,
/// sonra toplam sınırın altına inene dek en eskiler.
pub fn pick_deletions(mut files: Vec<(PathBuf, u64, u64)>, now: u64, max_age: u64, cap: u64) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if max_age > 0 {
        files.retain(|(path, _, age)| {
            if now.saturating_sub(*age) > max_age {
                out.push(path.clone());
                false
            } else {
                true
            }
        });
    }
    let mut total: u64 = files.iter().map(|(_, len, _)| *len).sum();
    files.sort_by_key(|(_, _, age)| *age);
    let mut i = 0;
    while cap > 0 && total > cap && i < files.len() {
        out.push(files[i].0.clone());
        total = total.saturating_sub(files[i].1);
        i += 1;
    }
    out
}

struct Meta {
    session: bool,
    protected: bool,
}

/// Kütüphane okunamıyorsa `None`: hangi klibin korunduğu bilinmeden hiçbir şey silinmez.
fn library(root: &Path) -> Option<Vec<(String, Meta)>> {
    let path = root.join("clips.json");
    let clips: Vec<serde_json::Value> = crate::engine::fs_atomic::read_json_or_recover(&path);
    if crate::engine::fs_atomic::is_blocked(&path) {
        return None;
    }
    let lib = clips
        .iter()
        .filter_map(|clip| {
            let path = clip.get("path")?.as_str()?.to_string();
            let session = clip.get("kind").and_then(|k| k.as_str()) == Some("session");
            let favorite = clip.get("favorite").and_then(|f| f.as_bool()).unwrap_or(false);
            let in_album = clip.get("albums").and_then(|a| a.as_array()).is_some_and(|a| !a.is_empty());
            Some((path, Meta { session, protected: favorite || in_album }))
        })
        .collect();
    Some(lib)
}

pub fn run(root: &Path, settings: &UserSettings) {
    if !settings.cleanup_enabled {
        return;
    }
    let Some(lib) = library(root) else { return };
    let meta = |path: &Path| {
        let needle = path.to_string_lossy();
        lib.iter().find(|(p, _)| p.eq_ignore_ascii_case(&needle)).map(|(_, m)| m)
    };
    let mut files = Vec::new();
    if let Ok(entries) = fs::read_dir(root.join("clips")) {
        for entry in entries.flatten() {
            let path = entry.path();
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            if !VIDEO.contains(&ext.as_str()) {
                continue;
            }
            let m = meta(&path);
            if m.is_some_and(|m| m.protected) {
                continue;
            }
            if settings.only_delete_sessions && !m.is_some_and(|m| m.session) {
                continue;
            }
            let info = entry.metadata().ok();
            let len = info.as_ref().map(|m| m.len()).unwrap_or(0);
            let age = info
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            files.push((path, len, age));
        }
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let max_age = settings.cleanup_days as u64 * 86400;
    let cap = settings.cleanup_gb as u64 * 1024 * 1024 * 1024;
    for path in pick_deletions(files, now, max_age, cap) {
        if settings.use_recycle_bin {
            crate::engine::send_to_recycle_bin(&path.to_string_lossy());
        } else {
            let _ = fs::remove_file(&path);
        }
        let _ = fs::remove_file(path.with_extension("jpg"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deletions_age_then_oldest_first() {
        let f = |n: &str, len: u64, age: u64| (PathBuf::from(n), len, age);
        let files = vec![f("a", 10, 100), f("b", 10, 900), f("c", 10, 500), f("old", 5, 1)];
        // yaş sınırı: "old" (1000-1 > 950) gider; sonra 30 > 20 → en eski "a"
        let out = pick_deletions(files.clone(), 1000, 950, 20);
        assert_eq!(out, vec![PathBuf::from("old"), PathBuf::from("a")]);
        // sınır yok, yaş yok → hiçbir şey
        assert!(pick_deletions(files, 1000, 0, 0).is_empty());
    }
}
