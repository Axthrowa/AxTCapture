//! Diskteki kayıtlar (klipler, maçlar, ayarlar, yoksay listesi) ve küçük yardımcılar.

use super::*;

/// Dosyayı Windows Geri Dönüşüm Kutusu'na taşır; başarısız olursa kalıcı siler.
pub(crate) fn send_to_recycle_bin(path: &str) {
    let script = format!(
        "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('{}','OnlyErrorDialogs','SendToRecycleBin')",
        path.replace('\'', "''")
    );
    let ok = hidden_command("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if !ok || Path::new(path).exists() {
        let _ = fs::remove_file(path);
    }
}

/// Önce geçici dosyaya yazar, sonra yerine taşır: yazma yarıda kesilirse eski dosya sağlam kalır.
pub(super) fn write_atomic(path: &Path, text: &str) -> std::io::Result<()> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text)?;
    fs::rename(&tmp, path)
}

pub(super) fn ignored_file(root: &Path) -> PathBuf {
    root.join("ignored.json")
}

pub(super) fn load_ignored(root: &Path) -> Vec<String> {
    fs::read_to_string(ignored_file(root)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub(super) fn save_ignored(root: &Path, list: &[String]) {
    if let Ok(text) = serde_json::to_string_pretty(list) {
        let _ = write_atomic(&ignored_file(root), &text);
    }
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

/// Zaman + sayaç: iki thread aynı milisaniyede klip kaydederse kimlik ve dosya adı çakışmasın.
pub(super) fn new_id() -> String {
    use std::sync::atomic::AtomicU64;
    static SEQ: AtomicU64 = AtomicU64::new(0);
    format!("{}{:03}", Local::now().timestamp_millis(), SEQ.fetch_add(1, Ordering::Relaxed) % 1000)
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
    let _ = hidden_command("powershell")
        .args(["-NoProfile", "-Command", &format!("Set-Clipboard -Value '{}'", text.replace('\'', ""))])
        .status();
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
    static READY: OnceLock<bool> = OnceLock::new();
    *READY.get_or_init(|| {
        hidden_command("ffmpeg")
            .arg("-version")
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
    })
}

pub(super) fn clips_file(root: &Path) -> PathBuf {
    root.join("clips.json")
}

pub(super) fn load_clips(root: &Path) -> Vec<Clip> {
    let path = clips_file(root);
    let mut clips: Vec<Clip> = fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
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

pub(crate) fn load_settings() -> UserSettings {
    fs::read_to_string(settings_path())
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_else(UserSettings::default)
}

pub(super) fn save_settings_file(settings: &UserSettings) {
    if let Ok(text) = serde_json::to_string_pretty(settings) {
        let _ = fs::create_dir_all(default_output_dir());
        let _ = write_atomic(&settings_path(), &text);
    }
}

pub(super) fn matches_file(root: &Path) -> PathBuf {
    root.join("matches.json")
}

pub(super) fn load_matches(root: &Path) -> Vec<MatchRecord> {
    fs::read_to_string(matches_file(root))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub(super) fn save_matches(root: &Path, matches: &[MatchRecord]) {
    if let Ok(text) = serde_json::to_string_pretty(matches) {
        let _ = write_atomic(&matches_file(root), &text);
    }
}

pub(super) fn save_clips(root: &Path, clips: &[Clip]) {
    if let Ok(text) = serde_json::to_string_pretty(clips) {
        let _ = write_atomic(&clips_file(root), &text);
    }
}

pub(super) fn clear_dir(dir: &Path) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let _ = fs::remove_file(entry.path());
        }
    }
}
