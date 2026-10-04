use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::thread;
use std::time::Duration;

use serde_json::Value;

use crate::models::default_output_dir;

#[derive(Debug, Clone)]
pub struct GameEvent {
    pub game: String,
    pub map: String,
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub seconds: u32,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub headshots: u32,
    pub in_match: bool,
    pub source: String,
    pub hwnd: u64,
}

pub fn spawn(port: u16, on_event: impl Fn(GameEvent) + Send + Sync + 'static) {
    let on_event = std::sync::Arc::new(on_event);
    let gsi = std::sync::Arc::clone(&on_event);
    let lol = std::sync::Arc::clone(&on_event);
    let watch = std::sync::Arc::clone(&on_event);
    thread::spawn(move || serve_gsi(port, gsi));
    thread::spawn(move || poll_lol(lol));
    thread::spawn(move || watch_games(watch));
}

fn watch_games(on_event: std::sync::Arc<dyn Fn(GameEvent) + Send + Sync>) {
    let mut previous = String::new();
    loop {
        thread::sleep(Duration::from_secs(2));
        if let Some(game) = crate::games::detect_game() {
            if game.game != previous {
                previous = game.game.clone();
            }
            on_event(GameEvent {
                game: game.game,
                map: String::new(),
                kind: "heartbeat".into(),
                title: String::new(),
                detail: String::new(),
                seconds: 0,
                kills: 0,
                deaths: 0,
                assists: 0,
                headshots: 0,
                in_match: true,
                source: "pencere".into(),
                hwnd: game.hwnd,
            });
        } else if !previous.is_empty() {
            previous.clear();
            on_event(GameEvent {
                game: String::new(),
                map: String::new(),
                kind: "heartbeat".into(),
                title: String::new(),
                detail: String::new(),
                seconds: 0,
                kills: 0,
                deaths: 0,
                assists: 0,
                headshots: 0,
                in_match: false,
                source: "pencere".into(),
                hwnd: 0,
            });
        }
    }
}

fn serve_gsi(port: u16, on_event: std::sync::Arc<dyn Fn(GameEvent) + Send + Sync>) {
    let listener = match TcpListener::bind(("127.0.0.1", port)) {
        Ok(listener) => listener,
        Err(error) => {
            on_event(status(format!("GSI portu {port} açılamadı: {error}")));
            return;
        }
    };
    on_event(status(format!("GSI dinleniyor · 127.0.0.1:{port}")));
    let mut cs2 = Cs2Track::default();
    let mut dota = DotaTrack::default();
    for stream in listener.incoming().flatten() {
        let Ok((path, body)) = read_request(stream) else {
            continue;
        };
        let Ok(payload) = serde_json::from_slice::<Value>(&body) else {
            continue;
        };
        if path.contains("/gsi/dota") {
            if let Some(event) = dota.push(&payload) {
                on_event(event);
            }
        } else {
            if let Some(event) = cs2.push(&payload) {
                on_event(event);
            }
        }
    }
}

fn status(text: String) -> GameEvent {
    GameEvent {
        game: String::new(),
        map: String::new(),
        kind: "status".into(),
        title: text.clone(),
        detail: text,
        seconds: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        headshots: 0,
        in_match: false,
        source: "gsi".into(),
        hwnd: 0,
    }
}

fn read_request(mut stream: std::net::TcpStream) -> Result<(String, Vec<u8>), ()> {
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok();
    let mut buf = Vec::new();
    let mut tmp = [0u8; 8192];
    let header_end;
    loop {
        let n = stream.read(&mut tmp).map_err(|_| ())?;
        if n == 0 {
            return Err(());
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos;
            break;
        }
        if buf.len() > 1_000_000 {
            return Err(());
        }
    }
    let header = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let path = header
        .split_whitespace()
        .nth(1)
        .unwrap_or("/")
        .to_string();
    let length = header
        .lines()
        .find(|line| line.to_ascii_lowercase().starts_with("content-length:"))
        .and_then(|line| line.split(':').nth(1))
        .and_then(|value| value.trim().parse::<usize>().ok())
        .unwrap_or(0);
    let mut body = buf[header_end + 4..].to_vec();
    while body.len() < length {
        let n = stream.read(&mut tmp).map_err(|_| ())?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(length);
    let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    Ok((path, body))
}

#[derive(Default)]
struct Cs2Track {
    kills: u32,
    deaths: u32,
    assists: u32,
    round_kills: u32,
    round_hs: u32,
    health: u32,
    round: u32,
    phase: String,
    map: String,
    total_hs: u32,
    in_clutch: bool,
    ace_sent: bool,
    clutch_sent: bool,
    seen: bool,
}

impl Cs2Track {
    fn push(&mut self, payload: &Value) -> Option<GameEvent> {
        let player = payload.get("player")?;
        let state = player.get("state").cloned().unwrap_or(Value::Null);
        let stats = player.get("match_stats").cloned().unwrap_or(Value::Null);
        let kills = num(stats.get("kills").or_else(|| state.get("kills")));
        let deaths = num(stats.get("deaths").or_else(|| state.get("deaths")));
        let assists = num(stats.get("assists"));
        let round_kills = num(state.get("round_kills"));
        let round_hs = num(state.get("round_killhs"));
        let health = num(state.get("health"));
        let map = payload
            .pointer("/map/name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let round = num(payload.pointer("/map/round"));
        let phase = payload
            .pointer("/round/phase")
            .or_else(|| payload.pointer("/map/phase"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let team = player.get("team").and_then(|v| v.as_str()).unwrap_or("");
        let weapon = active_weapon(player);
        if !self.seen {
            self.remember(kills, deaths, assists, round_kills, round_hs, health, round, &phase, &map);
            return Some(self.board("heartbeat", "", "", true));
        }
        if round != self.round || map != self.map {
            self.in_clutch = false;
            self.ace_sent = false;
            self.clutch_sent = false;
        }
        let mut picked: Option<(&str, String, String, u32)> = None;
        if round_kills >= 5 && !self.ace_sent && round_kills > self.round_kills {
            self.ace_sent = true;
            picked = Some(("ace", "CS2 ACE".into(), format!("{map} · raunt {round}"), 30));
        } else if kills > self.kills || round_kills > self.round_kills {
            let title = if round_hs > self.round_hs { "CS2 headshot" } else { "CS2 öldürme" };
            picked = Some(("kill", title.into(), format!("{weapon} · {map} · raunt {round}"), 20));
        } else if assists > self.assists {
            picked = Some(("assist", "CS2 asist".into(), format!("{map} · raunt {round}"), 16));
        } else if health == 0 && self.health > 0 {
            picked = Some(("death", "CS2 ölüm".into(), format!("{map} · raunt {round}"), 16));
        }
        if let (Some(allies), Some(enemies)) = (alive(payload, team, true), alive(payload, team, false)) {
            if phase == "live" && health > 0 && allies <= 1 && enemies >= 1 {
                self.in_clutch = true;
            }
        }
        let win = payload
            .pointer("/round/win_team")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if phase == "over" && self.phase != "over" && self.in_clutch && !self.clutch_sent && health > 0 && win == team {
            self.clutch_sent = true;
            picked = Some(("clutch", "CS2 clutch".into(), format!("{map} · raunt {round}"), 25));
        }
        if round_hs > self.round_hs {
            self.total_hs += round_hs - self.round_hs;
        } else if round != self.round {
            self.total_hs += round_hs;
        }
        self.remember(kills, deaths, assists, round_kills, round_hs, health, round, &phase, &map);
        if let Some((kind, title, detail, seconds)) = picked {
            let mut event = self.board(kind, &title, &detail, true);
            event.seconds = seconds;
            return Some(event);
        }
        let live = phase != "gameover" && !map.is_empty();
        Some(self.board("heartbeat", "", "", live))
    }

    fn remember(&mut self, kills: u32, deaths: u32, assists: u32, round_kills: u32, round_hs: u32, health: u32, round: u32, phase: &str, map: &str) {
        self.kills = kills;
        self.deaths = deaths;
        self.assists = assists;
        self.round_kills = round_kills;
        self.round_hs = round_hs;
        self.health = health;
        self.round = round;
        self.phase = phase.into();
        self.map = map.into();
        self.seen = true;
    }

    fn board(&self, kind: &str, title: &str, detail: &str, in_match: bool) -> GameEvent {
        GameEvent {
            game: "Counter-Strike 2".into(),
            map: self.map.clone(),
            kind: kind.into(),
            title: title.into(),
            detail: detail.into(),
            seconds: 0,
            kills: self.kills,
            deaths: self.deaths,
            assists: self.assists,
            headshots: self.total_hs,
            in_match,
            source: "cs2-gsi".into(),
            hwnd: 0,
        }
    }
}

#[derive(Default)]
struct DotaTrack {
    kills: u32,
    deaths: u32,
    assists: u32,
    seen: bool,
    map: String,
}

impl DotaTrack {
    fn push(&mut self, payload: &Value) -> Option<GameEvent> {
        let player = payload.get("player")?;
        let kills = num(player.get("kills"));
        let deaths = num(player.get("deaths"));
        let assists = num(player.get("assists"));
        let map = payload.pointer("/map/name").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let state = payload.pointer("/map/game_state").and_then(|v| v.as_str()).unwrap_or("");
        let in_match = state.contains("GAME_IN_PROGRESS") || state.contains("PRE_GAME");
        let kind = if !self.seen {
            "heartbeat"
        } else if kills > self.kills {
            "kill"
        } else if deaths > self.deaths {
            "death"
        } else if assists > self.assists {
            "assist"
        } else {
            "heartbeat"
        };
        self.kills = kills;
        self.deaths = deaths;
        self.assists = assists;
        self.map = map;
        self.seen = true;
        let (title, seconds) = match kind {
            "kill" => ("Dota 2 öldürme", 18),
            "death" => ("Dota 2 ölüm", 16),
            "assist" => ("Dota 2 asist", 16),
            _ => ("", 0),
        };
        Some(self.event(kind, title, &self.map.clone(), seconds, in_match || kind != "heartbeat"))
    }

    fn event(&self, kind: &str, title: &str, detail: &str, seconds: u32, in_match: bool) -> GameEvent {
        GameEvent {
            game: "Dota 2".into(),
            map: self.map.clone(),
            kind: kind.into(),
            title: title.into(),
            detail: detail.into(),
            seconds,
            kills: self.kills,
            deaths: self.deaths,
            assists: self.assists,
            headshots: 0,
            in_match,
            source: "dota-gsi".into(),
            hwnd: 0,
        }
    }
}

fn poll_lol(on_event: std::sync::Arc<dyn Fn(GameEvent) + Send + Sync>) {
    let client = reqwest::blocking::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_millis(500))
        .build();
    let Ok(client) = client else {
        return;
    };
    let mut seen = std::collections::HashSet::<u64>::new();
    let mut active = false;
    let mut name = String::new();
    let mut team = String::new();
    let mut kills = 0u32;
    let mut deaths = 0u32;
    let mut assists = 0u32;
    loop {
        thread::sleep(Duration::from_millis(700));
        let response = client
            .get("https://127.0.0.1:2999/liveclientdata/allgamedata")
            .send();
        let Ok(response) = response else {
            if active {
                active = false;
                seen.clear();
                on_event(GameEvent {
                    game: "League of Legends".into(),
                    map: String::new(),
                    kind: "heartbeat".into(),
                    title: String::new(),
                    detail: String::new(),
                    seconds: 0,
                    kills,
                    deaths,
                    assists,
                    headshots: 0,
                    in_match: false,
                    source: "lol-live".into(),
                    hwnd: 0,
                });
            }
            continue;
        };
        let Ok(data) = response.json::<Value>() else {
            continue;
        };
        if !active {
            active = true;
            name = data
                .pointer("/activePlayer/riotIdGameName")
                .or_else(|| data.pointer("/activePlayer/summonerName"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            team = player_team(&data, &name);
        }
        if let Some(scores) = data
            .get("allPlayers")
            .and_then(|v| v.as_array())
            .and_then(|players| players.iter().find(|p| same_player(p, &name)))
        {
            kills = num(scores.get("scores").and_then(|s| s.get("kills")));
            deaths = num(scores.get("scores").and_then(|s| s.get("deaths")));
            assists = num(scores.get("scores").and_then(|s| s.get("assists")));
        }
        let events = data.pointer("/events/Events").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        let mut emitted = false;
        for ev in events {
            let id = ev.get("EventID").and_then(|v| v.as_u64()).unwrap_or(0);
            if !seen.insert(id) {
                continue;
            }
            let event_name = ev.get("EventName").and_then(|v| v.as_str()).unwrap_or("");
            let killer = ev.get("KillerName").and_then(|v| v.as_str()).unwrap_or("");
            let victim = ev.get("VictimName").and_then(|v| v.as_str()).unwrap_or("");
            let assisters = ev.get("Assisters").and_then(|v| v.as_array());
            let mine = |value: &str| !name.is_empty() && value == name;
            let assisted = assisters
                .map(|list| list.iter().any(|v| v.as_str().map(mine).unwrap_or(false)))
                .unwrap_or(false);
            let built = if event_name == "ChampionKill" && mine(killer) {
                Some(("kill", format!("LoL öldürme · {victim}"), 20))
            } else if event_name == "ChampionKill" && mine(victim) {
                Some(("death", format!("LoL ölüm · {killer}"), 16))
            } else if event_name == "ChampionKill" && assisted {
                Some(("assist", format!("LoL asist · {victim}"), 16))
            } else if event_name == "Multikill" && mine(killer) {
                let streak = num(ev.get("KillStreak"));
                let label = match streak {
                    5.. => "LoL pentakill",
                    4 => "LoL quadra",
                    3 => "LoL triple",
                    _ => "LoL çoklu öldürme",
                };
                let kind = if streak >= 5 { "ace" } else { "kill" };
                Some((kind, label.to_string(), 28))
            } else if event_name == "Ace" {
                let acing = ev.get("AcingTeam").and_then(|v| v.as_str()).unwrap_or("");
                if !team.is_empty() && acing == team {
                    Some(("ace", "LoL ace".into(), 24))
                } else {
                    None
                }
            } else if (event_name == "DragonKill" || event_name == "BaronKill") && (mine(killer) || assisted) {
                let label = if event_name == "BaronKill" { "LoL baron" } else { "LoL ejder" };
                Some(("kill", label.into(), 18))
            } else {
                None
            };
            if let Some((kind, title, seconds)) = built {
                on_event(lol_event(kind, &title, seconds, kills, deaths, assists, true));
                emitted = true;
            }
        }
        if !emitted {
            on_event(lol_event("heartbeat", "", 0, kills, deaths, assists, true));
        }
    }
}

fn lol_event(kind: &str, title: &str, seconds: u32, kills: u32, deaths: u32, assists: u32, in_match: bool) -> GameEvent {
    GameEvent {
        game: "League of Legends".into(),
        map: "Summoner's Rift".into(),
        kind: kind.into(),
        title: title.into(),
        detail: title.into(),
        seconds,
        kills,
        deaths,
        assists,
        headshots: 0,
        in_match,
        source: "lol-live".into(),
        hwnd: 0,
    }
}

fn player_team(data: &Value, name: &str) -> String {
    data.get("allPlayers")
        .and_then(|v| v.as_array())
        .and_then(|players| players.iter().find(|p| same_player(p, name)))
        .and_then(|p| p.get("team"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string()
}

fn same_player(player: &Value, name: &str) -> bool {
    let riot = player.get("riotIdGameName").and_then(|v| v.as_str()).unwrap_or("");
    let summoner = player.get("summonerName").and_then(|v| v.as_str()).unwrap_or("");
    !name.is_empty() && (riot == name || summoner == name)
}

fn num(value: Option<&Value>) -> u32 {
    value.and_then(|v| v.as_u64().or_else(|| v.as_i64().map(|n| n.max(0) as u64))).unwrap_or(0) as u32
}

fn active_weapon(player: &Value) -> String {
    let Some(weapons) = player.get("weapons").and_then(|v| v.as_object()) else {
        return "silah".into();
    };
    weapons
        .values()
        .find(|w| w.get("state").and_then(|v| v.as_str()) == Some("active"))
        .and_then(|w| w.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("silah")
        .replace("weapon_", "")
}

fn alive(payload: &Value, team: &str, allies: bool) -> Option<u32> {
    let all = payload.get("allplayers")?.as_object()?;
    if team.is_empty() || all.is_empty() {
        return None;
    }
    let mut count = 0u32;
    for player in all.values() {
        let their_team = player.get("team").and_then(|v| v.as_str()).unwrap_or("");
        let health = num(player.pointer("/state/health"));
        let side = if allies { their_team == team } else { !their_team.is_empty() && their_team != team };
        if side && health > 0 {
            count += 1;
        }
    }
    Some(count)
}

pub fn install_gsi(port: u16) -> Result<Vec<String>, String> {
    let cs2 = gsi_cfg(
        "AxT Capture CS2",
        &format!("http://127.0.0.1:{port}/gsi/cs2"),
        r#""provider" "1"
   "map" "1"
   "round" "1"
   "player_id" "1"
   "player_state" "1"
   "player_weapons" "1"
   "player_match_stats" "1"
   "allplayers_id" "1"
   "allplayers_state" "1"
   "allplayers_match_stats" "1""#,
    );
    let dota = gsi_cfg(
        "AxT Capture Dota",
        &format!("http://127.0.0.1:{port}/gsi/dota"),
        r#""provider" "1"
   "map" "1"
   "player" "1""#,
    );
    let mut written = Vec::new();
    for library in steam_libraries() {
        let cs2_dir = library.join("steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg");
        if cs2_dir.is_dir() {
            let path = cs2_dir.join("gamestate_integration_axt.cfg");
            fs::write(&path, &cs2).map_err(|e| e.to_string())?;
            written.push(path.to_string_lossy().to_string());
        }
        let dota_dir = library.join("steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration");
        if dota_dir.parent().is_some_and(|parent| parent.is_dir()) {
            fs::create_dir_all(&dota_dir).map_err(|e| e.to_string())?;
            let path = dota_dir.join("gamestate_integration_axt.cfg");
            fs::write(&path, &dota).map_err(|e| e.to_string())?;
            written.push(path.to_string_lossy().to_string());
        }
    }
    if written.is_empty() {
        let note = default_output_dir().join("gamestate_integration_axt.cfg");
        fs::create_dir_all(note.parent().unwrap()).ok();
        fs::write(&note, &cs2).map_err(|e| e.to_string())?;
        return Err(format!(
            "Steam kütüphanesinde CS2 veya Dota bulunamadı. Örnek cfg şuraya yazıldı: {}",
            note.display()
        ));
    }
    Ok(written)
}

fn gsi_cfg(title: &str, uri: &str, data: &str) -> String {
    format!(
        "\"{title}\"\n{{\n \"uri\" \"{uri}\"\n \"timeout\" \"5.0\"\n \"buffer\" \"0.1\"\n \"throttle\" \"0.1\"\n \"heartbeat\" \"30.0\"\n \"data\"\n {{\n   {data}\n }}\n}}\n"
    )
}

fn steam_libraries() -> Vec<PathBuf> {
    let mut roots = vec![
        PathBuf::from(r"C:\Program Files (x86)\Steam"),
        PathBuf::from(r"C:\Program Files\Steam"),
    ];
    let vdf = PathBuf::from(r"C:\Program Files (x86)\Steam\steamapps\libraryfolders.vdf");
    if let Ok(text) = fs::read_to_string(&vdf) {
        let mut rest = text.as_str();
        while let Some(pos) = rest.find("\"path\"") {
            rest = &rest[pos + 6..];
            let Some(start) = rest.find('"') else { break };
            let after = &rest[start + 1..];
            let Some(end) = after.find('"') else { break };
            roots.push(PathBuf::from(after[..end].replace("\\\\", "\\")));
            rest = &after[end + 1..];
        }
    }
    roots
}
