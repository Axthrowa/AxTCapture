//! Depolama sıkıştırma: eski klipler gece AV1/HEVC ile yeniden kodlanır (yaklaşık %50 yer kazanımı).
//! Dosya yalnızca yeni kayıt doğrulanırsa (süre aynı, boyut küçük) değiştirilir.

use crate::tool::{LONG, QUICK, Tool};
use std::path::{Path, PathBuf};
use std::process::Stdio;

use crate::capture::{background, hidden, probe_duration};

/// Kullanılabilir en verimli kodlayıcı ve kalite ayarı. Sabit kalite (CQ) ile görsel kalite korunur;
/// dosya boyutu sahnenin karmaşıklığına göre kendiliğinden ayarlanır.
pub fn pick_encoder() -> (&'static str, &'static [&'static str]) {
    let list = hidden("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .stdin(Stdio::null())
        .tool_output(QUICK)
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    if list.contains("av1_nvenc") {
        ("av1", &["-c:v", "av1_nvenc", "-preset", "p6", "-tune", "hq", "-rc", "vbr", "-cq", "26", "-b:v", "0", "-spatial-aq", "1"])
    } else if list.contains("hevc_nvenc") {
        ("hevc", &["-c:v", "hevc_nvenc", "-preset", "p6", "-tune", "hq", "-rc", "vbr", "-cq", "24", "-b:v", "0", "-spatial-aq", "1", "-tag:v", "hvc1"])
    } else {
        ("hevc", &["-c:v", "libx265", "-preset", "medium", "-crf", "23", "-tag:v", "hvc1"])
    }
}

pub fn video_codec(path: &Path) -> String {
    probe_video(path).map(|v| v.codec).unwrap_or_default()
}

pub struct VideoInfo {
    pub codec: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub bitrate: f64,
}

/// Kodek, boyut, kare hızı ve ortalama bit hızı (dosya boyutu / süre).
pub fn probe_video(path: &Path) -> Option<VideoInfo> {
    let out = hidden("ffprobe")
        .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height,avg_frame_rate", "-of", "csv=p=0"])
        .arg(path)
        .stdin(Stdio::null())
        .tool_output(QUICK)
        .ok()?;
    let line = String::from_utf8_lossy(&out.stdout).lines().next()?.trim().to_string();
    let parts: Vec<&str> = line.split(',').collect();
    if parts.len() < 4 {
        return None;
    }
    let fps = match parts[3].split_once('/') {
        Some((a, b)) => a.parse::<f64>().ok()? / b.parse::<f64>().ok().filter(|d| *d > 0.0)?,
        None => parts[3].parse().ok()?,
    };
    let duration = probe_duration(path).filter(|d| *d > 0.0)?;
    let size = std::fs::metadata(path).ok()?.len() as f64;
    Some(VideoInfo { codec: parts[0].to_string(), width: parts[1].parse().ok()?, height: parts[2].parse().ok()?, fps, bitrate: size * 8.0 / duration })
}

/// Piksel başına bit (bit/(genişlik × yükseklik × FPS)).
pub fn bits_per_pixel(v: &VideoInfo) -> f64 {
    let px = (v.width as f64) * (v.height as f64) * v.fps.clamp(1.0, 240.0);
    if px <= 0.0 { 0.0 } else { v.bitrate / px }
}

/// Yeniden kodlamaya değer mi? Verimli kodekle zaten düşük bit hızında olan dosyaya dokunulmaz.
pub fn worth_compressing(codec: &str, bpp: f64) -> bool {
    match codec {
        "av1" => bpp > 0.10,
        "hevc" => bpp > 0.12,
        _ => true,
    }
}

/// Yeniden kodlar; kazanılan bayt sayısını döner. Kazanç %15'ten azsa ya da süre tutmazsa dosyaya dokunmaz.
pub fn recompress(path: &Path) -> Result<u64, String> {
    let (_, args) = pick_encoder();
    let info = probe_video(path).ok_or("video okunamadı")?;
    if !worth_compressing(&info.codec, bits_per_pixel(&info)) {
        return Err("zaten sıkıştırılmış".into());
    }
    let before = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    let temp: PathBuf = path.with_extension("compress.mp4");
    let status = background("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(path)
        .args(["-map", "0", "-map_metadata", "0", "-c:a", "copy"])
        .args(args)
        .args(["-movflags", "+faststart"])
        .arg(&temp)
        .stdin(Stdio::null())
        .tool_status(LONG)
        .map_err(|e| e.to_string())?;
    let verified = status.success()
        && match (probe_duration(path), probe_duration(&temp)) {
            (Some(a), Some(b)) => (a - b).abs() < 1.0,
            _ => false,
        };
    let after = std::fs::metadata(&temp).map(|m| m.len()).unwrap_or(u64::MAX);
    if !verified || (after as f64) > before as f64 * 0.85 {
        let _ = std::fs::remove_file(&temp);
        return Err("yeniden kodlama doğrulanamadı ya da yeterince yer kazandırmadı".into());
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
            .args(crate::ffmpeg::h264_cpu(12, "veryfast"))
            .args(["-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"])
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
    fn worth_compressing_by_bits_per_pixel() {
        let v = VideoInfo { codec: "av1".into(), width: 1920, height: 1080, fps: 60.0, bitrate: 28e6 };
        assert!((bits_per_pixel(&v) - 0.225).abs() < 0.01);
        assert!(worth_compressing("av1", bits_per_pixel(&v)), "28 Mbps AV1 1080p60 sıkıştırılmalı");
        let lean = VideoInfo { bitrate: 9e6, ..v };
        assert!(!worth_compressing("av1", bits_per_pixel(&lean)));
        assert!(worth_compressing("h264", 0.05));
    }

    #[test]
    fn night_window() {
        assert!(night(3) && !night(1) && !night(7) && !night(23));
    }
}
