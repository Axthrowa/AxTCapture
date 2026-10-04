use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::collections::HashMap;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use chrono::Local;

use crate::games::resolve_target;
use crate::models::{
    AppSnapshot, Bookmark, Caption, Clip, FeedItem, LiveState, MatchRecord,
    Scoreboard, UserSettings, default_output_dir,
};
use crate::record::{self, Pulse};
use crate::telemetry::GameEvent;

struct SaveRequest {
    seconds: u32,
    title: String,
    event_type: String,
    detail: String,
    reply: Sender<Result<Clip, String>>,
}

enum Cmd {
    Stop,
    Save(SaveRequest),
    Bookmark(String),
}

struct Chunk {
    path: PathBuf,
    seconds: f64,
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
        if self.worker.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
            return Err("Kayıt sürerken ayar değişmez. Önce kaydı durdur.".into());
        }
        let root = PathBuf::from(&next.output_dir);
        fs::create_dir_all(root.join("clips")).map_err(|e| e.to_string())?;
        fs::create_dir_all(root.join("buffer")).map_err(|e| e.to_string())?;
        fs::create_dir_all(root.join("shots")).map_err(|e| e.to_string())?;
        crate::games::set_extra(&next.extra_games);
        *self.settings.lock().unwrap_or_else(|e| e.into_inner()) = next.clone();
        save_settings_file(&next);
        Ok(next)
    }

    pub fn select_window(&self, hwnd: u64) {
        *self.preferred.lock().unwrap_or_else(|e| e.into_inner()) = hwnd;
        if let Ok(target) = resolve_target(hwnd) {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            if live.mode == "idle" {
                live.message = format!(
                    "{} seçildi. Kayıt yalnızca bu pencereyi alır.",
                    target.game
                );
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

    pub fn start_replay(&self) -> Result<(), String> {
        self.spawn(Mode::Replay)
    }

    pub fn start_session(&self) -> Result<(), String> {
        self.spawn(Mode::Session)
    }

    pub fn stop(&self) -> Result<(), String> {
        let worker = self.worker.lock().unwrap_or_else(|e| e.into_inner()).take();
        let Some(worker) = worker else {
            return Ok(());
        };
        let _ = worker.tx.send(Cmd::Stop);
        let _ = worker.handle.join();
        Ok(())
    }

    pub fn save_clip(&self, seconds: u32) -> Result<Clip, String> {
        let tx = {
            let guard = self.worker.lock().unwrap_or_else(|e| e.into_inner());
            guard
                .as_ref()
                .map(|w| w.tx.clone())
                .ok_or("Anlık tekrar kapalı. Önce tekrar arabelleğini aç.")?
        };
        let (reply_tx, reply_rx) = mpsc::channel();
        tx.send(Cmd::Save(SaveRequest {
            seconds,
            title: String::new(),
            event_type: "manual".into(),
            detail: String::new(),
            reply: reply_tx,
        }))
        .map_err(|_| "Kayıt döngüsü kapandı.".to_string())?;
        reply_rx
            .recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Klip kaydı zaman aşımına uğradı.".to_string())?
    }

    pub fn bookmark(&self, label: String) -> Result<(), String> {
        let tx = {
            let guard = self.worker.lock().unwrap_or_else(|e| e.into_inner());
            guard
                .as_ref()
                .map(|w| w.tx.clone())
                .ok_or("Yer imi için oturum kaydı açık olmalı.")?
        };
        tx.send(Cmd::Bookmark(label))
            .map_err(|_| "Kayıt döngüsü kapandı.".to_string())
    }

    pub fn screenshot(&self) -> Result<Clip, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if !settings.screenshots_enabled {
            return Err("Ekran görüntüsü ayarlardan kapalı.".into());
        }
        let game = resolve_target(*self.preferred.lock().unwrap_or_else(|e| e.into_inner()))
            .map(|w| w.game)
            .unwrap_or_else(|_| "Ekran".into());
        let id = new_id();
        let path = PathBuf::from(&settings.output_dir)
            .join("shots")
            .join(format!("{id}.png"));
        record::capture_screenshot(settings.monitor_index, &path, settings.capture_cursor)?;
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
        self.push_clip(clip.clone());
        Ok(clip)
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
        self.push_clip(clip.clone());
        Ok(clip)
    }

    pub fn delete_clip(&self, id: &str) -> Result<(), String> {
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(index) = clips.iter().position(|c| c.id == id) {
            let clip = clips.remove(index);
            let _ = fs::remove_file(clip.path);
            save_clips(&self.output_root(), &clips);
        }
        Ok(())
    }

    fn output_root(&self) -> PathBuf {
        PathBuf::from(&self.settings.lock().unwrap_or_else(|e| e.into_inner()).output_dir)
    }

    fn push_clip(&self, mut clip: Clip) {
        if clip.kind != "screenshot" && clip.thumbnail_path.is_empty() {
            if let Some(thumb) = make_thumbnail(Path::new(&clip.path)) {
                clip.thumbnail_path = thumb.to_string_lossy().to_string();
            }
        }
        self.finish_clip(&clip);
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        clips.insert(0, clip);
        save_clips(&self.output_root(), &clips);
    }

    fn finish_clip(&self, clip: &Clip) {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if settings.allow_sounds && !settings.streamer_mode && sound_for(&settings, clip) {
            beep();
        }
        if settings.copy_on_save {
            copy_text(&clip.path);
        }
        if !settings.sync_dir.trim().is_empty() {
            let dest_dir = PathBuf::from(&settings.sync_dir);
            let _ = fs::create_dir_all(&dest_dir);
            let name = Path::new(&clip.path)
                .file_name()
                .map(|name| dest_dir.join(name));
            if let Some(dest) = name {
                let _ = fs::copy(&clip.path, dest);
            }
        }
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
        self.push_clip(clip.clone());
        clip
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
        self.push_clip(clip.clone());
        Ok(clip)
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
            if settings.auto_buffer && event.in_match && self.worker.lock().unwrap_or_else(|e| e.into_inner()).is_none() {
                let _ = self.start_for_mode(&settings);
            }
            return None;
        }
        if self.worker.lock().unwrap_or_else(|e| e.into_inner()).is_none() {
            if settings.auto_buffer {
                let _ = self.start_for_mode(&settings);
            }
            return None;
        }
        let mode = self.live.lock().unwrap_or_else(|e| e.into_inner()).mode.clone();
        if mode == "session" {
            let _ = self.bookmark(event.title);
            self.mark_clipped(&event.kind);
            self.add_highlight();
            return None;
        }
        self.mark_clipped(&event.kind);
        let seconds = if event.source == "manual" {
            event.seconds.max(5)
        } else {
            settings.pre_roll_seconds.saturating_add(settings.post_roll_seconds).max(8)
        };
        match self.save_labeled(seconds, event.title, event.kind, event.detail) {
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
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let id = new_id();
        let path = PathBuf::from(&settings.output_dir).join("clips").join(format!("{id}.mp4"));
        record::record_for(0, "Ekran", &settings, &path, Duration::from_secs(2), || crate::record::Pulse::Continue)?;
        Ok(Some(self.adopt_file(
            path.to_string_lossy().to_string(),
            format!("İşaret · {label}"),
            if game == "Oyun" { "Counter-Strike 2".into() } else { game },
        )))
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
        if open.is_none() && event.in_match {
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

    fn save_labeled(&self, seconds: u32, title: String, event_type: String, detail: String) -> Result<Clip, String> {
        let tx = {
            let guard = self.worker.lock().unwrap_or_else(|e| e.into_inner());
            guard.as_ref().map(|worker| worker.tx.clone()).ok_or("Tekrar kapalı")?
        };
        let (reply_tx, reply_rx) = mpsc::channel();
        tx.send(Cmd::Save(SaveRequest {
            seconds,
            title,
            event_type,
            detail,
            reply: reply_tx,
        }))
        .map_err(|_| "Kayıt döngüsü kapandı.".to_string())?;
        reply_rx
            .recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Klip kaydı zaman aşımına uğradı.".to_string())?
    }

    fn spawn(&self, mode: Mode) -> Result<(), String> {
        if self.worker.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
            return Err("Zaten bir kayıt açık.".into());
        }
        let (tx, rx) = mpsc::channel();
        let settings = Arc::clone(&self.settings);
        let clips = Arc::clone(&self.clips);
        let live = Arc::clone(&self.live);
        let preferred = Arc::clone(&self.preferred);
        let root = self.output_root();
        let handle = thread::spawn(move || worker(mode, rx, settings, clips, live, preferred, root));
        *self.worker.lock().unwrap_or_else(|e| e.into_inner()) = Some(Worker { tx, handle });
        Ok(())
    }
}

enum Mode {
    Replay,
    Session,
}

fn worker(
    mode: Mode,
    rx: Receiver<Cmd>,
    settings: Arc<Mutex<UserSettings>>,
    clips: Arc<Mutex<Vec<Clip>>>,
    live: Arc<Mutex<LiveState>>,
    preferred: Arc<Mutex<u64>>,
    root: PathBuf,
) {
    match mode {
        Mode::Replay => replay_worker(rx, settings, clips, live, preferred, root),
        Mode::Session => session_worker(rx, settings, clips, live, preferred, root),
    }
}

fn replay_worker(
    rx: Receiver<Cmd>,
    settings: Arc<Mutex<UserSettings>>,
    clips: Arc<Mutex<Vec<Clip>>>,
    live: Arc<Mutex<LiveState>>,
    preferred: Arc<Mutex<u64>>,
    root: PathBuf,
) {
    let buffer_dir = if settings.lock().unwrap_or_else(|e| e.into_inner()).buffer_storage_mode == "ram" {
        std::env::temp_dir().join("axt_buffer")
    } else {
        root.join("buffer")
    };
    let _ = fs::create_dir_all(&buffer_dir);
    clear_dir(&buffer_dir);
    {
        let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
        state.mode = "replay".into();
        state.buffer_seconds = 0;
        state.message = "Anlık tekrar açık. Yalnızca oyun penceresi kaydediliyor.".into();
    }
    let mut chunks: Vec<Chunk> = Vec::new();
    let mut index = 0u32;
    loop {
        let mut parked: Option<Cmd> = None;
        let user = settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let hwnd = *preferred.lock().unwrap_or_else(|e| e.into_inner());
        let target = resolve_target(hwnd).unwrap_or_else(|_| crate::models::WindowInfo {
            hwnd: 0,
            title: "Seçili ekran".into(),
            process: String::new(),
            game: "Seçili ekran".into(),
            known: false,
            foreground: true,
        });
        {
            let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
            state.game = target.game.clone();
            state.process = target.process.clone();
            state.hwnd = target.hwnd;
        }
        index += 1;
        let path = buffer_dir.join(format!("chunk_{index:04}.mp4"));
        let started = Instant::now();
        let recorded = record::record_for(target.hwnd, &target.game, &user, &path, Duration::from_secs(4), || {
            match rx.try_recv() {
                Ok(Cmd::Bookmark(_)) => Pulse::Continue,
                Ok(cmd) => {
                    parked = Some(cmd);
                    Pulse::End
                }
                Err(mpsc::TryRecvError::Empty) => Pulse::Continue,
                Err(mpsc::TryRecvError::Disconnected) => Pulse::End,
            }
        });
        let seconds = started.elapsed().as_secs_f64();
        if recorded.is_ok() && path.exists() {
            chunks.push(Chunk { path, seconds });
            let keep = user.buffer_seconds.max(15) as f64;
            let mut total: f64 = chunks.iter().map(|c| c.seconds).sum();
            while total > keep + 4.0 && chunks.len() > 1 {
                if let Some(old) = chunks.first() {
                    let _ = fs::remove_file(&old.path);
                    total -= old.seconds;
                    chunks.remove(0);
                }
            }
            let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
            state.buffer_seconds = total.min(keep) as u32;
            state.message = format!(
                "{} · son {:.0} sn hazır",
                target.game, total.min(keep)
            );
        } else if let Err(error) = recorded {
            let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
            state.message = error;
        }
        let stop = matches!(parked, Some(Cmd::Stop));
        if let Some(Cmd::Save(request)) = parked {
            let result = export_chunks(&chunks, &request, &target.game, &clips, &root);
            let _ = request.reply.send(result);
        }
        if stop {
            break;
        }
    }
    clear_dir(&buffer_dir);
    let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
    state.mode = "idle".into();
    state.buffer_seconds = 0;
    state.message = "Anlık tekrar durdu.".into();
}

fn session_worker(
    rx: Receiver<Cmd>,
    settings: Arc<Mutex<UserSettings>>,
    clips: Arc<Mutex<Vec<Clip>>>,
    live: Arc<Mutex<LiveState>>,
    preferred: Arc<Mutex<u64>>,
    root: PathBuf,
) {
    let user = settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let hwnd = *preferred.lock().unwrap_or_else(|e| e.into_inner());
    let target = resolve_target(hwnd).unwrap_or_else(|_| crate::models::WindowInfo {
        hwnd: 0,
        title: "Seçili ekran".into(),
        process: String::new(),
        game: "Seçili ekran".into(),
        known: false,
        foreground: true,
    });
    let id = new_id();
    let path = root.join("clips").join(format!("{id}.mp4"));
    let _ = fs::create_dir_all(path.parent().unwrap());
    let bookmarks = Arc::new(Mutex::new(Vec::<Bookmark>::new()));
    {
        let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
        state.mode = "session".into();
        state.game = target.game.clone();
        state.process = target.process.clone();
        state.hwnd = target.hwnd;
        state.session_seconds = 0;
        state.bookmarks.clear();
        state.message = format!("{} oturumu kaydediliyor.", target.game);
    }
    let started = Instant::now();
    let marks = Arc::clone(&bookmarks);
    let live_tick = Arc::clone(&live);
    let game_name = target.game.clone();
    let recorded = record::record_for(target.hwnd, &game_name, &user, &path, Duration::from_secs(60 * 60 * 6), || {
        let elapsed = started.elapsed().as_secs();
        if let Ok(mut state) = live_tick.lock() {
            state.session_seconds = elapsed as u32;
        }
        match rx.try_recv() {
            Ok(Cmd::Bookmark(label)) => {
                let mark = Bookmark {
                    label,
                    seconds: started.elapsed().as_secs_f64(),
                };
                if let Ok(mut state) = live_tick.lock() {
                    state.bookmarks.push(mark.clone());
                }
                marks.lock().unwrap_or_else(|e| e.into_inner()).push(mark);
                Pulse::Continue
            }
            Ok(Cmd::Stop) | Err(mpsc::TryRecvError::Disconnected) => Pulse::End,
            Ok(Cmd::Save(request)) => {
                let _ = request.reply.send(Err("Oturum kaydında anlık klip yerine yer imi kullan.".into()));
                Pulse::Continue
            }
            Err(mpsc::TryRecvError::Empty) => Pulse::Continue,
        }
    });
    if let Err(error) = recorded {
        let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
        state.mode = "idle".into();
        state.message = error;
        return;
    }
    let marks = bookmarks.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let clip = Clip {
        id,
        title: format!("{} oturum", game_name),
        game: game_name,
        path: path.to_string_lossy().to_string(),
        created_at: Local::now().to_rfc3339(),
        thumbnail_path: make_thumbnail(&path).map(|thumb| thumb.to_string_lossy().to_string()).unwrap_or_default(),
        kind: "session".into(),
        duration_secs: started.elapsed().as_secs_f64(),
        bookmarks: marks,
        event_type: "session".into(),
        detail: String::new(),
        favorite: false,
        captions: Vec::new(),
        coach_note: String::new(),
        uploaded: false,
    };
    {
        let mut list = clips.lock().unwrap_or_else(|e| e.into_inner());
        list.insert(0, clip);
        save_clips(&root, &list);
    }
    let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
    state.mode = "idle".into();
    state.session_seconds = 0;
    state.bookmarks.clear();
    state.message = "Oturum kütüphaneye eklendi. İzle ve kırp.".into();
}

fn export_chunks(
    chunks: &[Chunk],
    request: &SaveRequest,
    game: &str,
    clips: &Mutex<Vec<Clip>>,
    root: &Path,
) -> Result<Clip, String> {
    if chunks.is_empty() {
        return Err("Henüz tampon dolmadı. Birkaç saniye bekle.".into());
    }
    let mut selected = Vec::new();
    let mut total = 0.0;
    for chunk in chunks.iter().rev() {
        selected.push(chunk);
        total += chunk.seconds;
        if total >= request.seconds as f64 {
            break;
        }
    }
    selected.reverse();
    let id = new_id();
    let output = root.join("clips").join(format!("{id}.mp4"));
    let _ = fs::create_dir_all(output.parent().unwrap());
    if selected.len() == 1 || !ffmpeg_available() {
        fs::copy(&selected[0].path, &output).map_err(|e| e.to_string())?;
    } else {
        concat_copy(selected.iter().map(|c| c.path.as_path()), &output)?;
    }
    let clip = Clip {
        id,
        title: if request.title.is_empty() { format!("{game} klip") } else { request.title.clone() },
        game: game.into(),
        path: output.to_string_lossy().to_string(),
        created_at: Local::now().to_rfc3339(),
        kind: "clip".into(),
        duration_secs: total.min(request.seconds as f64 + 4.0),
        bookmarks: Vec::new(),
        event_type: request.event_type.clone(),
        detail: request.detail.clone(),
        favorite: false,
        captions: Vec::new(),
        coach_note: String::new(),
        uploaded: false,
            thumbnail_path: String::new(),
    };
    let mut list = clips.lock().unwrap_or_else(|e| e.into_inner());
    list.insert(0, clip.clone());
    save_clips(root, &list);
    Ok(clip)
}

fn concat_copy<'a>(paths: impl Iterator<Item = &'a Path>, output: &Path) -> Result<(), String> {
    let list_path = output.with_extension("txt");
    let mut file = File::create(&list_path).map_err(|e| e.to_string())?;
    for path in paths {
        let normalized = path.to_string_lossy().replace('\\', "/").replace('\'', "'\\''");
        writeln!(file, "file '{normalized}'").map_err(|e| e.to_string())?;
    }
    let status = hidden_command("ffmpeg")
        .args([
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            &list_path.to_string_lossy(),
            "-c",
            "copy",
            &output.to_string_lossy(),
        ])
        .status()
        .map_err(|e| format!("ffmpeg bulunamadı: {e}"))?;
    let _ = fs::remove_file(list_path);
    if !status.success() {
        return Err("Parçalar birleştirilemedi.".into());
    }
    Ok(())
}

fn hidden_command(program: &str) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

fn make_thumbnail(video: &Path) -> Option<PathBuf> {
    let thumb = video.with_extension("jpg");
    let ok = hidden_command("ffmpeg")
        .args(["-y", "-ss", "0", "-i"])
        .arg(video)
        .args(["-frames:v", "1", "-q:v", "3"])
        .arg(&thumb)
        .status()
        .map(|status| status.success())
        .unwrap_or(false);
    if ok && thumb.exists() { Some(thumb) } else { None }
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
