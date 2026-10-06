use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime};

use chrono::Local;

use crate::capture::{self, Segment, SEGMENT_SECONDS};
use crate::games::resolve_target;
use crate::models::{
    AppSnapshot, Bookmark, Caption, Clip, FeedItem, LiveState, MatchRecord,
    Scoreboard, UserSettings, WindowInfo, default_output_dir,
};
use crate::telemetry::GameEvent;

struct SaveRequest {
    before: u32,
    after: u32,
    title: String,
    event_type: String,
    detail: String,
    requested: SystemTime,
    reply: Sender<Result<Clip, String>>,
}

enum Cmd {
    Stop,
    Save(SaveRequest),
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
    replay_wanted: AtomicBool,
    /// Kullanıcı tamponu elle kapattıysa otomatik başlatma yapılmaz.
    paused: AtomicBool,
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
            replay_wanted: AtomicBool::new(false),
            paused: AtomicBool::new(false),
        }
    }

    pub fn snapshot(&self) -> AppSnapshot {
        AppSnapshot {
            settings: self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            live: self.live.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            clips: self.clips.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            matches: self.matches.lock().unwrap_or_else(|e| e.into_inner()).clone(),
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
        };
        Ok(self.push_clip(clip))
    }

    pub fn trim(&self, id: String, start: f64, end: f64) -> Result<Clip, String> {
        if end <= start {
            return Err("Bitiş, başlangıçtan sonra olmalı.".into());
        }
        let source = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|c| c.id == id)
            .cloned()
            .ok_or("Kayıt bulunamadı.")?;
        if source.kind == "screenshot" {
            return Err("Görüntü dosyası kırpılamaz.".into());
        }
        if !ffmpeg_available() {
            return Err("Kırpma için ffmpeg PATH üzerinde olmalı.".into());
        }
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let new_clip_id = new_id();
        let output = PathBuf::from(&settings.output_dir)
            .join("clips")
            .join(format!("{new_clip_id}.mp4"));
    let status = hidden_command("ffmpeg")
        .args([
            "-y",
            "-ss",
            &format!("{start:.3}"),
            "-to",
            &format!("{end:.3}"),
            "-i",
            &source.path,
            "-c",
            "copy",
            &output.to_string_lossy(),
        ])
        .status()
        .map_err(|e| e.to_string())?;
        if !status.success() || !output.exists() {
            return Err("ffmpeg kırpma başarısız.".into());
        }
        let clip = Clip {
            id: new_clip_id,
            title: format!("{} kırpma", source.game),
            game: source.game,
            path: output.to_string_lossy().to_string(),
            created_at: Local::now().to_rfc3339(),
            kind: "trim".into(),
            duration_secs: end - start,
            bookmarks: source
                .bookmarks
                .into_iter()
                .filter(|b| b.seconds >= start && b.seconds <= end)
                .map(|mut b| {
                    b.seconds -= start;
                    b
                })
                .collect(),
            event_type: source.event_type,
            detail: source.detail,
            favorite: source.favorite,
            captions: source.captions,
            coach_note: source.coach_note,
            uploaded: false,
            thumbnail_path: String::new(),
        };
        Ok(self.push_clip(clip))
    }

    pub fn delete_clip(&self, id: &str) -> Result<(), String> {
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(index) = clips.iter().position(|c| c.id == id) {
            let clip = clips.remove(index);
            let _ = fs::remove_file(&clip.path);
            if clip.kind != "screenshot" && !clip.thumbnail_path.is_empty() {
                let _ = fs::remove_file(&clip.thumbnail_path);
            }
            save_clips(&self.output_root(), &clips);
        }
        Ok(())
    }

    fn output_root(&self) -> PathBuf {
        PathBuf::from(&self.settings.lock().unwrap_or_else(|e| e.into_inner()).output_dir)
    }

    fn push_clip(&self, clip: Clip) -> Clip {
        store_clip(&self.settings, &self.clips, &self.output_root(), clip)
    }

    pub fn set_coach_note(&self, id: &str, note: String) -> Result<(), String> {
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
        clip.coach_note = note;
        save_clips(&root, &clips);
        Ok(())
    }

    pub fn rename_clip(&self, id: &str, title: String) -> Result<Clip, String> {
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
        let safe: String = title.chars().filter(|ch| ch.is_ascii_alphanumeric() || *ch == '-' || *ch == '_').take(48).collect();
        if !safe.is_empty() {
            let src = PathBuf::from(&clip.path);
            if let Some(ext) = src.extension() {
                let dest = src.with_file_name(format!("{safe}.{}", ext.to_string_lossy()));
                if src != dest && fs::rename(&src, &dest).is_ok() {
                    clip.path = dest.to_string_lossy().to_string();
                }
            }
            clip.title = safe;
        }
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
    }

    pub fn adopt_file(&self, path: String, title: String, game: String) -> Clip {
        let clip = Clip {
            id: new_id(),
            title,
            game,
            path,
            created_at: Local::now().to_rfc3339(),
            kind: "montage".into(),
            duration_secs: 0.0,
            bookmarks: Vec::new(),
            event_type: "montage".into(),
            detail: String::new(),
            favorite: false,
            captions: Vec::new(),
            coach_note: String::new(),
            uploaded: false,
            thumbnail_path: String::new(),
        };
        self.push_clip(clip)
    }

    pub fn toggle_favorite(&self, id: &str) -> Result<Clip, String> {
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips
            .iter_mut()
            .find(|clip| clip.id == id)
            .ok_or("Kayıt bulunamadı.")?;
        clip.favorite = !clip.favorite;
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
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
        };
        Ok(self.push_clip(clip))
    }

    pub fn ingest(&self, event: GameEvent) -> Option<Clip> {
        if event.kind == "status" {
            *self.gsi.lock().unwrap_or_else(|e| e.into_inner()) = event.detail;
            return None;
        }
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if event.hwnd != 0 && (settings.auto_game_switch || *self.preferred.lock().unwrap_or_else(|e| e.into_inner()) == 0) {
            let preferred = *self.preferred.lock().unwrap_or_else(|e| e.into_inner());
            if settings.auto_game_switch || preferred == 0 || resolve_target(preferred).is_err() {
                self.select_window(event.hwnd);
            }
        }
        self.track_match(&event);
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
        if mode == "session" {
            let _ = self.bookmark(event.title.clone());
        }
        self.mark_clipped(&event.kind);
        let (before, after) = if event.source == "manual" {
            (event.seconds.max(5), 0)
        } else {
            (settings.pre_roll_seconds.max(3), settings.post_roll_seconds.min(30))
        };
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
            }));
        }
        self.start_replay()?;
        let _ = (game, map, kills, deaths, assists, headshots, seconds);
        Err("Anlık tekrar şimdi açıldı. Birkaç saniye sonra tekrar dene.".into())
    }

    fn clip_allowed(&self, settings: &UserSettings, event: &GameEvent) -> bool {
        if settings.muted_games.iter().any(|name| name.eq_ignore_ascii_case(&event.game)) {
            return false;
        }
        if event.source == "manual" {
            return true;
        }
        let enabled = match event.kind.as_str() {
            "kill" => settings.auto_kill,
            "death" => settings.auto_death,
            "assist" => settings.auto_assist,
            "ace" => settings.auto_ace,
            "clutch" => settings.auto_clutch,
            _ => false,
        };
        if !enabled {
            return false;
        }
        if event.kind == "ace" || event.kind == "clutch" {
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

    fn track_match(&self, event: &GameEvent) {
        if event.kind == "heartbeat" && !event.in_match {
            let finished = {
                let mut open = self.open_match.lock().unwrap_or_else(|e| e.into_inner());
                if open.as_ref().is_some_and(|record| record.game == event.game) {
                    open.take()
                } else {
                    None
                }
            };
            if let Some(record) = finished {
                if record.kills + record.deaths + record.assists + record.highlights > 0 {
                    self.store_match(record);
                }
            }
            return;
        }
        if event.game.is_empty() {
            return;
        }
        if event.source == "pencere" {
            let open = self.open_match.lock().unwrap_or_else(|e| e.into_inner());
            let blocked = open.as_ref().is_some_and(|record| {
                record.game == event.game
                    && (record.source == "cs2-gsi" || record.source == "dota-gsi" || record.source == "lol-live"
                        || event.kind == "heartbeat")
            });
            if blocked {
                return;
            }
        }
        let mut open = self.open_match.lock().unwrap_or_else(|e| e.into_inner());
        let switched = open.as_ref().is_some_and(|record| {
            record.game != event.game
                || (!event.map.is_empty()
                    && !record.map.is_empty()
                    && record.map != "Bilinmeyen harita"
                    && record.map != event.map)
        });
        if switched {
            if let Some(record) = open.take() {
                if record.kills + record.deaths + record.assists + record.highlights > 0 {
                    self.store_match(record);
                }
            }
        }
        if open.is_none() && event.in_match && event.source != "pencere" {
            *open = Some(MatchRecord {
                id: new_id(),
                game: event.game.clone(),
                map: if event.map.is_empty() { "Bilinmeyen harita".into() } else { event.map.clone() },
                started_at: Local::now().to_rfc3339(),
                kills: event.kills,
                deaths: event.deaths,
                assists: event.assists,
                headshots: event.headshots,
                aces: 0,
                clutches: 0,
                highlights: 0,
                source: event.source.clone(),
            });
        }
        if let Some(record) = open.as_mut() {
            record.kills = event.kills;
            record.deaths = event.deaths;
            record.assists = event.assists;
            record.headshots = event.headshots;
            if event.kind == "ace" {
                record.aces += 1;
            }
            if event.kind == "clutch" {
                record.clutches += 1;
            }
        }
    }

    fn add_highlight(&self) {
        if let Some(record) = self.open_match.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            record.highlights += 1;
        }
    }

    pub fn delete_match(&self, id: &str) -> Result<(), String> {
        let root = self.output_root();
        let mut matches = self.matches.lock().unwrap_or_else(|e| e.into_inner());
        let before = matches.len();
        matches.retain(|record| record.id != id);
        if matches.len() == before {
            return Err("Maç bulunamadı.".into());
        }
        save_matches(&root, &matches);
        Ok(())
    }

    pub fn clear_matches(&self) {
        let root = self.output_root();
        let mut matches = self.matches.lock().unwrap_or_else(|e| e.into_inner());
        matches.clear();
        save_matches(&root, &matches);
    }

    fn store_match(&self, record: MatchRecord) {
        let root = self.output_root();
        let mut matches = self.matches.lock().unwrap_or_else(|e| e.into_inner());
        matches.insert(0, record);
        matches.truncate(40);
        save_matches(&root, &matches);
    }

    fn save_labeled(&self, before: u32, after: u32, title: String, event_type: String, detail: String) -> Result<Clip, String> {
        self.paused.store(false, Ordering::Relaxed);
        self.replay_wanted.store(true, Ordering::Relaxed);
        if self.ensure_worker() {
            return Err("Anlık tekrar şimdi açıldı. Birkaç saniye sonra tekrar klip al.".into());
        }
        let buffer = self.settings.lock().unwrap_or_else(|e| e.into_inner()).buffer_seconds.max(15);
        let (reply_tx, reply_rx) = mpsc::channel();
        self.send(Cmd::Save(SaveRequest {
            before: before.clamp(3, buffer),
            after,
            title,
            event_type,
            detail,
            requested: SystemTime::now(),
            reply: reply_tx,
        }))?;
        let clip = reply_rx
            .recv_timeout(Duration::from_secs(after as u64 + 40))
            .map_err(|_| "Klip kaydı zaman aşımına uğradı.".to_string())??;
        Ok(self.push_clip(clip))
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
    let settings = settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
    after_save(&settings, &clip);
    let mut list = clips.lock().unwrap_or_else(|e| e.into_inner());
    list.insert(0, clip.clone());
    save_clips(root, &list);
    clip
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

struct SessionState {
    start: (u32, u32),
    started: Instant,
    bookmarks: Vec<Bookmark>,
}

struct PendingSave {
    request: SaveRequest,
    due: Instant,
    mark: Option<(u32, u32)>,
    marked_at: Option<Instant>,
}

struct ClosingSession {
    state: SessionState,
    end: Option<(u32, u32)>,
    marked_at: Instant,
}

fn desktop_target() -> WindowInfo {
    WindowInfo {
        hwnd: 0,
        title: "Masaüstü".into(),
        process: String::new(),
        game: "Masaüstü".into(),
        known: false,
        foreground: true,
    }
}

/// Kaydedilecek hedef: bilinen bir oyun varsa o, pencere modunda kullanıcının seçtiği pencere,
/// yoksa masaüstü (birincil monitör).
fn pick_target(user: &UserSettings, preferred: u64) -> WindowInfo {
    resolve_target(preferred)
        .ok()
        .filter(|target| target.known || (preferred != 0 && capture::window_mode(user)))
        .or_else(|| resolve_target(0).ok())
        .unwrap_or_else(desktop_target)
}

fn encoder_label(encoder: &str) -> &'static str {
    match encoder {
        "av1_nvenc" => "NVENC AV1",
        "hevc_nvenc" => "NVENC HEVC",
        "h264_nvenc" => "NVENC H.264",
        "av1_amf" => "AMF AV1",
        "hevc_amf" => "AMF HEVC",
        "h264_amf" => "AMF H.264",
        "av1_qsv" => "QSV AV1",
        "hevc_qsv" => "QSV HEVC",
        "h264_qsv" => "QSV H.264",
        _ => "x264 (CPU)",
    }
}

fn with_live(live: &Mutex<LiveState>, edit: impl FnOnce(&mut LiveState)) {
    let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
    edit(&mut state);
}

fn buffer_dir(user: &UserSettings, root: &Path) -> PathBuf {
    if user.buffer_storage_mode == "ram" {
        std::env::temp_dir().join("axt_buffer")
    } else {
        root.join("buffer")
    }
}

/// Anlık tekrar + oturum kaydı döngüsü. Tek ffmpeg hattı sürekli segment yazar;
/// klip ve oturumlar bu segmentlerden yeniden kodlamadan çıkarılır.
fn capture_worker(
    rx: Receiver<Cmd>,
    settings: Arc<Mutex<UserSettings>>,
    clips: Arc<Mutex<Vec<Clip>>>,
    live: Arc<Mutex<LiveState>>,
    preferred: Arc<Mutex<u64>>,
    root: PathBuf,
) {
    let mut user = settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let dir = buffer_dir(&user, &root);
    let _ = fs::create_dir_all(&dir);
    clear_dir(&dir);
    with_live(&live, |state| {
        state.mode = "replay".into();
        state.buffer_seconds = 0;
        state.message = "Anlık tekrar başlatılıyor…".into();
    });

    let mut generation = 0u32;
    let mut pipeline: Option<capture::Pipeline> = None;
    let mut failures = 0u32;
    let mut retry_at = Instant::now();
    let mut fallback_encoder: Option<&'static str> = None;
    let mut pending: Vec<PendingSave> = Vec::new();
    let mut session: Option<SessionState> = None;
    let mut closing: Option<ClosingSession> = None;
    let mut restart_requested = false;
    let mut last_target_check = Instant::now();
    let mut game = String::from("Masaüstü");

    'run: loop {
        loop {
            match rx.try_recv() {
                Ok(Cmd::Stop) | Err(TryRecvError::Disconnected) => break 'run,
                Err(TryRecvError::Empty) => break,
                Ok(Cmd::Save(request)) => {
                    let due = Instant::now() + Duration::from_secs(request.after as u64);
                    pending.push(PendingSave { request, due, mark: None, marked_at: None });
                }
                Ok(Cmd::Bookmark(label)) => {
                    if let Some(state) = session.as_mut() {
                        let mark = Bookmark { label, seconds: state.started.elapsed().as_secs_f64() };
                        with_live(&live, |s| s.bookmarks.push(mark.clone()));
                        state.bookmarks.push(mark);
                    }
                }
                Ok(Cmd::SessionStart) => {
                    if session.is_none() && closing.is_none() {
                        let segs = capture::list_segments(&dir);
                        let start = match pipeline.as_ref() {
                            Some(p) => segs
                                .iter()
                                .filter(|s| s.generation == p.generation)
                                .last()
                                .map(Segment::key)
                                .unwrap_or((p.generation, 0)),
                            None => (generation + 1, 0),
                        };
                        session = Some(SessionState { start, started: Instant::now(), bookmarks: Vec::new() });
                        let name = game.clone();
                        with_live(&live, |s| {
                            s.mode = "session".into();
                            s.session_seconds = 0;
                            s.bookmarks.clear();
                            s.message = format!("{name} oturumu kaydediliyor.");
                        });
                    }
                }
                Ok(Cmd::SessionStop) => {
                    if let Some(state) = session.take() {
                        closing = Some(ClosingSession { state, end: None, marked_at: Instant::now() });
                        with_live(&live, |s| {
                            s.mode = "replay".into();
                            s.message = "Oturum dosyası hazırlanıyor…".into();
                        });
                    }
                }
                Ok(Cmd::Restart) => restart_requested = true,
            }
        }

        if restart_requested && session.is_none() && closing.is_none() && pending.is_empty() {
            restart_requested = false;
            user = settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
            fallback_encoder = None;
            failures = 0;
            pipeline = None;
            retry_at = Instant::now();
        }

        // Hat sağlığı: ffmpeg düştüyse yeniden kur, donanım kodlayıcı açılmıyorsa yazılıma geç.
        let crashed = pipeline.as_mut().map(|p| !p.running()).unwrap_or(false);
        if crashed {
            if let Some(p) = pipeline.take() {
                let error = p.error_tail();
                let quick = p.started.elapsed() < Duration::from_secs(8);
                let encoder = p.encoder;
                drop(p);
                failures = if quick { failures + 1 } else { 0 };
                let message = if failures >= 2 && encoder != "libx264" {
                    fallback_encoder = Some("libx264");
                    failures = 0;
                    format!("{} açılamadı, yazılım kodlayıcıya geçildi. ({error})", encoder_label(encoder))
                } else {
                    format!("Kayıt hattı yeniden başlatılıyor: {error}")
                };
                with_live(&live, |s| s.message = message);
                retry_at = Instant::now() + Duration::from_secs(if quick { 3 } else { 1 });
            }
        }

        // Yeni bir oyun açıldıysa (veya yakalanan pencere kapandıysa) hattı ona taşı.
        if pipeline.is_some()
            && session.is_none()
            && closing.is_none()
            && pending.is_empty()
            && last_target_check.elapsed() > Duration::from_secs(2)
        {
            last_target_check = Instant::now();
            let current = pipeline.as_ref().map(|p| p.hwnd).unwrap_or(0);
            let wanted = *preferred.lock().unwrap_or_else(|e| e.into_inner());
            let next = pick_target(&user, wanted);
            let lost = current != 0 && !capture::window_alive(current);
            if next.hwnd != current && (next.known || lost) {
                pipeline = None;
                retry_at = Instant::now();
            }
        }

        if pipeline.is_none() && Instant::now() >= retry_at {
            let wanted = *preferred.lock().unwrap_or_else(|e| e.into_inner());
            let target = pick_target(&user, wanted);
            generation += 1;
            let encoder = fallback_encoder.unwrap_or_else(|| capture::pick_encoder(&user));
            match capture::Pipeline::start(&user, &target, &dir, generation, encoder) {
                Ok(p) => {
                    game = target.game.clone();
                    let message = format!(
                        "{} · anlık tekrar açık · {} · {}x{}",
                        target.game,
                        encoder_label(encoder),
                        p.width,
                        p.height
                    );
                    let in_session = session.is_some();
                    with_live(&live, |s| {
                        s.game = target.game.clone();
                        s.process = target.process.clone();
                        s.hwnd = target.hwnd;
                        if !in_session {
                            s.message = message;
                        }
                    });
                    pipeline = Some(p);
                }
                Err(error) => {
                    failures += 1;
                    retry_at = Instant::now() + Duration::from_secs(3);
                    with_live(&live, |s| s.message = error);
                }
            }
        }

        let segs = capture::list_segments(&dir);
        let current_generation = pipeline.as_ref().map(|p| p.generation);
        let live_key = current_generation.map(|generation| {
            segs.iter()
                .filter(|s| s.generation == generation)
                .last()
                .map(Segment::key)
                .unwrap_or((generation, 0))
        });
        let closed = |mark: (u32, u32)| {
            segs.iter().any(|s| s.key() > mark) || current_generation != Some(mark.0)
        };

        // Bekleyen klipler: olay sonrası süre dolunca, o anki segment kapanınca dışa aktar.
        let now = Instant::now();
        let mut index = 0;
        while index < pending.len() {
            let item = &mut pending[index];
            if now < item.due {
                index += 1;
                continue;
            }
            if item.mark.is_none() {
                item.mark = live_key.or_else(|| segs.last().map(Segment::key));
                item.marked_at = Some(now);
            }
            let ready = match item.mark {
                None => true,
                Some(mark) => {
                    closed(mark)
                        || item
                            .marked_at
                            .is_some_and(|t| t.elapsed() > Duration::from_secs(SEGMENT_SECONDS as u64 + 4))
                }
            };
            if !ready {
                index += 1;
                continue;
            }
            let item = pending.remove(index);
            let result = match item.mark {
                Some(mark) => save_from_segments(&segs, mark, &item.request, &game, &root),
                None => Err("Tampon henüz boş. Birkaç saniye bekle.".into()),
            };
            let _ = item.request.reply.send(result);
        }

        let mut finished: Option<ClosingSession> = None;
        if let Some(close) = closing.as_mut() {
            if close.end.is_none() {
                close.end = live_key.or_else(|| segs.last().map(Segment::key));
                close.marked_at = Instant::now();
            }
            let ready = close.end.map_or(true, closed) || close.marked_at.elapsed() > Duration::from_secs(8);
            if ready {
                finished = closing.take();
            }
        }
        if let Some(close) = finished {
            finish_session(&segs, close.state, close.end, &game, &settings, &clips, &live, &root);
        }

        // Tampon sınırı: oturum ve bekleyen klip parçalarına dokunma.
        if pending.is_empty() {
            let keep = (user.buffer_seconds.clamp(15, 1200) / SEGMENT_SECONDS + 3) as usize;
            let protect = session
                .as_ref()
                .map(|s| s.start)
                .into_iter()
                .chain(closing.as_ref().map(|c| c.state.start))
                .min();
            if segs.len() > keep {
                for segment in &segs[..segs.len() - keep] {
                    if protect.map_or(true, |p| segment.key() < p) {
                        let _ = fs::remove_file(&segment.path);
                    }
                }
            }
        }

        {
            let buffered = pipeline.as_ref().map(|p| {
                let count = segs.iter().filter(|s| s.generation == p.generation).count() as u32;
                (p.started.elapsed().as_secs() as u32).min(count * SEGMENT_SECONDS)
            });
            let session_secs = session.as_ref().map(|s| s.started.elapsed().as_secs() as u32);
            let limit = user.buffer_seconds;
            with_live(&live, |s| {
                s.buffer_seconds = buffered.unwrap_or(0).min(limit);
                if let Some(secs) = session_secs {
                    s.session_seconds = secs;
                }
            });
        }

        thread::sleep(Duration::from_millis(100));
    }

    // Kapanış: ffmpeg'i düzgün durdur, bekleyen işleri bitir, tamponu temizle.
    drop(pipeline.take());
    let segs = capture::list_segments(&dir);
    for item in pending.drain(..) {
        let result = match item.mark.or_else(|| segs.last().map(Segment::key)) {
            Some(mark) => save_from_segments(&segs, mark, &item.request, &game, &root),
            None => Err("Tampon boş.".into()),
        };
        let _ = item.request.reply.send(result);
    }
    if let Some(close) = closing.take() {
        finish_session(&segs, close.state, close.end, &game, &settings, &clips, &live, &root);
    }
    if let Some(state) = session.take() {
        finish_session(&segs, state, None, &game, &settings, &clips, &live, &root);
    }
    clear_dir(&dir);
    with_live(&live, |s| {
        s.mode = "idle".into();
        s.buffer_seconds = 0;
        s.session_seconds = 0;
        s.bookmarks.clear();
        if !s.message.starts_with("Oturum kaydedildi") {
            s.message = "Anlık tekrar kapalı.".into();
        }
    });
}

fn save_from_segments(
    segs: &[Segment],
    mark: (u32, u32),
    request: &SaveRequest,
    game: &str,
    root: &Path,
) -> Result<Clip, String> {
    let wanted = request.before + request.after;
    let mut chosen: Vec<Segment> = segs
        .iter()
        .filter(|s| s.generation == mark.0 && s.index <= mark.1)
        .cloned()
        .collect();
    let count = (wanted / SEGMENT_SECONDS + 2) as usize;
    if chosen.len() > count {
        chosen.drain(..chosen.len() - count);
    }
    let end_time = chosen.last().and_then(Segment::modified).unwrap_or_else(SystemTime::now);
    let after_press = end_time
        .duration_since(request.requested)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0);
    let from_end = request.before as f64 + after_press;
    let id = new_id();
    let output = root.join("clips").join(format!("{id}.mp4"));
    let duration = capture::export(&chosen, &output, Some((from_end, wanted as f64)))?;
    Ok(Clip {
        id,
        title: if request.title.is_empty() { format!("{game} klip") } else { request.title.clone() },
        game: game.into(),
        path: output.to_string_lossy().to_string(),
        created_at: Local::now().to_rfc3339(),
        kind: "clip".into(),
        duration_secs: duration,
        bookmarks: Vec::new(),
        event_type: request.event_type.clone(),
        detail: request.detail.clone(),
        favorite: false,
        captions: Vec::new(),
        coach_note: String::new(),
        uploaded: false,
        thumbnail_path: String::new(),
    })
}

#[allow(clippy::too_many_arguments)]
fn finish_session(
    segs: &[Segment],
    state: SessionState,
    end: Option<(u32, u32)>,
    game: &str,
    settings: &Mutex<UserSettings>,
    clips: &Mutex<Vec<Clip>>,
    live: &Mutex<LiveState>,
    root: &Path,
) {
    let files: Vec<Segment> = segs
        .iter()
        .filter(|s| s.key() >= state.start && end.map_or(true, |e| s.key() <= e))
        .cloned()
        .collect();
    let id = new_id();
    let output = root.join("clips").join(format!("{id}.mp4"));
    match capture::export(&files, &output, None) {
        Ok(duration) => {
            let clip = Clip {
                id,
                title: format!("{game} oturum"),
                game: game.into(),
                path: output.to_string_lossy().to_string(),
                created_at: Local::now().to_rfc3339(),
                kind: "session".into(),
                duration_secs: if duration > 0.0 { duration } else { state.started.elapsed().as_secs_f64() },
                bookmarks: state.bookmarks,
                event_type: "session".into(),
                detail: String::new(),
                favorite: false,
                captions: Vec::new(),
                coach_note: String::new(),
                uploaded: false,
                thumbnail_path: String::new(),
            };
            let stored = store_clip(settings, clips, root, clip);
            crate::emit("clip-saved", &stored);
            crate::emit("notice", format!("Oturum kaydedildi: {}", stored.title));
            with_live(live, |s| {
                s.session_seconds = 0;
                s.bookmarks.clear();
                s.message = "Oturum kaydedildi. Kütüphanede izleyip kırpabilirsin.".into();
            });
        }
        Err(error) => with_live(live, |s| {
            s.session_seconds = 0;
            s.message = format!("Oturum kaydedilemedi: {error}");
        }),
    }
}

fn hidden_command(program: &str) -> Command {
    capture::hidden(program)
}

fn sound_for(settings: &UserSettings, clip: &Clip) -> bool {
    if clip.kind == "screenshot" {
        return settings.sound_shot;
    }
    if clip.kind == "session" {
        return settings.sound_session;
    }
    if clip.event_type == "bookmark" {
        return settings.sound_bookmark;
    }
    if clip.event_type != "replay" && clip.event_type != "manual" && !clip.event_type.is_empty() {
        return settings.sound_autoclip;
    }
    settings.clip_sound
}

fn copy_text(text: &str) {
    let _ = hidden_command("powershell")
        .args(["-NoProfile", "-Command", &format!("Set-Clipboard -Value '{}'", text.replace('\'', ""))])
        .status();
}

fn beep() {
    unsafe {
        #[link(name = "user32")]
        extern "system" {
            fn MessageBeep(kind: u32) -> i32;
        }
        MessageBeep(0);
    }
}

fn escape_drawtext(text: &str) -> String {
    text.chars()
        .filter(|ch| !matches!(ch, ':' | '\'' | '%' | '\\' | '\n' | '\r'))
        .take(80)
        .collect()
}

fn ffmpeg_available() -> bool {
    static READY: OnceLock<bool> = OnceLock::new();
    *READY.get_or_init(|| {
        hidden_command("ffmpeg")
            .arg("-version")
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
    })
}

fn new_id() -> String {
    format!("{}", Local::now().timestamp_millis())
}

fn clips_file(root: &Path) -> PathBuf {
    root.join("clips.json")
}

fn load_clips(root: &Path) -> Vec<Clip> {
    let path = clips_file(root);
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn settings_path() -> PathBuf {
    default_output_dir().join("settings.json")
}

fn load_settings() -> UserSettings {
    fs::read_to_string(settings_path())
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_else(UserSettings::default)
}

fn save_settings_file(settings: &UserSettings) {
    if let Ok(text) = serde_json::to_string_pretty(settings) {
        let _ = fs::create_dir_all(default_output_dir());
        let _ = fs::write(settings_path(), text);
    }
}

fn matches_file(root: &Path) -> PathBuf {
    root.join("matches.json")
}

fn load_matches(root: &Path) -> Vec<MatchRecord> {
    fs::read_to_string(matches_file(root))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn save_matches(root: &Path, matches: &[MatchRecord]) {
    if let Ok(text) = serde_json::to_string_pretty(matches) {
        let _ = fs::write(matches_file(root), text);
    }
}

fn save_clips(root: &Path, clips: &[Clip]) {
    if let Ok(text) = serde_json::to_string_pretty(clips) {
        let _ = fs::write(clips_file(root), text);
    }
}

fn clear_dir(dir: &Path) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let _ = fs::remove_file(entry.path());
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
                replay_wanted: AtomicBool::new(false),
                paused: AtomicBool::new(false),
            }
        }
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
        let engine = Engine::for_test(settings);
        engine.start_replay().unwrap();
        thread::sleep(Duration::from_secs(14));
        println!("live: {}", engine.snapshot().live.message);
        let started = Instant::now();
        let clip = engine.save_clip(6).expect("klip");
        println!("clip {} {:.2}s in {:?}", clip.path, clip.duration_secs, started.elapsed());
        assert!(clip.duration_secs > 4.5 && clip.duration_secs < 9.0, "süre {}", clip.duration_secs);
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
}
