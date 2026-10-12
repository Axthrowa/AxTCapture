//! Discord Rich Presence: "Counter-Strike 2 with AxT Capture" durumu (Medal gibi).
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

    /// Medal'daki gibi: başlık "Counter-Strike 2 with AxT Capture", altında "Clipping Counter-Strike 2"
    /// ve "with AxT Capture", büyük resim oyunun kendi görseli, küçük resim AxT logosu.
    pub fn set_game(&mut self, game: &str, clips: usize, started_unix: i64) -> Result<(), String> {
        self.command(json!({ "pid": std::process::id(), "activity": activity(game, clips, started_unix) }))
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

/// SET_ACTIVITY etkinliği. `name` başlığı uygulama adının yerine geçirir (Discord yerel IPC'de destekler);
/// `status_display_type: 0` üye listesinde "Counter-Strike 2 with AxT Capture oynuyor" gösterir.
pub fn activity(game: &str, clips: usize, started_unix: i64) -> Value {
    let mut assets = json!({
        "large_text": format!("{game} · {}", clip_line(clips)),
        // "logo": Developer Portal → Rich Presence → Art Assets'e bu adla yüklenen AxT logosu.
        "small_image": "logo",
        "small_text": "AxT Capture",
    });
    assets["large_image"] = json!(game_art(game).unwrap_or_else(|| "logo".into()));
    json!({
        "name": format!("{game} with AxT Capture"),
        "type": 0,
        "status_display_type": 0,
        "details": format!("Clipping {game}"),
        "state": "with AxT Capture",
        "timestamps": { "start": started_unix },
        "assets": assets,
    })
}

/// Oyunun görseli: Steam'deki oyunlar için mağaza kapağı (Discord dış adresleri kendisi önbelleğe alır).
pub fn game_art(game: &str) -> Option<String> {
    let lower = game.to_lowercase();
    let app = [
        ("counter-strike", 730),
        ("dota 2", 570),
        ("pubg", 578080),
        ("battlegrounds", 578080),
        ("apex legends", 1172470),
        ("rocket league", 252950),
        ("rainbow six", 359550),
        ("overwatch", 2357570),
        ("war thunder", 236390),
        ("battlefield 6", 2807960),
        ("marvel rivals", 2767030),
        ("deadlock", 1422450),
        ("the finals", 2073850),
        ("rust", 252490),
        ("team fortress 2", 440),
        ("ea sports fc", 2669320),
    ]
    .iter()
    .find(|(name, _)| lower.contains(name))
    .map(|(_, id)| *id)?;
    Some(format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{app}/header.jpg"))
}

/// Durum satırı: bu oyunda bu oturumda alınan klip sayısı.
pub fn clip_line(count: usize) -> String {
    match count {
        0 => "Klip bekleniyor".into(),
        1 => "Bu oturumda 1 klip".into(),
        n => format!("Bu oturumda {n} klip"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activity_reads_like_medal() {
        let a = activity("Counter-Strike 2", 3, 1_700_000_000);
        assert_eq!(a["name"], "Counter-Strike 2 with AxT Capture");
        assert_eq!(a["details"], "Clipping Counter-Strike 2");
        assert_eq!(a["state"], "with AxT Capture");
        assert_eq!(a["assets"]["large_image"], "https://cdn.cloudflare.steamstatic.com/steam/apps/730/header.jpg");
        assert_eq!(a["assets"]["large_text"], "Counter-Strike 2 · Bu oturumda 3 klip");
        // Steam'de olmayan oyun: AxT logosu.
        assert_eq!(activity("VALORANT", 0, 0)["assets"]["large_image"], "logo");
    }
}
