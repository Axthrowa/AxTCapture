//! Sesli komutla klip ("klip al"): mikrofonda kısa bir konuşma yakalanınca yerel whisper.cpp ile
//! yazıya çevrilir ve komut geçiyorsa klip alınır. Ağa hiçbir şey gitmez.
//!
//! Konuşma başı/sonu ortam gürültüsüne göre bulunur (fan, oda uğultusu eşiği kendiliğinden yükseltir).
//! Komut kısa olduğu için 2,5 sn'den uzun konuşmalar (sesli sohbet) whisper'a hiç gönderilmez; whisper
//! düşük öncelikle ve aynı anda tek çalışır, meşgulken gelen son parça sıraya alınır. Böylece oyun
//! sırasında işlemci yükü yalnızca gerçekten kısa bir şey söylendiğinde oluşur.

use crate::tool::{QUICK, Tool};
use std::collections::VecDeque;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

static BUSY: AtomicBool = AtomicBool::new(false);
/// Whisper meşgulken gelen son parça (eskisinin yerine geçer).
static QUEUED: Mutex<Option<(Vec<f32>, String)>> = Mutex::new(None);

/// Whisper'ın beklediği örnekleme hızı (mono).
const WHISPER_RATE: usize = 16_000;
/// Konuşma başı algılanmadan önceki süre de saklanır: başlangıç için iki yüksek pencere gerektiğinden
/// komutun ilk hecesi (çoğu zaman yarısı) bu arabellekte kalır.
const PRE_ROLL: usize = WHISPER_RATE * 6 / 10;
/// Komut sayılacak en uzun konuşma; daha uzunu sohbettir, çözülmez.
const MAX_SPEECH: usize = WHISPER_RATE * 5 / 2;
/// En kısa parça (ön kayıt dahil, sondaki sessizlik hariç); tek tık/öksürük elenir.
const MIN_AUDIO: usize = WHISPER_RATE * 7 / 10;
/// Bu kadar 100 ms'lik sessiz pencereden sonra parça biter.
const END_SILENCE: u32 = 4;
/// Konuşma, ortam gürültüsünün bu kadar dB üstünde sayılır.
const START_MARGIN: f32 = 12.0;
const END_MARGIN: f32 = 7.0;
/// Bundan kısık ses (dBFS) hiçbir zaman konuşma sayılmaz.
const ABS_FLOOR: f32 = -55.0;

pub struct VoiceListener {
    phrase: String,
    ring: VecDeque<f32>,
    capture: Option<Vec<f32>>,
    /// Ortam gürültüsü tahmini (dBFS), konuşma dışında yavaşça güncellenir.
    floor: f32,
    loud: u32,
    silent: u32,
    /// Uzun konuşma sürüyor: susana kadar yeni parça başlatılmaz.
    chatter: bool,
    /// Açılıştaki ölçüm pencereleri: bu sürede yalnızca ortam gürültüsü öğrenilir.
    warmup: u32,
    /// 48 kHz stereo → 16 kHz mono indirgeme için ara toplam.
    acc: f32,
    acc_n: usize,
    /// Biten parça buraya verilir (uygulamada whisper; testte yakalayıcı).
    on_utterance: fn(Vec<f32>, String),
}

impl VoiceListener {
    pub fn new(phrase: &str) -> Self {
        Self {
            phrase: phrase.to_string(),
            ring: VecDeque::with_capacity(PRE_ROLL),
            capture: None,
            floor: -60.0,
            loud: 0,
            silent: 0,
            chatter: false,
            warmup: 10,
            acc: 0.0,
            acc_n: 0,
            on_utterance: spawn_check,
        }
    }

    /// 48 kHz, iç içe stereo örnekler.
    pub fn feed(&mut self, samples: &[f32]) {
        // 6 örnek (3 stereo kare) → 1 mono örnek.
        for s in samples {
            self.acc += *s;
            self.acc_n += 1;
            if self.acc_n == 6 {
                let mono = self.acc / 6.0;
                self.acc = 0.0;
                self.acc_n = 0;
                match self.capture.as_mut() {
                    Some(buf) => buf.push(mono),
                    None => {
                        if self.ring.len() == PRE_ROLL {
                            self.ring.pop_front();
                        }
                        self.ring.push_back(mono);
                    }
                }
            }
        }
    }

    /// 100 ms'lik ses düzeyi (dBFS). Konuşma başı/sonu burada belirlenir.
    pub fn window(&mut self, db: f32) {
        if self.warmup > 0 {
            self.warmup -= 1;
            self.floor = if self.warmup == 9 { db } else { self.floor + (db - self.floor) * 0.3 };
            return;
        }
        let start = (self.floor + START_MARGIN).max(ABS_FLOOR);
        let keep = (self.floor + END_MARGIN).max(ABS_FLOOR - 3.0);
        if self.capture.is_none() && !self.chatter {
            if db > start {
                self.loud += 1;
                if self.loud >= 2 {
                    self.capture = Some(self.ring.iter().copied().collect());
                    self.silent = 0;
                }
            } else {
                self.loud = 0;
                // Gürültü tabanı: aşağı hızlı, yukarı yavaş iner/çıkar (konuşma tabanı şişirmesin).
                let rate = if db < self.floor { 0.3 } else { 0.03 };
                self.floor += (db - self.floor) * rate;
            }
            return;
        }
        self.silent = if db > keep { 0 } else { self.silent + 1 };
        if self.chatter {
            // Uzun "konuşma" aslında yükselen gürültü olabilir (fan hızlandı): taban yavaşça
            // yeniden öğrenilir, dinleyici sohbet durumunda takılı kalmaz.
            self.floor += (db - self.floor) * 0.02;
        }
        let speech = self.capture.as_ref().map_or(0, |b| b.len().saturating_sub(PRE_ROLL));
        if self.capture.is_some() && speech > MAX_SPEECH {
            // Sohbet: komut değil. Susana kadar bekle.
            self.capture = None;
            self.chatter = true;
        }
        if self.silent >= END_SILENCE {
            self.loud = 0;
            self.ring.clear();
            self.chatter = false;
            if let Some(mut audio) = self.capture.take() {
                // Sondaki sessizliği at.
                let tail = (self.silent as usize) * WHISPER_RATE / 10;
                audio.truncate(audio.len().saturating_sub(tail.saturating_sub(WHISPER_RATE / 10)));
                if audio.len() >= MIN_AUDIO {
                    (self.on_utterance)(audio, self.phrase.clone());
                }
            }
        }
    }
}

fn spawn_check(audio: Vec<f32>, phrase: String) {
    if BUSY.swap(true, Ordering::SeqCst) {
        *QUEUED.lock().unwrap_or_else(|e| e.into_inner()) = Some((audio, phrase));
        return;
    }
    std::thread::spawn(move || {
        crate::affinity::pin_background();
        let mut job = Some((audio, phrase));
        while let Some((audio, phrase)) = job.take() {
            let started = std::time::Instant::now();
            let heard = transcribe(&audio, &phrase);
            let matched = heard.as_deref().is_some_and(|h| matches_command(h, &phrase));
            log(&format!(
                "{:.1} sn konuşma · {} ms · duyulan: {:?} · komut: {}",
                audio.len() as f32 / WHISPER_RATE as f32,
                started.elapsed().as_millis(),
                heard.as_deref().unwrap_or("(whisper yok ya da çalışmadı)"),
                if matched { "EVET" } else { "hayır" }
            ));
            if matched {
                crate::voice_clip(heard.as_deref().unwrap_or_default());
            }
            job = QUEUED.lock().unwrap_or_else(|e| e.into_inner()).take();
        }
        BUSY.store(false, Ordering::SeqCst);
    });
}

/// Sorun giderme: yalnızca AXT_DEBUG tanımlıyken konuşmalar ve duyulan metin diskte tutulur.
fn debug() -> bool {
    std::env::var_os("AXT_DEBUG").is_some()
}

fn log_path() -> PathBuf {
    std::env::temp_dir().join("axt-voice.log")
}

/// Son sesli komut denemeleri: %TEMP%\axt-voice.log (200 KB'ı geçince sıfırlanır).
fn log(line: &str) {
    if !debug() {
        return;
    }
    let path = log_path();
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > 200_000) {
        let _ = std::fs::remove_file(&path);
    }
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{} {line}", chrono::Local::now().format("%H:%M:%S"));
    }
}

fn transcribe(audio: &[f32], phrase: &str) -> Option<String> {
    let (exe, model) = crate::editor::whisper_paths()?;
    transcribe_with(&recordings(), if debug() { KEEP } else { 0 }, &exe, &model, audio, phrase)
}

/// Hata ayıklamada saklanan son konuşma sayısı (%TEMP%\axt-voice\).
const KEEP: usize = 20;

fn recordings() -> PathBuf {
    std::env::temp_dir().join("axt-voice")
}

/// Eski sürümlerin ve yarıda kalan çözümlemelerin bıraktığı konuşma kayıtlarını siler (açılışta).
pub fn forget_recordings() {
    if !debug() {
        trim_wavs(&recordings(), 0);
        let _ = std::fs::remove_file(log_path());
    }
}

/// Klasördeki konuşma kayıtlarının yalnızca son `keep` tanesini bırakır.
fn trim_wavs(dir: &Path, keep: usize) {
    let Ok(files) = std::fs::read_dir(dir) else { return };
    let mut wavs: Vec<PathBuf> = files.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "wav")).collect();
    wavs.sort();
    for old in &wavs[..wavs.len().saturating_sub(keep)] {
        let _ = std::fs::remove_file(old);
    }
}

fn save_wav(dir: &Path, audio: &[f32]) -> Option<PathBuf> {
    std::fs::create_dir_all(dir).ok()?;
    let wav = dir.join(format!("{}.wav", chrono::Local::now().format("%Y%m%d-%H%M%S-%3f")));
    write_wav(&wav, audio).ok()?;
    Some(wav)
}

fn transcribe_with(dir: &Path, keep: usize, exe: &Path, model: &Path, audio: &[f32], phrase: &str) -> Option<String> {
    let wav = save_wav(dir, audio)?;
    let threads = std::thread::available_parallelism().map(|n| (n.get() / 4).clamp(2, 4)).unwrap_or(2);
    // Düşük öncelik: oyun kare hızından çalmasın.
    let out = crate::capture::background(&exe.to_string_lossy())
        .current_dir(exe.parent().unwrap_or(Path::new(".")))
        .arg("-m")
        .arg(model)
        .arg("-f")
        .arg(&wav)
        .args(["-l", "tr", "-nt", "-np", "-t", &threads.to_string()])
        // Komut ipucu: kısa Türkçe komutu ("klip al") modelin "Kali palf", "Gilipli al" gibi yazmasını azaltır.
        .args(["--prompt", &format!("{}.", phrase.trim())])
        .stdin(Stdio::null())
        .tool_output(QUICK)
        .ok();
    trim_wavs(dir, keep);
    let out = out?;
    Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// 16 kHz mono, 16 bit PCM WAV.
fn write_wav(path: &PathBuf, audio: &[f32]) -> std::io::Result<()> {
    let data_len = (audio.len() * 2) as u32;
    let mut bytes = Vec::with_capacity(44 + data_len as usize);
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + data_len).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes()); // PCM
    bytes.extend_from_slice(&1u16.to_le_bytes()); // mono
    bytes.extend_from_slice(&(WHISPER_RATE as u32).to_le_bytes());
    bytes.extend_from_slice(&(WHISPER_RATE as u32 * 2).to_le_bytes());
    bytes.extend_from_slice(&2u16.to_le_bytes());
    bytes.extend_from_slice(&16u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&data_len.to_le_bytes());
    // Konuşma genelde kısık; tepe değeri tam ölçeğe getir.
    let peak = audio.iter().fold(0.0f32, |m, s| m.max(s.abs())).max(1e-4);
    let gain = (0.9 / peak).min(20.0);
    for s in audio {
        bytes.extend_from_slice(&(((s * gain).clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
    }
    std::fs::write(path, bytes)
}

fn normalize(text: &str) -> String {
    // "İ".to_lowercase() = "i" + birleşen nokta (U+0307); nokta kelimeyi bölmesin.
    text.replace('İ', "i")
        .to_lowercase()
        .chars()
        .filter(|c| *c != '\u{307}')
        .map(|c| match c {
            'ı' => 'i',
            'ş' => 's',
            'ğ' => 'g',
            'ü' => 'u',
            'ö' => 'o',
            'ç' => 'c',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn levenshtein(a: &[char], b: &[char]) -> usize {
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut cur = vec![i + 1];
        for (j, cb) in b.iter().enumerate() {
            cur.push((prev[j + 1] + 1).min(cur[j] + 1).min(prev[j] + usize::from(ca != cb)));
        }
        prev = cur;
    }
    prev[b.len()]
}

/// Komut geçiyor mu? Whisper kısa Türkçe komutları sık yanlış yazar ("klip al" → "Kali palf",
/// "Gilipli al", "Clip Al"). Boşluksuz metinde komuta en fazla ~1/3 harf farkla benzeyen bir parça
/// aranır. Eşik gerçek kayıtlarla ayarlandı: sohbetten gelen cümlelerin hepsi 3+ harf uzakta kaldı.
pub fn matches_command(heard: &str, phrase: &str) -> bool {
    let squash = |t: &str| normalize(t).chars().filter(|c| *c != ' ').collect::<Vec<char>>();
    let words = normalize(heard).split(' ').filter(|w| !w.is_empty()).count();
    let heard = squash(heard);
    let phrase = squash(phrase);
    if heard.is_empty() || phrase.is_empty() {
        return false;
    }
    if heard.windows(phrase.len()).any(|w| w == phrase.as_slice()) {
        return true;
    }
    // Benzer yazım yalnızca kısa çeviride: komut 1-2 kelimedir. Whisper gürültüde uzun altyazı
    // cümleleri uydurur ("… Göklal Film tarafından …"); onların içindeki benzer parça sayılmaz.
    let limit = (phrase.len() / 3).max(1);
    if phrase.len() < 4 || words > 4 {
        return false;
    }
    (0..heard.len()).any(|i| {
        (i + 1..=(i + phrase.len() + 2).min(heard.len())).any(|j| levenshtein(&phrase, &heard[i..j]) <= limit)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_command_variants() {
        assert!(matches_command("Klip al.", "klip al"));
        assert!(matches_command(" klibal", "klip al"));
        assert!(matches_command("Clip al!", "klip al"));
        assert!(matches_command("tamam KLİP AL", "klip al"));
        assert!(!matches_command("sağdan geliyor", "klip al"));
        assert!(matches_command("kaydet bunu", "kaydet bunu"));
        assert!(!matches_command("", "klip al"));
        // Gerçek kayıtlar (axt-voice.log): "klip al" denirken whisper'ın yazdıkları…
        for heard in ["Kali palf.", "Gilipli al.", "Clip Al", "Kilip al", "clip all"] {
            assert!(matches_command(heard, "klip al"), "{heard}");
        }
        // …ve aynı oturumdaki sohbet: hiçbiri komut sayılmamalı.
        for heard in [
            "Hıhıhıhıhı", "On basırtı.", "(Kahkahalar)", "Haza abim yel seni bekliyoruz.", "Slobi'ye gelene kadar da mutol değildir.",
            "Ne olmuş ki ne?", "Ah.", "Ben merdiğim.", "Tam dayaklı.", "Hmm.", "Fane ağabeyin yok oğlum.", "Söyle bıraksın giz.",
            "Haa?", "Yokla abist almışım sen.", "Kalım mı braya oynayalım mı?", "Allah.", "4 dün yini yapalım.", "Hah.", "Yolun.",
            "Adamlar geliyor iptal edin.", "Bizim buraya geliyorlar direkt.", "Dörtüde.", "aşağı atladı", "Ç.", "Direkt çıktım ben.",
            "La şu programı deniyorum ben.", "Yo ölümce falan alıyor da otomatik.", "Sessizle yapıyorum.",
            // Gürültüde whisper'ın uydurduğu altyazı cümlesi.
            "Bu dizinin betimlemesi Göklal Film tarafından Sesli Betimleme Derneği'ne yaptırılmıştır.",
        ] {
            assert!(!matches_command(heard, "klip al"), "{heard}");
        }
    }

    static GOT: Mutex<Vec<usize>> = Mutex::new(Vec::new());
    fn collect(audio: Vec<f32>, _: String) {
        GOT.lock().unwrap().push(audio.len());
    }

    /// 48 kHz stereo sinyali 100 ms'lik pencerelerle dinleyiciye verir (PeakMeter gibi).
    fn play(v: &mut VoiceListener, mono48k: &[f32]) {
        for chunk in mono48k.chunks(4800) {
            let stereo: Vec<f32> = chunk.iter().flat_map(|s| [*s, *s]).collect();
            v.feed(&stereo);
            let rms = (chunk.iter().map(|s| s * s).sum::<f32>() / chunk.len() as f32).sqrt().max(1e-9);
            v.window(20.0 * rms.log10());
        }
    }

    fn noise(seconds: f32, amp: f32) -> Vec<f32> {
        let mut x: u32 = 12345;
        (0..(48_000.0 * seconds) as usize)
            .map(|_| {
                x = x.wrapping_mul(1103515245).wrapping_add(12345);
                ((x >> 16) as f32 / 32768.0 - 1.0) * amp
            })
            .collect()
    }

    fn voice(seconds: f32) -> Vec<f32> {
        (0..(48_000.0 * seconds) as usize).map(|i| (i as f32 * 0.04).sin() * 0.2).collect()
    }

    /// Fan gürültüsü (-45 dB civarı) eşiği kendiliğinden yükseltir; kısa komut tek parça olur,
    /// uzun sohbet whisper'a hiç gitmez.
    #[test]
    fn short_command_in_noise_is_one_utterance_and_chatter_is_skipped() {
        let mut v = VoiceListener::new("klip al");
        v.on_utterance = collect;
        GOT.lock().unwrap().clear();
        let fan = 0.01;
        play(&mut v, &noise(3.0, fan));
        assert!(v.capture.is_none(), "gürültü konuşma sayılmamalı");
        let mut command = voice(0.8);
        command.iter_mut().zip(noise(0.8, fan)).for_each(|(a, b)| *a += b);
        play(&mut v, &command);
        play(&mut v, &noise(1.0, fan));
        assert_eq!(GOT.lock().unwrap().len(), 1, "komut tek parça olmalı");
        let len = GOT.lock().unwrap()[0] as f32 / WHISPER_RATE as f32;
        assert!((0.8..2.0).contains(&len), "parça {len} sn");
        // 6 sn sohbet: çözülmez.
        play(&mut v, &voice(6.0));
        play(&mut v, &noise(1.0, fan));
        assert_eq!(GOT.lock().unwrap().len(), 1, "sohbet whisper'a gitmemeli");
        // Sohbetten sonra yine komut yakalanır.
        play(&mut v, &voice(0.8));
        play(&mut v, &noise(1.0, fan));
        assert_eq!(GOT.lock().unwrap().len(), 2);
    }

    /// Konuşma çözüldükten sonra diskte kalmaz (whisper çalışmasa bile); hata ayıklamada son N dosya kalır.
    #[test]
    fn speech_is_not_left_on_disk() {
        let dir = std::env::temp_dir().join(format!("axt-voice-test-{}", std::process::id()));
        let count = || std::fs::read_dir(&dir).map(|d| d.count()).unwrap_or(0);
        for (keep, left) in [(2, 2), (0, 0)] {
            for _ in 0..3 {
                transcribe_with(&dir, keep, Path::new("axt-olmayan-whisper"), Path::new("yok.bin"), &[0.1; 160], "klip al");
                std::thread::sleep(std::time::Duration::from_millis(2));
            }
            assert_eq!(count(), left, "saklanacak: {keep}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Uçtan uca: gerçek konuşma sesi (AXT_VOICE_WAV, 16 kHz mono 16 bit) gürültüye gömülür,
    /// dinleyiciden geçer ve kurulu whisper ile çözülür. Whisper ya da ses yoksa atlanır.
    #[test]
    fn real_speech_through_listener_and_whisper() {
        let (Ok(wav), Ok(home)) = (std::env::var("AXT_VOICE_WAV"), std::env::var("USERPROFILE")) else { return };
        let base = PathBuf::from(home).join("Videos/AxTCapture/editor/whisper");
        let exe = base.join("bin/Release/whisper-cli.exe");
        let model = base.join("ggml-base.bin");
        if !exe.exists() || !model.exists() {
            return;
        }
        let bytes = std::fs::read(wav).unwrap();
        let speech16: Vec<f32> = bytes[44..].chunks(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0 * 0.5).collect();
        let speech48: Vec<f32> = speech16.iter().flat_map(|s| [*s, *s, *s]).collect();
        let mut v = VoiceListener::new("klip al");
        v.on_utterance = collect;
        GOT.lock().unwrap().clear();
        static AUDIO: Mutex<Vec<f32>> = Mutex::new(Vec::new());
        fn keep(audio: Vec<f32>, _: String) {
            *AUDIO.lock().unwrap() = audio;
        }
        v.on_utterance = keep;
        let fan = 0.008;
        play(&mut v, &noise(2.0, fan));
        let mut mixed = speech48.clone();
        mixed.iter_mut().zip(noise(10.0, fan)).for_each(|(a, b)| *a += b);
        play(&mut v, &mixed);
        play(&mut v, &noise(1.0, fan));
        let audio = AUDIO.lock().unwrap().clone();
        assert!(!audio.is_empty(), "konuşma yakalanmalı");
        let heard = transcribe_with(&recordings(), KEEP, &exe, &model, &audio, "klip al").unwrap();
        assert!(matches_command(&heard, "klip al"), "duyulan: {heard:?}");
    }
}
