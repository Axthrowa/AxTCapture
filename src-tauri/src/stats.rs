use serde::Serialize;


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
    let mut ram_mb = 0.0;
    
    // We remove sysinfo completely to prevent anti-cheat from getting angry.
    // Use windows GetProcessMemoryInfo instead to get RAM.
    unsafe {
        use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
        use windows::Win32::System::Threading::GetCurrentProcess;
        let mut counters = PROCESS_MEMORY_COUNTERS::default();
        counters.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
        if windows::Win32::System::ProcessStatus::K32GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, counters.cb).as_bool() {
            ram_mb = counters.WorkingSetSize as f64 / 1024.0 / 1024.0;
        }
    }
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
