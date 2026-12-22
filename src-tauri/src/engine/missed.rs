//! Maç demosundan tamamlama: canlı algılamanın kaçırdığı kendi olayların, maçı kapsayan uzun kayıtta
//! bulunur; kayda işaret konur ve klip kesilir. Demoda gerçek saat yoktur: demo ile kayıt, canlı
//! yakalanmış olayların aralıklarından hizalanır. Hizalama şüpheliyse hiçbir şey yapılmaz.

use super::*;
use crate::demo::OwnEvent;

/// Canlı olay, demodaki anından en fazla bu kadar sapar (saniye).
const NEAR: f64 = 1.5;

fn same(a: &str, b: &str) -> bool {
    let plain = |k: &str| if k == "ace" { "kill".to_string() } else { k.to_string() };
    plain(a) == plain(b)
}

/// Demo saniyesine eklenince kayıt saniyesini veren fark.
///
/// En az üç olay tutmalı, kayda düşen olayların yarısı bulunmalı ve başka hiçbir fark bunun yarısından
/// çok olayı tutturmamalı; yoksa kayıt başka maçındır ya da nereye oturduğu belirsizdir.
fn align(events: &[OwnEvent], marks: &[(f64, String)], length: f64) -> Option<f64> {
    let nearest = |event: &OwnEvent, offset: f64| {
        marks
            .iter()
            .filter(|(_, kind)| same(kind, event.kind))
            .map(|(second, _)| second - event.second)
            .min_by(|a, b| (a - offset).abs().total_cmp(&(b - offset).abs()))
            .filter(|found| (found - offset).abs() <= NEAR)
    };
    let mut tried: Vec<(f64, usize)> = Vec::new();
    for event in events {
        for (second, _) in marks.iter().filter(|(_, kind)| same(kind, event.kind)) {
            let offset = second - event.second;
            tried.push((offset, events.iter().filter(|e| nearest(e, offset).is_some()).count()));
        }
    }
    let (best, hits) = *tried.iter().max_by_key(|(_, hits)| *hits)?;
    let runner = tried.iter().filter(|(offset, _)| (offset - best).abs() > 2.0 * NEAR).map(|(_, hits)| *hits).max().unwrap_or(0);
    // Kapalı bir olay türü kayda hiç işaret bırakmaz; eksik sayılmaz.
    let expected = events
        .iter()
        .filter(|e| (0.0..=length).contains(&(e.second + best)) && marks.iter().any(|(_, kind)| same(kind, e.kind)))
        .count();
    if hits < 3 || hits * 2 < expected || runner * 2 > hits {
        return None;
    }
    let mut offsets: Vec<f64> = events.iter().filter_map(|e| nearest(e, best)).collect();
    offsets.sort_by(f64::total_cmp);
    Some(offsets[offsets.len() / 2])
}

impl Engine {
    /// Dönen: (kesilen klipler, kayıtlara eklenen işaret sayısı).
    pub fn complete_from_demo(&self, id: &str) -> (Vec<Clip>, usize) {
        let (mut made, mut marked) = (Vec::new(), 0);
        let Some(record) = self.matches.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|m| m.id == id).cloned() else {
            return (made, marked);
        };
        let settings = self.settings();
        if settings.capture_off(&record.game) || settings.muted_games.iter().any(|g| g.eq_ignore_ascii_case(&record.game)) {
            return (made, marked);
        }
        let events = record.demo.as_ref().map(|d| d.own_events()).unwrap_or_default();
        let timing = settings.for_game(&record.game);
        let before = timing.pre_roll_seconds.max(3) as f64;
        let after = timing.post_roll_seconds.clamp(2, 30) as f64;
        for recording in self.recordings_of(&record) {
            let marks: Vec<(f64, String)> = recording.markers.iter().map(|m| (m.seconds, m.kind.clone())).collect();
            let length = recording.duration_secs;
            let Some(offset) = align(&events, &marks, length) else { continue };
            let missed: Vec<Marker> = events
                .iter()
                .filter(|e| settings.event_enabled_sub(&record.game, e.kind, e.sub))
                .map(|e| Marker { seconds: e.second + offset, kind: e.kind.into(), label: e.title.clone() })
                .filter(|e| (0.0..length).contains(&e.seconds))
                .filter(|e| !marks.iter().any(|(second, kind)| same(kind, &e.kind) && (second - e.seconds).abs() <= NEAR))
                .collect();
            // Canlı yakalanan olayın klibinde zaten görünen an ikinci kez kesilmez. Tüm maç videosu da bölünmez.
            let shown = |at: f64| {
                marks.iter().any(|(second, kind)| !matches!(kind.as_str(), "bookmark" | "highlight") && (second - before..=second + after).contains(&at))
            };
            let (mut done, cut): (Vec<Marker>, Vec<Marker>) = missed.into_iter().partition(|e| recording.kind != "session" || shown(e.seconds));
            let clock = |second: f64| SystemTime::UNIX_EPOCH + Duration::from_secs_f64(second);
            let cut: Vec<_> = cut.into_iter().map(|e| (clock(e.seconds), e.kind, e.label)).collect();
            for group in group_events(&cut, Duration::from_secs_f64(before + after)) {
                let (kind, title) = group_title(&group, &record.map);
                let found: Vec<Marker> = group
                    .into_iter()
                    .map(|(at, kind, label)| Marker { seconds: at.duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_secs_f64(), kind, label })
                    .collect();
                let end = (found[found.len() - 1].seconds + after).min(length);
                let start = (found[0].seconds - before).max(end - 90.0).max(0.0);
                let clip = self.cut(&recording, start, end, |clip| {
                    clip.title = title;
                    clip.event_type = kind;
                    clip.detail = "Maç demosundan tamamlandı".into();
                    clip.map = record.map.clone();
                    clip.markers = found.iter().filter(|m| m.seconds >= start).map(|m| Marker { seconds: m.seconds - start, ..m.clone() }).collect();
                });
                match clip {
                    Ok(clip) => {
                        made.push(clip);
                        done.extend(found);
                    }
                    Err(error) => eprintln!("[demo] kaçan olay kesilemedi: {error}"),
                }
            }
            marked += done.len();
            self.add_marks(&recording.id, done);
        }
        (made, marked)
    }

    /// Bu maçı kapsayabilecek uzun kayıtlar ve tüm maç videoları. Kayıt saati kabadır (dosya sonradan
    /// yazılır, kurtarılan oturumda başlangıçtır); kesin eşleşmeyi `align` yapar.
    fn recordings_of(&self, record: &MatchRecord) -> Vec<Clip> {
        let parse = |t: &str| chrono::DateTime::parse_from_rfc3339(t).ok().map(SystemTime::from);
        let (Some(from), Some(to)) = (parse(&record.started_at), parse(&record.ended_at)) else { return Vec::new() };
        let slack = Duration::from_secs(600);
        self.clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| c.game.eq_ignore_ascii_case(&record.game) && (c.kind == "session" || c.event_type == "match"))
            .filter(|c| {
                let length = Duration::from_secs_f64(c.duration_secs.max(0.0));
                parse(&c.created_at).is_some_and(|at| at <= to + length + slack && at + length >= from)
            })
            .filter(|c| Path::new(&c.path).exists())
            .cloned()
            .collect()
    }

    fn add_marks(&self, id: &str, marks: Vec<Marker>) {
        if marks.is_empty() {
            return;
        }
        let mut list = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(clip) = list.iter_mut().find(|c| c.id == id) {
            if clip.kind == "session" {
                clip.bookmarks.extend(marks.iter().map(|m| Bookmark { label: m.label.clone(), seconds: m.seconds, kind: m.kind.clone() }));
                clip.bookmarks.sort_by(|a, b| a.seconds.total_cmp(&b.seconds));
            }
            clip.markers.extend(marks);
            clip.markers.sort_by(|a, b| a.seconds.total_cmp(&b.seconds));
        }
        save_clips(&self.output_root(), &list);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::demo::{DemoKill, DemoMatch};

    const ME: &str = "76561190000000001";

    fn kill(round: u32, second: f64, attacker: &str, victim: &str, assister: &str) -> DemoKill {
        DemoKill {
            round,
            second,
            attacker_id: attacker.into(),
            attacker_team: "T".into(),
            victim_id: victim.into(),
            victim_team: "CT".into(),
            assister_id: assister.into(),
            weapon: "ak47".into(),
            ..Default::default()
        }
    }

    fn demo(kills: Vec<DemoKill>) -> DemoMatch {
        DemoMatch { me: ME.into(), map: "de_dust2".into(), kills, ..Default::default() }
    }

    /// Düzensiz aralıklı olaylar: (saniye, tür).
    fn own(seconds: &[(f64, &'static str)]) -> Vec<OwnEvent> {
        seconds.iter().map(|(second, kind)| OwnEvent { second: *second, kind, sub: kind, title: String::new() }).collect()
    }

    #[test]
    fn own_events_are_named_like_the_live_ones() {
        let mut last = kill(2, 60.0, ME, "b", "");
        last.headshot = true;
        let mut mate = kill(2, 70.0, ME, "c", "");
        mate.victim_team = "T".into();
        let events = demo(vec![
            kill(1, 10.0, ME, "b", ""),
            kill(1, 12.0, ME, "c", ""),
            kill(1, 20.0, "b", ME, "c"),
            kill(1, 30.0, "x", "b", ME),
            kill(1, 31.0, "x", "c", "y"),
            last,
            mate,
        ])
        .own_events();
        let short: Vec<(f64, &str, &str, &str)> = events.iter().map(|e| (e.second, e.kind, e.sub, e.title.as_str())).collect();
        assert_eq!(
            short,
            [
                (10.0, "kill", "kill", "Kill - Dust II"),
                (12.0, "kill", "2k", "2K - Dust II"),
                (20.0, "death", "death", "Ölüm - Dust II"),
                (30.0, "assist", "assist", "Asist - Dust II"),
                (60.0, "kill", "headshot", "Headshot - Dust II"),
            ]
        );
        // Kendi oyuncun bilinmiyorsa kimsenin olayı sana yazılmaz.
        let mut unknown = demo(vec![kill(1, 10.0, "", "b", "")]);
        unknown.me = String::new();
        assert!(unknown.own_events().is_empty());
    }

    #[test]
    fn recording_is_aligned_from_the_events_seen_live() {
        let events = own(&[(10.0, "kill"), (31.0, "death"), (90.0, "kill"), (133.0, "assist"), (170.0, "kill"), (260.0, "death"), (301.0, "ace")]);
        // Kayıt demodan 42 sn önce başladı; canlı olaylar biraz geç gelir, biri kaçtı.
        let marks: Vec<(f64, String)> =
            [(52.3, "kill"), (73.2, "death"), (132.6, "kill"), (212.4, "kill"), (302.2, "death"), (343.3, "ace"), (400.0, "bookmark")]
                .iter()
                .map(|(s, k)| (*s, k.to_string()))
                .collect();
        let offset = align(&events, &marks, 500.0).expect("hizalanmalı");
        assert!((offset - 42.3).abs() < 0.3, "fark {offset}");
        // Kayıt maçın ortasında başladıysa yalnızca kayda düşen olaylar sayılır.
        let late: Vec<(f64, String)> = marks[3..6].iter().map(|(s, k)| (s - 200.0, k.clone())).collect();
        let offset = align(&events, &late, 300.0).expect("yarım kayıt da hizalanmalı");
        assert!((offset + 157.7).abs() < 0.3, "fark {offset}");
    }

    #[test]
    fn unrelated_recording_is_left_alone() {
        let events = own(&[(10.0, "kill"), (31.0, "death"), (90.0, "kill"), (133.0, "assist"), (170.0, "kill"), (260.0, "death")]);
        let other: Vec<(f64, String)> =
            [(5.0, "kill"), (66.0, "death"), (71.0, "kill"), (184.0, "kill"), (200.0, "death")].iter().map(|(s, k)| (*s, k.to_string())).collect();
        assert_eq!(align(&events, &other, 500.0), None);
        // İki ortak olay rastlantı olabilir.
        let few: Vec<(f64, String)> = vec![(10.0, "kill".into()), (31.0, "death".into())];
        assert_eq!(align(&events, &few, 500.0), None);
        // Eşit aralıklı olaylar birden çok yere oturur.
        let even = own(&[(10.0, "kill"), (20.0, "kill"), (30.0, "kill"), (40.0, "kill"), (50.0, "kill")]);
        let marks: Vec<(f64, String)> = (1..=5).map(|i| (i as f64 * 10.0, "kill".to_string())).collect();
        assert_eq!(align(&even, &marks, 500.0), None);
    }

    /// Gerçek dosyayla: canlı kaçan ölüm ve asist uzun kayıttan kesilir, ikinci kez kesilmez.
    #[test]
    fn missed_events_are_cut_from_the_session() {
        let root = std::env::temp_dir().join(format!("axt-missed-{}", new_id()));
        let mut user = UserSettings { output_dir: root.to_string_lossy().to_string(), allow_sounds: false, pre_roll_seconds: 6, post_roll_seconds: 3, ..Default::default() };
        user.auto_assist = true;
        let engine = Engine::for_test(user);
        let file = root.join("clips").join("oturum.mp4");
        let status = hidden_command("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x120:rate=10", "-t", "200", "-g", "10", "-pix_fmt", "yuv420p"])
            .args(crate::ffmpeg::h264_cpu(30, "ultrafast"))
            .arg(&file)
            .status()
            .unwrap();
        assert!(status.success());
        let session = engine.adopt_file(file.to_string_lossy().to_string(), "oturum".into(), "Counter-Strike 2".into());
        let now = Local::now();
        {
            let mut clips = engine.clips.lock().unwrap();
            let stored = clips.iter_mut().find(|c| c.id == session.id).unwrap();
            stored.kind = "session".into();
            stored.event_type = "session".into();
            stored.duration_secs = 200.0;
            stored.created_at = now.to_rfc3339();
            // Demo saniyesi + 5: canlı yakalanan dört öldürme.
            stored.bookmarks = [15.0, 48.0, 101.0, 171.0].iter().map(|s| Bookmark { label: "Kill".into(), seconds: *s, kind: "kill".into() }).collect();
            stored.markers = stored.bookmarks.iter().map(|b| Marker { seconds: b.seconds, kind: b.kind.clone(), label: b.label.clone() }).collect();
        }
        let record = MatchRecord {
            id: "m1".into(),
            game: "Counter-Strike 2".into(),
            map: "de_dust2".into(),
            started_at: (now - chrono::Duration::seconds(195)).to_rfc3339(),
            ended_at: (now - chrono::Duration::seconds(3)).to_rfc3339(),
            kills: 4, deaths: 2, assists: 1, headshots: 0, aces: 0, clutches: 0, highlights: 4,
            source: "cs2-gsi".into(),
            stats: Default::default(),
            events: Vec::new(),
            demo: Some(demo(vec![
                kill(1, 10.0, ME, "b", ""),
                kill(2, 43.0, ME, "c", ""),
                // Öldürme klibinin içinde: yalnızca işaret.
                kill(2, 45.0, "b", ME, ""),
                kill(3, 70.0, "b", ME, ""),
                kill(4, 96.0, ME, "d", ""),
                kill(5, 130.0, "x", "b", ME),
                kill(6, 166.0, ME, "e", ""),
            ])),
        };
        engine.store_match(record);

        let (made, marks) = engine.complete_from_demo("m1");
        assert_eq!(marks, 3);
        let kinds: Vec<(&str, &str)> = made.iter().map(|c| (c.event_type.as_str(), c.title.as_str())).collect();
        assert_eq!(kinds, [("death", "Ölüm - Dust II"), ("assist", "Asist - Dust II")]);
        let clip = &made[0];
        assert_eq!((clip.kind.as_str(), clip.map.as_str(), clip.markers.len()), ("clip", "de_dust2", 1));
        assert!((clip.markers[0].seconds - 6.0).abs() < 0.5, "işaret {}", clip.markers[0].seconds);
        let length = capture::probe_duration(Path::new(&clip.path)).unwrap();
        assert!((8.0..11.0).contains(&length), "süre {length}");
        let stored = engine.snapshot().clips.into_iter().find(|c| c.id == session.id).unwrap();
        assert_eq!((stored.markers.len(), stored.bookmarks.len()), (7, 7));
        assert!(stored.markers.windows(2).all(|w| w[0].seconds <= w[1].seconds), "işaretler sıralı kalmalı");

        assert_eq!(engine.complete_from_demo("m1").1, 0);
        // Kapalı olay kesilmez; işareti de yoktur.
        engine.clips.lock().unwrap().iter_mut().filter(|c| c.id == session.id).for_each(|c| {
            c.markers.retain(|m| m.kind == "kill");
            c.bookmarks.retain(|m| m.kind == "kill");
        });
        engine.settings.lock().unwrap().auto_death = false;
        let (made, marks) = engine.complete_from_demo("m1");
        assert_eq!((made.len(), marks), (1, 1));
        assert_eq!(made[0].event_type, "assist");
        let _ = fs::remove_dir_all(&root);
    }
}
