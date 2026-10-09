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

    pub(super) fn add_highlight(&self) {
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

    pub(super) fn finish_match(&self, mut record: MatchRecord) {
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

    pub(super) fn store_match(&self, record: MatchRecord) {
        let root = self.output_root();
        let mut matches = self.matches.lock().unwrap_or_else(|e| e.into_inner());
        matches.insert(0, record);
        matches.truncate(40);
        save_matches(&root, &matches);
    }
}
