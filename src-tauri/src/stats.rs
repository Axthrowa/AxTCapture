use serde::Serialize;
use sysinfo::System;

use crate::models::Clip;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioStats {
    pub clip_count: usize,
    pub disk_gb: f64,
    pub ram_mb: f64,
    pub last7: [u32; 7],
    pub youtube_left: u32,
}

pub fn collect(clips: &[Clip], youtube_used: u32) -> StudioStats {
    let mut system = System::new();
    let pid = sysinfo::get_current_pid().ok();
    if let Some(pid) = pid {
        system.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
    }
    let ram_mb = pid
        .and_then(|pid| system.process(pid))
        .map(|p| p.memory() as f64 / 1024.0 / 1024.0)
        .unwrap_or(0.0);
    let disk: u64 = clips.iter().filter_map(|c| std::fs::metadata(&c.path).ok()).map(|m| m.len()).sum();
    let mut last7 = [0u32; 7];
    let now = chrono::Local::now();
    for clip in clips {
        if let Ok(created) = chrono::DateTime::parse_from_rfc3339(&clip.created_at) {
            let days = (now.date_naive() - created.date_naive()).num_days();
            if (0..7).contains(&days) {
                last7[days as usize] += 1;
            }
        }
    }
    StudioStats {
        clip_count: clips.len(),
        disk_gb: disk as f64 / 1024.0 / 1024.0 / 1024.0,
        ram_mb,
        last7,
        youtube_left: 6u32.saturating_sub(youtube_used),
    }
}
