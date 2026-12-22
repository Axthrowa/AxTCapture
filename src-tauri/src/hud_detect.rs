//! Yerleşik HUD algılayıcıları: resmi API'si olmayan oyunlarda (PUBG) olayları kendi kaydımızın
//! karelerinden bulur. Oyun belleğine/sürecine dokunulmaz; yalnızca kapanan segmentlerin anahtar
//! kareleri (saniyede ~1) çözülür ve ekranın küçük bir bölgesi incelenir.
//!
//! PUBG: kendi öldürmen/yere yıkman ekranın ortasının altında bir mesaj satırı olarak çıkar
//! ("… KARAKTERİN tarafından … YERE YIKILDI"); öldürmede hemen altında kırmızı, büyük
//! "N ÖLDÜRME / N KILL" sayacı belirir. Dilden bağımsız olması için yazı okunmaz:
//! mesaj satırı = ortalanmış, gölgeli beyaz yazı yoğunluğu; sayaç = ortalanmış kırmızı yazı.
//! Asist, aynı sayaç yerinde kırmızı sayı yerine mavi "ASSIST" yazısıdır.

use crate::tool::{LONG, Tool};
use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, SystemTime};

/// İncelenen bölge (kare kesri): x, y, genişlik, yükseklik.
const REGION: [f32; 4] = [0.25, 0.678, 0.50, 0.057];
/// Bölgenin indirildiği boyut.
const W: usize = 640;
const H: usize = 46;
/// Mesaj satırı ve sayaç bantları (satır aralığı, H içinde).
const MSG_ROWS: (usize, usize) = (0, 21);
const COUNT_ROWS: (usize, usize) = (23, 46);
/// Art arda öldürme serisinin kopma süresi (saniye).
const STREAK_GAP: u64 = 20;

/// Bu oyun için yerleşik algılayıcı var mı?
pub fn supports(game: &str) -> bool {
    is_pubg(game)
}

fn is_pubg(game: &str) -> bool {
    let lower = game.to_lowercase();
    lower.contains("pubg") || lower.contains("battlegrounds")
}

#[derive(Debug, Clone, PartialEq)]
pub struct HudEvent {
    pub kind: &'static str,
    pub title: String,
    /// Ekranda göründüğü an.
    pub at: SystemTime,
}

/// Algılayıcı durumu; segmentler arasında korunur (bir olay iki segmente bölünebilir).
#[derive(Default)]
pub struct HudState {
    game: String,
    message: Option<Vec<bool>>,
    counter: bool,
    assist: bool,
    pending_knock: Option<SystemTime>,
    streak: u32,
    last_kill: Option<SystemTime>,
}

impl HudState {
    fn reset_for(&mut self, game: &str) {
        if self.game != game {
            *self = HudState { game: game.to_string(), ..Default::default() };
        }
    }
}

/// Mesaj satırı: parlak (gölgeli/kenarlı) yazı pikselleri ortalanmış ve yeterince genişse sütun dizisi döner.
fn message_line(frame: &[u8]) -> Option<Vec<bool>> {
    let (y0, y1) = MSG_ROWS;
    let luma = |x: usize, y: usize| {
        let i = (y * W + x) * 3;
        (frame[i] as i32 + frame[i + 1] as i32 + frame[i + 2] as i32) / 3
    };
    let mut cols = vec![false; W];
    let mut count = 0usize;
    for y in y0..y1 {
        for x in 0..W {
            let i = (y * W + x) * 3;
            let bright = frame[i].min(frame[i + 1]).min(frame[i + 2]) > 190;
            if !bright {
                continue;
            }
            let l = luma(x, y);
            let edge = [(0i32, 2i32), (0, -2), (2, 0), (-2, 0)].iter().any(|&(dy, dx)| {
                let (nx, ny) = (x as i32 - dx, y as i32 - dy);
                nx >= 0 && ny >= y0 as i32 && (nx as usize) < W && (ny as usize) < y1 && l - luma(nx as usize, ny as usize) > 70
            });
            if edge {
                count += 1;
                cols[x] = true;
            }
        }
    }
    let used: Vec<usize> = (0..W).filter(|&x| cols[x]).collect();
    if count < 450 || used.len() < 140 {
        return None;
    }
    let center = used.iter().sum::<usize>() as f32 / used.len() as f32;
    ((center - W as f32 / 2.0).abs() < 90.0).then_some(cols)
}

/// Kırmızı öldürme sayacı ortada mı?
fn kill_counter(frame: &[u8]) -> bool {
    let (y0, y1) = COUNT_ROWS;
    let (mut count, mut sum, mut min_x, mut max_x) = (0usize, 0usize, W, 0usize);
    for y in y0..y1 {
        for x in 0..W {
            let i = (y * W + x) * 3;
            let (r, g, b) = (frame[i] as u32, frame[i + 1] as u32, frame[i + 2] as u32);
            if r > 150 && g < 90 && b < 90 && r > 2 * g {
                count += 1;
                sum += x;
                min_x = min_x.min(x);
                max_x = max_x.max(x);
            }
        }
    }
    if count < 150 {
        return false;
    }
    let center = sum as f32 / count as f32;
    (center - W as f32 / 2.0).abs() <= 40.0 && max_x - min_x <= 220
}

/// Mavi asist yazısı, kırmızı sayacın yerinde mi?
fn assist_mark(frame: &[u8]) -> bool {
    let (y0, y1) = COUNT_ROWS;
    let (mut count, mut sum, mut min_x, mut max_x, mut min_y, mut max_y) = (0usize, 0usize, W, 0usize, y1, y0);
    for y in y0..y1 {
        for x in 0..W {
            let i = (y * W + x) * 3;
            let (r, g, b) = (frame[i] as u32, frame[i + 1] as u32, frame[i + 2] as u32);
            if b > 150 && b > r + 40 && b > g && r < 160 {
                count += 1;
                sum += x;
                min_x = min_x.min(x);
                max_x = max_x.max(x);
                min_y = min_y.min(y);
                max_y = max_y.max(y);
            }
        }
    }
    if count < 150 || max_x < min_x || max_y < min_y {
        return false;
    }
    let center = sum as f32 / count as f32;
    let span = (max_x - min_x + 1) * (max_y - min_y + 1);
    // Dolu mavi düğme (lobi) yazı değildir; yazıda boşluk kalır.
    let text = count * 100 / span <= 80;
    text && (center - W as f32 / 2.0).abs() <= 40.0 && max_x - min_x <= 220
}

fn overlap(a: &[bool], b: &[bool]) -> f32 {
    let inter = a.iter().zip(b).filter(|(x, y)| **x && **y).count();
    let union = a.iter().zip(b).filter(|(x, y)| **x || **y).count();
    inter as f32 / union.max(1) as f32
}

fn kill_title(streak: u32) -> String {
    match streak {
        0 | 1 => "PUBG öldürme".into(),
        2 => "PUBG çift öldürme".into(),
        3 => "PUBG üçlü öldürme".into(),
        n => format!("PUBG {n} öldürme serisi"),
    }
}

/// Tek kare (W×H RGB24) → olaylar. Yere yıkma, aynı anda/hemen ardından sayaç çıkmazsa bildirilir.
fn step(state: &mut HudState, frame: &[u8], now: SystemTime) -> Vec<HudEvent> {
    let mut out = Vec::new();
    let message = message_line(frame);
    let counter = kill_counter(frame);
    let assist = assist_mark(frame);
    let new_message = match (&message, &state.message) {
        (Some(cur), Some(prev)) => overlap(cur, prev) < 0.5,
        (Some(_), None) => true,
        _ => false,
    };
    // Sayaç yeni çıktıysa ya da sayaç ekrandayken yeni öldürme mesajı geldiyse: öldürme.
    let new_kill = counter && (!state.counter || new_message);
    // Mavi yazı tek başına yetmez: lobi arayüzü de mavidir. Yeni öldürme mesajı da olmalı.
    let new_assist = assist && new_message && !new_kill;
    if new_kill {
        let continues = state.last_kill.is_some_and(|t| now.duration_since(t).unwrap_or_default().as_secs() <= STREAK_GAP);
        state.streak = if continues { state.streak + 1 } else { 1 };
        state.last_kill = Some(now);
        out.push(HudEvent { kind: "kill", title: kill_title(state.streak), at: now });
        state.pending_knock = None;
    } else if new_assist {
        out.push(HudEvent { kind: "assist", title: "PUBG asist".into(), at: now });
        state.pending_knock = None;
    } else if let Some(at) = state.pending_knock.take() {
        out.push(HudEvent { kind: "knock", title: "PUBG yere yıkma".into(), at });
    }
    if new_message && !new_kill && !new_assist {
        state.pending_knock = Some(now);
    }
    state.message = message;
    state.counter = counter;
    state.assist = assist;
    out
}

/// İncelenen bölgenin ffmpeg süzgeci (RGB24) ve boyutu.
pub fn region() -> (String, usize, usize) {
    let [x, y, w, h] = REGION;
    (format!("crop=w=iw*{w}:h=ih*{h}:x=iw*{x}:y=ih*{y},scale={W}:{H}:flags=area,format=rgb24"), W, H)
}

/// Kapanan bir kayıt segmentinin anahtar karelerini (`screen_detect::scan` çıktısı) işler. İlk kare `start`
/// anındadır, sonrakiler `every` arayla gelir.
pub fn feed(frames: &[u8], game: &str, state: &mut HudState, start: SystemTime, every: Duration) -> Vec<HudEvent> {
    state.reset_for(game);
    frames.chunks_exact(W * H * 3).enumerate().flat_map(|(i, frame)| step(state, frame, start + every * i as u32)).collect()
}

/// Bir videonun tamamını saniyede bir kare ile tarar (ayarlar ekranındaki "klibimde dene" ve testler).
/// Dönen değer: (saniye, olay).
pub fn scan_video(path: &Path, game: &str) -> Result<Vec<(u32, HudEvent)>, String> {
    if !supports(game) {
        return Err("Bu oyun için yerleşik algılayıcı yok.".into());
    }
    let raw = crate::capture::background("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-i"])
        .arg(path)
        .args(["-map", "0:v:0", "-vf", &format!("fps=1,{}", region().0), "-f", "rawvideo", "-"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .tool_output(LONG)
        .map_err(|e| e.to_string())?
        .stdout;
    let mut state = HudState { game: game.to_string(), ..Default::default() };
    let start = SystemTime::UNIX_EPOCH;
    let mut out = Vec::new();
    for (second, frame) in raw.chunks_exact(W * H * 3).enumerate() {
        for event in step(&mut state, frame, start + Duration::from_secs(second as u64)) {
            out.push((event.at.duration_since(start).unwrap_or_default().as_secs() as u32, event));
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blank() -> Vec<u8> {
        vec![60u8; W * H * 3]
    }

    /// Mesaj bandına beyaz "yazı" çizer (x0..x1 arası, iki pikselde bir sütun).
    fn draw_message(frame: &mut [u8], x0: usize, x1: usize) {
        for y in 6..16 {
            for x in (x0..x1).step_by(2) {
                let i = (y * W + x) * 3;
                frame[i..i + 3].copy_from_slice(&[240, 240, 240]);
            }
        }
    }

    fn draw_counter(frame: &mut [u8]) {
        for y in 28..42 {
            for x in 270..370 {
                if x % 3 != 0 {
                    let i = (y * W + x) * 3;
                    frame[i..i + 3].copy_from_slice(&[220, 30, 30]);
                }
            }
        }
    }

    #[test]
    fn knock_then_kill_with_streak() {
        let mut state = HudState::default();
        let t = SystemTime::now();
        assert!(step(&mut state, &blank(), t).is_empty());
        let mut knock = blank();
        draw_message(&mut knock, 120, 520);
        assert!(step(&mut state, &knock, t).is_empty(), "yere yıkma bir kare bekler");
        let events = step(&mut state, &knock, t + Duration::from_secs(1));
        assert_eq!(events.iter().map(|e| (e.kind, e.at)).collect::<Vec<_>>(), [("knock", t)], "ilk göründüğü an");
        // Aynı mesaj sürerken yeni olay yok.
        assert!(step(&mut state, &knock, t).is_empty());
        let mut kill = blank();
        draw_message(&mut kill, 180, 480);
        draw_counter(&mut kill);
        let events = step(&mut state, &kill, t);
        assert_eq!(events, vec![HudEvent { kind: "kill", title: "PUBG öldürme".into(), at: t }]);
        assert!(step(&mut state, &kill, t).is_empty());
        // Sayaç ekrandayken yeni mesaj = ikinci öldürme.
        let mut second = blank();
        draw_message(&mut second, 101, 421);
        draw_counter(&mut second);
        let events = step(&mut state, &second, t + Duration::from_secs(3));
        assert_eq!(events[0].title, "PUBG çift öldürme");
    }

    #[test]
    fn off_center_red_is_ignored() {
        let mut state = HudState::default();
        let mut frame = blank();
        for y in 28..42 {
            for x in 500..620 {
                let i = (y * W + x) * 3;
                frame[i..i + 3].copy_from_slice(&[220, 30, 30]);
            }
        }
        assert!(step(&mut state, &frame, SystemTime::now()).is_empty());
        assert!(step(&mut state, &frame, SystemTime::now()).is_empty());
    }

    fn draw_assist(frame: &mut [u8]) {
        for y in 28..42 {
            for x in 270..370 {
                if x % 3 != 0 {
                    let i = (y * W + x) * 3;
                    frame[i..i + 3].copy_from_slice(&[80, 160, 240]);
                }
            }
        }
    }

    #[test]
    fn blue_counter_is_assist_not_knock() {
        let mut state = HudState::default();
        let t = SystemTime::now();
        let mut frame = blank();
        draw_message(&mut frame, 140, 500);
        draw_assist(&mut frame);
        let events = step(&mut state, &frame, t);
        assert_eq!(events, vec![HudEvent { kind: "assist", title: "PUBG asist".into(), at: t }]);
        assert!(step(&mut state, &frame, t).is_empty());
    }

    #[test]
    fn blue_without_message_is_not_an_assist() {
        let mut state = HudState::default();
        let t = SystemTime::now();
        let mut frame = blank();
        draw_assist(&mut frame);
        assert!(step(&mut state, &frame, t).is_empty());
        assert!(step(&mut state, &frame, t).is_empty());
    }

    #[test]
    fn solid_blue_button_is_not_an_assist() {
        let mut state = HudState::default();
        let t = SystemTime::now();
        let mut frame = blank();
        draw_message(&mut frame, 140, 500);
        for y in 28..42 {
            for x in 270..370 {
                let i = (y * W + x) * 3;
                frame[i..i + 3].copy_from_slice(&[80, 160, 240]);
            }
        }
        let events = step(&mut state, &frame, t);
        assert!(events.iter().all(|e| e.kind != "assist"));
    }
}

#[cfg(test)]
mod live {
    use super::*;

    /// Gerçek PUBG klipleri: AXT_PUBG_TEST=<klasör> (mp4). Her klipte bulunan olayları yazdırır.
    #[test]
    fn pubg_clips() {
        let Ok(dir) = std::env::var("AXT_PUBG_TEST") else { return };
        let mut total = 0;
        let mut with_events = 0;
        let mut entries: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.path()).collect();
        entries.sort();
        for path in entries.iter().filter(|p| p.extension().is_some_and(|e| e == "mp4")) {
            let events = scan_video(path, "PUBG: BATTLEGROUNDS").unwrap();
            total += 1;
            if !events.is_empty() {
                with_events += 1;
            }
            let list: Vec<String> = events.iter().map(|(s, e)| format!("{}@{s}", e.kind)).collect();
            println!("{}: {}", path.file_name().unwrap().to_string_lossy(), list.join(" "));
        }
        println!("{with_events}/{total} klipte olay bulundu");
        assert!(with_events * 10 >= total * 8, "kliplerin çoğunda olay bulunmalı");
    }
}

#[cfg(test)]
mod segments {
    use super::*;

    /// Kayıt hattının ürettiğine benzer segmentler (hevc_nvenc, saniyede bir anahtar kare, 2 sn mkv)
    /// üzerinde, yalnız anahtar karelerle ve segmentler arası korunan durumla tarama.
    /// AXT_PUBG_SEGMENT_TEST=<mp4 klibi>
    #[test]
    fn keyframe_segments() {
        let Ok(clip) = std::env::var("AXT_PUBG_SEGMENT_TEST") else { return };
        let dir = std::env::temp_dir().join("axt_hud_segments");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let status = crate::capture::hidden("ffmpeg")
            .args(["-hide_banner", "-loglevel", "error", "-y", "-i", &clip, "-an", "-c:v", "hevc_nvenc", "-g", "120"])
            .args(["-force_key_frames", "expr:gte(t,n_forced*1)", "-f", "segment", "-segment_time", "2", "-reset_timestamps", "1"])
            .arg(dir.join("seg%03d.mkv"))
            .status()
            .unwrap();
        assert!(status.success());
        let mut paths: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.path()).collect();
        paths.sort();
        let mut state = HudState::default();
        let mut all = Vec::new();
        for (i, path) in paths.iter().enumerate() {
            let frames = crate::screen_detect::scan(path, true, &[]).unwrap().hud;
            for event in feed(&frames, "PUBG: BATTLEGROUNDS", &mut state, SystemTime::now(), Duration::from_secs(1)) {
                println!("segment {i}: {} · {}", event.kind, event.title);
                all.push(event);
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
        assert!(!all.is_empty(), "segmentlerde olay bulunmalı");
    }
}
