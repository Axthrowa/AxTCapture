//! ffmpeg / ffprobe'un yeri. Sıra: ayardaki klasör → uygulamayla gelen `ffmpeg\` klasörü → PATH
//! (PATH yalnızca geliştirme derlemesinde; yönetici yetkisiyle ayardaki klasör de yok sayılır).
//! Süreç açan tüm yardımcılar (`capture::hidden`, `capture::background`, `editor_core::cmd`)
//! program adını buradan çözer; çağıran kodun yolu bilmesi gerekmez.

use crate::tool::{QUICK, Tool};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};

use serde::Serialize;

static CUSTOM_DIR: RwLock<String> = RwLock::new(String::new());

/// Ayarlardaki "FFmpeg klasörü". Boşsa paketli kullanılır.
pub fn set_custom_dir(dir: &str) {
    *CUSTOM_DIR.write().unwrap_or_else(|e| e.into_inner()) = dir.trim().to_string();
}

/// Kurulumda `<kurulum>\ffmpeg\` (Tauri resources). Taşınabilir exe'nin yanına da konabilir.
fn bundled_dir() -> Option<PathBuf> {
    // Testler PATH'e bakmasın: ffmpeg bulunamayınca ona dayanan testler sessizce atlanıyordu.
    #[cfg(test)]
    return Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries").join("ffmpeg"));
    #[cfg(not(test))]
    Some(std::env::current_exe().ok()?.parent()?.join("ffmpeg"))
}

/// ffmpeg/ffprobe için tam yol ve nereden geldiği. `path_ok` değilse bulunamayan program PATH'te aranmaz:
/// oraya bırakılmış sahte bir ffmpeg.exe çalışmasın. `elevated`: ayardaki klasöre yönetici olmayan
/// programlar da yazabilir, oradan çalıştırmak onlara yönetici yetkisi verir.
fn resolve(name: &str, custom: &str, bundled: Option<&Path>, elevated: bool, path_ok: bool) -> (PathBuf, &'static str) {
    let exe = format!("{name}.exe");
    // Ağ paylaşımındaki (UNC) klasörden program çalıştırılmaz.
    if !elevated && !custom.is_empty() && !custom.replace('/', "\\").starts_with(r"\\") {
        let path = Path::new(custom).join(&exe);
        if path.is_file() {
            return (path, "custom");
        }
    }
    let packaged = bundled.map(|dir| dir.join(&exe)).unwrap_or_default();
    if packaged.is_file() {
        (packaged, "bundled")
    } else if path_ok {
        (PathBuf::from(name), "path")
    } else {
        (packaged, "missing")
    }
}

fn locate(name: &str) -> (PathBuf, &'static str) {
    let custom = CUSTOM_DIR.read().unwrap_or_else(|e| e.into_inner()).clone();
    resolve(name, &custom, bundled_dir().as_deref(), crate::elevate::is_elevated(), cfg!(debug_assertions))
}

/// Çalıştırılacak program: ffmpeg/ffprobe ise çözülmüş yol, başka bir şeyse olduğu gibi.
pub fn program(name: &str) -> PathBuf {
    if name != "ffmpeg" && name != "ffprobe" {
        return PathBuf::from(name);
    }
    locate(name).0
}

/// Açılış denetimi: ffmpeg çalışıyor mu, sürümü ne, oyun yakalamanın dayandığı `gfxcapture` var mı.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    pub path: String,
    /// "custom" | "bundled" | "path" | "missing"
    pub source: String,
    /// `ffmpeg -version` ilk satırı; boşsa ffmpeg çalışmadı.
    pub version: String,
    pub gfxcapture: bool,
    /// libx264 var mı (yalnızca kullanıcının kendi GPL derlemesinde; paketli LGPL'de yok).
    pub x264: bool,
}

/// Yazılım H.264 kodlayıcısı: libx264 varsa o, yoksa Windows'un kendi Media Foundation kodlayıcısı
/// (`h264_mf`; H.264 lisansı Windows'ta). Donanım kodlayıcısı bulunamayınca buna düşülür.
pub fn software_h264() -> &'static str {
    if probe().x264 {
        "libx264"
    } else {
        "h264_mf"
    }
}

/// `-c:v` dahil yazılım H.264 argümanları; `crf` x264 ölçeğinde (düşük = iyi kalite).
pub fn h264_cpu(crf: u32, preset: &str) -> Vec<String> {
    cpu_args(software_h264(), crf, preset)
}

/// Yazılım kodlayıcısına göre kalite argümanları. h264_mf'te CRF yok; kalite modu (0-100) kullanılır,
/// x264 CRF'i kabaca ona çevrilir (18 → 76, 20 → 70, 30 → 40). Ön ayar yalnızca x264'te anlamlı.
pub fn cpu_args(encoder: &str, crf: u32, preset: &str) -> Vec<String> {
    let mut args = vec!["-c:v".to_string(), encoder.to_string()];
    if encoder == "h264_mf" {
        let quality = 100 - (crf.clamp(10, 40) - 10) * 3;
        args.extend(["-rate_control".into(), "quality".into(), "-quality".into(), quality.to_string()]);
    } else {
        args.extend(["-preset".into(), preset.into(), "-crf".into(), crf.to_string()]);
    }
    args
}

/// Sonuç çözülen yola göre saklanır; ayardaki klasör değişince yeniden denetlenir.
pub fn probe() -> Probe {
    static CACHE: Mutex<Option<Probe>> = Mutex::new(None);
    let (path, source) = locate("ffmpeg");
    let key = path.to_string_lossy().to_string();
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(found) = cache.as_ref().filter(|p| p.path == key) {
        return found.clone();
    }
    let run = |arg: &str| {
        crate::capture::hidden("ffmpeg")
            .args(["-hide_banner", arg])
            .tool_output(QUICK)
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
    };
    let version = run("-version").and_then(|t| t.lines().next().map(str::to_string)).unwrap_or_default();
    let has = |arg: &str, name: &str| !version.is_empty() && run(arg).is_some_and(|t| t.split_whitespace().any(|w| w == name));
    let found = Probe { gfxcapture: has("-filters", "gfxcapture"), x264: has("-encoders", "libx264"), path: key, source: source.into(), version };
    *cache = Some(found.clone());
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Paketli ffmpeg yoksa testlerin yarısı bir şey denetlemez: scripts/fetch-ffmpeg.ps1
    #[test]
    fn tests_run_with_the_bundled_ffmpeg() {
        assert_eq!(probe().source, "bundled");
        assert!(probe().gfxcapture, "{:?}", probe());
    }

    #[test]
    fn custom_beats_bundled_and_path_is_the_fallback() {
        let root = std::env::temp_dir().join(format!("axt-ffmpeg-{}", std::process::id()));
        let (custom, bundled) = (root.join("custom"), root.join("bundled"));
        for dir in [&custom, &bundled] {
            std::fs::create_dir_all(dir).unwrap();
        }
        std::fs::write(bundled.join("ffmpeg.exe"), b"").unwrap();
        std::fs::write(bundled.join("ffprobe.exe"), b"").unwrap();
        std::fs::write(custom.join("ffmpeg.exe"), b"").unwrap();
        let custom_str = custom.to_string_lossy().to_string();

        assert_eq!(resolve("ffmpeg", &custom_str, Some(&bundled), false, true), (custom.join("ffmpeg.exe"), "custom"));
        // Özel klasörde ffprobe yoksa paketlisine düşer.
        assert_eq!(resolve("ffprobe", &custom_str, Some(&bundled), false, true), (bundled.join("ffprobe.exe"), "bundled"));
        assert_eq!(resolve("ffmpeg", "", Some(&bundled), false, true), (bundled.join("ffmpeg.exe"), "bundled"));
        assert_eq!(resolve("ffmpeg", "", Some(&root.join("yok")), false, true), (PathBuf::from("ffmpeg"), "path"));
        // Yönetici yetkisiyle, kullanıcının yazabildiği klasörden program çalıştırılmaz.
        assert_eq!(resolve("ffmpeg", &custom_str, Some(&bundled), true, true), (bundled.join("ffmpeg.exe"), "bundled"));
        // Kurulu uygulamada PATH'e bakılmaz: çıplak ad değil, var olmayan tam yol döner.
        let gone = root.join("yok");
        assert_eq!(resolve("ffmpeg", "", Some(&gone), false, false), (gone.join("ffmpeg.exe"), "missing"));
        assert_eq!(program("powershell"), PathBuf::from("powershell"));
        // Ağ paylaşımından program çalıştırılmaz (aynı klasör, UNC yazımıyla).
        for unc in [format!(r"\\?\{custom_str}"), format!("//?/{custom_str}")] {
            assert_eq!(resolve("ffmpeg", &unc, Some(&bundled), false, true).1, "bundled", "{unc}");
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn cpu_args_translate_crf_for_media_foundation() {
        assert_eq!(cpu_args("libx264", 18, "veryfast"), ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"]);
        assert_eq!(cpu_args("h264_mf", 18, "veryfast"), ["-c:v", "h264_mf", "-rate_control", "quality", "-quality", "76"]);
        assert_eq!(cpu_args("h264_mf", 5, "x")[5], "100");
        assert_eq!(cpu_args("h264_mf", 60, "x")[5], "10");
    }
}
