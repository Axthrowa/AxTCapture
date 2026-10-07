//! Kesintisiz anlık tekrar hattı.
//!
//! Tek bir ffmpeg süreci görüntüyü Windows Graphics Capture (gfxcapture) ile doğrudan GPU'dan
//! alır, donanım kodlayıcıya (NVENC / AMF / QSV) verir ve 2 sn'lik mkv segmentleri yazar.
//! Ses WASAPI'den alınıp yerel TCP soketleriyle aynı ffmpeg sürecine canlı aktarılır; böylece
//! görüntü ve ses aynı zaman çizgisinde kalır. Klip kaydı yalnızca segmentleri kopyalar,
//! yeniden kodlama yapmaz.

use std::fs::{self, File};
use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use crate::models::{UserSettings, WindowInfo};

pub const SEGMENT_SECONDS: u32 = 2;
const RATE: u32 = 48_000;
const CHANNELS: u32 = 2;
const FRAME_BYTES: usize = 8; // 2 kanal * f32

pub fn hidden(program: &str) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

// ---------------------------------------------------------------------------
// Kodlayıcı seçimi
// ---------------------------------------------------------------------------

const KNOWN_ENCODERS: &[&str] = &[
    "av1_nvenc", "hevc_nvenc", "h264_nvenc", "av1_amf", "hevc_amf", "h264_amf",
    "av1_qsv", "hevc_qsv", "h264_qsv", "libx264",
];

pub fn pick_encoder(user: &UserSettings) -> &'static str {
    if let Some(found) = KNOWN_ENCODERS.iter().find(|name| **name == user.encoder) {
        if *found == "libx264" || encoder_works(found) {
            return found;
        }
    }
    if user.use_av1 && encoder_works("av1_nvenc") {
        return "av1_nvenc";
    }
    auto_encoder()
}

fn auto_encoder() -> &'static str {
    static PICK: OnceLock<&'static str> = OnceLock::new();
    PICK.get_or_init(|| {
        ["hevc_nvenc", "h264_nvenc", "hevc_amf", "h264_amf", "hevc_qsv", "h264_qsv"]
            .into_iter()
            .find(|name| encoder_works(name))
            .unwrap_or("libx264")
    })
}

fn encoder_works(name: &str) -> bool {
    static CACHE: std::sync::Mutex<Vec<(String, bool)>> = std::sync::Mutex::new(Vec::new());
    if let Some(hit) = CACHE.lock().ok().and_then(|cache| cache.iter().find(|(n, _)| n == name).map(|(_, ok)| *ok)) {
        return hit;
    }
    let ok = hidden("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=black:s=640x360:d=0.2", "-frames:v", "3", "-c:v", name, "-f", "null", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false);
    if let Ok(mut cache) = CACHE.lock() {
        cache.push((name.to_string(), ok));
    }
    ok
}

/// Sistemdeki ekran kartları (GPU seçici için), Windows'un sıralamasıyla.
pub fn list_gpus() -> Vec<String> {
    let out = hidden("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }",
        ])
        .stdin(Stdio::null())
        .output();
    out.map(|o| {
        String::from_utf8_lossy(&o.stdout)
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect()
    })
    .unwrap_or_default()
}

/// Kodlayıcı D3D11 karelerini doğrudan alabiliyorsa CPU'ya hiç kopya yapılmaz.
fn takes_gpu_frames(encoder: &str) -> bool {
    encoder.ends_with("_nvenc") || encoder.ends_with("_amf")
}

fn encoder_args(encoder: &str, user: &UserSettings, fps: u32) -> Vec<String> {
    let bitrate = user.bitrate_mbps.clamp(3, 100);
    let cq = user.cq.clamp(14, 40).to_string();
    let mut args: Vec<String> = vec!["-c:v".into(), encoder.into()];
    let push = |args: &mut Vec<String>, items: &[&str]| args.extend(items.iter().map(|s| s.to_string()));
    if encoder.ends_with("_nvenc") {
        push(&mut args, &["-preset", "p4", "-tune", "hq", "-rc", "vbr", "-cq", &cq, "-spatial-aq", "1", "-forced-idr", "1"]);
        if user.gpu_index >= 0 {
            push(&mut args, &["-gpu", &user.gpu_index.to_string()]);
        }
    } else if encoder.ends_with("_amf") {
        push(&mut args, &["-usage", "transcoding", "-quality", "balanced", "-rc", "vbr_peak"]);
    } else if encoder.ends_with("_qsv") {
        push(&mut args, &["-preset", "veryfast", "-look_ahead", "0"]);
    } else {
        push(&mut args, &["-preset", "veryfast", "-crf", &cq, "-pix_fmt", "yuv420p"]);
    }
    if encoder != "libx264" {
        push(&mut args, &[
            "-b:v", &format!("{bitrate}M"),
            "-maxrate", &format!("{}M", bitrate * 3 / 2),
            "-bufsize", &format!("{}M", bitrate * 2),
        ]);
    }
    push(&mut args, &["-g", &(fps * 2).to_string(), "-force_key_frames", "expr:gte(t,n_forced*1)"]);
    args
}

// ---------------------------------------------------------------------------
// Görüntü kaynağı
// ---------------------------------------------------------------------------

pub fn window_alive(hwnd: u64) -> bool {
    if hwnd == 0 {
        return false;
    }
    #[link(name = "user32")]
    extern "system" {
        fn IsWindow(hwnd: isize) -> i32;
    }
    unsafe { IsWindow(hwnd as isize) != 0 }
}

pub fn window_mode(user: &UserSettings) -> bool {
    user.force_window_capture || user.advanced_window
}

/// gfxcapture kaynak dizesi ve çıktı boyutu.
fn video_source(user: &UserSettings, hwnd: u64, fps: u32, scale: bool) -> (String, u32, u32) {
    let cursor = if user.capture_cursor { 1 } else { 0 };
    let (base, src_w, src_h) = if window_mode(user) && window_alive(hwnd) {
        let (_, _, w, h) = crate::record::window_bounds(hwnd).unwrap_or((0, 0, 1920, 1080));
        (format!("gfxcapture=hwnd={hwnd}:capture_cursor={cursor}:max_framerate={fps}"), w, h)
    } else {
        let monitor = crate::record::monitor_for(user.monitor_index, hwnd);
        let pick = if monitor.handle != 0 {
            format!("hmonitor={}", monitor.handle)
        } else {
            format!("monitor_idx={}", monitor.index)
        };
        (
            format!("gfxcapture={pick}:capture_cursor={cursor}:max_framerate={fps}"),
            (monitor.width.max(2) as u32) / 2 * 2,
            (monitor.height.max(2) as u32) / 2 * 2,
        )
    };
    if !scale {
        return (base, src_w, src_h);
    }
    // Ölçekleme gfxcapture içinde GPU'da yapılır; CPU'ya kare kopyalanmaz.
    let stretch = user.aspect_mode == "stretch";
    let (w, h) = if stretch {
        match user.resolution.as_str() {
            "640x360" => (640, 360),
            "1280x720" => (1280, 720),
            "1920x1080" => (1920, 1080),
            "2560x1440" => (2560, 1440),
            "3840x2160" => (3840, 2160),
            _ => (src_w, src_h),
        }
    } else {
        crate::scale::target_size(src_w, src_h, &user.resolution)
    };
    if (w, h) == (src_w, src_h) {
        return (base, src_w, src_h);
    }
    let mode = if stretch { "scale" } else { "scale_aspect" };
    (format!("{base}:width={w}:height={h}:resize_mode={mode}"), w, h)
}

fn watermark_filter(user: &UserSettings) -> Option<String> {
    if !user.watermark {
        return None;
    }
    let (x, y) = match user.watermark_position.as_str() {
        "top-left" => ("24", "24"),
        "top-right" => ("w-tw-24", "24"),
        "bottom-left" => ("24", "h-th-24"),
        _ => ("w-tw-24", "h-th-24"),
    };
    Some(format!(
        "drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='AxT':fontsize=28:fontcolor=white@0.8:x={x}:y={y}"
    ))
}

// ---------------------------------------------------------------------------
// Hat
// ---------------------------------------------------------------------------

pub struct Pipeline {
    child: Child,
    stdin: Option<ChildStdin>,
    stop: Arc<AtomicBool>,
    audio: Vec<std::thread::JoinHandle<()>>,
    _overlay: crate::audio_mix::OverlayGuard,
    pub generation: u32,
    pub started: Instant,
    pub hwnd: u64,
    pub encoder: &'static str,
    pub width: u32,
    pub height: u32,
    log: PathBuf,
}

/// Ses izinde ani yükselme algılayıcı: mikrofonda bağırma, oyunda ani ses → "olası an".
pub struct PeakMeter {
    mic: bool,
    game: String,
    threshold_db: f32,
    acc: f64,
    count: usize,
    baseline: f32,
    hot: u32,
    started: Instant,
    last: Option<Instant>,
}

impl PeakMeter {
    fn new(mic: bool, game: &str, threshold_db: f32) -> Self {
        Self { mic, game: game.into(), threshold_db, acc: 0.0, count: 0, baseline: -50.0, hot: 0, started: Instant::now(), last: None }
    }

    fn feed(&mut self, samples: &[f32]) {
        for s in samples {
            self.acc += (*s as f64) * (*s as f64);
            self.count += 1;
            // 100 ms'lik pencere (48 kHz stereo)
            if self.count >= (RATE as usize * CHANNELS as usize) / 10 {
                let rms = (self.acc / self.count as f64).sqrt().max(1e-9);
                self.window(20.0 * rms.log10() as f32);
                self.acc = 0.0;
                self.count = 0;
            }
        }
    }

    fn feed_silence(&mut self, frames: u64) {
        self.count += frames as usize * CHANNELS as usize;
        if self.count >= (RATE as usize * CHANNELS as usize) / 10 {
            let rms = (self.acc / self.count as f64).sqrt().max(1e-9);
            self.window(20.0 * rms.log10() as f32);
            self.acc = 0.0;
            self.count = 0;
        }
    }

    fn window(&mut self, db: f32) {
        let warm = self.started.elapsed() > Duration::from_secs(5);
        let fire = if self.mic {
            self.hot = if db > self.threshold_db { self.hot + 1 } else { 0 };
            self.hot >= 3
        } else {
            let jump = db > self.baseline + 18.0 && db > -24.0;
            if !jump {
                self.baseline = self.baseline * 0.97 + db * 0.03;
            }
            jump
        };
        let cooled = self.last.map_or(true, |t| t.elapsed() > Duration::from_secs(10));
        if fire && warm && cooled {
            self.last = Some(Instant::now());
            self.hot = 0;
            crate::telemetry::report(crate::telemetry::GameEvent {
                game: self.game.clone(),
                map: String::new(),
                kind: "highlight".into(),
                title: if self.mic { "Olası an · bağırma".into() } else { "Olası an · ani ses".into() },
                detail: String::new(),
                seconds: 0,
                kills: 0,
                deaths: 0,
                assists: 0,
                headshots: 0,
                in_match: true,
                source: if self.mic { "ses-mikrofon".into() } else { "ses-oyun".into() },
                hwnd: 0,
            });
        }
    }
}

#[derive(Clone)]
enum AudioSource {
    Process { pid: u32, exclude: bool },
    System,
    Mic { ptt: Option<i32> },
}

struct Track {
    label: String,
    source: AudioSource,
    volume: u32,
}

fn audio_plan(user: &UserSettings, game_pid: u32) -> Vec<Track> {
    let mut plan: Vec<Track> = Vec::new();
    let own = std::process::id();
    let game_pid = if game_pid == own { 0 } else { game_pid };
    let mut push = |label: &str, source: AudioSource, volume: u32| {
        plan.push(Track { label: label.to_string(), source, volume: volume.min(200) });
    };
    if user.audio_mode == "apps" {
        // "Belirli uygulamalar": her uygulama kendi süreç sesinden, kendi seviyesiyle.
        let mut pids = Vec::new();
        if user.audio_game && game_pid != 0 {
            push("Oyun", AudioSource::Process { pid: game_pid, exclude: false }, user.game_volume);
            pids.push(game_pid);
        }
        for app in &user.audio_apps {
            if let Some(pid) = crate::devices::pid_for_exe(&app.exe) {
                if !pids.contains(&pid) {
                    pids.push(pid);
                    let label = app.exe.trim_end_matches(".exe").trim_end_matches(".EXE").to_string();
                    push(&label, AudioSource::Process { pid, exclude: false }, app.volume);
                }
            }
        }
    } else {
        if user.audio_game {
            if game_pid != 0 {
                push("Oyun", AudioSource::Process { pid: game_pid, exclude: false }, user.game_volume);
            } else {
                push("Sistem", AudioSource::System, user.game_volume);
            }
        }
        if user.audio_discord {
            let discord = crate::audio_mix::discord_pid();
            if discord != 0 {
                push("Discord", AudioSource::Process { pid: discord, exclude: false }, user.discord_volume);
            }
        }
        if user.audio_desktop {
            if user.audio_game && game_pid != 0 {
                push("Masaüstü", AudioSource::Process { pid: game_pid, exclude: true }, user.desktop_volume);
            } else if !user.audio_game {
                push("Masaüstü", AudioSource::System, user.desktop_volume);
            }
        }
    }
    if user.audio_mic {
        let ptt = if user.push_to_talk { Some(crate::audio_mix::key_code(&user.ptt_hotkey)) } else { None };
        push("Mikrofon", AudioSource::Mic { ptt }, user.mic_volume);
    }
    plan
}

fn even(v: u32) -> u32 {
    (v / 2 * 2).max(2)
}

/// Kamera katmanı: bindirme boyutu/konumu ve köşe yuvarlama filtresi.
struct Webcam {
    overlay: bool,
    track: bool,
    device: String,
    width: u32,
    height: u32,
    x: u32,
    y: u32,
    radius: u32,
}

fn webcam_plan(user: &UserSettings, out_w: u32, out_h: u32) -> Option<Webcam> {
    let overlay = matches!(user.webcam_mode.as_str(), "overlay" | "both");
    let track = matches!(user.webcam_mode.as_str(), "track" | "both");
    if (!overlay && !track) || user.webcam_device.trim().is_empty() {
        return None;
    }
    let width = even(out_w * user.webcam_size.clamp(8, 60) / 100);
    let height = even(width * 9 / 16);
    let x = (out_w.saturating_sub(width)) * user.webcam_x.min(100) / 100;
    let y = (out_h.saturating_sub(height)) * user.webcam_y.min(100) / 100;
    Some(Webcam {
        overlay,
        track,
        device: user.webcam_device.clone(),
        width,
        height,
        x,
        y,
        radius: user.webcam_radius.min(height / 2),
    })
}

pub fn segment_pattern(dir: &Path, generation: u32) -> PathBuf {
    dir.join(format!("g{generation:04}_%06d.mkv"))
}

impl Pipeline {
    pub fn start(
        user: &UserSettings,
        target: &WindowInfo,
        dir: &Path,
        generation: u32,
        encoder: &'static str,
    ) -> Result<Self, String> {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let fps = user.fps.clamp(24, 240);
        let (source, width, height) = video_source(user, target.hwnd, fps, true);
        // Oyun sesi yalnızca tanınan oyunlarda süreçten alınır; diğer durumda sistem sesi.
        let game_pid = if target.known { crate::audio_mix::process_id(target.hwnd) } else { 0 };
        let plan = audio_plan(user, game_pid);

        let webcam = webcam_plan(user, width, height);
        let mut listeners = Vec::new();
        for _ in &plan {
            let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("ses soketi açılamadı: {e}"))?;
            listeners.push(listener);
        }

        let log = dir.join(format!("ffmpeg-g{generation:04}.log"));
        let log_file = File::create(&log).map_err(|e| e.to_string())?;

        let mut command = hidden("ffmpeg");
        // Tüm girişler duvar saati damgası taşır ve -copyts ile aynı saat tabanında kalır;
        // segment muxer her parçayı (tüm akışlar için aynı ofsetle) sıfırlar, böylece A/V senkron kalır.
        command.args(["-hide_banner", "-nostats", "-loglevel", "warning", "-y", "-copyts"]);
        command.args(["-thread_queue_size", "1024", "-use_wallclock_as_timestamps", "1", "-f", "lavfi", "-i", &source]);
        for listener in &listeners {
            let port = listener.local_addr().map_err(|e| e.to_string())?.port();
            command.args([
                "-thread_queue_size", "4096",
                "-use_wallclock_as_timestamps", "1",
                "-f", "f32le", "-ar", &RATE.to_string(), "-ac", &CHANNELS.to_string(),
                "-i", &format!("tcp://127.0.0.1:{port}"),
            ]);
        }
        let cam_input = plan.len() + 1;
        if let Some(cam) = webcam.as_ref() {
            command.args([
                "-thread_queue_size", "512",
                "-use_wallclock_as_timestamps", "1",
                "-f", "dshow", "-rtbufsize", "100M",
                "-i", &crate::devices::dshow_name(&cam.device),
            ]);
        }

        // Görüntü: donanım kodlayıcı D3D11 karesini doğrudan alıyorsa filtre yok (CPU'ya kopya yok).
        // Filigran, kamera bindirme ya da yazılım kodlayıcı gerekiyorsa grafik [vout] üretir.
        let watermark = watermark_filter(user);
        let overlay = webcam.as_ref().is_some_and(|c| c.overlay);
        let mut graph = Vec::new();
        let video_label = if !takes_gpu_frames(encoder) || watermark.is_some() || overlay {
            let pix = if encoder == "libx264" { "yuv420p" } else { "nv12" };
            let mut base = vec!["hwdownload".to_string(), "format=bgra".to_string()];
            if let Some(mark) = watermark {
                base.push(mark);
            }
            match webcam.as_ref().filter(|c| c.overlay) {
                Some(cam) => {
                    graph.push(format!("[0:v]{}[base]", base.join(",")));
                    let source = if cam.track { "[camo]".to_string() } else { format!("[{cam_input}:v]") };
                    if cam.track {
                        graph.push(format!("[{cam_input}:v]split=2[camo][camt]"));
                    }
                    let fit = format!(
                        "scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},format=yuva420p",
                        w = cam.width,
                        h = cam.height
                    );
                    let round = if cam.radius > 0 {
                        format!(
                            ",geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lte(hypot(max(0,abs(X-W/2)-(W/2-{r})),max(0,abs(Y-H/2)-(H/2-{r}))),{r}),255,0)'",
                            r = cam.radius
                        )
                    } else {
                        String::new()
                    };
                    graph.push(format!("{source}{fit}{round}[cam]"));
                    graph.push(format!("[base][cam]overlay={}:{}:eof_action=pass:repeatlast=1,format={pix}[vout]", cam.x, cam.y));
                }
                None => {
                    base.push(format!("format={pix}"));
                    graph.push(format!("[0:v]{}[vout]", base.join(",")));
                }
            }
            "[vout]".to_string()
        } else {
            "0:v:0".to_string()
        };
        let cam_track = webcam.as_ref().filter(|c| c.track).map(|c| {
            let source = if c.overlay { "[camt]".to_string() } else { format!("[{cam_input}:v]") };
            graph.push(format!("{source}scale=640:-2,format=nv12[camtrack]"));
            "[camtrack]".to_string()
        });

        // Ses: ilk parça her zaman karışık (oynatıcılar onu çalar), istenirse ardından ayrı parçalar.
        let separate = user.audio_separate && plan.len() > 1;
        let mut mix_inputs = String::new();
        for (offset, track) in plan.iter().enumerate() {
            let index = offset + 1;
            let gain = if track.volume == 100 { String::new() } else { format!(",volume={:.2}", track.volume as f32 / 100.0) };
            if separate {
                graph.push(format!("[{index}:a]aresample=async=1{gain},asplit=2[m{index}][s{index}]"));
            } else {
                graph.push(format!("[{index}:a]aresample=async=1{gain}[m{index}]"));
            }
            mix_inputs.push_str(&format!("[m{index}]"));
        }
        if plan.len() > 1 {
            graph.push(format!("{mix_inputs}amix=inputs={}:normalize=0:duration=longest[mix]", plan.len()));
        }
        if !graph.is_empty() {
            command.args(["-filter_complex", &graph.join(";")]);
        }
        command.args(["-map", &video_label]);
        if let Some(label) = cam_track.as_ref() {
            command.args(["-map", label]);
        }
        if plan.len() == 1 {
            command.args(["-map", "[m1]"]);
        } else if plan.len() > 1 {
            command.args(["-map", "[mix]"]);
            if separate {
                for index in 1..=plan.len() {
                    command.args(["-map", &format!("[s{index}]")]);
                }
            }
        }
        command.args(encoder_args(encoder, user, fps));
        if cam_track.is_some() {
            // Kamera izi: aynı kodlayıcı, düşük bit hızı; editörde bölünmüş ekran için.
            command.args(["-b:v:1", "3M", "-maxrate:v:1", "4M", "-metadata:s:v:1", "title=Kamera"]);
        }
        if !plan.is_empty() {
            command.args(["-c:a", "aac", "-b:a", "192k"]);
            let mut titles: Vec<String> = vec![if plan.len() == 1 { plan[0].label.clone() } else { "Karışık".into() }];
            if separate {
                titles.extend(plan.iter().map(|t| t.label.clone()));
            }
            for (index, title) in titles.iter().enumerate() {
                command.arg(format!("-metadata:s:a:{index}")).arg(format!("title={title}"));
            }
        }
        command.args([
            "-f", "segment",
            "-segment_time", &SEGMENT_SECONDS.to_string(),
            "-segment_format", "matroska",
            "-reset_timestamps", "1",
        ]);
        command.arg(segment_pattern(dir, generation));
        command.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::from(log_file));

        if std::env::var_os("AXT_DEBUG").is_some() {
            eprintln!("[axt] {:?}", command);
        }
        let mut child = command.spawn().map_err(|e| format!("ffmpeg başlatılamadı (PATH'te mi?): {e}"))?;
        raise_priority(&child);
        bind_to_app(&child);
        let stdin = child.stdin.take();

        let stop = Arc::new(AtomicBool::new(false));
        let mut audio = Vec::new();
        // Vurgu algılama: mikrofon (sesli klip / bağırma) ve oyun/sistem sesi (ani yükselme).
        let highlights = user.event_enabled(&target.game, "highlight");
        let mic_db = -30.0 + (user.voice_threshold.clamp(50, 95) as f32 - 50.0) / 45.0 * 25.0;
        for (Track { label, source, .. }, listener) in plan.into_iter().zip(listeners) {
            let flag = Arc::clone(&stop);
            let meter = match label.as_str() {
                "Mikrofon" if user.voice_clipping || highlights => Some(PeakMeter::new(true, &target.game, mic_db)),
                "Oyun" | "Sistem" if highlights => Some(PeakMeter::new(false, &target.game, 0.0)),
                _ => None,
            };
            audio.push(std::thread::spawn(move || audio_thread(source, listener, flag, meter)));
        }
        let overlay = crate::audio_mix::start_overlay(user, target.hwnd);

        Ok(Self {
            child,
            stdin,
            stop,
            audio,
            _overlay: overlay,
            generation,
            started: Instant::now(),
            hwnd: target.hwnd,
            encoder,
            width,
            height,
            log,
        })
    }

    pub fn running(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    /// Kamera girişi açılamadı mı? (dshow hatası günlükte geçer.)
    pub fn webcam_failed(&self) -> bool {
        let text = fs::read_to_string(&self.log).unwrap_or_default().to_lowercase();
        text.contains("dshow") || text.contains("video=") || text.contains("could not find video device")
    }

    pub fn error_tail(&self) -> String {
        let text = fs::read_to_string(&self.log).unwrap_or_default();
        let line = text
            .lines()
            .rev()
            .find(|line| !line.trim().is_empty() && !line.contains("Last message repeated"))
            .unwrap_or("ffmpeg beklenmedik şekilde kapandı")
            .trim()
            .to_string();
        line.chars().take(180).collect()
    }
}

impl Drop for Pipeline {
    fn drop(&mut self) {
        // 'q' ile kapatınca ffmpeg son segmenti düzgün kapatır.
        if let Some(mut stdin) = self.stdin.take() {
            let _ = stdin.write_all(b"q");
            let _ = stdin.flush();
        }
        let deadline = Instant::now() + Duration::from_secs(6);
        while Instant::now() < deadline {
            if !matches!(self.child.try_wait(), Ok(None)) {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
        self.stop.store(true, Ordering::Relaxed);
        for handle in self.audio.drain(..) {
            let _ = handle.join();
        }
    }
}

/// ffmpeg'i uygulamaya bağlar: uygulama çökse bile arkada kayıt süreci kalmaz.
fn bind_to_app(child: &Child) {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::JobObjects::*;
    static JOB: OnceLock<isize> = OnceLock::new();
    let job = *JOB.get_or_init(|| unsafe {
        let Ok(job) = CreateJobObjectW(None, None) else { return 0 };
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let _ = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const std::ffi::c_void,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        job.0 as isize
    });
    if job != 0 {
        unsafe {
            let _ = AssignProcessToJobObject(HANDLE(job as _), HANDLE(child.as_raw_handle() as _));
        }
    }
}

fn raise_priority(child: &Child) {
    #[cfg(windows)]
    unsafe {
        use std::os::windows::io::AsRawHandle;
        #[link(name = "kernel32")]
        extern "system" {
            fn SetPriorityClass(handle: isize, class: u32) -> i32;
        }
        // ABOVE_NORMAL: oyun yükünde kare kaçırmasın ama oyunun önüne geçmesin.
        SetPriorityClass(child.as_raw_handle() as isize, 0x00008000);
    }
}

// ---------------------------------------------------------------------------
// Ses aktarımı (WASAPI -> TCP -> ffmpeg)
// ---------------------------------------------------------------------------

fn audio_thread(source: AudioSource, listener: TcpListener, stop: Arc<AtomicBool>, mut meter: Option<PeakMeter>) {
    let Some(mut stream) = accept(&listener, &stop) else { return };
    let _ = stream.set_nodelay(true);
    let started = Instant::now();
    let mut written: u64 = 0;
    let result = unsafe { pump(&source, &mut stream, &stop, started, &mut written, &mut meter) };
    if result.is_err() {
        // Süreç sesi açılamazsa sistem sesine düş; o da olmazsa sessizlik besle ki ffmpeg beklemesin.
        let fallback = match source {
            AudioSource::Process { exclude: false, .. } => Some(AudioSource::System),
            _ => None,
        };
        let recovered = match fallback {
            Some(next) => unsafe { pump(&next, &mut stream, &stop, started, &mut written, &mut meter) }.is_ok(),
            None => false,
        };
        if !recovered {
            feed_silence(&mut stream, &stop, started, &mut written);
        }
    }
}

fn accept(listener: &TcpListener, stop: &AtomicBool) -> Option<TcpStream> {
    let _ = listener.set_nonblocking(true);
    let deadline = Instant::now() + Duration::from_secs(20);
    while !stop.load(Ordering::Relaxed) && Instant::now() < deadline {
        match listener.accept() {
            Ok((stream, _)) => {
                let _ = stream.set_nonblocking(false);
                return Some(stream);
            }
            Err(_) => std::thread::sleep(Duration::from_millis(10)),
        }
    }
    None
}

fn due_frames(started: Instant) -> u64 {
    (started.elapsed().as_secs_f64() * RATE as f64) as u64
}

fn write_silence(stream: &mut TcpStream, frames: u64) -> bool {
    static ZERO: [u8; 4800 * FRAME_BYTES] = [0u8; 4800 * FRAME_BYTES];
    let mut left = frames as usize * FRAME_BYTES;
    while left > 0 {
        let n = left.min(ZERO.len());
        if stream.write_all(&ZERO[..n]).is_err() {
            return false;
        }
        left -= n;
    }
    true
}

fn feed_silence(stream: &mut TcpStream, stop: &AtomicBool, started: Instant, written: &mut u64) {
    while !stop.load(Ordering::Relaxed) {
        let due = due_frames(started);
        if due > *written {
            if !write_silence(stream, due - *written) {
                return;
            }
            *written = due;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}

unsafe fn pump(
    source: &AudioSource,
    stream: &mut TcpStream,
    stop: &AtomicBool,
    started: Instant,
    written: &mut u64,
    meter: &mut Option<PeakMeter>,
) -> Result<(), String> {
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::*;
    use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject};

    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let client: IAudioClient = match source {
        AudioSource::Process { pid, exclude } => crate::audio_mix::activate_process(*pid, *exclude)?,
        AudioSource::System | AudioSource::Mic { .. } => {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
            let flow = if matches!(source, AudioSource::Mic { .. }) { eCapture } else { eRender };
            let device = enumerator.GetDefaultAudioEndpoint(flow, eConsole).map_err(|e| e.to_string())?;
            device.Activate::<IAudioClient>(CLSCTX_ALL, None).map_err(|e| e.to_string())?
        }
    };
    let format = WAVEFORMATEX {
        wFormatTag: 3, // IEEE float
        nChannels: CHANNELS as u16,
        nSamplesPerSec: RATE,
        nAvgBytesPerSec: RATE * FRAME_BYTES as u32,
        nBlockAlign: FRAME_BYTES as u16,
        wBitsPerSample: 32,
        cbSize: 0,
    };
    const LOOPBACK: u32 = 0x0002_0000;
    const EVENTCALLBACK: u32 = 0x0004_0000;
    const AUTOCONVERTPCM: u32 = 0x8000_0000;
    const SRC_DEFAULT_QUALITY: u32 = 0x0800_0000;
    let mut flags = EVENTCALLBACK | AUTOCONVERTPCM | SRC_DEFAULT_QUALITY;
    if !matches!(source, AudioSource::Mic { .. }) {
        flags |= LOOPBACK;
    }
    client
        .Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 200_000, 0, &format, None)
        .map_err(|e| e.to_string())?;
    let event = CreateEventW(None, false, false, None).map_err(|e| e.to_string())?;
    client.SetEventHandle(event).map_err(|e| e.to_string())?;
    let capture: IAudioCaptureClient = client.GetService().map_err(|e| e.to_string())?;
    client.Start().map_err(|e| e.to_string())?;

    let ptt = match source {
        AudioSource::Mic { ptt } => *ptt,
        _ => None,
    };
    let ahead_limit = (RATE / 10) as u64; // 100 ms
    let behind_limit = (RATE * 30 / 1000) as u64; // 30 ms
    let mut alive = true;
    while alive && !stop.load(Ordering::Relaxed) {
        WaitForSingleObject(event, 20);
        loop {
            let packet = match capture.GetNextPacketSize() {
                Ok(size) => size,
                Err(_) => {
                    alive = false;
                    break;
                }
            };
            if packet == 0 {
                break;
            }
            let mut data = std::ptr::null_mut();
            let mut frames = 0u32;
            let mut buffer_flags = 0u32;
            if capture.GetBuffer(&mut data, &mut frames, &mut buffer_flags, None, None).is_err() {
                alive = false;
                break;
            }
            let silent = buffer_flags & 2 != 0 || data.is_null() || ptt.is_some_and(|vk| !crate::audio_mix::key_down(vk));
            let due = due_frames(started);
            // Saat önündeysek paketi at (sürüklenmeyi önler).
            if *written <= due + ahead_limit {
                let ok = if silent {
                    if let Some(m) = meter.as_mut() {
                        m.feed_silence(frames as u64);
                    }
                    write_silence(stream, frames as u64)
                } else {
                    let bytes = std::slice::from_raw_parts(data, frames as usize * FRAME_BYTES);
                    if let Some(m) = meter.as_mut() {
                        m.feed(std::slice::from_raw_parts(data as *const f32, frames as usize * CHANNELS as usize));
                    }
                    stream.write_all(bytes).is_ok()
                };
                if !ok {
                    alive = false;
                }
                *written += frames as u64;
            }
            let _ = capture.ReleaseBuffer(frames);
            if !alive {
                break;
            }
        }
        // Loopback sessizken paket gelmez: zaman çizgisini sessizlikle doldur.
        let due = due_frames(started);
        if alive && due > *written + behind_limit {
            if !write_silence(stream, due - *written) {
                alive = false;
            }
            *written = due;
        }
    }
    let _ = client.Stop();
    let _ = windows::Win32::Foundation::CloseHandle(event);
    // Yazma hatası ffmpeg'in kapandığı anlamına gelir; hata sayılmaz.
    Ok(())
}

// ---------------------------------------------------------------------------
// Segmentler ve dışa aktarma
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Segment {
    pub generation: u32,
    pub index: u32,
    pub path: PathBuf,
}

impl Segment {
    pub fn key(&self) -> (u32, u32) {
        (self.generation, self.index)
    }

    pub fn modified(&self) -> Option<SystemTime> {
        fs::metadata(&self.path).and_then(|meta| meta.modified()).ok()
    }
}

pub fn list_segments(dir: &Path) -> Vec<Segment> {
    let mut out = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("mkv") {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else { continue };
            let Some(rest) = stem.strip_prefix('g') else { continue };
            let Some((generation, index)) = rest.split_once('_') else { continue };
            let (Ok(generation), Ok(index)) = (generation.parse::<u32>(), index.parse::<u32>()) else { continue };
            // Her hattın ilk (ısınma) segmenti segment muxer tarafından sıfırlanmaz ve mutlak
            // duvar saati damgası taşır; birleştirmeyi bozduğu için kullanılmaz.
            if index == 0 {
                let next = dir.join(format!("g{generation:04}_{:06}.mkv", 1));
                if next.exists() {
                    let _ = fs::remove_file(&path);
                }
                continue;
            }
            out.push(Segment { generation, index, path });
        }
    }
    out.sort();
    out
}

/// Segmentleri birleştirir. `tail` verilirse (sondan saniye, süre) yalnızca o aralık kalır.
pub fn export(segments: &[Segment], output: &Path, tail: Option<(f64, f64)>) -> Result<f64, String> {
    if segments.is_empty() {
        return Err("Tampon henüz boş. Birkaç saniye bekle.".into());
    }
    if let Some(parent) = output.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let list = output.with_extension("concat.txt");
    {
        let mut file = File::create(&list).map_err(|e| e.to_string())?;
        for segment in segments {
            let normalized = segment.path.to_string_lossy().replace('\\', "/").replace('\'', "'\\''");
            writeln!(file, "file '{normalized}'").map_err(|e| e.to_string())?;
        }
    }
    let joined = output.with_extension("join.mkv");
    let status = hidden("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i"])
        .arg(&list)
        .args(["-map", "0", "-c", "copy"])
        .arg(&joined)
        .stdin(Stdio::null())
        .status()
        .map_err(|e| format!("ffmpeg bulunamadı: {e}"))?;
    let _ = fs::remove_file(&list);
    if !status.success() || !joined.exists() {
        let _ = fs::remove_file(&joined);
        return Err("Tampon parçaları birleştirilemedi.".into());
    }
    let mut command = hidden("ffmpeg");
    command.args(["-hide_banner", "-loglevel", "error", "-y"]);
    if let Some((from_end, _)) = tail {
        command.args(["-sseof", &format!("-{from_end:.3}")]);
    }
    command.arg("-i").arg(&joined);
    if let Some((_, length)) = tail {
        command.args(["-t", &format!("{length:.3}")]);
    }
    command.args(["-map", "0", "-c", "copy", "-movflags", "+faststart"]);
    let status = command.arg(output).stdin(Stdio::null()).status().map_err(|e| e.to_string())?;
    let _ = fs::remove_file(&joined);
    if !status.success() || fs::metadata(output).map(|m| m.len()).unwrap_or(0) < 1024 {
        let _ = fs::remove_file(output);
        return Err("Klip dosyası yazılamadı.".into());
    }
    Ok(probe_duration(output).unwrap_or(0.0))
}

pub fn probe_duration(path: &Path) -> Option<f64> {
    let out = hidden("ffprobe")
        .args(["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1"])
        .arg(path)
        .stdin(Stdio::null())
        .output()
        .ok()?;
    String::from_utf8_lossy(&out.stdout).trim().parse().ok()
}

pub fn thumbnail(video: &Path) -> Option<PathBuf> {
    let thumb = video.with_extension("jpg");
    let duration = probe_duration(video).unwrap_or(0.0);
    let at = if duration > 2.0 { duration / 2.0 } else { 0.0 };
    let ok = hidden("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-ss", &format!("{at:.2}"), "-i"])
        .arg(video)
        .args(["-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", "-update", "1"])
        .arg(&thumb)
        .stdin(Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false);
    if ok && thumb.exists() { Some(thumb) } else { None }
}

/// Oyun penceresinin / monitörün tek karesini alır (tam ekran oyunlarda da çalışır).
pub fn screenshot(user: &UserSettings, hwnd: u64, path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let (source, _, _) = video_source(user, hwnd, 30, false);
    let mut child = hidden("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", &source])
        .args(["-frames:v", "1", "-vf", "hwdownload,format=bgra", "-q:v", "2", "-update", "1"])
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("ffmpeg ekran görüntüsü: {e}"))?;
    let deadline = Instant::now() + Duration::from_secs(6);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(30)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break;
            }
        }
    }
    if fs::metadata(path).map(|m| m.len()).unwrap_or(0) > 1024 {
        Ok(())
    } else {
        let _ = fs::remove_file(path);
        Err("Ekran görüntüsü alınamadı.".into())
    }
}

#[cfg(test)]
mod probe_tests {
    use super::*;

    #[test]
    fn probe_pipeline() {
        let Ok(dir) = std::env::var("AXT_PIPE") else { return };
        let mut user = UserSettings::default();
        user.audio_game = true;
        user.audio_mic = true;
        let target = crate::games::resolve_target(0).unwrap_or(WindowInfo {
            hwnd: 0, title: "x".into(), process: String::new(), game: "x".into(), known: false, foreground: true,
        });
        println!("target {} known={}", target.game, target.known);
        let pipeline = Pipeline::start(&user, &target, Path::new(&dir), 1, pick_encoder(&user)).unwrap();
        std::thread::sleep(Duration::from_secs(5));
        println!("log: {}", fs::read_to_string(&pipeline.log).unwrap_or_default());
        drop(pipeline);
        for seg in list_segments(Path::new(&dir)) {
            println!("seg {:?}", seg.path);
        }
    }

    #[test]
    fn probe_targets() {
        if std::env::var("AXT_PROBE").as_deref() != Ok("targets") { return }
        let windows = crate::games::list_windows().unwrap();
        println!("windows {}", windows.len());
        let monitor = crate::record::monitor_for(0, 0);
        println!("monitor {} {}", monitor.name, monitor.handle);
    }

    #[test]
    fn probe_audio() {
        let Ok(kind) = std::env::var("AXT_PROBE") else { return };
        let source = match kind.as_str() {
            "system" => AudioSource::System,
            "mic" => AudioSource::Mic { ptt: None },
            "process" => AudioSource::Process { pid: std::process::id(), exclude: true },
            _ => return,
        };
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let stop = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&stop);
        let worker = std::thread::spawn(move || audio_thread(source, listener, flag, None));
        let mut client = TcpStream::connect(("127.0.0.1", port)).unwrap();
        client.set_read_timeout(Some(Duration::from_millis(200))).unwrap();
        let started = Instant::now();
        let mut total = 0usize;
        let mut buf = [0u8; 65536];
        while started.elapsed() < Duration::from_secs(3) {
            if let Ok(n) = std::io::Read::read(&mut client, &mut buf) { total += n; }
        }
        stop.store(true, Ordering::Relaxed);
        drop(client);
        worker.join().unwrap();
        println!("{kind}: {:.2} s of audio in 3 s", total as f64 / (RATE as f64 * FRAME_BYTES as f64));
    }
}

#[cfg(test)]
mod peak_tests {
    use super::*;

    fn tone(amplitude: f32, windows: usize) -> Vec<f32> {
        vec![amplitude; windows * (RATE as usize * CHANNELS as usize) / 10]
    }

    #[test]
    fn mic_needs_three_loud_windows_and_respects_cooldown() {
        let mut meter = PeakMeter::new(true, "Test", -20.0);
        meter.started = Instant::now() - Duration::from_secs(6);
        meter.feed(&tone(0.5, 2)); // -6 dB ama yalnızca 2 pencere
        assert!(meter.last.is_none());
        meter.feed(&tone(0.5, 1));
        assert!(meter.last.is_some(), "3. yüksek pencerede tetiklenmeli");
        let first = meter.last;
        meter.feed(&tone(0.5, 6));
        assert_eq!(meter.last, first, "bekleme süresi içinde tekrar tetiklenmemeli");
    }

    #[test]
    fn game_audio_jump_over_baseline() {
        let mut meter = PeakMeter::new(false, "Test", 0.0);
        meter.started = Instant::now() - Duration::from_secs(6);
        meter.feed(&tone(0.01, 40)); // -40 dB taban
        assert!(meter.last.is_none());
        meter.feed(&tone(0.3, 1)); // ~-10 dB ani sıçrama
        assert!(meter.last.is_some());
    }

    #[test]
    fn quiet_warmup_never_fires() {
        let mut meter = PeakMeter::new(false, "Test", 0.0);
        meter.feed(&tone(0.9, 5));
        assert!(meter.last.is_none(), "ilk 5 sn ısınma");
    }
}
