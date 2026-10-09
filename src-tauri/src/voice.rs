//! Sesli komutla klip ("klip al"): mikrofonda konuşma başlayınca kısa bir parça yakalanır,
//! yerel whisper.cpp ile yazıya çevrilir ve komut geçiyorsa klip alınır. Ağa hiçbir şey gitmez.
//! Aynı anda tek çözümleme çalışır; konuşma sürerken yeni parçalar atlanır.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};

static BUSY: AtomicBool = AtomicBool::new(false);

/// Whisper'ın beklediği örnekleme hızı (mono).
const WHISPER_RATE: usize = 16_000;
/// Konuşmadan önce saklanan süre: komutun ilk hecesi kaçmasın.
const PRE_ROLL: usize = WHISPER_RATE / 2;
/// En uzun parça; "klip al" kısa bir komut.
const MAX_LEN: usize = WHISPER_RATE * 3;
/// Bu kadar 100 ms'lik sessiz pencereden sonra parça biter.
const END_SILENCE: u32 = 4;

pub struct VoiceListener {
    phrase: String,
    threshold_db: f32,
    ring: VecDeque<f32>,
    capture: Option<Vec<f32>>,
    loud: u32,
    silent: u32,
    /// 48 kHz stereo → 16 kHz mono indirgeme için ara toplam.
    acc: f32,
    acc_n: usize,
}

impl VoiceListener {
    pub fn new(phrase: &str, threshold_db: f32) -> Self {
        Self {
            phrase: phrase.to_string(),
            threshold_db,
            ring: VecDeque::with_capacity(PRE_ROLL),
            capture: None,
            loud: 0,
            silent: 0,
            acc: 0.0,
            acc_n: 0,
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
                    Some(buf) if buf.len() < MAX_LEN => buf.push(mono),
                    Some(_) => {}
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
        let loud = db > self.threshold_db;
        match self.capture.as_mut() {
            None => {
                self.loud = if loud { self.loud + 1 } else { 0 };
                if self.loud >= 2 && !BUSY.load(Ordering::SeqCst) {
                    self.capture = Some(self.ring.iter().copied().collect());
                    self.silent = 0;
                }
            }
            Some(buf) => {
                self.silent = if loud { 0 } else { self.silent + 1 };
                if self.silent >= END_SILENCE || buf.len() >= MAX_LEN {
                    let audio = self.capture.take().unwrap_or_default();
                    self.loud = 0;
                    self.ring.clear();
                    if audio.len() > PRE_ROLL + WHISPER_RATE / 4 {
                        spawn_check(audio, self.phrase.clone());
                    }
                }
            }
        }
    }
}

fn spawn_check(audio: Vec<f32>, phrase: String) {
    if BUSY.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        crate::affinity::pin_background();
        let heard = transcribe(&audio).unwrap_or_default();
        BUSY.store(false, Ordering::SeqCst);
        if matches_command(&heard, &phrase) {
            crate::voice_clip(&heard);
        }
    });
}

fn transcribe(audio: &[f32]) -> Option<String> {
    let (exe, model) = crate::editor::whisper_paths()?;
    let wav = std::env::temp_dir().join(format!("axt-voice-{}.wav", std::process::id()));
    write_wav(&wav, audio).ok()?;
    let threads = std::thread::available_parallelism().map(|n| n.get().min(4)).unwrap_or(2);
    let out = crate::capture::hidden(&exe.to_string_lossy())
        .current_dir(exe.parent().unwrap_or(Path::new(".")))
        .arg("-m")
        .arg(&model)
        .arg("-f")
        .arg(&wav)
        .args(["-l", "tr", "-nt", "-np", "-t", &threads.to_string()])
        .stdin(Stdio::null())
        .output()
        .ok();
    let _ = std::fs::remove_file(&wav);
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

/// Komut geçiyor mu? Whisper "klip al"ı "klibal", "clip al" gibi yazabildiği için "klip" içeren
/// komutlarda bu kelimenin her biçimi kabul edilir.
pub fn matches_command(heard: &str, phrase: &str) -> bool {
    let heard = normalize(heard);
    let phrase = normalize(phrase);
    if heard.is_empty() || phrase.is_empty() {
        return false;
    }
    if heard.contains(&phrase) {
        return true;
    }
    phrase.contains("klip") && heard.split(' ').any(|w| w.starts_with("klip") || w.starts_with("klib") || w.starts_with("clip"))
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
    }

    #[test]
    fn speech_burst_becomes_one_utterance() {
        let mut v = VoiceListener::new("klip al", -30.0);
        let tone: Vec<f32> = (0..4800).map(|i| (i as f32 * 0.05).sin() * 0.3).collect();
        BUSY.store(true, Ordering::SeqCst); // whisper çalıştırma; yalnızca parça sınırlarını sına
        for _ in 0..5 {
            v.feed(&vec![0.0; 9600]);
            v.window(-60.0);
        }
        assert!(v.capture.is_none());
        BUSY.store(false, Ordering::SeqCst);
        v.feed(&tone);
        v.window(-10.0);
        v.feed(&tone);
        v.window(-10.0);
        assert!(v.capture.is_some(), "konuşma başlamalı");
        BUSY.store(true, Ordering::SeqCst);
        for _ in 0..END_SILENCE {
            v.feed(&vec![0.0; 9600]);
            v.window(-60.0);
        }
        assert!(v.capture.is_none(), "sessizlikte parça bitmeli");
        BUSY.store(false, Ordering::SeqCst);
    }
}
