//! Depolama sıkıştırma: eski klipler gece AV1/HEVC ile yeniden kodlanır (yaklaşık %50 yer kazanımı).
//! Dosya yalnızca yeni kayıt doğrulanırsa (süre aynı, boyut küçük) değiştirilir.

use std::path::{Path, PathBuf};
use std::process::Stdio;

use crate::capture::{hidden, probe_duration};

/// Kullanılabilir en verimli kodlayıcı ve kalite ayarı.
pub fn pick_encoder() -> (&'static str, &'static [&'static str]) {
    let list = hidden("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .stdin(Stdio::null())
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    if list.contains("av1_nvenc") {
        ("av1", &["-c:v", "av1_nvenc", "-preset", "p6", "-cq", "32"])
    } else if list.contains("hevc_nvenc") {
        ("hevc", &["-c:v", "hevc_nvenc", "-preset", "p6", "-cq", "28"])
    } else {
        ("hevc", &["-c:v", "libx265", "-preset", "medium", "-crf", "26", "-tag:v", "hvc1"])
    }
}

pub fn video_codec(path: &Path) -> String {
    hidden("ffprobe")
        .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0"])
        .arg(path)
        .stdin(Stdio::null())
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default()
}

/// Yeniden kodlar; kazanılan bayt sayısını döner. Kodek zaten aynıysa ya da kazanç yoksa dosyaya dokunmaz.
pub fn recompress(path: &Path) -> Result<u64, String> {
    let (codec, args) = pick_encoder();
    let current = video_codec(path);
    if current == codec || current == "av1" {
        return Err("zaten sıkıştırılmış".into());
    }
    let before = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    let temp: PathBuf = path.with_extension("compress.mp4");
    let status = hidden("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(path)
        .args(["-map", "0", "-c:a", "copy"])
        .args(args)
        .args(["-movflags", "+faststart"])
        .arg(&temp)
        .stdin(Stdio::null())
        .status()
        .map_err(|e| e.to_string())?;
    let verified = status.success()
        && match (probe_duration(path), probe_duration(&temp)) {
            (Some(a), Some(b)) => (a - b).abs() < 1.0,
            _ => false,
        };
    let after = std::fs::metadata(&temp).map(|m| m.len()).unwrap_or(u64::MAX);
    if !verified || after >= before {
        let _ = std::fs::remove_file(&temp);
        return Err("yeniden kodlama doğrulanamadı ya da yer kazandırmadı".into());
    }
    std::fs::rename(&temp, path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        e.to_string()
    })?;
    Ok(before - after)
}

/// Gece penceresi: 02:00-06:59 arası.
pub fn night(hour: u32) -> bool {
    (2..=6).contains(&hour)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recompresses_h264_and_skips_second_pass() {
        let dir = std::env::temp_dir().join(format!("axt-compress-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let clip = dir.join("klip.mp4");
        let made = hidden("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:d=4", "-f", "lavfi", "-i", "sine=d=4"])
            .args(["-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"])
            .arg(&clip)
            .status();
        if !made.map(|s| s.success()).unwrap_or(false) {
            return; // ffmpeg yok
        }
        let saved = recompress(&clip).expect("sıkıştırılmalı");
        assert!(saved > 0);
        assert!(matches!(video_codec(&clip).as_str(), "av1" | "hevc"));
        assert!((probe_duration(&clip).unwrap() - 4.0).abs() < 0.5);
        assert!(recompress(&clip).is_err(), "ikinci geçiş dosyaya dokunmamalı");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn night_window() {
        assert!(night(3) && !night(1) && !night(7) && !night(23));
    }
}
