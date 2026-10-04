use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::models::UserSettings;

pub fn run(root: &Path, settings: &UserSettings) {
    if !settings.cleanup_enabled {
        return;
    }
    let clips = root.join("clips");
    let mut files = Vec::new();
    if let Ok(entries) = fs::read_dir(&clips) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("mp4") {
                continue;
            }
            if settings.only_delete_sessions && !session_file(root, &path) {
                continue;
            }
            let meta = entry.metadata().ok();
            let len = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let age = meta
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            files.push((path, len, age));
        }
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let max_age = settings.cleanup_days as u64 * 86400;
    if max_age > 0 {
        files.retain(|(path, _, age)| {
            if now.saturating_sub(*age) > max_age {
                let _ = fs::remove_file(path);
                false
            } else {
                true
            }
        });
    }
    let cap = settings.cleanup_gb as u64 * 1024 * 1024 * 1024;
    let mut total: u64 = files.iter().map(|(_, len, _)| *len).sum();
    files.sort_by_key(|(_, _, age)| *age);
    while cap > 0 && total > cap {
        let Some((path, len, _)) = files.first().cloned() else { break };
        files.remove(0);
        let _ = fs::remove_file(path);
        total = total.saturating_sub(len);
    }
}

fn session_file(root: &Path, path: &Path) -> bool {
    let Ok(raw) = fs::read_to_string(root.join("clips.json")) else {
        return false;
    };
    let Ok(clips) = serde_json::from_str::<Vec<serde_json::Value>>(&raw) else {
        return false;
    };
    let needle = path.to_string_lossy();
    clips.iter().any(|clip| {
        clip.get("kind").and_then(|kind| kind.as_str()) == Some("session")
            && clip.get("path").and_then(|item| item.as_str()) == Some(needle.as_ref())
    })
}
