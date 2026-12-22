//! Klipten öğretme: kullanıcının kendi kliplerinde işaretlediği anlardan ekran şablonu çıkarır ve
//! şablonu kliplerde dener. Kayıttaki algılama ile aynı karşılaştırma ve aynı sayma kuralı kullanılır.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

use crate::models::ScreenTrigger;
use crate::screen_detect::{self as screen, Frames, Sighting, Template};
use crate::tool::{QUICK, Tool};

/// Tek örnekte ölçülemeyen beklenti: başka arka planda puan genelde bu kadara iner.
const ONE_SAMPLE: f32 = 0.85;
/// Öteki örneklerde bildirim, işaretlenen bölgeden en çok bu kadar uzakta aranır (kare kesri).
const REACH: f32 = 0.12;
/// Kullanıcı bildirimi göründüğü an değil, birazdan işaretler; tarama da saniyede birdir.
const SLACK: f64 = 1.0;

#[derive(Serialize)]
pub struct Lesson {
    /// Şablonun görülmemiş bir örnekte beklenen puanı.
    pub expected: f32,
    /// Bildirimin örneklerde görüldüğü yerleri kapsayan arama alanı.
    pub search: Vec<f32>,
}

/// İşaretlenen anlardan `out` şablonunu üretir. Bölge ilk örnekte seçilir; ötekilerde yeri kendiliğinden bulunur.
pub fn learn(samples: &[(PathBuf, f64)], region: &[f32], out: &Path) -> Result<Lesson, String> {
    let mut trigger = ScreenTrigger { region: region.to_vec(), ..Default::default() };
    let [left, top, rw, rh] = screen::region(&trigger);
    let (bx, by) = ((left - REACH).max(0.0), (top - REACH).max(0.0));
    trigger.search = vec![bx, by, (left + rw + REACH).min(1.0) - bx, (top + rh + REACH).min(1.0) - by];
    let (first, second) = samples.first().ok_or("Önce klipte en az bir an işaretle.")?;
    let width = screen::WIDTH as usize;
    let crop = format!("[0:v:0]{},scale={width}:-2,format=gray[o]", screen::crop_expr(screen::region(&trigger)));
    let seen = screen::decode(first, &crop, Frames::At(*second))?;
    let height = seen.len() / width;
    let flat = seen.iter().max().zip(seen.iter().min()).is_none_or(|(max, min)| max - min < 16);
    if height < 2 || flat {
        return Err("Seçilen bölgede ayırt edici bir şey yok; bildirimin yazısını ya da simgesini saracak şekilde seç.".into());
    }
    let anchor = Template::new(width, height, seen.iter().map(|&p| p as f32).collect());
    let (area, w, h) = screen::search_area(&trigger, &anchor);
    let images = samples
        .iter()
        .map(|(clip, second)| {
            let image = screen::decode(clip, &format!("[0:v:0]{area}[o]"), Frames::At(*second))?;
            if image.len() == w * h { Ok(image) } else { Err("Kare çözülemedi.".to_string()) }
        })
        .collect::<Result<Vec<_>, _>>()?;
    // Örnekler ilkine hizalanıp ortalanır: bildirim kalır, değişen arka plan silikleşir.
    let places: Vec<(usize, usize)> = images.iter().map(|image| screen::best_match(image, w, h, &anchor)).map(|(_, x, y)| (x, y)).collect();
    let crops: Vec<Vec<f32>> = images
        .iter()
        .zip(&places)
        .map(|(image, &(x, y))| {
            (y..y + height).flat_map(|row| image[row * w + x..row * w + x + width].iter().map(|&p| p as f32)).collect()
        })
        .collect();
    let average = |skip: Option<usize>| {
        let used: Vec<_> = crops.iter().enumerate().filter(|(i, _)| Some(*i) != skip).map(|(_, c)| c).collect();
        (0..width * height).map(|p| used.iter().map(|c| c[p]).sum::<f32>() / used.len() as f32).collect::<Vec<f32>>()
    };
    let expected = if images.len() < 2 {
        ONE_SAMPLE
    } else {
        // Her örnek, kendisi olmadan çıkarılan şablonla ölçülür.
        let unseen = |i: usize| screen::best_ncc(&images[i], w, h, &Template::new(width, height, average(Some(i))));
        (0..images.len()).map(unseen).fold(1.0, f32::min)
    };
    write_gray(&average(None), width, height, out)?;
    let span = |at: &dyn Fn(&(usize, usize)) -> usize, from: f32, length: f32, pixels: usize, own: f32| {
        let place = |p: usize| from + p as f32 / pixels as f32 * length;
        let low = place(places.iter().map(at).min().unwrap_or(0)) - own * screen::MARGIN;
        let high = place(places.iter().map(at).max().unwrap_or(0)) + own * (1.0 + screen::MARGIN);
        (low.max(0.0), high.min(1.0) - low.max(0.0))
    };
    let (x, sw) = span(&|p| p.0, bx, trigger.search[2], w, rw);
    let (y, sh) = span(&|p| p.1, by, trigger.search[3], h, rh);
    Ok(Lesson { expected, search: vec![x, y, sw, sh] })
}

fn write_gray(pixels: &[f32], width: usize, height: usize, out: &Path) -> Result<(), String> {
    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let raw = out.with_extension("raw");
    std::fs::write(&raw, pixels.iter().map(|p| p.round() as u8).collect::<Vec<u8>>()).map_err(|e| e.to_string())?;
    let made = crate::capture::background("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", &format!("{width}x{height}"), "-i"])
        .arg(&raw)
        .args(["-frames:v", "1", "-update", "1"])
        .arg(out)
        .stdin(std::process::Stdio::null())
        .tool_status(QUICK);
    let _ = std::fs::remove_file(&raw);
    if made.map_err(|e| e.to_string())?.success() { Ok(()) } else { Err("Şablon oluşturulamadı.".into()) }
}

/// Klibin her saniyesi için eşleşme puanı.
pub fn scores(clip: &Path, trigger: &ScreenTrigger) -> Result<Vec<f32>, String> {
    let template = screen::load_template(&trigger.template)?;
    let (area, w, h) = screen::search_area(trigger, &template);
    let raw = screen::decode(clip, &format!("[0:v:0]fps=1,{area}[o]"), Frames::All)?;
    Ok(raw.chunks_exact(w * h).map(|image| screen::best_ncc(image, w, h, &template)).collect())
}

/// Taranmış bir klip: saniye saniye puanlar ve olayın gerçekten olduğu anlar.
#[derive(Deserialize)]
pub struct Tried {
    pub scores: Vec<f32>,
    pub marks: Vec<f64>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Found {
    pub second: u32,
    /// İşaretli anlardan biri bu bulguya denk geliyor.
    pub marked: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub threshold: f32,
    /// Şablon klibin geri kalanından yeterince ayrılıyor mu?
    pub distinct: bool,
    pub found: Vec<Vec<Found>>,
    pub missed: Vec<Vec<f64>>,
}

/// Verilen eşikte (yoksa `expected` ile kliplerin arka planı arasından seçilir) bulunan ve kaçan anlar.
pub fn report(trigger: &ScreenTrigger, clips: &[Tried], expected: Option<f32>) -> Report {
    let mut trigger = trigger.clone();
    let mut distinct = true;
    if let Some(expected) = expected {
        let all: Vec<f32> = clips.iter().flat_map(|c| c.scores.iter().copied()).collect();
        let near = |t: f32| all.iter().filter(|s| (**s - t).abs() < screen::NEAR).count();
        // Bildirimli ve bildirimsiz kareler iki öbektir; eşik aralarındaki en boş yerin ortasıdır.
        let steps: Vec<f32> = (50..=((expected - screen::NEAR) * 100.0) as i32).map(|p| p as f32 / 100.0).collect();
        let fewest = steps.iter().map(|t| near(*t)).min();
        let empty: Vec<f32> = steps.into_iter().filter(|t| Some(near(*t)) == fewest).collect();
        trigger.threshold = empty.get(empty.len() / 2).copied().unwrap_or(0.5);
        let above = all.iter().filter(|s| **s >= trigger.threshold).count();
        distinct = !empty.is_empty() && above * 2 < all.len().max(1);
    }
    let repeats = crate::auto_events::repeats(crate::auto_events::kind(&trigger.game, &trigger.event));
    let (mut found, mut missed) = (Vec::new(), Vec::new());
    for clip in clips {
        let mut seen = Sighting::default();
        let start = std::time::SystemTime::UNIX_EPOCH;
        let mut hits = Vec::new();
        let mut left = clip.marks.clone();
        let mut covered = None;
        for (i, score) in clip.scores.iter().enumerate() {
            let at = start + std::time::Duration::from_secs(i as u64);
            let Some(hit) = seen.push(&trigger, repeats, at, *score).filter(|h| h.sure) else { continue };
            let second = hit.at.duration_since(start).unwrap_or_default().as_secs() as usize;
            // Bildirimin ekranda kaldığı aralığın tamamı aynı olaydır.
            let shown = |s: &f32| *s >= trigger.threshold - screen::NEAR;
            let from = second - clip.scores[..second].iter().rev().take_while(|s| shown(s)).count();
            if covered.is_some_and(|end| second <= end) {
                continue;
            }
            let to = second + clip.scores[second..].iter().take_while(|s| shown(s)).count().max(1) - 1;
            covered = Some(to);
            let belongs = |m: &f64| *m >= from as f64 - SLACK && *m <= to as f64 + SLACK;
            hits.push(Found { second: second as u32, marked: clip.marks.iter().any(belongs) });
            left.retain(|m| !belongs(m));
        }
        found.push(hits);
        missed.push(left);
    }
    Report { threshold: trigger.threshold, distinct, found, missed }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Hareketli arka planda, `at` saniyesinden başlayarak 3 saniye görünen yarı saydam bildirim.
    fn clip(dir: &Path, name: &str, source: &str, at: u32, top: u32) -> PathBuf {
        let out = dir.join(name);
        let shown = format!("enable='between(t,{at},{})'", at + 3);
        let panel = format!(",drawbox=x=490:y={}:w=220:h=60:color=black@0.6:t=fill:{shown}", top - 10);
        let boxes: String = [(0, 0, 14, 40), (22, 0, 40, 10), (22, 28, 60, 12), (90, 6, 10, 30), (110, 0, 50, 14), (130, 20, 14, 20), (170, 4, 30, 30)]
            .iter()
            .map(|(x, y, w, h)| format!(",drawbox=x={}:y={}:w={w}:h={h}:color=white@0.9:t=fill:{shown}", 500 + x, top + y))
            .collect();
        let made = crate::capture::hidden("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", &format!("{source},format=yuv420p{panel}{boxes},trim=duration=10")])
            .args(crate::ffmpeg::h264_cpu(23, "veryfast"))
            .arg(&out)
            .status()
            .unwrap();
        assert!(made.success());
        out
    }

    /// Bildirim bazen 40 piksel aşağıda çıkıyor; arama alanı bunu örneklerden öğrenir.
    #[test]
    fn three_samples_teach_an_event_that_is_found_in_an_unseen_clip() {
        let dir = std::env::temp_dir().join(format!("axt-ogret-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let size = "size=1280x720:rate=30";
        let (high, low) = (160, 200);
        let a = clip(&dir, "a.mp4", &format!("mandelbrot={size}"), 2, high);
        let b = clip(&dir, "b.mp4", &format!("testsrc2={size}"), 4, low);
        let c = clip(&dir, "c.mp4", &format!("mandelbrot={size}:start_x=-0.75:start_y=0.1"), 5, high);
        let unseen = clip(&dir, "d.mp4", &format!("testsrc={size}"), 6, low);
        let region = [494.0 / 1280.0, 154.0 / 720.0, 212.0 / 1280.0, 52.0 / 720.0];
        let out = dir.join("templates").join("sablon.png");
        let Lesson { expected, search } = learn(&[(a.clone(), 3.5), (b, 5.2), (c, 6.0)], &region, &out).unwrap();
        assert!(expected > 0.6, "{expected}");
        assert!(search[1] < region[1] && search[1] + search[3] > region[1] + region[3] + 40.0 / 720.0 && search[3] < 0.2, "{search:?}");
        let trigger = ScreenTrigger { event: "kill".into(), region: region.to_vec(), search, template: out.to_string_lossy().into(), cooldown: 6, ..Default::default() };
        let clips = [(&a, 3.5), (&unseen, 7.0)].map(|(path, mark)| Tried { scores: scores(path, &trigger).unwrap(), marks: vec![mark] });
        assert!(clips.iter().all(|c| (10..=11).contains(&c.scores.len())), "saniyede bir puan");
        let report = report(&trigger, &clips, Some(expected));
        assert!(report.distinct, "{report:?}");
        assert_eq!(report.missed, [vec![], Vec::<f64>::new()], "{report:?} {:?}", clips[1].scores);
        for (found, at) in report.found.iter().zip([2u32, 6]) {
            assert!(found.len() == 1 && found[0].marked && found[0].second.abs_diff(at) <= 1, "{report:?}");
        }
        assert!(learn(&[], &region, &out).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn trigger(threshold: f32) -> ScreenTrigger {
        ScreenTrigger { event: "kill".into(), threshold, cooldown: 6, ..Default::default() }
    }

    #[test]
    fn report_separates_found_missed_and_extra() {
        let clips = [
            Tried { scores: vec![0.1, 0.9, 0.9, 0.9, 0.1, 0.1, 0.1, 0.8, 0.1], marks: vec![2.4, 5.0] },
            Tried { scores: vec![0.1; 5], marks: vec![] },
        ];
        let report = report(&trigger(0.75), &clips, None);
        assert_eq!(report.threshold, 0.75);
        assert_eq!(report.found, [vec![Found { second: 1, marked: true }, Found { second: 7, marked: false }], vec![]]);
        assert_eq!(report.missed, [vec![5.0], vec![]]);
    }

    /// Uzun süren tek bildirim tek bulgudur.
    #[test]
    fn long_notification_belongs_to_one_mark() {
        let clips = [Tried { scores: vec![0.9; 9], marks: vec![1.0] }];
        assert_eq!(report(&trigger(0.75), &clips, None).found[0], [Found { second: 0, marked: true }]);
    }

    #[test]
    fn threshold_is_chosen_between_background_and_samples() {
        let clips = [Tried { scores: vec![0.3, 0.3, 0.3, 0.9, 0.9, 0.3, 0.3, 0.3, 0.3, 0.3], marks: vec![4.0] }];
        let good = report(&trigger(0.75), &clips, Some(0.9));
        assert!((0.5..0.8).contains(&good.threshold) && good.distinct, "{good:?}");
        let clips = [Tried { scores: vec![0.85; 30], marks: vec![4.0] }];
        assert!(!report(&trigger(0.75), &clips, Some(0.88)).distinct, "bölge her karede aynı görünüyor");
        // Klibin üçte birinde işaretlenmemiş gerçek olaylar var (ölüm listesinde kendi adı).
        let clips = [Tried { scores: [vec![0.5; 25], vec![0.66; 5], vec![0.87; 15]].concat(), marks: vec![] }];
        let busy = report(&trigger(0.75), &clips, Some(0.89));
        assert!((0.7..0.8).contains(&busy.threshold) && busy.distinct, "{busy:?}");
    }
}

#[cfg(test)]
mod live {
    use super::*;

    /// Gerçek kliplerde: AXT_TEACH_TEST=<klip klasörü>, AXT_TEACH_AT="x,y,g,y2|dosya parçası@saniye|…", AXT_TEACH_EVENT=death
    #[test]
    fn teach_from_real_clips() {
        let (Ok(dir), Ok(plan)) = (std::env::var("AXT_TEACH_TEST"), std::env::var("AXT_TEACH_AT")) else { return };
        let mut parts = plan.split('|');
        let region: Vec<f32> = parts.next().unwrap().split(',').map(|n| n.parse().unwrap()).collect();
        let mut clips: Vec<PathBuf> = std::fs::read_dir(dir).unwrap().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "mp4")).collect();
        clips.sort();
        let samples: Vec<(PathBuf, f64)> = parts
            .map(|p| {
                let (name, second) = p.split_once('@').unwrap();
                (clips.iter().find(|c| c.to_string_lossy().contains(name)).unwrap().clone(), second.parse().unwrap())
            })
            .collect();
        let out = std::env::temp_dir().join(format!("axt-ogret-{}.png", uuid::Uuid::new_v4()));
        let started = std::time::Instant::now();
        let Lesson { expected, search } = learn(&samples, &region, &out).unwrap();
        println!("beklenen {expected:.2} · alan {search:.3?} · {:?}", started.elapsed());
        let event = std::env::var("AXT_TEACH_EVENT").unwrap_or("kill".into());
        let trigger = ScreenTrigger { event, region, search, template: out.to_string_lossy().into(), cooldown: 3, ..Default::default() };
        let started = std::time::Instant::now();
        let tried: Vec<Tried> = clips
            .iter()
            .map(|clip| Tried { scores: scores(clip, &trigger).unwrap(), marks: samples.iter().filter(|(c, _)| c == clip).map(|(_, s)| *s).collect() })
            .collect();
        println!("{} klip taraması {:?}", clips.len(), started.elapsed());
        let report = report(&trigger, &tried, Some(expected));
        println!("eşik {:.2} · ayırt edici {}", report.threshold, report.distinct);
        for (i, clip) in clips.iter().enumerate() {
            let best: Vec<String> = tried[i].scores.iter().enumerate().filter(|(_, s)| **s > 0.35).map(|(s, v)| format!("{s}:{v:.2}")).collect();
            println!("{} bulunan {:?} kaçan {:?}\n   {}", clip.file_name().unwrap().to_string_lossy(), report.found[i], report.missed[i], best.join(" "));
        }
        let _ = std::fs::remove_file(&out);
    }
}
