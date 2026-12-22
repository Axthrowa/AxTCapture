//! FAZ G1 · Asset protokol kapsamı. `tauri.conf.json` yalnızca `$APPDATA/**` ve `$TEMP/axt*` açar;
//! webview'in göstereceği diğer yerler (kayıt/yedek/bağlı klasörler, kütüphane dışına taşınmış
//! klipler, editöre eklenen dosya ve klasörler) yol uygulamaya girdiği anda burada açılır.
//!
//! Kaldırılan klasör `forbid_directory` ile kapatılmaz: Tauri'de yasak izne üstün gelir ve klasör
//! aynı oturumda yeniden eklenirse açılamaz. Kapsam yalnızca bellektedir; bir sonraki açılışta
//! kaldırılan klasör zaten açılmaz.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::Manager;

use crate::models::{Clip, UserSettings};

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Kind {
    /// Klasör ve tüm alt klasörleri
    Tree,
    /// Yalnızca klasörün kendi dosyaları
    Folder,
    File,
}

static ALLOWED: Mutex<Option<HashSet<(PathBuf, Kind)>>> = Mutex::new(None);

fn allow(path: &Path, kind: Kind) {
    if !path.is_absolute() {
        return;
    }
    let Some(app) = crate::host() else { return };
    let mut guard = ALLOWED.lock().unwrap_or_else(|e| e.into_inner());
    if !guard.get_or_insert_with(HashSet::new).insert((path.to_path_buf(), kind)) {
        return;
    }
    let scope = app.asset_protocol_scope();
    let _ = match kind {
        Kind::Tree => scope.allow_directory(path, true),
        Kind::Folder => scope.allow_directory(path, false),
        Kind::File => scope.allow_file(path),
    };
}

/// Ayarlardaki kullanıcı klasörleri: kayıt (klipler, editör, önbellek, şablonlar, çöp), yedek,
/// eşitleme ve bağlı (OBS/ShadowPlay) klasörler.
pub(crate) fn settings_dirs(settings: &UserSettings) -> Vec<PathBuf> {
    [&settings.output_dir, &settings.fallback_dir, &settings.sync_dir]
        .into_iter()
        .chain(settings.linked_dirs.iter())
        .map(|d| d.trim())
        .filter(|d| !d.is_empty())
        .map(PathBuf::from)
        .collect()
}

pub fn allow_settings(settings: &UserSettings) {
    for dir in settings_dirs(settings) {
        allow(&dir, Kind::Tree);
    }
}

/// Kütüphanedeki klipler başka klasöre taşınmış/yeniden bağlanmış olabilir: video ve küçük resim
/// klasörleri (alt klasörler hariç) açılır.
pub fn allow_clips(clips: &[Clip]) {
    for clip in clips {
        for file in [&clip.path, &clip.thumbnail_path] {
            if let Some(dir) = Path::new(file).parent() {
                allow(dir, Kind::Folder);
            }
        }
    }
}

/// Editörün açtığı tek dosya (içe aktarma, ses/müzik seçimi).
pub fn allow_file(path: &str) {
    allow(Path::new(path), Kind::File);
}

/// Editörün taradığı medya klasörü.
pub fn allow_tree(path: &str) {
    allow(Path::new(path), Kind::Tree);
}

/// JSON içindeki tüm `"path"` değerleri (editör projesi medyası, editör kütüphane klasörleri).
fn json_paths(value: &serde_json::Value, out: &mut Vec<String>) {
    match value {
        serde_json::Value::Object(map) => {
            for (key, v) in map {
                match v {
                    serde_json::Value::String(s) if key == "path" && !s.is_empty() => out.push(s.clone()),
                    _ => json_paths(v, out),
                }
            }
        }
        serde_json::Value::Array(items) => items.iter().for_each(|v| json_paths(v, out)),
        _ => {}
    }
}

fn paths_in(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(value) = serde_json::from_str(text) {
        json_paths(&value, &mut out);
    }
    out
}

/// Açılan editör projesindeki medya dosyaları.
pub fn allow_project(text: &str) {
    paths_in(text).iter().for_each(|p| allow_file(p));
}

/// Editör kütüphanesine eklenmiş klasörler.
pub fn allow_editor_library(text: &str) {
    paths_in(text).iter().for_each(|p| allow_tree(p));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_every_path_key_in_projects() {
        let project = r#"{"media":[{"path":"D:\\m\\a.mp4","url":"x"}],
            "items":[{"id":"i1","media":{"path":"E:\\s.wav"}},{"id":"i2","text":"path"}],"path":""}"#;
        let mut found = paths_in(project);
        found.sort();
        assert_eq!(found, vec!["D:\\m\\a.mp4", "E:\\s.wav"]);
        assert!(paths_in("bozuk").is_empty());
    }

    #[test]
    fn settings_dirs_skip_empty_and_include_linked() {
        let s = UserSettings {
            output_dir: "C:\\Kayit".into(),
            fallback_dir: "  ".into(),
            sync_dir: String::new(),
            linked_dirs: vec!["D:\\OBS".into(), String::new()],
            ..UserSettings::default()
        };
        assert_eq!(settings_dirs(&s), vec![PathBuf::from("C:\\Kayit"), PathBuf::from("D:\\OBS")]);
    }
}
