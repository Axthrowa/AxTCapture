use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime};

use chrono::Local;

use crate::capture::{self, Segment, SEGMENT_SECONDS};
use crate::games::resolve_target;
use crate::models::{
    AppSnapshot, Bookmark, Caption, Clip, FeedItem, LiveState, Marker, MatchRecord,
    Scoreboard, UserSettings, WindowInfo, default_output_dir,
};
use crate::telemetry::GameEvent;

mod library;
mod matches;
mod store;
mod worker;

pub(crate) use store::{copy_text, load_settings};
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

/// Oyun API'si olan kaynaklar: maç başı/sonu ve olay zamanı güvenilir.
fn api_source(source: &str) -> bool {
    matches!(source, "cs2-gsi" | "dota-gsi" | "lol-live" | "rl-stats")
}

/// Maç bitince arka planda yapılacak iş: vurguları kes ve/veya özet video yap.
pub struct MatchJob {
    pub game: String,
    pub map: String,
    pub started: SystemTime,
    /// (zaman, tür, başlık); yalnızca "tüm maçı kaydet" modunda dolu.
    pub events: Vec<(SystemTime, String, String)>,
}

enum Cmd {
    Stop,
    Save(SaveRequest),
    SaveRange(RangeRequest),
    Bookmark(String),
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
}

impl Engine {
    pub fn new() -> Self {
        let settings = load_settings();
        crate::games::set_extra(&settings.extra_games);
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
            auto_open: Mutex::new(None),
            replay_wanted: AtomicBool::new(false),
            paused: AtomicBool::new(false),
            recent_events: Mutex::new(VecDeque::new()),
            manual_hwnd: Mutex::new(0),
            match_events: Mutex::new(Vec::new()),
            match_jobs: Mutex::new(Vec::new()),
        }
    }

    pub fn snapshot(&self) -> AppSnapshot {
        AppSnapshot {
            settings: self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            live: self.live.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            clips: self.clips.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            matches: {
                // Devam eden maç da listede görünsün (bitiş zamanı boş = sürüyor).
                let open = self.open_match.lock().unwrap_or_else(|e| e.into_inner()).clone();
                let stored = self.matches.lock().unwrap_or_else(|e| e.into_inner());
                open.filter(|record| record.game != "Masaüstü").into_iter().chain(stored.iter().cloned()).collect()
            },
            ffmpeg: ffmpeg_available(),
            gsi: self.gsi.lock().unwrap_or_else(|e| e.into_inner()).clone(),
        }
    }

    pub fn save_settings(&self, next: UserSettings) -> Result<UserSettings, String> {
        let root = PathBuf::from(&next.output_dir);
        fs::create_dir_all(root.join("clips")).map_err(|e| e.to_string())?;
        fs::create_dir_all(root.join("buffer")).map_err(|e| e.to_string())?;
        fs::create_dir_all(root.join("shots")).map_err(|e| e.to_string())?;
        crate::games::set_extra(&next.extra_games);
        let previous = std::mem::replace(&mut *self.settings.lock().unwrap_or_else(|e| e.into_inner()), next.clone());
        save_settings_file(&next);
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
        let handle = thread::Builder::new()
            .name("axt-capture".into())
            .spawn(move || capture_worker(rx, settings, clips, live, preferred, root))
            .expect("kayıt iş parçacığı");
        *guard = Some(Worker { tx, handle });
        true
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
        self.save_labeled(seconds, 0, String::new(), "manual".into(), String::new())
    }

    pub fn bookmark(&self, label: String) -> Result<(), String> {
        if self.live.lock().unwrap_or_else(|e| e.into_inner()).mode != "session" {
            return Err("Yer imi için oturum kaydı açık olmalı.".into());
        }
        self.send(Cmd::Bookmark(label))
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
        self.send(Cmd::SaveRange(RangeRequest { from, to, title, event_type, detail, reply: reply_tx }))?;
        let mut clip = reply_rx.recv_timeout(Duration::from_secs(90)).map_err(|_| "Klip kaydı zaman aşımına uğradı.".to_string())??;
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
        if end <= start {
            return Err("Bitiş, başlangıçtan sonra olmalı.".into());
        }
        let speed = if speed <= 0.0 { 1.0 } else { speed.clamp(0.25, 1.0) };
        let zoom = zoom.clamp(1.0, 2.0);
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
            return Err("Dışa aktarma için ffmpeg PATH üzerinde olmalı.".into());
        }
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let new_id = new_id();
        let output = PathBuf::from(&settings.output_dir)
            .join("clips")
            .join(format!("{new_id}.mp4"));
        let _ = fs::create_dir_all(output.parent().unwrap());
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
            let from = (caption.start - start).max(0.0) / speed;
            let to = (caption.end - start).max(from) / speed;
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
            command.args(["-c", "copy"]);
        } else {
            command.args(["-vf", &filters.join(","), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-an"]);
        }
        let status = command.arg(&output).status().map_err(|e| e.to_string())?;
        if !status.success() || !output.exists() {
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

    pub fn ingest(&self, event: GameEvent) -> Option<Clip> {
        if event.kind == "status" {
            *self.gsi.lock().unwrap_or_else(|e| e.into_inner()) = event.detail;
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
            recent.push_back((SystemTime::now(), event.kind.clone(), event.title.clone()));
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
        if !self.clip_allowed(&settings, &event) {
            if settings.auto_buffer && event.in_match && !self.paused.load(Ordering::Relaxed) && !self.worker_alive() {
                let _ = self.start_for_mode(&settings);
            }
            return None;
        }
        if !self.worker_alive() {
            if settings.auto_buffer && !self.paused.load(Ordering::Relaxed) {
                let _ = self.start_for_mode(&settings);
            }
            return None;
        }
        let mode = self.live.lock().unwrap_or_else(|e| e.into_inner()).mode.clone();
        // Ses vurgusu: zaman çizgisinde "olası an" işareti; yalnızca sesli klip açıksa mikrofon klip üretir.
        if event.kind == "highlight" && !(event.source == "ses-mikrofon" && settings.voice_clipping) {
            if mode == "session" {
                let _ = self.bookmark(event.title.clone());
            }
            return None;
        }
        if mode == "session" {
            let _ = self.bookmark(event.title.clone());
        }
        // Tüm maçı kaydet: olay anında klip alınmaz, maç sonunda tampondan kesilir.
        let in_open_match = self.open_match.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|r| r.game == event.game);
        if settings.match_highlights && api_source(&event.source) && in_open_match {
            self.match_events.lock().unwrap_or_else(|e| e.into_inner()).push((SystemTime::now(), event.kind.clone(), event.title.clone()));
            self.add_highlight();
            return None;
        }
        self.mark_clipped(&event.kind);
        let (before, after) = if event.source == "manual" {
            (event.seconds.max(5), 0)
        } else {
            let timing = settings.for_game(&event.game);
            (timing.pre_roll_seconds.max(3), timing.post_roll_seconds.min(30))
        };
        if event.source != "manual" {
            *self.auto_open.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now() + Duration::from_secs(after as u64));
        }
        match self.save_labeled(before, after, event.title, event.kind, event.detail) {
            Ok(clip) => {
                self.add_highlight();
                Some(clip)
            }
            Err(_) => None,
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
            return Ok(self.ingest(GameEvent {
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
            }));
        }
        self.start_replay()?;
        let _ = (game, map, kills, deaths, assists, headshots, seconds);
        Err("Anlık tekrar şimdi açıldı. Birkaç saniye sonra tekrar dene.".into())
    }

    fn clip_allowed(&self, settings: &UserSettings, event: &GameEvent) -> bool {
        if event.kind == "heartbeat" || event.kind == "status" {
            return false;
        }
        if settings.muted_games.iter().any(|name| name.eq_ignore_ascii_case(&event.game)) {
            return false;
        }
        if event.source == "manual" {
            return true;
        }
        if settings.capture_off(&event.game) || !settings.event_enabled(&event.game, &event.kind) {
            return false;
        }
        if event.kind == "ace" || event.kind == "clutch" {
            return true;
        }
        // Açık otomatik klip varsa olay ona eklenir; bekleme süresi uygulanmaz.
        if self.auto_open.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|until| Instant::now() < until) {
            return true;
        }
        let last = self.last_clip.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(prev) = last.get(&event.kind) {
            if prev.elapsed() < Duration::from_secs(8) {
                return false;
            }
        }
        true
    }

    fn mark_clipped(&self, kind: &str) {
        self.last_clip.lock().unwrap_or_else(|e| e.into_inner()).insert(kind.to_string(), Instant::now());
    }

    fn save_labeled(&self, before: u32, after: u32, title: String, event_type: String, detail: String) -> Result<Clip, String> {
        self.paused.store(false, Ordering::Relaxed);
        self.replay_wanted.store(true, Ordering::Relaxed);
        if self.ensure_worker() {
            return Err("Anlık tekrar şimdi açıldı. Birkaç saniye sonra tekrar klip al.".into());
        }
        let buffer = self.settings.lock().unwrap_or_else(|e| e.into_inner()).buffer_seconds.max(15);
        let before = before.clamp(3, buffer);
        let requested = SystemTime::now();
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
            .status()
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
        serde_json::json!({ "bytes": bytes, "limitBytes": limit })
    }
}

/// Kayıt ayarlarından hattı yeniden başlatmayı gerektirenler.
fn capture_key(s: &UserSettings) -> String {
    format!(
        "{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}",
        s.fps, s.bitrate_mbps, s.cq, s.encoder, s.use_av1, s.resolution, s.aspect_mode,
        s.capture_cursor, s.watermark, s.watermark_position, s.monitor_index,
        s.force_window_capture, s.advanced_window, s.audio_game, s.audio_desktop,
        s.audio_discord, s.audio_mic, s.audio_separate, s.push_to_talk, s.ptt_hotkey,
        s.overlay_inputs, s.buffer_seconds
    )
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
                &settings.steam_api_key,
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
    if settings.allow_sounds && !settings.streamer_mode && sound_for(settings, clip) {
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

#[cfg(test)]
mod live_tests {
    use super::*;

    impl Engine {
        fn for_test(settings: UserSettings) -> Self {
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
            auto_open: Mutex::new(None),
                replay_wanted: AtomicBool::new(false),
                paused: AtomicBool::new(false),
            recent_events: Mutex::new(VecDeque::new()),
            manual_hwnd: Mutex::new(0),
                match_events: Mutex::new(Vec::new()),
                match_jobs: Mutex::new(Vec::new()),
            }
        }
    }

    /// Oturum kaydederken çöken uygulamanın segmentleri bir sonraki açılışta tek dosyaya döner.
    #[test]
    fn crashed_session_is_recovered_from_segments() {
        if Command::new("ffmpeg").arg("-version").output().is_err() {
            return;
        }
        let root = std::env::temp_dir().join(format!("axt-recover-{}", new_id()));
        let dir = root.join("buffer");
        fs::create_dir_all(&dir).unwrap();
        fs::create_dir_all(root.join("clips")).unwrap();
        for index in 1..=3 {
            let status = Command::new("ffmpeg")
                .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p"])
                .arg(dir.join(format!("g0001_{index:06}.mkv")))
                .status()
                .unwrap();
            assert!(status.success());
        }
        let state = SessionState { start: (1, 1), started: Instant::now(), bookmarks: vec![Bookmark { label: "an".into(), seconds: 1.0 }] };
        write_session_marker(&dir, &state, "Counter-Strike 2");
        let mut user = UserSettings::default();
        user.output_dir = root.to_string_lossy().to_string();
        let settings = Mutex::new(user);
        let clips = Mutex::new(Vec::new());
        let clip = recover_session(&dir, &settings, &clips, &root).expect("kurtarılmalı");
        assert_eq!(clip.title, "Counter-Strike 2 oturum (kurtarıldı)");
        assert!(clip.duration_secs > 5.0, "süre {}", clip.duration_secs);
        assert_eq!(clip.markers.len(), 1);
        assert!(!session_marker(&dir).exists());
        // İz silindiği için ikinci açılış bir şey kurtarmaz.
        assert!(recover_session(&dir, &settings, &clips, &root).is_none());
        let _ = fs::remove_dir_all(&root);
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
        GameEvent {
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
        }
    }

    /// Oyun sinyali (heartbeat/durum) asla klip üretmez; yalnızca gerçek oyun olayları üretir.
    #[test]
    fn only_game_events_make_clips() {
        let engine = Engine::for_test(UserSettings::default());
        let settings = UserSettings::default();
        assert!(!engine.clip_allowed(&settings, &event("Masaüstü", "heartbeat", "pencere")));
        assert!(!engine.clip_allowed(&settings, &event("Counter-Strike 2", "heartbeat", "cs2-gsi")));
        assert!(!engine.clip_allowed(&settings, &event("", "status", "")));
        assert!(engine.clip_allowed(&settings, &event("Counter-Strike 2", "kill", "cs2-gsi")));
        assert!(engine.clip_allowed(&settings, &event("PUBG: BATTLEGROUNDS", "knock", "ekran")));
        let mut off = UserSettings::default();
        off.auto_death = false;
        assert!(!engine.clip_allowed(&off, &event("League of Legends", "death", "lol-live")));
        assert!(engine.ingest(event("Masaüstü", "heartbeat", "pencere")).is_none());
    }

    /// Gerçek ekran/ses yakalar. `AXT_LIVE_TEST=<klasör>` verilmezse atlanır.
    #[test]
    fn replay_clip_and_session_end_to_end() {
        let Ok(dir) = std::env::var("AXT_LIVE_TEST") else { return };
        let mut settings = UserSettings::default();
        settings.output_dir = dir.clone();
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
}
