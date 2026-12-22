//! War Thunder: oyunun kendi yerel HTTP API'si (http://127.0.0.1:8111). Bellek okunmaz; oyun bu
//! adresi tarayıcıda harita/gösterge için kendisi sunar. `hudmsg` uç noktasındaki hasar
//! mesajlarından ("X (araç) shot down Y (araç)") kendi öldürmelerimiz ve ölümlerimiz çıkarılır.

use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use serde_json::Value;

use crate::telemetry::GameEvent;

pub const GAME: &str = "War Thunder";

fn name_cell() -> &'static Mutex<String> {
    static NAME: OnceLock<Mutex<String>> = OnceLock::new();
    NAME.get_or_init(|| Mutex::new(String::new()))
}

/// Ayarlardaki oyun içi kullanıcı adı.
pub fn set_name(name: &str) {
    *name_cell().lock().unwrap_or_else(|e| e.into_inner()) = name.trim().to_string();
}

#[derive(Debug, PartialEq)]
pub struct Parsed {
    pub id: &'static str,
    pub kind: &'static str,
    pub title: String,
}

const KILL_VERBS: &[(&str, &str)] = &[("shot down", "plane_kill"), ("destroyed", "ground"), ("sank", "ship_kill")];

/// Bir hasar mesajını yorumlar. `own_army`: "air" | "tank" | "ship" | "" (kendi aracımızın türü).
pub fn parse(msg: &str, me: &str, own_army: &str) -> Option<Parsed> {
    if me.is_empty() {
        return None;
    }
    let lower = msg.to_lowercase();
    let me_lower = me.to_lowercase();
    let me_at = lower.find(&me_lower)?;
    if lower.contains("has crashed") && me_at < lower.find("has crashed")? {
        return Some(Parsed { id: "crash", kind: "death", title: "Kaza - War Thunder".into() });
    }
    for (verb, id) in KILL_VERBS {
        let Some(at) = lower.find(verb) else { continue };
        let resolved = match *id {
            "ground" if own_army == "ship" => "ship_kill",
            "ground" => "tank_kill",
            other => other,
        };
        if me_at < at {
            let label = match resolved {
                "plane_kill" => "Uçak düşürme",
                "ship_kill" => "Gemi imha",
                _ => "Tank imha",
            };
            return Some(Parsed { id: resolved, kind: "kill", title: format!("{label} - War Thunder") });
        }
        return Some(Parsed { id: "death", kind: "death", title: "Ölüm - War Thunder".into() });
    }
    None
}

fn event(p: Parsed) -> GameEvent {
    GameEvent {
        subkind: p.id.into(),
        game: GAME.into(),
        map: String::new(),
        kind: p.kind.into(),
        title: p.title.clone(),
        detail: "War Thunder HUD".into(),
        seconds: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        headshots: 0,
        in_match: true,
        source: "warthunder-api".into(),
        hwnd: 0,
        stats: None,

        ..Default::default()
    }
}

pub fn run(on_event: Arc<dyn Fn(GameEvent) + Send + Sync>) {
    let Ok(client) = reqwest::blocking::Client::builder().timeout(Duration::from_millis(400)).no_proxy().build() else { return };
    let mut last_dmg: u64 = 0;
    let mut primed = false;
    loop {
        if !crate::games::is_open("War Thunder") {
            primed = false;
            last_dmg = 0;
            thread::sleep(Duration::from_secs(5));
            continue;
        }
        let me = name_cell().lock().unwrap_or_else(|e| e.into_inner()).clone();
        let url = format!("http://127.0.0.1:8111/hudmsg?lastEvt=0&lastDmg={last_dmg}");
        let Ok(resp) = client.get(&url).send() else {
            // Oyun kapalı: seyrek dene, yeni oturumda eski mesajları yeniden işleme
            primed = false;
            last_dmg = 0;
            thread::sleep(Duration::from_secs(5));
            continue;
        };
        let Ok(data) = resp.json::<Value>() else {
            thread::sleep(Duration::from_secs(2));
            continue;
        };
        let army = client
            .get("http://127.0.0.1:8111/indicators")
            .send()
            .ok()
            .and_then(|r| r.json::<Value>().ok())
            .and_then(|v| v.get("army").and_then(|a| a.as_str()).map(|s| s.to_lowercase()))
            .unwrap_or_default();
        for item in data.get("damage").and_then(|v| v.as_array()).into_iter().flatten() {
            let id = item.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
            last_dmg = last_dmg.max(id);
            // İlk okumada geçmiş mesajlar atlanır (uygulama maç ortasında açıldıysa)
            if !primed {
                continue;
            }
            let msg = item.get("msg").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(parsed) = parse(msg, &me, &army) {
                on_event(event(parsed));
            }
        }
        primed = true;
        thread::sleep(Duration::from_millis(800));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_own_kills_deaths_and_crashes() {
        let me = "Axthrowa";
        let p = parse("=TAG= Axthrowa (Bf 109 F-4) shot down Rakip (Spitfire Mk Vb)", me, "air").unwrap();
        assert_eq!((p.id, p.kind), ("plane_kill", "kill"));
        let p = parse("Axthrowa (T-34) destroyed Rakip (Tiger E)", me, "tank").unwrap();
        assert_eq!(p.id, "tank_kill");
        let p = parse("Axthrowa (USS Fletcher) destroyed Rakip (Z-20)", me, "ship").unwrap();
        assert_eq!(p.id, "ship_kill");
        let p = parse("Rakip (Tiger E) destroyed Axthrowa (T-34)", me, "tank").unwrap();
        assert_eq!((p.id, p.kind), ("death", "death"));
        let p = parse("Axthrowa (Yak-9) has crashed.", me, "air").unwrap();
        assert_eq!(p.id, "crash");
        assert!(parse("Biri (Yak-9) shot down Başkası (Bf 109)", me, "air").is_none());
        assert!(parse("Axthrowa (T-34) destroyed X", "", "tank").is_none());
    }
}
