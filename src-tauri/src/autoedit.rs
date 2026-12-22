//! Otomatik düzenleme: otomatik kliplere seçilen şablon kendiliğinden uygulanır.
//! Kill/ace/clutch anlarının çevresi ağır çekime alınır ve/veya yakınlaştırılır; geri kalan aynen kalır.
//! Asıl klibe dokunulmaz, düzenlenmiş kopya ayrı dosya olarak yazılır.

use crate::tool::{LONG, QUICK, Tool};
use std::path::Path;
use std::process::Stdio;

use crate::capture::{background, hidden};
use crate::models::Marker;

/// Olaydan önce ve sonra efekt uygulanan süre (saniye).
const LEAD: f64 = 0.8;
const TAIL: f64 = 0.5;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Piece {
    pub start: f64,
    pub end: f64,
    /// Bu parça olay anı mı (efekt uygulanır)?
    pub moment: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Template {
    pub slow: bool,
    pub zoom: bool,
}

/// "" (kapalı) | "slowmo" | "zoom" | "slowmo_zoom"
pub fn template(name: &str) -> Option<Template> {
    match name {
        "slowmo" => Some(Template { slow: true, zoom: false }),
        "zoom" => Some(Template { slow: false, zoom: true }),
        "slowmo_zoom" => Some(Template { slow: true, zoom: true }),
        _ => None,
    }
}

fn is_moment(kind: &str) -> bool {
    matches!(kind, "kill" | "headshot" | "ace" | "clutch" | "knock" | "goal")
}

/// Klibi normal ve olay parçalarına böler; çakışan olay pencereleri birleşir.
pub fn plan(markers: &[Marker], duration: f64) -> Vec<Piece> {
    let mut windows: Vec<(f64, f64)> = markers
        .iter()
        .filter(|m| is_moment(&m.kind))
        .map(|m| ((m.seconds - LEAD).max(0.0), (m.seconds + TAIL).min(duration)))
        .filter(|(a, b)| b - a > 0.2)
        .collect();
    windows.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut merged: Vec<(f64, f64)> = Vec::new();
    for (a, b) in windows {
        match merged.last_mut() {
            Some(last) if a <= last.1 => last.1 = last.1.max(b),
            _ => merged.push((a, b)),
        }
    }
    let mut pieces = Vec::new();
    let mut cursor = 0.0;
    for (a, b) in merged {
        if a - cursor > 0.05 {
            pieces.push(Piece { start: cursor, end: a, moment: false });
        }
        pieces.push(Piece { start: a, end: b, moment: true });
        cursor = b;
    }
    if duration - cursor > 0.05 && pieces.iter().any(|p| p.moment) {
        pieces.push(Piece { start: cursor, end: duration, moment: false });
    }
    pieces
}

/// ffmpeg filter_complex: parçaları kes, olay parçalarına efekt uygula, sırayla birleştir.
pub fn filter(pieces: &[Piece], look: Template, audio: bool) -> String {
    let mut graph = String::new();
    let mut joins = String::new();
    for (i, piece) in pieces.iter().enumerate() {
        let effect = piece.moment;
        let mut video = format!("[0:v]trim=start={:.3}:end={:.3},setpts=PTS-STARTPTS", piece.start, piece.end);
        if effect && look.slow {
            video.push_str(",setpts=2*PTS");
        }
        if effect && look.zoom {
            video.push_str(",scale=trunc(iw*1.25/2)*2:-2,crop=trunc(iw/1.25/2)*2:trunc(ih/1.25/2)*2");
        }
        // Kare hızı ve boyut parçalar arasında aynı kalsın (concat bunu ister).
        video.push_str(",fps=60,format=yuv420p");
        graph.push_str(&format!("{video}[v{i}];"));
        joins.push_str(&format!("[v{i}]"));
        if audio {
            let mut sound = format!("[0:a]atrim=start={:.3}:end={:.3},asetpts=PTS-STARTPTS", piece.start, piece.end);
            if effect && look.slow {
                sound.push_str(",atempo=0.5");
            }
            graph.push_str(&format!("{sound}[a{i}];"));
            joins.push_str(&format!("[a{i}]"));
        }
    }
    let streams = if audio { "v=1:a=1[v][a]" } else { "v=1:a=0[v]" };
    graph.push_str(&format!("{joins}concat=n={}:{streams}", pieces.len()));
    graph
}

fn has_audio(path: &Path) -> bool {
    hidden("ffprobe")
        .args(["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0"])
        .arg(path)
        .stdin(Stdio::null())
        .tool_output(QUICK)
        .map(|o| !String::from_utf8_lossy(&o.stdout).trim().is_empty())
        .unwrap_or(false)
}

fn encoder() -> Vec<String> {
    let list = hidden("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .stdin(Stdio::null())
        .tool_output(QUICK)
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    if list.contains("h264_nvenc") {
        ["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "21"].map(String::from).to_vec()
    } else {
        crate::ffmpeg::h264_cpu(20, "veryfast")
    }
}

/// Şablonu uygular. Klipte olay işareti yoksa düzenlenecek bir şey olmadığından hata döner.
pub fn render(source: &Path, output: &Path, markers: &[Marker], duration: f64, look: Template) -> Result<(), String> {
    let pieces = plan(markers, duration);
    if !pieces.iter().any(|p| p.moment) {
        return Err("Klipte olay anı yok.".into());
    }
    let audio = has_audio(source);
    let mut command = background("ffmpeg");
    command
        .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(source)
        .args(["-filter_complex", &filter(&pieces, look, audio), "-map", "[v]"]);
    if audio {
        command.args(["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]);
    }
    let status = command
        .args(encoder())
        .args(["-movflags", "+faststart"])
        .arg(output)
        .stdin(Stdio::null())
        .tool_status(LONG)
        .map_err(|e| e.to_string())?;
    if status.success() && output.exists() {
        Ok(())
    } else {
        let _ = std::fs::remove_file(output);
        Err("Otomatik düzenleme başarısız.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn marker(seconds: f64, kind: &str) -> Marker {
        Marker { seconds, kind: kind.into(), label: String::new() }
    }

    #[test]
    fn close_kills_share_one_slow_motion_window() {
        let pieces = plan(&[marker(5.0, "kill"), marker(5.6, "kill"), marker(9.0, "death"), marker(12.0, "ace")], 20.0);
        let moments: Vec<_> = pieces.iter().filter(|p| p.moment).collect();
        assert_eq!(moments.len(), 2);
        assert!((moments[0].start - 4.2).abs() < 1e-9 && (moments[0].end - 6.1).abs() < 1e-9);
        // Parçalar boşluksuz ve sıralı: klibin tamamı korunur.
        assert_eq!(pieces.first().unwrap().start, 0.0);
        assert_eq!(pieces.last().unwrap().end, 20.0);
        assert!(pieces.windows(2).all(|w| (w[0].end - w[1].start).abs() < 1e-9));
    }

    #[test]
    fn no_moments_means_nothing_to_edit() {
        assert!(plan(&[marker(3.0, "death"), marker(4.0, "assist")], 10.0).is_empty());
    }

    #[test]
    fn renders_real_clip() {
        let dir = std::env::temp_dir().join(format!("axt-autoedit-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("klip.mp4");
        let made = hidden("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=60:d=6", "-f", "lavfi", "-i", "sine=d=6"])
            .args(crate::ffmpeg::h264_cpu(20, "veryfast"))
            .args(["-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"])
            .arg(&source)
            .status();
        if !made.map(|s| s.success()).unwrap_or(false) {
            return;
        }
        let output = dir.join("duzenlendi.mp4");
        let look = template("slowmo_zoom").unwrap();
        render(&source, &output, &[marker(3.0, "kill")], 6.0, look).expect("düzenlenmeli");
        // 1.3 sn'lik olay penceresi yarı hızda: toplam süre ~1.3 sn uzar.
        let length = crate::capture::probe_duration(&output).unwrap();
        assert!((length - 7.3).abs() < 0.4, "süre {length}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
