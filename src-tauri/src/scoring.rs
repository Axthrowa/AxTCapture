//! Klip puanı (0-100): olaylar + ses tepesi + hareket yoğunluğu. "Günün en iyi klipleri" bununla sıralanır.

use crate::tool::{LONG, Tool};
use std::path::Path;
use std::process::Stdio;

use crate::models::Clip;

/// Videodan ölçülenler: en yüksek ses (dB, 0 = tam ölçek) ve sahne değişimi sayısı.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Signals {
    pub max_db: f32,
    pub scene_changes: u32,
}

/// Tek geçişte ölçer; düşük çözünürlük ve kare hızıyla, oyun sürerken bile hafif kalır.
pub fn analyze(path: &Path) -> Option<Signals> {
    let out = crate::capture::background("ffmpeg")
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(path)
        .args([
            "-vf",
            "fps=4,scale=160:-2,select='gt(scene,0.25)',metadata=print:file=-",
            "-af",
            "volumedetect",
            "-f",
            "null",
            "-",
        ])
        .stdin(Stdio::null())
        .tool_output(LONG)
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    let stderr = String::from_utf8_lossy(&out.stderr);
    Some(Signals {
        max_db: parse_max_db(&stderr).unwrap_or(-60.0),
        scene_changes: stdout.lines().filter(|l| l.contains("lavfi.scene_score")).count() as u32,
    })
}

fn parse_max_db(log: &str) -> Option<f32> {
    let line = log.lines().find(|l| l.contains("max_volume:"))?;
    line.split("max_volume:").nth(1)?.trim().trim_end_matches("dB").trim().parse().ok()
}

fn event_weight(kind: &str) -> f32 {
    match kind {
        "ace" => 24.0,
        "clutch" => 20.0,
        "kill" | "headshot" | "goal" => 14.0,
        "knock" => 10.0,
        "assist" | "save" | "objective" => 7.0,
        "highlight" | "bookmark" => 5.0,
        _ => 0.0,
    }
}

pub fn score(clip: &Clip, signals: Signals) -> f32 {
    let events: f32 = if clip.markers.is_empty() {
        event_weight(&clip.event_type)
    } else {
        clip.markers.iter().map(|m| event_weight(&m.kind)).sum()
    };
    let events = events.min(50.0);
    let audio = ((signals.max_db + 30.0) / 30.0).clamp(0.0, 1.0) * 25.0;
    let per_ten = signals.scene_changes as f32 / clip.duration_secs.max(1.0) as f32 * 10.0;
    let motion = (per_ten / 6.0).clamp(0.0, 1.0) * 25.0;
    ((events + audio + motion) * 10.0).round() / 10.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Marker;

    fn clip(kinds: &[&str]) -> Clip {
        Clip {
            duration_secs: 20.0,
            event_type: "manual".into(),
            markers: kinds.iter().map(|k| Marker { seconds: 1.0, kind: k.to_string(), label: String::new() }).collect(),
            ..Default::default()
        }
    }

    #[test]
    fn more_action_scores_higher() {
        let loud = Signals { max_db: -1.0, scene_changes: 10 };
        let quiet = Signals { max_db: -40.0, scene_changes: 0 };
        let triple = score(&clip(&["kill", "kill", "kill"]), loud);
        let single = score(&clip(&["kill"]), loud);
        assert!(triple > single);
        assert!(single > score(&clip(&["kill"]), quiet));
        assert_eq!(score(&clip(&[]), quiet), 0.0);
        assert!(score(&clip(&["ace", "kill", "kill", "kill", "kill"]), loud) <= 100.0);
    }

    #[test]
    fn reads_ffmpeg_volume_line() {
        let log = "[Parsed_volumedetect_0 @ 0x1] mean_volume: -22.1 dB\n[Parsed_volumedetect_0 @ 0x1] max_volume: -3.4 dB\n";
        assert_eq!(parse_max_db(log), Some(-3.4));
    }
}
