use std::fs::File;
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use crate::models::UserSettings;

pub struct Session {
    stop: Arc<AtomicBool>,
    tracks: Vec<Track>,
    overlay: Vec<Arc<AtomicIsize>>,
}

struct Track {
    name: String,
    path: PathBuf,
    join: Option<std::thread::JoinHandle<()>>,
}

pub fn mic_test() -> Result<(), String> {
    let path = std::env::temp_dir().join("axt-mic-test.wav");
    let stop = Arc::new(AtomicBool::new(false));
    let flag = Arc::clone(&stop);
    let file = path.clone();
    let worker = std::thread::spawn(move || capture_endpoint(true, &file, &flag, false, ""));
    std::thread::sleep(Duration::from_secs(2));
    stop.store(true, Ordering::Relaxed);
    let _ = worker.join();
    if !path.exists() {
        return Err("Mikrofon kaydı oluşmadı.".into());
    }
    let script = format!("(New-Object System.Media.SoundPlayer '{}').PlaySync()", path.display());
    let mut command = std::process::Command::new("powershell");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let status = command.args(["-NoProfile", "-Command", &script]).status().map_err(|e| e.to_string())?;
    if !status.success() {
        return Err("Mikrofon testi çalınamadı.".into());
    }
    Ok(())
}

pub fn start(user: &UserSettings, hwnd: u64, game_name: &str, video: &Path) -> Session {
    let stop = Arc::new(AtomicBool::new(false));
    let stem = video.with_extension("");
    let mut tracks = Vec::new();
    let game_pid = process_id(hwnd);
    if user.audio_game && game_pid != 0 {
        let g_name = game_name.to_string();
        push_track(&mut tracks, &stop, &stem, "game", move |path, stop| {
            let _ = capture_process(game_pid, &g_name, &path, &stop);
        });
    }
    if user.audio_discord {
        let discord = discord_pid();
        if discord != 0 {
            push_track(&mut tracks, &stop, &stem, "discord", move |path, stop| {
                let _ = capture_process(discord, "discord", &path, &stop);
            });
        }
    }
    if user.audio_desktop {
        let exclude = if user.audio_game { game_pid } else if user.audio_discord { discord_pid() } else { 0 };
        push_track(&mut tracks, &stop, &stem, "desktop", move |path, stop| {
            if exclude != 0 {
                let _ = capture_process_mode(exclude, "", true, &path, &stop);
            }
            if !path.exists() || std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0) < 64 {
                let _ = capture_endpoint(false, &path, &stop, false, "");
            }
        });
    }
    if user.audio_mic {
        let ptt = user.push_to_talk;
        let key = user.ptt_hotkey.clone();
        let noise = user.noise_suppression;
        let mono = user.mono_mic;
        push_track(&mut tracks, &stop, &stem, "mic", move |path, stop| {
            let _ = capture_endpoint(true, &path, &stop, ptt, &key);
            if noise {
                denoise(&path);
            }
            if mono {
                fold_mono(&path);
            }
        });
    }
    let overlay = spawn_overlay(user, hwnd, Arc::clone(&stop));
    Session { stop, tracks, overlay }
}

#[derive(Clone)]
struct TrackInfo {
    name: String,
    path: PathBuf,
}

fn push_track<F>(tracks: &mut Vec<Track>, stop: &Arc<AtomicBool>, stem: &Path, name: &str, work: F)
where
    F: FnOnce(PathBuf, Arc<AtomicBool>) + Send + 'static,
{
    let path = stem.with_extension(format!("{name}.wav"));
    let stop = Arc::clone(stop);
    let file = path.clone();
    let join = std::thread::spawn(move || work(file, stop));
    tracks.push(Track { name: name.into(), path, join: Some(join) });
}

impl Session {
    pub fn finish_mux(mut self, video: &Path, separate: bool) {
        self.stop.store(true, Ordering::Relaxed);
        for hwnd in &self.overlay {
            let handle = hwnd.load(Ordering::Relaxed);
            if handle != 0 {
                unsafe { PostMessageW(handle, 0x0010, 0, 0); }
            }
        }
        for track in &mut self.tracks {
            if let Some(join) = track.join.take() {
                let _ = join.join();
            }
        }
        let ready: Vec<TrackInfo> = self.tracks.iter().filter(|track| track.path.exists() && std::fs::metadata(&track.path).map(|meta| meta.len()).unwrap_or(0) > 64).map(|track| TrackInfo { name: track.name.clone(), path: track.path.clone() }).collect();
        if ready.is_empty() || !video.exists() {
            for track in &ready {
                let _ = std::fs::remove_file(&track.path);
            }
            return;
        }
        let mixed = video.with_extension("mux.mp4");
        let mut command = hidden();
        command.arg("-y").arg("-i").arg(video);
        for track in &ready {
            command.arg("-i").arg(&track.path);
        }
        if separate || ready.len() == 1 {
            command.arg("-map").arg("0:v:0");
            for index in 1..=ready.len() {
                command.arg("-map").arg(format!("{index}:a:0"));
            }
            command.args(["-c:v", "copy", "-c:a", "aac", "-b:a", "160k"]);
            for (index, track) in ready.iter().enumerate() {
                command.args(["-metadata:s:a:".to_string() + &index.to_string(), format!("title={}", track.name)]);
            }
        } else {
            let inputs: Vec<_> = (0..ready.len()).map(|index| format!("[{}:a]", index + 1)).collect();
            let filter = format!("{}amix=inputs={}:duration=longest:dropout_transition=0[a]", inputs.join(""), ready.len());
            command.args(["-filter_complex", &filter, "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k"]);
        }
        command.arg(&mixed);
        if command.status().map(|status| status.success()).unwrap_or(false) && mixed.exists() {
            let _ = std::fs::remove_file(video);
            let _ = std::fs::rename(&mixed, video);
        } else {
            let _ = std::fs::remove_file(&mixed);
        }
        for track in &ready {
            let _ = std::fs::remove_file(&track.path);
        }
    }
}

fn hidden() -> std::process::Command {
    let mut command = std::process::Command::new("ffmpeg");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

fn denoise(path: &Path) {
    let out = path.with_extension("clean.wav");
    let ok = hidden().args(["-y", "-i"]).arg(path).args(["-af", "afftdn", "-c:a", "pcm_s16le"]).arg(&out).status().map(|s| s.success()).unwrap_or(false);
    if ok && out.exists() {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::rename(out, path);
    }
}

fn fold_mono(path: &Path) {
    let out = path.with_extension("mono.wav");
    let ok = hidden().args(["-y", "-i"]).arg(path).args(["-ac", "1", "-c:a", "pcm_s16le"]).arg(&out).status().map(|s| s.success()).unwrap_or(false);
    if ok && out.exists() {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::rename(out, path);
    }
}

fn discord_pid() -> u32 {
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::core::BOOL;
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId};

    #[repr(C)]
    struct State { pid: u32 }

    unsafe extern "system" fn callback(hwnd: HWND, data: LPARAM) -> BOOL {
        let state = &mut *(data.0 as *mut State);
        let mut len = GetWindowTextLengthW(hwnd) as usize;
        if len > 0 {
            let mut buf = vec![0u16; len + 1];
            GetWindowTextW(hwnd, &mut buf);
            let title = String::from_utf16_lossy(&buf).to_lowercase();
            if title.contains("discord") {
                GetWindowThreadProcessId(hwnd, Some(&mut state.pid as *mut u32));
                return BOOL(0);
            }
        }
        BOOL(1)
    }

    let mut state = State { pid: 0 };
    unsafe {
        let _ = EnumWindows(Some(callback), LPARAM(&mut state as *mut _ as isize));
    }
    state.pid
}

fn process_name(pid: u32) -> String {
    String::new() // Not needed anymore, we'll pass the name explicitly
}

fn process_id(hwnd: u64) -> u32 {
    if hwnd == 0 {
        return 0;
    }
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd as isize, &mut pid);
        pid
    }
}

fn capture_process(pid: u32, name: &str, path: &Path, stop: &AtomicBool) -> Result<(), String> {
    capture_process_mode(pid, name, false, path, stop)
}

fn capture_process_mode(pid: u32, name: &str, exclude: bool, path: &Path, stop: &AtomicBool) -> Result<(), String> {
    unsafe { capture_wasapi(Some((pid, exclude, name.to_string())), false, path, stop, false, "") }
}

fn capture_endpoint(mic: bool, path: &Path, stop: &AtomicBool, ptt: bool, key: &str) -> Result<(), String> {
    unsafe { capture_wasapi(None, mic, path, stop, ptt, key) }
}

unsafe fn capture_wasapi(process: Option<(u32, bool, String)>, mic: bool, path: &Path, stop: &AtomicBool, ptt: bool, key: &str) -> Result<(), String> {
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::*;
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
    let device = if process.is_some() {
        None
    } else {
        let flow = if mic { eCapture } else { eRender };
        Some(enumerator.GetDefaultAudioEndpoint(flow, eConsole).map_err(|e| e.to_string())?)
    };
    let process_is_some = process.is_some();
    let client = if let Some((pid, exclude, name)) = process {
        let name = name.to_lowercase();
        if name.is_empty() || name.contains("tslgame") || name.contains("valorant") || name.contains("r5apex") || name.contains("pubg") {
            let flow = if mic { eCapture } else { eRender };
            let fallback = enumerator.GetDefaultAudioEndpoint(flow, eConsole).map_err(|e| e.to_string())?;
            fallback.Activate::<IAudioClient>(CLSCTX_ALL, None).map_err(|e| e.to_string())?
        } else {
            activate_process(pid, exclude)?
        }
    } else {
        device.unwrap().Activate::<IAudioClient>(CLSCTX_ALL, None).map_err(|e| e.to_string())?
    };
    let mix = client.GetMixFormat().map_err(|e| e.to_string())?;
    let format = &*mix;
    let flags = if mic || process_is_some { 0x80000000 } else { 0x00020000 | 0x80000000 };
    client.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 10_000_000, 0, mix, None).map_err(|e| e.to_string())?;
    let capture: IAudioCaptureClient = client.GetService().map_err(|e| e.to_string())?;
    client.Start().map_err(|e| e.to_string())?;
    let mut wav = Wav::create(path, format.nChannels, format.nSamplesPerSec, format.wBitsPerSample).map_err(|e| e.to_string())?;
    let vk = key_code(key);
    while !stop.load(Ordering::Relaxed) {
        let packet = match capture.GetNextPacketSize() {
            Ok(size) => size,
            Err(_) => break,
        };
        if packet == 0 {
            std::thread::sleep(Duration::from_millis(10));
            continue;
        }
        let mut data = std::ptr::null_mut();
        let mut frames = 0u32;
        let mut flags = 0u32;
        if capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None).is_err() {
            break;
        }
        let bytes = frames as usize * format.nBlockAlign as usize;
        let silent = flags & 2 != 0 || (ptt && !key_down(vk));
        if silent || data.is_null() {
            wav.write_silence(bytes);
        } else {
            wav.write_bytes(std::slice::from_raw_parts(data, bytes));
        }
        let _ = capture.ReleaseBuffer(frames);
    }
    let _ = client.Stop();
    CoTaskMemFree(Some(mix as *const _));
    wav.finish();
    Ok(())
}

unsafe fn activate_process(pid: u32, exclude: bool) -> Result<windows::Win32::Media::Audio::IAudioClient, String> {
    use windows::core::{implement, Interface, IUnknown, Ref, HRESULT};
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::System::Variant::VT_BLOB;
    #[implement(IActivateAudioInterfaceCompletionHandler)]
    struct Handler {
        slot: std::sync::Arc<std::sync::Mutex<Option<IAudioClient>>>,
        _params: Box<AUDIOCLIENT_ACTIVATION_PARAMS>,
        _blob: Box<PROPVARIANT>,
    }
    impl IActivateAudioInterfaceCompletionHandler_Impl for Handler_Impl {
        fn ActivateCompleted(&self, operation: Ref<IActivateAudioInterfaceAsyncOperation>) -> windows::core::Result<()> {
            unsafe {
                let mut result = HRESULT(0);
                let mut unknown: Option<IUnknown> = None;
                operation.unwrap().GetActivateResult(&mut result, &mut unknown)?;
                result.ok()?;
                if let Some(unknown) = unknown {
                    *self.slot.lock().unwrap_or_else(|e| e.into_inner()) = Some(unknown.cast()?);
                }
            }
            Ok(())
        }
    }
    let mut params = Box::new(AUDIOCLIENT_ACTIVATION_PARAMS {
        ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
            ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                TargetProcessId: pid,
                ProcessLoopbackMode: if exclude { PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE } else { PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE },
            },
        },
    });
    let mut blob = Box::new(PROPVARIANT::default());
    let inner = std::ops::DerefMut::deref_mut(&mut blob.Anonymous.Anonymous);
    inner.vt = VT_BLOB;
    inner.Anonymous.blob.cbSize = std::mem::size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32;
    inner.Anonymous.blob.pBlobData = params.as_mut() as *mut _ as *mut u8;
    
    let blob_ptr = blob.as_ref() as *const PROPVARIANT;
    let slot = std::sync::Arc::new(std::sync::Mutex::new(None));
    let handler: IActivateAudioInterfaceCompletionHandler = Handler {
        slot: std::sync::Arc::clone(&slot),
        _params: params,
        _blob: blob,
    }.into();
    let _operation = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, &IAudioClient::IID, Some(&*blob_ptr), &handler).map_err(|e| e.to_string())?;
    let deadline = std::time::Instant::now() + Duration::from_secs(2);
    loop {
        if let Some(client) = slot.lock().ok().and_then(|guard| guard.clone()) {
            return Ok(client);
        }
        if std::time::Instant::now() > deadline {
            return Err("oyun sesi açılamadı".into());
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

struct Wav {
    file: File,
    data_bytes: u32,
    bits: u16,
    channels: u16,
    rate: u32,
}

impl Wav {
    fn create(path: &Path, channels: u16, rate: u32, bits: u16) -> std::io::Result<Self> {
        let mut file = File::create(path)?;
        file.write_all(&wav_header(channels, rate, bits, 0))?;
        Ok(Self { file, data_bytes: 0, bits, channels, rate })
    }
    fn write_bytes(&mut self, data: &[u8]) {
        let _ = self.file.write_all(data);
        self.data_bytes = self.data_bytes.saturating_add(data.len() as u32);
    }
    fn write_silence(&mut self, bytes: usize) {
        let chunk = vec![0u8; bytes.min(65536)];
        let mut left = bytes;
        while left > 0 {
            let n = left.min(chunk.len());
            self.write_bytes(&chunk[..n]);
            left -= n;
        }
    }
    fn finish(&mut self) {
        let header = wav_header(self.channels, self.rate, self.bits, self.data_bytes);
        let _ = self.file.seek(SeekFrom::Start(0));
        let _ = self.file.write_all(&header);
    }
}

fn wav_header(channels: u16, rate: u32, bits: u16, data_bytes: u32) -> Vec<u8> {
    let block = channels as u32 * bits as u32 / 8;
    let mut header = Vec::with_capacity(44);
    header.extend(b"RIFF");
    header.extend(&(36 + data_bytes).to_le_bytes());
    header.extend(b"WAVEfmt ");
    header.extend(&16u32.to_le_bytes());
    header.extend(&if bits == 32 { 3u16 } else { 1u16 }.to_le_bytes());
    header.extend(&channels.to_le_bytes());
    header.extend(&rate.to_le_bytes());
    header.extend(&(rate * block).to_le_bytes());
    header.extend(&(block as u16).to_le_bytes());
    header.extend(&bits.to_le_bytes());
    header.extend(b"data");
    header.extend(&data_bytes.to_le_bytes());
    header
}

fn key_code(key: &str) -> i32 {
    match key.trim().to_ascii_uppercase().as_str() {
        "F1" => 0x70, "F2" => 0x71, "F3" => 0x72, "F4" => 0x73,
        "F5" => 0x74, "F6" => 0x75, "F7" => 0x76, "F8" => 0x77,
        "F9" => 0x78, "F10" => 0x79, "F11" => 0x7A, "F12" => 0x7B,
        "SPACE" => 0x20, "CTRL" => 0x11, "SHIFT" => 0x10, "ALT" => 0x12,
        other => other.chars().next().map(|ch| ch as i32).unwrap_or(b'V' as i32),
    }
}

fn key_down(vk: i32) -> bool {
    unsafe { GetAsyncKeyState(vk) as u16 & 0x8000 != 0 }
}

static LIVE_OVERLAY: std::sync::Mutex<Option<(Arc<AtomicBool>, Vec<Arc<AtomicIsize>>)>> = std::sync::Mutex::new(None);

pub fn set_live_overlay(user: &UserSettings, active: bool) -> bool {
    let mut lock = LIVE_OVERLAY.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((stop, slots)) = lock.take() {
        stop.store(true, Ordering::Relaxed);
        for slot in &slots {
            let val = slot.load(Ordering::Relaxed);
            if val != 0 {
                unsafe {
                    let _ = PostMessageW(val, 0x0010, 0, 0);
                }
            }
        }
    }
    if active {
        let stop = Arc::new(AtomicBool::new(false));
        let mut cloned = user.clone();
        cloned.overlay_inputs = true;
        let slots = spawn_overlay(&cloned, 0, Arc::clone(&stop));
        *lock = Some((stop, slots));
        true
    } else {
        false
    }
}

pub fn refresh_live_overlay(user: &UserSettings) {
    let mut lock = LIVE_OVERLAY.lock().unwrap_or_else(|e| e.into_inner());
    if lock.is_some() {
        if let Some((stop, slots)) = lock.take() {
            stop.store(true, Ordering::Relaxed);
            for slot in &slots {
                let val = slot.load(Ordering::Relaxed);
                if val != 0 {
                    unsafe {
                        let _ = PostMessageW(val, 0x0010, 0, 0);
                    }
                }
            }
        }
        let stop = Arc::new(AtomicBool::new(false));
        let mut cloned = user.clone();
        cloned.overlay_inputs = true;
        let slots = spawn_overlay(&cloned, 0, Arc::clone(&stop));
        *lock = Some((stop, slots));
    }
}

fn spawn_overlay(user: &UserSettings, hwnd: u64, stop: Arc<AtomicBool>) -> Vec<Arc<AtomicIsize>> {
    if !user.overlay_inputs {
        return Vec::new();
    }
    let (x, y, w, h) = if hwnd != 0 {
        crate::record::window_bounds(hwnd).unwrap_or_else(|| crate::record::monitor_bounds(user.monitor_index))
    } else {
        crate::record::monitor_bounds(user.monitor_index)
    };
    let mut slots = Vec::new();
    let pieces = [
        (user.overlay_keyboard, 0u8, user.overlay_key_x, user.overlay_key_y, 220i32, 126i32),
        (user.overlay_mouse, 1u8, user.overlay_mouse_x, user.overlay_mouse_y, 104i32, 172i32),
        (user.overlay_pad, 2u8, user.overlay_pad_x, user.overlay_pad_y, 204i32, 132i32),
    ];
    for (enabled, kind, px, py, width, height) in pieces {
        if !enabled {
            continue;
        }
        let slot = Arc::new(AtomicIsize::new(0));
        let published = Arc::clone(&slot);
        let flag = Arc::clone(&stop);
        let left = x + ((w.saturating_sub(width as u32) as u32) * px.min(100) / 100) as i32;
        let top = y + ((h.saturating_sub(height as u32) as u32) * py.min(100) / 100) as i32;
        std::thread::spawn(move || overlay_loop(published, left, top, width, height, kind, flag));
        slots.push(slot);
    }
    slots
}

fn overlay_loop(slot: Arc<AtomicIsize>, left: i32, top: i32, width: i32, height: i32, kind: u8, stop: Arc<AtomicBool>) {
    unsafe {
        let class_name_str = match kind {
            0 => "AxTInputOverlay_Key\0",
            1 => "AxTInputOverlay_Mouse\0",
            _ => "AxTInputOverlay_Pad\0",
        };
        let class_wide: Vec<u16> = class_name_str.encode_utf16().collect();
        let class = windows::core::PCWSTR(class_wide.as_ptr());
        let instance = GetModuleHandleW(None).unwrap_or_default();
        let window_class = WNDCLASSW {
            lpfnWndProc: Some(overlay_proc),
            hInstance: instance.into(),
            lpszClassName: class,
            hbrBackground: HBRUSH((COLOR_WINDOW.0 + 1) as *mut _),
            ..Default::default()
        };
        let _ = RegisterClassW(&window_class);
        let hwnd = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE,
            class,
            windows::core::w!("AxT"),
            WS_POPUP,
            left,
            top,
            width,
            height,
            None,
            None,
            Some(instance.into()),
            None,
        );
        let Ok(hwnd) = hwnd else { return };
        slot.store(hwnd.0 as isize, Ordering::Relaxed);
        let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0x00FF00FF), 0, LWA_COLORKEY);
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        while !stop.load(Ordering::Relaxed) {
            let mut message = MSG::default();
            while PeekMessageW(&mut message, Some(hwnd), 0, 0, PM_REMOVE).as_bool() {
                if message.message == 0x0012 {
                    break;
                }
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
            if !IsWindow(Some(hwnd)).as_bool() {
                break;
            }
            paint_overlay(hwnd, kind);
            std::thread::sleep(Duration::from_millis(33));
        }
        if IsWindow(Some(hwnd)).as_bool() {
            let _ = DestroyWindow(hwnd);
        }
    }
}

unsafe fn paint_overlay(hwnd: HWND, kind: u8) {
    if !IsWindow(Some(hwnd)).as_bool() {
        return;
    }
    let dc = GetDC(Some(hwnd));
    if dc.is_invalid() {
        return;
    }
    let mut rect = RECT::default();
    let _ = GetClientRect(hwnd, &mut rect);
    let w = rect.right - rect.left;
    let h = rect.bottom - rect.top;
    if w <= 0 || h <= 0 {
        let _ = ReleaseDC(Some(hwnd), dc);
        return;
    }

    let mem_dc = CreateCompatibleDC(Some(dc));
    let mem_bm = CreateCompatibleBitmap(dc, w, h);
    let old_bm = SelectObject(mem_dc, mem_bm.into());

    let brush = CreateSolidBrush(COLORREF(0x00FF00FF));
    FillRect(mem_dc, &rect, brush);
    let _ = DeleteObject(brush.into());
    SetBkMode(mem_dc, TRANSPARENT);

    let font = CreateFontW(
        18, 0, 0, 0, 700, 0, 0, 0,
        windows::Win32::Graphics::Gdi::FONT_CHARSET(1),
        windows::Win32::Graphics::Gdi::FONT_OUTPUT_PRECISION(0),
        windows::Win32::Graphics::Gdi::FONT_CLIP_PRECISION(0),
        windows::Win32::Graphics::Gdi::FONT_QUALITY(5),
        Default::default(),
        windows::core::w!("Segoe UI"),
    );
    let old_font = SelectObject(mem_dc, font.into());

    match kind {
        0 => paint_keys(mem_dc),
        1 => paint_mouse(mem_dc),
        _ => paint_pad(mem_dc),
    }

    let _ = BitBlt(dc, 0, 0, w, h, Some(mem_dc), 0, 0, SRCCOPY);
    SelectObject(mem_dc, old_font);
    let _ = DeleteObject(font.into());
    SelectObject(mem_dc, old_bm);
    let _ = DeleteObject(mem_bm.into());
    let _ = DeleteDC(mem_dc);
    let _ = ReleaseDC(Some(hwnd), dc);
}

unsafe fn paint_keys(dc: HDC) {
    // NohBoard layout: 1-5, Tab-R, Caps-F, Shift-Ctrl-Space
    let num_row = [("1", 0x31), ("2", 0x32), ("3", 0x33), ("4", 0x34), ("5", 0x35)];
    for (i, (lbl, vk)) in num_row.iter().enumerate() {
        keycap(dc, 6 + i as i32 * 42, 6, 38, 24, lbl, key_down(*vk));
    }

    let r1 = [("Tab", 0x09), ("Q", 0x51), ("W", 0x57), ("E", 0x45), ("R", 0x52)];
    for (i, (lbl, vk)) in r1.iter().enumerate() {
        keycap(dc, 6 + i as i32 * 42, 34, 38, 24, lbl, key_down(*vk));
    }

    let r2 = [("Caps", 0x14), ("A", 0x41), ("S", 0x53), ("D", 0x44), ("F", 0x46)];
    for (i, (lbl, vk)) in r2.iter().enumerate() {
        keycap(dc, 6 + i as i32 * 42, 62, 38, 24, lbl, key_down(*vk));
    }

    keycap(dc, 6, 90, 52, 24, "Shift", key_down(0x10));
    keycap(dc, 62, 90, 44, 24, "Ctrl", key_down(0x11));
    keycap(dc, 110, 90, 102, 24, "Space", key_down(0x20));
}

unsafe fn paint_mouse(dc: HDC) {
    // Logitech PRO X2 Superstrike layout
    let shell_poly = [
        POINT { x: 52, y: 6 },
        POINT { x: 68, y: 10 },
        POINT { x: 79, y: 20 },
        POINT { x: 84, y: 45 },
        POINT { x: 80, y: 80 },
        POINT { x: 82, y: 115 },
        POINT { x: 84, y: 138 },
        POINT { x: 74, y: 158 },
        POINT { x: 52, y: 164 },
        POINT { x: 30, y: 158 },
        POINT { x: 20, y: 138 },
        POINT { x: 22, y: 115 },
        POINT { x: 24, y: 80 },
        POINT { x: 20, y: 45 },
        POINT { x: 25, y: 20 },
        POINT { x: 36, y: 10 },
    ];
    let shell_brush = CreateSolidBrush(COLORREF(0x001A1A1E));
    let shell_pen = CreatePen(PS_SOLID, 1, COLORREF(0x003A3A44));
    let old_brush = SelectObject(dc, shell_brush.into());
    let old_pen = SelectObject(dc, shell_pen.into());
    let _ = Polygon(dc, &shell_poly);
    SelectObject(dc, old_brush);
    SelectObject(dc, old_pen);
    let _ = DeleteObject(shell_brush.into());
    let _ = DeleteObject(shell_pen.into());

    // Left and Right click paddles
    let left_down = key_down(0x01);
    let right_down = key_down(0x02);
    keycap(dc, 24, 12, 24, 48, "L", left_down);
    keycap(dc, 56, 12, 24, 48, "R", right_down);

    // Center scroll wheel (MMB)
    let wheel_down = key_down(0x04);
    let (wb, wp) = if wheel_down {
        (COLORREF(0x00FFFFFF), COLORREF(0x00FFFFFF))
    } else {
        (COLORREF(0x0032323A), COLORREF(0x004A4A55))
    };
    let w_brush = CreateSolidBrush(wb);
    let w_pen = CreatePen(PS_SOLID, 1, wp);
    let ob = SelectObject(dc, w_brush.into());
    let op = SelectObject(dc, w_pen.into());
    let _ = RoundRect(dc, 49, 18, 55, 44, 3, 3);
    SelectObject(dc, ob);
    SelectObject(dc, op);
    let _ = DeleteObject(w_brush.into());
    let _ = DeleteObject(w_pen.into());

    // Side buttons: M5 (Forward, 0x06) and M4 (Back, 0x05)
    let m5_down = key_down(0x06);
    let m4_down = key_down(0x05);
    keycap(dc, 12, 62, 10, 20, "", m5_down);
    keycap(dc, 12, 86, 10, 20, "", m4_down);

    // Palm Rest: X2 SUPERSTRIKE emblem
    SetTextColor(dc, COLORREF(0x0070707D));
    let mut badge_wide: Vec<u16> = "X2".encode_utf16().chain(std::iter::once(0)).collect();
    let mut badge_rect = RECT { left: 36, top: 110, right: 68, bottom: 126 };
    let _ = DrawTextW(dc, &mut badge_wide, &mut badge_rect, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);

    let mut sub_wide: Vec<u16> = "SUPERSTRIKE".encode_utf16().chain(std::iter::once(0)).collect();
    let mut sub_rect = RECT { left: 24, top: 126, right: 80, bottom: 138 };
    let _ = DrawTextW(dc, &mut sub_wide, &mut sub_rect, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
}

unsafe fn paint_pad(dc: HDC) {
    let (lx, ly, rx, ry, btns, lt, rt) = read_pad();

    // 1. Controller Chassis: rounded grips and smooth body
    let shell_brush = CreateSolidBrush(COLORREF(0x0016161A));
    let shell_pen = CreatePen(PS_SOLID, 1, COLORREF(0x0032323C));
    let ob = SelectObject(dc, shell_brush.into());
    let op = SelectObject(dc, shell_pen.into());
    let _ = RoundRect(dc, 6, 12, 198, 126, 32, 32);
    SelectObject(dc, ob);
    SelectObject(dc, op);
    let _ = DeleteObject(shell_brush.into());
    let _ = DeleteObject(shell_pen.into());

    // 2. Triggers (LT / RT)
    let lt_down = lt > 30;
    let rt_down = rt > 30;
    keycap(dc, 26, 4, 34, 12, "LT", lt_down);
    keycap(dc, 144, 4, 34, 12, "RT", rt_down);

    // 3. Bumpers (LB / RB)
    let lb_down = btns & 0x0100 != 0;
    let rb_down = btns & 0x0200 != 0;
    keycap(dc, 22, 18, 44, 16, "LB", lb_down);
    keycap(dc, 138, 18, 44, 16, "RB", rb_down);

    // 4. Center Guide / Xbox button
    let guide_brush = CreateSolidBrush(COLORREF(0x0024242A));
    let guide_pen = CreatePen(PS_SOLID, 1, COLORREF(0x004A4A54));
    let ob = SelectObject(dc, guide_brush.into());
    let op = SelectObject(dc, guide_pen.into());
    let _ = Ellipse(dc, 94, 24, 110, 40);
    SelectObject(dc, ob);
    SelectObject(dc, op);
    let _ = DeleteObject(guide_brush.into());
    let _ = DeleteObject(guide_pen.into());

    // Back / View (0x0020) & Start / Menu (0x0010)
    keycap(dc, 76, 28, 12, 10, "", btns & 0x0020 != 0);
    keycap(dc, 116, 28, 12, 10, "", btns & 0x0010 != 0);

    // 5. Left Thumbstick (LS)
    stick(dc, 24, 40, lx, ly, btns & 0x0040 != 0);

    // 6. Right Thumbstick (RS)
    stick(dc, 106, 68, rx, ry, btns & 0x0080 != 0);

    // 7. D-Pad (0x0001: Up, 0x0002: Down, 0x0004: Left, 0x0008: Right)
    keycap(dc, 46, 78, 14, 14, "^", btns & 0x0001 != 0);
    keycap(dc, 46, 106, 14, 14, "v", btns & 0x0002 != 0);
    keycap(dc, 32, 92, 14, 14, "<", btns & 0x0004 != 0);
    keycap(dc, 60, 92, 14, 14, ">", btns & 0x0008 != 0);

    // 8. Face Buttons (ABXY) - authentic Xbox colored diamond
    // Y: Top (Yellow 0x0008B3EA)
    colored_btn(dc, 154, 38, 18, 18, "Y", btns & 0x8000 != 0, COLORREF(0x0008B3EA));
    // X: Left (Blue 0x00F6823B)
    colored_btn(dc, 134, 56, 18, 18, "X", btns & 0x4000 != 0, COLORREF(0x00F6823B));
    // B: Right (Red 0x004444EF)
    colored_btn(dc, 174, 56, 18, 18, "B", btns & 0x2000 != 0, COLORREF(0x004444EF));
    // A: Bottom (Green 0x005EC522)
    colored_btn(dc, 154, 74, 18, 18, "A", btns & 0x1000 != 0, COLORREF(0x005EC522));
}

unsafe fn colored_btn(dc: HDC, x: i32, y: i32, w: i32, h: i32, label: &str, down: bool, normal_color: COLORREF) {
    let (bg, border, text_color) = if down {
        (COLORREF(0x00FFFFFF), COLORREF(0x00FFFFFF), COLORREF(0x00101014))
    } else {
        (normal_color, COLORREF(0x00FFFFFF), COLORREF(0x000A0A0C))
    };
    let brush = CreateSolidBrush(bg);
    let pen = CreatePen(PS_SOLID, 1, border);
    let ob = SelectObject(dc, brush.into());
    let op = SelectObject(dc, pen.into());
    let _ = Ellipse(dc, x, y, x + w, y + h);
    SelectObject(dc, ob);
    SelectObject(dc, op);
    let _ = DeleteObject(brush.into());
    let _ = DeleteObject(pen.into());

    SetTextColor(dc, text_color);
    let mut wide: Vec<u16> = label.encode_utf16().chain(std::iter::once(0)).collect();
    let mut text = RECT { left: x, top: y, right: x + w, bottom: y + h };
    let _ = DrawTextW(dc, &mut wide, &mut text, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
}

unsafe fn stick(dc: HDC, x: i32, y: i32, axis_x: i16, axis_y: i16, pressed: bool) {
    // Outer circular well
    let well_brush = CreateSolidBrush(COLORREF(0x00222228));
    let well_pen = CreatePen(PS_SOLID, 1, COLORREF(0x003A3A44));
    let ob = SelectObject(dc, well_brush.into());
    let op = SelectObject(dc, well_pen.into());
    let _ = Ellipse(dc, x, y, x + 38, y + 38);
    SelectObject(dc, ob);
    SelectObject(dc, op);
    let _ = DeleteObject(well_brush.into());
    let _ = DeleteObject(well_pen.into());

    // Deflected stick knob with deadzone
    let dx = (axis_x as i32) * 10 / 32768;
    let dy = -(axis_y as i32) * 10 / 32768;
    let kx = x + 10 + dx;
    let ky = y + 10 + dy;
    let (kb, kp) = if pressed {
        (COLORREF(0x00FFFFFF), COLORREF(0x00FFFFFF))
    } else {
        (COLORREF(0x004A4A56), COLORREF(0x00787886))
    };
    let knob_brush = CreateSolidBrush(kb);
    let knob_pen = CreatePen(PS_SOLID, 1, kp);
    let ob = SelectObject(dc, knob_brush.into());
    let op = SelectObject(dc, knob_pen.into());
    let _ = Ellipse(dc, kx, ky, kx + 18, ky + 18);
    SelectObject(dc, ob);
    SelectObject(dc, op);
    let _ = DeleteObject(knob_brush.into());
    let _ = DeleteObject(knob_pen.into());
}

type XInputGetStateFn = unsafe extern "system" fn(u32, *mut XINPUT_STATE) -> u32;

static XINPUT_FN: OnceLock<Option<XInputGetStateFn>> = OnceLock::new();

fn get_xinput() -> Option<XInputGetStateFn> {
    *XINPUT_FN.get_or_init(|| unsafe {
        let mut lib = LoadLibraryW(windows::core::w!("xinput1_4.dll")).unwrap_or_default();
        if lib.is_invalid() {
            lib = LoadLibraryW(windows::core::w!("xinput1_3.dll")).unwrap_or_default();
        }
        if lib.is_invalid() {
            lib = LoadLibraryW(windows::core::w!("xinput9_1_0.dll")).unwrap_or_default();
        }
        if lib.is_invalid() {
            return None;
        }
        GetProcAddress(lib, windows::core::s!("XInputGetState")).map(|p| std::mem::transmute(p))
    })
}

fn read_pad() -> (i16, i16, i16, i16, u16, u8, u8) {
    let Some(get) = get_xinput() else {
        return (0, 0, 0, 0, 0, 0, 0);
    };
    unsafe {
        let mut state = XINPUT_STATE::default();
        if get(0, &mut state) != 0 {
            return (0, 0, 0, 0, 0, 0, 0);
        }
        (
            state.Gamepad.sThumbLX,
            state.Gamepad.sThumbLY,
            state.Gamepad.sThumbRX,
            state.Gamepad.sThumbRY,
            state.Gamepad.wButtons,
            state.Gamepad.bLeftTrigger,
            state.Gamepad.bRightTrigger,
        )
    }
}

unsafe fn keycap(dc: HDC, x: i32, y: i32, w: i32, h: i32, label: &str, down: bool) {
    let (bg_color, border_color, text_color) = if down {
        (COLORREF(0x00FFFFFF), COLORREF(0x00FFFFFF), COLORREF(0x00101014))
    } else {
        (COLORREF(0x0018181C), COLORREF(0x003E3E48), COLORREF(0x00E2E2E8))
    };
    let brush = CreateSolidBrush(bg_color);
    let pen = CreatePen(PS_SOLID, 1, border_color);
    let old_brush = SelectObject(dc, brush.into());
    let old_pen = SelectObject(dc, pen.into());
    let _ = RoundRect(dc, x, y, x + w, y + h, 6, 6);
    SelectObject(dc, old_brush);
    SelectObject(dc, old_pen);
    let _ = DeleteObject(brush.into());
    let _ = DeleteObject(pen.into());

    if !label.is_empty() {
        SetTextColor(dc, text_color);
        let mut wide: Vec<u16> = label.encode_utf16().chain(std::iter::once(0)).collect();
        let mut text = RECT { left: x, top: y, right: x + w, bottom: y + h };
        let _ = DrawTextW(dc, &mut wide, &mut text, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
    }
}

unsafe extern "system" fn overlay_proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match message {
        0x0002 => LRESULT(0), // WM_DESTROY
        0x0010 => {           // WM_CLOSE
            let _ = DestroyWindow(hwnd);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, message, wparam, lparam),
    }
}

#[link(name = "user32")]
extern "system" {
    fn GetWindowThreadProcessId(hwnd: isize, pid: *mut u32) -> u32;
    fn GetAsyncKeyState(key: i32) -> i16;
    fn PostMessageW(hwnd: isize, message: u32, wparam: usize, lparam: isize) -> i32;
}

#[repr(C)]
#[derive(Default)]
#[allow(non_snake_case)]
struct XINPUT_GAMEPAD {
    wButtons: u16,
    bLeftTrigger: u8,
    bRightTrigger: u8,
    sThumbLX: i16,
    sThumbLY: i16,
    sThumbRX: i16,
    sThumbRY: i16,
}
#[repr(C)]
#[derive(Default)]
#[allow(non_snake_case)]
struct XINPUT_STATE {
    dwPacketNumber: u32,
    Gamepad: XINPUT_GAMEPAD,
}

use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryW};
use windows::Win32::UI::WindowsAndMessaging::*;
