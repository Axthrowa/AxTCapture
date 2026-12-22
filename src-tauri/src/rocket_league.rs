//! Rocket League resmi Stats API'si (yerel soket, varsayılan 127.0.0.1:49123).
//!
//! Oyun `TAGame/Config/DefaultStatsAPI.ini` içinde `PacketSendRate` 0'dan büyükse JSON olayları yayınlar.
//! Bağlantı önce WebSocket olarak denenir; sunucu düz TCP JSON akışı gönderiyorsa ona düşülür.
//! Oyun belleğine dokunulmaz.

use std::io::Read;
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::auto_status::Setup;
use crate::telemetry::GameEvent;

pub const PORT: u16 = 49123;
const GAME: &str = "Rocket League";

type Sink = Arc<dyn Fn(GameEvent) + Send + Sync>;

pub fn run(on_event: Sink) {
    let addr: SocketAddr = ([127, 0, 0, 1], PORT).into();
    loop {
        std::thread::sleep(Duration::from_secs(3));
        if !crate::games::is_open(GAME) {
            continue;
        }
        if TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_err() {
            continue;
        }
        let mut track = Track::default();
        if !websocket_session(&addr, &mut track, &on_event) {
            raw_session(&addr, &mut track, &on_event);
        }
        if track.in_match {
            on_event(track.event("heartbeat", "", false));
        }
    }
}

/// WebSocket ile dinle. El sıkışma başarısızsa false döner.
fn websocket_session(addr: &SocketAddr, track: &mut Track, on_event: &Sink) -> bool {
    use tokio_tungstenite::tungstenite::{client::client, Message};
    let Ok(stream) = TcpStream::connect_timeout(addr, Duration::from_millis(400)) else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let Ok((mut socket, _)) = client(format!("ws://127.0.0.1:{PORT}/"), stream) else { return false };
    loop {
        match socket.read() {
            Ok(Message::Text(text)) => track.feed(text.as_str(), on_event),
            Ok(Message::Binary(bytes)) => track.feed(&String::from_utf8_lossy(&bytes), on_event),
            Ok(Message::Close(_)) | Err(_) => return true,
            Ok(_) => {}
        }
    }
}

/// Düz TCP üzerinden art arda gelen JSON nesneleri.
fn raw_session(addr: &SocketAddr, track: &mut Track, on_event: &Sink) {
    let Ok(mut stream) = TcpStream::connect_timeout(addr, Duration::from_millis(400)) else { return };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let mut pending = String::new();
    let mut buf = [0u8; 16384];
    loop {
        let n = match stream.read(&mut buf) {
            Ok(0) | Err(_) => return,
            Ok(n) => n,
        };
        pending.push_str(&String::from_utf8_lossy(&buf[..n]));
        for object in split_objects(&mut pending) {
            track.feed(&object, on_event);
        }
        if pending.len() > 4 * 1024 * 1024 {
            pending.clear();
        }
    }
}

/// Akıştaki tam JSON nesnelerini ayırır (dizgi içindeki parantezleri sayar ama atlamaz).
pub fn split_objects(pending: &mut String) -> Vec<String> {
    let mut out = Vec::new();
    let bytes = pending.as_bytes();
    let mut depth = 0i32;
    let mut start = None;
    let mut in_str = false;
    let mut escape = false;
    let mut consumed = 0;
    for (i, &b) in bytes.iter().enumerate() {
        if in_str {
            match (escape, b) {
                (true, _) => escape = false,
                (false, b'\\') => escape = true,
                (false, b'"') => in_str = false,
                _ => {}
            }
            continue;
        }
        match b {
            b'"' => in_str = true,
            b'{' => {
                if depth == 0 {
                    start = Some(i);
                }
                depth += 1;
            }
            b'}' if depth > 0 => {
                depth -= 1;
                if depth == 0 {
                    if let Some(s) = start.take() {
                        out.push(pending[s..=i].to_string());
                        consumed = i + 1;
                    }
                }
            }
            _ => {}
        }
    }
    pending.drain(..consumed);
    out
}

#[derive(Default)]
struct Track {
    me: String,
    my_team: String,
    arena: String,
    in_match: bool,
    goals: u32,
    assists: u32,
    saves: u32,
    deaths: u32,
    last_heartbeat: Option<Instant>,
}

fn text(v: &Value, key: &str) -> String {
    match v.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

impl Track {
    fn event(&self, kind: &str, title: &str, in_match: bool) -> GameEvent {
        GameEvent { subkind: String::new(),
            game: GAME.into(),
            map: self.arena.clone(),
            kind: kind.into(),
            title: title.into(),
            detail: String::new(),
            seconds: if kind == "goal" { 20 } else { 15 },
            kills: self.goals,
            deaths: self.deaths,
            assists: self.assists,
            headshots: self.saves,
            in_match,
            source: "rl-stats".into(),
            hwnd: 0,
            stats: None,

            ..Default::default()
        }
    }

    fn feed(&mut self, raw: &str, on_event: &Sink) {
        let Ok(message) = serde_json::from_str::<Value>(raw) else { return };
        let name = message.get("Event").and_then(|v| v.as_str()).unwrap_or("").to_string();
        // Data bazen JSON metni olarak gelir.
        let data = match message.get("Data") {
            Some(Value::String(s)) => serde_json::from_str::<Value>(s).unwrap_or(Value::Null),
            Some(v) => v.clone(),
            None => Value::Null,
        };
        match name.as_str() {
            "MatchCreated" | "MatchInitialized" | "RoundStarted" | "CountdownBegin" => {
                if !self.in_match {
                    self.goals = 0;
                    self.assists = 0;
                    self.saves = 0;
                    self.deaths = 0;
                }
                self.in_match = true;
                crate::people::begin_match(GAME, &self.arena, "");
                on_event(self.event("heartbeat", "", true));
            }
            "MatchEnded" | "MatchDestroyed" => {
                self.in_match = false;
                on_event(self.event("heartbeat", "", false));
            }
            "UpdateState" => self.update_state(&data, on_event),
            "StatfeedEvent" => {
                let is_me = |key: &str| !self.me.is_empty() && data.get(key).is_some_and(|t| text(t, "Name") == self.me);
                let place = if self.arena.is_empty() { "Rocket League".to_string() } else { self.arena.clone() };
                let sub = statfeed_id(&text(&data, "EventName"));
                // Parçalanan oyuncu ikinci hedeftedir.
                if sub == "demolish" && is_me("SecondaryTarget") {
                    self.deaths += 1;
                    let mut event = self.event("death", &format!("Parçalandın - {place}"), true);
                    event.subkind = "demolished".into();
                    on_event(event);
                    return;
                }
                if !is_me("MainTarget") {
                    return;
                }
                let picked = match sub.as_str() {
                    "own_goal" => Some(("goal", format!("Kendi kalesine - {place}"))),
                    id if id.ends_with("_goal") || id == "goal" || id == "pool_shot" => {
                        self.goals += 1;
                        let label = crate::auto_events::event(GAME, id).map(|e| e.label).unwrap_or("Gol");
                        Some(("goal", format!("{label} - {place}")))
                    }
                    "assist" => {
                        self.assists += 1;
                        Some(("assist", format!("Asist - {place}")))
                    }
                    "save" | "epic_save" => {
                        self.saves += 1;
                        let label = if sub == "epic_save" { "Muhteşem kurtarış" } else { "Kurtarış" };
                        Some(("save", format!("{label} - {place}")))
                    }
                    "demolish" => Some(("demolish", format!("Demo - {place}"))),
                    "high_five" | "low_five" => Some(("assist", format!("{} - {place}", if sub == "high_five" { "High five" } else { "Low five" }))),
                    _ => None,
                };
                if let Some((kind, title)) = picked {
                    let mut event = self.event(kind, &title, true);
                    event.subkind = sub;
                    on_event(event);
                }
            }
            "GoalScored" => {
                // Statfeed gelmezse yedek: atan biz miyiz?
                let scorer = data.get("Scorer").map(|s| text(s, "Name")).unwrap_or_default();
                if !self.me.is_empty() && scorer == self.me {
                    let place = if self.arena.is_empty() { "Rocket League".to_string() } else { self.arena.clone() };
                    on_event(self.event("goal", &format!("Gol - {place}"), true));
                }
            }
            _ => {}
        }
    }

    fn update_state(&mut self, data: &Value, on_event: &Sink) {
        let game = data.get("Game").cloned().unwrap_or(Value::Null);
        let arena = text(&game, "Arena");
        if !arena.is_empty() {
            self.arena = arena;
        }
        // Gol tekrarında kamera başka oyuncuyu izler; o biz değiliz.
        let flag = |key: &str| game.get(key).and_then(|v| v.as_bool()).unwrap_or(false);
        if flag("bHasTarget") && !flag("bReplay") {
            if let Some(target) = game.get("Target") {
                let name = text(target, "Name");
                if !name.is_empty() {
                    self.me = name;
                    self.my_team = text(target, "TeamNum");
                }
            }
        }
        crate::people::set_me(GAME, &self.me, &self.my_team);
        for player in data.get("Players").and_then(|v| v.as_array()).into_iter().flatten() {
            let name = text(player, "Name");
            if name.is_empty() || name == self.me {
                continue;
            }
            let id = text(player, "PrimaryId");
            crate::people::observe(GAME, &name, &id, &text(player, "TeamNum"));
        }
        self.in_match = true;
        let due = self.last_heartbeat.map_or(true, |t| t.elapsed() > Duration::from_secs(2));
        if due {
            self.last_heartbeat = Some(Instant::now());
            on_event(self.event("heartbeat", "", true));
        }
    }
}

/// Statfeed olay adını katalog kimliğine çevirir: "AerialGoal" → "aerial_goal", "Demolition" → "demolish".
fn statfeed_id(name: &str) -> String {
    let mut out = String::new();
    for (i, ch) in name.chars().enumerate() {
        if ch.is_ascii_uppercase() && i > 0 {
            out.push('_');
        }
        out.push(ch.to_ascii_lowercase());
    }
    match out.as_str() {
        "demolition" | "demo" => "demolish".into(),
        "highfive" => "high_five".into(),
        "lowfive" => "low_five".into(),
        _ => out,
    }
}

fn config_dirs(roots: &[PathBuf]) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = roots.iter().map(|r| r.join("steamapps/common/rocketleague/TAGame/Config")).collect();
    dirs.push(PathBuf::from(r"C:\Program Files\Epic Games\rocketleague\TAGame\Config"));
    dirs
}

/// Stats API'yi açar: oyunun okuduğu ayar dosyasında PacketSendRate 0 ise 30 yapar.
pub fn enable_stats_api(roots: &[PathBuf]) {
    enable_in(&config_dirs(roots));
}

pub fn setup(roots: &[PathBuf]) -> Setup {
    setup_in(&config_dirs(roots))
}

/// Oyunun okuduğu ayar dosyası. Resmi belge: TAStatsAPI.ini varsa o geçerlidir, yoksa DefaultStatsAPI.ini.
fn stats_file(dir: &Path) -> PathBuf {
    let own = dir.join("TAStatsAPI.ini");
    if own.is_file() { own } else { dir.join("DefaultStatsAPI.ini") }
}

/// Satır `PacketSendRate=…` ise değeri.
fn send_rate(line: &str) -> Option<f32> {
    let (key, value) = line.split_once('=')?;
    key.trim().eq_ignore_ascii_case("PacketSendRate").then(|| value.trim().parse().unwrap_or(0.0))
}

fn setup_in(dirs: &[PathBuf]) -> Setup {
    let texts: Vec<String> = dirs.iter().filter_map(|dir| std::fs::read_to_string(stats_file(dir)).ok()).collect();
    if texts.is_empty() {
        Setup::NotFound("Rocket League bu bilgisayarda bulunamadı.".into())
    } else if texts.iter().all(|text| text.lines().find_map(send_rate).unwrap_or(0.0) > 0.0) {
        Setup::Ready
    } else {
        Setup::Missing("Oyunun Stats API'si kapalı.".into())
    }
}

fn enable_in(dirs: &[PathBuf]) {
    for dir in dirs {
        let path = stats_file(dir);
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        let mut changed = false;
        let lines: Vec<String> = text
            .lines()
            .map(|line| {
                if send_rate(line).is_some_and(|rate| rate <= 0.0) {
                    changed = true;
                    return "PacketSendRate=30".to_string();
                }
                line.to_string()
            })
            .collect();
        if changed {
            let _ = std::fs::write(&path, lines.join("\r\n") + "\r\n");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn splits_concatenated_json() {
        let mut pending = String::from("{\"a\":\"}{\"}{\"b\":{\"c\":1}}{\"d\":");
        let objects = split_objects(&mut pending);
        assert_eq!(objects, vec!["{\"a\":\"}{\"}".to_string(), "{\"b\":{\"c\":1}}".to_string()]);
        assert_eq!(pending, "{\"d\":");
    }

    #[test]
    fn statfeed_goal_for_local_player_becomes_event() {
        let seen: Arc<Mutex<Vec<GameEvent>>> = Arc::new(Mutex::new(Vec::new()));
        let sink_seen = Arc::clone(&seen);
        let sink: Sink = Arc::new(move |e| sink_seen.lock().unwrap().push(e));
        let mut track = Track::default();
        let state = r#"{"Event":"UpdateState","Data":"{\"Game\":{\"Arena\":\"DFH Stadium\",\"bHasTarget\":true,\"Target\":{\"Name\":\"Axthrowa\",\"TeamNum\":0}},\"Players\":[{\"Name\":\"Axthrowa\",\"PrimaryId\":\"Steam|1\",\"TeamNum\":0},{\"Name\":\"Rakip\",\"PrimaryId\":\"Epic|2\",\"TeamNum\":1}]}"}"#;
        track.feed(state, &sink);
        track.feed(r#"{"Event":"StatfeedEvent","Data":{"EventName":"Goal","MainTarget":{"Name":"Axthrowa"}}}"#, &sink);
        track.feed(r#"{"Event":"StatfeedEvent","Data":{"EventName":"Save","MainTarget":{"Name":"Rakip"}}}"#, &sink);
        track.feed(r#"{"Event":"StatfeedEvent","Data":{"EventName":"EpicSave","MainTarget":{"Name":"Axthrowa"}}}"#, &sink);
        let events = seen.lock().unwrap();
        let kinds: Vec<_> = events.iter().filter(|e| e.kind != "heartbeat").map(|e| (e.kind.clone(), e.title.clone())).collect();
        assert_eq!(kinds, vec![
            ("goal".to_string(), "Gol - DFH Stadium".to_string()),
            ("save".to_string(), "Muhteşem kurtarış - DFH Stadium".to_string()),
        ]);
        let subs: Vec<_> = events.iter().filter(|e| e.kind != "heartbeat").map(|e| e.subkind.clone()).collect();
        assert_eq!(subs, vec!["goal".to_string(), "epic_save".to_string()]);
    }

    /// Alanlar resmi belgeden: SecondaryTarget parçalanan oyuncu, bReplay gol tekrarı.
    #[test]
    fn being_demolished_is_a_death_and_replay_camera_is_not_me() {
        let seen: Arc<Mutex<Vec<GameEvent>>> = Arc::new(Mutex::new(Vec::new()));
        let sink_seen = Arc::clone(&seen);
        let sink: Sink = Arc::new(move |e| sink_seen.lock().unwrap().push(e));
        let mut track = Track::default();
        let state = |name: &str, replay: bool| serde_json::json!({ "Event": "UpdateState", "Data": { "Players": [], "Game": { "Arena": "Stadium_P", "bReplay": replay, "bHasTarget": true, "Target": { "Name": name, "TeamNum": 0 } } } }).to_string();
        let demo = |by: &str, victim: &str| serde_json::json!({ "Event": "StatfeedEvent", "Data": { "EventName": "Demolish", "Type": "Demolition", "MainTarget": { "Name": by }, "SecondaryTarget": { "Name": victim } } }).to_string();
        track.feed(&state("Ben", false), &sink);
        track.feed(&state("Rakip", true), &sink);
        track.feed(&demo("Rakip", "Ben"), &sink);
        track.feed(&demo("Ben", "Rakip"), &sink);
        track.feed(&demo("Rakip", "Mate"), &sink);
        let events = seen.lock().unwrap();
        let got: Vec<_> = events.iter().filter(|e| e.kind != "heartbeat").map(|e| (e.kind.as_str(), e.subkind.as_str(), e.deaths)).collect();
        assert_eq!(got, [("death", "demolished", 1), ("demolish", "demolish", 1)]);
        assert!(crate::auto_events::known(GAME, "demolished"));
    }

    /// Resmi belge: TAStatsAPI.ini varsa oyun onu okur, DefaultStatsAPI.ini yalnızca yedektir.
    #[test]
    fn stats_api_is_enabled_in_the_file_the_game_reads() {
        let root = std::env::temp_dir().join(format!("axt-rl-{}", std::process::id()));
        let dir = root.join("Config");
        std::fs::create_dir_all(&dir).unwrap();
        let off = "[TAGame.MatchStatsExporter_TA]\r\nPacketSendRate=0\r\n";
        std::fs::write(dir.join("DefaultStatsAPI.ini"), off).unwrap();
        assert!(matches!(setup_in(&[dir.clone()]), Setup::Missing(_)));
        enable_in(&[dir.clone()]);
        assert_eq!(setup_in(&[dir.clone()]), Setup::Ready);
        assert!(matches!(setup_in(&[root.join("yok")]), Setup::NotFound(_)));
        let read = |name: &str| std::fs::read_to_string(dir.join(name)).unwrap();
        assert!(read("DefaultStatsAPI.ini").contains("PacketSendRate=30"));
        std::fs::write(dir.join("DefaultStatsAPI.ini"), off).unwrap();
        std::fs::write(dir.join("TAStatsAPI.ini"), off).unwrap();
        enable_in(&[dir.clone()]);
        assert!(read("TAStatsAPI.ini").contains("PacketSendRate=30"));
        assert_eq!(read("DefaultStatsAPI.ini"), off);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn statfeed_names_map_to_catalog_ids() {
        assert_eq!(statfeed_id("AerialGoal"), "aerial_goal");
        assert_eq!(statfeed_id("HoopsSwishGoal"), "hoops_swish_goal");
        assert_eq!(statfeed_id("EpicSave"), "epic_save");
        assert_eq!(statfeed_id("Demolition"), "demolish");
        assert_eq!(statfeed_id("PoolShot"), "pool_shot");
        for id in ["aerial_goal", "hoops_swish_goal", "epic_save", "demolish", "pool_shot", "overtime_goal"] {
            assert!(crate::auto_events::known(GAME, id), "{id}");
        }
    }
}
