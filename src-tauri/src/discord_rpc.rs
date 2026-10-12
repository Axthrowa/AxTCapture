//! Discord Rich Presence: "AxT Capture · with Counter-Strike 2 · bu oturumda 12 klip" durumu.
//! Discord masaüstü uygulamasının yerel IPC borusuna (\\.\pipe\discord-ipc-N) yazar; ağa çıkmaz.
//! Çerçeve: 4 bayt işlem kodu + 4 bayt uzunluk (little-endian) + JSON.

use std::fs::{File, OpenOptions};
use std::io::{Read, Write};

use serde_json::{json, Value};

const HANDSHAKE: u32 = 0;
const FRAME: u32 = 1;

pub struct Presence {
    pipe: File,
    nonce: u64,
}

impl Presence {
    /// Discord açık değilse ya da Client ID geçersizse hata döner.
    pub fn connect(client_id: &str) -> Result<Self, String> {
        let pipe = (0..10)
            .find_map(|n| OpenOptions::new().read(true).write(true).open(format!(r"\\.\pipe\discord-ipc-{n}")).ok())
            .ok_or("Discord açık değil.")?;
        let mut presence = Presence { pipe, nonce: 0 };
        presence.send(HANDSHAKE, &json!({ "v": 1, "client_id": client_id }))?;
        let (op, reply) = presence.recv()?;
        if op != FRAME || reply.get("evt").and_then(Value::as_str) != Some("READY") {
            return Err(format!("Discord bağlantıyı kabul etmedi: {reply}"));
        }
        Ok(presence)
    }

    pub fn set(&mut self, details: &str, state: &str, started_unix: i64) -> Result<(), String> {
        let activity = json!({
            "details": details,
            "state": state,
            "timestamps": { "start": started_unix },
            // "logo": Developer Portal → Rich Presence → Art Assets'e bu adla yüklenen görsel (yoksa görünmez).
            "assets": { "large_image": "logo", "large_text": "AxT Capture" },
        });
        self.command(json!({ "pid": std::process::id(), "activity": activity }))
    }

    pub fn clear(&mut self) -> Result<(), String> {
        self.command(json!({ "pid": std::process::id() }))
    }

    fn command(&mut self, args: Value) -> Result<(), String> {
        self.nonce += 1;
        self.send(FRAME, &json!({ "cmd": "SET_ACTIVITY", "args": args, "nonce": self.nonce.to_string() }))?;
        let (_, reply) = self.recv()?;
        if reply.get("evt").and_then(Value::as_str) == Some("ERROR") {
            return Err(format!("Discord: {}", reply.pointer("/data/message").and_then(Value::as_str).unwrap_or("hata")));
        }
        Ok(())
    }

    fn send(&mut self, op: u32, payload: &Value) -> Result<(), String> {
        let body = payload.to_string().into_bytes();
        let mut frame = Vec::with_capacity(8 + body.len());
        frame.extend_from_slice(&op.to_le_bytes());
        frame.extend_from_slice(&(body.len() as u32).to_le_bytes());
        frame.extend_from_slice(&body);
        self.pipe.write_all(&frame).map_err(|e| e.to_string())
    }

    fn recv(&mut self) -> Result<(u32, Value), String> {
        let mut header = [0u8; 8];
        self.pipe.read_exact(&mut header).map_err(|e| e.to_string())?;
        let op = u32::from_le_bytes(header[..4].try_into().unwrap());
        let len = u32::from_le_bytes(header[4..].try_into().unwrap()) as usize;
        let mut body = vec![0u8; len.min(1 << 20)];
        self.pipe.read_exact(&mut body).map_err(|e| e.to_string())?;
        Ok((op, serde_json::from_slice(&body).unwrap_or(Value::Null)))
    }
}

/// Durum satırı: bu oyunda bu oturumda alınan klip sayısı.
pub fn clip_line(count: usize) -> String {
    match count {
        0 => "Klip bekleniyor".into(),
        1 => "Bu oturumda 1 klip".into(),
        n => format!("Bu oturumda {n} klip"),
    }
}
