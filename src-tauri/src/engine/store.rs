//! Diskteki kayıtlar (klipler, maçlar, ayarlar, yoksay listesi) ve küçük yardımcılar.

use super::*;

/// Dosyayı Windows Geri Dönüşüm Kutusu'na taşır; başarısız olursa kalıcı siler.
pub(crate) fn send_to_recycle_bin(path: &str) {
    if crate::win::recycle(path).is_err() || Path::new(path).exists() {
        let _ = fs::remove_file(path);
    }
}

pub(super) fn ignored_file(root: &Path) -> PathBuf {
    root.join("ignored.json")
}

pub(super) fn load_ignored(root: &Path) -> Vec<String> {
    fs_atomic::read_json_or_recover(&ignored_file(root))
}

pub(super) fn save_ignored(root: &Path, list: &[String]) {
    let _ = fs_atomic::write_json(&ignored_file(root), list);
}

/// Bağlı klasörde videoları bulur (3 seviye). Alt klasör adı oyun adı sayılır (ShadowPlay düzeni).
pub(super) fn collect_videos(base: &Path, dir: &Path, depth: u32, out: &mut Vec<(PathBuf, String)>) {
    if depth > 2 || out.len() > 4000 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_videos(base, &path, depth + 1, out);
            continue;
        }
        let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !matches!(ext.as_str(), "mp4" | "mkv" | "mov" | "webm") {
            continue;
        }
        let game = if path.parent() == Some(base) {
            "Harici kayıt".to_string()
        } else {
            path.parent()
                .and_then(|p| p.file_name())
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "Harici kayıt".into())
        };
        out.push((path, game));
    }
}

/// Klip klasörü; birincil diskte `min_free_gb`'dan az yer varsa yedek klasör.
pub(super) fn clips_dir(user: &UserSettings, root: &Path) -> PathBuf {
    let primary = root.join("clips");
    let min = user.min_free_gb as u64 * 1_000_000_000;
    if user.fallback_dir.trim().is_empty() || min == 0 {
        return primary;
    }
    match crate::devices::free_bytes(root) {
        Some(free) if free < min => {
            let alt = PathBuf::from(user.fallback_dir.trim()).join("clips");
            // Yedek klasörde en az birincil disk kadar yer varsa oraya yaz.
            // (Aynı diskteyse boş alan ölçümler arasında oynayabilir; küçük pay bırak.)
            let margin = free / 100 + 64 * 1024 * 1024;
            if crate::devices::free_bytes(&alt).map_or(false, |f| f + margin >= free) && fs::create_dir_all(&alt).is_ok() {
                alt
            } else {
                primary
            }
        }
        _ => primary,
    }
}

pub(super) fn hidden_command(program: &str) -> Command {
    capture::hidden(program)
}

pub(super) fn sound_for(settings: &UserSettings, clip: &Clip) -> bool {
    if clip.kind == "screenshot" {
        return settings.sound_shot;
    }
    if clip.kind == "session" {
        return settings.sound_session;
    }
    if clip.event_type == "bookmark" {
        return settings.sound_bookmark;
    }
    if !matches!(clip.event_type.as_str(), "replay" | "manual" | "voice" | "") {
        return settings.sound_autoclip;
    }
    settings.clip_sound
}

pub(crate) fn copy_text(text: &str) {
    if let Err(e) = crate::win::copy_text(text) {
        eprintln!("[pano] {e}");
    }
}

pub(super) fn beep() {
    unsafe {
        #[link(name = "user32")]
        extern "system" {
            fn MessageBeep(kind: u32) -> i32;
        }
        MessageBeep(0);
    }
}

pub(super) fn escape_drawtext(text: &str) -> String {
    text.chars()
        .filter(|ch| !matches!(ch, ':' | '\'' | '%' | '\\' | '\n' | '\r'))
        .take(80)
        .collect()
}

pub(super) fn ffmpeg_available() -> bool {
    !crate::ffmpeg::probe().version.is_empty()
}

/// FAZ S2 · UUID v7: zamana göre sıralı, aynı milisaniyede de çakışmaz (klip dosya adı da budur).
/// Eski sayısal kimlikler geçerli kalır; kimlikler yalnızca metin olarak karşılaştırılır.
pub(super) fn new_id() -> String {
    uuid::Uuid::now_v7().to_string()
}

pub(super) fn clips_file(root: &Path) -> PathBuf {
    root.join("clips.json")
}

pub(super) fn load_clips(root: &Path) -> Vec<Clip> {
    let mut clips: Vec<Clip> = fs_atomic::read_json_or_recover(&clips_file(root));
    for clip in &mut clips {
        if clip.size_bytes == 0 {
            clip.size_bytes = fs::metadata(&clip.path).map(|m| m.len()).unwrap_or(0);
        }
    }
    clips
}

pub(super) fn settings_path() -> PathBuf {
    default_output_dir().join("settings.json")
}

/// Ayar dosyasını okur; yoksa oluşturur. "Oyun yokken kaydet" yeni kurulumda kapalıdır ve kurulum
/// sihirbazı açılır. Uygulamayı daha önce kullanmış birinin (veri klasörü duruyor) dosyası yoksa ya da
/// okunamadıysa kayıt açık kalır, sihirbaz açılmaz.
fn read_settings(path: &Path) -> UserSettings {
    let used_before = path.parent().is_some_and(Path::is_dir);
    let mut settings: UserSettings = fs_atomic::read_json_or_recover(path);
    if fs_atomic::is_blocked(path) {
        settings.capture_without_game = true;
    } else if !path.exists() {
        settings.capture_without_game = used_before;
        settings.setup_done = used_before;
        // Karar şimdi yazılır: bir sonraki açılışta klasör her durumda var olacak.
        if let Err(error) = fs_atomic::write_json(path, &settings) {
            eprintln!("[ayarlar] ilk kayıt yazılamadı: {error}");
        }
    }
    settings
}

pub(crate) fn load_settings() -> UserSettings {
    let mut settings = read_settings(&settings_path());
    // FAZ G3 · Eski dosyadaki düz sırlar keyring'e taşınır ve dosyadan silinir.
    if crate::cloud::migrate_secrets(&mut settings, crate::cloud::store_secret) {
        match save_settings_file(&settings) {
            // Yazma, sırlı eski dosyayı .bak1'e kopyalar; düz sır yedekte de kalmasın.
            Ok(()) => fs_atomic::drop_backups(&settings_path()),
            Err(e) => eprintln!("[secrets] sırsız ayarlar kaydedilemedi: {e}"),
        }
    }
    settings
}

pub(super) fn save_settings_file(settings: &UserSettings) -> Result<(), String> {
    fs_atomic::write_json(&settings_path(), settings)
}

pub(super) fn matches_file(root: &Path) -> PathBuf {
    root.join("matches.json")
}

pub(super) fn load_matches(root: &Path) -> Vec<MatchRecord> {
    fs_atomic::read_json_or_recover(&matches_file(root))
}

pub(super) fn save_matches(root: &Path, matches: &[MatchRecord]) {
    let _ = fs_atomic::write_json(&matches_file(root), matches);
}

pub(super) fn save_clips(root: &Path, clips: &[Clip]) {
    let _ = fs_atomic::write_json(&clips_file(root), clips);
}

pub(super) fn clear_dir(dir: &Path) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let _ = fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Kurulum sihirbazı yalnızca yeni kurulumda ve bitirilene kadar açılır.
    #[test]
    fn setup_wizard_is_only_for_new_installs() {
        let root = std::env::temp_dir().join(format!("axt-setup-{}", uuid::Uuid::new_v4()));
        let read = |name: &str| read_settings(&root.join(name).join("settings.json")).setup_done;
        assert!(!read("yeni"), "ilk açılış");
        assert!(!read("yeni"), "bitirilmeden kapatıldı, yine sorulur");

        fs::create_dir_all(root.join("eski").join("clips")).unwrap();
        assert!(read("eski") && read("eski"), "ayar kaydetmemiş eski kullanıcı");

        let mut old = serde_json::to_value(UserSettings::default()).unwrap();
        old.as_object_mut().unwrap().remove("setupDone");
        for (name, text) in [("guncellenen", old.to_string()), ("bozuk", "{bozuk".to_string())] {
            fs::create_dir_all(root.join(name)).unwrap();
            fs::write(root.join(name).join("settings.json"), &text).unwrap();
            assert!(read(name), "{name}");
        }
        let _ = fs::remove_dir_all(&root);
    }

    /// Yeni kurulumda oyun yokken kayıt kapalıdır; uygulamayı kullananın ayarı sessizce değişmez.
    #[test]
    fn desktop_capture_is_off_only_for_new_installs() {
        let root = std::env::temp_dir().join(format!("axt-settings-{}", uuid::Uuid::new_v4()));
        let read = |name: &str| read_settings(&root.join(name).join("settings.json")).capture_without_game;
        assert!(!read("yeni"), "ilk açılış");
        assert!(!read("yeni"), "ikinci açılışta klasör artık var, karar değişmemeli");

        // Hiç ayar kaydetmemiş eski kullanıcı: klasörü var, settings.json yok.
        fs::create_dir_all(root.join("eski").join("clips")).unwrap();
        assert!(read("eski") && read("eski"));

        let saved = |value: Option<bool>| {
            let mut all = serde_json::to_value(UserSettings::default()).unwrap();
            let map = all.as_object_mut().unwrap();
            map.remove("captureWithoutGame");
            map.extend(value.map(|v| ("captureWithoutGame".to_string(), v.into())));
            all.to_string()
        };
        for (name, text, expected) in [
            ("anahtarsiz", saved(None), true),
            ("kapatmis", saved(Some(false)), false),
            ("acik", saved(Some(true)), true),
            ("bozuk", "{bozuk".to_string(), true),
        ] {
            fs::create_dir_all(root.join(name)).unwrap();
            fs::write(root.join(name).join("settings.json"), &text).unwrap();
            assert_eq!(read(name), expected, "{name}");
            assert_eq!(fs::read_to_string(root.join(name).join("settings.json")).unwrap(), text, "{name}: dosyaya dokunulmaz");
        }
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn ids_are_unique_within_the_same_millisecond() {
        let ids: Vec<String> = (0..1000).map(|_| new_id()).collect();
        let unique: std::collections::HashSet<&String> = ids.iter().collect();
        assert_eq!(unique.len(), ids.len());
        // v7 zaman sıralı: üretim sırası korunur (dosya adı sıralaması anlamlı kalır).
        assert!(ids.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn old_numeric_ids_still_load() {
        let dir = std::env::temp_dir().join(format!("axt-old-ids-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let clip = |id: &str| {
            format!(r#"{{"id":"{id}","title":"Klip","game":"Counter-Strike 2","path":"C:/v/{id}.mp4","createdAt":"2026-09-01T10:00:00+03:00","kind":"clip","durationSecs":30.0,"bookmarks":[]}}"#)
        };
        let text = format!("[{},{}]", clip("1733150000000"), clip("ext1733150000000001"));
        serde_json::from_str::<Vec<Clip>>(&text).expect("eski klip kaydı");
        fs::write(clips_file(&dir), text).unwrap();
        let ids: Vec<String> = load_clips(&dir).into_iter().map(|c| c.id).collect();
        assert_eq!(ids, vec!["1733150000000", "ext1733150000000001"]);
    }
}
