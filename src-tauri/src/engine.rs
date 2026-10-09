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

    /// Bağlı harici klasörlerdeki (OBS, ShadowPlay…) yeni videoları kütüphaneye ekler.
    /// Dosyalar taşınmaz/kopyalanmaz; küçük resimler uygulamanın klasörüne yazılır.
    pub fn scan_linked(&self) -> usize {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if settings.linked_dirs.is_empty() {
            return 0;
        }
        let root = self.output_root();
        let ignored = load_ignored(&root);
        let known: std::collections::HashSet<String> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .map(|c| c.path.to_lowercase())
            .collect();
        let mut found = Vec::new();
        for dir in &settings.linked_dirs {
            let base = PathBuf::from(dir);
            collect_videos(&base, &base, 0, &mut found);
        }
        let thumbs = root.join("clips").join("linked");
        let _ = fs::create_dir_all(&thumbs);
        let mut added = 0;
        for (path, game) in found {
            let text = path.to_string_lossy().to_string();
            if known.contains(&text.to_lowercase()) || ignored.contains(&text) {
                continue;
            }
            // Hâlâ yazılan dosyayı (OBS kaydı sürüyor) atla.
            let Ok(meta) = fs::metadata(&path) else { continue };
            let age = meta.modified().ok().and_then(|m| m.elapsed().ok()).map(|d| d.as_secs()).unwrap_or(0);
            if age < 20 {
                continue;
            }
            let id = format!("ext{}", new_id_unique());
            let duration = capture::probe_duration(&path).unwrap_or(0.0);
            let thumb = thumbs.join(format!("{id}.jpg"));
            let made = hidden_command("ffmpeg")
                .args(["-hide_banner", "-loglevel", "error", "-y", "-ss", &format!("{:.2}", duration / 2.0), "-i"])
                .arg(&path)
                .args(["-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", "-update", "1"])
                .arg(&thumb)
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            let created: chrono::DateTime<Local> = meta.modified().map(chrono::DateTime::from).unwrap_or_else(|_| Local::now());
            let clip = Clip {
                id,
                title: path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
                game,
                path: text,
                created_at: created.to_rfc3339(),
                kind: "clip".into(),
                duration_secs: duration,
                event_type: "import".into(),
                thumbnail_path: if made { thumb.to_string_lossy().to_string() } else { String::new() },
                size_bytes: meta.len(),
                external: true,
                ..Default::default()
            };
            let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            clips.push(clip);
            clips.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            save_clips(&root, &clips);
            added += 1;
            if added >= 40 {
                break; // büyük klasörler sonraki taramalarda tamamlanır
            }
        }
        added
    }

    /// Klibi paylaşım hedefine yükler ve bağlantıyı klibe yazar.
    pub fn share_clip(&self, id: &str, privacy: &str, expiry_days: u32) -> Result<Clip, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let path = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|c| c.id == id)
            .map(|c| PathBuf::from(&c.path))
            .ok_or("Kayıt bulunamadı.")?;
        let privacy = if privacy.is_empty() { settings.share_privacy.as_str() } else { privacy };
        let mut uploaded = crate::cloud::upload(&settings, &path, privacy, expiry_days)?;
        // Herkese açık S3 linkinde Discord önizlemesi için Open Graph sayfası; olmazsa doğrudan video linki kalır.
        if privacy != "private" && settings.share_target == "s3" && !settings.s3_public_base.trim().is_empty() {
            let (title, thumb) = self
                .clips
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .iter()
                .find(|c| c.id == id)
                .map(|c| (c.title.clone(), PathBuf::from(&c.thumbnail_path)))
                .unwrap_or_default();
            let size = capture::probe_size(&path).unwrap_or((1920, 1080));
            if let Ok(page) = crate::cloud::publish_page(&settings, &uploaded.key, &uploaded.url, &title, Some(&thumb), size) {
                uploaded.url = page;
            }
        }
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|c| c.id == id).ok_or("Kayıt bulunamadı.")?;
        clip.share_url = uploaded.url;
        clip.share_key = uploaded.key;
        clip.share_delete_at = uploaded.delete_at;
        clip.share_link_expires = uploaded.link_expires;
        clip.share_privacy = privacy.to_string();
        clip.uploaded = true;
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
    }

    /// Özel (imzalı) bağlantının süresi dolduysa yeniler.
    pub fn refresh_share_link(&self, id: &str) -> Result<Clip, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|c| c.id == id).ok_or("Kayıt bulunamadı.")?;
        if clip.share_key.is_empty() {
            return Err("Bu bağlantı yenilenemez.".into());
        }
        let (url, until) = crate::cloud::refresh_link(&settings, &clip.share_key)?;
        clip.share_url = url;
        clip.share_link_expires = until;
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
    }

    /// Süresi dolan paylaşımları depolamadan siler.
    pub fn expire_shares(&self) -> usize {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let now = chrono::Utc::now();
        let due: Vec<(String, String)> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| !c.share_key.is_empty() && !c.share_delete_at.is_empty())
            .filter(|c| chrono::DateTime::parse_from_rfc3339(&c.share_delete_at).map_or(false, |t| t < now))
            .map(|c| (c.id.clone(), c.share_key.clone()))
            .collect();
        let mut removed = 0;
        for (id, key) in due {
            if crate::cloud::s3_delete(&settings, &key).is_ok() {
                for companion in crate::cloud::companion_keys(&key) {
                    let _ = crate::cloud::s3_delete(&settings, &companion);
                }
                let root = self.output_root();
                let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(clip) = clips.iter_mut().find(|c| c.id == id) {
                    clip.share_url.clear();
                    clip.share_key.clear();
                    clip.share_delete_at.clear();
                    clip.share_link_expires.clear();
                }
                save_clips(&root, &clips);
                removed += 1;
            }
        }
        removed
    }

    /// Seçilen klipleri bir klasöre kopyalar (toplu dışa aktarma).
    pub fn export_clips(&self, ids: &[String], folder: &str) -> Result<usize, String> {
        let dest = PathBuf::from(folder);
        fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        let chosen: Vec<Clip> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| ids.contains(&c.id))
            .cloned()
            .collect();
        let mut copied = 0;
        for clip in chosen {
            let src = PathBuf::from(&clip.path);
            let ext = src.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_else(|| "mp4".into());
            let base: String = clip
                .title
                .chars()
                .map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c })
                .collect::<String>()
                .trim()
                .to_string();
            let base = if base.is_empty() { clip.id.clone() } else { base };
            let mut target = dest.join(format!("{base}.{ext}"));
            let mut n = 2;
            while target.exists() {
                target = dest.join(format!("{base} ({n}).{ext}"));
                n += 1;
            }
            if fs::copy(&src, &target).is_ok() {
                copied += 1;
            }
        }
        Ok(copied)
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

    /// Bu oyunun, verilen andan sonra kaydedilmiş otomatik kliplerinin kapsadığı aralıklar.
    pub fn auto_clip_spans(&self, game: &str, since: SystemTime) -> Vec<(SystemTime, SystemTime)> {
        self.clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| c.game == game && c.kind == "clip" && !matches!(c.event_type.as_str(), "manual" | "replay" | ""))
            .filter_map(|c| {
                let end: SystemTime = chrono::DateTime::parse_from_rfc3339(&c.created_at).ok()?.into();
                (end >= since).then(|| (end - Duration::from_secs_f64(c.duration_secs.max(0.0) + 4.0), end))
            })
            .collect()
    }

    pub fn delete_clip(&self, id: &str) -> Result<(), String> {
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(index) = clips.iter().position(|c| c.id == id) {
            let clip = clips.remove(index);
            if clip.external {
                // Bağlı klasördeki dosyaya dokunma; yeniden taramada geri gelmesin diye yoksay listesine ekle.
                let root = self.output_root();
                let mut ignored = load_ignored(&root);
                if !ignored.contains(&clip.path) {
                    ignored.push(clip.path.clone());
                }
                save_ignored(&root, &ignored);
                let _ = fs::remove_file(&clip.thumbnail_path);
                save_clips(&root, &clips);
                return Ok(());
            }
            let recycle = self.settings.lock().unwrap_or_else(|e| e.into_inner()).use_recycle_bin;
            if recycle {
                let path = clip.path.clone();
                thread::spawn(move || send_to_recycle_bin(&path));
            } else {
                let _ = fs::remove_file(&clip.path);
            }
            if clip.kind != "screenshot" && !clip.thumbnail_path.is_empty() {
                let _ = fs::remove_file(&clip.thumbnail_path);
            }
            let _ = fs::remove_file(PathBuf::from(&clip.path).with_extension("reel.jpg"));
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

    /// Ayarlı şablon varsa klibin düzenlenmiş kopyasını üretip kütüphaneye ekler.
    pub fn auto_edit_clip(&self, id: &str) -> Result<Option<Clip>, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let Some(look) = crate::autoedit::template(&settings.auto_edit) else { return Ok(None) };
        let source = self.clips.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|c| c.id == id).cloned().ok_or("Kayıt bulunamadı.")?;
        let duration = if source.duration_secs > 0.0 { source.duration_secs } else { capture::probe_duration(Path::new(&source.path)).unwrap_or(0.0) };
        let new_id = new_id();
        let output = clips_dir(&settings, &self.output_root()).join(format!("{new_id}.mp4"));
        if crate::autoedit::render(Path::new(&source.path), &output, &source.markers, duration, look).is_err() {
            return Ok(None);
        }
        let clip = Clip {
            id: new_id,
            title: format!("{} · düzenlendi", source.title),
            game: source.game.clone(),
            map: source.map.clone(),
            path: output.to_string_lossy().to_string(),
            created_at: Local::now().to_rfc3339(),
            kind: "clip".into(),
            duration_secs: capture::probe_duration(&output).unwrap_or(0.0),
            event_type: source.event_type.clone(),
            detail: "Otomatik düzenleme".into(),
            people: source.people.clone(),
            hashtags: source.hashtags.clone(),
            ..Default::default()
        };
        Ok(Some(self.push_clip(clip)))
    }

    /// `days` günden eski, sıkıştırılmamış bir klibi yeniden kodlar. (başlık, kazanılan bayt) döner.
    pub fn compress_one(&self, days: u32) -> Option<(String, u64)> {
        let cutoff = Local::now() - chrono::Duration::days(days as i64);
        let candidate = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| !c.compressed && !c.external && matches!(c.kind.as_str(), "clip" | "trim" | "session"))
            .filter(|c| chrono::DateTime::parse_from_rfc3339(&c.created_at).is_ok_and(|t| t < cutoff))
            .find(|c| Path::new(&c.path).exists())
            .cloned()?;
        let result = crate::compress::recompress(Path::new(&candidate.path));
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let stored = clips.iter_mut().find(|c| c.id == candidate.id)?;
        // Başarısız olsa da işaretle: aynı dosya her gece yeniden denenmesin.
        stored.compressed = true;
        if result.is_ok() {
            stored.size_bytes = fs::metadata(&stored.path).map(|m| m.len()).unwrap_or(stored.size_bytes);
        }
        save_clips(&root, &clips);
        result.ok().map(|saved| (candidate.title, saved))
    }

    /// Klibi ölçüp puanlar; dosya yoksa ya da ffmpeg ölçemezse None.
    pub fn score_clip(&self, id: &str) -> Option<f32> {
        let clip = self.clips.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|c| c.id == id).cloned()?;
        let signals = crate::scoring::analyze(Path::new(&clip.path))?;
        let value = crate::scoring::score(&clip, signals);
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let stored = clips.iter_mut().find(|c| c.id == id)?;
        stored.score = Some(value);
        save_clips(&root, &clips);
        Some(value)
    }

    /// Puanı olmayan en yeni `limit` klibi puanlar; puanlanan sayısını döner.
    pub fn score_backlog(&self, limit: usize) -> usize {
        let ids: Vec<String> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| c.score.is_none() && matches!(c.kind.as_str(), "clip" | "trim") && Path::new(&c.path).exists())
            .take(limit)
            .map(|c| c.id.clone())
            .collect();
        ids.iter().filter(|id| self.score_clip(id).is_some()).count()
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
            ..Default::default()
        };
        self.push_clip(clip)
    }

    /// Kayıt klasörü (Videolar\\AxTCapture vb.).
    pub fn output_dir(&self) -> PathBuf {
        self.output_root()
    }

    /// Düzenleyicinin projeler, önbellek ve içe aktarılan dosyalar için klasörü.
    pub fn editor_root(&self) -> PathBuf {
        self.output_root().join("editor")
    }

    /// Düzenleyiciden çıkan dosyayı kütüphaneye ekler (küçük resim ve süre otomatik).
    pub fn adopt_media(&self, path: String, title: String, game: String, kind: &str) -> Clip {
        let clip = Clip {
            id: new_id(),
            title,
            game,
            path,
            created_at: Local::now().to_rfc3339(),
            kind: kind.into(),
            duration_secs: 0.0,
            bookmarks: Vec::new(),
            event_type: if kind == "screenshot" { "screenshot".into() } else { "edit".into() },
            ..Default::default()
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

    fn track_match(&self, event: &GameEvent) {
        if event.kind == "heartbeat" && !event.in_match {
            let finished = {
                let mut open = self.open_match.lock().unwrap_or_else(|e| e.into_inner());
                // Boş oyun adı: oyun penceresi kapandı; açık maç hangi oyunsa bitmiştir.
                if open.as_ref().is_some_and(|record| record.game == event.game || event.game.is_empty()) {
                    let mut record = open.take();
                    if let (Some(record), Some(stats)) = (record.as_mut(), event.stats.as_ref()) {
                        if record.game == event.game {
                            record.stats = stats.clone();
                        }
                    }
                    record
                } else {
                    None
                }
            };
            if let Some(record) = finished {
                self.finish_match(record);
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
                self.finish_match(record);
            }
        }
        if open.is_none() && event.in_match && event.source != "pencere" {
            self.match_events.lock().unwrap_or_else(|e| e.into_inner()).clear();
            if api_source(&event.source) && self.settings.lock().unwrap_or_else(|e| e.into_inner()).match_highlights {
                MATCH_HOLD.store(true, Ordering::SeqCst);
            }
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
                ended_at: String::new(),
                stats: Default::default(),
            });
        }
        if let Some(record) = open.as_mut() {
            record.kills = event.kills;
            record.deaths = event.deaths;
            record.assists = event.assists;
            record.headshots = event.headshots;
            if let Some(stats) = &event.stats {
                record.stats = stats.clone();
            }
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

    fn finish_match(&self, mut record: MatchRecord) {
        let events = std::mem::take(&mut *self.match_events.lock().unwrap_or_else(|e| e.into_inner()));
        // Masaüstü kaydında maç yoktur; ses/ekran olayları oraya maç açmasın.
        let played = record.kills + record.deaths + record.assists + record.stats.rounds + record.highlights > 0;
        if !played || record.game == "Masaüstü" {
            MATCH_HOLD.store(false, Ordering::SeqCst);
            return;
        }
        record.ended_at = Local::now().to_rfc3339();
        let summary = self.settings.lock().unwrap_or_else(|e| e.into_inner()).match_summary;
        if !events.is_empty() || (summary && api_source(&record.source)) {
            let started = chrono::DateTime::parse_from_rfc3339(&record.started_at)
                .map(SystemTime::from)
                .unwrap_or_else(|_| SystemTime::now());
            self.match_jobs.lock().unwrap_or_else(|e| e.into_inner()).push(MatchJob {
                game: record.game.clone(),
                map: record.map.clone(),
                started,
                events,
            });
        } else {
            MATCH_HOLD.store(false, Ordering::SeqCst);
        }
        self.store_match(record);
    }

    pub fn has_match_jobs(&self) -> bool {
        !self.match_jobs.lock().unwrap_or_else(|e| e.into_inner()).is_empty()
    }

    /// Bitmiş maçları işler: biriken olayları kliplere keser, istenirse özet video yapar.
    /// ffmpeg yüzünden uzun sürebilir; arka plan iş parçacığından çağrılır.
    /// Dönen her öğe: (klip, özet videosu mu).
    pub fn process_match_jobs(&self) -> Vec<(Clip, bool)> {
        let jobs = std::mem::take(&mut *self.match_jobs.lock().unwrap_or_else(|e| e.into_inner()));
        let mut made = Vec::new();
        for job in jobs {
            let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
            let timing = settings.for_game(&job.game);
            let before = Duration::from_secs(timing.pre_roll_seconds.max(3) as u64);
            let after = Duration::from_secs(timing.post_roll_seconds.clamp(2, 30) as u64);
            let mut clips = Vec::new();
            for group in group_events(&job.events, before + after) {
                let first = group.first().map(|e| e.0).unwrap_or_else(SystemTime::now);
                let last = group.last().map(|e| e.0).unwrap_or(first);
                let to = last + after;
                let from = (first - before).max(to - Duration::from_secs(90));
                let (kind, title) = group_title(&group, &job.map);
                match self.save_range(from, to, title, kind, "Maç vurgusu".into(), Some(&job.game), &group) {
                    Ok(clip) => {
                        made.push((clip.clone(), false));
                        clips.push(clip);
                    }
                    Err(error) => eprintln!("[maç] vurgu kesilemedi: {error}"),
                }
            }
            if job.events.is_empty() {
                // Normal mod: maç sırasında alınmış otomatik klipler (eskiden yeniye).
                let since = job.started;
                clips = self
                    .clips
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .iter()
                    .filter(|c| c.game == job.game && c.kind == "clip" && !matches!(c.event_type.as_str(), "manual" | "replay" | ""))
                    .filter(|c| chrono::DateTime::parse_from_rfc3339(&c.created_at).map(SystemTime::from).is_ok_and(|t| t >= since))
                    .cloned()
                    .collect();
                clips.sort_by(|a, b| a.created_at.cmp(&b.created_at));
            }
            if settings.match_summary && clips.len() >= 2 {
                let dir = clips_dir(&settings, &self.output_root());
                let output = dir.join(format!("summary-{}.mp4", new_id()));
                if crate::montage::build(&clips, &output).is_ok() {
                    let place = crate::people::pretty_map(&job.map);
                    let title = if place.is_empty() { format!("Maç özeti · {}", job.game) } else { format!("Maç özeti · {place}") };
                    let clip = self.adopt_file(output.to_string_lossy().to_string(), title, job.game.clone());
                    made.push((clip, true));
                }
            }
        }
        if self.open_match.lock().unwrap_or_else(|e| e.into_inner()).is_none() {
            MATCH_HOLD.store(false, Ordering::SeqCst);
        }
        made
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

    /// Başlık, kişi, etiket ve albüm düzenleme.
    pub fn update_clip(
        &self,
        id: &str,
        title: Option<String>,
        people: Option<Vec<String>>,
        hashtags: Option<Vec<String>>,
        albums: Option<Vec<String>>,
    ) -> Result<Clip, String> {
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
        if let Some(title) = title {
            let title = title.trim();
            if !title.is_empty() {
                clip.title = title.chars().take(120).collect();
            }
        }
        if let Some(people) = people {
            clip.people = clean_list(people, false);
            clip.people_edited = true;
        }
        if let Some(tags) = hashtags {
            clip.hashtags = clean_list(tags, true);
        }
        if let Some(albums) = albums {
            clip.albums = clean_list(albums, false);
        }
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
    }

    /// Kişi önerilerini yeniden hesaplar (Steam "birlikte oynananlar" maç bitince yazılır).
    pub fn refresh_people(&self, id: &str) -> Result<Clip, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let (game, created) = {
            let clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            let clip = clips.iter().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
            (clip.game.clone(), clip.created_at.clone())
        };
        let found = crate::people::suggest(&game, crate::people::unix_of(&created), &settings.steam_api_key, false);
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
        let before = clip.people_suggested.len();
        for person in found {
            let dup = clip.people_suggested.iter().any(|p| {
                (!person.steam_id.is_empty() && p.steam_id == person.steam_id) || p.name.eq_ignore_ascii_case(&person.name)
            });
            if !dup {
                clip.people_suggested.push(person);
            }
        }
        let changed = clip.people_suggested.len() != before;
        if changed && settings.auto_tag_friends && !clip.people_edited {
            auto_tag(clip);
        }
        let saved = clip.clone();
        if changed {
            save_clips(&root, &clips);
        }
        Ok(saved)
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
    /// Bu klibe eklenen sonraki olay sayısı.
    merged: u32,
}

/// Birleştirilen olayın isteğine verilen yanıt (klip ilk olayın isteğiyle döner).
pub const MERGED: &str = "Önceki klibe eklendi.";
/// Birleştirilmiş otomatik klibin en uzun hali (saniye).
const MERGE_LIMIT: u64 = 90;
/// PUBG maçı boyunca tutulan kayıt (saniye) ve bunun için gereken en az boş alan.
const MATCH_KEEP_SECONDS: u32 = 45 * 60;
const MATCH_MIN_FREE: u64 = 12 * 1024 * 1024 * 1024;

/// Birleşen klibin başlığını belirleyen öncelik: daha değerli olay başlığı korur.
/// Olayları, aralarındaki boşluk `gap`ten kısa olanlar aynı klibe düşecek şekilde gruplar.
fn group_events(events: &[(SystemTime, String, String)], gap: Duration) -> Vec<Vec<(SystemTime, String, String)>> {
    let mut sorted = events.to_vec();
    sorted.sort_by_key(|e| e.0);
    let mut groups: Vec<Vec<(SystemTime, String, String)>> = Vec::new();
    for event in sorted {
        match groups.last_mut() {
            Some(group) if group.last().is_some_and(|prev| event.0.duration_since(prev.0).unwrap_or_default() <= gap) => group.push(event),
            _ => groups.push(vec![event]),
        }
    }
    groups
}

/// Grup için tür ve başlık: en değerli olay türü; birden çok kill varsa "3K".
fn group_title(group: &[(SystemTime, String, String)], map: &str) -> (String, String) {
    let best = group.iter().max_by_key(|e| event_rank(&e.1));
    let kind = best.map(|e| e.1.clone()).unwrap_or_else(|| "kill".into());
    let kills = group.iter().filter(|e| matches!(e.1.as_str(), "kill" | "headshot" | "ace")).count();
    let place = crate::people::pretty_map(map);
    let place = if place.is_empty() { "Maç".to_string() } else { place };
    let title = if kind == "ace" {
        format!("ACE - {place}")
    } else if kills >= 2 {
        format!("{kills}K - {place}")
    } else {
        best.map(|e| e.2.clone()).filter(|t| !t.is_empty()).unwrap_or_else(|| format!("Vurgu - {place}"))
    };
    (kind, title)
}

fn event_rank(kind: &str) -> u8 {
    match kind {
        "ace" => 6,
        "clutch" => 5,
        "kill" | "headshot" | "goal" => 4,
        "knock" => 3,
        "assist" | "save" | "objective" => 2,
        "death" => 1,
        _ => 0,
    }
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
    // Önceki çalıştırma oturum kaydederken çöktüyse kalan segmentlerden oturumu kurtar.
    recover_session(&dir, &settings, &clips, &root);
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
    let mut webcam_failed = false;
    let mut auto_session = false;
    let mut scanned: (u32, u32) = (0, 0);
    let detecting = Arc::new(AtomicBool::new(false));
    let fired: Arc<Mutex<HashMap<String, Instant>>> = Arc::new(Mutex::new(HashMap::new()));
    let hud = Arc::new(Mutex::new(crate::hud_detect::HudState::default()));

    'run: loop {
        loop {
            match rx.try_recv() {
                Ok(Cmd::Stop) | Err(TryRecvError::Disconnected) => break 'run,
                Err(TryRecvError::Empty) => break,
                Ok(Cmd::Save(request)) => {
                    let now = Instant::now();
                    let due = now + Duration::from_secs(request.after as u64);
                    // Olay sonrası süresi dolmamış otomatik klip varsa yeni olay onu uzatır: art arda
                    // öldürmeler tek klip olur. Klip en fazla MERGE_LIMIT saniyeye kadar büyür.
                    let open = pending.iter_mut().rev().find(|item| {
                        item.mark.is_none() && item.request.after > 0 && request.after > 0 && now < item.due
                    });
                    match open {
                        Some(item)
                            if item.request.before as u64
                                + request.requested.duration_since(item.request.requested).map(|d| d.as_secs()).unwrap_or(0)
                                + request.after as u64
                                <= MERGE_LIMIT =>
                        {
                            let elapsed = request.requested.duration_since(item.request.requested).map(|d| d.as_secs()).unwrap_or(0);
                            item.request.after = (elapsed as u32 + request.after).max(item.request.after);
                            item.due = item.due.max(due);
                            item.merged += 1;
                            if event_rank(&request.event_type) >= event_rank(&item.request.event_type) {
                                item.request.title = request.title.clone();
                                item.request.event_type = request.event_type.clone();
                                item.request.detail = request.detail.clone();
                            }
                            let _ = request.reply.send(Err(MERGED.into()));
                        }
                        _ => pending.push(PendingSave { request, due, mark: None, marked_at: None, merged: 0 }),
                    }
                }
                Ok(Cmd::SaveRange(request)) => {
                    let result = save_range(&capture::list_segments(&dir), &request, &game, &clips_dir(&user, &root));
                    let _ = request.reply.send(result);
                }
                Ok(Cmd::Bookmark(label)) => {
                    if let Some(state) = session.as_mut() {
                        let mark = Bookmark { label, seconds: state.started.elapsed().as_secs_f64() };
                        with_live(&live, |s| s.bookmarks.push(mark.clone()));
                        state.bookmarks.push(mark);
                        write_session_marker(&dir, state, &game);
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
                        if let Some(state) = session.as_ref() {
                            write_session_marker(&dir, state, &game);
                        }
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
                let camera_error = p.webcam_failed();
                let quick = p.started.elapsed() < Duration::from_secs(8);
                let encoder = p.encoder;
                drop(p);
                failures = if quick { failures + 1 } else { 0 };
                // Kamera açıkken hat hemen düştüyse ve günlükte dshow geçiyorsa kamerasız devam et.
                let camera = user.webcam_mode != "off" && !webcam_failed && quick && camera_error;
                let message = if camera {
                    webcam_failed = true;
                    failures = 0;
                    format!("Kamera açılamadı, kamerasız devam ediliyor. ({error})")
                } else if failures >= 2 && encoder != "libx264" {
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
            let idle_now = !user.capture_without_game && !next.known;
            if next.hwnd != current && (next.known || lost || idle_now) {
                pipeline = None;
                retry_at = Instant::now();
            }
        }

        if pipeline.is_none() && Instant::now() >= retry_at {
            let wanted = *preferred.lock().unwrap_or_else(|e| e.into_inner());
            let target = pick_target(&user, wanted);
            // Oyun ayarında kayıt kapalıysa ya da "oyun yokken kaydetme" seçiliyse bekle.
            let idle = if user.capture_off(&target.game) {
                Some(format!("{} için kayıt kapalı (oyun ayarı).", target.game))
            } else if !user.capture_without_game && !target.known {
                Some("Oyun bekleniyor · oyun yokken kayıt kapalı.".to_string())
            } else {
                None
            };
            if let Some(reason) = idle {
                retry_at = Instant::now() + Duration::from_secs(2);
                with_live(&live, |s| {
                    if s.message != reason {
                        s.message = reason;
                    }
                    s.buffer_seconds = 0;
                });
                if auto_session {
                    if let Some(state) = session.take() {
                        closing = Some(ClosingSession { state, end: None, marked_at: Instant::now() });
                    }
                    auto_session = false;
                }
            }
        }
        if pipeline.is_none() && Instant::now() >= retry_at {
            let wanted = *preferred.lock().unwrap_or_else(|e| e.into_inner());
            let target = pick_target(&user, wanted);
            let mut effective = user.for_game(&target.game);
            if webcam_failed {
                effective.webcam_mode = "off".into();
            }
            generation += 1;
            let encoder = fallback_encoder.unwrap_or_else(|| capture::pick_encoder(&effective));
            match capture::Pipeline::start(&effective, &target, &dir, generation, encoder) {
                Ok(p) => {
                    // Oyun ayarı "uzun kayıt" ise bu oyun açıkken oturum kendiliğinden sürer.
                    let wants_session = user.profile(&target.game).is_some_and(|pr| pr.recording_mode == "session");
                    if wants_session && session.is_none() && closing.is_none() {
                        session = Some(SessionState { start: (generation, 0), started: Instant::now(), bookmarks: Vec::new() });
                        if let Some(state) = session.as_ref() {
                            write_session_marker(&dir, state, &game);
                        }
                        auto_session = true;
                        with_live(&live, |s| {
                            s.mode = "session".into();
                            s.session_seconds = 0;
                            s.bookmarks.clear();
                        });
                    } else if !wants_session && auto_session {
                        if let Some(state) = session.take() {
                            closing = Some(ClosingSession { state, end: None, marked_at: Instant::now() });
                        }
                        auto_session = false;
                    }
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

        // Ekran algılama: bu oyunun şablonları varsa yeni kapanan segmentin anahtar karelerini tara.
        if let Some(generation) = current_generation {
            let closed_latest = segs
                .iter()
                .filter(|s| s.generation == generation)
                .rev()
                .nth(1)
                .cloned();
            if let Some(segment) = closed_latest {
                let triggers: Vec<_> = user
                    .screen_triggers
                    .iter()
                    .filter(|t| t.enabled && t.game.eq_ignore_ascii_case(&game) && !t.template.is_empty())
                    .cloned()
                    .collect();
                let builtin = user.hud_detect && crate::hud_detect::supports(&game);
                if segment.key() > scanned && (builtin || !triggers.is_empty()) && !detecting.swap(true, Ordering::SeqCst) {
                    scanned = segment.key();
                    let busy = Arc::clone(&detecting);
                    let fired = Arc::clone(&fired);
                    let hud = Arc::clone(&hud);
                    let game_name = game.clone();
                    thread::spawn(move || {
                        // Yerleşik HUD algılayıcısı (PUBG öldürme/yere yıkma).
                        if builtin {
                            let mut state = hud.lock().unwrap_or_else(|e| e.into_inner());
                            let found = crate::hud_detect::scan_segment(&segment.path, &game_name, &mut state).unwrap_or_default();
                            drop(state);
                            for event in found {
                                crate::telemetry::report(GameEvent {
                                    game: game_name.clone(),
                                    map: String::new(),
                                    kind: event.kind.into(),
                                    title: event.title.clone(),
                                    detail: "ekrandan algılandı".into(),
                                    seconds: 0,
                                    kills: 0,
                                    deaths: 0,
                                    assists: 0,
                                    headshots: 0,
                                    in_match: true,
                                    source: "ekran".into(),
                                    hwnd: 0,
                                    stats: None,
                                });
                            }
                        }
                        for trigger in triggers {
                            let Ok(score) = crate::screen_detect::score(&segment.path, &trigger) else { continue };
                            if score < trigger.threshold {
                                continue;
                            }
                            let mut last = fired.lock().unwrap_or_else(|e| e.into_inner());
                            let ready = last.get(&trigger.id).map_or(true, |t| t.elapsed() > Duration::from_secs(trigger.cooldown as u64));
                            if !ready {
                                continue;
                            }
                            last.insert(trigger.id.clone(), Instant::now());
                            drop(last);
                            let title = if trigger.label.is_empty() { "Ekrandan algılandı".to_string() } else { trigger.label.clone() };
                            crate::telemetry::report(GameEvent {
                                game: game_name.clone(),
                                map: String::new(),
                                kind: trigger.event.clone(),
                                title,
                                detail: format!("eşleşme %{:.0}", score * 100.0),
                                seconds: 0,
                                kills: 0,
                                deaths: 0,
                                assists: 0,
                                headshots: 0,
                                in_match: true,
                                source: "ekran".into(),
                                hwnd: 0,
                                stats: None,
                            });
                        }
                        busy.store(false, Ordering::SeqCst);
                    });
                }
            }
        }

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
            let mut item = pending.remove(index);
            if item.merged > 0 {
                let count = format!("{} olay", item.merged + 1);
                item.request.detail = if item.request.detail.is_empty() { count } else { format!("{} · {count}", item.request.detail) };
            }
            let result = match item.mark {
                Some(mark) => save_from_segments(&segs, mark, &item.request, &game, &clips_dir(&user, &root)),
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
            remove_session_marker(&dir);
        }

        // Tampon sınırı: oturum ve bekleyen klip parçalarına dokunma.
        if pending.is_empty() {
            let mut keep_seconds = user.buffer_seconds.clamp(15, 1200);
            // PUBG maç sonu analizi: olaylar maç bitince okunur, kayıt maç boyunca tutulur (diskte yer varsa).
            if MATCH_HOLD.load(Ordering::SeqCst) || (user.pubg_replay && crate::hud_detect::supports(&game)) {
                let free = crate::devices::free_bytes(&dir).unwrap_or(0);
                if free > MATCH_MIN_FREE {
                    keep_seconds = keep_seconds.max(MATCH_KEEP_SECONDS);
                }
            }
            let keep = (keep_seconds / SEGMENT_SECONDS + 3) as usize;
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
            Some(mark) => save_from_segments(&segs, mark, &item.request, &game, &clips_dir(&user, &root)),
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
    remove_session_marker(&dir);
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

/// Zaman aralığını kapsayan segmentlerden klip. Segmentin değişme zamanı bitiş anıdır.
fn save_range(segs: &[Segment], request: &RangeRequest, game: &str, out_dir: &Path) -> Result<Clip, String> {
    let span = Duration::from_secs(SEGMENT_SECONDS as u64);
    let timed: Vec<(Segment, SystemTime)> = segs
        .iter()
        .filter(|s| s.index > 0)
        .filter_map(|s| s.modified().map(|end| (s.clone(), end)))
        .filter(|(_, end)| *end >= request.from && *end <= request.to + span)
        .collect();
    // Tek kuşak (çözünürlük/kodlayıcı aynı): olayın düştüğü kuşak.
    let generation = timed
        .iter()
        .find(|(_, end)| *end >= request.to)
        .or_else(|| timed.last())
        .map(|(s, _)| s.generation)
        .ok_or("Bu anın kaydı tamponda yok (maç kaydı tutulmamış olabilir).")?;
    let chosen: Vec<(Segment, SystemTime)> = timed.into_iter().filter(|(s, _)| s.generation == generation).collect();
    let first_start = chosen.first().map(|(_, end)| *end - span).ok_or("Kayıt bulunamadı.")?;
    let last_end = chosen.last().map(|(_, end)| *end).ok_or("Kayıt bulunamadı.")?;
    let from = request.from.max(first_start);
    let to = request.to.min(last_end);
    let length = to.duration_since(from).map(|d| d.as_secs_f64()).unwrap_or(0.0);
    if length < 2.0 {
        return Err("Bu anın kaydı çok kısa.".into());
    }
    let from_end = last_end.duration_since(from).map(|d| d.as_secs_f64()).unwrap_or(length);
    let segments: Vec<Segment> = chosen.into_iter().map(|(s, _)| s).collect();
    let id = new_id();
    let output = out_dir.join(format!("{id}.mp4"));
    let duration = capture::export(&segments, &output, Some((from_end, length)))?;
    Ok(Clip {
        id,
        title: request.title.clone(),
        game: game.into(),
        path: output.to_string_lossy().to_string(),
        created_at: Local::now().to_rfc3339(),
        kind: "clip".into(),
        duration_secs: duration,
        event_type: request.event_type.clone(),
        detail: request.detail.clone(),
        ..Default::default()
    })
}

fn save_from_segments(
    segs: &[Segment],
    mark: (u32, u32),
    request: &SaveRequest,
    game: &str,
    out_dir: &Path,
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
    let output = out_dir.join(format!("{id}.mp4"));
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
        ..Default::default()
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
    let user = settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let output = clips_dir(&user, root).join(format!("{id}.mp4"));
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
                markers: state
                    .bookmarks
                    .iter()
                    .map(|b| Marker { seconds: b.seconds, kind: "bookmark".into(), label: b.label.clone() })
                    .collect(),
                bookmarks: state.bookmarks,
                event_type: "session".into(),
                detail: String::new(),
                favorite: false,
                captions: Vec::new(),
                coach_note: String::new(),
                uploaded: false,
                thumbnail_path: String::new(),
                ..Default::default()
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

/// Süren oturum kaydının izi: uygulama çökerse bir sonraki açılışta segmentlerden kurtarılır.
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionMarker {
    start: (u32, u32),
    game: String,
    started_at: String,
    bookmarks: Vec<Bookmark>,
}

fn session_marker(dir: &Path) -> PathBuf {
    dir.join("session.json")
}

fn write_session_marker(dir: &Path, state: &SessionState, game: &str) {
    let started = chrono::Duration::from_std(state.started.elapsed()).unwrap_or_default();
    let marker = SessionMarker {
        start: state.start,
        game: game.to_string(),
        started_at: (Local::now() - started).to_rfc3339(),
        bookmarks: state.bookmarks.clone(),
    };
    if let Ok(text) = serde_json::to_string(&marker) {
        let _ = fs::write(session_marker(dir), text);
    }
}

fn remove_session_marker(dir: &Path) {
    let _ = fs::remove_file(session_marker(dir));
}

/// Çökmeden kalan oturumu dışa aktarır. Son segment yarım yazılmış olabilir; dışa aktarma
/// başarısız olursa onsuz yeniden denenir.
fn recover_session(dir: &Path, settings: &Mutex<UserSettings>, clips: &Mutex<Vec<Clip>>, root: &Path) -> Option<Clip> {
    let marker: SessionMarker = serde_json::from_str(&fs::read_to_string(session_marker(dir)).ok()?).ok()?;
    remove_session_marker(dir);
    let mut files: Vec<Segment> = capture::list_segments(dir).into_iter().filter(|s| s.key() >= marker.start).collect();
    let user = settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let id = new_id();
    let output = clips_dir(&user, root).join(format!("{id}.mp4"));
    let mut result = capture::export(&files, &output, None);
    if result.is_err() && files.len() > 1 {
        files.pop();
        result = capture::export(&files, &output, None);
    }
    let duration = result.ok()?;
    let clip = Clip {
        id,
        title: format!("{} oturum (kurtarıldı)", marker.game),
        game: marker.game,
        path: output.to_string_lossy().to_string(),
        created_at: marker.started_at,
        kind: "session".into(),
        duration_secs: duration,
        markers: marker
            .bookmarks
            .iter()
            .map(|b| Marker { seconds: b.seconds, kind: "bookmark".into(), label: b.label.clone() })
            .collect(),
        bookmarks: marker.bookmarks,
        event_type: "session".into(),
        ..Default::default()
    };
    let stored = store_clip(settings, clips, root, clip);
    crate::emit("clip-saved", &stored);
    crate::emit("notice", format!("Yarıda kalan oturum kurtarıldı: {}", stored.title));
    Some(stored)
}

/// Dosyayı Windows Geri Dönüşüm Kutusu'na taşır; başarısız olursa kalıcı siler.
fn send_to_recycle_bin(path: &str) {
    let script = format!(
        "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('{}','OnlyErrorDialogs','SendToRecycleBin')",
        path.replace('\'', "''")
    );
    let ok = hidden_command("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if !ok || Path::new(path).exists() {
        let _ = fs::remove_file(path);
    }
}

fn ignored_file(root: &Path) -> PathBuf {
    root.join("ignored.json")
}

fn load_ignored(root: &Path) -> Vec<String> {
    fs::read_to_string(ignored_file(root)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save_ignored(root: &Path, list: &[String]) {
    if let Ok(text) = serde_json::to_string_pretty(list) {
        let _ = fs::write(ignored_file(root), text);
    }
}

/// Bağlı klasörde videoları bulur (3 seviye). Alt klasör adı oyun adı sayılır (ShadowPlay düzeni).
fn collect_videos(base: &Path, dir: &Path, depth: u32, out: &mut Vec<(PathBuf, String)>) {
    if depth > 2 || out.len() > 4000 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_videos(base, &path, depth + 1, out);
            continue;
        }
        let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !matches!(ext.as_str(), "mp4" | "mkv" | "mov" | "webm") {
            continue;
        }
        let game = if path.parent() == Some(base) {
            "Harici kayıt".to_string()
        } else {
            path.parent()
                .and_then(|p| p.file_name())
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "Harici kayıt".into())
        };
        out.push((path, game));
    }
}

fn new_id_unique() -> String {
    use std::sync::atomic::AtomicU64;
    static SEQ: AtomicU64 = AtomicU64::new(0);
    format!("{}{:03}", Local::now().timestamp_millis(), SEQ.fetch_add(1, Ordering::Relaxed) % 1000)
}

/// Klip klasörü; birincil diskte `min_free_gb`'dan az yer varsa yedek klasör.
fn clips_dir(user: &UserSettings, root: &Path) -> PathBuf {
    let primary = root.join("clips");
    let min = user.min_free_gb as u64 * 1_000_000_000;
    if user.fallback_dir.trim().is_empty() || min == 0 {
        return primary;
    }
    match crate::devices::free_bytes(root) {
        Some(free) if free < min => {
            let alt = PathBuf::from(user.fallback_dir.trim()).join("clips");
            // Yedek klasörde en az birincil disk kadar yer varsa oraya yaz.
            // (Aynı diskteyse boş alan ölçümler arasında oynayabilir; küçük pay bırak.)
            let margin = free / 100 + 64 * 1024 * 1024;
            if crate::devices::free_bytes(&alt).map_or(false, |f| f + margin >= free) && fs::create_dir_all(&alt).is_ok() {
                alt
            } else {
                primary
            }
        }
        _ => primary,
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

pub(crate) fn copy_text(text: &str) {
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
    let mut clips: Vec<Clip> = fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    for clip in &mut clips {
        if clip.size_bytes == 0 {
            clip.size_bytes = fs::metadata(&clip.path).map(|m| m.len()).unwrap_or(0);
        }
    }
    clips
}

fn settings_path() -> PathBuf {
    default_output_dir().join("settings.json")
}

pub(crate) fn load_settings() -> UserSettings {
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
