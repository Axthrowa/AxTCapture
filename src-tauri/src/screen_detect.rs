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

use crate::models::ScreenTrigger;

/// Şablonun karşılaştırma genişliği (piksel).
const WIDTH: u32 = 96;
/// Bölgenin her yanda genişletilme oranı (kaymaya tolerans).
const MARGIN: f32 = 0.15;

fn region(trigger: &ScreenTrigger) -> [f32; 4] {
    let r = &trigger.region;
    let get = |i: usize, d: f32| r.get(i).copied().unwrap_or(d).clamp(0.0, 1.0);
    let (x, y) = (get(0, 0.0), get(1, 0.0));
    let w = get(2, 0.1).max(0.005).min(1.0 - x);
    let h = get(3, 0.05).max(0.005).min(1.0 - y);
    [x, y, w, h]
}

fn crop_expr([x, y, w, h]: [f32; 4]) -> String {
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

fn decode_gray(input: &Path, filter: &str, keyframes: bool) -> Result<Vec<u8>, String> {
    let mut command = crate::capture::background("ffmpeg");
    command.args(["-hide_banner", "-loglevel", "error"]);
    if keyframes {
        command.args(["-skip_frame", "nokey"]);
    }
    let out = command
        .arg("-i")
        .arg(input)
        .args(["-map", "0:v:0", "-vf", filter, "-f", "rawvideo", "-"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .tool_output(LONG)
        .map_err(|e| e.to_string())?;
    if out.stdout.is_empty() {
        return Err("Kare çözülemedi.".into());
    }
    Ok(out.stdout)
}

struct Template {
    w: usize,
    h: usize,
    pixels: Vec<f32>,
    mean: f32,
    norm: f32,
}

fn load_template(path: &str) -> Result<std::sync::Arc<Template>, String> {
    static CACHE: Mutex<Option<HashMap<String, std::sync::Arc<Template>>>> = Mutex::new(None);
    if let Some(hit) = CACHE.lock().ok().and_then(|c| c.as_ref().and_then(|m| m.get(path).cloned())) {
        return Ok(hit);
    }
    let raw = decode_gray(Path::new(path), &format!("scale={WIDTH}:-2,format=gray"), false)?;
    let w = WIDTH as usize;
    let h = raw.len() / w;
    if h < 2 {
        return Err("Şablon çok küçük.".into());
    }
    let pixels: Vec<f32> = raw[..w * h].iter().map(|&p| p as f32).collect();
    let mean = pixels.iter().sum::<f32>() / pixels.len() as f32;
    let norm = pixels.iter().map(|p| (p - mean) * (p - mean)).sum::<f32>().sqrt();
    let template = std::sync::Arc::new(Template { w, h, pixels, mean, norm });
    if let Ok(mut cache) = CACHE.lock() {
        cache.get_or_insert_with(HashMap::new).insert(path.to_string(), std::sync::Arc::clone(&template));
    }
    Ok(template)
}

/// Bir görüntüdeki en iyi NCC (−1…1); şablon görüntü içinde kaydırılarak aranır.
fn best_ncc(image: &[u8], iw: usize, ih: usize, t: &Template) -> f32 {
    if iw < t.w || ih < t.h || t.norm <= f32::EPSILON {
        return 0.0;
    }
    let n = (t.w * t.h) as f32;
    let mut best = -1.0f32;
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
            if score > best {
                best = score;
            }
        }
    }
    best
}

/// Bir video segmentinde (yalnız anahtar kareler) ya da tek görüntüde en yüksek eşleşme puanı.
pub fn score(input: &Path, trigger: &ScreenTrigger) -> Result<f32, String> {
    let template = load_template(&trigger.template)?;
    let [x, y, w, h] = region(trigger);
    // Kayma toleransı için genişletilmiş bölge.
    let bx = (x - w * MARGIN).max(0.0);
    let by = (y - h * MARGIN).max(0.0);
    let bw = ((x + w + w * MARGIN).min(1.0) - bx).max(0.001);
    let bh = ((y + h + h * MARGIN).min(1.0) - by).max(0.001);
    let big_w = ((template.w as f32 * bw / w).round() as usize).max(template.w);
    let big_h = ((template.h as f32 * bh / h).round() as usize).max(template.h);
    let filter = format!("{},scale={big_w}:{big_h},format=gray", crop_expr([bx, by, bw, bh]));
    let is_video = input
        .extension()
        .map(|e| matches!(e.to_string_lossy().to_lowercase().as_str(), "mkv" | "mp4" | "mov" | "webm"))
        .unwrap_or(false);
    let raw = decode_gray(input, &filter, is_video)?;
    let frame = big_w * big_h;
    Ok(raw
        .chunks_exact(frame)
        .map(|image| best_ncc(image, big_w, big_h, &template))
        .fold(-1.0, f32::max))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ncc_finds_shifted_pattern() {
        let t_w = 8;
        let t_h = 4;
        let pattern: Vec<u8> = (0..t_w * t_h).map(|i| ((i * 37) % 251) as u8).collect();
        let pixels: Vec<f32> = pattern.iter().map(|&p| p as f32).collect();
        let mean = pixels.iter().sum::<f32>() / pixels.len() as f32;
        let norm = pixels.iter().map(|p| (p - mean) * (p - mean)).sum::<f32>().sqrt();
        let t = Template { w: t_w, h: t_h, pixels, mean, norm };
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
