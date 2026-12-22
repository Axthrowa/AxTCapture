//! Ekran tabanlı olay algılama: kendi kaydımızın karelerinde şablon eşleme.
//!
//! Kullanıcı bir ekran görüntüsünde öldürme bildiriminin çıktığı bölgeyi seçer; o bölge şablon olur.
//! Kapanan her segmentin yalnızca anahtar kareleri (saniyede ~1) çözülür, bölge küçük gri görüntüye
//! indirilir ve şablonla normalize çapraz korelasyon (NCC) ile karşılaştırılır. Küçük kaymalar için
//! bölge biraz genişletilip şablon içinde kaydırılır. Oyun belleğine/sürecine dokunulmaz.

use crate::tool::{LONG, QUICK, Tool};
use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use crate::models::ScreenTrigger;

/// Şablonun karşılaştırma genişliği (piksel).
pub(crate) const WIDTH: u32 = 96;
/// Bölgenin her yanda genişletilme oranı (kaymaya tolerans).
pub(crate) const MARGIN: f32 = 0.15;

pub(crate) fn region(trigger: &ScreenTrigger) -> [f32; 4] {
    let r = &trigger.region;
    let get = |i: usize, d: f32| r.get(i).copied().unwrap_or(d).clamp(0.0, 1.0);
    let (x, y) = (get(0, 0.0), get(1, 0.0));
    let w = get(2, 0.1).max(0.005).min(1.0 - x);
    let h = get(3, 0.05).max(0.005).min(1.0 - y);
    [x, y, w, h]
}

pub(crate) fn crop_expr([x, y, w, h]: [f32; 4]) -> String {
    format!("crop=w=iw*{w:.5}:h=ih*{h:.5}:x=iw*{x:.5}:y=ih*{y:.5}")
}

/// Ekran görüntüsünden şablon PNG'si üretir.
pub fn make_template(image: &Path, region_frac: [f32; 4], out: &Path) -> Result<(), String> {
    if let Some(parent) = out.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let fake = ScreenTrigger { region: region_frac.to_vec(), ..Default::default() };
    let status = crate::capture::background("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(image)
        .args(["-vf", &crop_expr(region(&fake)), "-frames:v", "1", "-update", "1"])
        .arg(out)
        .stdin(Stdio::null())
        .tool_status(QUICK)
        .map_err(|e| e.to_string())?;
    if status.success() && out.exists() {
        Ok(())
    } else {
        Err("Şablon oluşturulamadı.".into())
    }
}

/// Videonun hangi kareleri çözülür.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Frames {
    /// Yalnız anahtar kareler: kendi kaydımızda saniyede bir tane.
    Key,
    All,
    /// Verilen saniyedeki tek kare.
    At(f64),
}

/// Filtre grafiğinin [o] çıkışındaki ham kareler. `passthrough` olmazsa ffmpeg anahtar kareleri
/// kare hızını doldurmak için çoğaltır (2 yerine 64 kare).
pub(crate) fn decode(input: &Path, graph: &str, frames: Frames) -> Result<Vec<u8>, String> {
    let mut command = crate::capture::background("ffmpeg");
    // Bölgeler küçük: süzgeç başına iş parçacığı açmak, işin kendisinden pahalı.
    command.args(["-hide_banner", "-loglevel", "error", "-filter_complex_threads", "1"]);
    let video = input.extension().is_some_and(|e| matches!(e.to_string_lossy().to_lowercase().as_str(), "mkv" | "mp4" | "mov" | "webm"));
    match frames {
        Frames::Key if video => drop(command.args(["-skip_frame", "nokey"])),
        Frames::At(second) => drop(command.args(["-ss", &format!("{:.3}", second.max(0.0))])),
        _ => {}
    }
    command.arg("-i").arg(input).args(["-filter_complex", graph, "-map", "[o]", "-fps_mode", "passthrough"]);
    if matches!(frames, Frames::At(_)) {
        command.args(["-frames:v", "1"]);
    }
    let out = command
        .args(["-f", "rawvideo", "-"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .tool_output(LONG)
        .map_err(|e| e.to_string())?;
    if out.stdout.is_empty() {
        return Err("Kare çözülemedi.".into());
    }
    Ok(out.stdout)
}

pub(crate) struct Template {
    pub w: usize,
    pub h: usize,
    pixels: Vec<f32>,
    mean: f32,
    norm: f32,
}

impl Template {
    pub fn new(w: usize, h: usize, pixels: Vec<f32>) -> Self {
        let mean = pixels.iter().sum::<f32>() / pixels.len() as f32;
        let norm = pixels.iter().map(|p| (p - mean) * (p - mean)).sum::<f32>().sqrt();
        Template { w, h, pixels, mean, norm }
    }
}

pub(crate) fn load_template(path: &str) -> Result<std::sync::Arc<Template>, String> {
    static CACHE: Mutex<Option<HashMap<String, std::sync::Arc<Template>>>> = Mutex::new(None);
    if let Some(hit) = CACHE.lock().ok().and_then(|c| c.as_ref().and_then(|m| m.get(path).cloned())) {
        return Ok(hit);
    }
    // Silinmiş şablon için her segmentte boşuna süreç açılmasın.
    if !Path::new(path).is_file() {
        return Err("Şablon dosyası yok.".into());
    }
    let raw = decode(Path::new(path), &format!("[0:v:0]scale={WIDTH}:-2,format=gray[o]"), Frames::Key)?;
    let w = WIDTH as usize;
    let h = raw.len() / w;
    if h < 2 {
        return Err("Şablon çok küçük.".into());
    }
    let template = std::sync::Arc::new(Template::new(w, h, raw[..w * h].iter().map(|&p| p as f32).collect()));
    if let Ok(mut cache) = CACHE.lock() {
        cache.get_or_insert_with(HashMap::new).insert(path.to_string(), std::sync::Arc::clone(&template));
    }
    Ok(template)
}

/// Bir görüntüdeki en iyi NCC (−1…1); şablon görüntü içinde kaydırılarak aranır.
pub(crate) fn best_ncc(image: &[u8], iw: usize, ih: usize, t: &Template) -> f32 {
    best_match(image, iw, ih, t).0
}

/// En iyi NCC ve bulunduğu yer (x, y).
pub(crate) fn best_match(image: &[u8], iw: usize, ih: usize, t: &Template) -> (f32, usize, usize) {
    if iw < t.w || ih < t.h || t.norm <= f32::EPSILON {
        return (0.0, 0, 0);
    }
    let n = (t.w * t.h) as f32;
    let mut best = (-1.0f32, 0, 0);
    for oy in 0..=(ih - t.h) {
        for ox in 0..=(iw - t.w) {
            let mut sum = 0.0f32;
            let mut sum_sq = 0.0f32;
            let mut cross = 0.0f32;
            for y in 0..t.h {
                let row = (oy + y) * iw + ox;
                let trow = y * t.w;
                for x in 0..t.w {
                    let p = image[row + x] as f32;
                    sum += p;
                    sum_sq += p * p;
                    cross += p * (t.pixels[trow + x] - t.mean);
                }
            }
            let var = (sum_sq - sum * sum / n).max(0.0);
            if var <= f32::EPSILON {
                continue;
            }
            let score = cross / (var.sqrt() * t.norm);
            if score > best.0 {
                best = (score, ox, oy);
            }
        }
    }
    best
}

/// Şablonun aranacağı bölgenin süzgeci (gri) ve boyutu.
pub(crate) fn search_area(trigger: &ScreenTrigger, template: &Template) -> (String, usize, usize) {
    let [x, y, w, h] = region(trigger);
    let [bx, by, bw, bh] = if let [sx, sy, sw, sh] = trigger.search[..] {
        let (sx, sy) = (sx.clamp(0.0, 1.0 - w), sy.clamp(0.0, 1.0 - h));
        [sx, sy, sw.clamp(w, 1.0 - sx), sh.clamp(h, 1.0 - sy)]
    } else {
        // Kayma toleransı için genişletilmiş bölge.
        let (bx, by) = ((x - w * MARGIN).max(0.0), (y - h * MARGIN).max(0.0));
        [bx, by, ((x + w + w * MARGIN).min(1.0) - bx).max(0.001), ((y + h + h * MARGIN).min(1.0) - by).max(0.001)]
    };
    let big_w = ((template.w as f32 * bw / w).round() as usize).max(template.w);
    let big_h = ((template.h as f32 * bh / h).round() as usize).max(template.h);
    (format!("{},scale={big_w}:{big_h},format=gray", crop_expr([bx, by, bw, bh])), big_w, big_h)
}

/// Bir video segmentinde (yalnız anahtar kareler) ya da tek görüntüde en yüksek eşleşme puanı.
pub fn score(input: &Path, trigger: &ScreenTrigger) -> Result<f32, String> {
    load_template(&trigger.template)?;
    scan(input, false, std::slice::from_ref(trigger))?.scores[0].as_ref().map(|s| best(s)).ok_or_else(|| "Kare çözülemedi.".into())
}

fn best(scores: &[f32]) -> f32 {
    scores.iter().copied().fold(-1.0, f32::max)
}

/// Bir segmentin taraması: HUD bölgesinin RGB kareleri ve her tetikleyicinin kare kare puanı.
#[derive(Default)]
pub struct Scan {
    pub frames: usize,
    pub hud: Vec<u8>,
    pub scores: Vec<Option<Vec<f32>>>,
}

/// Puan eşiğin bu kadar altına inmeden bildirim ekrandan kalkmış sayılmaz (sıkıştırma ve solma payı).
pub(crate) const NEAR: f32 = 0.07;

/// Bir tetikleyicinin ekrandaki durumu; segmentler arasında korunur.
#[derive(Default)]
pub struct Sighting {
    since: Option<SystemTime>,
    best: f32,
    matched: bool,
    fired: Option<SystemTime>,
}

#[derive(Debug, PartialEq)]
pub struct Hit {
    pub at: SystemTime,
    pub score: f32,
    /// Eşiğe hiç ulaşmadan kaybolan benzer görüntü kesin sayılmaz.
    pub sure: bool,
}

impl Sighting {
    /// Bildirim kaybolup yeniden çıkınca bekleme süresi dolmasa da yeni olaydır; kaybolmadan sürerse
    /// bekleme süresi dolunca yeniden sayılır. `repeats` yanlışsa (ölüm, maç sonu) ikisi birden gerekir:
    /// hem kaybolup yeniden çıkmalı hem bekleme süresi dolmalı.
    pub fn push(&mut self, trigger: &ScreenTrigger, repeats: bool, at: SystemTime, score: f32) -> Option<Hit> {
        if score < trigger.threshold - NEAR {
            let gone = std::mem::replace(self, Sighting { fired: self.fired, ..Default::default() });
            return gone.since.filter(|_| !gone.matched).map(|at| Hit { at, score: gone.best, sure: false });
        }
        let since = *self.since.get_or_insert(at);
        self.best = self.best.max(score);
        if score < trigger.threshold {
            return None;
        }
        let new = !std::mem::replace(&mut self.matched, true);
        let waited = self.fired.map_or(true, |t| at.duration_since(t).unwrap_or_default() > Duration::from_secs(trigger.cooldown as u64));
        let counts = if repeats { waited || new } else { waited && new };
        if !counts {
            return None;
        }
        self.fired = Some(at);
        Some(Hit { at: if new { since } else { at }, score, sure: true })
    }
}

/// Dosyayı tek süreçte bir kez çözer. Bölgeler aynı genişliğe doldurulup alt alta dizilir; piksel
/// değerleri ayrı ayrı çözmekle birebir aynıdır. Şablonu okunamayan tetikleyicinin puanı None olur.
pub fn scan(input: &Path, hud: bool, triggers: &[ScreenTrigger]) -> Result<Scan, String> {
    let templates: Vec<_> = triggers.iter().map(|t| load_template(&t.template).ok()).collect();
    let mut areas: Vec<(String, usize, usize)> = hud.then(crate::hud_detect::region).into_iter().collect();
    areas.extend(triggers.iter().zip(&templates).filter_map(|(t, template)| Some(search_area(t, template.as_ref()?))));
    let Some(width) = areas.iter().map(|(_, w, _)| *w).max() else {
        return Ok(Scan { scores: vec![None; triggers.len()], ..Default::default() });
    };
    let count = areas.len();
    let labels = |prefix: &str| (0..count).map(|i| format!("[{prefix}{i}]")).collect::<String>();
    let mut graph = format!("[0:v:0]split={count}{}", labels("s"));
    for (i, (filter, _, h)) in areas.iter().enumerate() {
        graph.push_str(&format!(";[s{i}]{filter},format=rgb24,pad={width}:{h}:0:0[p{i}]"));
    }
    graph.push_str(&if count > 1 { format!(";{}vstack=inputs={count}[o]", labels("p")) } else { ";[p0]null[o]".into() });
    let raw = decode(input, &graph, Frames::Key)?;

    let row = width * 3;
    let frame = row * areas.iter().map(|(_, _, h)| h).sum::<usize>();
    let mut top = 0;
    // Bölgenin her karedeki satırları; griye çevrilmiş bölgede üç kanal eşittir, biri yeter.
    let mut take = |w: usize, h: usize, step: usize| -> Vec<Vec<u8>> {
        let at = top;
        top += h;
        raw.chunks_exact(frame)
            .map(|f| (at..at + h).flat_map(|y| f[y * row..y * row + w * 3].iter().step_by(step).copied()).collect())
            .collect()
    };
    let mut areas = areas.into_iter();
    let hud = match hud.then(|| areas.next()).flatten() {
        Some((_, w, h)) => take(w, h, 1).concat(),
        None => Vec::new(),
    };
    let scores = templates
        .iter()
        .map(|template| {
            let template = template.as_ref()?;
            let (_, w, h) = areas.next()?;
            Some(take(w, h, 3).iter().map(|image| best_ncc(image, w, h, template)).collect())
        })
        .collect();
    Ok(Scan { frames: raw.len() / frame, hud, scores })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Segmentte yalnızca anahtar kareler (saniyede bir) incelenir; bozuk şablon diğerlerini engellemez.
    #[test]
    fn one_scan_covers_hud_and_all_triggers() {
        let dir = std::env::temp_dir().join(format!("axt-scan-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let video = dir.join("seg.mkv");
        let made = crate::capture::hidden("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "mandelbrot=size=1280x720:rate=60:start_scale=1:end_scale=0.9,trim=duration=2"])
            .args(crate::ffmpeg::h264_cpu(16, "veryfast"))
            .args(["-pix_fmt", "yuv420p", "-force_key_frames", "expr:gte(t,n_forced*1)"])
            .arg(&video)
            .status()
            .unwrap();
        assert!(made.success());
        let trigger = |name: &str, at: [f32; 4]| {
            let template = dir.join(name);
            make_template(&video, at, &template).unwrap();
            ScreenTrigger { region: at.to_vec(), template: template.to_string_lossy().into(), ..Default::default() }
        };
        let (left, right) = (trigger("sol.png", [0.3, 0.4, 0.1, 0.08]), trigger("sag.png", [0.55, 0.45, 0.12, 0.06]));
        let broken = ScreenTrigger { template: dir.join("yok.png").to_string_lossy().into(), ..left.clone() };
        let elsewhere = ScreenTrigger { template: left.template.clone(), ..right.clone() };
        let found = scan(&video, true, &[left.clone(), broken, right, elsewhere]).unwrap();
        let (_, w, h) = crate::hud_detect::region();
        assert_eq!(found.hud.len(), 2 * w * h * 3, "2 saniyede 2 anahtar kare");
        let score = |i: usize| found.scores[i].as_ref().map(|s| best(s));
        assert!(score(0).unwrap() > 0.95 && score(2).unwrap() > 0.95, "{:?}", found.scores);
        assert_eq!((found.frames, score(1)), (2, None));
        assert!(score(3).unwrap() < 0.9, "{:?}", found.scores);
        assert_eq!(scan(&video, false, &[left.clone()]).unwrap().scores[0], found.scores[0], "tek ve toplu tarama aynı puanı verir");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Saniyede bir kare; dönen: (saniye, kesin mi).
    fn hits(repeats: bool, scores: &[f32]) -> Vec<(u64, bool)> {
        let trigger = ScreenTrigger { threshold: 0.75, cooldown: 6, ..Default::default() };
        let mut seen = Sighting::default();
        let at = |s: u64| SystemTime::UNIX_EPOCH + Duration::from_secs(s);
        let mut out = Vec::new();
        for (i, score) in scores.iter().enumerate() {
            if let Some(hit) = seen.push(&trigger, repeats, at(i as u64), *score) {
                out.push((hit.at.duration_since(SystemTime::UNIX_EPOCH).unwrap().as_secs(), hit.sure));
            }
        }
        out
    }

    #[test]
    fn each_new_notification_counts_even_within_the_cooldown() {
        // Üç öldürme 6 saniyeden kısa sürede: bildirim her seferinde kaybolup yeniden çıkıyor.
        assert_eq!(hits(true, &[0.1, 0.9, 0.9, 0.1, 0.9, 0.1, 0.9]), [(1, true), (4, true), (6, true)]);
        // Ekranda kalan tek bildirim, puanı oynasa da bir kez sayılır.
        assert_eq!(hits(true, &[0.9, 0.7, 0.9, 0.72, 0.9]), [(0, true)]);
        // Kaybolmadan süren bildirimde bekleme süresi dolunca yeniden sayılır.
        assert_eq!(hits(true, &[0.9; 9]), [(0, true), (7, true)]);
        // Ölüm ve maç sonu saniyeler içinde tekrarlanamaz.
        assert_eq!(hits(false, &[0.9, 0.1, 0.9, 0.1, 0.1, 0.1, 0.1, 0.9]), [(0, true), (7, true)]);
        // Ekranda uzun kalan ölüm ekranı tek ölümdür.
        assert_eq!(hits(false, &[0.9; 20]), [(0, true)]);
    }

    #[test]
    fn match_starts_when_the_notification_first_appears() {
        assert_eq!(hits(true, &[0.1, 0.7, 0.9, 0.1]), [(1, true)], "belirirken eşiğin biraz altında");
        assert_eq!(hits(true, &[0.1, 0.7, 0.72, 0.1]), [(1, false)], "eşiğe hiç ulaşmadı");
        assert_eq!(hits(true, &[0.1, 0.6, 0.1]), []);
    }

    #[test]
    fn ncc_finds_shifted_pattern() {
        let t_w = 8;
        let t_h = 4;
        let pattern: Vec<u8> = (0..t_w * t_h).map(|i| ((i * 37) % 251) as u8).collect();
        let pixels: Vec<f32> = pattern.iter().map(|&p| p as f32).collect();
        let t = Template::new(t_w, t_h, pixels);
        // 12x6 görüntü, desen (3,1) konumunda
        let (iw, ih) = (12, 6);
        let mut image = vec![10u8; iw * ih];
        for y in 0..t_h {
            for x in 0..t_w {
                image[(y + 1) * iw + x + 3] = pattern[y * t_w + x];
            }
        }
        assert!(best_ncc(&image, iw, ih, &t) > 0.99);
        let flat = vec![10u8; iw * ih];
        assert!(best_ncc(&flat, iw, ih, &t) < 0.1);
    }
}

#[cfg(test)]
mod live {
    use super::*;

    /// Gerçek ekran: görüntüden şablon al, aynı ekranın kısa videosunda ara.
    #[test]
    fn template_matches_real_capture() {
        let Ok(dir) = std::env::var("AXT_SCREEN_TEST") else { return };
        let dir = std::path::PathBuf::from(dir);
        std::fs::create_dir_all(&dir).unwrap();
        let shot = dir.join("shot.png");
        let video = dir.join("seg.mkv");
        let grab = |args: &[&str], out: &std::path::Path| {
            crate::capture::hidden("ffmpeg").args(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "gfxcapture=monitor_idx=0:max_framerate=30"])
                .args(args).arg(out).status().unwrap();
        };
        grab(&["-frames:v", "1", "-vf", "hwdownload,format=bgra", "-update", "1"], &shot);
        grab(&["-frames:v", "90", "-c:v", "hevc_nvenc", "-g", "30"], &video);
        // Şablon videonun ilk karesinden: aynı sıkıştırma, aynı içerik (oyun sahnesi değişse bile HUD sabit kalır).
        let first = dir.join("first.png");
        crate::capture::hidden("ffmpeg").args(["-hide_banner", "-loglevel", "error", "-y", "-i"]).arg(&video)
            .args(["-frames:v", "1", "-update", "1"]).arg(&first).status().unwrap();
        let template = dir.join("tpl.png");
        make_template(&first, [0.0, 0.955, 0.12, 0.045], &template).unwrap();
        let _ = &shot;
        let trigger = ScreenTrigger { region: vec![0.0, 0.955, 0.12, 0.045], template: template.to_string_lossy().to_string(), ..Default::default() };
        let same = score(&video, &trigger).unwrap();
        let mut moved = trigger.clone();
        moved.region = vec![0.45, 0.3, 0.12, 0.045];
        let other = score(&video, &moved).unwrap();
        println!("aynı bölge: {same:.3} · farklı bölge: {other:.3}");
        assert!(same > 0.9, "aynı bölge eşleşmeli");
        assert!(other < same);
    }
}
