//! CS2 demo (.dem) ayrıştırma: iki takımın tüm oyuncularının skor tablosu ve maçın kill akışı.
//!
//! Oyun verisi (GSI) oynayan kişiye yalnızca kendi istatistiğini verir; takım arkadaşları ve rakipler
//! demoda vardır. CS2 indirilen maç demolarını `game/csgo/replays` klasörüne koyar. Oyuncu başına
//! resmi maç istatistikleri `CCSPlayerController.m_matchStats` alanlarından, raunt ayrıntıları
//! (KAST, açılış düellosu, takas) `player_death` olaylarından çıkarılır.

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use source2_demo::prelude::*;
use source2_demo::proto::CSvcMsgServerInfo;

/// CS2 sunucu kare hızı.
const TICK_RATE: f64 = 64.0;
/// Takas: ölenin katili bu süre içinde öldürülürse ölüm "takaslandı" sayılır (HLTV ile aynı).
const TRADE_TICKS: u32 = (5.0 * TICK_RATE) as u32;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DemoPlayer {
    pub name: String,
    pub steam_id: String,
    /// "T" | "CT" (son yarıdaki takım)
    pub team: String,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub headshots: u32,
    pub damage: u32,
    pub utility_damage: u32,
    pub enemies_flashed: u32,
    pub mvps: u32,
    pub score: u32,
    /// Round başına 1K..5K sayıları.
    pub multi_kills: [u32; 5],
    /// Kill, asist, hayatta kalma ya da takaslanma olan raunt sayısı.
    pub kast_rounds: u32,
    pub opening_kills: u32,
    pub opening_deaths: u32,
    pub traded_deaths: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DemoKill {
    pub round: u32,
    /// Maçın (ilk raundun) başından saniye.
    pub second: f64,
    pub attacker: String,
    pub attacker_id: String,
    pub attacker_team: String,
    pub victim: String,
    pub victim_id: String,
    pub victim_team: String,
    pub assister: String,
    pub assister_id: String,
    pub weapon: String,
    pub headshot: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DemoRound {
    pub round: u32,
    pub second: f64,
    /// Raundu kazanan takım: "T" | "CT"
    pub winner: String,
    pub t_score: u32,
    pub ct_score: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DemoMatch {
    pub file: String,
    pub map: String,
    pub t_score: u32,
    pub ct_score: u32,
    pub rounds: u32,
    pub duration_secs: f64,
    pub players: Vec<DemoPlayer>,
    pub kills: Vec<DemoKill>,
    pub round_ends: Vec<DemoRound>,
    /// Kendi oyuncunun Steam kimliği (maça bağlanırken doldurulur; bulunamazsa boş).
    pub me: String,
}

fn team_name(num: u8) -> &'static str {
    match num {
        2 => "T",
        3 => "CT",
        _ => "",
    }
}

#[derive(Default)]
struct RoundState {
    killed: Vec<String>,
    assisted: Vec<String>,
    died: HashMap<String, (u32, String)>,
    traded: Vec<String>,
    kills: HashMap<String, u32>,
    first_kill_done: bool,
}

#[derive(Default)]
struct Collector {
    map: String,
    started: Option<u32>,
    round: u32,
    state: RoundState,
    kills: Vec<DemoKill>,
    round_ends: Vec<DemoRound>,
    kast: HashMap<String, u32>,
    multi: HashMap<String, [u32; 5]>,
    opening_kills: HashMap<String, u32>,
    opening_deaths: HashMap<String, u32>,
    traded_deaths: HashMap<String, u32>,
    alive_ids: Vec<String>,
    scores: (u32, u32),
    last_tick: u32,
    final_players: Vec<DemoPlayer>,
}

/// Oyuncu yuvası → (ad, steam kimliği, takım). Controller varlık indeksi yuva + 1'dir.
fn who(ctx: &Context, slot: i32) -> Option<(String, String, String)> {
    if !(0..64).contains(&slot) {
        return None;
    }
    let e = ctx.entities().get_by_index(slot as usize + 1).ok()?;
    if e.class().name() != "CCSPlayerController" {
        return None;
    }
    let name: String = try_property!(e, String, "m_iszPlayerName").unwrap_or_default();
    let id: u64 = try_property!(e, u64, "m_steamID").unwrap_or_default();
    let team: u8 = try_property!(e, u8, "m_iTeamNum").unwrap_or_default();
    Some((name, id.to_string(), team_name(team).to_string()))
}

fn team_scores(ctx: &Context) -> (u32, u32) {
    let mut t = 0;
    let mut ct = 0;
    for e in ctx.entities().iter().filter(|e| e.class().name() == "CCSTeam") {
        let num: u8 = try_property!(e, u8, "m_iTeamNum").unwrap_or_default();
        let score: i32 = try_property!(e, i32, "m_iScore").unwrap_or_default();
        match num {
            2 => t = score.max(0) as u32,
            3 => ct = score.max(0) as u32,
            _ => {}
        }
    }
    (t, ct)
}

fn players(ctx: &Context) -> Vec<DemoPlayer> {
    ctx.entities()
        .iter()
        .filter(|e| e.class().name() == "CCSPlayerController")
        .filter_map(|e| {
            let team: u8 = try_property!(e, u8, "m_iTeamNum").unwrap_or_default();
            let id: u64 = try_property!(e, u64, "m_steamID").unwrap_or_default();
            if team_name(team).is_empty() || id == 0 {
                return None; // izleyici / DemoRecorder / bot olmayan boş yuva
            }
            let stat = |field: &str| try_property!(e, i32, "m_pActionTrackingServices.m_matchStats.{}", field).unwrap_or_default().max(0) as u32;
            let any = |names: &[&str]| names.iter().find_map(|n| try_property!(e, i32, "{}", n)).unwrap_or_default().max(0) as u32;
            Some(DemoPlayer {
                name: try_property!(e, String, "m_iszPlayerName").unwrap_or_default(),
                steam_id: id.to_string(),
                team: team_name(team).to_string(),
                kills: stat("m_iKills"),
                deaths: stat("m_iDeaths"),
                assists: stat("m_iAssists"),
                headshots: stat("m_iHeadShotKills"),
                damage: stat("m_iDamage"),
                utility_damage: stat("m_iUtilityDamage"),
                enemies_flashed: stat("m_iEnemiesFlashed"),
                mvps: any(&["m_iMVPs"]),
                score: any(&["m_iScore", "m_pActionTrackingServices.m_iScore"]),
                ..Default::default()
            })
        })
        .collect()
}

impl Collector {
    fn second(&self, tick: u32) -> f64 {
        tick.saturating_sub(self.started.unwrap_or(0)) as f64 / TICK_RATE
    }

    /// Raunt bitti: KAST ve çoklu kill sayıları işlenir.
    fn close_round(&mut self) {
        let state = std::mem::take(&mut self.state);
        for id in &self.alive_ids {
            let survived = !state.died.contains_key(id);
            if state.killed.contains(id) || state.assisted.contains(id) || survived || state.traded.contains(id) {
                *self.kast.entry(id.clone()).or_default() += 1;
            }
        }
        for (id, n) in state.kills {
            if n > 0 {
                self.multi.entry(id).or_default()[(n.min(5) - 1) as usize] += 1;
            }
        }
    }
}

#[observer]
#[uses_game_events]
#[uses_entities]
impl Collector {
    #[on_message]
    fn server_info(&mut self, _ctx: &Context, info: CSvcMsgServerInfo) -> ObserverResult {
        if self.map.is_empty() {
            self.map = info.map_name().to_string();
        }
        Ok(())
    }

    #[on_game_event]
    fn on_game_event(&mut self, ctx: &Context, ge: &GameEvent) -> ObserverResult {
        let tick = ctx.tick();
        self.last_tick = tick;
        match ge.name() {
            // Isınma bitti, sayılan maç başlıyor: önceki her şey sıfırlanır.
            "begin_new_match" => {
                *self = Collector { map: std::mem::take(&mut self.map), started: Some(tick), round: 1, ..Default::default() };
                self.alive_ids = players(ctx).into_iter().map(|p| p.steam_id).collect();
            }
            "player_death" if self.started.is_some() => {
                let slot = |key: &str| ge.get_value(key).ok().and_then(|v| TryInto::<i32>::try_into(v).ok()).unwrap_or(-1);
                let Some((victim, victim_id, victim_team)) = who(ctx, slot("userid")) else { return Ok(()) };
                let attacker = who(ctx, slot("attacker")).unwrap_or_default();
                let assister = who(ctx, slot("assister")).unwrap_or_default();
                let headshot = ge.get_value("headshot").ok().and_then(|v| TryInto::<bool>::try_into(v).ok()).unwrap_or(false);
                let weapon: String = ge.get_value("weapon").ok().and_then(|v| TryInto::<String>::try_into(v).ok()).unwrap_or_default();
                let enemy_kill = !attacker.1.is_empty() && attacker.1 != victim_id && attacker.2 != victim_team;
                if enemy_kill {
                    if !self.state.first_kill_done {
                        self.state.first_kill_done = true;
                        *self.opening_kills.entry(attacker.1.clone()).or_default() += 1;
                        *self.opening_deaths.entry(victim_id.clone()).or_default() += 1;
                    }
                    self.state.killed.push(attacker.1.clone());
                    *self.state.kills.entry(attacker.1.clone()).or_default() += 1;
                    // Takas: katil, öldürdüğü bir rakibin takım arkadaşı tarafından kısa sürede öldürüldü mü?
                    let traded: Vec<String> = self
                        .state
                        .died
                        .iter()
                        .filter(|(dead, (at, killer))| {
                            *killer == victim_id && tick.saturating_sub(*at) <= TRADE_TICKS && dead.as_str() != attacker.1
                        })
                        .map(|(dead, _)| dead.clone())
                        .collect();
                    for dead in traded {
                        if !self.state.traded.contains(&dead) {
                            *self.traded_deaths.entry(dead.clone()).or_default() += 1;
                            self.state.traded.push(dead);
                        }
                    }
                }
                if !assister.1.is_empty() && assister.2 != victim_team {
                    self.state.assisted.push(assister.1.clone());
                }
                self.state.died.insert(victim_id.clone(), (tick, attacker.1.clone()));
                self.kills.push(DemoKill {
                    round: self.round,
                    second: self.second(tick),
                    attacker: attacker.0,
                    attacker_id: attacker.1,
                    attacker_team: attacker.2,
                    victim,
                    victim_id,
                    victim_team,
                    assister: assister.0,
                    assister_id: assister.1,
                    weapon,
                    headshot,
                });
            }
            "round_officially_ended" if self.started.is_some() => {
                let (t, ct) = team_scores(ctx);
                let winner = if t > self.scores.0 { "T" } else if ct > self.scores.1 { "CT" } else { "" };
                self.round_ends.push(DemoRound { round: self.round, second: self.second(tick), winner: winner.into(), t_score: t, ct_score: ct });
                self.scores = (t, ct);
                self.close_round();
                self.round += 1;
                self.alive_ids = players(ctx).into_iter().map(|p| p.steam_id).collect();
            }
            "cs_win_panel_match" if self.started.is_some() => {
                // Son raunt resmi olarak bitmeden maç biter: son raundu burada kapat.
                let (t, ct) = team_scores(ctx);
                if t + ct > self.scores.0 + self.scores.1 {
                    let winner = if t > self.scores.0 { "T" } else { "CT" };
                    self.round_ends.push(DemoRound { round: self.round, second: self.second(tick), winner: winner.into(), t_score: t, ct_score: ct });
                    self.scores = (t, ct);
                    self.close_round();
                }
                self.final_players = players(ctx);
            }
            _ => {}
        }
        Ok(())
    }
}

/// Demoyu ayrıştırır (200 MB'lık bir rekabet maçı yayın derlemesinde ~0,5 sn).
pub fn parse(path: &Path) -> Result<DemoMatch, String> {
    let file = std::fs::File::open(path).map_err(|e| format!("Demo açılamadı: {e}"))?;
    let mut parser = Parser::from_reader(std::io::BufReader::new(file)).map_err(|e| format!("Demo okunamadı: {e}"))?;
    let collector = parser.register_observer::<Collector>();
    parser.run_to_end().map_err(|e| format!("Demo ayrıştırılamadı: {e}"))?;
    let c = collector.borrow();
    if c.started.is_none() || c.final_players.is_empty() {
        return Err("Demoda tamamlanmış bir maç yok.".into());
    }
    let mut players = c.final_players.clone();
    for p in &mut players {
        p.kast_rounds = c.kast.get(&p.steam_id).copied().unwrap_or(0);
        p.multi_kills = c.multi.get(&p.steam_id).copied().unwrap_or_default();
        p.opening_kills = c.opening_kills.get(&p.steam_id).copied().unwrap_or(0);
        p.opening_deaths = c.opening_deaths.get(&p.steam_id).copied().unwrap_or(0);
        p.traded_deaths = c.traded_deaths.get(&p.steam_id).copied().unwrap_or(0);
    }
    players.sort_by(|a, b| a.team.cmp(&b.team).then(b.kills.cmp(&a.kills)));
    Ok(DemoMatch {
        file: path.to_string_lossy().to_string(),
        map: c.map.clone(),
        t_score: c.scores.0,
        ct_score: c.scores.1,
        rounds: c.round_ends.len() as u32,
        duration_secs: c.second(c.last_tick),
        players,
        kills: c.kills.clone(),
        round_ends: c.round_ends.clone(),
        me: String::new(),
    })
}

/// CS2'nin indirilen maç demolarını koyduğu klasörler (tüm Steam kütüphaneleri).
pub fn replay_dirs() -> Vec<std::path::PathBuf> {
    crate::telemetry::steam_libraries()
        .into_iter()
        .map(|lib| lib.join("steamapps/common/Counter-Strike Global Offensive/game/csgo/replays"))
        .filter(|d| d.is_dir())
        .collect()
}

/// Bu bilgisayarda Steam'e girilmiş hesapların Steam64 kimlikleri.
pub fn own_steam_ids() -> Vec<String> {
    crate::people::own_account_ids().into_iter().map(|id| (76_561_197_960_265_728u64 + id as u64).to_string()).collect()
}

/// Demodaki kendi olayın; tür, kimlik ve başlık canlı algılamanınkiyle aynıdır.
#[derive(Debug, Clone, PartialEq)]
pub struct OwnEvent {
    pub second: f64,
    pub kind: &'static str,
    /// Olay kataloğundaki kimlik (headshot, 2k…).
    pub sub: &'static str,
    pub title: String,
}

impl DemoMatch {
    /// Kendi öldürme, ölüm ve asistlerin, oluş sırasıyla. `me` bilinmiyorsa boş.
    pub fn own_events(&self) -> Vec<OwnEvent> {
        if self.me.is_empty() {
            return Vec::new();
        }
        let place = crate::people::pretty_map(&self.map);
        let mut streak = (0, 0);
        let mut out = Vec::new();
        for k in &self.kills {
            let (kind, sub, title) = if k.victim_id == self.me {
                ("death", "death", format!("Ölüm - {place}"))
            } else if k.attacker_id == self.me && k.attacker_team != k.victim_team {
                streak = if streak.0 == k.round { (k.round, streak.1 + 1) } else { (k.round, 1) };
                if streak.1 == 5 {
                    ("ace", "ace", format!("ACE - {place}"))
                } else {
                    let knife = k.weapon.contains("knife") || k.weapon.contains("bayonet");
                    let (sub, title) = crate::telemetry::cs2_kill(streak.1, k.headshot, knife, &place);
                    ("kill", sub, title)
                }
            } else if k.assister_id == self.me {
                ("assist", "assist", format!("Asist - {place}"))
            } else {
                continue;
            };
            out.push(OwnEvent { second: k.second, kind, sub, title });
        }
        out
    }

    /// Demodaki kendi oyuncun (Steam kimliğinden).
    pub fn me(&self, ids: &[String]) -> Option<&DemoPlayer> {
        self.players.iter().find(|p| ids.contains(&p.steam_id))
    }
}

/// Demo özeti önbellekte varsa onu, yoksa ayrıştırıp önbelleğe yazar. Anahtar: dosya adı + boyut.
pub fn cached(cache: &Path, dem: &Path) -> Option<DemoMatch> {
    let size = std::fs::metadata(dem).ok()?.len();
    let name = dem.file_name()?.to_string_lossy().to_string();
    let file = cache.join(format!("{name}.{size}.json"));
    if let Some(m) = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str::<DemoMatch>(&t).ok()) {
        return Some(m);
    }
    let parsed = parse(dem);
    let _ = std::fs::create_dir_all(cache);
    // Ayrıştırılamayan demo da işaretlenir ki her taramada yeniden denenmesin.
    let text = parsed.as_ref().map(|m| serde_json::to_string(m).unwrap_or_default()).unwrap_or_else(|_| "{}".into());
    let _ = std::fs::write(&file, text);
    parsed.ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Gerçek demo (AXT_DEMO): skorlar tutarlı, 10 oyuncu, kill akışı oyuncu toplamlarıyla aynı.
    #[test]
    fn parses_real_match_demo() {
        let Ok(path) = std::env::var("AXT_DEMO") else { return };
        let started = std::time::Instant::now();
        let m = parse(Path::new(&path)).unwrap();
        println!("{} {}-{} · {} raunt · {} oyuncu · {} kill · {:?}", m.map, m.t_score, m.ct_score, m.rounds, m.players.len(), m.kills.len(), started.elapsed());
        for p in &m.players {
            println!("  {:3} {:22} {:2}/{:2}/{:2} hs{:2} adr{:5.1} kast{:3} ok{} od{} tr{} multi{:?}", p.team, p.name, p.kills, p.deaths, p.assists, p.headshots, p.damage as f64 / m.rounds as f64, p.kast_rounds, p.opening_kills, p.opening_deaths, p.traded_deaths, p.multi_kills);
        }
        if let Ok(out) = std::env::var("AXT_DEMO_JSON") {
            let mut m = m.clone();
            m.me = m.me(&own_steam_ids()).map(|p| p.steam_id.clone()).unwrap_or_default();
            std::fs::write(out, serde_json::to_string(&m).unwrap()).unwrap();
        }
        assert_eq!(m.players.len(), 10);
        assert_eq!(m.rounds, m.t_score + m.ct_score);
        assert!(!m.map.is_empty());
        // Akıştaki rakip kill'leri oyuncunun resmi kill sayısıyla aynı olmalı.
        for p in &m.players {
            // Takımlar devre arasında yer değiştirir: kill anındaki takımlara bakılır.
            let feed = m.kills.iter().filter(|k| k.attacker_id == p.steam_id && !k.victim_team.is_empty() && k.attacker_team != k.victim_team).count() as u32;
            assert!((feed as i32 - p.kills as i32).abs() <= 1, "{}: akış {feed}, resmi {}", p.name, p.kills);
            assert!(p.kast_rounds <= m.rounds);
        }
    }
}
