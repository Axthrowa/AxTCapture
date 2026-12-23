//! Maç takibi: maç başı/sonu, maç kayıtları, "tüm maçı kaydet" vurguları ve maç özeti.

use super::*;

impl Engine {
    pub(super) fn track_match(&self, event: &GameEvent) {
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
            let capture = self.settings.lock().unwrap_or_else(|e| e.into_inner()).match_capture(&event.game);
            if api_source(&event.source) && capture != "normal" {
                MATCH_HOLD.store(true, Ordering::SeqCst);
                MATCH_FULL.store(capture == "full", Ordering::SeqCst);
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
                events: Vec::new(),
                demo: None,
            });
        }
        if let Some(record) = open.as_mut() {
            // Zaman çizelgesi: klip ayarından bağımsız, oyunun bildirdiği her olay.
            if event.kind != "heartbeat" && event.kind != "status" && !event.title.is_empty() && record.events.len() < 5000 {
                let second = chrono::DateTime::parse_from_rfc3339(&record.started_at)
                    .map(|t| (chrono::DateTime::<Local>::from(event.when()) - t.with_timezone(&Local)).num_milliseconds() as f64 / 1000.0)
                    .unwrap_or(0.0);
                record.events.push(crate::models::MatchEvent { second, kind: event.kind.clone(), title: event.title.clone() });
            }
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

    pub(super) fn add_highlight(&self) {
        if let Some(record) = self.open_match.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            record.highlights += 1;
        }
    }

    /// CS2 replays klasörlerindeki demoları (önbellekli) demosu olmayan CS2 maçlarıyla eşleştirir.
    /// Eşleşme: aynı harita ve demodaki kendi oyuncunun K/D sayısı maç kaydındakiyle aynı.
    /// Dönen: demosu yeni bağlanan maçların kimlikleri.
    pub fn attach_demos(&self) -> Vec<String> {
        let waiting = self
            .matches
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .any(|r| r.demo.is_none() && r.game == "Counter-Strike 2" && r.kills + r.deaths > 0);
        if !waiting {
            return Vec::new();
        }
        let cache = self.output_root().join("demos");
        let ids = crate::demo::own_steam_ids();
        let demos: Vec<crate::demo::DemoMatch> = crate::demo::replay_dirs()
            .iter()
            .flat_map(|d| fs::read_dir(d).into_iter().flatten().flatten())
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|x| x == "dem"))
            .filter_map(|p| crate::demo::cached(&cache, &p))
            .collect();
        let root = self.output_root();
        let mut matches = self.matches.lock().unwrap_or_else(|e| e.into_inner());
        let mut attached = Vec::new();
        for record in matches.iter_mut().filter(|r| r.demo.is_none() && r.game == "Counter-Strike 2" && r.kills + r.deaths > 0) {
            let found = demos.iter().find(|d| {
                d.map == record.map
                    && d.me(&ids).is_some_and(|me| me.kills == record.kills && me.deaths == record.deaths && me.assists == record.assists)
            });
            if let Some(demo) = found {
                let mut demo = demo.clone();
                demo.me = demo.me(&ids).map(|p| p.steam_id.clone()).unwrap_or_default();
                record.demo = Some(demo);
                attached.push(record.id.clone());
            }
        }
        if !attached.is_empty() {
            save_matches(&root, &matches);
        }
        attached
    }

    /// Seçilen demoyu maça bağlar (eşleşme kontrolü yapılmaz; yanlış demo seçilirse kullanıcı görür).
    pub fn import_demo(&self, id: &str, path: &Path) -> Result<MatchRecord, String> {
        let mut demo = crate::demo::parse(path)?;
        demo.me = demo.me(&crate::demo::own_steam_ids()).map(|p| p.steam_id.clone()).unwrap_or_default();
        let root = self.output_root();
        let mut matches = self.matches.lock().unwrap_or_else(|e| e.into_inner());
        let record = matches.iter_mut().find(|r| r.id == id).ok_or("Maç bulunamadı.")?;
        record.demo = Some(demo);
        let saved = record.clone();
        save_matches(&root, &matches);
        Ok(saved)
    }

    /// Sırada bekleyen maç özetleri var mı?
    pub fn has_summaries(&self) -> bool {
        !self.summaries.lock().unwrap_or_else(|e| e.into_inner()).is_empty()
    }

    /// Sıradaki maç özetlerini üretir (oyun kapalıyken çağrılır).
    pub fn build_summaries(&self) -> Vec<Clip> {
        let jobs = std::mem::take(&mut *self.summaries.lock().unwrap_or_else(|e| e.into_inner()));
        let mut made = Vec::new();
        for (clips, title, game) in jobs {
            let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
            let output = clips_dir(&settings, &self.output_root()).join(format!("summary-{}.mp4", new_id()));
            if crate::montage::build_titled(&clips, &output, &title).is_ok() {
                made.push(self.adopt_file(output.to_string_lossy().to_string(), title, game));
            }
        }
        made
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

    pub(super) fn finish_match(&self, mut record: MatchRecord) {
        let events = std::mem::take(&mut *self.match_events.lock().unwrap_or_else(|e| e.into_inner()));
        // Masaüstü kaydında maç yoktur; ses/ekran olayları oraya maç açmasın.
        let played = record.kills + record.deaths + record.assists + record.stats.rounds + record.highlights > 0;
        if !played || record.game == "Masaüstü" {
            MATCH_HOLD.store(false, Ordering::SeqCst);
            MATCH_FULL.store(false, Ordering::SeqCst);
            return;
        }
        record.ended_at = Local::now().to_rfc3339();
        let (summary, full) = {
            let s = self.settings.lock().unwrap_or_else(|e| e.into_inner());
            (s.match_summary, s.match_capture(&record.game) == "full" && api_source(&record.source))
        };
        if full || !events.is_empty() || (summary && api_source(&record.source)) {
            let started = chrono::DateTime::parse_from_rfc3339(&record.started_at)
                .map(SystemTime::from)
                .unwrap_or_else(|_| SystemTime::now());
            self.match_jobs.lock().unwrap_or_else(|e| e.into_inner()).push(MatchJob {
                game: record.game.clone(),
                map: record.map.clone(),
                started,
                events,
                full,
                ended: SystemTime::now(),
                summary: format!("{}/{}/{}", record.kills, record.deaths, record.assists),
            });
        } else {
            MATCH_HOLD.store(false, Ordering::SeqCst);
            MATCH_FULL.store(false, Ordering::SeqCst);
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
            if job.full {
                // Full Match: maç başından sonuna tek video; olaylar zaman çizgisinde işaret.
                let place = crate::people::pretty_map(&job.map);
                let title = if place.is_empty() { format!("Maç · {}", job.game) } else { format!("Maç · {place}") };
                let from = job.started - Duration::from_secs(3);
                let to = job.ended + Duration::from_secs(2);
                match self.save_range(from, to, title, "match".into(), format!("Tüm maç · {}", job.summary), Some(&job.game), &job.events) {
                    Ok(clip) => made.push((clip, false)),
                    Err(error) => eprintln!("[maç] tüm maç kesilemedi: {error}"),
                }
                continue;
            }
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
                    .filter(|c| c.game == job.game && c.kind == "clip" && !matches!(c.event_type.as_str(), "manual" | "voice" | "replay" | ""))
                    // Otomatik düzenlenmiş kopya aynı anı ikinci kez gösterir.
                    .filter(|c| c.detail != "Otomatik düzenleme")
                    .filter(|c| chrono::DateTime::parse_from_rfc3339(&c.created_at).map(SystemTime::from).is_ok_and(|t| t >= since))
                    .cloned()
                    .collect();
                clips.sort_by(|a, b| a.created_at.cmp(&b.created_at));
            }
            if settings.match_summary && clips.len() >= 2 {
                // Özet tüm klipleri yeniden kodlar: oyun açıkken kare hızını düşürmesin diye sıraya alınır,
                // oyun kapanınca `build_summaries` yapar.
                let place = crate::people::pretty_map(&job.map);
                let title = if place.is_empty() { format!("Maç özeti · {}", job.game) } else { format!("Maç özeti · {place}") };
                self.summaries.lock().unwrap_or_else(|e| e.into_inner()).push((clips, title, job.game.clone()));
            }
        }
        if self.open_match.lock().unwrap_or_else(|e| e.into_inner()).is_none() {
            MATCH_HOLD.store(false, Ordering::SeqCst);
            MATCH_FULL.store(false, Ordering::SeqCst);
        }
        made
    }

    /// FAZ M3 · Supercut: maçın seçili olay türlerinden tek video. `kinds` boşsa tüm olaylar.
    pub fn supercut(&self, match_id: &str, kinds: &[String], pre: f64, post: f64) -> Result<Clip, String> {
        let record = self
            .matches
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|m| m.id == match_id)
            .cloned()
            .ok_or("Maç bulunamadı.")?;
        let parse = |t: &str| chrono::DateTime::parse_from_rfc3339(t).ok().map(SystemTime::from);
        let start = parse(&record.started_at).ok_or("Maçın başlangıç zamanı yok.")?;
        let end = parse(&record.ended_at).unwrap_or_else(|| start + Duration::from_secs(3 * 3600));
        let window_end = end + Duration::from_secs(600);
        let clips: Vec<Clip> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| c.game == record.game && c.kind == "clip" && Path::new(&c.path).exists())
            .filter(|c| parse(&c.created_at).is_some_and(|t| t >= start && t <= window_end))
            .cloned()
            .collect();
        let pre = pre.clamp(0.0, 30.0);
        let post = post.clamp(0.0, 30.0);
        let mut pieces: Vec<(PathBuf, f64, f64)> = Vec::new();
        if let Some(full) = clips.iter().find(|c| c.event_type == "match") {
            let events: Vec<(f64, String)> = full.markers.iter().map(|m| (m.seconds, m.kind.clone())).collect();
            for (a, b) in crate::supercut::plan_ranges(&events, kinds, pre, post, full.duration_secs) {
                pieces.push((PathBuf::from(&full.path), a, b));
            }
        } else {
            let mut ordered = clips.clone();
            ordered.sort_by(|a, b| a.created_at.cmp(&b.created_at));
            for c in ordered.iter().filter(|c| !matches!(c.event_type.as_str(), "manual" | "replay" | "match" | "supercut" | "summary" | "montage" | "trim" | "edit" | "autoedit" | "")) {
                // İşaret yoksa olay klibin sonuna yakındır (olay sonrası süre kadar önce).
                let tail = self.settings.lock().unwrap_or_else(|e| e.into_inner()).for_game(&c.game).post_roll_seconds as f64;
                let events: Vec<(f64, String)> = if c.markers.is_empty() {
                    vec![((c.duration_secs - tail.max(2.0)).max(0.0), c.event_type.clone())]
                } else {
                    c.markers.iter().map(|m| (m.seconds, if m.kind.is_empty() { c.event_type.clone() } else { m.kind.clone() })).collect()
                };
                for (a, b) in crate::supercut::plan_ranges(&events, kinds, pre, post, c.duration_secs) {
                    pieces.push((PathBuf::from(&c.path), a, b));
                }
            }
        }
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let output = clips_dir(&settings, &self.output_root()).join(format!("supercut-{}.mp4", new_id()));
        crate::jobs::run("montage", &format!("Supercut · {}", record.game), || crate::supercut::build(&pieces, &output))?;
        let place = crate::people::pretty_map(&record.map);
        let label = if kinds.is_empty() { "Tüm olaylar".to_string() } else { kinds.join(", ") };
        let title = if place.is_empty() { format!("Supercut · {}", record.game) } else { format!("Supercut · {place}") };
        let mut clip = self.adopt_file(output.to_string_lossy().to_string(), title, record.game.clone());
        clip.event_type = "supercut".into();
        clip.detail = format!("{label} · {} an", pieces.len());
        clip.map = record.map.clone();
        {
            let mut list = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(stored) = list.iter_mut().find(|c| c.id == clip.id) {
                stored.event_type = clip.event_type.clone();
                stored.detail = clip.detail.clone();
                stored.map = clip.map.clone();
            }
            save_clips(&self.output_root(), &list);
        }
        Ok(clip)
    }

    /// FAZ M2 · Uzun kaydı maçlara böler: oturumla çakışan her maç ayrı bir klip olur (oturum dosyası kalır).
    pub fn split_session(&self, id: &str) -> Result<Vec<Clip>, String> {
        let session = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|c| c.id == id && c.kind == "session")
            .cloned()
            .ok_or("Uzun kayıt bulunamadı.")?;
        let parse = |t: &str| chrono::DateTime::parse_from_rfc3339(t).ok().map(SystemTime::from);
        let end = parse(&session.created_at).ok_or("Kaydın zamanı okunamadı.")?;
        let start = end - Duration::from_secs_f64(session.duration_secs.max(0.0));
        let matches: Vec<MatchRecord> = self.matches.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let mut spans = Vec::new();
        for m in &matches {
            let (Some(a), Some(b)) = (parse(&m.started_at), parse(&m.ended_at)) else { continue };
            if !session.game.is_empty() && session.game != "Masaüstü" && !m.game.eq_ignore_ascii_case(&session.game) {
                continue;
            }
            if let Some(span) = crate::supercut::overlap(start, end, a, b) {
                spans.push((m.clone(), span));
            }
        }
        if spans.is_empty() {
            return Err("Bu kaydın süresi içinde biten bir maç bulunamadı.".into());
        }
        spans.sort_by(|x, y| x.1 .0.partial_cmp(&y.1 .0).unwrap_or(std::cmp::Ordering::Equal));
        crate::jobs::run("export", &format!("{} · maçlara bölünüyor", session.title), || {
            let count = spans.len();
            let mut made = Vec::new();
            for (i, (m, (a, b))) in spans.into_iter().enumerate() {
                crate::jobs::step(i, count)?;
                made.push(self.cut(&session, a, b, |clip| {
                    let place = crate::people::pretty_map(&m.map);
                    clip.title = if place.is_empty() { format!("Maç · {}", m.game) } else { format!("Maç · {place}") };
                    clip.event_type = "match".into();
                    clip.detail = format!("Uzun kayıttan · {}/{}/{}", m.kills, m.deaths, m.assists);
                    clip.game = m.game.clone();
                    clip.map = m.map.clone();
                    clip.markers = session
                        .bookmarks
                        .iter()
                        .filter(|bm| bm.seconds >= a && bm.seconds <= b)
                        .map(|bm| Marker { seconds: bm.seconds - a, kind: marker_kind(&bm.kind), label: bm.label.clone() })
                        .collect();
                })?);
            }
            Ok(made)
        })
    }

    /// Uzun kayıttan bir aralığı ayrı klip yapar; kayıt yerinde kalır.
    pub(super) fn cut(&self, source: &Clip, start: f64, end: f64, describe: impl FnOnce(&mut Clip)) -> Result<Clip, String> {
        let mut clip = self.trim(source.id.clone(), start, end)?;
        clip.kind = "clip".into();
        describe(&mut clip);
        let mut list = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(stored) = list.iter_mut().find(|c| c.id == clip.id) {
            *stored = clip.clone();
        }
        save_clips(&self.output_root(), &list);
        Ok(clip)
    }

    pub(super) fn store_match(&self, record: MatchRecord) {
        let root = self.output_root();
        let mut matches = self.matches.lock().unwrap_or_else(|e| e.into_inner());
        matches.insert(0, record);
        matches.truncate(40);
        save_matches(&root, &matches);
    }
}
