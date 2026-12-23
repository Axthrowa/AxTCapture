use crate::tool::{LONG, Tool};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime};

use chrono::Local;

use crate::capture::{self, Segment, SEGMENT_SECONDS};
use crate::games::resolve_target;
use crate::models::{
    AppSnapshot, Bookmark, Caption, Clip, FeedItem, LiveState, Marker, MatchRecord,
    Scoreboard, UserSettings, WindowInfo, default_output_dir, marker_kind,
};
use crate::telemetry::GameEvent;

mod albums;
pub mod cleanup;
mod trash;
mod backup;
mod relink;
mod screen;
mod library;
mod matches;
mod missed;
mod store;
pub(crate) mod fs_atomic;
mod worker;

pub(crate) use store::{copy_text, load_settings};
pub use albums::AlbumView;
pub use trash::TrashEntry;
pub(crate) use store::send_to_recycle_bin;
use store::*;
use worker::*;

struct SaveRequest {
    before: u32,
    after: u32,
    title: String,
    event_type: String,
    detail: String,
    requested: SystemTime,
    reply: Sender<Result<Clip, String>>,
}

/// Geçmiş bir zaman aralığından klip (maç sonu analizi: PUBG replay).
struct RangeRequest {
    from: SystemTime,
    to: SystemTime,
    title: String,
    event_type: String,
    detail: String,
    reply: Sender<Result<Clip, String>>,
}

/// "Tüm maçı kaydet" açıkken tampon, maç bitip vurgular kesilene kadar kısaltılmaz.
static MATCH_HOLD: AtomicBool = AtomicBool::new(false);
/// FAZ M1 · Full Match: tampon maç boyunca (uzun) tutulur.
static MATCH_FULL: AtomicBool = AtomicBool::new(false);
/// Deneme klibi alınırken oyun yokken de kaydedilir.
static TRIAL: AtomicBool = AtomicBool::new(false);

/// Oyun API'si olan kaynaklar: maç başı/sonu ve olay zamanı güvenilir.
fn api_source(source: &str) -> bool {
    matches!(source, "cs2-gsi" | "dota-gsi" | "lol-live" | "rl-stats")
}

/// Günlükteki bir olay. `result`: saving | clip | match | marked | skipped | failed
#[derive(Clone, serde::Serialize)]
struct LoggedEvent {
    #[serde(skip)]
    id: u64,
    at: String,
    game: String,
    event: String,
    source: String,
    result: &'static str,
    note: String,
}

/// Maç bitince arka planda yapılacak iş: vurguları kes ve/veya özet video yap.
pub struct MatchJob {
    pub game: String,
    pub map: String,
    pub started: SystemTime,
    /// (zaman, tür, başlık); yalnızca "tüm maçı kaydet" modunda dolu.
    pub events: Vec<(SystemTime, String, String)>,
    /// FAZ M1 · maçın tamamı tek video olarak kesilir (olaylar yer imi).
    pub full: bool,
    pub ended: SystemTime,
    pub summary: String,
}

enum Cmd {
    Stop,
    Save(SaveRequest),
    SaveRange(RangeRequest),
    Bookmark { label: String, kind: String, at: SystemTime },
    SessionStart,
    SessionStop,
    Restart,
}

struct Worker {
    tx: Sender<Cmd>,
    handle: JoinHandle<()>,
}

pub struct Engine {
    settings: Arc<Mutex<UserSettings>>,
    clips: Arc<Mutex<Vec<Clip>>>,
    live: Arc<Mutex<LiveState>>,
    preferred: Arc<Mutex<u64>>,
    worker: Mutex<Option<Worker>>,
    matches: Arc<Mutex<Vec<MatchRecord>>>,
    gsi: Mutex<String>,
    open_match: Mutex<Option<MatchRecord>>,
    last_clip: Mutex<HashMap<String, Instant>>,
    /// Oyunun kendisi çoklu öldürme bildirmiyorsa (ekran algılama) arka arkaya öldürme sayacı.
    kill_streak: Mutex<HashMap<String, (SystemTime, u32)>>,
    /// Son otomatik olaylar ve sonuçları (ayarlar ekranındaki günlük), en yeni önce.
    event_log: Mutex<Vec<LoggedEvent>>,
    /// Otomatik klibin olay sonrası süresi sürerken gelen olaylar aynı klibe eklenir (Medal gibi).
    auto_open: Mutex<Option<Instant>>,
    replay_wanted: AtomicBool,
    /// Kullanıcı tamponu elle kapattıysa otomatik başlatma yapılmaz.
    paused: AtomicBool,
    /// Son oyun olayları; kaydedilen klibin zaman çizgisine işaret olarak düşer.
    recent_events: Mutex<VecDeque<(SystemTime, String, String)>>,
    /// Kısayolla elle seçilen oyun penceresi; açık kaldıkça otomatik oyun değiştirme onu ezmez.
    manual_hwnd: Mutex<u64>,
    /// Açık maçın olayları ("tüm maçı kaydet" modunda klip yerine biriktirilir).
    match_events: Mutex<Vec<(SystemTime, String, String)>>,
    /// Bitmiş, işlenmeyi bekleyen maçlar.
    match_jobs: Mutex<Vec<MatchJob>>,
    /// Oyun kapanınca yapılacak maç özetleri: (klipler, başlık, oyun).
    summaries: Mutex<Vec<(Vec<Clip>, String, String)>>,
    /// Dosyası bulunamayan kliplerin kimlikleri; `sync_library` günceller (anlık görüntü diske dokunmaz).
    missing: Mutex<Vec<String>>,
    /// Kütüphane eşitlemesinin durumu: klasörlerin son değişme zamanı ve bir önceki turda kayıp görülenler.
    library_sync: Mutex<library::SyncState>,
}

impl Engine {
    pub fn new() -> Self {
        let settings = load_settings();
        crate::games::set_extra(&settings.extra_games);
        crate::ffmpeg::set_custom_dir(&settings.ffmpeg_dir);
        crate::warthunder::set_name(&settings.war_thunder_name);
        crate::minecraft::set_name(&settings.minecraft_name);
        let root = PathBuf::from(&settings.output_dir);
        let _ = fs::create_dir_all(root.join("clips"));
        let _ = fs::create_dir_all(root.join("buffer"));
        let _ = fs::create_dir_all(root.join("shots"));
        let clips = load_clips(&root);
        let matches = load_matches(&root);
        Self {
            settings: Arc::new(Mutex::new(settings)),
            clips: Arc::new(Mutex::new(clips)),
            live: Arc::new(Mutex::new(LiveState::default())),
            preferred: Arc::new(Mutex::new(0)),
            worker: Mutex::new(None),
            matches: Arc::new(Mutex::new(matches)),
            gsi: Mutex::new("Oyun verisi bekleniyor".into()),
            open_match: Mutex::new(None),
            last_clip: Mutex::new(HashMap::new()),
            kill_streak: Mutex::new(HashMap::new()),
            event_log: Mutex::new(Vec::new()),
            auto_open: Mutex::new(None),
            replay_wanted: AtomicBool::new(false),
            paused: AtomicBool::new(false),
            recent_events: Mutex::new(VecDeque::new()),
            manual_hwnd: Mutex::new(0),
            match_events: Mutex::new(Vec::new()),
            match_jobs: Mutex::new(Vec::new()),
            summaries: Mutex::new(Vec::new()),
            missing: Mutex::new(Vec::new()),
            library_sync: Mutex::new(library::SyncState::default()),
        }
    }

    /// Yalnızca ayarlar. Arka plan döngüleri bunu kullanır; `snapshot` tüm kütüphaneyi kopyalar.
    pub fn settings(&self) -> UserSettings {
        self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// Arayüzün durum yoklaması için hafif görüntü: klip ve maç listesi olmadan.
    pub fn live(&self) -> LiveState {
        self.live.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn status(&self) -> AppSnapshot {
        AppSnapshot {
            settings: self.settings(),
            live: self.live.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            clips: Vec::new(),
            matches: Vec::new(),
            ffmpeg: ffmpeg_available(),
            ffmpeg_probe: crate::ffmpeg::probe(),
            gsi: self.gsi.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            missing: Vec::new(),
        }
    }

    pub fn snapshot(&self) -> AppSnapshot {
        // Kilit önce bırakılır: aynı ifadede ikinci kez almak kilitlenmeye (deadlock) yol açar.
        let clips = self.clips.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let missing = self.missing.lock().unwrap_or_else(|e| e.into_inner()).clone();
        AppSnapshot {
            settings: self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            live: self.live.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            clips,
            matches: {
                // Devam eden maç da listede görünsün (bitiş zamanı boş = sürüyor).
                let open = self.open_match.lock().unwrap_or_else(|e| e.into_inner()).clone();
                let stored = self.matches.lock().unwrap_or_else(|e| e.into_inner());
                open.filter(|record| record.game != "Masaüstü").into_iter().chain(stored.iter().cloned()).collect()
            },
            ffmpeg: ffmpeg_available(),
            ffmpeg_probe: crate::ffmpeg::probe(),
            gsi: self.gsi.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            missing,
        }
    }

    pub fn save_settings(&self, mut next: UserSettings) -> Result<UserSettings, String> {
        // Gelen ayarlarda düz sır varsa keyring'e taşınır; dosyaya yazılmaz.
        crate::cloud::migrate_secrets(&mut next, crate::cloud::store_secret);
        let root = PathBuf::from(&next.output_dir);
        fs::create_dir_all(root.join("clips")).map_err(|e| e.to_string())?;
        fs::create_dir_all(root.join("buffer")).map_err(|e| e.to_string())?;
        fs::create_dir_all(root.join("shots")).map_err(|e| e.to_string())?;
        crate::games::set_extra(&next.extra_games);
        crate::ffmpeg::set_custom_dir(&next.ffmpeg_dir);
        crate::warthunder::set_name(&next.war_thunder_name);
        crate::minecraft::set_name(&next.minecraft_name);
        save_settings_file(&next)?;
        crate::asset_scope::allow_settings(&next);
        let previous = std::mem::replace(&mut *self.settings.lock().unwrap_or_else(|e| e.into_inner()), next.clone());
        // FAZ K1 · "Klip almayı aç" ana anahtarı: kapatılınca tampon durur (sürmekte olan uzun kayda dokunulmaz).
        if previous.auto_buffer && !next.auto_buffer {
            let in_session = self.live.lock().unwrap_or_else(|e| e.into_inner()).mode == "session";
            self.replay_wanted.store(false, Ordering::Relaxed);
            if !in_session && self.worker_alive() {
                self.paused.store(true, Ordering::Relaxed);
                let _ = self.stop();
            }
            return Ok(next);
        }
        if !previous.auto_buffer && next.auto_buffer && !self.worker_alive() {
            self.start_replay()?;
            return Ok(next);
        }
        if self.worker_alive() {
            let moved = previous.output_dir != next.output_dir || previous.buffer_storage_mode != next.buffer_storage_mode;
            let in_session = self.live.lock().unwrap_or_else(|e| e.into_inner()).mode == "session";
            if moved && !in_session {
                let wanted = self.replay_wanted.load(Ordering::Relaxed);
                self.stop()?;
                if wanted {
                    self.start_replay()?;
                }
            } else if capture_key(&previous) != capture_key(&next) {
                let _ = self.send(Cmd::Restart);
            }
        }
        Ok(next)
    }

    pub fn select_window(&self, hwnd: u64) {
        *self.preferred.lock().unwrap_or_else(|e| e.into_inner()) = hwnd;
        if let Ok(target) = resolve_target(hwnd) {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            if live.mode == "idle" {
                live.message = format!("{} seçildi.", target.game);
                live.game = target.game;
                live.process = target.process;
                live.hwnd = target.hwnd;
            }
        }
    }

    /// Oyun değiştirme kısayolu: açık oyun pencereleri arasında sıradakine geçer.
    pub fn cycle_game(&self) -> Result<String, String> {
        let games: Vec<WindowInfo> = crate::games::list_windows()?.into_iter().filter(|w| w.known).collect();
        if games.is_empty() {
            return Err("Açık oyun bulunamadı.".into());
        }
        let current = {
            let preferred = *self.preferred.lock().unwrap_or_else(|e| e.into_inner());
            if preferred != 0 { preferred } else { self.live.lock().unwrap_or_else(|e| e.into_inner()).hwnd }
        };
        let next = games
            .iter()
            .position(|w| w.hwnd == current)
            .map(|i| &games[(i + 1) % games.len()])
            .unwrap_or(&games[0]);
        if games.len() == 1 && next.hwnd == current {
            return Err(format!("Başka açık oyun yok ({}).", next.game));
        }
        *self.manual_hwnd.lock().unwrap_or_else(|e| e.into_inner()) = next.hwnd;
        self.select_window(next.hwnd);
        Ok(next.game.clone())
    }

    fn start_for_mode(&self, settings: &UserSettings) -> Result<(), String> {
        if settings.recording_mode == "session" {
            self.start_session()
        } else {
            self.start_replay()
        }
    }

    fn worker_alive(&self) -> bool {
        self.worker
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .is_some_and(|worker| !worker.handle.is_finished())
    }

    /// Kayıt döngüsünü gerekiyorsa başlatır; yeni başlatıldıysa true döner.
    fn ensure_worker(&self) -> bool {
        let mut guard = self.worker.lock().unwrap_or_else(|e| e.into_inner());
        if guard.as_ref().is_some_and(|worker| !worker.handle.is_finished()) {
            return false;
        }
        if let Some(dead) = guard.take() {
            let _ = dead.handle.join();
        }
        let (tx, rx) = mpsc::channel();
        let settings = Arc::clone(&self.settings);
        let clips = Arc::clone(&self.clips);
        let live = Arc::clone(&self.live);
        let preferred = Arc::clone(&self.preferred);
        let root = self.output_root();
        let spawned = thread::Builder::new()
            .name("axt-capture".into())
            .spawn(move || capture_worker(rx, settings, clips, live, preferred, root));
        match spawned {
            Ok(handle) => {
                *guard = Some(Worker { tx, handle });
                true
            }
            // Çağıran, komutu gönderirken "Kayıt kapalı." hatasını alır.
            Err(e) => {
                eprintln!("[kayıt] iş parçacığı açılamadı: {e}");
                false
            }
        }
    }

    fn send(&self, cmd: Cmd) -> Result<(), String> {
        let guard = self.worker.lock().unwrap_or_else(|e| e.into_inner());
        let worker = guard.as_ref().ok_or("Kayıt kapalı.")?;
        worker.tx.send(cmd).map_err(|_| "Kayıt döngüsü kapandı.".to_string())
    }

    pub fn start_replay(&self) -> Result<(), String> {
        self.paused.store(false, Ordering::Relaxed);
        self.replay_wanted.store(true, Ordering::Relaxed);
        self.ensure_worker();
        Ok(())
    }

    pub fn start_session(&self) -> Result<(), String> {
        if self.live.lock().unwrap_or_else(|e| e.into_inner()).mode == "session" {
            return Err("Oturum zaten kaydediliyor.".into());
        }
        self.ensure_worker();
        self.send(Cmd::SessionStart)
    }

    /// Oturumu bitirir; anlık tekrar açıksa tampon çalışmaya devam eder.
    pub fn stop_session(&self) -> Result<(), String> {
        if !self.replay_wanted.load(Ordering::Relaxed) {
            return self.stop();
        }
        self.send(Cmd::SessionStop)
    }

    /// Kullanıcı isteğiyle kapatma: oyun algılansa da kendiliğinden açılmaz.
    pub fn pause_replay(&self) -> Result<(), String> {
        self.paused.store(true, Ordering::Relaxed);
        self.stop()
    }

    pub fn replay_enabled(&self) -> bool {
        self.replay_wanted.load(Ordering::Relaxed) && self.worker_alive()
    }

    pub fn stop(&self) -> Result<(), String> {
        self.replay_wanted.store(false, Ordering::Relaxed);
        let worker = self.worker.lock().unwrap_or_else(|e| e.into_inner()).take();
        let Some(worker) = worker else {
            return Ok(());
        };
        let _ = worker.tx.send(Cmd::Stop);
        let _ = worker.handle.join();
        Ok(())
    }

    pub fn save_clip(&self, seconds: u32) -> Result<Clip, String> {
        self.save_labeled(SystemTime::now(), seconds, 0, String::new(), "manual".into(), String::new())
    }

    /// Kurulum sihirbazının 5 saniyelik deneme klibi. Kayıtla aynı yoldan alınır; bitince kayıt eski haline döner.
    pub fn trial_clip(&self) -> Result<Clip, String> {
        let alive = self.worker_alive();
        let (wanted, paused) = (self.replay_wanted.load(Ordering::Relaxed), self.paused.load(Ordering::Relaxed));
        TRIAL.store(true, Ordering::SeqCst);
        let clip = self.record_trial();
        TRIAL.store(false, Ordering::SeqCst);
        if alive {
            self.replay_wanted.store(wanted, Ordering::Relaxed);
        } else {
            let _ = self.stop();
        }
        self.paused.store(paused, Ordering::Relaxed);
        clip
    }

    fn record_trial(&self) -> Result<Clip, String> {
        self.start_replay()?;
        let started = Instant::now();
        loop {
            thread::sleep(Duration::from_millis(200));
            let live = self.live.lock().unwrap_or_else(|e| e.into_inner()).clone();
            // Alt sınır: az önce kaydedilen ayarla hat yeniden kuruluyorsa eskisinin tamponu sayılmasın.
            if live.buffer_seconds >= 5 && started.elapsed() > Duration::from_secs(6) {
                break;
            }
            if started.elapsed() > Duration::from_secs(40) {
                return Err(format!("Kayıt başlamadı. {}", live.message));
            }
        }
        self.save_labeled(SystemTime::now(), 5, 0, "Deneme klibi".into(), "manual".into(), String::new())
    }

    /// Sesli komutla alınan klip: kütüphanede "Sesli komut" olarak ayrılır.
    pub fn save_voice_clip(&self, seconds: u32, heard: &str) -> Result<Clip, String> {
        let game = self.live.lock().unwrap_or_else(|e| e.into_inner()).game.clone();
        let title = if game.is_empty() { "Sesli komut".to_string() } else { format!("Sesli komut - {game}") };
        self.save_labeled(SystemTime::now(), seconds, 0, title, "voice".into(), heard.trim().to_string())
    }

    pub fn bookmark(&self, label: String) -> Result<(), String> {
        self.bookmark_event(label, "bookmark".into(), SystemTime::now())
    }

    /// Oturum zaman çubuğuna olay türüyle işaret bırakır (ölüm, asist, yer imi).
    fn bookmark_event(&self, label: String, kind: String, at: SystemTime) -> Result<(), String> {
        if self.live.lock().unwrap_or_else(|e| e.into_inner()).mode != "session" {
            return Err("Yer imi için oturum kaydı açık olmalı.".into());
        }
        let kind = if kind.is_empty() { "bookmark".into() } else { kind };
        self.send(Cmd::Bookmark { label, kind, at })
    }

    pub fn screenshot(&self) -> Result<Clip, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if !settings.screenshots_enabled {
            return Err("Ekran görüntüsü ayarlardan kapalı.".into());
        }
        let target = pick_target(&settings, *self.preferred.lock().unwrap_or_else(|e| e.into_inner()));
        let id = new_id();
        let path = PathBuf::from(&settings.output_dir)
            .join("shots")
            .join(format!("{id}.jpg"));
        capture::screenshot(&settings, target.hwnd, &path)?;
        let game = target.game;
        let clip = Clip {
            id,
            title: format!("{game} ekran görüntüsü"),
            game,
            path: path.to_string_lossy().to_string(),
            created_at: Local::now().to_rfc3339(),
            kind: "screenshot".into(),
            duration_secs: 0.0,
            bookmarks: Vec::new(),
            event_type: "screenshot".into(),
            detail: String::new(),
            favorite: false,
            captions: Vec::new(),
            coach_note: String::new(),
            uploaded: false,
            thumbnail_path: path.to_string_lossy().to_string(),
            ..Default::default()
        };
        Ok(self.push_clip(clip))
    }

    /// Geçmiş bir aralıktan klip (PUBG maç sonu analizi). Tamponda yoksa hata döner.
    pub fn save_range(
        &self,
        from: SystemTime,
        to: SystemTime,
        title: String,
        event_type: String,
        detail: String,
        game: Option<&str>,
        events: &[(SystemTime, String, String)],
    ) -> Result<Clip, String> {
        if !self.worker_alive() {
            return Err("Kayıt açık değil.".into());
        }
        let (reply_tx, reply_rx) = mpsc::channel();
        // Uzun aralık (Full Match) dışa aktarımı daha uzun sürer.
        let span = to.duration_since(from).map(|d| d.as_secs()).unwrap_or(0);
        self.send(Cmd::SaveRange(RangeRequest { from, to, title, event_type, detail, reply: reply_tx }))?;
        let mut clip = reply_rx.recv_timeout(Duration::from_secs(90 + span / 10)).map_err(|_| "Klip kaydı zaman aşımına uğradı.".to_string())??;
        if let Some(game) = game {
            clip.game = game.to_string();
        }
        // Klibin başı: bitişten süre kadar geri (aralığın başı tampon dışında kalmış olabilir).
        let start = to - Duration::from_secs_f64(clip.duration_secs.max(0.0));
        clip.markers = events
            .iter()
            .filter_map(|(at, kind, label)| {
                let offset = at.duration_since(start).ok()?.as_secs_f64();
                (offset <= clip.duration_secs).then(|| Marker { seconds: offset, kind: kind.clone(), label: label.clone() })
            })
            .collect();
        Ok(self.push_clip(clip))
    }

    fn output_root(&self) -> PathBuf {
        PathBuf::from(&self.settings.lock().unwrap_or_else(|e| e.into_inner()).output_dir)
    }

    fn push_clip(&self, clip: Clip) -> Clip {
        store_clip(&self.settings, &self.clips, &self.output_root(), clip)
    }

    /// Kayıt klasörü (Videolar\\AxTCapture vb.).
    pub fn output_dir(&self) -> PathBuf {
        self.output_root()
    }

    /// Düzenleyicinin projeler, önbellek ve içe aktarılan dosyalar için klasörü.
    pub fn editor_root(&self) -> PathBuf {
        self.output_root().join("editor")
    }

    pub fn export_edit(
        &self,
        id: String,
        start: f64,
        end: f64,
        speed: f64,
        vertical: bool,
        zoom: f64,
        captions: Vec<Caption>,
    ) -> Result<Clip, String> {
        let (speed, zoom) = edit_values(start, end, speed, zoom)?;
        let source = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|clip| clip.id == id)
            .cloned()
            .ok_or("Kayıt bulunamadı.")?;
        if source.kind == "screenshot" {
            return Err("Görüntü dosyası düzenlenemez.".into());
        }
        if !ffmpeg_available() {
            return Err("Dışa aktarma için FFmpeg gerekli; uygulamayı yeniden kur.".into());
        }
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let new_id = new_id();
        let output = clips_dir(&settings, &self.output_root()).join(format!("{new_id}.mp4"));
        let _ = output.parent().map(fs::create_dir_all);
        let mut filters = Vec::new();
        if (speed - 1.0).abs() > 0.01 {
            filters.push(format!("setpts={:.4}*PTS", 1.0 / speed));
        }
        if zoom > 1.01 {
            filters.push(format!(
                "crop=trunc(iw/{zoom}/2)*2:trunc(ih/{zoom}/2)*2:(in_w-out_w)/2:(in_h-out_h)/2,scale=trunc(iw*{zoom}/2)*2:trunc(ih*{zoom}/2)*2"
            ));
        }
        if vertical {
            filters.push("crop=trunc(ih*9/16/2)*2:ih".into());
        }
        for caption in &captions {
            let text = escape_drawtext(&caption.text);
            if text.is_empty() {
                continue;
            }
            let (from, to) = caption_times(caption, start, speed);
            filters.push(format!(
                "drawtext=fontfile='C\\:/Windows/Fonts/segoeui.ttf':text='{text}':fontsize=32:fontcolor=white:borderw=2:bordercolor=black:x=(w-text_w)/2:y=h-90:enable='between(t,{from:.3},{to:.3})'"
            ));
        }
        let mut command = hidden_command("ffmpeg");
        command.args([
            "-y",
            "-ss",
            &format!("{start:.3}"),
            "-to",
            &format!("{end:.3}"),
            "-i",
            &source.path,
        ]);
        if filters.is_empty() {
            // Tüm ses izleri (oyun / Discord / mikrofon) korunur
            command.args(["-map", "0", "-c", "copy"]);
        } else {
            command.args(["-map", "0:v:0", "-map", "0:a?", "-vf", &filters.join(",")]).args(crate::ffmpeg::h264_cpu(20, "veryfast"));
            // Ses de aynı hızda çalınır; hız değişmediyse olduğu gibi kopyalanır.
            if (speed - 1.0).abs() > 0.01 {
                command.args(["-af", &atempo_chain(speed), "-c:a", "aac"]);
            } else {
                command.args(["-c:a", "copy"]);
            }
        }
        let made = crate::jobs::run("export", &source.title, || {
            crate::jobs::expect((end - start) / speed);
            command.arg(&output).tool_status(LONG).map_err(|e| e.to_string())
        });
        if !made.as_ref().is_ok_and(|s| s.success()) || !output.exists() {
            let _ = fs::remove_file(&output);
            made?;
            return Err("Düzenlenmiş klip yazılamadı.".into());
        }
        let clip = Clip {
            id: new_id,
            title: format!("{} dışa aktarma", source.game),
            game: source.game,
            path: output.to_string_lossy().to_string(),
            created_at: Local::now().to_rfc3339(),
            kind: "edit".into(),
            duration_secs: (end - start) / speed,
            bookmarks: Vec::new(),
            event_type: source.event_type,
            detail: source.detail,
            favorite: false,
            captions,
            coach_note: String::new(),
            uploaded: false,
            thumbnail_path: String::new(),
            ..Default::default()
        };
        Ok(self.push_clip(clip))
    }

    pub fn ingest(&self, mut event: GameEvent) -> Option<Clip> {
        if event.kind == "status" {
            *self.gsi.lock().unwrap_or_else(|e| e.into_inner()) = event.detail;
            return None;
        }
        let at = event.when();
        if event.unsure {
            let entry = self.log_event(&event);
            self.settle(entry, "marked", "Emin olunamadı; klip yerine yalnızca uzun kayda işaret konur");
            if !self.clipped_within("belki", 30) && self.bookmark_event(format!("Olası: {}", event.title), event.kind, at).is_ok() {
                self.mark_clipped("belki");
            }
            return None;
        }
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let manual = {
            let mut hold = self.manual_hwnd.lock().unwrap_or_else(|e| e.into_inner());
            if *hold != 0 && !capture::window_alive(*hold) {
                *hold = 0;
            }
            *hold != 0
        };
        if !manual && event.hwnd != 0 && (settings.auto_game_switch || *self.preferred.lock().unwrap_or_else(|e| e.into_inner()) == 0) {
            let preferred = *self.preferred.lock().unwrap_or_else(|e| e.into_inner());
            if settings.auto_game_switch || preferred == 0 || resolve_target(preferred).is_err() {
                self.select_window(event.hwnd);
            }
        }
        self.track_match(&event);
        if event.kind != "heartbeat" && !event.title.is_empty() {
            let mut recent = self.recent_events.lock().unwrap_or_else(|e| e.into_inner());
            recent.push_back((at, event.kind.clone(), event.title.clone()));
            while recent.len() > 64 {
                recent.pop_front();
            }
        }
        {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            let keep_numbers = event.source == "pencere"
                && event.kind == "heartbeat"
                && live.score.game == event.game
                && !event.game.is_empty();
            if !event.game.is_empty() {
                live.game = event.game.clone();
            } else if event.source == "pencere" && !event.in_match {
                live.game = String::new();
                live.process = String::new();
                live.hwnd = 0;
            }
            if !event.game.is_empty() && !keep_numbers {
                let (aces, clutches) = self
                    .open_match
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .as_ref()
                    .map(|record| (record.aces, record.clutches))
                    .unwrap_or((0, 0));
                live.score = Scoreboard {
                    game: event.game.clone(),
                    map: event.map.clone(),
                    kills: event.kills,
                    deaths: event.deaths,
                    assists: event.assists,
                    headshots: event.headshots,
                    aces,
                    clutches,
                    source: event.source.clone(),
                };
            }
            if event.kind != "heartbeat" {
                live.feed.insert(
                    0,
                    FeedItem {
                        kind: event.kind.clone(),
                        title: event.title.clone(),
                        at: Local::now().format("%H:%M:%S").to_string(),
                    },
                );
                live.feed.truncate(14);
                if !event.title.is_empty() {
                    live.message = event.title.clone();
                }
            }
        }
        self.apply_streak(&mut event);
        let entry = self.log_event(&event);
        if let Err(reason) = self.clip_allowed(&settings, &event) {
            self.settle(entry, "skipped", reason);
            if settings.auto_buffer && event.in_match && !self.paused.load(Ordering::Relaxed) && !self.worker_alive() {
                let _ = self.start_for_mode(&settings);
            }
            return None;
        }
        if !self.worker_alive() {
            self.settle(entry, "skipped", "Kayıt çalışmıyordu");
            if settings.auto_buffer && !self.paused.load(Ordering::Relaxed) {
                let _ = self.start_for_mode(&settings);
            }
            return None;
        }
        let mode = self.live.lock().unwrap_or_else(|e| e.into_inner()).mode.clone();
        // Ses vurgusu: zaman çizgisinde "olası an" işareti; yalnızca sesli klip açıksa mikrofon klip üretir.
        if event.kind == "highlight" && !(event.source == "ses-mikrofon" && settings.voice_clipping) {
            self.settle(entry, "marked", "Ses vurgusu klip üretmez, yalnızca işaretlenir");
            if mode == "session" {
                if !self.clipped_within("ses-yer-imi", 30) {
                    let _ = self.bookmark_event(event.title.clone(), event.kind.clone(), at);
                    self.mark_clipped("ses-yer-imi");
                }
            }
            return None;
        }
        if mode == "session" {
            let _ = self.bookmark_event(event.title.clone(), event.kind.clone(), at);
        }
        // Tüm maçı kaydet: olay anında klip alınmaz, maç sonunda tampondan kesilir.
        let in_open_match = self.open_match.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|r| r.game == event.game);
        if settings.match_capture(&event.game) != "normal" && api_source(&event.source) && in_open_match {
            self.settle(entry, "match", "Maç bitince kesilir");
            self.match_events.lock().unwrap_or_else(|e| e.into_inner()).push((at, event.kind.clone(), event.title.clone()));
            self.add_highlight();
            return None;
        }
        let (before, after) = if event.source == "manual" {
            (event.seconds.max(5), 0)
        } else {
            let id = if event.subkind.is_empty() { event.kind.as_str() } else { event.subkind.as_str() };
            let (pre, post) = settings.event_timing(&event.game, id);
            (pre.max(3), post.min(60))
        };
        if event.source != "manual" {
            *self.auto_open.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now() + Duration::from_secs(after as u64));
        }
        // Klip penceresi açıldıktan sonra: aynı anda gelen ikinci olay bekleme süresine takılmasın.
        self.mark_clipped(&event.kind);
        match self.save_labeled(at, before, after, event.title, event.kind, event.detail) {
            Ok(clip) => {
                self.settle(entry, "clip", "");
                self.add_highlight();
                Some(clip)
            }
            Err(error) => {
                self.settle(entry, "failed", &error);
                None
            }
        }
    }

    pub fn mark_moment(&self, kind: String) -> Result<Option<Clip>, String> {
        let label = match kind.as_str() {
            "kill" => "öldürme",
            "death" => "ölüm",
            "assist" => "asist",
            "ace" => "ace",
            "clutch" => "clutch",
            _ => return Err("Bilinmeyen an.".into()),
        };
        let (mut kills, mut deaths, mut assists, headshots, game, map) = {
            let open = self.open_match.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(record) = open.as_ref() {
                (
                    record.kills,
                    record.deaths,
                    record.assists,
                    record.headshots,
                    record.game.clone(),
                    record.map.clone(),
                )
            } else {
                let live = self.live.lock().unwrap_or_else(|e| e.into_inner());
                let game = if !live.score.game.is_empty() {
                    live.score.game.clone()
                } else if !live.game.is_empty() {
                    live.game.clone()
                } else {
                    "Oyun".into()
                };
                (
                    live.score.kills,
                    live.score.deaths,
                    live.score.assists,
                    live.score.headshots,
                    game,
                    live.score.map.clone(),
                )
            }
        };
        match kind.as_str() {
            "kill" => kills += 1,
            "death" => deaths += 1,
            "assist" => assists += 1,
            _ => {}
        }
        let seconds = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clip_seconds;
        if self.worker.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
            return Ok(self.ingest(GameEvent { subkind: String::new(),
                game,
                map,
                kind,
                title: format!("İşaret · {label}"),
                detail: label.into(),
                seconds,
                kills,
                deaths,
                assists,
                headshots,
                in_match: true,
                source: "manual".into(),
                hwnd: 0,
                stats: None,

                ..Default::default()
            }));
        }
        self.start_replay()?;
        let _ = (game, map, kills, deaths, assists, headshots, seconds);
        Err("Anlık tekrar şimdi açıldı. Birkaç saniye sonra tekrar dene.".into())
    }

    /// Ekran algılama gibi yalnızca "öldürme" bildiren kaynaklarda arka arkaya öldürmeleri sayar ve
    /// oyunun kataloğundaki çoklu öldürme olayına çevirir (2K, 3K, Double Kill…).
    fn apply_streak(&self, event: &mut GameEvent) {
        if event.kind != "kill" || !(event.subkind.is_empty() || event.subkind == "kill") {
            return;
        }
        let Some(def) = crate::auto_events::game(&event.game) else { return };
        if def.streak_window == 0 {
            return;
        }
        let at = event.when();
        let mut map = self.kill_streak.lock().unwrap_or_else(|e| e.into_inner());
        let entry = map.entry(def.game.to_string()).or_insert((at, 0));
        if at.duration_since(entry.0).unwrap_or_default() > Duration::from_secs(def.streak_window as u64) {
            entry.1 = 0;
        }
        entry.0 = entry.0.max(at);
        entry.1 += 1;
        if let Some(id) = crate::auto_events::streak_id(&event.game, entry.1) {
            event.subkind = id.to_string();
            if let Some(e) = crate::auto_events::event(&event.game, id) {
                event.title = format!("{} - {}", e.label, def.game);
                if e.kind == "ace" {
                    event.kind = "ace".into();
                }
            }
        }
    }

    /// Son olaylar (en yeni önce): ayarlardaki canlı gösterge için.
    pub fn event_log(&self) -> serde_json::Value {
        serde_json::json!(*self.event_log.lock().unwrap_or_else(|e| e.into_inner()))
    }

    /// Olayı günlüğe "kaydediliyor" olarak ekler; sonucu `settle` yazar. Nabız günlüğe girmez.
    fn log_event(&self, event: &GameEvent) -> Option<u64> {
        if event.kind == "heartbeat" {
            return None;
        }
        let mut log = self.event_log.lock().unwrap_or_else(|e| e.into_inner());
        let id = log.first().map_or(1, |e| e.id + 1);
        let entry = LoggedEvent {
            id,
            at: Local::now().format("%H:%M:%S").to_string(),
            game: event.game.clone(),
            event: if event.subkind.is_empty() { event.kind.clone() } else { event.subkind.clone() },
            source: event.source.clone(),
            result: "saving",
            note: String::new(),
        };
        log.insert(0, entry);
        log.truncate(20);
        Some(id)
    }

    fn settle(&self, entry: Option<u64>, result: &'static str, note: &str) {
        let mut log = self.event_log.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(line) = log.iter_mut().find(|e| Some(e.id) == entry) {
            line.result = result;
            line.note = note.into();
        }
    }

    /// Olay klip üretir mi? Üretmezse nedeni.
    fn clip_allowed(&self, settings: &UserSettings, event: &GameEvent) -> Result<(), &'static str> {
        if event.kind == "heartbeat" || event.kind == "status" {
            return Err("Oyun olayı değil");
        }
        if settings.muted_games.iter().any(|name| name.eq_ignore_ascii_case(&event.game)) {
            return Err("Bu oyunu susturdun");
        }
        if event.source == "manual" {
            return Ok(());
        }
        if settings.capture_off(&event.game) {
            return Err("Bu oyunun kaydı kapalı");
        }
        if !settings.event_enabled_sub(&event.game, &event.kind, &event.subkind) {
            return Err("Bu olay kapalı");
        }
        if event.kind == "ace" || event.kind == "clutch" {
            return Ok(());
        }
        // Açık otomatik klip varsa olay ona eklenir; bekleme süresi uygulanmaz.
        if self.auto_open.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|until| Instant::now() < until) {
            return Ok(());
        }
        if self.clipped_within(&event.kind, 8) {
            return Err("Az önce aynı olaydan klip alındı");
        }
        Ok(())
    }

    fn clipped_within(&self, kind: &str, seconds: u64) -> bool {
        self.last_clip.lock().unwrap_or_else(|e| e.into_inner()).get(kind).is_some_and(|t| t.elapsed() < Duration::from_secs(seconds))
    }

    fn mark_clipped(&self, kind: &str) {
        self.last_clip.lock().unwrap_or_else(|e| e.into_inner()).insert(kind.to_string(), Instant::now());
    }

    #[allow(clippy::too_many_arguments)]
    fn save_labeled(&self, requested: SystemTime, before: u32, after: u32, title: String, event_type: String, detail: String) -> Result<Clip, String> {
        self.paused.store(false, Ordering::Relaxed);
        self.replay_wanted.store(true, Ordering::Relaxed);
        if self.ensure_worker() {
            return Err("Anlık tekrar şimdi açıldı. Birkaç saniye sonra tekrar klip al.".into());
        }
        let buffer = self.settings.lock().unwrap_or_else(|e| e.into_inner()).buffer_seconds.max(15);
        let before = before.clamp(3, buffer);
        let (reply_tx, reply_rx) = mpsc::channel();
        self.send(Cmd::Save(SaveRequest {
            before,
            after,
            title,
            event_type,
            detail,
            requested,
            reply: reply_tx,
        }))?;
        let mut clip = reply_rx
            // Sonraki olaylar bu klibi MERGE_LIMIT saniyeye kadar uzatabilir.
            .recv_timeout(Duration::from_secs(after as u64 + 40 + if after > 0 { MERGE_LIMIT } else { 0 }))
            .map_err(|_| "Klip kaydı zaman aşımına uğradı.".to_string())??;
        // Klip penceresine düşen oyun olayları zaman çizgisinde işaret olur.
        let start = requested - Duration::from_secs(before as u64);
        let length = if clip.duration_secs > 0.0 { clip.duration_secs } else { (before + after) as f64 };
        clip.markers = self
            .recent_events
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter_map(|(at, kind, label)| {
                let offset = at.duration_since(start).ok()?.as_secs_f64();
                (offset <= length).then(|| Marker { seconds: offset, kind: kind.clone(), label: label.clone() })
            })
            .collect();
        Ok(self.push_clip(clip))
    }

    /// Etiketleme kutusu için öneriler: Steam arkadaşları + daha önce kullanılan kişi/etiket/albümler.
    pub fn tag_catalog(&self) -> serde_json::Value {
        let clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let mut people: Vec<String> = Vec::new();
        let mut tags: Vec<String> = Vec::new();
        let mut albums: Vec<String> = Vec::new();
        for clip in clips.iter() {
            for name in clip.people.iter().chain(clip.people_suggested.iter().map(|p| &p.name)) {
                if !people.iter().any(|n| n.eq_ignore_ascii_case(name)) {
                    people.push(name.clone());
                }
            }
            for tag in &clip.hashtags {
                if !tags.contains(tag) {
                    tags.push(tag.clone());
                }
            }
            for album in &clip.albums {
                if !albums.contains(album) {
                    albums.push(album.clone());
                }
            }
        }
        serde_json::json!({
            "me": crate::people::own_names(),
            "friends": crate::people::friend_names(),
            "people": people,
            "hashtags": tags,
            "albums": albums,
        })
    }

    /// Zaman çizgisi için film şeridi (tek satır küçük kareler), klibin yanında önbelleğe alınır.
    pub fn film_reel(&self, id: &str) -> Result<String, String> {
        let clip = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|clip| clip.id == id)
            .cloned()
            .ok_or("Kayıt bulunamadı.")?;
        let video = PathBuf::from(&clip.path);
        let reel = video.with_extension("reel.jpg");
        if reel.exists() {
            return Ok(reel.to_string_lossy().to_string());
        }
        let duration = if clip.duration_secs > 0.0 { clip.duration_secs } else { capture::probe_duration(&video).unwrap_or(10.0) };
        let frames = 16;
        let rate = (frames as f64 / duration.max(1.0)).max(0.01);
        let status = hidden_command("ffmpeg")
            .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
            .arg(&video)
            .args([
                "-vf",
                &format!("fps={rate:.4},scale=192:-2,tile={frames}x1"),
                "-frames:v",
                "1",
                "-q:v",
                "5",
                "-update",
                "1",
            ])
            .arg(&reel)
            .tool_status(LONG)
            .map_err(|e| e.to_string())?;
        if status.success() && reel.exists() {
            Ok(reel.to_string_lossy().to_string())
        } else {
            Err("Film şeridi oluşturulamadı.".into())
        }
    }

    pub fn storage_info(&self) -> serde_json::Value {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let mut bytes = 0u64;
        for dir in ["clips", "shots"] {
            if let Ok(entries) = fs::read_dir(PathBuf::from(&settings.output_dir).join(dir)) {
                bytes += entries.flatten().filter_map(|e| e.metadata().ok()).map(|m| m.len()).sum::<u64>();
            }
        }
        let limit = if settings.cleanup_enabled { settings.cleanup_gb as u64 * 1024 * 1024 * 1024 } else { 0 };
        let free = crate::devices::free_bytes(&PathBuf::from(&settings.output_dir)).unwrap_or(0);
        serde_json::json!({ "bytes": bytes, "limitBytes": limit, "freeBytes": free, "minFreeBytes": settings.min_free_gb as u64 * 1_000_000_000 })
    }
}

/// Kayıt hattının açılışta okuduğu ayarlar: biri değişince hat yeniden kurulur. Hat (capture.rs,
/// audio_mix.rs) yeni bir ayar okumaya başlarsa buraya da eklenmeli, yoksa değişiklik uygulama
/// yeniden açılana kadar etki etmez.
fn capture_key(s: &UserSettings) -> String {
    let apps: Vec<String> = s.audio_apps.iter().map(|a| format!("{}={}", a.exe, a.volume)).collect();
    [
        profile_key(s),
        // Görüntü
        format!("{}|{}|{}|{}|{}|{}|{}", s.fps, s.bitrate_mbps, s.quality_cq(), s.encoder, s.use_av1, s.resolution, s.aspect_mode),
        format!("{}|{}|{}|{}|{}|{}", s.capture_cursor, s.watermark, s.watermark_position, s.monitor_index, s.gpu_index, s.hdr_tonemap),
        format!("{}|{}|{}", s.force_window_capture, s.advanced_window, s.buffer_seconds),
        // Ses kaynakları ve seviyeleri
        format!("{}|{}|{}|{}|{}|{}|{}", s.audio_game, s.audio_desktop, s.audio_discord, s.audio_mic, s.audio_separate, s.audio_mode, apps.join(",")),
        format!("{}|{}|{}|{}", s.game_volume, s.desktop_volume, s.discord_volume, s.mic_volume),
        format!("{}|{}|{}|{}|{}", s.mic_device, s.push_to_talk, s.ptt_hotkey, s.noise_suppression, s.mono_mic),
        // Mikrofon/oyun sesi algılayıcıları (sesli klip, sesli komut, ses vurguları)
        format!("{}|{}|{}|{}|{}|{}", s.voice_clipping, s.voice_threshold, s.voice_command, s.voice_phrase, s.auto_highlight, s.auto_capture_events),
        // Kamera
        format!("{}|{}|{}|{}|{}|{}", s.webcam_mode, s.webcam_device, s.webcam_x, s.webcam_y, s.webcam_size, s.webcam_radius),
        // Giriş kaplaması (klavye/fare/oyun kumandası)
        format!(
            "{}|{}|{}|{}|{}|{}|{}|{}|{}|{}",
            s.overlay_inputs, s.overlay_keyboard, s.overlay_mouse, s.overlay_pad, s.overlay_key_x, s.overlay_key_y,
            s.overlay_mouse_x, s.overlay_mouse_y, s.overlay_pad_x, s.overlay_pad_y
        ),
        s.mouse_overlay_model.clone(),
    ]
    .join("#")
}

/// Oyun ayarlarının kayıt hattını etkileyen alanları (çözünürlük, FPS, bit hızı, ses kaynakları, olaylar).
fn profile_key(s: &UserSettings) -> String {
    s.game_profiles
        .iter()
        .map(|p| {
            format!(
                "{}:{}:{}:{}:{:?}{:?}{:?}{:?}:{}",
                p.game, p.resolution, p.fps, p.bitrate_mbps, p.audio_game, p.audio_desktop, p.audio_discord, p.audio_mic,
                p.events.join("+")
            )
        })
        .collect::<Vec<_>>()
        .join(",")
}

/// Kaydı kütüphaneye ekler: küçük resim, süre, ses/kopyalama/eşitleme ve kalıcı liste.
fn store_clip(settings: &Mutex<UserSettings>, clips: &Mutex<Vec<Clip>>, root: &Path, mut clip: Clip) -> Clip {
    if clip.kind != "screenshot" {
        let path = Path::new(&clip.path);
        if clip.thumbnail_path.is_empty() {
            if let Some(thumb) = capture::thumbnail(path) {
                clip.thumbnail_path = thumb.to_string_lossy().to_string();
            }
        }
        if clip.duration_secs <= 0.0 {
            clip.duration_secs = capture::probe_duration(path).unwrap_or(0.0);
        }
    }
    clip.size_bytes = fs::metadata(&clip.path).map(|m| m.len()).unwrap_or(0);
    clip.fingerprint = relink::fingerprint(Path::new(&clip.path)).unwrap_or_default();
    let settings = settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if matches!(clip.kind.as_str(), "clip" | "session" | "screenshot") {
        let (map, tags) = crate::people::match_tags(&clip.game);
        if clip.map.is_empty() {
            clip.map = map;
        }
        for tag in tags {
            if !clip.hashtags.contains(&tag) {
                clip.hashtags.push(tag);
            }
        }
        if clip.people_suggested.is_empty() {
            clip.people_suggested = crate::people::suggest(
                &clip.game,
                crate::people::unix_of(&clip.created_at),
                &crate::cloud::secret_or(crate::cloud::STEAM_API_KEY, &settings.steam_api_key),
                true,
            );
        }
        if settings.auto_tag_friends && !clip.people_edited {
            auto_tag(&mut clip);
        }
    }
    after_save(&settings, &clip);
    let mut list = clips.lock().unwrap_or_else(|e| e.into_inner());
    list.insert(0, clip.clone());
    save_clips(root, &list);
    clip
}

/// Önerilen kişilerden Steam arkadaşı olanları etiketler.
fn auto_tag(clip: &mut Clip) {
    for person in &clip.people_suggested {
        if person.friend && !clip.people.iter().any(|n| n.eq_ignore_ascii_case(&person.name)) {
            clip.people.push(person.name.clone());
        }
    }
}

fn clean_list(items: Vec<String>, tag: bool) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for item in items {
        let mut value = item.trim().trim_start_matches('#').trim().to_string();
        if tag {
            value = value.to_lowercase().split_whitespace().collect::<Vec<_>>().join("");
        }
        if !value.is_empty() && !out.iter().any(|v| v.eq_ignore_ascii_case(&value)) {
            out.push(value.chars().take(48).collect());
        }
    }
    out
}

fn after_save(settings: &UserSettings, clip: &Clip) {
    // Masaüstü bildirimleri kapalıysa bildirim sesi de çalmaz (kullanıcı bildirimi kapatınca ses de beklemiyor).
    if settings.allow_sounds && settings.notify_on_clip && !settings.streamer_mode && sound_for(settings, clip) {
        beep();
    }
    if settings.copy_on_save {
        copy_text(&clip.path);
    }
    if !settings.sync_dir.trim().is_empty() {
        let dest_dir = PathBuf::from(&settings.sync_dir);
        let _ = fs::create_dir_all(&dest_dir);
        if let Some(dest) = Path::new(&clip.path).file_name().map(|name| dest_dir.join(name)) {
            let _ = fs::copy(&clip.path, dest);
        }
    }
}

/// ffmpeg `atempo` tek adımda 0.5-2 arası çalışır; 0.25x gibi hızlar zincirlenir (0.5 × 0.5).
/// Düzenleme sınırlarını denetler; (hız, yakınlaştırma) desteklenen aralıkta döner.
fn edit_values(start: f64, end: f64, speed: f64, zoom: f64) -> Result<(f64, f64), String> {
    if [start, end, speed, zoom].iter().any(|v| !v.is_finite()) || start < 0.0 {
        return Err("Düzenleme değerleri geçersiz.".into());
    }
    if end <= start {
        return Err("Bitiş, başlangıçtan sonra olmalı.".into());
    }
    Ok((if speed <= 0.0 { 1.0 } else { speed.clamp(0.25, 1.0) }, zoom.clamp(1.0, 2.0)))
}

/// Yazının, kırpılıp yavaşlatılmış klipteki başı ve sonu.
fn caption_times(caption: &Caption, start: f64, speed: f64) -> (f64, f64) {
    let from = (caption.start - start).max(0.0);
    (from / speed, (caption.end - start).max(from) / speed)
}

fn atempo_chain(speed: f64) -> String {
    let mut left = speed.clamp(0.0625, 16.0);
    let mut steps = Vec::new();
    while left < 0.5 {
        steps.push("atempo=0.5".to_string());
        left /= 0.5;
    }
    while left > 2.0 {
        steps.push("atempo=2.0".to_string());
        left /= 2.0;
    }
    steps.push(format!("atempo={left:.4}"));
    steps.join(",")
}

#[cfg(test)]
mod atempo_tests {
    #[test]
    fn chains_slow_and_fast_speeds() {
        assert_eq!(super::atempo_chain(0.25), "atempo=0.5,atempo=0.5000");
        assert_eq!(super::atempo_chain(1.5), "atempo=1.5000");
        assert_eq!(super::atempo_chain(4.0), "atempo=2.0,atempo=2.0000");
    }
}

#[cfg(test)]
mod live_tests {
    use super::*;

    impl Engine {
        pub(super) fn for_test(settings: UserSettings) -> Self {
            let root = PathBuf::from(&settings.output_dir);
            let _ = fs::create_dir_all(root.join("clips"));
            Self {
                settings: Arc::new(Mutex::new(settings)),
                clips: Arc::new(Mutex::new(Vec::new())),
                live: Arc::new(Mutex::new(LiveState::default())),
                preferred: Arc::new(Mutex::new(0)),
                worker: Mutex::new(None),
                matches: Arc::new(Mutex::new(Vec::new())),
                gsi: Mutex::new(String::new()),
                open_match: Mutex::new(None),
                last_clip: Mutex::new(HashMap::new()),
            kill_streak: Mutex::new(HashMap::new()),
            event_log: Mutex::new(Vec::new()),
            auto_open: Mutex::new(None),
                replay_wanted: AtomicBool::new(false),
                paused: AtomicBool::new(false),
            recent_events: Mutex::new(VecDeque::new()),
            manual_hwnd: Mutex::new(0),
                match_events: Mutex::new(Vec::new()),
                match_jobs: Mutex::new(Vec::new()),
            summaries: Mutex::new(Vec::new()),
                missing: Mutex::new(Vec::new()),
                library_sync: Mutex::new(library::SyncState::default()),
            }
        }
    }

    /// Var olan bir ada yeniden adlandırma diğer klibin dosyasını ezmez; yeni ad sonek alır.
    #[test]
    fn rename_to_taken_name_keeps_both_files() {
        let root = std::env::temp_dir().join(format!("axt-rename-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let mut settings = UserSettings::default();
        settings.output_dir = root.to_string_lossy().to_string();
        let engine = Engine::for_test(settings);
        let dir = root.join("clips");
        for (id, bytes) in [("ilk", "birinci"), ("ace", "ikinci")] {
            let path = dir.join(format!("{id}.mp4"));
            fs::write(&path, bytes).unwrap();
            engine.clips.lock().unwrap().push(Clip { id: id.into(), path: path.to_string_lossy().to_string(), ..Default::default() });
        }
        let renamed = engine.rename_clip("ilk", "ace".into()).unwrap();
        assert_eq!(fs::read_to_string(dir.join("ace.mp4")).unwrap(), "ikinci", "diğer klibin dosyası ezilmemeli");
        assert_eq!(fs::read_to_string(&renamed.path).unwrap(), "birinci");
        assert!(renamed.path.ends_with("ace-2.mp4"), "{}", renamed.path);
        let _ = fs::remove_dir_all(&root);
    }

    /// Klasörden silinen dosyanın kaydı düşer, yeniden adlandırılan bağlanır, klasörü olmayan kalır.
    #[test]
    fn deleted_files_leave_the_library() {
        let root = std::env::temp_dir().join(format!("axt-sync-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let mut settings = UserSettings::default();
        settings.output_dir = root.to_string_lossy().to_string();
        let engine = Engine::for_test(settings);
        let dir = root.join("clips");
        let add = |name: &str, bytes: usize, at: &Path| {
            let path = at.join(name);
            let _ = fs::write(&path, vec![name.len() as u8; bytes]);
            let thumb = path.with_extension("jpg");
            let _ = fs::write(&thumb, b"jpg");
            let clip = Clip {
                id: name.into(),
                path: path.to_string_lossy().to_string(),
                thumbnail_path: thumb.to_string_lossy().to_string(),
                kind: "clip".into(),
                size_bytes: bytes as u64,
                fingerprint: relink::fingerprint(&path).unwrap_or_default(),
                ..Default::default()
            };
            engine.clips.lock().unwrap().push(clip);
        };
        add("kalan.mp4", 2000, &dir);
        add("silinen.mp4", 3000, &dir);
        add("adi-degisen.mp4", 4000, &dir);
        add("baska-diskte.mp4", 5000, &root.join("takili-olmayan"));
        engine.sync_library(false);
        assert_eq!(engine.clips.lock().unwrap().len(), 4);
        assert!(!engine.sync_library(false), "klasör değişmediyse değişiklik yok");

        fs::remove_file(dir.join("silinen.mp4")).unwrap();
        fs::rename(dir.join("adi-degisen.mp4"), dir.join("yeni-ad.mp4")).unwrap();
        engine.force_full_sync();
        engine.sync_library(false);
        assert_eq!(engine.clips.lock().unwrap().len(), 4, "ilk turda yalnızca şüpheli sayılır");
        assert!(engine.sync_library(false));
        let clips = engine.clips.lock().unwrap().clone();
        let ids: Vec<&str> = clips.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, ["kalan.mp4", "adi-degisen.mp4", "baska-diskte.mp4"]);
        assert!(clips[1].path.ends_with("yeni-ad.mp4"), "yeniden adlandırılan dosya bağlanmalı");
        assert!(!dir.join("silinen.jpg").exists(), "silinen klibin küçük resmi de gitmeli");
        assert_eq!(engine.snapshot().missing, ["baska-diskte.mp4"], "klasörü olmayan kayıt korunur");
        assert!(root.join("clips.json").exists());

        // Açılış turu beklemeden kaldırır.
        fs::remove_file(dir.join("kalan.mp4")).unwrap();
        assert!(engine.sync_library(true));
        assert_eq!(engine.clips.lock().unwrap().len(), 2);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn edit_values_stay_in_range() {
        assert_eq!(edit_values(1.0, 3.0, 0.5, 1.5), Ok((0.5, 1.5)));
        assert_eq!(edit_values(1.0, 3.0, 0.0, 0.0), Ok((1.0, 1.0)));
        assert_eq!(edit_values(1.0, 3.0, 9.0, 9.0), Ok((1.0, 2.0)));
        for (start, end, speed, zoom) in [(3.0, 3.0, 1.0, 1.0), (-1.0, 3.0, 1.0, 1.0), (f64::NAN, 3.0, 1.0, 1.0), (1.0, f64::INFINITY, 1.0, 1.0), (1.0, 3.0, f64::NAN, 1.0), (1.0, 3.0, 1.0, f64::NAN)] {
            assert!(edit_values(start, end, speed, zoom).is_err(), "{start} {end} {speed} {zoom}");
        }
    }

    /// Yavaşlatılan klipte yazı, konuşmayla aynı oranda uzar.
    #[test]
    fn caption_times_follow_the_speed() {
        let caption = Caption { start: 12.0, end: 13.0, text: "a".into() };
        assert_eq!(caption_times(&caption, 10.0, 1.0), (2.0, 3.0));
        assert_eq!(caption_times(&caption, 10.0, 0.5), (4.0, 6.0));
        assert_eq!(caption_times(&caption, 12.5, 0.5), (0.0, 1.0));
    }

    /// Oturum kaydederken çöken uygulamanın segmentleri bir sonraki açılışta tek dosyaya döner.
    #[test]
    fn crashed_session_is_recovered_from_segments() {
        let root = std::env::temp_dir().join(format!("axt-recover-{}", new_id()));
        let dir = root.join("buffer");
        fs::create_dir_all(&dir).unwrap();
        fs::create_dir_all(root.join("clips")).unwrap();
        for index in 1..=3 {
            let status = hidden_command("ffmpeg")
                .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-t", "2", "-pix_fmt", "yuv420p"])
                .args(crate::ffmpeg::h264_cpu(20, "veryfast"))
                .arg(dir.join(format!("g0001_{index:06}.mkv")))
                .status()
                .unwrap();
            assert!(status.success());
        }
        let state = SessionState { start: (1, 1), started: Instant::now(), bookmarks: vec![Bookmark { label: "Ölüm".into(), seconds: 1.0, kind: "death".into() }] };
        write_session_marker(&dir, &state, "Counter-Strike 2");
        let mut user = UserSettings::default();
        user.output_dir = root.to_string_lossy().to_string();
        let settings = Mutex::new(user);
        let clips = Mutex::new(Vec::new());
        let clip = recover_session(&dir, &settings, &clips, &root).expect("kurtarılmalı");
        assert_eq!(clip.title, "Counter-Strike 2 oturum (kurtarıldı)");
        assert!(clip.duration_secs > 5.0, "süre {}", clip.duration_secs);
        assert_eq!(clip.markers.len(), 1);
        assert_eq!(clip.markers[0].kind, "death");
        assert!(!session_marker(&dir).exists());
        // İz silindiği için ikinci açılış bir şey kurtarmaz.
        assert!(recover_session(&dir, &settings, &clips, &root).is_none());
        let _ = fs::remove_dir_all(&root);
    }

    /// Kayıt hattının açılışta okuduğu ayarlar değişince hat yeniden kurulmalı; yoksa ayar
    /// uygulama yeniden açılana kadar etki etmez.
    /// Gerçek CS2 replays klasörü (AXT_DEMO_ATTACH=1): de_nuke maç kaydı kendi K/D/A'sıyla demoya bağlanır.
    #[test]
    fn match_gets_its_demo_from_replays_folder() {
        if std::env::var("AXT_DEMO_ATTACH").is_err() || crate::demo::replay_dirs().is_empty() {
            return;
        }
        let root = std::env::temp_dir().join(format!("axt-demo-attach-{}", new_id()));
        let mut user = UserSettings::default();
        user.output_dir = root.to_string_lossy().to_string();
        let engine = Engine::for_test(user);
        let record = |id: &str, k, d, a| MatchRecord {
            id: id.into(),
            game: "Counter-Strike 2".into(),
            map: "de_nuke".into(),
            started_at: Local::now().to_rfc3339(),
            ended_at: Local::now().to_rfc3339(),
            kills: k, deaths: d, assists: a, headshots: 0, aces: 0, clutches: 0, highlights: 0,
            source: "cs2-gsi".into(),
            stats: Default::default(),
            events: Vec::new(),
            demo: None,
        };
        engine.store_match(record("m-nuke", 20, 17, 7));
        engine.store_match(record("m-baska", 3, 9, 1));
        assert_eq!(engine.attach_demos(), ["m-nuke"]);
        let matches = engine.snapshot().matches;
        let nuke = matches.iter().find(|m| m.id == "m-nuke").unwrap().demo.as_ref().expect("demo bağlanmalı");
        assert_eq!((nuke.t_score + nuke.ct_score, nuke.players.len()), (24, 10));
        let me = nuke.players.iter().find(|p| p.steam_id == nuke.me).expect("kendi oyuncun işaretlenmeli");
        assert_eq!((me.kills, me.deaths, me.assists), (20, 17, 7));
        assert!(matches.iter().find(|m| m.id == "m-baska").unwrap().demo.is_none());
        // İkinci tarama önbellekten gelir ve yeni bir şey bağlamaz.
        assert!(engine.attach_demos().is_empty());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn pipeline_settings_trigger_restart() {
        let base = UserSettings::default();
        let changes: Vec<(&str, Box<dyn Fn(&mut UserSettings)>)> = vec![
            ("oyun sesi", Box::new(|s| s.game_volume += 10)),
            ("mikrofon seviyesi", Box::new(|s| s.mic_volume += 10)),
            ("uygulama sesleri", Box::new(|s| s.audio_apps.push(crate::models::AppVolume { exe: "a.exe".into(), volume: 50 }))),
            ("gürültü azaltma", Box::new(|s| s.noise_suppression = !s.noise_suppression)),
            ("GPU", Box::new(|s| s.gpu_index = 1)),
            ("HDR", Box::new(|s| s.hdr_tonemap = !s.hdr_tonemap)),
            ("kamera", Box::new(|s| s.webcam_size += 5)),
            ("sesli komut", Box::new(|s| s.voice_command = !s.voice_command)),
            ("sesli klip eşiği", Box::new(|s| s.voice_threshold += 5)),
            ("klavye kaplaması", Box::new(|s| s.overlay_key_x += 5)),
            ("fare tasarımı", Box::new(|s| s.mouse_overlay_model = "classic".into())),
        ];
        for (name, edit) in changes {
            let mut next = base.clone();
            edit(&mut next);
            assert_ne!(capture_key(&base), capture_key(&next), "{name} değişince hat yeniden kurulmalı");
        }
        // Hattı ilgilendirmeyen ayar yeniden kurdurmamalı (tampon boşa sıfırlanmasın).
        let mut next = base.clone();
        next.clip_hotkey = "Alt+F12".into();
        assert_eq!(capture_key(&base), capture_key(&next));
    }

    #[test]
    fn match_events_group_into_highlights() {
        let t0 = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
        let at = |s: u64, kind: &str| (t0 + Duration::from_secs(s), kind.to_string(), format!("{kind} {s}"));
        // 0-8 sn arası üç kill tek klip; 60. sn'deki asist ayrı klip.
        let events = vec![at(8, "kill"), at(0, "kill"), at(4, "kill"), at(60, "assist")];
        let groups = group_events(&events, Duration::from_secs(15));
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].len(), 3);
        assert_eq!(group_title(&groups[0], "de_mirage"), ("kill".to_string(), "3K - Mirage".to_string()));
        assert_eq!(group_title(&groups[1], "de_mirage"), ("assist".to_string(), "assist 60".to_string()));
    }

    fn event(game: &str, kind: &str, source: &str) -> GameEvent {
        GameEvent { subkind: String::new(),
            game: game.into(),
            map: String::new(),
            kind: kind.into(),
            title: String::new(),
            detail: String::new(),
            seconds: 0,
            kills: 0,
            deaths: 0,
            assists: 0,
            headshots: 0,
            in_match: true,
            source: source.into(),
            hwnd: 0,
            stats: None,

            ..Default::default()
        }
    }

    /// Gelen istekleri toplayan sahte kayıt döngüsü.
    fn fake_worker(engine: &Engine, mode: &str) -> Arc<Mutex<Vec<Cmd>>> {
        let (tx, rx) = mpsc::channel();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&seen);
        let handle = thread::spawn(move || {
            for cmd in rx {
                if let Cmd::Save(request) = &cmd {
                    let _ = request.reply.send(Err("deneme".into()));
                }
                log.lock().unwrap().push(cmd);
            }
        });
        *engine.worker.lock().unwrap() = Some(Worker { tx, handle });
        engine.live.lock().unwrap().mode = mode.into();
        seen
    }

    /// Ekran algılama olayı geç fark eder; klip ve yer imi olayın yaşandığı ana göre alınır.
    #[test]
    fn late_events_keep_their_own_time() {
        let engine = Engine::for_test(UserSettings::default());
        let seen = fake_worker(&engine, "session");
        let at = SystemTime::now() - Duration::from_secs(4);
        engine.ingest(GameEvent { at: Some(at), title: "Öldürme".into(), ..event("VALORANT", "kill", "ekran") });
        thread::sleep(Duration::from_millis(100));
        let times: Vec<(&str, SystemTime)> = seen.lock().unwrap().iter().filter_map(|cmd| match cmd {
            Cmd::Save(request) => Some(("klip", request.requested)),
            Cmd::Bookmark { at, .. } => Some(("yer imi", *at)),
            _ => None,
        }).collect();
        assert_eq!(times, [("yer imi", at), ("klip", at)]);
    }

    /// Emin olunmayan olay sayaçlara ve kliplere karışmaz; oturumda "olası" yer imi olur.
    #[test]
    fn unsure_event_only_leaves_a_bookmark() {
        for (mode, marks) in [("session", 1), ("replay", 0)] {
            let engine = Engine::for_test(UserSettings::default());
            let seen = fake_worker(&engine, mode);
            engine.ingest(GameEvent { unsure: true, title: "Öldürme".into(), ..event("VALORANT", "kill", "ekran") });
            thread::sleep(Duration::from_millis(100));
            let seen = seen.lock().unwrap();
            assert!(seen.iter().all(|cmd| matches!(cmd, Cmd::Bookmark { label, .. } if label == "Olası: Öldürme")), "klip alınmamalı");
            assert_eq!(seen.len(), marks);
            assert!(engine.kill_streak.lock().unwrap().is_empty() && engine.open_match.lock().unwrap().is_none());
        }
    }

    /// Günlük, olayın klip olup olmadığını ve olmadıysa nedenini söyler.
    #[test]
    fn event_log_says_why_there_is_no_clip() {
        let last = |engine: &Engine| {
            let log = engine.event_log();
            (log[0]["result"].as_str().unwrap_or("").to_string(), log[0]["note"].as_str().unwrap_or("").to_string())
        };
        let kill = || GameEvent { title: "Öldürme".into(), ..event("VALORANT", "kill", "ekran") };
        let quiet = UserSettings { auto_buffer: false, ..Default::default() };

        let engine = Engine::for_test(quiet.clone());
        engine.ingest(kill());
        assert_eq!(last(&engine), ("skipped".into(), "Kayıt çalışmıyordu".into()), "kayıt yokken klip alındı denmez");

        let engine = Engine::for_test(UserSettings { auto_kill: false, ..quiet.clone() });
        engine.ingest(kill());
        assert_eq!(last(&engine), ("skipped".into(), "Bu olay kapalı".into()));

        let engine = Engine::for_test(quiet.clone());
        let _seen = fake_worker(&engine, "replay");
        engine.ingest(kill());
        assert_eq!(last(&engine), ("failed".into(), "deneme".into()), "kaydedilemeyen klip alınmış görünmez");
        engine.ingest(GameEvent { title: "Ses".into(), ..event("VALORANT", "highlight", "ses-oyun") });
        assert_eq!(last(&engine).0, "marked");
        engine.ingest(GameEvent { unsure: true, title: "Öldürme".into(), ..event("VALORANT", "kill", "ekran") });
        assert_eq!(last(&engine).0, "marked");
    }

    /// Kodlayıcı yokken klip "sıkıştırıldı" sayılmaz; yoksa donanım gelince de hiç sıkıştırılmaz.
    #[test]
    fn clip_is_not_marked_compressed_without_an_encoder() {
        let engine = Engine::for_test(UserSettings::default());
        let clip = Clip { id: "k1".into(), kind: "clip".into(), path: "yok.mp4".into(), ..Default::default() };
        engine.clips.lock().unwrap().push(clip);
        let compressed = || engine.clips.lock().unwrap()[0].compressed;
        assert_eq!(engine.compress_with("k1", None).unwrap_err(), crate::compress::NO_ENCODER);
        assert!(!compressed());
        // Kodlayıcı varken okunamayan dosya işaretlenir: her gece yeniden denenmesin.
        assert!(engine.compress_with("k1", Some(("hevc", Vec::new()))).is_err());
        assert!(compressed());
    }

    /// İptal edilen iş yarım dosya bırakmaz; kliplere ve "sıkıştırıldı" işaretine dokunmaz.
    #[test]
    fn cancelled_job_leaves_nothing_behind() {
        let dir = std::env::temp_dir().join(format!("axt-iptal-{}", uuid::Uuid::new_v4()));
        let engine = Engine::for_test(UserSettings { output_dir: dir.to_string_lossy().to_string(), ..Default::default() });
        fs::create_dir_all(dir.join("clips")).unwrap();
        let path = dir.join("clips").join("k1.mp4");
        let made = hidden_command("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:d=4"])
            .args(crate::ffmpeg::h264_cpu(12, "ultrafast"))
            .arg(&path)
            .status()
            .unwrap();
        assert!(made.success());
        let clip = Clip { id: "k1".into(), kind: "clip".into(), title: "k1".into(), duration_secs: 4.0, path: path.to_string_lossy().to_string(), ..Default::default() };
        engine.clips.lock().unwrap().push(clip.clone());
        let slow = crate::ffmpeg::h264_cpu(10, "veryslow");
        let works: [(&str, Box<dyn Fn() -> Result<(), String>>); 5] = [
            ("sıkıştırma", Box::new(|| engine.compress_with("k1", Some(("hevc", slow.clone()))).map(drop))),
            ("kırpma", Box::new(|| engine.trim("k1".into(), 0.0, 4.0).map(drop))),
            ("dışa aktarma", Box::new(|| engine.export_edit("k1".into(), 0.0, 4.0, 0.5, false, 1.5, Vec::new()).map(drop))),
            ("montaj", Box::new(|| crate::montage::build_titled(std::slice::from_ref(&clip), &dir.join("clips").join("m.mp4"), "").map(drop))),
            ("supercut", Box::new(|| crate::supercut::build(&[(path.clone(), 0.0, 4.0)], &dir.join("clips").join("s.mp4")))),
        ];
        for (name, work) in works {
            let result = crate::jobs::run("export", name, || {
                let job = crate::jobs::id();
                // Kırpma kopyalamadır, hemen biter; ötekiler dosya yazarken kesilsin.
                if name == "kırpma" {
                    crate::jobs::cancel(job);
                } else {
                    std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(50)); crate::jobs::cancel(job) });
                }
                work()
            });
            assert_eq!(result.unwrap_err(), crate::jobs::CANCELLED, "{name}");
            let left: Vec<_> = fs::read_dir(dir.join("clips")).unwrap().flatten().map(|f| f.file_name()).collect();
            assert_eq!(left, ["k1.mp4"], "{name}");
        }
        let clips = engine.clips.lock().unwrap().clone();
        assert_eq!((clips.len(), clips[0].compressed), (1, false));
        fs::remove_dir_all(dir).unwrap();
    }

    /// Ekran algılamada arka arkaya öldürmeler oyunun çoklu öldürme olayına çevrilir.
    #[test]
    fn screen_kills_become_multikills() {
        let engine = Engine::for_test(UserSettings::default());
        let mut subs = Vec::new();
        for _ in 0..3 {
            let mut e = event("VALORANT", "kill", "ekran");
            engine.apply_streak(&mut e);
            subs.push(e.subkind.clone());
        }
        assert_eq!(subs, vec!["".to_string(), "2k".to_string(), "3k".to_string()]);
        // Oyunun kendisi bildiren kaynaklarda (CS2: pencere 0) dokunulmaz
        let mut cs = event("Counter-Strike 2", "kill", "cs2-gsi");
        engine.apply_streak(&mut cs);
        engine.apply_streak(&mut cs);
        assert!(cs.subkind.is_empty());
        // Beşinci eleme ace olur ve genel tür "ace" e döner
        for _ in 0..2 {
            let mut e = event("VALORANT", "kill", "ekran");
            engine.apply_streak(&mut e);
            if e.subkind == "ace" {
                assert_eq!(e.kind, "ace");
            }
        }
    }

    /// Oyun sinyali (heartbeat/durum) asla klip üretmez; yalnızca gerçek oyun olayları üretir.
    #[test]
    fn only_game_events_make_clips() {
        let engine = Engine::for_test(UserSettings::default());
        let settings = UserSettings::default();
        assert!(engine.clip_allowed(&settings, &event("Masaüstü", "heartbeat", "pencere")).is_err());
        assert!(engine.clip_allowed(&settings, &event("Counter-Strike 2", "heartbeat", "cs2-gsi")).is_err());
        assert!(engine.clip_allowed(&settings, &event("", "status", "")).is_err());
        assert!(engine.clip_allowed(&settings, &event("Counter-Strike 2", "kill", "cs2-gsi")).is_ok());
        assert!(engine.clip_allowed(&settings, &event("PUBG: BATTLEGROUNDS", "knock", "ekran")).is_ok());
        let mut off = UserSettings::default();
        off.auto_death = false;
        assert!(engine.clip_allowed(&off, &event("League of Legends", "death", "lol-live")).is_err());
        assert!(engine.ingest(event("Masaüstü", "heartbeat", "pencere")).is_none());
    }

    /// Gerçek ekran/ses yakalar. `AXT_LIVE_TEST=<klasör>` verilmezse atlanır.
    #[test]
    fn replay_clip_and_session_end_to_end() {
        let Ok(dir) = std::env::var("AXT_LIVE_TEST") else { return };
        let mut settings = UserSettings::default();
        settings.output_dir = dir.clone();
        settings.capture_without_game = true;
        settings.audio_game = true;
        settings.audio_mic = std::env::var("AXT_LIVE_MIC").is_ok();
        settings.allow_sounds = false;
        settings.encoder = std::env::var("AXT_LIVE_ENCODER").unwrap_or_default();
        // AXT_LIVE_APP=ffplay.exe: yalnız o uygulamanın sesi (süreç yakalama), ses sürekliliği testi için.
        if let Ok(exe) = std::env::var("AXT_LIVE_APP") {
            settings.audio_mode = "apps".into();
            settings.audio_game = false;
            settings.audio_apps = vec![crate::models::AppVolume { exe, volume: 100 }];
        }
        let engine = Engine::for_test(settings);
        engine.start_replay().unwrap();
        thread::sleep(Duration::from_secs(14));
        println!("live: {}", engine.snapshot().live.message);
        let started = Instant::now();
        let clip = engine.save_clip(6).expect("klip");
        println!("clip {} {:.2}s in {:?}", clip.path, clip.duration_secs, started.elapsed());
        assert!(clip.duration_secs > 4.5 && clip.duration_secs < 9.0, "süre {}", clip.duration_secs);
        // Geçmiş aralık (PUBG maç sonu analizi): 12–4 sn önce, ~8 sn.
        thread::sleep(Duration::from_secs(4));
        let now = SystemTime::now();
        let range = engine
            .save_range(now - Duration::from_secs(12), now - Duration::from_secs(4), "aralık".into(), "kill".into(), String::new(), Some("PUBG: BATTLEGROUNDS"), &[])
            .expect("aralık klibi");
        println!("range {} {:.2}s {}", range.path, range.duration_secs, range.game);
        assert!(range.duration_secs > 6.5 && range.duration_secs < 9.5, "aralık süresi {}", range.duration_secs);
        engine.start_session().unwrap();
        thread::sleep(Duration::from_secs(5));
        engine.bookmark("test".into()).unwrap();
        thread::sleep(Duration::from_secs(2));
        engine.stop_session().unwrap();
        thread::sleep(Duration::from_secs(5));
        let session = engine.snapshot().clips.into_iter().find(|c| c.kind == "session").expect("oturum");
        println!("session {} {:.2}s marks {:?}", session.path, session.duration_secs, session.bookmarks.len());
        assert!(session.duration_secs > 5.0);
        let shot = engine.screenshot().expect("ekran görüntüsü");
        println!("shot {}", shot.path);
        engine.stop().unwrap();
        println!("final: {}", engine.snapshot().live.message);
    }

    /// Kurulum sihirbazının deneme klibi: varsayılan ayarla (oyun yokken kayıt kapalı) masaüstünden klip
    /// alır, sonra kayıt eski haline döner. Gerçek ekran yakalar; `AXT_LIVE_TRIAL=<klasör>` verilmezse atlanır.
    #[test]
    fn trial_clip_records_without_a_game_and_leaves_no_trace() {
        let Ok(dir) = std::env::var("AXT_LIVE_TRIAL") else { return };
        let mut settings = UserSettings::default();
        settings.output_dir = dir;
        settings.allow_sounds = false;
        let engine = Engine::for_test(settings);
        let started = Instant::now();
        let clip = engine.trial_clip().expect("deneme klibi");
        println!("kapalıyken: {:.1} sn, {:?}", clip.duration_secs, started.elapsed());
        assert!(clip.duration_secs > 4.0 && clip.duration_secs < 8.0, "süre {}", clip.duration_secs);
        assert!(engine.snapshot().clips.iter().any(|c| c.id == clip.id), "kütüphanede");
        assert!(!engine.worker_alive() && !engine.replay_enabled(), "kapalı kayıt kapalı kalır");

        engine.start_replay().unwrap();
        engine.trial_clip().expect("anlık tekrar açıkken");
        assert!(engine.replay_enabled(), "açık kayıt açık kalır");
        thread::sleep(Duration::from_secs(5));
        println!("sonra: {}", engine.status().live.message);
        assert_eq!(engine.status().live.buffer_seconds, 0, "masaüstü kaydı sürmemeli");
        engine.stop().unwrap();
    }

    /// 2. paket: bağlı klasör, yedek disk, uygulama sesi, kamera hatasında kamerasız devam.
    #[test]
    fn package2_end_to_end() {
        let Ok(dir) = std::env::var("AXT_LIVE_TEST2") else { return };
        let Ok(sample) = std::env::var("AXT_SAMPLE_CLIP") else { return };
        let root = PathBuf::from(&dir);
        let linked = root.join("obs").join("Test Oyunu");
        fs::create_dir_all(&linked).unwrap();
        fs::copy(&sample, linked.join("obs-kaydi.mp4")).unwrap();

        let mut settings = UserSettings::default();
        settings.output_dir = root.join("lib").to_string_lossy().to_string();
        settings.capture_without_game = true;
        settings.allow_sounds = false;
        settings.linked_dirs = vec![root.join("obs").to_string_lossy().to_string()];
        settings.audio_mode = "apps".into();
        settings.audio_apps = vec![crate::models::AppVolume { exe: "steam.exe".into(), volume: 60 }];
        settings.webcam_mode = "overlay".into();
        settings.webcam_device = "Olmayan Kamera".into();
        // Yedek disk: eşik çok yüksek -> klipler yedek klasöre gitmeli.
        settings.fallback_dir = root.join("yedek").to_string_lossy().to_string();
        settings.min_free_gb = 100_000;
        let engine = Engine::for_test(settings.clone());

        // Bağlı klasör
        assert_eq!(engine.scan_linked(), 1, "harici video eklenmeli");
        let ext = engine.snapshot().clips.into_iter().find(|c| c.external).expect("harici klip");
        println!("harici: {} · {} · {:.1}s", ext.title, ext.game, ext.duration_secs);
        assert_eq!(ext.game, "Test Oyunu");
        engine.delete_clip(&ext.id).unwrap();
        assert!(linked.join("obs-kaydi.mp4").exists(), "kaldırma dosyayı silmemeli");
        assert_eq!(engine.scan_linked(), 0, "kaldırılan video geri gelmemeli");

        // Yedek disk
        println!(
            "boş: {:?} / yedek {:?}",
            crate::devices::free_bytes(&PathBuf::from(&settings.output_dir)),
            crate::devices::free_bytes(&root.join("yedek").join("clips"))
        );
        let target = clips_dir(&settings, &PathBuf::from(&settings.output_dir));
        assert!(target.starts_with(root.join("yedek")), "yedek klasör seçilmeli: {target:?}");

        // Kayıt: kamera açılamayınca kamerasız devam, uygulama sesi modu
        engine.start_replay().unwrap();
        thread::sleep(Duration::from_secs(22));
        println!("live: {}", engine.snapshot().live.message);
        let clip = engine.save_clip(5).expect("klip");
        println!("klip {} {:.2}s", clip.path, clip.duration_secs);
        assert!(PathBuf::from(&clip.path).starts_with(root.join("yedek")));
        assert!(clip.duration_secs > 3.5);
        engine.stop().unwrap();
    }

    fn audio_streams(path: &str) -> usize {
        let out = capture::hidden("ffprobe")
            .args(["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", path])
            .output()
            .expect("ffprobe");
        String::from_utf8_lossy(&out.stdout).lines().filter(|l| !l.trim().is_empty()).count()
    }

    fn put(engine: &Engine, clip: &Clip) {
        let mut list = engine.clips.lock().unwrap();
        if let Some(c) = list.iter_mut().find(|c| c.id == clip.id) {
            *c = clip.clone();
        }
        save_clips(&engine.output_root(), &list);
    }

    /// FAZ N · Faz M özellikleri gerçek dosyalarla: Supercut (çok izli), Son Silinenler, yedek/geri yükleme,
    /// taşınan dosyayı yeniden bulma, uzun kaydı maçlara bölme.
    /// `AXT_LIVE_TEST3=<klasör>` ve `AXT_SAMPLE_CLIP=<çok izli mp4>` verilmezse atlanır.
    #[test]
    fn phase_m_features_end_to_end() {
        let (Ok(dir), Ok(sample)) = (std::env::var("AXT_LIVE_TEST3"), std::env::var("AXT_SAMPLE_CLIP")) else { return };
        let root = PathBuf::from(&dir);
        let _ = fs::remove_dir_all(&root);
        let lib = root.join("lib");
        fs::create_dir_all(lib.join("clips")).unwrap();
        let tracks = audio_streams(&sample);
        println!("örnek: {sample} · {tracks} ses izi");
        let mut settings = UserSettings::default();
        settings.output_dir = lib.to_string_lossy().to_string();
        settings.allow_sounds = false;
        settings.trash_days = 3;
        let engine = Engine::for_test(settings.clone());
        let game = "Counter-Strike 2".to_string();
        let copy = |name: &str| {
            let p = lib.join("clips").join(name);
            fs::copy(&sample, &p).unwrap();
            p.to_string_lossy().to_string()
        };

        // 1) Supercut: olay klibi + maç kaydı
        let mut a = engine.adopt_file(copy("a.mp4"), "Kill - Train".into(), game.clone());
        a.kind = "clip".into();
        a.event_type = "kill".into();
        a.duration_secs = capture::probe_duration(Path::new(&a.path)).unwrap_or(0.0);
        a.markers = vec![
            Marker { seconds: 3.0, kind: "kill".into(), label: "1".into() },
            Marker { seconds: 8.0, kind: "kill".into(), label: "2".into() },
            Marker { seconds: 10.0, kind: "death".into(), label: "ö".into() },
        ];
        put(&engine, &a);
        let now = Local::now();
        let record = MatchRecord {
            id: "m-test".into(),
            game: game.clone(),
            map: "de_train".into(),
            started_at: (now - chrono::Duration::seconds(120)).to_rfc3339(),
            ended_at: (now + chrono::Duration::seconds(5)).to_rfc3339(),
            kills: 2, deaths: 1, assists: 0, headshots: 0, aces: 0, clutches: 0, highlights: 1,
            source: "cs2-gsi".into(),
            stats: Default::default(),
            events: Vec::new(),
            demo: None,
        };
        engine.store_match(record);
        let cut = engine.supercut("m-test", &["kill".to_string()], 1.0, 1.0).expect("supercut");
        let cut_len = capture::probe_duration(Path::new(&cut.path)).unwrap_or(0.0);
        println!("supercut {} · {:.2} sn · {} ses izi", cut.path, cut_len, audio_streams(&cut.path));
        assert!(cut_len > 3.0 && cut_len < 5.5, "iki 2 sn'lik parça beklenir: {cut_len}");
        assert_eq!(audio_streams(&cut.path), tracks, "ses izleri korunmalı");

        // 2) Son Silinenler: sil → çöp → geri yükle (favori) → yine sil → kalıcı sil
        engine.delete_clip(&a.id).unwrap();
        assert!(!Path::new(&a.path).exists(), "dosya çöpe taşınmalı");
        let trash = engine.trash_list();
        assert_eq!(trash.len(), 1);
        assert!(Path::new(&trash[0].file).exists());
        let back = engine.trash_restore(&[a.id.clone()]).unwrap();
        assert_eq!(back.len(), 1);
        assert!(back[0].favorite && Path::new(&back[0].path).exists(), "geri gelen klip favori ve yerinde olmalı");
        engine.delete_clip(&a.id).unwrap();
        let freed = engine.trash_purge(&[]);
        println!("çöp boşaltıldı: {freed} bayt");
        assert!(freed > 0 && engine.trash_list().is_empty());

        // 3) Yeniden bağlama: dosyayı başka klasöre başka adla taşı
        let b = engine.adopt_file(copy("b.mp4"), "Taşınacak".into(), game.clone());
        let b = engine.clips.lock().unwrap().iter().find(|c| c.id == b.id).cloned().unwrap();
        println!("parmak izi: {:?} · {} bayt", b.fingerprint, b.size_bytes);
        let moved = root.join("tasindi");
        fs::create_dir_all(moved.join("alt")).unwrap();
        let target = moved.join("alt").join("yeni-ad.mp4");
        fs::rename(&b.path, &target).unwrap();
        let (found, missing) = engine.relink_missing(&moved.to_string_lossy()).unwrap();
        println!("yeniden bağlandı: {found}, kayıp: {missing}");
        let b2 = engine.clips.lock().unwrap().iter().find(|c| c.id == b.id).cloned().unwrap();
        assert_eq!(PathBuf::from(&b2.path), target, "taşınan dosya bulunmalı");

        // 4) Uzun kaydı maçlara böl
        let mut s = engine.adopt_file(copy("oturum.mp4"), "Uzun kayıt".into(), game.clone());
        s.kind = "session".into();
        s.duration_secs = capture::probe_duration(Path::new(&s.path)).unwrap_or(0.0);
        let end = Local::now();
        s.created_at = end.to_rfc3339();
        s.bookmarks = vec![Bookmark { label: "Asist".into(), seconds: 5.0, kind: "assist".into() }];
        put(&engine, &s);
        let begin = end - chrono::Duration::milliseconds((s.duration_secs * 1000.0) as i64);
        engine.store_match(MatchRecord {
            id: "m-oturum".into(),
            game: game.clone(),
            map: "de_mirage".into(),
            started_at: (begin + chrono::Duration::seconds(2)).to_rfc3339(),
            ended_at: (begin + chrono::Duration::seconds(9)).to_rfc3339(),
            kills: 1, deaths: 0, assists: 0, headshots: 0, aces: 0, clutches: 0, highlights: 0,
            source: "cs2-gsi".into(),
            stats: Default::default(),
            events: Vec::new(),
            demo: None,
        });
        let parts = engine.split_session(&s.id).expect("bölme");
        for p in &parts {
            println!("maç parçası {} · {:.2} sn · {} işaret", p.title, p.duration_secs, p.markers.len());
        }
        assert_eq!(parts.len(), 1);
        assert!(parts[0].duration_secs > 5.0 && parts[0].duration_secs < 9.0, "≈7 sn beklenir");
        assert_eq!(parts[0].markers.len(), 1, "yer imi taşınmalı");
        assert_eq!(parts[0].markers[0].kind, "assist");

        // 5) Yedekle → başka kütüphaneye geri yükle
        let file = root.join("yedek.axtbackup");
        let info = engine.backup_write(&file, true).unwrap();
        println!("yedek: {info}");
        let mut other = settings.clone();
        other.output_dir = root.join("lib2").to_string_lossy().to_string();
        let fresh = Engine::for_test(other);
        let result = fresh.backup_restore(&file, false).unwrap();
        println!("geri yükleme: {result}");
        assert_eq!(result["clips"].as_u64().unwrap() as usize, engine.snapshot().clips.len());
        assert_eq!(result["matches"].as_u64().unwrap(), 2);
        // ikinci kez geri yükleme hiçbir şeyi çoğaltmaz
        assert_eq!(fresh.backup_restore(&file, false).unwrap()["clips"], 0);
    }
}
