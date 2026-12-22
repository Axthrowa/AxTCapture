//! Klipteki kişiler: maçtaki takım arkadaşları ve Steam arkadaşları.
//!
//! Kaynaklar:
//! - CS2 GSI: ölüyken izlenen takım arkadaşı (`player` bloğu) ve izleyici modunda `allplayers`.
//! - League of Legends canlı istemcisi: tüm oyuncu listesi ve takımları.
//! - Steam'in "birlikte oynananlar" kaydı (`config/coplay_<steamid>.vdf`): maç bitince yazılır.
//! - Yerel Steam arkadaş listesi (`userdata/<hesap>/config/localconfig.vdf`): ad + avatar.
//! - İsteğe bağlı Steam Web API anahtarı: lobi (parti) üyeleri ve arkadaş olmayanların adları.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

const STEAM64_BASE: u64 = 76561197960265728;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    pub name: String,
    #[serde(default)]
    pub steam_id: String,
    #[serde(default)]
    pub avatar: String,
    /// "lobi", "takım", "rakip", "maç"
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub friend: bool,
}

fn now_unix() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

// ---------------------------------------------------------------------------
// Maç kadrosu (oyun telemetrisinden canlı doldurulur)
// ---------------------------------------------------------------------------

#[derive(Default, Clone)]
struct Roster {
    game: String,
    map: String,
    mode: String,
    me: String,
    my_team: String,
    players: Vec<(Person, String)>,
}

static ROSTER: Mutex<Option<Roster>> = Mutex::new(None);

fn with_roster<R>(game: &str, edit: impl FnOnce(&mut Roster) -> R) -> R {
    let mut guard = ROSTER.lock().unwrap_or_else(|e| e.into_inner());
    let fresh = guard.as_ref().map_or(true, |r| r.game != game);
    if fresh {
        *guard = Some(Roster { game: game.into(), ..Default::default() });
    }
    edit(guard.as_mut().expect("roster"))
}

/// Yeni harita / maç başladı: kadroyu sıfırla.
pub fn begin_match(game: &str, map: &str, mode: &str) {
    let mut guard = ROSTER.lock().unwrap_or_else(|e| e.into_inner());
    let same = guard.as_ref().is_some_and(|r| r.game == game && r.map == map);
    if !same {
        *guard = Some(Roster {
            game: game.into(),
            map: map.into(),
            mode: mode.into(),
            ..Default::default()
        });
    } else if let Some(roster) = guard.as_mut() {
        if !mode.is_empty() {
            roster.mode = mode.into();
        }
    }
}

pub fn set_me(game: &str, id: &str, team: &str) {
    with_roster(game, |roster| {
        if !id.is_empty() {
            roster.me = id.into();
        }
        if !team.is_empty() {
            roster.my_team = team.into();
        }
    });
}

/// Maçta görülen bir oyuncu. `team` oyunun takım kimliği (CT/T, ORDER/CHAOS).
pub fn observe(game: &str, name: &str, id: &str, team: &str) {
    let name = name.trim();
    if name.is_empty() {
        return;
    }
    with_roster(game, |roster| {
        if !id.is_empty() && id == roster.me {
            return;
        }
        let hit = roster
            .players
            .iter_mut()
            .find(|(p, _)| (!id.is_empty() && p.steam_id == id) || p.name == name);
        match hit {
            Some((person, known_team)) => {
                person.name = name.into();
                if !team.is_empty() {
                    *known_team = team.into();
                }
            }
            None => roster.players.push((
                Person { name: name.into(), steam_id: id.into(), ..Default::default() },
                team.into(),
            )),
        }
    });
}

/// Etiket önerisi için harita / mod (ör. "competitive", "dustii").
pub fn match_tags(game: &str) -> (String, Vec<String>) {
    let guard = ROSTER.lock().unwrap_or_else(|e| e.into_inner());
    let Some(roster) = guard.as_ref().filter(|r| r.game == game) else {
        return (String::new(), Vec::new());
    };
    let mut tags = Vec::new();
    if !roster.mode.is_empty() {
        tags.push(slug(&roster.mode));
    }
    let pretty = pretty_map(&roster.map);
    if !pretty.is_empty() {
        tags.push(slug(&pretty));
    }
    (pretty, tags)
}

pub fn slug(text: &str) -> String {
    text.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect()
}

/// "de_dust2" → "Dust II"
pub fn pretty_map(raw: &str) -> String {
    let base = raw.rsplit('/').next().unwrap_or(raw);
    let base = ["de_", "cs_", "ar_", "dz_", "gd_"].iter().fold(base.to_string(), |acc, p| acc.trim_start_matches(p).to_string());
    match base.as_str() {
        "" => String::new(),
        "dust2" => "Dust II".into(),
        "mirage" => "Mirage".into(),
        "inferno" => "Inferno".into(),
        "nuke" => "Nuke".into(),
        "ancient" => "Ancient".into(),
        "anubis" => "Anubis".into(),
        "vertigo" => "Vertigo".into(),
        "overpass" => "Overpass".into(),
        "train" => "Train".into(),
        "italy" => "Italy".into(),
        "office" => "Office".into(),
        other => {
            let mut chars = other.replace('_', " ").chars().collect::<Vec<_>>();
            if let Some(first) = chars.first_mut() {
                *first = first.to_ascii_uppercase();
            }
            chars.into_iter().collect()
        }
    }
}

// ---------------------------------------------------------------------------
// Steam yerel verisi
// ---------------------------------------------------------------------------

fn reg_value(key: &str, value: &str) -> Option<String> {
    let out = crate::capture::hidden("reg").args(["query", key, "/v", value]).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().find(|line| line.trim_start().starts_with(value))?;
    let mut parts = line.split_whitespace();
    parts.next()?;
    parts.next()?;
    Some(parts.collect::<Vec<_>>().join(" "))
}

pub(crate) fn steam_root() -> Option<PathBuf> {
    let path = reg_value(r"HKCU\Software\Valve\Steam", "SteamPath")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)\Steam"));
    path.exists().then_some(path)
}

/// Şu an Steam'de oturum açmış hesap (32 bit hesap kimliği).
fn active_account(root: &Path) -> Option<u32> {
    if let Some(raw) = reg_value(r"HKCU\Software\Valve\Steam\ActiveProcess", "ActiveUser") {
        let id = u32::from_str_radix(raw.trim_start_matches("0x"), 16).unwrap_or(0);
        if id != 0 {
            return Some(id);
        }
    }
    let text = std::fs::read_to_string(root.join("config").join("loginusers.vdf")).ok()?;
    let tree = parse_text_vdf(&text);
    let users = tree.get("users")?.map()?;
    let pick = users
        .iter()
        .max_by_key(|(_, user)| {
            let recent = user.get("MostRecent").and_then(Vdf::str).unwrap_or("0") == "1";
            let stamp: u64 = user.get("Timestamp").and_then(Vdf::str).and_then(|s| s.parse().ok()).unwrap_or(0);
            (recent, stamp)
        })?;
    let id64: u64 = pick.0.parse().ok()?;
    Some((id64.saturating_sub(STEAM64_BASE)) as u32)
}

#[derive(Debug, Clone)]
enum Vdf {
    Str(String),
    Map(Vec<(String, Vdf)>),
}

impl Vdf {
    fn get(&self, key: &str) -> Option<&Vdf> {
        match self {
            Vdf::Map(items) => items.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v),
            Vdf::Str(_) => None,
        }
    }
    fn str(&self) -> Option<&str> {
        match self {
            Vdf::Str(s) => Some(s),
            Vdf::Map(_) => None,
        }
    }
    fn map(&self) -> Option<&Vec<(String, Vdf)>> {
        match self {
            Vdf::Map(items) => Some(items),
            Vdf::Str(_) => None,
        }
    }
}

fn parse_text_vdf(text: &str) -> Vdf {
    fn tokens(text: &str) -> Vec<String> {
        let mut out = Vec::new();
        let mut chars = text.chars().peekable();
        while let Some(c) = chars.next() {
            match c {
                '"' => {
                    let mut s = String::new();
                    while let Some(c) = chars.next() {
                        match c {
                            '\\' => {
                                if let Some(n) = chars.next() {
                                    s.push(n);
                                }
                            }
                            '"' => break,
                            _ => s.push(c),
                        }
                    }
                    out.push(s);
                }
                '{' => out.push("\u{1}{".into()),
                '}' => out.push("\u{1}}".into()),
                _ => {}
            }
        }
        out
    }
    fn block(tokens: &[String], pos: &mut usize) -> Vdf {
        let mut items = Vec::new();
        while *pos < tokens.len() {
            let key = &tokens[*pos];
            *pos += 1;
            if key == "\u{1}}" {
                break;
            }
            let Some(next) = tokens.get(*pos) else { break };
            *pos += 1;
            if next == "\u{1}{" {
                items.push((key.clone(), block(tokens, pos)));
            } else {
                items.push((key.clone(), Vdf::Str(next.clone())));
            }
        }
        Vdf::Map(items)
    }
    let tokens = tokens(text);
    let mut pos = 0;
    block(&tokens, &mut pos)
}

#[derive(Clone)]
struct Friend {
    name: String,
    avatar: String,
}

/// Yerel arkadaş listesi (steamid64 → ad, avatar). Dosya değişmedikçe önbellekten okunur.
fn friends(root: &Path, account: u32) -> HashMap<u64, Friend> {
    static CACHE: Mutex<Vec<(PathBuf, SystemTime, HashMap<u64, Friend>)>> = Mutex::new(Vec::new());
    let path = root.join("userdata").join(account.to_string()).join("config").join("localconfig.vdf");
    let modified = std::fs::metadata(&path).and_then(|m| m.modified()).unwrap_or(UNIX_EPOCH);
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, _, map)) = cache.iter().find(|(p, stamp, _)| *p == path && *stamp == modified) {
        return map.clone();
    }
    let mut out = HashMap::new();
    if let Ok(text) = std::fs::read_to_string(&path) {
        let tree = parse_text_vdf(&text);
        let block = tree.get("UserLocalConfigStore").and_then(|t| t.get("friends")).and_then(Vdf::map);
        for (key, value) in block.into_iter().flatten() {
            let Ok(id) = key.parse::<u64>() else { continue };
            if id as u32 == account {
                continue;
            }
            let Some(name) = value.get("name").and_then(Vdf::str) else { continue };
            let avatar = value.get("avatar").and_then(Vdf::str).unwrap_or("");
            out.insert(
                id + STEAM64_BASE,
                Friend { name: name.to_string(), avatar: avatar_url(avatar) },
            );
        }
    }
    cache.retain(|(p, _, _)| *p != path);
    cache.push((path, modified, out.clone()));
    out
}

fn avatar_url(hash: &str) -> String {
    if hash.len() < 20 || hash.chars().all(|c| c == '0') {
        String::new()
    } else {
        format!("https://avatars.steamstatic.com/{hash}_medium.jpg")
    }
}

/// Bu bilgisayardaki Steam hesap kimlikleri (32 bit; Steam64'e çevrilebilir).
pub fn own_account_ids() -> Vec<u32> {
    steam_root().map(|root| own_accounts(&root)).unwrap_or_default()
}

/// Bu bilgisayarda Steam'e girilmiş tüm hesaplar (birden fazla hesapla oynayanlar için).
fn own_accounts(root: &Path) -> Vec<u32> {
    std::fs::read_dir(root.join("userdata"))
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|e| e.file_name().to_str().and_then(|n| n.parse::<u32>().ok()))
                .filter(|id| *id != 0)
                .collect()
        })
        .unwrap_or_default()
}

/// Tüm yerel hesapların arkadaş listelerinin birleşimi.
fn all_friends(root: &Path, own: &[u32]) -> HashMap<u64, Friend> {
    let mut out = HashMap::new();
    for account in own {
        for (id, friend) in friends(root, *account) {
            if !own.contains(&((id - STEAM64_BASE) as u32)) {
                out.entry(id).or_insert(friend);
            }
        }
    }
    out
}

/// Tüm `coplay_*.vdf` dosyalarındaki kayıtlar.
fn all_coplay(root: &Path) -> Vec<(u64, u64, u64)> {
    let mut out = Vec::new();
    if let Ok(entries) = std::fs::read_dir(root.join("config")) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("coplay_") && name.ends_with(".vdf") {
                out.extend(coplay(&entry.path()));
            }
        }
    }
    out
}

/// `coplay_<steamid64>.vdf` (ikili VDF): (steamid64, appid, unix zaman).
fn coplay(path: &Path) -> Vec<(u64, u64, u64)> {
    let Ok(bytes) = std::fs::read(path) else { return Vec::new() };
    let mut out = Vec::new();
    let mut entry = (0u64, 0u64, 0u64);
    let mut i = 0usize;
    let read_cstr = |i: &mut usize| -> Option<String> {
        let end = bytes[*i..].iter().position(|b| *b == 0)? + *i;
        let s = String::from_utf8_lossy(&bytes[*i..end]).to_string();
        *i = end + 1;
        Some(s)
    };
    while i < bytes.len() {
        let kind = bytes[i];
        i += 1;
        if kind == 8 {
            if entry.0 != 0 {
                out.push(entry);
                entry = (0, 0, 0);
            }
            continue;
        }
        let Some(key) = read_cstr(&mut i) else { break };
        let value: u64 = match kind {
            0 => {
                entry = (0, 0, 0);
                continue;
            }
            1 => {
                let Some(text) = read_cstr(&mut i) else { break };
                text.parse().unwrap_or(0)
            }
            2 | 4 => {
                let Some(raw) = bytes.get(i..i + 4) else { break };
                i += 4;
                u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]) as u64
            }
            7 => {
                let Some(raw) = bytes.get(i..i + 8) else { break };
                i += 8;
                u64::from_le_bytes(raw.try_into().unwrap_or([0; 8]))
            }
            _ => break,
        };
        match key.as_str() {
            "SteamID" => entry.0 = if value < STEAM64_BASE { value + STEAM64_BASE } else { value },
            "gameid" => entry.1 = value,
            "Playtime" => entry.2 = value,
            _ => {}
        }
    }
    out
}

pub fn app_id(game: &str) -> Option<u64> {
    let id = match game {
        "Counter-Strike 2" => 730,
        "Dota 2" => 570,
        "PUBG: BATTLEGROUNDS" => 578080,
        "Apex Legends" => 1172470,
        "Rust" => 252490,
        "Deadlock" => 1422450,
        "Marvel Rivals" => 2767030,
        "THE FINALS" => 2073850,
        "Rocket League" => 252950,
        "Lethal Company" => 1966720,
        "Delta Force" => 2507950,
        "Destiny 2" => 1085660,
        "Rainbow Six Siege" => 359550,
        "Garry's Mod" => 4000,
        "Terraria" => 105600,
        _ => return None,
    };
    Some(id)
}

// ---------------------------------------------------------------------------
// İsteğe bağlı Steam Web API
// ---------------------------------------------------------------------------

static NAMES: Mutex<Option<HashMap<u64, Friend>>> = Mutex::new(None);

#[derive(Default, Clone)]
struct Summary {
    name: String,
    avatar: String,
    lobby: String,
}

fn summaries(key: &str, ids: &[u64]) -> HashMap<u64, Summary> {
    let mut out = HashMap::new();
    if key.trim().is_empty() || ids.is_empty() {
        return out;
    }
    let Ok(client) = reqwest::blocking::Client::builder().timeout(Duration::from_secs(4)).build() else {
        return out;
    };
    for chunk in ids.chunks(100) {
        let list = chunk.iter().map(|id| id.to_string()).collect::<Vec<_>>().join(",");
        let url = format!(
            "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key={}&steamids={list}",
            key.trim()
        );
        let Ok(value) = client.get(url).send().and_then(|r| r.json::<serde_json::Value>()) else { continue };
        for player in value.pointer("/response/players").and_then(|v| v.as_array()).into_iter().flatten() {
            let Some(id) = player.get("steamid").and_then(|v| v.as_str()).and_then(|s| s.parse::<u64>().ok()) else { continue };
            let text = |k: &str| player.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
            out.insert(
                id,
                Summary { name: text("personaname"), avatar: text("avatarmedium"), lobby: text("lobbysteamid") },
            );
        }
    }
    if let Ok(mut names) = NAMES.lock() {
        let names = names.get_or_insert_with(HashMap::new);
        for (id, summary) in &out {
            names.insert(*id, Friend { name: summary.name.clone(), avatar: summary.avatar.clone() });
        }
    }
    out
}

fn cached_name(id: u64) -> Option<Friend> {
    NAMES.lock().ok()?.as_ref()?.get(&id).cloned()
}

// ---------------------------------------------------------------------------
// Öneri
// ---------------------------------------------------------------------------

fn push_unique(out: &mut Vec<Person>, person: Person) {
    if person.name.trim().is_empty() {
        return;
    }
    let dup = out.iter().any(|p| {
        (!person.steam_id.is_empty() && p.steam_id == person.steam_id) || p.name.eq_ignore_ascii_case(&person.name)
    });
    if !dup {
        out.push(person);
    }
}

/// Bir klip için kişi önerileri. `around` klibin kaydedildiği unix zaman.
pub fn suggest(game: &str, around: u64, steam_api_key: &str, live: bool) -> Vec<Person> {
    let mut out = Vec::new();
    let root = steam_root();
    let account = root.as_deref().and_then(active_account);
    let me64 = account.map(|a| a as u64 + STEAM64_BASE).unwrap_or(0);
    let own: Vec<u32> = root.as_deref().map(own_accounts).unwrap_or_default();
    let own64: Vec<u64> = own.iter().map(|a| *a as u64 + STEAM64_BASE).collect();
    let friend_map = root.as_deref().map(|r| all_friends(r, &own)).unwrap_or_default();
    let decorate = |mut person: Person| -> Person {
        if let Ok(id) = person.steam_id.parse::<u64>() {
            if let Some(friend) = friend_map.get(&id) {
                person.friend = true;
                if person.avatar.is_empty() {
                    person.avatar = friend.avatar.clone();
                }
            } else if person.avatar.is_empty() {
                if let Some(known) = cached_name(id) {
                    person.avatar = known.avatar;
                }
            }
        }
        person
    };

    // 1) Canlı maç kadrosu: önce takım arkadaşları.
    if live {
        let roster = ROSTER.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if let Some(roster) = roster.filter(|r| r.game == game) {
            let mut players = roster.players.clone();
            players.sort_by_key(|(_, team)| roster.my_team.is_empty() || team != &roster.my_team);
            for (mut person, team) in players {
                person.source = if roster.my_team.is_empty() || team.is_empty() {
                    "maç".into()
                } else if team == roster.my_team {
                    "takım".into()
                } else {
                    "rakip".into()
                };
                push_unique(&mut out, decorate(person));
            }
        }
    }

    // 2) Steam lobisi (parti) — Web API anahtarı varsa.
    if live && me64 != 0 && !steam_api_key.trim().is_empty() && !friend_map.is_empty() {
        let mut ids: Vec<u64> = friend_map.keys().copied().collect();
        ids.push(me64);
        let info = summaries(steam_api_key, &ids);
        if let Some(lobby) = info.get(&me64).map(|s| s.lobby.clone()).filter(|l| !l.is_empty()) {
            for (id, summary) in &info {
                if *id != me64 && summary.lobby == lobby {
                    push_unique(
                        &mut out,
                        decorate(Person {
                            name: summary.name.clone(),
                            steam_id: id.to_string(),
                            avatar: summary.avatar.clone(),
                            source: "lobi".into(),
                            friend: true,
                        }),
                    );
                }
            }
        }
    }

    // 3) Steam "birlikte oynananlar": klibin maçı bitince yazılır.
    if let (Some(root), Some(app)) = (root.as_deref(), app_id(game)) {
        let mut entries: Vec<(u64, u64, u64)> = all_coplay(root)
            .into_iter()
            .filter(|(id, gid, at)| !own64.contains(id) && *gid == app && *at + 300 >= around && *at <= around + 2 * 3600)
            .collect();
        entries.sort_by_key(|(_, _, at)| *at);
        let unknown: Vec<u64> = entries
            .iter()
            .map(|(id, _, _)| *id)
            .filter(|id| !friend_map.contains_key(id) && cached_name(*id).is_none())
            .collect();
        if !unknown.is_empty() {
            summaries(steam_api_key, &unknown);
        }
        for (id, _, _) in entries {
            let known = friend_map.get(&id).cloned().or_else(|| cached_name(id));
            if let Some(friend) = known {
                push_unique(
                    &mut out,
                    decorate(Person {
                        name: friend.name,
                        steam_id: id.to_string(),
                        avatar: friend.avatar,
                        source: "maç".into(),
                        friend: false,
                    }),
                );
            }
        }
    }

    // Arkadaşlar önde.
    out.sort_by_key(|p| !p.friend);
    out.truncate(16);
    out
}

/// Etiketleme kutusundaki öneriler: tüm Steam arkadaşları.
pub fn friend_names() -> Vec<Person> {
    let Some(root) = steam_root() else { return Vec::new() };
    let own = own_accounts(&root);
    let mut list: Vec<Person> = all_friends(&root, &own)
        .into_iter()
        .map(|(id, friend)| Person {
            name: friend.name,
            steam_id: id.to_string(),
            avatar: friend.avatar,
            source: "arkadaş".into(),
            friend: true,
        })
        .collect();
    list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    list
}

/// Bu bilgisayarda Steam'e giriş yapılmış hesapların adları ("Bulunduğum klipler" için).
pub fn own_names() -> Vec<String> {
    let Some(root) = steam_root() else { return Vec::new() };
    let Ok(text) = std::fs::read_to_string(root.join("config").join("loginusers.vdf")) else { return Vec::new() };
    let tree = parse_text_vdf(&text);
    let mut out: Vec<String> = Vec::new();
    for (_, user) in tree.get("users").and_then(Vdf::map).into_iter().flatten() {
        if let Some(name) = user.get("PersonaName").and_then(Vdf::str) {
            if !name.trim().is_empty() && !out.iter().any(|n| n.eq_ignore_ascii_case(name)) {
                out.push(name.to_string());
            }
        }
    }
    out
}

pub fn unix_of(rfc3339: &str) -> u64 {
    chrono::DateTime::parse_from_rfc3339(rfc3339)
        .map(|d| d.timestamp().max(0) as u64)
        .unwrap_or_else(|_| now_unix())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pretty_maps() {
        assert_eq!(pretty_map("de_dust2"), "Dust II");
        assert_eq!(pretty_map("de_mirage"), "Mirage");
        assert_eq!(pretty_map("cs_italy"), "Italy");
        assert_eq!(slug("Dust II"), "dustii");
    }

    #[test]
    fn text_vdf() {
        let tree = parse_text_vdf("\"a\" { \"friends\" { \"5\" { \"name\" \"x\\\"y\" } } }");
        let name = tree.get("a").and_then(|a| a.get("friends")).and_then(|f| f.get("5")).and_then(|p| p.get("name")).and_then(Vdf::str);
        assert_eq!(name, Some("x\"y"));
    }

    #[test]
    fn local_steam_probe() {
        if std::env::var("AXT_PROBE").as_deref() != Ok("steam") {
            return;
        }
        let friends = friend_names();
        println!("arkadaş: {}", friends.len());
        let root = steam_root().unwrap();
        let own = own_accounts(&root);
        let friends = all_friends(&root, &own);
        let mut recent: Vec<_> = all_coplay(&root).into_iter().filter(|e| e.1 == 730).collect();
        recent.sort_by_key(|e| std::cmp::Reverse(e.2));
        for (id, _, at) in recent.iter().take(12) {
            println!("coplay {} dk önce · arkadaş={}", (now_unix() - at) / 60, friends.contains_key(id));
        }
        let around = recent.first().map(|e| e.2 - 600).unwrap_or(0);
        let people = suggest("Counter-Strike 2", around, "", false);
        for p in people {
            println!("{} · {} · {}", p.name, p.source, p.friend);
        }
    }
}
