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

pub(crate) fn lower(path: &Path) -> PathBuf {
    PathBuf::from(path.to_string_lossy().to_lowercase())
}

/// Yolda üst klasöre çıkan parça var mı? Windows parça sonundaki boşluk ve noktaları atar: ".. " da üst klasördür.
pub(crate) fn climbs(path: &Path) -> bool {
    path.components().any(|c| match c {
        std::path::Component::ParentDir => true,
        std::path::Component::Normal(name) => name.to_string_lossy().trim_end_matches([' ', '.']).is_empty(),
        _ => false,
    })
}

fn covers(allowed: &HashSet<(PathBuf, Kind)>, path: &Path) -> bool {
    if !path.is_absolute() || climbs(path) {
        return false;
    }
    let path = lower(path);
    allowed.iter().any(|(known, kind)| match kind {
        Kind::Tree => path.starts_with(lower(known)),
        Kind::Folder => path.parent() == Some(lower(known).as_path()),
        Kind::File => path == lower(known),
    })
}

fn is_known(path: &Path) -> bool {
    ALLOWED.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|allowed| covers(allowed, path))
}

/// Arayüzden gelen yol, kullanıcının uygulamaya açtığı bir yerde mi (ayar klasörleri, klipler, seçilen dosyalar)?
pub fn ensure_in_roots(path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    if is_known(&path) { Ok(path) } else { Err("Bu konum uygulamanın klasörleri dışında.".into()) }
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

/// Editöre verilen ya da Gezgin'de gösterilecek dosya her yerde olabilir; ama gerçek bir dosya olmalı:
/// `http:`, `concat:` gibi ffmpeg protokolleri ve kullanıcının açmadığı ağ paylaşımları geçmez.
pub fn local_file(path: &str) -> Result<PathBuf, String> {
    use std::path::{Component, Prefix};
    let path = PathBuf::from(path);
    let on_drive = matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)));
    // Ağ yoluna önce `exists` sormak bile o sunucuya oturum bilgisi yollar; sıra bu yüzden önemli.
    if path.is_absolute() && (on_drive || is_known(&path)) && path.exists() {
        Ok(path)
    } else {
        Err("Dosya bulunamadı.".into())
    }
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
    fn covers_only_what_the_user_opened() {
        let allowed = HashSet::from([
            (PathBuf::from("C:\\Kayit"), Kind::Tree),
            (PathBuf::from("D:\\Tasinan"), Kind::Folder),
            (PathBuf::from("E:\\muzik\\a.mp3"), Kind::File),
            (PathBuf::from("\\\\nas\\klipler"), Kind::Tree),
        ]);
        let ok = |p: &str| covers(&allowed, Path::new(p));
        assert!(ok("C:\\Kayit") && ok("c:/kayit/clips/a.mp4"));
        assert!(ok("D:\\Tasinan\\b.mp4") && !ok("D:\\Tasinan\\alt\\b.mp4"));
        assert!(ok("E:\\muzik\\a.mp3") && !ok("E:\\muzik\\b.mp3"));
        assert!(ok("\\\\nas\\klipler\\c.mp4") && !ok("\\\\kotu\\pay\\c.mp4"));
        for bad in ["C:\\Kayit\\..\\Windows\\a.png", "C:\\Kayit\\.. \\a.png", "C:\\Kayitlar\\a.mp4", "clips\\a.mp4", "http://x/a.mp4", ""] {
            assert!(!ok(bad), "{bad}");
        }
    }

    #[test]
    fn local_file_rejects_protocols_and_unknown_shares() {
        let file = std::env::temp_dir().join(format!("axt-yerel-{}.txt", std::process::id()));
        std::fs::write(&file, b"x").unwrap();
        let path = file.to_string_lossy().to_string();
        assert!(local_file(&path).is_ok());
        for bad in [format!("concat:{path}|{path}"), format!("file:{path}"), "http://127.0.0.1/a.mp4".into(), "\\\\127.0.0.1\\yok\\a.mp4".into(), format!("{path}.yok"), "a.txt".into()] {
            assert!(local_file(&bad).is_err(), "{bad}");
        }
        let _ = std::fs::remove_file(file);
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
