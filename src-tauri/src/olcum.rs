//! Parça ölçümleri (docs/OLCUM.md). Yalnızca elle çalışır:
//! AXT_OLCUM=<2 sn'lik mkv segmentleri olan klasör> cargo test --release --lib olcum -- --nocapture

use crate::capture::Segment;
use crate::models::{ScreenTrigger, UserSettings};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// Ortanca süre (ms).
fn median(times: usize, mut job: impl FnMut()) -> f64 {
    let mut all: Vec<f64> = (0..times)
        .map(|_| {
            let start = Instant::now();
            job();
            start.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    all.sort_by(f64::total_cmp);
    all[all.len() / 2]
}

fn triggers(dir: &Path, segment: &Path, count: usize) -> Vec<ScreenTrigger> {
    (0..count)
        .map(|i| {
            let region = [0.1 + 0.2 * i as f32, 0.7, 0.1, 0.05];
            let template = dir.join(format!("sablon{i}.png"));
            crate::screen_detect::make_template(segment, region, &template).unwrap();
            ScreenTrigger { region: region.to_vec(), template: template.to_string_lossy().into(), ..Default::default() }
        })
        .collect()
}

#[test]
fn olcum() {
    let Ok(dir) = std::env::var("AXT_OLCUM") else { return };
    let mut paths: Vec<PathBuf> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "mkv")).collect();
    paths.sort();
    let work = std::env::temp_dir().join(format!("axt-olcum-{}", std::process::id()));
    std::fs::create_dir_all(&work).unwrap();

    let windows = median(5, || {
        std::thread::sleep(Duration::from_millis(1100));
        let start = Instant::now();
        let _ = crate::games::list_windows();
        print!("{:.1} ", start.elapsed().as_secs_f64() * 1000.0);
    });
    println!("← pencere sayımı (ms), bekleme dahil ortanca {windows:.0}");
    let user = UserSettings::default();
    println!("ayar kopyası: {:.4} ms", median(1000, || drop(std::hint::black_box(user.clone()))));

    let game = "PUBG: BATTLEGROUNDS";
    for count in [1usize, 3] {
        let list = triggers(&work, &paths[3], count);
        let mut state = crate::hud_detect::HudState::default();
        println!(
            "ekran algılama, PUBG + {count} şablon: {:.0} ms / segment",
            median(7, || {
                let found = crate::screen_detect::scan(&paths[3], true, &list).unwrap();
                crate::hud_detect::feed(&found.hud, game, &mut state);
            })
        );
    }

    let segments = |n: usize| -> Vec<Segment> {
        paths.iter().cycle().take(n).enumerate().map(|(i, p)| Segment { generation: 1, index: i as u32, path: p.clone() }).collect()
    };
    let out = work.join("klip.mp4");
    let clip = segments(17);
    println!("30 sn klip kaydı: {:.0} ms", median(5, || { crate::capture::export(&clip, &out, Some((31.0, 30.0))).unwrap(); }));
    let session = segments(300);
    println!("10 dk oturum kaydı: {:.0} ms", median(1, || { crate::capture::export(&session, &out, None).unwrap(); }));
    let _ = std::fs::remove_dir_all(&work);
}
