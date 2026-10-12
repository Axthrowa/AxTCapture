use std::path::Path;
use std::process::Command;

pub fn transcode_later(path: String) {
    std::thread::spawn(move || {
        crate::affinity::pin_background();
        if !has_av1() {
            return;
        }
        let src = Path::new(&path);
        let dest = src.with_extension("av1.mp4");
        let ok = Command::new("ffmpeg")
            // -map 0: ayrı kaydedilmiş ses izleri (oyun / Discord / mikrofon) ve başlıkları korunur;
            // yoksa ffmpeg yalnızca bir ses izi seçer.
            .args(["-y", "-i", &path, "-map", "0", "-map_metadata", "0", "-c:v", "av1_nvenc", "-cq", "28", "-c:a", "copy", "-movflags", "+faststart"])
            .arg(&dest)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok && dest.exists() {
            let _ = std::fs::rename(&dest, src);
        }
    });
}

fn has_av1() -> bool {
    Command::new("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).contains("av1_nvenc"))
        .unwrap_or(false)
}
