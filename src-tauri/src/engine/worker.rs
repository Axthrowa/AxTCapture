//! Kayıt döngüsü: tek ffmpeg hattı segment yazar; klipler, aralıklar ve oturumlar
//! bu segmentlerden çıkarılır. Oturum izi ve çökme kurtarma da burada.

use super::*;

#[derive(Clone)]
pub(super) struct SessionState {
    pub(super) start: (u32, u32),
    pub(super) started: Instant,
    pub(super) bookmarks: Vec<Bookmark>,
}

pub(super) struct PendingSave {
    pub(super) request: SaveRequest,
    pub(super) due: Instant,
    pub(super) mark: Option<(u32, u32)>,
    pub(super) marked_at: Option<Instant>,
    /// Bu klibe eklenen sonraki olay sayısı.
    pub(super) merged: u32,
}

/// Birleştirilen olayın isteğine verilen yanıt (klip ilk olayın isteğiyle döner).
pub const MERGED: &str = "Önceki klibe eklendi.";
/// Birleştirilmiş otomatik klibin en uzun hali (saniye).
pub(super) const MERGE_LIMIT: u64 = 90;
/// PUBG maçı boyunca tutulan kayıt (saniye) ve bunun için gereken en az boş alan.
pub(super) const MATCH_KEEP_SECONDS: u32 = 45 * 60;
pub(super) const MATCH_FULL_SECONDS: u32 = 100 * 60;
pub(super) const MATCH_MIN_FREE: u64 = 12 * 1024 * 1024 * 1024;

/// Birleşen klibin başlığını belirleyen öncelik: daha değerli olay başlığı korur.
/// Olayları, aralarındaki boşluk `gap`ten kısa olanlar aynı klibe düşecek şekilde gruplar.
pub(super) fn group_events(events: &[(SystemTime, String, String)], gap: Duration) -> Vec<Vec<(SystemTime, String, String)>> {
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
pub(super) fn group_title(group: &[(SystemTime, String, String)], map: &str) -> (String, String) {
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

pub(super) fn event_rank(kind: &str) -> u8 {
    match kind {
        // Maç sonu en üstte: son kill klibiyle birleşirse klip "maç sonu" olarak kalır (montajın sonu).
        "matchend" | "win" => 7,
        "ace" => 6,
        "clutch" => 5,
        "kill" | "headshot" | "goal" => 4,
        "knock" => 3,
        "assist" | "save" | "objective" => 2,
        "death" => 1,
        _ => 0,
    }
}

pub(super) struct ClosingSession {
    pub(super) state: SessionState,
    pub(super) end: Option<(u32, u32)>,
    pub(super) marked_at: Instant,
    /// Oturum dosyasını yazan iş. Bitene dek oturum kapanıyor sayılır, segmentleri silinmez.
    pub(super) job: Option<thread::JoinHandle<()>>,
}

impl ClosingSession {
    fn new(state: SessionState) -> Self {
        ClosingSession { state, end: None, marked_at: Instant::now(), job: None }
    }
}

pub(super) fn desktop_target() -> WindowInfo {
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
pub(super) fn pick_target(user: &UserSettings, preferred: u64) -> WindowInfo {
    resolve_target(preferred)
        .ok()
        .filter(|target| target.known || (preferred != 0 && capture::window_mode(user)))
        .or_else(|| resolve_target(0).ok())
        .unwrap_or_else(desktop_target)
}

/// Oyun yokken kayıt kapalıysa ve ortada oyun yoksa beklenir. Kullanıcının elle seçtiği pencere
/// (`picked`) listede olmasa da oyun sayılır.
pub(super) fn waits_for_game(user: &UserSettings, target: &WindowInfo, picked: bool) -> bool {
    !user.capture_without_game && !target.known && !picked
}

pub(super) fn encoder_label(encoder: &str) -> &'static str {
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
        "h264_mf" => "Windows H.264 (CPU)",
        _ => "x264 (CPU)",
    }
}

pub(super) fn with_live(live: &Mutex<LiveState>, edit: impl FnOnce(&mut LiveState)) {
    let mut state = live.lock().unwrap_or_else(|e| e.into_inner());
    edit(&mut state);
}

pub(super) fn buffer_dir(user: &UserSettings, root: &Path) -> PathBuf {
    if user.buffer_storage_mode == "ram" {
        std::env::temp_dir().join("axt_buffer")
    } else {
        root.join("buffer")
    }
}

/// Anlık tekrar + oturum kaydı döngüsü. Tek ffmpeg hattı sürekli segment yazar;
/// klip ve oturumlar bu segmentlerden yeniden kodlamadan çıkarılır.
pub(super) fn capture_worker(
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
    let mut start_requested = false;
    let mut restart_requested = false;
    let mut last_target_check = Instant::now();
    let mut game = String::from("Masaüstü");
    let mut saw_game_at = Instant::now();
    let mut fallback_done = false;
    let mut silence_told = false;
    let mut webcam_failed = false;
    let mut auto_session = false;
    let mut scanned: (u32, u32) = (0, 0);
    let detecting = Arc::new(AtomicBool::new(false));
    let fired: Arc<Mutex<HashMap<String, Instant>>> = Arc::new(Mutex::new(HashMap::new()));
    let hud = Arc::new(Mutex::new(crate::hud_detect::HudState::default()));
    let mut segs: Vec<Segment> = Vec::new();
    let mut segs_at: Option<Instant> = None;
    let mut disk_checked: Option<Instant> = None;
    let mut disk_full = false;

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
                Ok(Cmd::Bookmark { label, kind }) => {
                    if let Some(state) = session.as_mut() {
                        let mark = Bookmark { label, seconds: state.started.elapsed().as_secs_f64(), kind };
                        with_live(&live, |s| s.bookmarks.push(mark.clone()));
                        state.bookmarks.push(mark);
                        write_session_marker(&dir, state, &game);
                    }
                }
                Ok(Cmd::SessionStart) => start_requested = true,
                Ok(Cmd::SessionStop) => {
                    start_requested = false;
                    if let Some(state) = session.take() {
                        closing = Some(ClosingSession::new(state));
                        with_live(&live, |s| {
                            s.mode = "replay".into();
                            s.message = "Oturum dosyası hazırlanıyor…".into();
                        });
                    }
                }
                Ok(Cmd::Restart) => restart_requested = true,
            }
        }

        // Önceki oturumun dosyası hâlâ yazılıyorsa istek o bitene kadar bekler.
        if start_requested && closing.is_none() {
            start_requested = false;
            if disk_full {
                with_live(&live, |s| s.message = DISK_FULL.into());
            } else if session.is_none() {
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

        if restart_requested && session.is_none() && closing.is_none() && pending.is_empty() {
            restart_requested = false;
            fallback_encoder = None;
            failures = 0;
            pipeline = None;
            retry_at = Instant::now();
        }
        // Döngünün kendi kararları (ekran tetikleyicileri, PUBG, oyun yokken kayıt, oyun profilleri,
        // yedek klasör) kaydedilen ayarları hemen görsün. Çalışan hat bundan etkilenmez; onu
        // yeniden kurmak capture_key değişince gelen Restart'ın işi.
        user = settings.lock().unwrap_or_else(|e| e.into_inner()).clone();

        // Disk dolmadan dur: dolu diskte hem kayıt hem oyunun kendisi yazamaz.
        if disk_checked.map_or(true, |t| t.elapsed() > Duration::from_secs(5)) {
            disk_checked = Some(Instant::now());
            let recording = if session.is_some() { super::cleanup::dir_size(&dir) } else { 0 };
            let low = disk_low(crate::devices::free_bytes(&dir), crate::devices::free_bytes(&clips_dir(&user, &root)), recording);
            if low && !disk_full {
                crate::emit("notice", DISK_FULL);
            }
            disk_full = low;
        }
        if disk_full {
            if let Some(state) = session.take() {
                closing = Some(ClosingSession::new(state));
                auto_session = false;
                with_live(&live, |s| {
                    s.mode = "replay".into();
                    s.message = "Disk dolmak üzere: oturum durduruldu, dosyası hazırlanıyor…".into();
                });
            } else if pipeline.is_some() && closing.is_none() && pending.is_empty() {
                pipeline = None;
                retry_at = Instant::now();
            }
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
                } else if failures >= 2 && encoder != crate::ffmpeg::software_h264() {
                    fallback_encoder = Some(crate::ffmpeg::software_h264());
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
            && (session.is_none() || auto_session)
            && closing.is_none()
            && pending.is_empty()
            && last_target_check.elapsed() > Duration::from_secs(2)
        {
            last_target_check = Instant::now();
            let current = pipeline.as_ref().map(|p| p.hwnd).unwrap_or(0);
            let wanted = *preferred.lock().unwrap_or_else(|e| e.into_inner());
            let next = pick_target(&user, wanted);
            let lost = current != 0 && !capture::window_alive(current);
            let idle_now = waits_for_game(&user, &next, capture::window_alive(wanted));
            // Kendiliğinden açılan oturum sürerken yalnızca oyun penceresi kapanınca hat taşınır (oturum orada biter).
            let moving = if session.is_some() { lost } else { next.known || lost || idle_now };
            if next.hwnd != current && moving {
                pipeline = None;
                retry_at = Instant::now();
            }
        }

        if pipeline.is_none() && Instant::now() >= retry_at {
            let wanted = *preferred.lock().unwrap_or_else(|e| e.into_inner());
            let target = pick_target(&user, wanted);
            // Oyun ayarında kayıt kapalıysa ya da "oyun yokken kaydetme" seçiliyse bekle.
            let idle = if disk_full {
                Some(DISK_FULL.to_string())
            } else if user.capture_off(&target.game) {
                Some(format!("{} için kayıt kapalı (oyun ayarı).", target.game))
            } else if waits_for_game(&user, &target, capture::window_alive(wanted)) {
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
                        closing = Some(ClosingSession::new(state));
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
                    // Oyun ayarı "uzun kayıt" ya da genel "tüm oturumu kaydet" açıksa bu oyun açıkken oturum kendiliğinden sürer.
                    let wants_session = !disk_full && user.wants_session(&target.game, target.known);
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
                            closing = Some(ClosingSession::new(state));
                        }
                        auto_session = false;
                    }
                    if target.game != game {
                        saw_game_at = Instant::now();
                        fallback_done = false;
                        silence_told = false;
                        crate::telemetry::reset_feed();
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
                        if s.game != target.game || s.game_since.is_empty() {
                            s.game_since = Local::now().to_rfc3339();
                        }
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

        // Kaynak hiç veri yollamıyorsa sessizce klipsiz kalmak yerine bir kez haber ver.
        const SILENCE: Duration = Duration::from_secs(300);
        if pipeline.is_some() && !silence_told && saw_game_at.elapsed() > SILENCE && crate::telemetry::feed_silent(SILENCE) {
            silence_told = true;
            if let Some(hint) = crate::telemetry::silence_hint(&game).filter(|_| user.auto_capture_events) {
                crate::emit("notice", hint);
            }
        }

        // Olay kaynağı (GSI / API / log / ekran) susarsa maç vurgusu ve tüm maç, uzun kayda düşer.
        if pipeline.is_some()
            && !disk_full
            && session.is_none()
            && closing.is_none()
            && !fallback_done
            && user.event_fallback_session
            && game != "Masaüstü"
            && !game.is_empty()
            && matches!(user.match_capture(&game), "events" | "full")
            && saw_game_at.elapsed() > Duration::from_secs(180)
            && crate::telemetry::feed_silent(Duration::from_secs(180))
        {
            fallback_done = true;
            if let Some(generation) = pipeline.as_ref().map(|p| p.generation) {
                let state = SessionState { start: (generation, 0), started: Instant::now(), bookmarks: Vec::new() };
                write_session_marker(&dir, &state, &game);
                session = Some(state);
                auto_session = true;
                let notice = format!("{game} · olay kaynağı kesildi, tüm oturum kaydına geçildi");
                with_live(&live, |s| {
                    s.mode = "session".into();
                    s.session_seconds = 0;
                    s.message = notice;
                });
            }
        }

        // Tampon klasörü her turda (100 ms) taranmaz: bekleyen klip ya da kapanan oturum yokken
        // yarım saniyede bir yeter (uzun tamponda binlerce dosya olabilir).
        let fresh = !pending.is_empty() || closing.is_some() || segs_at.map_or(true, |t| t.elapsed() >= Duration::from_millis(500));
        if fresh {
            segs = capture::list_segments(&dir);
            segs_at = Some(Instant::now());
        }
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
        if let Some(generation) = current_generation.filter(|_| fresh) {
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
                    let hud_assists = user.pubg_hud_assist;
                    thread::spawn(move || {
                        // Segment tek ffmpeg süreciyle bir kez çözülür; tüm bölgeler oradan gelir.
                        let found = crate::screen_detect::scan(&segment.path, builtin, &triggers).unwrap_or_default();
                        // Yerleşik HUD algılayıcısı (PUBG öldürme/yere yıkma).
                        if builtin {
                            let mut state = hud.lock().unwrap_or_else(|e| e.into_inner());
                            let events = crate::hud_detect::feed(&found.hud, &game_name, &mut state);
                            drop(state);
                            for event in events {
                                if event.kind == "assist" && !hud_assists {
                                    continue;
                                }
                                crate::telemetry::report(GameEvent {
                                    subkind: if event.kind == "kill" { String::new() } else { event.kind.to_string() },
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
                        for (trigger, score) in triggers.into_iter().zip(found.scores) {
                            let Some(score) = score else { continue };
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
                            // Tetikleyicinin olayı katalog kimliği olabilir (victory_royale, knife_kill…);
                            // genel türü katalogdan gelir. Düz "kill" çoklu öldürme sayacına bırakılır.
                            let generic = crate::auto_events::event(&game_name, &trigger.event).map(|e| e.kind.to_string()).unwrap_or_else(|| trigger.event.clone());
                            crate::telemetry::report(GameEvent {
                                subkind: if trigger.event == "kill" { String::new() } else { trigger.event.clone() },
                                game: game_name.clone(),
                                map: String::new(),
                                kind: generic,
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
                None if pipeline.is_none() && !user.capture_without_game => {
                    Err("Açık oyun yok. Masaüstünü de kaydetmek için Ayarlar → Kayıt ayarları → “Oyun yokken de kaydet”i aç.".into())
                }
                None => Err("Tampon henüz boş. Birkaç saniye bekle.".into()),
            };
            let _ = item.request.reply.send(result);
        }

        // Uzun oturumun yazılması dakikalar sürebilir; bu sırada klip alınabilsin diye ayrı iş parçacığında.
        let mut saved = false;
        if let Some(close) = closing.as_mut().filter(|c| c.job.is_none()) {
            if close.end.is_none() {
                close.end = live_key.or_else(|| segs.last().map(Segment::key));
                close.marked_at = Instant::now();
            }
            let ready = close.end.map_or(true, closed) || close.marked_at.elapsed() > Duration::from_secs(8);
            if ready {
                let (segs, state, end, game, root) = (segs.clone(), close.state.clone(), close.end, game.clone(), root.clone());
                let (settings, clips, live) = (Arc::clone(&settings), Arc::clone(&clips), Arc::clone(&live));
                close.job = Some(thread::spawn(move || finish_session(&segs, state, end, &game, &settings, &clips, &live, &root)));
            }
        } else if let Some(close) = closing.as_ref() {
            saved = close.job.as_ref().is_some_and(|job| job.is_finished());
        }
        if saved {
            closing = None;
            remove_session_marker(&dir);
        }

        // Tampon sınırı: oturum ve bekleyen klip parçalarına dokunma.
        if pending.is_empty() && fresh {
            let mut keep_seconds = user.buffer_seconds.clamp(15, 1200);
            // PUBG maç sonu analizi: olaylar maç bitince okunur, kayıt maç boyunca tutulur (diskte yer varsa).
            if MATCH_HOLD.load(Ordering::SeqCst) || (user.pubg_replay && crate::hud_detect::supports(&game)) {
                let free = crate::devices::free_bytes(&dir).unwrap_or(0);
                if free > MATCH_MIN_FREE {
                    // Full Match'te maçın tamamı gerekir (uzun maçlar: 100 dk'ya kadar).
                    let hold = if MATCH_FULL.load(Ordering::SeqCst) { MATCH_FULL_SECONDS } else { MATCH_KEEP_SECONDS };
                    keep_seconds = keep_seconds.max(hold);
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
        match close.job {
            Some(job) => drop(job.join()),
            None => finish_session(&segs, close.state, close.end, &game, &settings, &clips, &live, &root),
        }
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

/// Bu kadar boş yer kalınca kayıt durur; Windows'a ve kapanış yazmalarına pay bırakır.
const DISK_RESERVE: u64 = 1024 * 1024 * 1024;
const DISK_FULL: &str = "Disk dolmak üzere: kayıt durdu. Yer açınca kendiliğinden devam eder.";

/// Tampon ya da klip diski dolmak üzere mi? Süren oturum kapanırken segmentlerin yanına
/// oturum dosyası da yazılır; oturum, bu yer hâlâ varken durmalı. Ölçülemeyen disk kaydı durdurmaz.
pub(super) fn disk_low(buffer_free: Option<u64>, clips_free: Option<u64>, session_bytes: u64) -> bool {
    buffer_free.is_some_and(|free| free < DISK_RESERVE) || clips_free.is_some_and(|free| free < DISK_RESERVE + session_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Listede olmayan oyunun penceresini elle seçen kullanıcı kayıtsız kalmamalı.
    #[test]
    fn picked_window_records_even_if_the_game_is_unknown() {
        let mut user = UserSettings::default();
        user.capture_without_game = false;
        let desktop = desktop_target();
        assert!(waits_for_game(&user, &desktop, false));
        assert!(!waits_for_game(&user, &desktop, true), "elle seçilen pencere");
        assert!(!waits_for_game(&user, &WindowInfo { known: true, ..desktop.clone() }, false));
        user.capture_without_game = true;
        assert!(!waits_for_game(&user, &desktop, false));
    }

    #[test]
    fn recording_stops_while_the_session_can_still_be_saved() {
        const GB: u64 = 1024 * 1024 * 1024;
        assert!(!disk_low(Some(50 * GB), Some(50 * GB), 10 * GB));
        assert!(disk_low(Some(GB / 2), Some(50 * GB), 0), "tampon diski dolu");
        // Oturum dosyası tek geçişte yazılır: segmentler kadar yer yeter.
        assert!(disk_low(Some(50 * GB), Some(10 * GB), 10 * GB));
        assert!(!disk_low(Some(50 * GB), Some(12 * GB), 10 * GB));
        // Ölçülemeyen disk (ağ yolu) kaydı durdurmaz.
        assert!(!disk_low(None, None, 10 * GB));
    }
}

/// Zaman aralığını kapsayan segmentlerden klip. Segmentin değişme zamanı bitiş anıdır.
pub(super) fn save_range(segs: &[Segment], request: &RangeRequest, game: &str, out_dir: &Path) -> Result<Clip, String> {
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

pub(super) fn save_from_segments(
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
pub(super) fn finish_session(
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
                    .map(|b| Marker { seconds: b.seconds, kind: marker_kind(&b.kind), label: b.label.clone() })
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
pub(super) struct SessionMarker {
    pub(super) start: (u32, u32),
    pub(super) game: String,
    pub(super) started_at: String,
    pub(super) bookmarks: Vec<Bookmark>,
}

pub(super) fn session_marker(dir: &Path) -> PathBuf {
    dir.join("session.json")
}

pub(super) fn write_session_marker(dir: &Path, state: &SessionState, game: &str) {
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

pub(super) fn remove_session_marker(dir: &Path) {
    let _ = fs::remove_file(session_marker(dir));
}

/// Çökmeden kalan oturumu dışa aktarır. Son segment yarım yazılmış olabilir; dışa aktarma
/// başarısız olursa onsuz yeniden denenir.
pub(super) fn recover_session(dir: &Path, settings: &Mutex<UserSettings>, clips: &Mutex<Vec<Clip>>, root: &Path) -> Option<Clip> {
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
            .map(|b| Marker { seconds: b.seconds, kind: marker_kind(&b.kind), label: b.label.clone() })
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
