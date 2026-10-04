use std::path::Path;
use std::time::{Duration, Instant};

use crate::models::UserSettings;

pub enum Pulse {
    Continue,
    End,
}

pub fn record_for<F: FnMut() -> Pulse>(
    hwnd: u64,
    game_name: &str,
    user: &UserSettings,
    path: &Path,
    duration: Duration,
    mut pulse: F,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    let (x, y, width, height) = if user.force_window_capture || user.advanced_window {
        window_bounds(hwnd).unwrap_or_else(|| monitor_bounds(user.monitor_index))
    } else {
        monitor_bounds(user.monitor_index)
    };
    let (_out_w, _out_h, scale_filter) = output_frame(user, width, height);
    let fps = user.fps.clamp(30, 240);
    let encoder = pick_encoder(user);
    let qp = user.cq.clamp(16, 32).to_string();
    let filter = video_filter(user, &scale_filter);
    let mut command = hidden_ffmpeg();
    command.args([
        "-y",
        "-thread_queue_size", "1024",
        "-f", "gdigrab",
        "-framerate", &fps.to_string(),
        "-draw_mouse", if user.capture_cursor { "1" } else { "0" },
        "-offset_x", &x.to_string(),
        "-offset_y", &y.to_string(),
        "-video_size", &format!("{width}x{height}"),
        "-i", "desktop",
    ]);
    if let Some(filter) = filter.as_deref() {
        command.args(["-vf", filter]);
    }
    command.args([
        "-c:v", encoder,
        "-preset", "p1",
        "-tune", "ull",
        "-rc", "constqp",
        "-qp", &qp,
        "-g", &(fps * 2).to_string(),
        "-movflags", "+frag_keyframe+empty_moov",
        "-t", &format!("{}", duration.as_secs().max(1)),
    ]);
    command.arg(path);
    let audio = crate::audio_mix::start(user, hwnd, game_name, path);
    let mut child = command.spawn().map_err(|e| format!("ffmpeg başlatılamadı: {e}"))?;
    lower_priority(&child);
    let deadline = Instant::now() + duration;
    while Instant::now() < deadline {
        if matches!(pulse(), Pulse::End) {
            break;
        }
        if child.try_wait().map_err(|e| e.to_string())?.is_some() {
            break;
        }
        std::thread::sleep(Duration::from_millis(80));
    }
    let _ = child.kill();
    let _ = child.wait();
    if !path.exists() {
        return Err("Kayıt dosyası oluşmadı. ffmpeg ve NVENC hazır olmalı.".into());
    }
    audio.finish_mux(path, user.audio_separate);
    Ok(())
}

fn hidden_ffmpeg() -> std::process::Command {
    let mut command = std::process::Command::new("ffmpeg");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

fn pick_encoder(user: &UserSettings) -> &'static str {
    match user.encoder.as_str() {
        "av1_nvenc" => "av1_nvenc",
        "h264_nvenc" => "h264_nvenc",
        "hevc_nvenc" => "hevc_nvenc",
        _ if user.use_av1 => "av1_nvenc",
        _ => "hevc_nvenc",
    }
}

fn output_frame(user: &UserSettings, src_w: u32, src_h: u32) -> (u32, u32, String) {
    let (box_w, box_h) = match user.resolution.as_str() {
        "1280x720" => (1280u32, 720u32),
        "2560x1440" => (2560, 1440),
        "3840x2160" => (3840, 2160),
        "1920x1080" => (1920, 1080),
        _ => return (src_w, src_h, String::new()),
    };
    match user.aspect_mode.as_str() {
        "stretch" => (box_w, box_h, format!("scale={box_w}:{box_h}")),
        "crop" => (
            box_w,
            box_h,
            format!("scale={box_w}:{box_h}:force_original_aspect_ratio=increase,crop={box_w}:{box_h}"),
        ),
        _ => {
            let (w, h) = crate::scale::target_size(src_w, src_h, &user.resolution);
            let filter = if w != src_w || h != src_h { format!("scale={w}:{h}") } else { String::new() };
            (w, h, filter)
        }
    }
}

fn video_filter(user: &UserSettings, scale_filter: &str) -> Option<String> {
    let mut parts = Vec::new();
    if user.hdr_tonemap {
        parts.push("colorspace=all=bt709:trc=bt709:format=yuv420p".to_string());
    }
    if !scale_filter.is_empty() {
        parts.push(scale_filter.to_string());
    }
    if user.watermark {
        let (x, y) = match user.watermark_position.as_str() {
            "top-left" => ("24", "24"),
            "top-right" => ("w-tw-24", "24"),
            "bottom-left" => ("24", "h-th-24"),
            _ => ("w-tw-24", "h-th-24"),
        };
        parts.push(format!(
            "drawtext=fontfile='C\\:/Windows/Fonts/arial.ttf':text='AxT':fontsize=28:fontcolor=white@0.8:x={x}:y={y}"
        ));
    }
    if parts.is_empty() { None } else { Some(parts.join(",")) }
}

pub fn window_bounds(hwnd: u64) -> Option<(i32, i32, u32, u32)> {
    if hwnd == 0 {
        return None;
    }
    #[repr(C)]
    struct Rect { left: i32, top: i32, right: i32, bottom: i32 }
    #[link(name = "user32")]
    extern "system" {
        fn IsWindow(hwnd: isize) -> i32;
        fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
    }
    unsafe {
        if IsWindow(hwnd as isize) == 0 {
            return None;
        }
        let mut rect = Rect { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(hwnd as isize, &mut rect) == 0 {
            return None;
        }
        let width = (rect.right - rect.left).max(2) as u32 / 2 * 2;
        let height = (rect.bottom - rect.top).max(2) as u32 / 2 * 2;
        if width < 320 || height < 240 {
            return None;
        }
        Some((rect.left, rect.top, width, height))
    }
}

pub fn monitor_bounds(index: u32) -> (i32, i32, u32, u32) {
    let list = list_monitors();
    let item = list.iter().find(|m| m.index == index).or(list.iter().find(|m| m.is_primary)).or(list.first());
    if let Some(item) = item {
        let width = (item.width as u32).max(2) / 2 * 2;
        let height = (item.height as u32).max(2) / 2 * 2;
        return (item.x, item.y, width, height);
    }
    (0, 0, 1920, 1080)
}

fn lower_priority(child: &std::process::Child) {
    #[cfg(windows)]
    unsafe {
        use std::os::windows::io::AsRawHandle;
        #[link(name = "kernel32")]
        extern "system" {
            fn SetPriorityClass(handle: isize, class: u32) -> i32;
        }
        SetPriorityClass(child.as_raw_handle() as isize, 0x00004000);
    }
    let _ = child;
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub id: String,
    pub index: u32,
    pub name: String,
    pub is_primary: bool,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

pub fn list_monitors() -> Vec<MonitorInfo> {
    #[repr(C)]
    struct Rect { left: i32, top: i32, right: i32, bottom: i32 }
    #[repr(C)]
    struct Info { cb_size: u32, monitor: Rect, work: Rect, flags: u32 }
    struct State { items: Vec<MonitorInfo> }
    unsafe extern "system" fn callback(hmon: isize, _hdc: isize, rect: *const Rect, data: isize) -> i32 {
        let state = &mut *(data as *mut State);
        let mut info = Info { cb_size: std::mem::size_of::<Info>() as u32, monitor: Rect { left: 0, top: 0, right: 0, bottom: 0 }, work: Rect { left: 0, top: 0, right: 0, bottom: 0 }, flags: 0 };
        #[link(name = "user32")]
        extern "system" {
            fn GetMonitorInfoW(hmon: isize, info: *mut Info) -> i32;
        }
        GetMonitorInfoW(hmon, &mut info);
        let bounds = if rect.is_null() { &info.monitor } else { &*rect };
        let index = state.items.len() as u32;
        let width = bounds.right - bounds.left;
        let height = bounds.bottom - bounds.top;
        let primary = info.flags & 1 != 0;
        state.items.push(MonitorInfo {
            id: format!("\\\\.\\DISPLAY{}", index + 1),
            index,
            name: format!("Monitör {} ({}x{}{})", index + 1, width, height, if primary { " - Birincil Oyun Ekranı" } else { "" }),
            is_primary: primary,
            x: bounds.left,
            y: bounds.top,
            width,
            height,
        });
        1
    }
    #[link(name = "user32")]
    extern "system" {
        fn EnumDisplayMonitors(hdc: isize, clip: *const u8, proc: unsafe extern "system" fn(isize, isize, *const Rect, isize) -> i32, data: isize) -> i32;
    }
    let mut state = State { items: Vec::new() };
    unsafe { EnumDisplayMonitors(0, std::ptr::null(), callback, &mut state as *mut State as isize); }
    if state.items.is_empty() {
        state.items.push(MonitorInfo { id: "\\\\.\\DISPLAY1".into(), index: 0, name: "Monitör 1 (1920x1080 - Birincil Oyun Ekranı)".into(), is_primary: true, x: 0, y: 0, width: 1920, height: 1080 });
    }
    state.items
}

pub fn capture_screenshot(monitor_index: u32, path: &Path, capture_cursor: bool) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    let (x, y, width, height) = monitor_bounds(monitor_index);
    let status = hidden_ffmpeg()
        .args([
            "-y", "-f", "gdigrab", "-framerate", "30",
            "-draw_mouse", if capture_cursor { "1" } else { "0" },
            "-offset_x", &x.to_string(),
            "-offset_y", &y.to_string(),
            "-video_size", &format!("{width}x{height}"),
            "-i", "desktop",
            "-frames:v", "1",
        ])
        .arg(path)
        .status()
        .map_err(|e| format!("ffmpeg ekran görüntüsü: {e}"))?;
    if status.success() && path.exists() {
        Ok(())
    } else {
        Err("Ekran görüntüsü alınamadı.".into())
    }
}
