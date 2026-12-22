//! Akıllı montaj: klipler zaman sırasına dizilir, maçın bittiği sahne (skor ekranı / zafer) en sona
//! konur, her klip olay işaretlerinin çevresine kırpılır ve hepsi tek geçişte ortak biçime getirilip
//! kısa geçişlerle birleştirilir.
//!
//! Klipler farklı kodek, çözünürlük, kare hızı ve ses izi sayısında olabilir (AV1/HEVC, 1080p/1440p,
//! oyun başına ayarlar). Kopyalayarak uç uca eklemek bu yüzden takılan ya da açılmayan dosya üretir;
//! burada her parça ölçeklenip 60 FPS'e, sesi 48 kHz stereoya getirilir ve bir kez kodlanır.

use crate::tool::{LONG, QUICK, Tool};
use std::path::{Path, PathBuf};
use std::process::Stdio;

use crate::capture::{background, probe_duration, probe_size};
use crate::models::Clip;

/// Olay anından önce/sonra montajda kalan süre (sn).
const LEAD: f64 = 3.0;
const TAIL: f64 = 2.5;
/// Parça başı/sonu geçişi (sn).
const FADE: f64 = 0.25;
/// Çok kısa parça montajda göz kırpması gibi durur.
const MIN_PIECE: f64 = 3.0;

#[derive(Debug, Clone, PartialEq)]
pub struct Piece {
    pub path: PathBuf,
    pub start: f64,
    pub end: f64,
    /// Maçın bittiği sahne (montajın sonu).
    pub ending: bool,
}

fn is_ending(clip: &Clip) -> bool {
    matches!(clip.event_type.as_str(), "matchend" | "win")
}

fn is_moment(kind: &str) -> bool {
    matches!(kind, "kill" | "headshot" | "ace" | "clutch" | "knock" | "goal" | "assist" | "save" | "objective" | "win" | "matchend")
}

/// Sıra ve kırpma: eskiden yeniye, bitiş sahneleri sonda; olay işareti olan klipler olayların
/// çevresine kırpılır (bitiş sahnesi skor ekranıyla birlikte, sonuna kadar kalır).
pub fn plan(clips: &[Clip], duration_of: impl Fn(&Clip) -> f64) -> Vec<Piece> {
    let mut ordered: Vec<&Clip> = clips.iter().collect();
    ordered.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    ordered.sort_by_key(|c| is_ending(c));
    ordered
        .into_iter()
        .filter_map(|clip| {
            let duration = duration_of(clip);
            if duration <= 0.5 {
                return None;
            }
            let moments: Vec<f64> = clip.markers.iter().filter(|m| is_moment(&m.kind)).map(|m| m.seconds).collect();
            let ending = is_ending(clip);
            let (mut start, mut end) = match (moments.iter().cloned().reduce(f64::min), moments.iter().cloned().reduce(f64::max)) {
                (Some(first), Some(last)) => ((first - LEAD).max(0.0), if ending { duration } else { (last + TAIL).min(duration) }),
                _ => (0.0, duration),
            };
            if end - start < MIN_PIECE {
                let pad = (MIN_PIECE - (end - start)) / 2.0;
                start = (start - pad).max(0.0);
                end = (start + MIN_PIECE).min(duration);
            }
            Some(Piece { path: PathBuf::from(&clip.path), start, end, ending })
        })
        .collect()
}

fn has_audio(path: &Path) -> bool {
    background("ffprobe")
        .args(["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0"])
        .arg(path)
        .stdin(Stdio::null())
        .tool_output(QUICK)
        .map(|o| !String::from_utf8_lossy(&o.stdout).trim().is_empty())
        .unwrap_or(false)
}

fn encoder_args() -> Vec<String> {
    let list = background("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .stdin(Stdio::null())
        .tool_output(QUICK)
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    if list.contains("h264_nvenc") {
        ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "20", "-b:v", "0"].map(String::from).to_vec()
    } else {
        crate::ffmpeg::h264_cpu(20, "veryfast")
    }
}

/// Montaj filtresi: her parça kırpılır, ortak boyuta (siyah kenarla) ve 60 FPS'e getirilir, sesi
/// stereo 48 kHz'e çevrilir (sessiz klibe sessizlik eklenir), başı/sonu yumuşatılır, sonra sırayla eklenir.
pub fn filter(pieces: &[Piece], audio: &[bool], (w, h): (u32, u32)) -> String {
    let mut graph = String::new();
    let mut joins = String::new();
    for (i, p) in pieces.iter().enumerate() {
        let len = (p.end - p.start).max(0.1);
        let out = (len - FADE).max(0.0);
        graph.push_str(&format!(
            "[{i}:v:0]trim=start={:.3}:end={:.3},setpts=PTS-STARTPTS,scale={w}:{h}:force_original_aspect_ratio=decrease,\
pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=60,format=yuv420p,\
fade=t=in:st=0:d={FADE},fade=t=out:st={out:.3}:d={FADE}[v{i}];",
            p.start, p.end
        ));
        if audio.get(i).copied().unwrap_or(false) {
            graph.push_str(&format!(
                "[{i}:a:0]atrim=start={:.3}:end={:.3},asetpts=PTS-STARTPTS,aresample=48000,\
aformat=sample_fmts=fltp:channel_layouts=stereo,afade=t=in:st=0:d={FADE},afade=t=out:st={out:.3}:d={FADE}[a{i}];",
                p.start, p.end
            ));
        } else {
            graph.push_str(&format!("anullsrc=r=48000:cl=stereo,atrim=duration={len:.3},aformat=sample_fmts=fltp[a{i}];"));
        }
        joins.push_str(&format!("[v{i}][a{i}]"));
    }
    graph.push_str(&format!("{joins}concat=n={}:v=1:a=1[v][a]", pieces.len()));
    graph
}

pub fn build(clips: &[Clip], output: &Path) -> Result<PathBuf, String> {
    build_titled(clips, output, "")
}

pub fn build_titled(clips: &[Clip], output: &Path, title: &str) -> Result<PathBuf, String> {
    let present: Vec<Clip> = clips.iter().filter(|c| Path::new(&c.path).exists()).cloned().collect();
    let pieces = plan(&present, |c| {
        if c.duration_secs > 0.0 { c.duration_secs } else { probe_duration(Path::new(&c.path)).unwrap_or(0.0) }
    });
    if pieces.is_empty() {
        return Err("Montaj için oynatılabilir klip yok.".into());
    }
    // Hedef boyut: ilk parçanın boyutu (en fazla 1080p yükseklik, çift sayılar).
    let (w, h) = probe_size(&pieces[0].path).unwrap_or((1920, 1080));
    let (w, h) = if h > 1080 { ((w as u64 * 1080 / h as u64) as u32, 1080) } else { (w, h) };
    let (w, h) = (w / 2 * 2, h / 2 * 2);
    let audio: Vec<bool> = pieces.iter().map(|p| has_audio(&p.path)).collect();
    let mut command = background("ffmpeg");
    command.args(["-hide_banner", "-loglevel", "error", "-y"]);
    for p in &pieces {
        command.arg("-i").arg(&p.path);
    }
    command
        .args(["-filter_complex", &filter(&pieces, &audio, (w, h)), "-map", "[v]", "-map", "[a]"])
        .args(encoder_args())
        .args(["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"]);
    if !title.trim().is_empty() {
        command.arg("-metadata").arg(format!("title={}", title.trim()));
    }
    let result = command.arg(output).stdin(Stdio::null()).stderr(Stdio::piped()).tool_output(LONG).map_err(|e| e.to_string())?;
    if result.status.success() && output.exists() {
        Ok(output.to_path_buf())
    } else {
        let _ = std::fs::remove_file(output);
        let log = String::from_utf8_lossy(&result.stderr);
        Err(format!("Montaj birleştirilemedi: {}", log.lines().rev().take(2).collect::<Vec<_>>().join(" | ")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Marker;

    fn clip(at: &str, kind: &str, markers: &[(f64, &str)], path: &str) -> Clip {
        Clip {
            path: path.into(),
            created_at: at.into(),
            kind: "clip".into(),
            event_type: kind.into(),
            duration_secs: 20.0,
            markers: markers.iter().map(|(s, k)| Marker { seconds: *s, kind: k.to_string(), label: String::new() }).collect(),
            ..Default::default()
        }
    }

    #[test]
    fn orders_by_time_and_puts_match_end_last() {
        let clips = vec![
            clip("2026-10-12T20:30:00+03:00", "matchend", &[(12.0, "matchend")], "end.mp4"),
            clip("2026-10-12T20:10:00+03:00", "kill", &[(8.0, "kill"), (10.0, "kill")], "b.mp4"),
            clip("2026-10-12T20:05:00+03:00", "manual", &[], "a.mp4"),
        ];
        let pieces = plan(&clips, |c| c.duration_secs);
        let names: Vec<_> = pieces.iter().map(|p| p.path.to_string_lossy().to_string()).collect();
        assert_eq!(names, ["a.mp4", "b.mp4", "end.mp4"]);
        // İşaretsiz klip tamamen, kill klibi olayların çevresiyle, bitiş sahnesi sonuna kadar.
        assert_eq!((pieces[0].start, pieces[0].end), (0.0, 20.0));
        assert_eq!((pieces[1].start, pieces[1].end), (5.0, 12.5));
        assert_eq!((pieces[2].start, pieces[2].end, pieces[2].ending), (9.0, 20.0, true));
    }

    /// Farklı boyut, kare hızı ve sesi olmayan klipler tek oynatılabilir dosyada birleşir.
    #[test]
    fn mixed_clips_render_into_one_video() {
        let dir = std::env::temp_dir().join(format!("axt-montage-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let make = |name: &str, size: &str, rate: &str, audio: bool| -> Option<String> {
            let path = dir.join(name);
            let mut c = background("ffmpeg");
            c.args(["-v", "error", "-y", "-f", "lavfi", "-i", &format!("testsrc2=size={size}:rate={rate}:d=8")]);
            if audio {
                c.args(["-f", "lavfi", "-i", "sine=d=8", "-c:a", "aac"]);
            }
            c.args(crate::ffmpeg::h264_cpu(20, "veryfast")).args(["-pix_fmt", "yuv420p", "-shortest"]).arg(&path);
            c.status().ok()?.success().then(|| path.to_string_lossy().to_string())
        };
        let (Some(a), Some(b), Some(e)) = (make("a.mp4", "1280x720", "30", true), make("b.mp4", "1920x1080", "60", false), make("e.mp4", "1280x720", "60", true)) else {
            return; // ffmpeg yok
        };
        let clips = vec![
            clip("2026-10-12T20:20:00+03:00", "matchend", &[(4.0, "matchend")], &e),
            clip("2026-10-12T20:00:00+03:00", "kill", &[(4.0, "kill")], &a),
            clip("2026-10-12T20:10:00+03:00", "kill", &[], &b),
        ]
        .into_iter()
        .map(|mut c| {
            c.duration_secs = 8.0;
            c
        })
        .collect::<Vec<_>>();
        let out = dir.join("montaj.mp4");
        build_titled(&clips, &out, "Deneme").expect("montaj");
        // a: 1.0-6.5 (5.5 sn), b: tamamı (8), e: 1.0-8 (7) = 20.5 sn
        let length = probe_duration(&out).unwrap();
        assert!((length - 20.5).abs() < 0.5, "süre {length}");
        assert_eq!(probe_size(&out), Some((1280, 720)));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
