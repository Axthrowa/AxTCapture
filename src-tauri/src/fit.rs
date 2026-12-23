//! Boyuta sığdırma: videoyu verilen boyutun altında kalacak bit hızıyla yeniden kodlar (Discord 10 MB gibi).
//! Bit hızı süreden hesaplanır; görüntü bloklaşacaksa önce çözünürlük, sonra kare hızı düşürülür.
//! Çıktı H.264'tür: paylaşılan yerlerin hepsi oynatır.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use crate::capture::{background, probe_duration};
use crate::compress::probe_video;
use crate::engine::cleanup::{is_recent, purge_dir};
use crate::tool::{LONG, Tool};

/// H.264'te piksel başına bit: bunun altında hareketli sahne bloklaşır (docs/OLCUM.md, Q6).
const MIN_BITS_PER_PIXEL: f64 = 0.04;
/// Kap bilgisi ve kodlayıcının sapması için pay.
const SAFETY: f64 = 0.97;
/// En düşük kabul edilen görüntü ve ses bit hızı.
const FLOOR: (u32, u32) = (150, 64);

/// Kodlama planı.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Plan {
    width: u32,
    height: u32,
    fps: f64,
    video_kbps: u32,
    audio_kbps: u32,
}

fn plan(width: u32, height: u32, fps: f64, seconds: f64, bytes: u64) -> Result<Plan, String> {
    let total = (bytes as f64 * 8.0 * SAFETY / seconds.max(0.1) / 1000.0) as u32;
    let audio_kbps = match total {
        0..=799 => FLOOR.1,
        800..=2999 => 96,
        _ => 128,
    };
    let video_kbps = total.saturating_sub(audio_kbps);
    if video_kbps < FLOOR.0 {
        let need = seconds * (FLOOR.0 + FLOOR.1) as f64 / 8.0 / SAFETY / 1000.0;
        return Err(format!("Video bu boyuta sığmayacak kadar uzun; en az {} MB gerekir. Önce kırp ya da daha büyük boyut seç.", need.ceil()));
    }
    let (width, height, fps) = shape(width, height, fps, video_kbps);
    Ok(Plan { width, height, fps, video_kbps, audio_kbps })
}

/// Bit hızının yettiği en yüksek piksel hızı; hiçbirine yetmiyorsa en küçüğü. 30 FPS'e ancak 720p ve
/// altında inilir; 720p'nin altı da 30 FPS'tir (kaynak zaten küçükse kare hızı korunabilir).
fn shape(width: u32, height: u32, fps: f64, video_kbps: u32) -> (u32, u32, f64) {
    let short = width.min(height).max(2);
    let even = |side: u32, to: u32| ((side as f64 * to as f64 / short as f64 / 2.0).round() as u32 * 2).max(2);
    let mut options = Vec::new();
    for to in [short, 1440, 1080, 720, 540, 480, 360].into_iter().filter(|to| *to <= short) {
        for rate in [fps, 60.0, 30.0].into_iter().filter(|rate| *rate <= fps) {
            let reduced = rate < fps;
            if (rate <= 30.5 && reduced && to > 720) || (rate > 30.5 && to < 720 && to != short) {
                continue;
            }
            options.push((even(width, to), even(height, to), rate));
        }
    }
    let rate = |o: &(u32, u32, f64)| o.0 as f64 * o.1 as f64 * o.2;
    options.sort_by(|a, b| rate(b).total_cmp(&rate(a)));
    let enough = options.iter().find(|o| video_kbps as f64 * 1000.0 / rate(o) >= MIN_BITS_PER_PIXEL);
    enough.or(options.last()).copied().unwrap_or((width, height, fps))
}

/// Paylaşılacak dosya: kaynak zaten sığıyorsa kendisi, sığmıyorsa geçici klasördeki küçültülmüş kopya.
/// Kopyalar bir gün kalır (pano dosyanın yolunu tutar), sonraki sığdırmada silinir. "Yer aç" da sayar.
pub fn shareable(source: &Path, title: &str, megabytes: u32) -> Result<PathBuf, String> {
    // 1 MB = 1.000.000 bayt: sınırı 1024 tabanlı sayan yerlerde de altında kalır.
    let bytes = megabytes as u64 * 1_000_000;
    if size(source)? <= bytes {
        return Ok(source.to_path_buf());
    }
    let dir = std::env::temp_dir().join("axt-boyut");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    purge_dir(&dir, &|_, meta| is_recent(meta, Duration::from_secs(24 * 3600)));
    let out = dir.join(format!("{} ({megabytes} MB).mp4", crate::editor_core::sanitize(title)));
    fit(crate::editor_core::best_h264_encoder(), source, &out, bytes)?;
    Ok(out)
}

fn size(path: &Path) -> Result<u64, String> {
    std::fs::metadata(path).map(|m| m.len()).map_err(|e| e.to_string())
}

/// `source`u `bytes`tan küçük bir MP4 olarak `out`a yazar.
fn fit(encoder: &str, source: &Path, out: &Path, bytes: u64) -> Result<(), String> {
    let info = probe_video(source).ok_or("Video okunamadı.")?;
    let seconds = probe_duration(source).filter(|d| *d > 0.0).ok_or("Videonun süresi okunamadı.")?;
    let mut plan = plan(info.width, info.height, info.fps, seconds, bytes)?;
    let part = out.with_extension("part.mp4");
    let mut result = Err("Video hedef boyuta sığdırılamadı.".to_string());
    // Kodlayıcı hedefi aşabilir: aşan oran kadar kısılıp yeniden denenir. Çok aşıyorsa bu çözünürlükte
    // daha da kısamıyordur; bit hızı kalır, görüntü küçülür. Pay her seferinde büyür: yazılım
    // kodlayıcısı %5'lik kısmaya aynı boyutla karşılık verebiliyor.
    for margin in [0.03, 0.06, 0.12, 0.24, 0.48] {
        crate::jobs::expect(seconds);
        encode(encoder, source, &part, &info, &plan)?;
        let made = size(&part)?;
        if made <= bytes {
            result = std::fs::rename(&part, out).map_err(|e| e.to_string());
            break;
        }
        let ratio = bytes as f64 / made as f64 * (1.0 - margin);
        let less = (plan.video_kbps as f64 * ratio) as u32;
        let smaller = shape(info.width, info.height, info.fps, less);
        if ratio < 0.8 && smaller != (plan.width, plan.height, plan.fps) {
            (plan.width, plan.height, plan.fps) = smaller;
        } else {
            plan.video_kbps = less.max(1);
        }
    }
    let _ = std::fs::remove_file(&part);
    result
}

fn encode(encoder: &str, source: &Path, out: &Path, info: &crate::compress::VideoInfo, plan: &Plan) -> Result<(), String> {
    let mut filters = Vec::new();
    if plan.fps < info.fps {
        filters.push(format!("fps={}", plan.fps));
    }
    if (plan.width, plan.height) != (info.width, info.height) {
        filters.push(format!("scale={}:{}:flags=lanczos", plan.width, plan.height));
    }
    filters.push("format=yuv420p".into());
    let kbps = |value: u32| format!("{value}k");
    let mut command = background("ffmpeg");
    // İlk ses izi karışımdır; ayrı mikrofon/Discord izleri ve kamera izi alınmaz.
    command.args(["-hide_banner", "-loglevel", "error", "-y", "-i"]).arg(source).args(["-map", "0:v:0", "-map", "0:a:0?"]);
    command.args(["-vf", &filters.join(","), "-c:v", encoder]);
    match encoder {
        "h264_nvenc" => command.args(["-preset", "p6", "-tune", "hq", "-rc", "vbr", "-multipass", "fullres", "-spatial-aq", "1"]),
        "libx264" => command.args(["-preset", "veryfast"]),
        // Varsayılan kipi istenen bit hızını yarıdan fazla aşıyor (ölçüldü).
        "h264_mf" => command.args(["-rate_control", "pc_vbr"]),
        _ => &mut command,
    };
    command
        .args(["-b:v", &kbps(plan.video_kbps), "-maxrate", &kbps(plan.video_kbps * 3 / 2), "-bufsize", &kbps(plan.video_kbps * 2)])
        .args(["-c:a", "aac", "-b:a", &kbps(plan.audio_kbps), "-ac", "2", "-movflags", "+faststart"])
        .arg(out);
    let done = command.stdout(Stdio::null()).stderr(Stdio::piped()).tool_output(LONG).map_err(|e| {
        let _ = std::fs::remove_file(out);
        format!("ffmpeg çalıştırılamadı ({e})")
    })?;
    if done.status.success() {
        return Ok(());
    }
    let _ = std::fs::remove_file(out);
    let log = String::from_utf8_lossy(&done.stderr);
    Err(format!("Boyuta sığdırma başarısız: {}", log.lines().last().unwrap_or_default()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MB: u64 = 1_000_000;

    /// (kısa kenar, kare hızı)
    fn shape_at(width: u32, height: u32, fps: f64, seconds: f64, mb: u64) -> (u32, u32) {
        let p = plan(width, height, fps, seconds, mb * MB).unwrap();
        let bits = (p.video_kbps + p.audio_kbps) as f64 * 1000.0 * seconds;
        assert!(bits <= (mb * MB * 8) as f64, "bit hızı hedefi aşıyor: {p:?}");
        assert_eq!((p.width % 2, p.height % 2), (0, 0));
        (p.width.min(p.height), p.fps.round() as u32)
    }

    #[test]
    fn resolution_drops_only_when_the_bitrate_is_too_low() {
        assert_eq!(shape_at(1920, 1080, 60.0, 30.0, 50), (1080, 60));
        assert_eq!(shape_at(1920, 1080, 60.0, 30.0, 25), (1080, 60));
        assert_eq!(shape_at(1920, 1080, 60.0, 30.0, 10), (720, 60));
        assert_eq!(shape_at(1920, 1080, 60.0, 50.0, 10), (720, 30));
        assert_eq!(shape_at(1920, 1080, 60.0, 120.0, 10), (480, 30));
        assert_eq!(shape_at(3840, 2160, 60.0, 30.0, 50), (1440, 60));
        // Küçük video büyütülmez, 30 FPS 60'a çıkarılmaz.
        assert_eq!(shape_at(640, 360, 30.0, 10.0, 50), (360, 30));
        // Dikey videoda da kısa kenar küçülür, oran korunur.
        let tall = plan(1080, 1920, 60.0, 30.0, 10 * MB).unwrap();
        assert_eq!((tall.width, tall.height), (720, 1280));
    }

    #[test]
    fn too_long_video_is_refused_with_the_size_it_needs() {
        let error = plan(1920, 1080, 60.0, 3600.0, 10 * MB).unwrap_err();
        assert!(error.contains("en az 100 MB"), "{error}");
    }

    /// Gerçek kodlama: gürültülü (zor sıkışan) görüntü hedefin altında kalır, yalnızca karışık ses izi alınır.
    #[test]
    fn hard_to_compress_video_ends_up_below_the_target() {
        let dir = std::env::temp_dir().join(format!("axt-fit-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let (source, out) = (dir.join("kaynak.mp4"), dir.join("çıktı.mp4"));
        let made = crate::capture::hidden("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=60:d=3,noise=alls=12:allf=t"])
            .args(["-f", "lavfi", "-i", "sine=d=3", "-f", "lavfi", "-i", "sine=f=880:d=3", "-map", "0:v", "-map", "1:a", "-map", "2:a"])
            .args(crate::ffmpeg::h264_cpu(20, "ultrafast"))
            .args(["-pix_fmt", "yuv420p", "-c:a", "aac"])
            .arg(&source)
            .status()
            .unwrap();
        assert!(made.success());
        let size = |p: &Path| std::fs::metadata(p).unwrap().len();
        assert!(size(&source) > 2 * MB, "örnek yeterince büyük değil: {}", size(&source));

        // Ekran kartı ve yazılım kodlayıcısı ayrı ayrı: bit hızına uymaları farklı.
        for encoder in [crate::editor_core::best_h264_encoder(), crate::ffmpeg::software_h264()] {
            fit(encoder, &source, &out, MB / 2).unwrap();
            let info = crate::compress::probe_video(&out).unwrap();
            println!("{encoder}: {} → {} bayt, {}p{}", size(&source), size(&out), info.height, info.fps);
            assert!((MB / 8..=MB / 2).contains(&size(&out)), "{encoder}: boyut {}", size(&out));
            assert_eq!(info.codec, "h264");
            assert!(info.height < 720 || info.fps < 59.0, "{encoder}: görüntü küçültülmedi");
            assert!((crate::capture::probe_duration(&out).unwrap() - 3.0).abs() < 0.3);
            assert_eq!(crate::editor_core::audio_stream_count(&out.to_string_lossy()), 1);
        }

        // Zaten sığan dosya yeniden kodlanmaz; başlıktaki yasak karakterler dosya adına geçmez.
        assert_eq!(shareable(&source, "Ace: 5/5?", 500).unwrap(), source);
        let copy = shareable(&source, "Ace: 5/5?", 2).unwrap();
        assert_eq!(copy.file_name().unwrap().to_string_lossy(), "Ace_ 5_5_ (2 MB).mp4");
        assert!(size(&copy) <= 2 * MB);
        std::fs::remove_file(copy).unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
