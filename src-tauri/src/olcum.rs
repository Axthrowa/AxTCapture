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
                crate::hud_detect::feed(&found.hud, game, &mut state, std::time::SystemTime::now(), Duration::from_secs(1));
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

/// Kayıt kodlayıcısının gerçek argümanlarıyla boyut ve kalite tablosu (Q1).
/// AXT_OLCUM_KODLAMA=<örnek videolar klasörü>, isteğe bağlı AXT_OLCUM_BAS=<kaçıncı saniyeden>.
/// Her videonun 6 saniyesi kodlanır; ilk videodan bir de durağan sahne üretilir.
#[test]
fn kodlama() {
    let Ok(dir) = std::env::var("AXT_OLCUM_KODLAMA") else { return };
    let start = std::env::var("AXT_OLCUM_BAS").unwrap_or_else(|_| "5".into());
    let work = std::env::temp_dir().join(format!("axt-kodlama-{}", std::process::id()));
    std::fs::create_dir_all(&work).unwrap();
    let run = |args: &[&str]| {
        let out = crate::capture::hidden("ffmpeg").args(["-hide_banner", "-y"]).args(args).current_dir(&work).output().unwrap();
        let log = String::from_utf8_lossy(&out.stderr).to_string();
        assert!(out.status.success(), "{log}");
        log
    };
    let mut samples = Vec::new();
    let mut videos: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "mp4")).collect();
    videos.sort();
    // Kaynak kayıpsız kopyalanır: her kodlama ve ölçüm aynı karelerden başlar.
    let lossless = ["-an", "-r", "60", "-c:v", "h264_nvenc", "-preset", "p1", "-tune", "lossless", "-pix_fmt", "yuv420p"];
    for (i, video) in videos.iter().enumerate() {
        let path = video.to_string_lossy();
        let name: String = video.file_stem().unwrap().to_string_lossy().chars().take(16).collect();
        run(&[&["-ss", &start, "-t", "6", "-i", &path], &lossless[..], &[&format!("k{i}.mkv")]].concat());
        samples.push((name, format!("k{i}.mkv")));
    }
    run(&["-i", "k0.mkv", "-frames:v", "1", "durgun.png"]);
    run(&[&["-loop", "1", "-i", "durgun.png", "-t", "6"], &lossless[..], &["durgun.mkv"]].concat());
    samples.push(("durağan sahne".into(), "durgun.mkv".into()));

    println!("| Sahne | Kodlayıcı | CQ | Mbps | 30 sn klip MB | VMAF | Hız |\n|---|---|---|---|---|---|---|");
    for (name, source) in &samples {
        for (encoder, cq) in [("hevc_nvenc", 23), ("hevc_nvenc", 26), ("hevc_nvenc", 28), ("hevc_nvenc", 30), ("av1_nvenc", 26), ("av1_nvenc", 28), ("h264_nvenc", 28)] {
            let mut user = UserSettings::default();
            (user.cq, user.quality_preset) = (cq, "custom".into());
            let args = crate::capture::encoder_args(encoder, &user, 60, crate::capture::FULL_HD);
            let at = Instant::now();
            run(&[&["-i", source.as_str()], &args.iter().map(String::as_str).collect::<Vec<_>>()[..], &["cikti.mkv"]].concat());
            let speed = 6.0 / at.elapsed().as_secs_f64();
            let mbps = std::fs::metadata(work.join("cikti.mkv")).unwrap().len() as f64 * 8.0 / 6.0 / 1e6;
            let log = run(&["-i", "cikti.mkv", "-i", source, "-lavfi", "[0:v][1:v]libvmaf=n_threads=10:n_subsample=4", "-f", "null", "-"]);
            let vmaf: f64 = log.rsplit("VMAF score:").next().unwrap().split_whitespace().next().unwrap().parse().unwrap();
            println!("| {name} | {encoder} | {cq} | {mbps:.1} | {:.1} | {vmaf:.1} | {speed:.1}x |", mbps * 30.0 / 8.0);
        }
    }
    let _ = std::fs::remove_dir_all(&work);
}
