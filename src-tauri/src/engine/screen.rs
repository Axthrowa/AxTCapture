//! Ekran algılamanın kayıt döngüsündeki yarısı: sıradaki parçayı seçer, bulunanları olaya çevirir.

use super::*;
use crate::hud_detect::HudState;
use crate::models::ScreenTrigger;
use crate::screen_detect::{Hit, Sighting};

/// Bundan eski parçalar taranmaz: olay bulunsa da klibi için geç kalınmıştır.
const BACKLOG: usize = 15;

/// Parçalar arasında korunan durum (bir bildirim iki parçaya bölünebilir).
#[derive(Default)]
pub(super) struct ScreenMemory {
    hud: HudState,
    seen: HashMap<String, Sighting>,
}

/// Tarama sürüyor işareti; tarama panikle bitse de kalkar.
pub(super) struct Busy(Arc<AtomicBool>);

impl Busy {
    /// Başka tarama sürüyorsa None.
    pub(super) fn start(flag: &Arc<AtomicBool>) -> Option<Busy> {
        (!flag.swap(true, Ordering::SeqCst)).then(|| Busy(Arc::clone(flag)))
    }
}

impl Drop for Busy {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Kapanmış parçaların sonuncusu. Kuşağın son parçası hâlâ yazılıyordur.
pub(super) fn last_closed(segs: &[Segment], generation: u32) -> Option<&Segment> {
    segs.iter().filter(|s| s.generation == generation).rev().nth(1)
}

/// Taranacak sıradaki kapanmış parça: tarama gecikirse aradakiler atlanmaz.
pub(super) fn next_to_scan(segs: &[Segment], generation: u32, scanned: (u32, u32)) -> Option<&Segment> {
    let last = last_closed(segs, generation)?.key();
    let waiting = segs.iter().filter(|s| s.generation == generation && s.key() > scanned && s.key() <= last);
    let skip = waiting.clone().count().saturating_sub(BACKLOG);
    waiting.skip(skip).next()
}

/// Kapanan parçadaki olaylar, oluş sırasıyla.
pub(super) fn detect(segment: &Segment, game: &str, builtin: bool, hud_assists: bool, triggers: &[ScreenTrigger], memory: &mut ScreenMemory) -> Vec<GameEvent> {
    let Ok(found) = crate::screen_detect::scan(&segment.path, builtin, triggers) else { return Vec::new() };
    // Anahtar kareler parçaya eşit aralıkla dağılır.
    let (start, length) = segment.started().unwrap_or((SystemTime::now(), 0.0));
    let every = Duration::from_secs_f64(length / found.frames.max(1) as f64);
    let base = GameEvent { game: game.into(), in_match: true, source: "ekran".into(), ..Default::default() };
    // Düz "kill" çoklu öldürme sayacına bırakılır.
    let sub = |id: &str| if id == "kill" { String::new() } else { id.to_string() };
    let mut events = Vec::new();
    for event in crate::hud_detect::feed(&found.hud, game, &mut memory.hud, start, every) {
        if event.kind == "assist" && !hud_assists {
            continue;
        }
        events.push(GameEvent {
            subkind: sub(event.kind),
            kind: event.kind.into(),
            title: event.title,
            detail: "ekrandan algılandı".into(),
            at: Some(event.at),
            ..base.clone()
        });
    }
    for (trigger, scores) in triggers.iter().zip(&found.scores) {
        // Tetikleyicinin olayı katalog kimliği olabilir (victory_royale, knife_kill…); genel türü katalogdan gelir.
        let kind = crate::auto_events::event(game, &trigger.event).map_or(trigger.event.as_str(), |e| e.kind);
        let repeats = !matches!(kind, "death" | "ace" | "win" | "matchend");
        let title = if trigger.label.is_empty() { "Ekrandan algılandı" } else { &trigger.label };
        let seen = memory.seen.entry(trigger.id.clone()).or_default();
        for (i, score) in scores.iter().flatten().enumerate() {
            let Some(Hit { at, score, sure }) = seen.push(trigger, repeats, start + every * i as u32, *score) else { continue };
            events.push(GameEvent {
                subkind: sub(&trigger.event),
                kind: kind.into(),
                title: title.into(),
                detail: format!("eşleşme %{:.0}", score * 100.0),
                at: Some(at),
                unsure: !sure,
                ..base.clone()
            });
        }
    }
    events.sort_by_key(|e| e.at);
    events
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment(generation: u32, index: u32) -> Segment {
        Segment { generation, index, path: PathBuf::new() }
    }

    /// Tarama yavaşlayınca aradaki parçalar atlanmaz; çok geride kalınırsa eskiler bırakılır.
    #[test]
    fn segments_are_scanned_in_order() {
        let mut segs: Vec<Segment> = (1..=5).map(|i| segment(1, i)).collect();
        let next = |segs: &[Segment], scanned| next_to_scan(segs, 1, scanned).map(|s| s.index);
        assert_eq!(next(&segs, (0, 0)), Some(1));
        assert_eq!(next(&segs, (1, 2)), Some(3));
        assert_eq!(next(&segs, (1, 4)), None, "5 hâlâ yazılıyor");
        segs = (1..=100).map(|i| segment(1, i)).collect();
        assert_eq!(next(&segs, (1, 10)), Some(99 - BACKLOG as u32 + 1));
        segs.push(segment(2, 1));
        assert_eq!(next_to_scan(&segs, 2, (1, 99)), None);
        assert_eq!(next_to_scan(&[], 1, (0, 0)), None);
    }

    /// Tek panik, algılamayı uygulama kapanana dek durdurmamalı.
    #[test]
    fn a_panicking_scan_does_not_stop_detection() {
        let flag = Arc::new(AtomicBool::new(false));
        let busy = Busy::start(&flag).unwrap();
        assert!(Busy::start(&flag).is_none(), "iki tarama aynı anda koşmaz");
        let scan = thread::spawn(move || {
            let _busy = busy;
            panic!("deneme");
        });
        assert!(scan.join().is_err());
        assert!(Busy::start(&flag).is_some());
    }

    /// 2 saniyelik gerçek parçalarda 1, 3 ve 7. saniyede çıkan bildirim: üç olay, ekranda göründükleri anla.
    #[test]
    fn notifications_are_found_at_the_moment_they_appear() {
        let dir = std::env::temp_dir().join(format!("axt-ekran-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let video = |filter: &str, extra: &[&str], out: &str| {
            let made = capture::hidden("ffmpeg")
                .args(["-v", "error", "-y", "-f", "lavfi", "-i", "color=gray:size=640x360:rate=30:duration=10", "-f", "lavfi", "-i", "testsrc=size=160x40:rate=30:duration=10"])
                .args(["-filter_complex", filter])
                .args(crate::ffmpeg::h264_cpu(18, "veryfast"))
                .args(["-pix_fmt", "yuv420p", "-bf", "0", "-g", "60", "-force_key_frames", "expr:gte(t,n_forced*1)"])
                .args(extra)
                .arg(dir.join(out))
                .status()
                .unwrap();
            assert!(made.success());
        };
        let still = "[1:v]trim=end_frame=1,loop=-1:1,setpts=N/30/TB[n];[0:v][n]overlay=x=240:y=200:shortest=1";
        video(still, &["-t", "1"], "sablon.mp4");
        let shown = format!("{still}:enable='between(t,0.9,1.9)+between(t,2.9,3.9)+between(t,6.9,8.9)'");
        video(&shown, &["-f", "segment", "-segment_time", "2", "-segment_format", "matroska", "-reset_timestamps", "1", "-segment_start_number", "1"], "g0001_%06d.mkv");
        let region = [240.0 / 640.0, 200.0 / 360.0, 160.0 / 640.0, 40.0 / 360.0];
        let template = dir.join("sablon.png");
        crate::screen_detect::make_template(&dir.join("sablon.mp4"), region, &template).unwrap();
        let trigger = ScreenTrigger { id: "t".into(), event: "kill".into(), region: region.to_vec(), template: template.to_string_lossy().into(), threshold: 0.75, cooldown: 6, enabled: true, ..Default::default() };

        let began = SystemTime::now() - Duration::from_secs(60);
        let segs = capture::list_segments(&dir);
        assert_eq!(segs.len(), 5);
        let mut memory = ScreenMemory::default();
        let mut found = Vec::new();
        for (i, segment) in segs.iter().enumerate() {
            let file = fs::File::options().write(true).open(&segment.path).unwrap();
            file.set_modified(began + Duration::from_secs(2 * (i as u64 + 1))).unwrap();
            drop(file);
            for event in detect(segment, "VALORANT", false, false, std::slice::from_ref(&trigger), &mut memory) {
                assert_eq!((event.kind.as_str(), event.unsure), ("kill", false));
                found.push(event.at.unwrap().duration_since(began).unwrap().as_secs_f64().round() as u32);
            }
        }
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(found, [1, 3, 7]);
    }
}
