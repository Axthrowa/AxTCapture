//! FAZ M3 · Supercut: bir maçın seçili olay türlerini (öncesi/sonrası saniyeleriyle) tek videoda toplar.
//! Kaynak: varsa "tüm maç" videosu ve işaretleri, yoksa maç sırasında alınan olay klipleri.

use crate::tool::{LONG, Tool};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use crate::capture::background;

/// Bir kaynak dosyadaki olay anlarından (saniye, tür) kesilecek aralıklar: tür süzülür, öncesi/sonrası
/// eklenir, dosya sınırına kırpılır, çakışan/yakın (≤1 sn) aralıklar birleştirilir.
pub fn plan_ranges(events: &[(f64, String)], kinds: &[String], pre: f64, post: f64, duration: f64) -> Vec<(f64, f64)> {
    let mut spans: Vec<(f64, f64)> = events
        .iter()
        .filter(|(_, k)| kinds.is_empty() || kinds.iter().any(|x| x.eq_ignore_ascii_case(k)))
        .map(|(t, _)| ((t - pre).max(0.0), if duration > 0.0 { (t + post).min(duration) } else { t + post }))
        .filter(|(a, b)| b - a >= 0.5)
        .collect();
    spans.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let mut out: Vec<(f64, f64)> = Vec::new();
    for (a, b) in spans {
        match out.last_mut() {
            Some(last) if a <= last.1 + 1.0 => last.1 = last.1.max(b),
            _ => out.push((a, b)),
        }
    }
    out
}

/// Oturum [s, e] ile maç [a, b] çakışması, oturum başından saniye olarak (≥ 5 sn ise).
pub fn overlap(s: std::time::SystemTime, e: std::time::SystemTime, a: std::time::SystemTime, b: std::time::SystemTime) -> Option<(f64, f64)> {
    let from = a.max(s);
    let to = b.min(e);
    let len = to.duration_since(from).ok()?.as_secs_f64();
    if len < 5.0 {
        return None;
    }
    let off = from.duration_since(s).ok()?.as_secs_f64();
    Some((off, off + len))
}

/// Parça kesme komutunun argümanları: kare doğruluğu için görüntü yeniden kodlanır (akış kopyası anahtar
/// kareye kayar: canlı testte 2+2 sn yerine 13 sn çıkıyordu), tüm ses izleri AAC olarak korunur.
pub fn piece_args(a: f64, b: f64, encoder: &str) -> Vec<String> {
    let mut v: Vec<String> = ["-map", "0:v:0", "-map", "0:a?", "-t"].iter().map(|s| s.to_string()).collect();
    v.push(format!("{:.3}", (b - a).max(0.1)));
    v.extend(["-c:v".to_string(), encoder.to_string()]);
    match encoder {
        "libx264" | "h264_mf" => {
            v.truncate(v.len() - 2);
            v.extend(crate::ffmpeg::cpu_args(encoder, 18, "veryfast"));
        }
        "h264_nvenc" => v.extend(["-preset", "p5", "-rc", "vbr", "-cq", "19", "-b:v", "0"].iter().map(|s| s.to_string())),
        _ => v.extend(["-b:v", "20M"].iter().map(|s| s.to_string())),
    }
    v.extend(["-pix_fmt", "yuv420p", "-r", "60", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-avoid_negative_ts", "make_zero"].iter().map(|s| s.to_string()));
    v
}

/// Parçaları kesip sırayla birleştirir (tüm ses izleri korunur).
pub fn build(pieces: &[(PathBuf, f64, f64)], output: &Path) -> Result<(), String> {
    if pieces.is_empty() {
        return Err("Seçilen olay türlerinde an bulunamadı.".into());
    }
    let temp = output.with_extension("parts");
    let _ = fs::create_dir_all(&temp);
    let result = join(pieces, &temp, output);
    let _ = fs::remove_dir_all(&temp);
    if result.is_err() {
        let _ = fs::remove_file(output);
    }
    result
}

fn join(pieces: &[(PathBuf, f64, f64)], temp: &Path, output: &Path) -> Result<(), String> {
    let mut made = Vec::new();
    for (i, (src, a, b)) in pieces.iter().enumerate() {
        crate::jobs::step(i, pieces.len() + 1)?;
        crate::jobs::expect(b - a);
        // Ortak kap: farklı kaynaklardan gelen parçalar da aynı biçimde birleşir.
        let dest = temp.join(format!("p{i:03}.mkv"));
        let ok = background("ffmpeg")
            .args(["-hide_banner", "-loglevel", "error", "-y", "-ss", &format!("{a:.3}"), "-i"])
            .arg(src)
            .args(piece_args(*a, *b, crate::editor_core::best_h264_encoder()))
            .arg(&dest)
            .stdin(Stdio::null())
            .tool_status(LONG)
            .map(|s| s.success())
            .unwrap_or(false);
        if ok && dest.exists() {
            made.push(dest);
        }
    }
    if made.is_empty() {
        return Err("Parçalar kesilemedi.".into());
    }
    let list = temp.join("list.txt");
    let mut file = File::create(&list).map_err(|e| e.to_string())?;
    for p in &made {
        writeln!(file, "file '{}'", p.to_string_lossy().replace('\\', "/").replace('\'', "")).ok();
    }
    drop(file);
    crate::jobs::step(pieces.len(), pieces.len() + 1)?;
    let ok = background("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i"])
        .arg(&list)
        .args(["-map", "0", "-c", "copy", "-movflags", "+faststart"])
        .arg(output)
        .stdin(Stdio::null())
        .tool_status(LONG)
        .map(|s| s.success())
        .unwrap_or(false);
    if ok && output.exists() {
        Ok(())
    } else {
        Err("Supercut birleştirilemedi.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges_filter_pad_merge() {
        let ev = vec![(10.0, "kill".to_string()), (12.5, "kill".to_string()), (40.0, "death".to_string()), (1.0, "Kill".to_string())];
        let r = plan_ranges(&ev, &["kill".to_string()], 3.0, 2.0, 60.0);
        assert_eq!(r, vec![(0.0, 3.0), (7.0, 14.5)]);
        let all = plan_ranges(&ev, &[], 3.0, 2.0, 41.0);
        assert_eq!(all.last(), Some(&(37.0, 41.0)));
        assert!(plan_ranges(&ev, &["ace".to_string()], 3.0, 2.0, 60.0).is_empty());
    }

    #[test]
    fn piece_args_reencode_video_keep_all_audio() {
        let v = piece_args(2.0, 4.5, "libx264");
        let t = v.iter().position(|x| x == "-t").unwrap();
        assert_eq!(v[t + 1], "2.500");
        assert!(v.windows(2).any(|w| w[0] == "-map" && w[1] == "0:a?"));
        assert!(v.windows(2).any(|w| w[0] == "-c:v" && w[1] == "libx264"));
        assert!(!v.iter().any(|x| x == "copy"), "görüntü kopyalanmamalı");
    }

    #[test]
    fn session_overlap() {
        use std::time::{Duration, UNIX_EPOCH};
        let t = |s: u64| UNIX_EPOCH + Duration::from_secs(s);
        assert_eq!(overlap(t(100), t(1000), t(50), t(400)), Some((0.0, 300.0)));
        assert_eq!(overlap(t(100), t(1000), t(500), t(2000)), Some((400.0, 900.0)));
        assert_eq!(overlap(t(100), t(1000), t(1001), t(2000)), None);
    }
}
