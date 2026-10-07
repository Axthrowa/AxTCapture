//! Video düzenleyicinin ffmpeg tarafı: medya bilgisi, ara kopya, dalga formu,
//! film şeridi, ses miksajı ve son dosyanın birleştirilmesi. Tauri'den bağımsızdır.

use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;

pub fn cmd(program: &str) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command.stdin(Stdio::null());
    command
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub path: String,
    pub name: String,
    pub kind: String,
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub has_audio: bool,
    /// Kütüphane taramasında alt klasör adı (kategori). Boşsa kök klasör.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub group: String,
}

pub fn kind_from_name(name: &str) -> Option<&'static str> {
    let ext = Path::new(name)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "mp4" | "mkv" | "mov" | "webm" | "avi" | "m4v" | "wmv" | "flv" | "ts" => Some("video"),
        "mp3" | "wav" | "ogg" | "m4a" | "aac" | "flac" | "opus" | "wma" => Some("audio"),
        "gif" => Some("gif"),
        "png" | "jpg" | "jpeg" | "webp" | "bmp" | "avif" => Some("image"),
        _ => None,
    }
}

pub fn probe(path: &str) -> Result<MediaInfo, String> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(format!("Dosya bulunamadı: {path}"));
    }
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let mut kind = kind_from_name(&name).ok_or_else(|| format!("Desteklenmeyen dosya türü: {name}"))?.to_string();
    let out = cmd("ffprobe")
        .args(["-v", "error", "-show_streams", "-show_format", "-of", "json"])
        .arg(p)
        .output()
        .map_err(|e| format!("ffprobe çalıştırılamadı: {e}"))?;
    let json: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_default();
    let mut info = MediaInfo { path: path.to_string(), name, kind: kind.clone(), ..Default::default() };
    let num = |v: &serde_json::Value| -> f64 {
        v.as_f64()
            .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
            .unwrap_or(0.0)
    };
    info.duration = num(&json["format"]["duration"]);
    if let Some(streams) = json["streams"].as_array() {
        for s in streams {
            match s["codec_type"].as_str() {
                Some("video") if info.width == 0 => {
                    info.width = s["width"].as_u64().unwrap_or(0) as u32;
                    info.height = s["height"].as_u64().unwrap_or(0) as u32;
                    if info.duration <= 0.0 {
                        info.duration = num(&s["duration"]);
                    }
                    // döndürülmüş telefon videoları
                    let rot = s["side_data_list"]
                        .as_array()
                        .and_then(|l| l.iter().find_map(|d| d["rotation"].as_f64()))
                        .or_else(|| s["tags"]["rotate"].as_str().and_then(|r| r.parse().ok()))
                        .unwrap_or(0.0);
                    if (rot.abs() - 90.0).abs() < 1.0 || (rot.abs() - 270.0).abs() < 1.0 {
                        std::mem::swap(&mut info.width, &mut info.height);
                    }
                }
                Some("audio") => info.has_audio = true,
                _ => {}
            }
        }
    }
    if kind == "video" && info.width == 0 && info.has_audio {
        kind = "audio".into();
        info.kind = kind.clone();
    }
    if kind == "image" {
        info.duration = 0.0;
    }
    if (kind == "video" || kind == "audio") && info.duration <= 0.0 {
        return Err(format!("Medya okunamadı: {}", info.name));
    }
    Ok(info)
}

pub fn has_audio(path: &str) -> bool {
    cmd("ffprobe")
        .args(["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0"])
        .arg(path)
        .output()
        .map(|o| !String::from_utf8_lossy(&o.stdout).trim().is_empty())
        .unwrap_or(false)
}

fn file_key(path: &str, extra: &str) -> String {
    let mut h = DefaultHasher::new();
    path.hash(&mut h);
    extra.hash(&mut h);
    if let Ok(meta) = fs::metadata(path) {
        meta.len().hash(&mut h);
        if let Ok(m) = meta.modified() {
            if let Ok(d) = m.duration_since(std::time::UNIX_EPOCH) {
                d.as_secs().hash(&mut h);
            }
        }
    }
    format!("{:016x}", h.finish())
}

fn run(mut command: Command, what: &str) -> Result<(), String> {
    let out = command.stdout(Stdio::null()).stderr(Stdio::piped()).output().map_err(|e| format!("{what}: ffmpeg çalıştırılamadı ({e})"))?;
    if out.status.success() {
        Ok(())
    } else {
        let err = String::from_utf8_lossy(&out.stderr);
        let tail: Vec<&str> = err.lines().rev().take(6).collect();
        Err(format!("{what} başarısız:\n{}", tail.into_iter().rev().collect::<Vec<_>>().join("\n")))
    }
}

/// Eski önbellek dosyalarını temizler (2 günden eski ara kopyalar).
pub fn prune_cache(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    let limit = std::time::Duration::from_secs(2 * 24 * 3600);
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.starts_with("proxy_") {
            continue;
        }
        if let Ok(meta) = e.metadata() {
            if let Ok(m) = meta.modified() {
                if m.elapsed().map(|d| d > limit).unwrap_or(false) {
                    let _ = fs::remove_file(e.path());
                }
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Proxy {
    pub path: String,
    pub offset: f64,
}

/// Dışa aktarma için her karesi anahtar kare olan ara kopya (hızlı ve kare-doğru arama).
pub fn proxy(cache: &Path, path: &str, start: f64, end: f64, max_w: u32, max_h: u32) -> Result<Proxy, String> {
    let _ = fs::create_dir_all(cache);
    prune_cache(cache);
    let start = start.max(0.0);
    let len = (end - start).max(0.1);
    let key = file_key(path, &format!("{start:.3}|{len:.3}|{max_w}|{max_h}"));
    let out = cache.join(format!("proxy_{key}.mp4"));
    if out.exists() && fs::metadata(&out).map(|m| m.len() > 1024).unwrap_or(false) {
        return Ok(Proxy { path: out.to_string_lossy().to_string(), offset: start });
    }
    let tmp = cache.join(format!("proxy_{key}.part.mp4"));
    let mut c = cmd("ffmpeg");
    c.args(["-hide_banner", "-loglevel", "error", "-y", "-ss", &format!("{start:.3}"), "-i"])
        .arg(path)
        .args([
            "-t",
            &format!("{len:.3}"),
            "-an",
            "-sn",
            "-dn",
            "-vf",
            &format!("scale=w='min({max_w},iw)':h='min({max_h},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p"),
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-tune",
            "fastdecode",
            "-g",
            "1",
            "-crf",
            "14",
            "-movflags",
            "+faststart",
        ])
        .arg(&tmp);
    run(c, "Ara kopya")?;
    fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
    Ok(Proxy { path: out.to_string_lossy().to_string(), offset: start })
}

/// Önizleme ara kopyası: büyük/uzun kayıtlarda editör önizlemesi için düşük çözünürlüklü, sesli,
/// normal GOP'lu kopya. Dışa aktarma her zaman özgün dosyayı kullanır.
pub fn preview_proxy(cache: &Path, path: &str) -> Result<String, String> {
    let _ = fs::create_dir_all(cache);
    let key = file_key(path, "preview540");
    let out = cache.join(format!("preview_{key}.mp4"));
    if out.exists() && fs::metadata(&out).map(|m| m.len() > 1024).unwrap_or(false) {
        return Ok(out.to_string_lossy().to_string());
    }
    let tmp = cache.join(format!("preview_{key}.part.mp4"));
    let enc = best_h264_encoder();
    let mut c = cmd("ffmpeg");
    c.args(["-hide_banner", "-loglevel", "error", "-y", "-i"]).arg(path).args([
        "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", "scale=w='min(960,iw)':h='min(540,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p",
        "-c:v", enc,
    ]);
    if enc == "libx264" {
        c.args(["-preset", "veryfast", "-crf", "30"]);
    } else {
        c.args(["-b:v", "3M"]);
    }
    c.args(["-g", "30", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart"]).arg(&tmp);
    run(c, "Önizleme kopyası")?;
    fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
    Ok(out.to_string_lossy().to_string())
}

pub const WAVE_RATE: usize = 50;

/// Saniyede 50 tepe değerli (0-255) dalga formu.
pub fn waveform(cache: &Path, path: &str) -> Result<Vec<u8>, String> {
    let _ = fs::create_dir_all(cache);
    let key = file_key(path, "wave2");
    let file = cache.join(format!("wave_{key}.bin"));
    if let Ok(data) = fs::read(&file) {
        return Ok(data);
    }
    if !has_audio(path) {
        let _ = fs::write(&file, b"");
        return Ok(Vec::new());
    }
    let rate = 2000usize;
    let mut child = cmd("ffmpeg")
        .args(["-hide_banner", "-loglevel", "error", "-i"])
        .arg(path)
        .args(["-map", "0:a:0", "-ac", "1", "-ar", &rate.to_string(), "-f", "s16le", "-"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut raw = Vec::new();
    child.stdout.take().unwrap().read_to_end(&mut raw).map_err(|e| e.to_string())?;
    let _ = child.wait();
    let per = rate / WAVE_RATE;
    let samples: Vec<i16> = raw.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
    let mut peaks = Vec::with_capacity(samples.len() / per + 1);
    for chunk in samples.chunks(per) {
        let p = chunk.iter().map(|s| (*s as i32).unsigned_abs()).max().unwrap_or(0);
        // hafif logaritmik ölçek: sessiz sesler de görünsün
        let v = (p as f64 / 32768.0).clamp(0.0, 1.0);
        let scaled = (v.sqrt() * 255.0).round() as u8;
        peaks.push(scaled);
    }
    let _ = fs::write(&file, &peaks);
    Ok(peaks)
}

pub const STRIP_FRAMES: u32 = 16;

pub fn filmstrip(cache: &Path, path: &str) -> Result<String, String> {
    let _ = fs::create_dir_all(cache);
    let key = file_key(path, "strip2");
    let out = cache.join(format!("strip_{key}.jpg"));
    if out.exists() {
        return Ok(out.to_string_lossy().to_string());
    }
    let info = probe(path)?;
    let dur = info.duration.max(0.5);
    let rate = (STRIP_FRAMES as f64 / dur).max(0.0005);
    let mut c = cmd("ffmpeg");
    c.args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(path)
        .args([
            "-vf",
            &format!("fps={rate:.5},scale=192:108:force_original_aspect_ratio=increase,crop=192:108,tile={STRIP_FRAMES}x1"),
            "-frames:v",
            "1",
            "-q:v",
            "5",
            "-update",
            "1",
        ])
        .arg(&out);
    run(c, "Film şeridi")?;
    Ok(out.to_string_lossy().to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioEntry {
    pub path: String,
    pub start: f64,
    pub duration: f64,
    pub in_point: f64,
    pub speed: f64,
    pub preserve_pitch: bool,
    pub volume: f64,
    pub fade_in: f64,
    pub fade_out: f64,
    /// Ses efektleri (gürültü azaltma, EQ, ses değiştirici, normalleştirme).
    #[serde(default)]
    pub fx: AudioFx,
    /// 0..1: diğer sesler (konuşma, oyun) yükselince bu iz ne kadar kısılsın (müzik için).
    #[serde(default)]
    pub duck: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AudioFx {
    pub denoise: bool,
    pub normalize: bool,
    /// dB: bas (110 Hz), orta (1 kHz), tiz (6 kHz)
    pub bass: f64,
    pub mid: f64,
    pub treble: f64,
    /// "", "robot", "echo", "radio", "deep", "chipmunk", "hall"
    pub voice: String,
}

/// Ses efekt zinciri (virgülle başlar; efekt yoksa boş).
pub fn fx_chain(fx: &AudioFx) -> String {
    let mut parts: Vec<String> = Vec::new();
    if fx.denoise {
        parts.push("afftdn=nf=-25".into());
    }
    if fx.bass.abs() > 0.05 {
        parts.push(format!("bass=g={:.1}:f=110", fx.bass.clamp(-20.0, 20.0)));
    }
    if fx.mid.abs() > 0.05 {
        parts.push(format!("equalizer=f=1000:t=q:w=1:g={:.1}", fx.mid.clamp(-20.0, 20.0)));
    }
    if fx.treble.abs() > 0.05 {
        parts.push(format!("treble=g={:.1}:f=6000", fx.treble.clamp(-20.0, 20.0)));
    }
    match fx.voice.as_str() {
        "robot" => parts.push("afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75".into()),
        "echo" => parts.push("aecho=0.8:0.85:120|240:0.35|0.2".into()),
        "hall" => parts.push("aecho=0.8:0.9:40|70|110:0.35|0.25|0.15".into()),
        "radio" => parts.push("highpass=f=300,lowpass=f=3400,acompressor=threshold=0.1:ratio=6".into()),
        "deep" => parts.push("asetrate=38400,aresample=48000,atempo=1.25".into()),
        "chipmunk" => parts.push("asetrate=64800,aresample=48000,atempo=0.740741".into()),
        _ => {}
    }
    if fx.normalize {
        parts.push("dynaudnorm=f=150:g=15".into());
    }
    if parts.is_empty() { String::new() } else { format!(",{}", parts.join(",")) }
}

fn tempo_chain(speed: f64) -> String {
    // atempo 0.5..2 aralığında; dışındaki değerler zincirlenir
    let mut parts = Vec::new();
    let mut s = speed;
    while s > 2.0 {
        parts.push("atempo=2.0".to_string());
        s /= 2.0;
    }
    while s < 0.5 {
        parts.push("atempo=0.5".to_string());
        s /= 0.5;
    }
    parts.push(format!("atempo={s:.6}"));
    parts.join(",")
}

/// Ses girişlerini ve filter_complex metnini üretir. first_input: ilk ses girişinin indeksi.
/// Dönen: (giriş argümanları, filtre metni, çıkış etiketi)
pub fn audio_graph(entries: &[AudioEntry], total: f64, first_input: usize) -> (Vec<String>, String, String) {
    let mut inputs = Vec::new();
    let mut chains = Vec::new();
    let mut labels = Vec::new();
    for (i, e) in entries.iter().enumerate() {
        let speed = if e.speed > 0.0 { e.speed } else { 1.0 };
        let src_len = (e.duration * speed).max(0.01);
        let seek = e.in_point.max(0.0);
        inputs.extend(["-ss".to_string(), format!("{seek:.4}"), "-t".to_string(), format!("{:.4}", src_len + 0.3), "-i".to_string(), e.path.clone()]);
        let idx = first_input + i;
        let fmt = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";
        let mut f = format!("[{idx}:a:0]aresample=48000,{fmt},atrim=0:{src_len:.4},asetpts=PTS-STARTPTS");
        if (speed - 1.0).abs() > 0.001 {
            if e.preserve_pitch {
                f.push(',');
                f.push_str(&tempo_chain(speed));
            } else {
                f.push_str(&format!(",asetrate={:.2},aresample=48000", 48000.0 * speed));
            }
        }
        f.push_str(&format!(",atrim=0:{:.4}", e.duration.max(0.01)));
        f.push_str(&fx_chain(&e.fx));
        if (e.volume - 1.0).abs() > 0.001 {
            f.push_str(&format!(",volume={:.4}", e.volume.max(0.0)));
        }
        if e.fade_in > 0.001 {
            f.push_str(&format!(",afade=t=in:st=0:d={:.4}", e.fade_in.min(e.duration)));
        }
        if e.fade_out > 0.001 {
            let d = e.fade_out.min(e.duration);
            f.push_str(&format!(",afade=t=out:st={:.4}:d={d:.4}", (e.duration - d).max(0.0)));
        }
        f.push_str(&format!(",{fmt}"));
        // Başlangıç gecikmesi: sessizlik + klip (adelay zaman damgası kaydırdığı için concat)
        if e.start > 0.0005 {
            f.push_str(&format!("[x{i}];anullsrc=r=48000:cl=stereo,atrim=0:{:.4},{fmt}[z{i}];[z{i}][x{i}]concat=n=2:v=0:a=1[a{i}]", e.start));
        } else {
            f.push_str(&format!("[a{i}]"));
        }
        chains.push(f);
        labels.push(format!("[a{i}]"));
    }
    let out = "[aout]".to_string();
    if labels.is_empty() {
        return (inputs, String::new(), out);
    }
    // Kısma (ducking): kısılacak izler, diğerlerinin karışımıyla sidechain sıkıştırılır.
    let ducked: Vec<usize> = entries.iter().enumerate().filter(|(_, e)| e.duck > 0.001).map(|(i, _)| i).collect();
    let others: Vec<usize> = (0..entries.len()).filter(|i| !ducked.contains(i)).collect();
    let mut labels = labels;
    if !ducked.is_empty() && !others.is_empty() {
        let keys: String = others.iter().map(|i| format!("[a{i}]")).collect();
        let mut outs = String::from("[nm]");
        for k in 0..ducked.len() {
            outs.push_str(&format!("[sc{k}]"));
        }
        if others.len() == 1 {
            chains.push(format!("{keys}asplit={}{outs}", ducked.len() + 1));
        } else {
            chains.push(format!("{keys}amix=inputs={}:normalize=0:duration=longest,asplit={}{outs}", others.len(), ducked.len() + 1));
        }
        let mut next = vec!["[nm]".to_string()];
        for (k, i) in ducked.iter().enumerate() {
            let ratio = 1.0 + entries[*i].duck.clamp(0.0, 1.0) * 19.0;
            chains.push(format!("[a{i}][sc{k}]sidechaincompress=threshold=0.02:ratio={ratio:.1}:attack=20:release=350[d{k}]"));
            next.push(format!("[d{k}]"));
        }
        labels = next;
    }
    // Toplam süre boyunca sessiz taban: miks en az proje süresi kadar olur
    chains.push(format!("anullsrc=r=48000:cl=stereo,atrim=0:{total:.4},aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[base]"));
    chains.push(format!(
        "{}[base]amix=inputs={}:normalize=0:dropout_transition=0:duration=longest,atrim=0:{total:.4},alimiter=limit=0.98:level=0{out}",
        labels.join(""),
        labels.len() + 1
    ));
    (inputs, chains.join(";"), out)
}

/// Kodlanmış görüntüyü sesle birleştirip son MP4'ü yazar.
/// video: (ffmpeg giriş argümanları, kopyalanabilir mi)
pub fn mux(video_args: &[String], copy_video: bool, entries: &[AudioEntry], total: f64, output: &Path) -> Result<(), String> {
    let valid: Vec<AudioEntry> = entries.iter().filter(|e| Path::new(&e.path).exists() && has_audio(&e.path)).cloned().collect();
    let mut c = cmd("ffmpeg");
    c.args(["-hide_banner", "-loglevel", "error", "-y"]);
    c.args(video_args);
    let (inputs, graph, label) = audio_graph(&valid, total, 1);
    if graph.is_empty() {
        c.args(["-f", "lavfi", "-t", &format!("{total:.4}"), "-i", "anullsrc=r=48000:cl=stereo"]);
        c.args(["-map", "0:v:0", "-map", "1:a:0"]);
    } else {
        c.args(&inputs);
        c.args(["-filter_complex", &graph, "-map", "0:v:0", "-map", &label]);
    }
    if copy_video {
        c.args(["-c:v", "copy"]);
    } else {
        c.args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"]);
    }
    c.args(["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", &format!("{total:.4}"), "-movflags", "+faststart"]);
    c.arg(output);
    run(c, "Dışa aktarma birleştirmesi")
}

/// Dışa aktarılan MP4'ü istenen biçime çevirir. Dönen: son dosya (girdi korunmaz, mp4 dışında silinir).
/// target_mb > 0: dosya o boyutun altında kalacak bit hızıyla yeniden kodlanır (Discord 10/25 MB gibi).
pub fn convert(input: &Path, format: &str, target_mb: f64, duration: f64, gif_width: u32) -> Result<PathBuf, String> {
    let video_kbps = |audio_kbps: f64| -> u32 {
        let total = target_mb * 8.0 * 1024.0 * 0.94 / duration.max(0.5);
        (total - audio_kbps).max(150.0) as u32
    };
    let stem = input.with_extension("");
    let mut c = cmd("ffmpeg");
    c.args(["-hide_banner", "-loglevel", "error", "-y", "-i"]).arg(input);
    let out = match format {
        "mp4" if target_mb > 0.0 => {
            let kbps = video_kbps(128.0);
            let enc = best_h264_encoder();
            c.args(["-c:v", enc, "-b:v", &format!("{kbps}k"), "-maxrate", &format!("{kbps}k"), "-bufsize", &format!("{}k", kbps * 2)]);
            if enc == "libx264" {
                c.args(["-preset", "veryfast"]);
            }
            c.args(["-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"]);
            PathBuf::from(format!("{}_{}MB.mp4", stem.to_string_lossy(), target_mb.round() as u32))
        }
        "webm" => {
            c.args(["-c:v", "libvpx-vp9", "-row-mt", "1", "-deadline", "realtime", "-cpu-used", "8"]);
            if target_mb > 0.0 {
                c.args(["-b:v", &format!("{}k", video_kbps(96.0))]);
            } else {
                c.args(["-crf", "32", "-b:v", "0"]);
            }
            c.args(["-c:a", "libopus", "-b:a", "96k"]);
            stem.with_extension("webm")
        }
        "gif" => {
            let w = if gif_width == 0 { 480 } else { gif_width.clamp(160, 1280) };
            c.args([
                "-vf",
                &format!("fps=15,scale={w}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4"),
                "-loop",
                "0",
            ]);
            stem.with_extension("gif")
        }
        "mp3" => {
            c.args(["-vn", "-c:a", "libmp3lame", "-b:a", "192k"]);
            stem.with_extension("mp3")
        }
        "wav" => {
            c.args(["-vn", "-c:a", "pcm_s16le"]);
            stem.with_extension("wav")
        }
        _ => return Ok(input.to_path_buf()),
    };
    c.arg(&out);
    run(c, "Biçim dönüştürme")?;
    let _ = fs::remove_file(input);
    Ok(out)
}

/// Zaman çizelgesi sesini tek bir dosyaya miksler (altyazı için 16 kHz mono).
pub fn mix_to_wav(entries: &[AudioEntry], total: f64, output: &Path) -> Result<(), String> {
    let valid: Vec<AudioEntry> = entries.iter().filter(|e| Path::new(&e.path).exists() && has_audio(&e.path)).cloned().collect();
    if valid.is_empty() {
        return Err("Zaman çizelgesinde ses yok.".into());
    }
    let (inputs, graph, label) = audio_graph(&valid, total, 0);
    let mut c = cmd("ffmpeg");
    c.args(["-hide_banner", "-loglevel", "error", "-y"]);
    c.args(&inputs);
    c.args(["-filter_complex", &graph, "-map", &label, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"]);
    c.arg(output);
    run(c, "Ses miksajı")
}

/// Donanım H.264 kodlayıcısı (ffmpeg) — yoksa libx264.
pub fn best_h264_encoder() -> &'static str {
    static ENC: OnceLock<&'static str> = OnceLock::new();
    ENC.get_or_init(|| {
        for enc in ["h264_nvenc", "h264_amf", "h264_qsv"] {
            let ok = cmd("ffmpeg")
                .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.1", "-c:v", enc, "-f", "null", "-"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            if ok {
                return enc;
            }
        }
        "libx264"
    })
}

/// JPEG kare akışını kodlayan ffmpeg süreci (WebCodecs yoksa).
pub fn spawn_jpeg_encoder(fps: u32, quality: &str, output: &Path) -> Result<std::process::Child, String> {
    let enc = best_h264_encoder();
    let mut c = cmd("ffmpeg");
    c.args(["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", &fps.to_string(), "-i", "-"]);
    let cq = match quality {
        "max" => "16",
        "high" => "19",
        "medium" => "23",
        _ => "26",
    };
    match enc {
        "libx264" => {
            c.args(["-c:v", "libx264", "-preset", "veryfast", "-crf", cq]);
        }
        "h264_nvenc" => {
            c.args(["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", cq, "-b:v", "0"]);
        }
        other => {
            c.args(["-c:v", other, "-b:v", if quality == "max" { "40M" } else { "20M" }]);
        }
    }
    c.args(["-pix_fmt", "yuv420p", "-g", &(fps * 2).to_string()]);
    c.arg(output);
    c.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null());
    c.spawn().map_err(|e| format!("Kodlayıcı başlatılamadı: {e}"))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Segment {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

pub fn parse_srt(text: &str) -> Vec<Segment> {
    fn t(s: &str) -> f64 {
        let s = s.trim().replace(',', ".");
        let parts: Vec<&str> = s.split(':').collect();
        let mut v = 0.0;
        for p in parts {
            v = v * 60.0 + p.trim().parse::<f64>().unwrap_or(0.0);
        }
        v
    }
    let mut out = Vec::new();
    let norm = text.replace('\r', "");
    for block in norm.split("\n\n") {
        let lines: Vec<&str> = block.lines().filter(|l| !l.trim().is_empty()).collect();
        if let Some(i) = lines.iter().position(|l| l.contains("-->")) {
            let mut it = lines[i].split("-->");
            let a = t(it.next().unwrap_or(""));
            let b = t(it.next().unwrap_or("").split_whitespace().next().unwrap_or(""));
            let txt = lines[i + 1..].join("\n").trim().to_string();
            if !txt.is_empty() && b > a {
                out.push(Segment { start: a, end: b, text: txt });
            }
        }
    }
    out
}

pub fn sanitize(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | ' ') { c } else { '_' })
        .collect();
    let s = s.trim().trim_matches('.').to_string();
    if s.is_empty() { "dosya".into() } else { s.chars().take(80).collect() }
}

pub fn find_file(root: &Path, depth: u32, pred: &dyn Fn(&str) -> bool) -> Option<PathBuf> {
    let entries = fs::read_dir(root).ok()?;
    let mut dirs = Vec::new();
    for e in entries.flatten() {
        let p = e.path();
        if p.is_dir() {
            dirs.push(p);
        } else if pred(&e.file_name().to_string_lossy().to_lowercase()) {
            return Some(p);
        }
    }
    if depth == 0 {
        return None;
    }
    dirs.into_iter().find_map(|d| find_file(&d, depth - 1, pred))
}

pub fn scan_folder(path: &str) -> Vec<MediaInfo> {
    fn walk(dir: &Path, depth: u32, out: &mut Vec<PathBuf>) {
        let Ok(entries) = fs::read_dir(dir) else { return };
        let mut list: Vec<_> = entries.flatten().map(|e| e.path()).collect();
        list.sort();
        for p in list {
            if out.len() >= 4000 {
                return;
            }
            if p.is_dir() {
                if depth > 0 {
                    walk(&p, depth - 1, out);
                }
            } else if kind_from_name(&p.to_string_lossy()).is_some() {
                out.push(p);
            }
        }
    }
    let mut files = Vec::new();
    let base = Path::new(path);
    walk(base, 3, &mut files);
    let mut out: Vec<MediaInfo> = files
        .iter()
        .map(|p| {
            let group = p
                .parent()
                .and_then(|d| d.strip_prefix(base).ok())
                .map(|rel| rel.components().map(|c| c.as_os_str().to_string_lossy().to_string()).collect::<Vec<_>>().join(" / "))
                .unwrap_or_default();
            MediaInfo {
                path: p.to_string_lossy().to_string(),
                name: p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
                kind: kind_from_name(&p.to_string_lossy()).unwrap_or("video").to_string(),
                group,
                ..Default::default()
            }
        })
        .collect();
    // süreleri paralel ölç (ses ve videolar)
    let timed: Vec<usize> = out.iter().enumerate().filter(|(_, m)| m.kind == "audio" || m.kind == "video").map(|(i, _)| i).take(3000).collect();
    let results: Vec<(usize, f64)> = std::thread::scope(|scope| {
        let chunks: Vec<Vec<usize>> = timed.chunks(timed.len().div_ceil(8).max(1)).map(|c| c.to_vec()).collect();
        let handles: Vec<_> = chunks
            .into_iter()
            .map(|chunk| {
                let paths: Vec<(usize, String)> = chunk.iter().map(|&i| (i, out[i].path.clone())).collect();
                scope.spawn(move || {
                    paths
                        .into_iter()
                        .map(|(i, p)| {
                            let d = cmd("ffprobe")
                                .args(["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1"])
                                .arg(&p)
                                .output()
                                .ok()
                                .and_then(|o| String::from_utf8_lossy(&o.stdout).trim().parse::<f64>().ok())
                                .unwrap_or(0.0);
                            (i, d)
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        handles.into_iter().flat_map(|h| h.join().unwrap_or_default()).collect()
    });
    for (i, d) in results {
        out[i].duration = d;
    }
    out
}


#[cfg(test)]
mod tests {
    use super::*;

    fn entry(path: &str, start: f64, duck: f64) -> AudioEntry {
        AudioEntry {
            path: path.into(),
            start,
            duration: 5.0,
            in_point: 1.0,
            speed: 1.0,
            preserve_pitch: true,
            volume: 1.0,
            fade_in: 0.0,
            fade_out: 0.0,
            fx: AudioFx::default(),
            duck,
        }
    }

    #[test]
    fn parse_srt_reads_blocks() {
        let text = "1\r\n00:00:01,500 --> 00:00:03,000\r\nMerhaba\r\ndünya\r\n\r\n2\n00:01:02,250 --> 00:01:04,000\nİkinci\n";
        let segs = parse_srt(text);
        assert_eq!(segs.len(), 2);
        assert!((segs[0].start - 1.5).abs() < 1e-6 && (segs[0].end - 3.0).abs() < 1e-6);
        assert!(segs[0].text.contains("Merhaba"));
        assert!((segs[1].start - 62.25).abs() < 1e-6);
    }

    #[test]
    fn tempo_chain_splits_out_of_range_speeds() {
        assert_eq!(tempo_chain(0.25), "atempo=0.5,atempo=0.500000");
        assert_eq!(tempo_chain(4.0), "atempo=2.0,atempo=2.000000");
        assert_eq!(tempo_chain(1.5), "atempo=1.500000");
    }

    #[test]
    fn kind_from_name_maps_extensions() {
        assert_eq!(kind_from_name("a.MP4"), Some("video"));
        assert_eq!(kind_from_name("b.wav"), Some("audio"));
        assert_eq!(kind_from_name("c.png"), Some("image"));
        assert_eq!(kind_from_name("d.gif"), Some("gif"));
        assert_eq!(kind_from_name("e.txt"), None);
    }

    #[test]
    fn audio_graph_delays_and_mixes() {
        let (inputs, graph, label) = audio_graph(&[entry("a.mp4", 0.0, 0.0), entry("b.mp3", 2.0, 0.0)], 10.0, 1);
        assert_eq!(label, "[aout]");
        assert_eq!(inputs.iter().filter(|a| *a == "-i").count(), 2);
        assert!(graph.contains("[1:a:0]") && graph.contains("[2:a:0]"));
        assert!(graph.contains("anullsrc=r=48000:cl=stereo,atrim=0:2.0000"), "gecikme sessizlikle");
        assert!(graph.contains("amix=inputs=3"));
        assert!(graph.ends_with("[aout]"));
    }

    #[test]
    fn audio_graph_ducks_music_under_other_audio() {
        let (_, graph, _) = audio_graph(&[entry("oyun.mp4", 0.0, 0.0), entry("muzik.mp3", 0.0, 0.8)], 10.0, 0);
        assert!(graph.contains("[a0]asplit=2[nm][sc0]"), "{graph}");
        assert!(graph.contains("[a1][sc0]sidechaincompress"), "{graph}");
        assert!(graph.contains("[nm][d0][base]amix=inputs=3"), "{graph}");
    }

    #[test]
    fn fx_chain_builds_filters() {
        assert_eq!(fx_chain(&AudioFx::default()), "");
        let fx = AudioFx { denoise: true, normalize: true, bass: 6.0, voice: "radio".into(), ..Default::default() };
        let chain = fx_chain(&fx);
        assert!(chain.starts_with(",afftdn"));
        assert!(chain.contains("bass=g=6.0"));
        assert!(chain.contains("highpass=f=300"));
        assert!(chain.ends_with("dynaudnorm=f=150:g=15"));
    }
}

#[cfg(test)]
mod live {
    use super::*;

    /// Gerçek ffmpeg: kısma + efektler + biçim dönüştürme (AXT_SAMPLE_CLIP, AXT_EDITOR_TEST=<klasör>).
    #[test]
    fn real_ffmpeg_graph_and_convert() {
        let (Ok(sample), Ok(dir)) = (std::env::var("AXT_SAMPLE_CLIP"), std::env::var("AXT_EDITOR_TEST")) else { return };
        let dir = PathBuf::from(dir);
        fs::create_dir_all(&dir).unwrap();
        let music = dir.join("muzik.wav");
        let mut c = cmd("ffmpeg");
        c.args(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=330:d=6", "-ac", "2"]).arg(&music);
        run(c, "müzik").unwrap();
        let mut game = AudioEntry {
            path: sample.clone(), start: 0.0, duration: 5.0, in_point: 0.0, speed: 1.0, preserve_pitch: true,
            volume: 1.0, fade_in: 0.0, fade_out: 0.5, fx: AudioFx::default(), duck: 0.0,
        };
        game.fx = AudioFx { denoise: true, normalize: true, bass: 4.0, voice: "radio".into(), ..Default::default() };
        let tune = AudioEntry { path: music.to_string_lossy().to_string(), start: 0.5, duration: 4.5, in_point: 0.0, duck: 0.8, fx: AudioFx { voice: "echo".into(), ..Default::default() }, ..game.clone() };
        let wav = dir.join("miks.wav");
        mix_to_wav(&[game.clone(), tune], 5.0, &wav).expect("miks");
        assert!(fs::metadata(&wav).unwrap().len() > 1000);
        // Biçimler
        for (fmt, mb) in [("gif", 0.0), ("webm", 0.0), ("mp3", 0.0), ("mp4", 2.0)] {
            let copy = dir.join(format!("girdi_{fmt}.mp4"));
            fs::copy(&sample, &copy).unwrap();
            let out = convert(&copy, fmt, mb, 6.0, 320).expect(fmt);
            let len = fs::metadata(&out).unwrap().len();
            println!("{fmt}: {} ({} KB)", out.file_name().unwrap().to_string_lossy(), len / 1024);
            if fmt == "mp4" {
                assert!(len < (2.0 * 1024.0 * 1024.0) as u64, "hedef boyut aşıldı");
            }
        }
    }
}
