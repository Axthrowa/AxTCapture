//! Kesintisiz anlık tekrar hattı.
//!
//! Tek bir ffmpeg süreci görüntüyü Windows Graphics Capture (gfxcapture) ile doğrudan GPU'dan
//! alır, donanım kodlayıcıya (NVENC / AMF / QSV) verir ve 2 sn'lik mkv segmentleri yazar.
//! Ses WASAPI'den alınıp yerel TCP soketleriyle aynı ffmpeg sürecine canlı aktarılır; böylece
//! görüntü ve ses aynı zaman çizgisinde kalır. Klip kaydı yalnızca segmentleri kopyalar,
//! yeniden kodlama yapmaz.

use crate::tool::{LONG, QUICK, Tool};
use std::collections::VecDeque;
use std::fs::{self, File};
use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime};

use crate::models::{UserSettings, WindowInfo};

pub const SEGMENT_SECONDS: u32 = 2;
const RATE: u32 = 48_000;
const CHANNELS: u32 = 2;
const FRAME_BYTES: usize = 8; // 2 kanal * f32

pub fn hidden(program: &str) -> Command {
    let mut command = Command::new(crate::ffmpeg::program(program));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

/// Arka plan işleri (küçük resim, puanlama, ekran algılama) için düşük öncelikli süreç:
/// oyun sürerken işlemciyi oyunla paylaşmak zorunda kalırsa oyun önce gelir.
pub fn background(program: &str) -> Command {
    let mut command = Command::new(crate::ffmpeg::program(program));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS
        command.creation_flags(0x08000000 | 0x00004000);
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
        // "libx264" ayarı "yazılım kodlayıcı" demek: paketli LGPL ffmpeg'de bunun yerine h264_mf kullanılır.
        if *found == "libx264" {
            return crate::ffmpeg::software_h264();
        }
        if encoder_works(found, user) {
            return found;
        }
    }
    let auto = auto_encoder(user);
    if user.use_av1 {
        // Aynı kartın AV1'i: kareler o kartta, başka kartın kodlayıcısı alamaz.
        let hardware = auto.split_once('_').map_or("", |(_, name)| name);
        if let Some(av1) = KNOWN_ENCODERS.iter().find(|name| **name == format!("av1_{hardware}")) {
            if encoder_works(av1, user) {
                return av1;
            }
        }
    }
    auto
}

fn auto_encoder(user: &UserSettings) -> &'static str {
    ["hevc_nvenc", "h264_nvenc", "hevc_amf", "h264_amf", "hevc_qsv", "h264_qsv"]
        .into_iter()
        .find(|name| encoder_works(name, user))
        .unwrap_or_else(crate::ffmpeg::software_h264)
}

/// Karedeki piksel sayısı.
const HD: u32 = 1280 * 720;
pub const FULL_HD: u32 = 1920 * 1080;

fn encoder_works(name: &str, user: &UserSettings) -> bool {
    encodes(&args_with(name, user, 60, HD, true)) || encodes(&args_with(name, user, 60, HD, false))
}

/// Kodlayıcı bu argümanlarla bu bilgisayarda gerçekten çalışıyor mu? Kısa bir deneme kaydıyla bakılır;
/// ffmpeg'in listesinde adı olması donanımda olduğunu göstermez. Sonuç uygulama kapanana dek saklanır.
pub fn encodes(args: &[String]) -> bool {
    static CACHE: std::sync::Mutex<Vec<(String, bool)>> = std::sync::Mutex::new(Vec::new());
    let key = args.join(" ");
    if let Some(hit) = CACHE.lock().ok().and_then(|cache| cache.iter().find(|(k, _)| *k == key).map(|(_, ok)| *ok)) {
        return hit;
    }
    let ok = hidden("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=black:s=1280x720:r=60:d=0.5", "-pix_fmt", "nv12"])
        .args(args)
        .args(["-f", "null", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .tool_status(QUICK)
        .map(|status| status.success())
        .unwrap_or(false);
    if let Ok(mut cache) = CACHE.lock() {
        cache.push((key, ok));
    }
    ok
}

/// Kodlayıcı D3D11 karelerini doğrudan alabiliyorsa CPU'ya hiç kopya yapılmaz.
fn takes_gpu_frames(encoder: &str) -> bool {
    encoder.ends_with("_nvenc") || encoder.ends_with("_amf")
}

/// NVENC sabit kalite modunda bit hızı yalnızca üst sınırdır (b:v 0 = hedef yok).
pub fn cq_capped(max_mbps: u32) -> Vec<String> {
    let m = max_mbps.clamp(3, 100);
    ["-b:v".to_string(), "0".into(), "-maxrate".into(), format!("{m}M"), "-bufsize".into(), format!("{}M", m * 2)].to_vec()
}

/// Ayardaki CQ'nun kodlayıcının kendi ölçeğindeki karşılığı. Ayar H.264/HEVC ölçeğindedir (0-51);
/// NVENC AV1'in hedef kalite ölçeği 0-63'tür. Aynı sayı AV1'e verilirse görsel olarak fark edilmeyen
/// bir kalite için ~%50 fazla bit harcar ve kayıt hep bit hızı tavanına yapışır (kalite ayarı işlemez).
pub fn codec_cq(encoder: &str, cq: u32) -> u32 {
    let cq = cq.clamp(14, 40);
    if encoder.starts_with("av1") { (cq * 63 + 25) / 51 } else { cq }
}

pub fn encoder_args(encoder: &str, user: &UserSettings, fps: u32, pixels: u32) -> Vec<String> {
    let optional = encoder == "hevc_nvenc" || encoder.ends_with("_amf") || encoder.ends_with("_qsv");
    args_with(encoder, user, fps, pixels, !optional || encodes(&args_with(encoder, user, fps, pixels, true)))
}

/// `quality`: her kartta bulunmayan seçenekler de verilsin mi (HEVC NVENC ince ayarı, AMD ve Intel'de
/// kalite sınırı)? Kart ya da sürücü kabul etmezse onlarsız kayıt yapılır.
fn args_with(encoder: &str, user: &UserSettings, fps: u32, pixels: u32, quality: bool) -> Vec<String> {
    let bitrate = user.bitrate_mbps.clamp(3, 100);
    let cq = codec_cq(encoder, user.quality_cq()).to_string();
    let mut args: Vec<String> = vec!["-c:v".into(), encoder.into()];
    let push = |args: &mut Vec<String>, items: &[&str]| args.extend(items.iter().map(|s| s.to_string()));
    if encoder.ends_with("_nvenc") {
        // AV1'de hızlı ön ayar (p2) p4 ile aynı boyut ve kaliteyi verir (ölçüm: +%1 bit, VMAF farkı 0,04),
        // kodlayıcıyı daha az meşgul eder. HEVC/H.264'te hızlı ön ayar dosyayı %14-20 büyüttüğü için p4 kalır.
        // HEVC'de p6 + zamansal AQ aynı kalitede %4-7 küçük (docs/OLCUM.md), ama p6 yaklaşık üç kat yavaş: 4K60'a
        // RTX 5070 bile yetişemez. Bu yüzden yalnızca 1080p60 ve altında.
        let tuned = quality && encoder == "hevc_nvenc" && pixels as u64 * fps as u64 <= FULL_HD as u64 * 60;
        let preset = if encoder.starts_with("av1") { "p2" } else if tuned { "p6" } else { "p4" };
        // Aynı CQ'da p6 daha iyi görüntü verir; bir fazlası eski kaliteyi daha küçük dosyayla tutturur.
        let cq = if tuned { (codec_cq(encoder, user.quality_cq()) + 1).to_string() } else { cq };
        push(&mut args, &["-preset", preset, "-tune", "hq", "-rc", "vbr", "-cq", &cq, "-spatial-aq", "1", "-forced-idr", "1"]);
        if tuned {
            push(&mut args, &["-temporal-aq", "1"]);
        }
        if user.gpu_index >= 0 {
            push(&mut args, &["-gpu", &user.gpu_index.to_string()]);
        }
    } else if encoder.ends_with("_amf") {
        push(&mut args, &["-usage", "transcoding", "-quality", "balanced", "-rc", "vbr_peak"]);
        // AMF'te üst sınırlı sabit kalite yok (QVBR ön çözümleme ister). En küçük QP verilince durağan
        // sahnede bit hızı hedefe şişmez; dosya eskisinden büyük olamaz. AV1'in QP ölçeği 0-255'tir.
        if quality && encoder == "h264_amf" {
            push(&mut args, &["-qmin", &cq, "-qmax", "51"]);
        } else if quality {
            let qp = if encoder == "av1_amf" { (codec_cq(encoder, user.quality_cq()) * 4).to_string() } else { cq.clone() };
            push(&mut args, &["-min_qp_i", &qp, "-min_qp_p", &qp]);
        }
    } else if encoder.ends_with("_qsv") {
        push(&mut args, &["-preset", "veryfast", "-look_ahead", "0"]);
        // Kalite + bit hızı + tavan birlikte verilince ffmpeg QVBR seçer. Ölçek her kodekte 1-51'dir.
        if quality {
            push(&mut args, &["-global_quality", &codec_cq("hevc_qsv", user.quality_cq()).to_string()]);
        }
    } else {
        // Yazılım H.264: libx264 (CRF) ya da Windows h264_mf (kalite modu).
        args = crate::ffmpeg::cpu_args(encoder, cq.parse().unwrap_or(23), "veryfast");
        if encoder == "libx264" {
            push(&mut args, &["-pix_fmt", "yuv420p"]);
        }
    }
    if encoder.ends_with("_nvenc") {
        // Sabit kalite (CQ) + üst sınır: hareketsiz sahnelerde bit hızı kendiliğinden düşer, kalite hep aynı kalır.
        // Eskiden -b:v hedefi CQ'yu eziyordu ve kayıtlar sahneden bağımsız ~25-30 Mbps oluyordu.
        push(&mut args, &cq_capped(bitrate).iter().map(String::as_str).collect::<Vec<_>>());
    } else if encoder != "libx264" && encoder != "h264_mf" {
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
/// Yakalama kaynağı. `.hdr` doluysa kare 16 bit gelir ve `download()` zinciri ton eşler.
struct VideoSource {
    filter: String,
    width: u32,
    height: u32,
    hdr: Option<crate::hdr::HdrMonitor>,
}

impl VideoSource {
    /// GPU karesini belleğe indiren zincir. HDR kare `format` olarak çıkar (dönüşüm ekran kartında), SDR hep BGRA.
    fn download(&self, format: &str) -> String {
        match self.hdr {
            Some(hdr) => crate::hdr::tonemap_chain(hdr, format),
            None => "hwdownload,format=bgra".into(),
        }
    }
}

fn video_source(user: &UserSettings, hwnd: u64, fps: u32, scale: bool) -> VideoSource {
    let cursor = if user.capture_cursor { 1 } else { 0 };
    let (base, src_w, src_h, hmonitor) = if window_mode(user) && window_alive(hwnd) {
        let (_, _, w, h) = crate::record::window_bounds(hwnd).unwrap_or((0, 0, 1920, 1080));
        let hmonitor = if user.hdr_tonemap { crate::record::monitor_for(user.monitor_index, hwnd).handle } else { 0 };
        (format!("gfxcapture=hwnd={hwnd}:capture_cursor={cursor}:max_framerate={fps}"), w, h, hmonitor)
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
            monitor.handle,
        )
    };
    // HDR kapalı ekranlarda ayar açık olsa da 8 bit yol kullanılır (gereksiz CPU yükü olmasın).
    let hdr = if user.hdr_tonemap { crate::hdr::monitor_hdr(hmonitor).filter(|_| crate::hdr::can_tonemap()) } else { None };
    let base = if hdr.is_some() { format!("{base}:output_fmt=rgbaf16") } else { base };
    if !scale {
        return VideoSource { filter: base, width: src_w, height: src_h, hdr };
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
        return VideoSource { filter: base, width: src_w, height: src_h, hdr };
    }
    let mode = if stretch { "scale" } else { "scale_aspect" };
    VideoSource { filter: format!("{base}:width={w}:height={h}:resize_mode={mode}"), width: w, height: h, hdr }
}

/// Belirtilmezse ffmpeg BT.601 ile yazar ve etiketlemez; oynatıcılar ise HD videoyu BT.709 sayar.
const BT709: &str = "out_color_matrix=bt709:out_range=tv";

/// RGB kareyi kodlayıcının biçimine çevirir.
fn to_yuv(pix: &str) -> String {
    format!("scale={BT709},format={pix}")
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
    /// Sesli komut dinleyicisi (yalnızca mikrofonda).
    voice: Option<crate::voice::VoiceListener>,
    /// Bağırma/ani ses vurgusu bildirilsin mi (yalnızca sesli komut için açıldıysa hayır).
    report: bool,
}

impl PeakMeter {
    fn new(mic: bool, game: &str, threshold_db: f32) -> Self {
        Self { mic, game: game.into(), threshold_db, acc: 0.0, count: 0, baseline: -50.0, hot: 0, started: Instant::now(), last: None, voice: None, report: true }
    }

    fn feed(&mut self, samples: &[f32]) {
        if let Some(voice) = self.voice.as_mut() {
            voice.feed(samples);
        }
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
        if let Some(voice) = self.voice.as_mut() {
            voice.window(db);
        }
        if !self.report {
            return;
        }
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
        let cooled = self.last.map_or(true, |t| t.elapsed() > Duration::from_secs(if self.mic { 10 } else { 20 }));
        if fire && warm && cooled {
            self.last = Some(Instant::now());
            self.hot = 0;
            // Süregelen gürültü (çatışma, müzik) tabanı yükseltir; aynı yükseliş tekrar yer imi açmaz.
            if !self.mic {
                self.baseline = db;
            }
            crate::telemetry::report(crate::telemetry::GameEvent { subkind: String::new(),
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
                stats: None,

                ..Default::default()
            });
        } else if fire && !self.mic {
            // Bekleme bitmeden süren yüksek ses tabana yazılır; süre dolunca aynı seviye yeniden tetiklemez.
            self.baseline = self.baseline * 0.5 + db * 0.5;
        }
    }
}

#[derive(Clone)]
enum AudioSource {
    Process { pid: u32, exclude: bool },
    /// Discord: kayıt başlarken açık değilse iz sessiz başlar, Discord açılınca kendiliğinden bağlanır.
    Discord { pid: u32 },
    System,
    /// `device`: WASAPI uç nokta kimliği; boşsa (ya da cihaz çıkarıldıysa) Windows varsayılan mikrofonu.
    Mic { ptt: Option<i32>, device: String },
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
            // Discord kapalı olsa da iz ayrılır: sonradan açılırsa sesi aynı ize gelir, iz sırası sabit kalır.
            let discord = crate::audio_mix::discord_pid();
            push("Discord", AudioSource::Discord { pid: discord }, user.discord_volume);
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
        push("Mikrofon", AudioSource::Mic { ptt, device: user.mic_device.clone() }, user.mic_volume);
    }
    plan
}

/// Mikrofon izine özel temizlik: dip gürültüsünü bastırır, tek kanaldan gelen mikrofonu iki kulağa yayar.
fn mic_chain(user: &UserSettings) -> String {
    let mut chain = String::new();
    if user.noise_suppression {
        // afftdn sabit hışırtıyı alır; yumuşak kapı konuşma aralarındaki oda gürültüsünü ~20 dB bastırır
        // (-36 dB altı; konuşma -30…-15 dB'de dokunulmadan geçer).
        chain.push_str(",afftdn=nr=20:nf=-50:tn=1,agate=threshold=0.015:ratio=3:range=0.1:attack=5:release=250");
    }
    if user.mono_mic {
        // XLR arabirimleri sesi tek kanala verir (diğeri boş): iki kanal toplanıp her kulağa verilir,
        // iki kanal da doluysa toplam sınırlayıcıyla kırpılmadan tutulur.
        chain.push_str(",pan=stereo|c0=c0+c1|c1=c0+c1,alimiter=limit=0.97:level=0");
    }
    chain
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
    let mut overlay = matches!(user.webcam_mode.as_str(), "overlay" | "both");
    let mut track = matches!(user.webcam_mode.as_str(), "track" | "both");
    // "Yalnızca görünürken": görüntüye gömme. Kamera ayrı izde kalır; klipte istenen aralıkta gösterilir.
    if user.webcam_only_when_visible && overlay {
        overlay = false;
        track = true;
    }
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
        let video = video_source(user, target.hwnd, fps, true);
        let (source, width, height) = (video.filter.clone(), video.width, video.height);
        // Oyun sesi yalnızca tanınan oyunlarda süreçten alınır; diğer durumda sistem sesi.
        let game_pid = if target.known { crate::audio_mix::process_id(target.hwnd) } else { 0 };
        let plan = audio_plan(user, game_pid);

        let webcam = webcam_plan(user, width, height);
        let mut listeners = Vec::new();
        for _ in &plan {
            let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("ses soketi açılamadı: {e}"))?;
            listeners.push(listener);
        }

        // Ses zamanı: örnek 0 = bu an. ffmpeg okuma gecikmesinden etkilenmesin diye ses damgası filtrede
        // başlangıç + örnek sayısından yeniden üretilir (asetpts); görüntü duvar saatinde kalır.
        let clock = AudioClock::now();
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
        let video_label = if !takes_gpu_frames(encoder) || watermark.is_some() || overlay || video.hdr.is_some() {
            let pix = if encoder == "libx264" { "yuv420p" } else { "nv12" };
            let mut base = vec![video.download(pix)];
            if let Some(mark) = watermark {
                base.push(mark);
            }
            base.push(to_yuv(pix));
            match webcam.as_ref().filter(|c| c.overlay) {
                Some(cam) => {
                    graph.push(format!("[0:v]{}[base]", base.join(",")));
                    let source = if cam.track { "[camo]".to_string() } else { format!("[{cam_input}:v]") };
                    if cam.track {
                        graph.push(format!("[{cam_input}:v]split=2[camo][camt]"));
                    }
                    let fit = format!(
                        "scale={w}:{h}:force_original_aspect_ratio=increase:{BT709},crop={w}:{h},format=yuva420p",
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
                None => graph.push(format!("[0:v]{}[vout]", base.join(","))),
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
            // Okuma anı yerine örnek sırası: ffmpeg geç okusa da ses kesilip sıkışmaz.
            let stamp = format!("asetpts=N/SR/TB+{:.6}/TB", clock.unix);
            let clean = if matches!(track.source, AudioSource::Mic { .. }) { mic_chain(user) } else { String::new() };
            if separate {
                graph.push(format!("[{index}:a]{stamp}{clean}{gain},asplit=2[m{index}][s{index}]"));
            } else {
                graph.push(format!("[{index}:a]{stamp}{clean}{gain}[m{index}]"));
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
        command.args(encoder_args(encoder, user, fps, width * height));
        if cam_track.is_some() {
            // Kamera izi: aynı kodlayıcı, düşük bit hızı; editörde bölünmüş ekran için.
            command.args(["-b:v:1", "3M", "-maxrate:v:1", "4M", "-metadata:s:v:1", "title=Kamera"]);
        }
        if !plan.is_empty() {
            // Karışık iz 192 kbps, ayrı kaynak izleri 128 kbps (konuşma/oyun için duyulur fark yok, yer kazandırır).
            command.args(["-c:a", "aac", "-b:a", "128k", "-b:a:0", "192k"]);
            let mut titles: Vec<String> = vec![if plan.len() == 1 { plan[0].label.clone() } else { "Karışık".into() }];
            if separate {
                titles.extend(plan.iter().map(|t| t.label.clone()));
            }
            for (index, title) in titles.iter().enumerate() {
                command.arg(format!("-metadata:s:a:{index}")).arg(format!("title={title}"));
                // MP4'e kopyalanınca `title` kaybolur; `handler_name` kalır (editör ikisini de okur).
                command.arg(format!("-metadata:s:a:{index}")).arg(format!("handler_name={title}"));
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
        let mut child = command.spawn().map_err(|e| format!("ffmpeg başlatılamadı: {e}"))?;
        raise_priority(&child);
        crate::tool::bind_to_app(&child);
        let stdin = child.stdin.take();
        let ffmpeg_pid = child.id();

        let stop = Arc::new(AtomicBool::new(false));
        let mut audio = Vec::new();
        // Vurgu algılama: mikrofon (sesli klip / bağırma) ve oyun/sistem sesi (ani yükselme).
        let highlights = user.event_enabled(&target.game, "highlight");
        let mic_db = -30.0 + (user.voice_threshold.clamp(50, 95) as f32 - 50.0) / 45.0 * 25.0;
        for (Track { label, source, .. }, listener) in plan.into_iter().zip(listeners) {
            let flag = Arc::clone(&stop);
            let meter = match label.as_str() {
                "Mikrofon" if user.voice_clipping || highlights || user.voice_command => {
                    let mut meter = PeakMeter::new(true, &target.game, mic_db);
                    meter.report = user.voice_clipping || highlights;
                    if user.voice_command {
                        // Konuşma eşiği bağırma eşiğinden düşük: normal konuşulan komut da yakalanır.
                        meter.voice = Some(crate::voice::VoiceListener::new(&user.voice_phrase));
                    }
                    Some(meter)
                }
                "Oyun" | "Sistem" if highlights => Some(PeakMeter::new(false, &target.game, 0.0)),
                _ => None,
            };
            audio.push(std::thread::spawn(move || audio_thread(source, listener, flag, meter, clock, ffmpeg_pid)));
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

/// Ses zaman çizgisinin başlangıcı: aynı an QPC (100 ns) ve Unix saniyesi olarak.
#[derive(Clone, Copy)]
struct AudioClock {
    qpc: u64,
    unix: f64,
}

impl AudioClock {
    fn now() -> Self {
        let qpc = qpc_100ns();
        let unix = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0);
        Self { qpc, unix }
    }

    /// QPC (100 ns) anına karşılık gelen örnek sırası.
    fn frame_at(&self, qpc: u64) -> u64 {
        (qpc.saturating_sub(self.qpc) as u128 * RATE as u128 / 10_000_000) as u64
    }

    /// Şu ana kadar geçmesi gereken örnek sayısı.
    fn due(&self) -> u64 {
        self.frame_at(qpc_100ns())
    }
}

/// QueryPerformanceCounter, WASAPI'nin paket zamanıyla aynı birimde (100 ns).
fn qpc_100ns() -> u64 {
    #[link(name = "kernel32")]
    extern "system" {
        fn QueryPerformanceCounter(count: *mut i64) -> i32;
        fn QueryPerformanceFrequency(freq: *mut i64) -> i32;
    }
    let (mut count, mut freq) = (0i64, 0i64);
    unsafe {
        QueryPerformanceCounter(&mut count);
        QueryPerformanceFrequency(&mut freq);
    }
    (count as i128 * 10_000_000 / freq.max(1) as i128) as u64
}

/// TCP'ye ayrı iş parçacığından yazar: ffmpeg kısa süre takılsa da yakalama döngüsü beklemez
/// (beklerse WASAPI arabelleği taşar ve ses kopar).
struct Sink {
    queue: Arc<(Mutex<SoundQueue>, Condvar)>,
    closed: Arc<AtomicBool>,
    writer: Option<std::thread::JoinHandle<()>>,
}

/// ffmpeg takılırsa iz başına bellekte tutulacak en çok ses (10 sn, yaklaşık 4 MB).
const MAX_QUEUED: usize = RATE as usize * FRAME_BYTES * 10;

enum Sound {
    Samples(Vec<u8>),
    /// Bayt sayısı; sessizlik bellekte yer tutmaz.
    Silence(u64),
}

/// ffmpeg'e gidecek sesin sırası. Dolunca en eski ses atılır, yerine aynı uzunlukta sessizlik gider:
/// akış zaman damgası taşımaz, eksik bayt sonraki tüm sesi görüntüden kaydırırdı.
#[derive(Default)]
struct SoundQueue {
    /// En öndeki sessizlik (bayt).
    lead: u64,
    parts: VecDeque<Sound>,
    held: usize,
    dropped: u64,
    done: bool,
}

impl SoundQueue {
    fn push(&mut self, sound: Sound) {
        match (sound, self.parts.back_mut()) {
            (Sound::Silence(n), Some(Sound::Silence(last))) => *last += n,
            (Sound::Silence(n), None) => self.lead += n,
            (sound, _) => {
                if let Sound::Samples(bytes) = &sound {
                    self.held += bytes.len();
                }
                self.parts.push_back(sound);
            }
        }
        while self.held > MAX_QUEUED {
            match self.parts.pop_front() {
                Some(Sound::Samples(bytes)) => {
                    self.held -= bytes.len();
                    self.dropped += bytes.len() as u64;
                    self.lead += bytes.len() as u64;
                }
                Some(Sound::Silence(n)) => self.lead += n,
                None => break,
            }
        }
    }

    /// Yazılacak sonraki parça; sessizlik en çok `limit` baytlık dilimlerle gelir.
    fn next(&mut self, limit: usize) -> Option<Sound> {
        if self.lead == 0 {
            match self.parts.pop_front()? {
                Sound::Silence(n) => self.lead = n,
                Sound::Samples(bytes) => {
                    self.held -= bytes.len();
                    return Some(Sound::Samples(bytes));
                }
            }
        }
        let n = self.lead.min(limit as u64);
        self.lead -= n;
        Some(Sound::Silence(n))
    }
}

impl Sink {
    fn new(mut stream: TcpStream) -> Self {
        let queue = Arc::new((Mutex::new(SoundQueue::default()), Condvar::new()));
        let closed = Arc::new(AtomicBool::new(false));
        let (waiting, flag) = (Arc::clone(&queue), Arc::clone(&closed));
        let writer = std::thread::spawn(move || {
            let zeros = [0u8; 4800 * FRAME_BYTES];
            let (lock, more) = &*waiting;
            loop {
                let mut queue = lock.lock().unwrap_or_else(|e| e.into_inner());
                let sound = loop {
                    if let Some(sound) = queue.next(zeros.len()) {
                        break sound;
                    }
                    if queue.done {
                        return;
                    }
                    queue = more.wait(queue).unwrap_or_else(|e| e.into_inner());
                };
                drop(queue);
                let sent = match &sound {
                    Sound::Samples(bytes) => stream.write_all(bytes),
                    Sound::Silence(n) => stream.write_all(&zeros[..*n as usize]),
                };
                if sent.is_err() {
                    flag.store(true, Ordering::Relaxed);
                    return;
                }
            }
        });
        Self { queue, closed, writer: Some(writer) }
    }

    fn open(&self) -> bool {
        !self.closed.load(Ordering::Relaxed)
    }

    fn queue(&self) -> std::sync::MutexGuard<'_, SoundQueue> {
        self.queue.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn send(&self, sound: Sound) -> bool {
        if !self.open() {
            return false;
        }
        self.queue().push(sound);
        self.queue.1.notify_one();
        true
    }

    fn write(&self, bytes: &[u8]) -> bool {
        self.send(Sound::Samples(bytes.to_vec()))
    }

    fn silence(&self, frames: u64) -> bool {
        self.send(Sound::Silence(frames * FRAME_BYTES as u64))
    }
}

impl Drop for Sink {
    fn drop(&mut self) {
        self.queue().done = true;
        self.queue.1.notify_one();
        if let Some(writer) = self.writer.take() {
            let _ = writer.join();
        }
        let dropped = self.queue().dropped;
        if dropped > 0 {
            eprintln!("[ses] ffmpeg yetişemedi: {:.1} sn ses yerine sessizlik yazıldı", dropped as f64 / (RATE as usize * FRAME_BYTES) as f64);
        }
    }
}

/// Bundan büyük boşluk (paket gelmeyen süre) gerçek sessizliktir ve sessizlikle doldurulur.
const GAP_FRAMES: u64 = RATE as u64 / 20; // 50 ms
/// Zaman çizgisinin bu kadar gerisinde kalan (eski) paket atılır; yalnız uzun takılmalardan sonra olur.
const AHEAD_FRAMES: u64 = RATE as u64 / 4; // 250 ms
/// Paket gelmezken doldururken gerçek zamanın bu kadar gerisinde kal (geç gelen paketlere yer).
const IDLE_MARGIN: u64 = RATE as u64 * 80 / 1000; // 80 ms

/// Ses zaman çizgisi: yazılan örnek sayısı ve sessizlik/boşluk kararları.
struct Timeline {
    clock: AudioClock,
    written: u64,
}

impl Timeline {
    /// Paket yerleşimi: (önce eklenecek sessizlik, paket yazılsın mı).
    /// İş parçacığı geç kalsa da paketler ardışık damgalı olduğundan araya sessizlik girmez.
    fn place(&mut self, start: u64, frames: u64) -> (u64, bool) {
        let mut silence = 0;
        if start > self.written + GAP_FRAMES {
            silence = start - self.written;
            self.written = start;
        }
        if self.written > start + frames + AHEAD_FRAMES {
            return (silence, false);
        }
        self.written += frames;
        (silence, true)
    }

    /// Paket gelmiyorsa (loopback sessiz) gerçek zamanın biraz gerisine kadar doldurulacak örnek.
    fn idle_fill(&mut self, due: u64) -> u64 {
        let target = due.saturating_sub(IDLE_MARGIN);
        if target > self.written {
            let n = target - self.written;
            self.written = target;
            n
        } else {
            0
        }
    }
}

fn audio_thread(source: AudioSource, listener: TcpListener, stop: Arc<AtomicBool>, mut meter: Option<PeakMeter>, clock: AudioClock, ffmpeg_pid: u32) {
    let Some(stream) = accept(&listener, &stop, ffmpeg_pid) else { return };
    let _ = stream.set_nodelay(true);
    let sink = Sink::new(stream);
    let mut line = Timeline { clock, written: 0 };
    // ffmpeg bağlanana kadar geçen süre sessizliktir.
    let first = line.idle_fill(clock.due());
    sink.silence(first);
    if let AudioSource::Discord { pid } = source {
        discord_loop(pid, &sink, &stop, &mut line, &mut meter);
        return;
    }
    let result = unsafe { pump(&source, &sink, &stop, &mut line, &mut meter) };
    if result.is_err() {
        // Süreç sesi açılamazsa sistem sesine düş; o da olmazsa sessizlik besle ki ffmpeg beklemesin.
        let fallback = match source {
            AudioSource::Process { exclude: false, .. } => Some(AudioSource::System),
            _ => None,
        };
        let recovered = match fallback {
            Some(next) => unsafe { pump(&next, &sink, &stop, &mut line, &mut meter) }.is_ok(),
            None => false,
        };
        if !recovered {
            while !stop.load(Ordering::Relaxed) && sink.open() {
                let n = line.idle_fill(line.clock.due());
                sink.silence(n);
                std::thread::sleep(Duration::from_millis(20));
            }
        }
    }
}

/// Discord izi: süreç yokken sessizlik yazar, birkaç saniyede bir Discord'u arar; bulunca (ya da Discord
/// yeniden başlayıp başka bir süreç olunca) o sürecin sesine bağlanır. Sistem sesine asla düşmez,
/// yoksa Discord izine oyun sesi karışırdı.
fn discord_loop(mut pid: u32, sink: &Sink, stop: &AtomicBool, line: &mut Timeline, meter: &mut Option<PeakMeter>) {
    let mut next_look = Instant::now();
    while !stop.load(Ordering::Relaxed) && sink.open() {
        if pid == 0 && Instant::now() >= next_look {
            pid = crate::audio_mix::discord_pid();
            next_look = Instant::now() + Duration::from_secs(3);
        }
        if pid != 0 {
            let source = AudioSource::Discord { pid };
            let _ = unsafe { pump(&source, sink, stop, line, meter) };
            pid = 0;
            next_look = Instant::now() + Duration::from_secs(1);
            continue;
        }
        let n = line.idle_fill(line.clock.due());
        if n > 0 {
            if let Some(m) = meter.as_mut() {
                m.feed_silence(n);
            }
            if !sink.silence(n) {
                break;
            }
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Kaydı yapan ffmpeg'in bağlantısını bekler. Porta önce bağlanan başka bir program sesi alamaz.
fn accept(listener: &TcpListener, stop: &AtomicBool, ffmpeg_pid: u32) -> Option<TcpStream> {
    let _ = listener.set_nonblocking(true);
    let deadline = Instant::now() + Duration::from_secs(20);
    while !stop.load(Ordering::Relaxed) && Instant::now() < deadline {
        match listener.accept() {
            Ok((stream, _)) if !crate::tool::is_our_connection(&stream, ffmpeg_pid) => drop(stream),
            Ok((stream, _)) => {
                let _ = stream.set_nonblocking(false);
                return Some(stream);
            }
            Err(_) => std::thread::sleep(Duration::from_millis(10)),
        }
    }
    None
}

unsafe fn pump(
    source: &AudioSource,
    sink: &Sink,
    stop: &AtomicBool,
    line: &mut Timeline,
    meter: &mut Option<PeakMeter>,
) -> Result<(), String> {
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::*;
    use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject};

    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let client: IAudioClient = match source {
        AudioSource::Process { pid, exclude } => crate::audio_mix::activate_process(*pid, *exclude)?,
        AudioSource::Discord { pid } => crate::audio_mix::activate_process(*pid, false)?,
        AudioSource::System | AudioSource::Mic { .. } => {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
            let flow = if matches!(source, AudioSource::Mic { .. }) { eCapture } else { eRender };
            let chosen = match source {
                AudioSource::Mic { device, .. } if !device.is_empty() => enumerator.GetDevice(&windows::core::HSTRING::from(device.as_str())).ok(),
                _ => None,
            };
            let device = match chosen {
                Some(d) => d,
                None => enumerator.GetDefaultAudioEndpoint(flow, eConsole).map_err(|e| e.to_string())?,
            };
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
    // 500 ms arabellek: iş parçacığı oyun yükünde geç uyansa da paket kaybolmaz.
    client
        .Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 5_000_000, 0, &format, None)
        .map_err(|e| e.to_string())?;
    let event = CreateEventW(None, false, false, None).map_err(|e| e.to_string())?;
    client.SetEventHandle(event).map_err(|e| e.to_string())?;
    let capture: IAudioCaptureClient = client.GetService().map_err(|e| e.to_string())?;
    client.Start().map_err(|e| e.to_string())?;

    let ptt = match source {
        AudioSource::Mic { ptt, .. } => *ptt,
        _ => None,
    };
    let mut alive = true;
    let mut last_packet = Instant::now();
    // Discord yeniden başlarsa yeni süreç kimliği olur: arada bir kontrol et, değiştiyse yeniden bağlan.
    let discord = match source {
        AudioSource::Discord { pid } => Some(*pid),
        _ => None,
    };
    let mut next_check = Instant::now() + Duration::from_secs(5);
    while alive && !stop.load(Ordering::Relaxed) && sink.open() {
        if let Some(current) = discord {
            if Instant::now() >= next_check {
                next_check = Instant::now() + Duration::from_secs(5);
                let found = crate::audio_mix::discord_pid();
                if found != 0 && found != current {
                    break;
                }
            }
        }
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
            let mut qpc = 0u64;
            if capture.GetBuffer(&mut data, &mut frames, &mut buffer_flags, None, Some(&mut qpc)).is_err() {
                alive = false;
                break;
            }
            last_packet = Instant::now();
            let silent = buffer_flags & 2 != 0 || data.is_null() || ptt.is_some_and(|vk| !crate::audio_mix::key_down(vk));
            // Paketin gerçek yakalanma anı (QPC): iş parçacığı geç kalsa da doğru yere oturur.
            let start = if qpc > 0 { line.clock.frame_at(qpc) } else { line.written };
            let (gap, keep) = line.place(start, frames as u64);
            if gap > 0 {
                if let Some(m) = meter.as_mut() {
                    m.feed_silence(gap);
                }
                alive &= sink.silence(gap);
            }
            if keep && alive {
                alive = if silent {
                    if let Some(m) = meter.as_mut() {
                        m.feed_silence(frames as u64);
                    }
                    sink.silence(frames as u64)
                } else {
                    let samples = std::slice::from_raw_parts(data as *const f32, frames as usize * CHANNELS as usize);
                    if let Some(m) = meter.as_mut() {
                        m.feed(samples);
                    }
                    sink.write(std::slice::from_raw_parts(data, frames as usize * FRAME_BYTES))
                };
            }
            let _ = capture.ReleaseBuffer(frames);
            if !alive {
                break;
            }
        }
        // Loopback sessizken paket gelmez: zaman çizgisini sessizlikle doldur (ffmpeg beklemesin).
        if alive && last_packet.elapsed() > Duration::from_millis(100) {
            let n = line.idle_fill(line.clock.due());
            if n > 0 {
                if let Some(m) = meter.as_mut() {
                    m.feed_silence(n);
                }
                alive = sink.silence(n);
            }
        }
    }
    let _ = client.Stop();
    let _ = windows::Win32::Foundation::CloseHandle(event);
    // Yazma hatası ffmpeg'in kapandığı anlamına gelir; hata sayılmaz.
    Ok(())
}

#[cfg(test)]
mod timeline_tests {
    use super::*;

    #[test]
    fn nvenc_uses_constant_quality_with_cap() {
        let mut user = UserSettings::default();
        user.bitrate_mbps = 30;
        user.cq = 23;
        user.quality_preset = "custom".into();
        let args = encoder_args("hevc_nvenc", &user, 60, 2560 * 1440);
        let at = |k: &str| args.iter().position(|a| a == k).map(|i| args[i + 1].clone());
        assert_eq!(at("-b:v").as_deref(), Some("0"), "hedef bit hızı olmamalı");
        assert_eq!(at("-maxrate").as_deref(), Some("30M"));
        assert_eq!(at("-cq").as_deref(), Some("23"));
        assert_eq!(at("-rc").as_deref(), Some("vbr"));
        let x = encoder_args("libx264", &user, 60, FULL_HD);
        assert!(!x.iter().any(|a| a == "-b:v"), "x264 yalnızca CRF");
    }

    /// AMD ve Intel'de de kalite sınırlanır: durağan sahne hedef bit hızına şişirilmez, üst sınır aynı kalır.
    #[test]
    fn amd_and_intel_get_the_quality_setting_too() {
        let mut user = UserSettings::default();
        (user.bitrate_mbps, user.cq, user.quality_preset) = (20, 24, "custom".into());
        for (encoder, wanted) in [
            ("hevc_amf", vec![("-min_qp_i", "24"), ("-min_qp_p", "24")]),
            ("av1_amf", vec![("-min_qp_i", "120"), ("-min_qp_p", "120")]),
            ("h264_amf", vec![("-qmin", "24"), ("-qmax", "51")]),
            ("hevc_qsv", vec![("-global_quality", "24")]),
            ("av1_qsv", vec![("-global_quality", "24")]),
        ] {
            let (quality, plain) = (args_with(encoder, &user, 60, FULL_HD, true), args_with(encoder, &user, 60, FULL_HD, false));
            let at = |args: &[String], key: &str| args.iter().position(|a| a == key).map(|i| args[i + 1].clone());
            for (key, value) in wanted {
                assert_eq!(at(&quality, key).as_deref(), Some(value), "{encoder} {key}");
                assert_eq!(at(&plain, key), None, "{encoder}: yedek argümanlar eskisi gibi");
            }
            for args in [&quality, &plain] {
                assert_eq!(at(args, "-b:v").as_deref(), Some("20M"));
                assert_eq!(at(args, "-maxrate").as_deref(), Some("30M"), "{encoder}: tavan değişmez");
            }
        }
    }

    /// Yavaş ön ayar yalnızca kodlayıcının rahat yetişeceği yükte: 4K60'ta RTX 5070 bile kare düşürür.
    #[test]
    fn slow_hevc_preset_is_used_only_up_to_full_hd_60() {
        let user = UserSettings::default();
        let preset = |encoder: &str, pixels: u32, fps: u32, quality: bool| {
            let args = args_with(encoder, &user, fps, pixels, quality);
            let at = |key: &str| args.iter().position(|a| a == key).map(|i| args[i + 1].clone());
            (at("-preset").unwrap(), at("-temporal-aq").is_some(), at("-cq").unwrap().parse::<u32>().unwrap() - codec_cq(encoder, user.quality_cq()))
        };
        // Yavaş ön ayar aynı CQ'da daha kaliteli kodlar; bir fazlası eski kaliteyi daha küçük dosyayla verir.
        let is = |name: &str, tuned: bool| (name.to_string(), tuned, tuned as u32);
        assert_eq!(preset("hevc_nvenc", FULL_HD, 60, true), is("p6", true));
        assert_eq!(preset("hevc_nvenc", FULL_HD, 120, true), is("p4", false));
        assert_eq!(preset("hevc_nvenc", 2560 * 1440, 60, true), is("p4", false));
        assert_eq!(preset("hevc_nvenc", 3840 * 2160, 60, true), is("p4", false));
        assert_eq!(preset("hevc_nvenc", FULL_HD, 60, false), is("p4", false), "eski kart: eski argümanlar");
        assert_eq!(preset("h264_nvenc", FULL_HD, 60, true), is("p4", false));
        assert_eq!(preset("av1_nvenc", FULL_HD, 60, true), is("p2", false));
    }

    /// Listede adı olan ama verilen argümanlarla açılmayan kodlayıcı seçilmemeli.
    #[test]
    fn encoder_is_tried_with_its_real_arguments() {
        let works = |args: &[&str]| encodes(&args.iter().map(|a| a.to_string()).collect::<Vec<_>>());
        assert!(works(&["-c:v", "libsvtav1", "-preset", "12"]));
        assert!(!works(&["-c:v", "libsvtav1", "-preset", "12", "-olmayan_secenek", "1"]));
        assert!(!works(&["-c:v", "libx265"]), "pakette yok");
    }

    #[test]
    fn av1_cq_is_rescaled_and_presets_set_quality() {
        assert_eq!(codec_cq("h264_nvenc", 23), 23);
        assert_eq!(codec_cq("av1_nvenc", 23), 28);
        assert_eq!(codec_cq("av1_nvenc", 26), 32);
        let cq_of = |user: &UserSettings, encoder: &str| {
            let args = encoder_args(encoder, user, 60, FULL_HD);
            args.iter().position(|a| a == "-cq").map(|i| args[i + 1].clone()).unwrap()
        };
        let mut user = UserSettings::default();
        user.cq = 18;
        user.quality_preset = "high".into();
        let high = cq_of(&user, "h264_nvenc");
        user.quality_preset = "balanced".into();
        let balanced = cq_of(&user, "h264_nvenc");
        assert!(balanced.parse::<u32>().unwrap() > high.parse::<u32>().unwrap(), "hazır ayar kaliteyi değiştirmeli");
        user.quality_preset = "custom".into();
        assert_eq!(cq_of(&user, "h264_nvenc"), "18");
    }

    fn line() -> Timeline {
        Timeline { clock: AudioClock { qpc: 0, unix: 0.0 }, written: 0 }
    }

    #[test]
    fn late_thread_does_not_insert_silence() {
        // 10 ms'lik paketler kesintisiz; damgadaki küçük oynamalar araya sessizlik sokmaz.
        let mut t = line();
        for i in 0..100u64 {
            assert_eq!(t.place(i * 480 + (i % 3) * 30, 480), (0, true));
        }
        assert_eq!(t.written, 48_000);
    }

    #[test]
    fn real_silence_is_filled_and_stale_packets_dropped() {
        let mut t = line();
        t.place(0, 480);
        // 1 sn paket gelmedi (loopback sessiz): boşluk sessizlikle dolar.
        assert_eq!(t.place(48_480, 480), (48_000, true));
        assert_eq!(t.written, 48_960);
        // Çok gerideki (eski) paket atılır.
        assert_eq!(t.place(10_000, 480), (0, false));
        // Boşta doldurma gerçek zamanın biraz gerisinde kalır.
        assert_eq!(t.idle_fill(48_960 + 10_000), 10_000 - IDLE_MARGIN);
        assert_eq!(t.idle_fill(48_960), 0);
    }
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

    /// Kapanmış parçadaki görüntünün başladığı an ve uzunluğu (saniye).
    pub fn started(&self) -> Option<(SystemTime, f64)> {
        let (start, end) = video_span(&self.path)?;
        let length = (end - start).max(0.0);
        Some((self.modified()? - Duration::from_secs_f64(length), length))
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
    // Concat bir sonraki parçayı bu parçanın süresi kadar kaydırır. Kapsayıcı süresi kullanılırsa her
    // 2 sn'lik birleşimde boşluk açılır (kliplerde düzenli takılma): ses izleri görüntüden 20-40 ms uzundur,
    // B-kareli kodlayıcıda görüntü dosyanın başından 1-2 kare sonra başlar. Süre öyle verilir ki
    // sonraki parçanın ilk karesi, bu parçanın son karesinin bittiği ana denk gelsin.
    let spans: Vec<Option<(f64, f64)>> = segments.iter().map(|segment| video_span(&segment.path)).collect();
    let lengths: Vec<Option<f64>> = spans
        .iter()
        .enumerate()
        .map(|(i, span)| span.map(|(_, end)| end - spans.get(i + 1).copied().flatten().map_or(0.0, |(start, _)| start)))
        .collect();
    let list = output.with_extension("concat.txt");
    {
        let mut file = File::create(&list).map_err(|e| e.to_string())?;
        for (segment, length) in segments.iter().zip(&lengths) {
            let normalized = segment.path.to_string_lossy().replace('\\', "/").replace('\'', "'\\''");
            writeln!(file, "file '{normalized}'").map_err(|e| e.to_string())?;
            if let Some(length) = length {
                writeln!(file, "duration {length:.6}").map_err(|e| e.to_string())?;
            }
        }
    }
    let mut command = background("ffmpeg");
    command.args(["-hide_banner", "-loglevel", "error", "-y"]);
    if let Some((from_end, _)) = tail {
        let total: f64 = lengths.iter().map(|length| length.unwrap_or(SEGMENT_SECONDS as f64)).sum();
        if total > from_end {
            command.args(["-ss", &format!("{:.3}", total - from_end)]);
        }
    }
    command.args(["-f", "concat", "-safe", "0", "-i"]).arg(&list);
    if let Some((_, length)) = tail {
        command.args(["-t", &format!("{length:.3}")]);
    }
    command.args(["-map", "0", "-c", "copy", "-movflags", "+faststart"]);
    let status = command.arg(output).stdin(Stdio::null()).tool_status(LONG);
    let _ = fs::remove_file(&list);
    let status = status.map_err(|e| format!("ffmpeg bulunamadı: {e}"))?;
    if !status.success() || fs::metadata(output).map(|m| m.len()).unwrap_or(0) < 1024 {
        let _ = fs::remove_file(output);
        return Err("Klip dosyası yazılamadı.".into());
    }
    Ok(probe_duration(output).unwrap_or(0.0))
}

/// Parçadaki görüntünün başladığı ve bittiği an, dosyanın ilk paketine göre saniye. Matroska doğrudan
/// okunur: 1 saatlik oturumda 1800 ffprobe açılmasın. Yarım kalmış dosyada son tam kareye kadar okur.
fn video_span(path: &Path) -> Option<(f64, f64)> {
    use std::io::{BufReader, Read, Seek};
    // Değişken uzunluklu sayı: ilk baytın baştaki sıfırları uzunluğu verir. Hepsi 1 ise boyut bilinmiyordur.
    fn number(file: &mut impl Read, keep_marker: bool) -> Option<u64> {
        let mut byte = [0u8];
        file.read_exact(&mut byte).ok()?;
        let extra = byte[0].leading_zeros();
        if extra > 7 {
            return None;
        }
        let mut value = if keep_marker { byte[0] as u64 } else { byte[0] as u64 & (0x7f >> extra) };
        for _ in 0..extra {
            file.read_exact(&mut byte).ok()?;
            value = value << 8 | byte[0] as u64;
        }
        let unknown = !keep_marker && value == (1 << (7 * (extra + 1))) - 1;
        Some(if unknown { u64::MAX } else { value })
    }
    fn unsigned(file: &mut impl Read, size: u64) -> Option<u64> {
        let mut bytes = [0u8; 8];
        file.read_exact(bytes.get_mut(8usize.checked_sub(size as usize)?..)?).ok()?;
        Some(u64::from_be_bytes(bytes))
    }

    let mut file = BufReader::new(File::open(path).ok()?);
    let (mut scale, mut cluster) = (1_000_000u64, 0i64);
    // Okunmakta olan iz ve görüntü izi: (numara, kare süresi ns)
    let (mut track, mut video) = ((0u64, 0u64), None);
    let (mut origin, mut first, mut last) = (i64::MAX, i64::MAX, i64::MIN);
    let mut entry = |file: &mut BufReader<File>| -> Option<()> {
        let id = number(file, true)?;
        let size = number(file, false)?;
        match id {
            // Segment, Info, Tracks, Cluster, BlockGroup: içine girilir.
            0x18538067 | 0x1549A966 | 0x1654AE6B | 0x1F43B675 | 0xA0 => {}
            0xAE => track = (0, 0), // TrackEntry
            0x2AD7B1 => scale = unsigned(file, size)?,
            0xD7 => track.0 = unsigned(file, size)?,
            0x23E383 => {
                track.1 = unsigned(file, size)?;
                if let Some((number, duration)) = &mut video {
                    if *number == track.0 {
                        *duration = track.1;
                    }
                }
            }
            0x83 => {
                if unsigned(file, size)? == 1 && video.is_none() {
                    video = Some(track);
                }
            }
            0xE7 => cluster = unsigned(file, size)? as i64,
            0xA3 | 0xA1 => {
                let start = file.stream_position().ok()?;
                let number = number(file, false)?;
                let mut offset = [0u8; 2];
                file.read_exact(&mut offset).ok()?;
                let rest = (start + size).checked_sub(file.stream_position().ok()?)?;
                file.seek_relative(rest as i64).ok()?;
                let at = cluster + i16::from_be_bytes(offset) as i64;
                origin = origin.min(at);
                if video.is_some_and(|(track, _)| track == number) {
                    (first, last) = (first.min(at), last.max(at));
                }
            }
            _ => {
                file.seek_relative(i64::try_from(size).ok()?).ok()?;
            }
        }
        Some(())
    };
    while entry(&mut file).is_some() {}
    let (_, frame) = video?;
    if last < first {
        return None;
    }
    let seconds = |ticks: i64| ticks as f64 * scale as f64 / 1e9;
    Some((seconds(first - origin), seconds(last - origin) + frame as f64 / 1e9))
}

pub fn probe_duration(path: &Path) -> Option<f64> {
    let out = hidden("ffprobe")
        .args(["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1"])
        .arg(path)
        .stdin(Stdio::null())
        .tool_output(QUICK)
        .ok()?;
    String::from_utf8_lossy(&out.stdout).trim().parse().ok()
}

/// Videonun genişlik ve yüksekliği.
pub fn probe_size(path: &Path) -> Option<(u32, u32)> {
    let out = hidden("ffprobe")
        .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x"])
        .arg(path)
        .stdin(Stdio::null())
        .tool_output(QUICK)
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let (w, h) = text.trim().split_once('x')?;
    Some((w.trim().parse().ok()?, h.trim().parse().ok()?))
}

pub fn thumbnail(video: &Path) -> Option<PathBuf> {
    let thumb = video.with_extension("jpg");
    let duration = probe_duration(video).unwrap_or(0.0);
    let at = if duration > 2.0 { duration / 2.0 } else { 0.0 };
    let ok = background("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-ss", &format!("{at:.2}"), "-i"])
        .arg(video)
        .args(["-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", "-update", "1"])
        .arg(&thumb)
        .stdin(Stdio::null())
        .tool_status(QUICK)
        .map(|status| status.success())
        .unwrap_or(false);
    if ok && thumb.exists() { Some(thumb) } else { None }
}

/// Oyun penceresinin / monitörün tek karesini alır (tam ekran oyunlarda da çalışır).
pub fn screenshot(user: &UserSettings, hwnd: u64, path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let video = video_source(user, hwnd, 30, false);
    let (source, download) = (video.filter.clone(), video.download("bgra"));
    let mut child = hidden("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", &source])
        .args(["-frames:v", "1", "-vf", &download, "-q:v", "2", "-update", "1"])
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

    /// Oynatıcılar HD videoyu BT.709 sayar; başka matrisle yazılırsa yeşil koyulaşır, kırmızı turuncuya kayar.
    #[test]
    fn frames_from_memory_are_written_as_bt709() {
        let mut chains = vec![("işlemci", format!("format=bgra,{}", to_yuv("nv12")))];
        if crate::hdr::can_tonemap() {
            let chain = crate::hdr::tonemap_chain(crate::hdr::HdrMonitor { sdr_white: 1.0 }, "nv12");
            chains.push(("HDR", format!("format=bgra,{}", chain.replacen("hwdownload,format=rgbaf16le,", "", 1))));
        }
        for (name, chain) in chains {
            let out = hidden("ffmpeg")
                .args(["-hide_banner", "-f", "lavfi", "-i", "color=c=0x0000ff:s=128x128,format=bgra,setparams=color_trc=iec61966-2-1:colorspace=gbr:range=pc", "-frames:v", "1"])
                .args(["-vf", &format!("{chain},showinfo"), "-f", "rawvideo", "-"])
                .output()
                .unwrap();
            let log = String::from_utf8_lossy(&out.stderr);
            assert!(log.contains("color_range:tv color_space:bt709"), "{name}: {log}");
            // Mavinin parlaklığı BT.709'da 32, BT.601'de 41; ton eşleme biraz kısar.
            assert!((29..=33).contains(&out.stdout[64 * 128 + 64]), "{name}: Y {}", out.stdout[64 * 128 + 64]);
        }
    }

    #[test]
    fn probe_pipeline() {
        let Ok(dir) = std::env::var("AXT_PIPE") else { return };
        let mut user = UserSettings::default();
        user.audio_game = true;
        user.audio_mic = std::env::var("AXT_PIPE_MIC").is_ok();
        user.noise_suppression = user.audio_mic;
        user.mono_mic = user.noise_suppression;
        user.hdr_tonemap = std::env::var("AXT_FAKE_HDR").is_ok();
        let target = crate::games::resolve_target(0).unwrap_or(WindowInfo {
            hwnd: 0, title: "x".into(), process: String::new(), game: "x".into(), known: false, foreground: true,
        });
        println!("target {} known={}", target.game, target.known);
        let pipeline = Pipeline::start(&user, &target, Path::new(&dir), 1, pick_encoder(&user)).unwrap();
        std::thread::sleep(Duration::from_secs(9));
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
            "mic" => AudioSource::Mic { ptt: None, device: String::new() },
            "process" => AudioSource::Process { pid: std::process::id(), exclude: true },
            other if other.starts_with("pid:") => AudioSource::Process { pid: other[4..].parse().unwrap_or(0), exclude: false },
            _ => return,
        };
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let stop = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&stop);
        let worker = std::thread::spawn(move || audio_thread(source, listener, flag, None, AudioClock::now(), std::process::id()));
        let mut client = TcpStream::connect(("127.0.0.1", port)).unwrap();
        client.set_read_timeout(Some(Duration::from_millis(200))).unwrap();
        let started = Instant::now();
        let mut total = 0usize;
        let mut buf = [0u8; 65536];
        let mut bytes = Vec::new();
        while started.elapsed() < Duration::from_secs(3) {
            if let Ok(n) = std::io::Read::read(&mut client, &mut buf) { total += n; bytes.extend_from_slice(&buf[..n]); }
        }
        let samples: Vec<f32> = bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
        let rms = (samples.iter().map(|x| x * x).sum::<f32>() / samples.len().max(1) as f32).sqrt();
        println!("rms {rms:.5}");
        stop.store(true, Ordering::Relaxed);
        drop(client);
        worker.join().unwrap();
        println!("{kind}: {:.2} s of audio in 3 s", total as f64 / (RATE as f64 * FRAME_BYTES as f64));
    }
}

#[cfg(test)]
mod audio_bridge_tests {
    use super::*;

    /// ffmpeg takılınca bellek sınırlı kalır; atılan sesin yeri sessizlikle dolar, sonraki ses kaymaz.
    #[test]
    fn stalled_ffmpeg_keeps_memory_bounded_and_sound_in_place() {
        use std::io::Read;
        const CHUNK: u64 = 480;
        const CHUNKS: u64 = 6000; // 60 sn
        const GAP: u64 = 3600 * RATE as u64 / 100; // 36 sn sessizlik, ortada
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut ffmpeg = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let sink = Sink::new(listener.accept().unwrap().0);
        // Her çerçeve kendi sırasını taşır (0 sessizliktir).
        let mut at = 0u64;
        let mut most = 0;
        for chunk in 0..CHUNKS {
            if chunk == CHUNKS / 2 {
                assert!(sink.silence(GAP));
                at += GAP;
            }
            let bytes: Vec<u8> = (at + 1..=at + CHUNK).flat_map(|n| n.to_le_bytes()).collect();
            assert!(sink.write(&bytes));
            at += CHUNK;
            let queue = sink.queue();
            most = most.max(queue.parts.iter().map(|p| if let Sound::Samples(b) = p { b.len() } else { 0 }).sum::<usize>());
        }
        let dropped = sink.queue().dropped;
        let reader = std::thread::spawn(move || {
            let mut all = Vec::new();
            ffmpeg.read_to_end(&mut all).unwrap();
            all
        });
        drop(sink);
        let all = reader.join().unwrap();
        assert!(most <= MAX_QUEUED, "bellekte {most} bayt");
        assert!(dropped > 0);
        assert_eq!(all.len() as u64, at * FRAME_BYTES as u64);
        for (i, frame) in all.chunks_exact(FRAME_BYTES).enumerate() {
            let n = u64::from_le_bytes(frame.try_into().unwrap());
            assert!(n == 0 || n == i as u64 + 1, "{i}. çerçeve kaydı: {n}");
        }
        // Son 9 saniye eksiksiz ulaşır.
        assert!(all.chunks_exact(FRAME_BYTES).rev().take(9 * RATE as usize).all(|f| f != [0u8; FRAME_BYTES]));
    }

    /// Bilgisayar uykudan dönünce saatlerce sessizlik istenir; bellek ayrılmaz.
    #[test]
    fn long_silence_takes_no_memory() {
        let mut queue = SoundQueue::default();
        queue.push(Sound::Samples(vec![1; FRAME_BYTES]));
        for _ in 0..1000 {
            queue.push(Sound::Silence(1 << 40));
        }
        assert_eq!((queue.parts.len(), queue.held), (2, FRAME_BYTES));
        assert!(matches!(queue.next(64), Some(Sound::Samples(_))));
        assert!(matches!(queue.next(64), Some(Sound::Silence(64))));
    }

    /// Ses soketine önce başka bir program bağlanırsa kapatılır; ses yalnızca kaydı yapan ffmpeg'e gider.
    /// `cmd /c`: kullanıcının kendi FFmpeg'i asıl programı başlatan bir aracı (Chocolatey, Scoop) olabilir.
    #[test]
    fn audio_goes_only_to_our_ffmpeg() {
        for through_shim in [false, true] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let address = listener.local_addr().unwrap();
            let intruder = TcpStream::connect(address).unwrap();
            let mut command = if through_shim { hidden("cmd") } else { hidden("ffmpeg") };
            if through_shim {
                command.arg("/c").arg(crate::ffmpeg::program("ffmpeg"));
            }
            command.args(["-v", "quiet", "-f", "f32le", "-ar", "48000", "-ac", "2", "-i"]).arg(format!("tcp://{address}"));
            let mut child = command.args(["-f", "null", "-"]).stdin(Stdio::null()).stdout(Stdio::null()).spawn().unwrap();
            crate::tool::bind_to_app(&child);
            let stream = accept(&listener, &AtomicBool::new(false), child.id()).expect("ffmpeg bağlanmalı");
            let peer = stream.peer_addr().unwrap();
            drop(stream);
            let _ = child.kill();
            let _ = child.wait();
            assert_ne!(peer, intruder.local_addr().unwrap(), "aracı: {through_shim}");
        }
    }

    /// Kendi bağlantımız hiç yanlışlıkla reddedilmez (reddedilirse kayıt sessiz kalır).
    #[test]
    fn own_connection_is_always_accepted() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        for _ in 0..200 {
            let client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
            let stream = accept(&listener, &AtomicBool::new(false), std::process::id()).unwrap();
            assert_eq!(stream.peer_addr().unwrap(), client.local_addr().unwrap());
        }
    }
}

#[cfg(test)]
mod mic_chain_tests {
    use super::*;

    #[test]
    fn mic_chain_is_empty_by_default() {
        assert_eq!(mic_chain(&UserSettings::default()), "");
    }

    #[test]
    fn mic_chain_denoises_before_mono_spread() {
        let mut user = UserSettings::default();
        user.noise_suppression = true;
        user.mono_mic = true;
        let chain = mic_chain(&user);
        assert!(chain.starts_with(",afftdn="));
        let gate = chain.find("agate").unwrap();
        let pan = chain.find("pan=stereo").unwrap();
        assert!(gate < pan);
    }

    #[test]
    fn only_mic_track_gets_cleanup() {
        let mut user = UserSettings::default();
        user.audio_game = true;
        user.audio_mic = true;
        let plan = audio_plan(&user, 0);
        assert!(matches!(plan.last().unwrap().source, AudioSource::Mic { .. }));
        assert!(!matches!(plan[0].source, AudioSource::Mic { .. }));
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
    fn sustained_game_audio_bookmarks_once() {
        let mut meter = PeakMeter::new(false, "Test", 0.0);
        meter.started = Instant::now() - Duration::from_secs(6);
        meter.feed(&tone(0.01, 40));
        meter.feed(&tone(0.3, 1));
        assert!(meter.last.is_some());
        meter.last = Some(Instant::now() - Duration::from_secs(30));
        let armed = meter.last;
        meter.feed(&tone(0.3, 30));
        assert_eq!(meter.last, armed, "süregelen yüksek ses yeni yer imi açmamalı");
    }

    #[test]
    fn quiet_warmup_never_fires() {
        let mut meter = PeakMeter::new(false, "Test", 0.0);
        meter.feed(&tone(0.9, 5));
        assert!(meter.last.is_none(), "ilk 5 sn ısınma");
    }
}

#[cfg(test)]
mod export_tests {
    use super::*;

    /// Kayıt hattının yazdığına benzer segmentler: 60 FPS görüntü, iki ses izi.
    fn sample_segments(dir: &Path, seconds: u32) -> Vec<Segment> {
        fs::create_dir_all(dir).unwrap();
        let made = hidden("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=60", "-f", "lavfi", "-i", "sine=440:sample_rate=48000"])
            .args(["-f", "lavfi", "-i", "sine=880:sample_rate=48000", "-map", "0", "-map", "1", "-map", "2", "-t", &seconds.to_string()])
            .args(crate::ffmpeg::h264_cpu(28, "ultrafast"))
            .args(["-bf", "0", "-pix_fmt", "yuv420p", "-force_key_frames", "expr:gte(t,n_forced*1)", "-c:a", "aac"])
            .args(["-f", "segment", "-segment_time", "2", "-segment_format", "matroska", "-reset_timestamps", "1"])
            .arg(dir.join("g0001_%06d.mkv"))
            .status()
            .unwrap();
        assert!(made.success());
        // B-kareli kodlayıcıda (NVENC) her parçanın görüntüsü dosyanın başından bir iki kare sonra başlar.
        for segment in list_segments(dir) {
            let shifted = dir.join("kaymis.tmp.mkv");
            let made = hidden("ffmpeg")
                .args(["-v", "error", "-y", "-itsoffset", "0.030", "-i"]).arg(&segment.path)
                .arg("-i").arg(&segment.path)
                .args(["-map", "0:v", "-map", "1:a", "-c", "copy"]).arg(&shifted)
                .status()
                .unwrap();
            assert!(made.success());
            fs::rename(&shifted, &segment.path).unwrap();
        }
        list_segments(dir)
    }

    /// Görüntünün başı ve sonu dosyadan okunur; ffprobe'un söylediğiyle aynı olmalı, yarım dosyada da çalışmalı.
    #[test]
    fn video_span_matches_ffprobe_without_running_it() {
        let dir = std::env::temp_dir().join(format!("axt-end-{}", uuid::Uuid::new_v4()));
        for segment in sample_segments(&dir, 7) {
            let probe = |args: &[&str]| -> Vec<f64> {
                let out = hidden("ffprobe").args(["-v", "error", "-of", "csv=p=0"]).args(args).arg(&segment.path).output().unwrap();
                String::from_utf8_lossy(&out.stdout).lines().filter_map(|l| l.trim().trim_end_matches(',').parse().ok()).collect()
            };
            // Concat parçayı ffmpeg'in gördüğü başlangıca göre kaydırır.
            let origin = probe(&["-show_entries", "format=start_time"])[0];
            let times = probe(&["-select_streams", "v:0", "-show_entries", "packet=pts_time"]);
            let (first, last) = (times.iter().copied().fold(f64::MAX, f64::min), times.iter().copied().fold(0.0, f64::max));
            let (start, end) = video_span(&segment.path).unwrap();
            assert!((start + origin - first).abs() < 0.0015 && first > 0.02, "{start} + {origin} / {first}");
            assert!((end + origin - last - 1.0 / 60.0).abs() < 0.0015, "{end} + {origin} / {last}");
            // Çökmede kalan yarım segment.
            let whole = fs::read(&segment.path).unwrap();
            let half = dir.join("yarim.bin");
            fs::write(&half, &whole[..whole.len() / 2]).unwrap();
            let (_, cut) = video_span(&half).unwrap();
            assert!(cut > 0.0 && cut < end, "{cut} / {end}");
        }
        fs::write(dir.join("bozuk.bin"), b"\x1a\x45\xdf\xa3 bozuk dosya").unwrap();
        assert_eq!(video_span(&dir.join("bozuk.bin")), None);
        let _ = fs::remove_dir_all(&dir);
    }

    /// Klip tek geçişte yazılır: istenen aralık, boşluksuz, ara dosya bırakmadan.
    #[test]
    fn clip_is_cut_from_segments_in_one_pass() {
        let dir = std::env::temp_dir().join(format!("axt-export-{}", uuid::Uuid::new_v4()));
        let segments = sample_segments(&dir, 14);
        let out = dir.join("cikti").join("klip.mp4");
        // 2-14 sn arası kayıt var; sondan 7 sn geriden 5 sn: 7-12 sn.
        let length = export(&segments, &out, Some((7.0, 5.0))).unwrap();
        assert!((length - 5.0).abs() < 0.1, "{length}");
        let times = |stream: &str| -> Vec<f64> {
            let o = hidden("ffprobe").args(["-v", "error", "-select_streams", stream, "-show_entries", "packet=pts_time", "-of", "csv=p=0"]).arg(&out).output().unwrap();
            let mut t: Vec<f64> = String::from_utf8_lossy(&o.stdout).lines().filter_map(|l| l.split(',').next()?.trim().parse().ok()).collect();
            t.sort_by(f64::total_cmp);
            t
        };
        for (stream, limit) in [("v:0", 0.025), ("a:0", 0.030), ("a:1", 0.030)] {
            let t = times(stream);
            assert!(t.len() > 200, "{stream}: {}", t.len());
            assert!(t.windows(2).all(|w| w[1] - w[0] < limit), "{stream}: birleşimde boşluk");
        }
        let left: Vec<_> = fs::read_dir(out.parent().unwrap()).unwrap().flatten().map(|e| e.file_name()).collect();
        assert_eq!(left, ["klip.mp4"]);
        // Tamponda istenenden az kayıt varsa baştan başlar.
        assert!((export(&segments, &out, Some((60.0, 30.0))).unwrap() - 12.0).abs() < 0.1);
        assert!((export(&segments, &out, None).unwrap() - 12.0).abs() < 0.1);
        let _ = fs::remove_dir_all(&dir);
    }

    /// Gerçek tampon parçaları (AXT_SEGMENTS klasörü) birleşince görüntüde ve seste boşluk kalmaz.
    #[test]
    fn joined_segments_have_no_gaps() {
        let Ok(dir) = std::env::var("AXT_SEGMENTS") else { return };
        let mut segs: Vec<Segment> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|x| x == "mkv"))
            .map(|path| Segment { generation: 1, index: 0, path })
            .collect();
        segs.sort_by(|a, b| a.path.cmp(&b.path));
        let out = std::env::temp_dir().join(format!("axt-join-{}.mp4", std::process::id()));
        export(&segs, &out, None).unwrap();
        let gaps = |stream: &str, limit: f64| -> (usize, f64) {
            let o = hidden("ffprobe").args(["-v", "error", "-select_streams", stream, "-show_entries", "packet=pts_time", "-of", "csv=p=0"]).arg(&out).output().unwrap();
            let mut t: Vec<f64> = String::from_utf8_lossy(&o.stdout).lines().filter_map(|l| l.split(',').next()?.trim().parse().ok()).collect();
            t.sort_by(f64::total_cmp);
            let d: Vec<f64> = t.windows(2).map(|w| w[1] - w[0]).collect();
            (d.iter().filter(|x| **x > limit).count(), d.iter().cloned().fold(0.0, f64::max))
        };
        let (video, vmax) = gaps("v:0", 0.025);
        let (audio, amax) = gaps("a:0", 0.030);
        println!("görüntü boşluğu {video} (en büyük {:.0} ms), ses boşluğu {audio} (en büyük {:.0} ms)", vmax * 1000.0, amax * 1000.0);
        let _ = fs::remove_file(&out);
        assert_eq!((video, audio), (0, 0));
    }
}
