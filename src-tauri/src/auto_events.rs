//! Otomatik klip olay kataloğu (Medal'ın "Auto Clipping" listesiyle aynı düzen).
//!
//! Her oyun için: algılama kaynağı (resmi API, eklenti, oyun günlüğü, replay, ekran algılama,
//! genel algılama) ve ayrı ayrı açılıp kapatılabilen olaylar. Olay kimlikleri `GameEvent::subkind`
//! alanına yazılır; `kind` genel türdür (kill, death, goal…) ve eski ayarlar onunla çalışır.
//!
//! Kural: oyun belleği okunmaz, oyuna kod enjekte edilmez. Yalnızca oyunun kendi sunduğu veriler
//! (GSI, Live Client, Stats API, yerel HUD API, günlük/replay dosyaları) ve kendi kayıt karelerimiz.

use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventDef {
    pub id: &'static str,
    pub label: &'static str,
    /// Genel tür: kill, death, assist, ace, clutch, goal, save, win, objective, highlight
    pub kind: &'static str,
    pub default_on: bool,
    /// Önerilen olay öncesi / sonrası süre (sn); 0 = genel ayar
    pub pre: u32,
    pub post: u32,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameDef {
    pub game: &'static str,
    #[serde(skip)]
    pub aliases: &'static [&'static str],
    /// api | plugin | log | replay | screen | generic
    pub source: &'static str,
    pub source_label: &'static str,
    pub note: &'static str,
    /// Arka arkaya öldürmeleri çoklu öldürme sayma penceresi (sn); 0 = oyun kendisi bildirir
    pub streak_window: u32,
    /// Kurulması gereken eklenti/ayar: "gsi" | "rl_stats" | "screen" | ""
    pub setup: &'static str,
    pub events: &'static [EventDef],
}

const fn ev(id: &'static str, label: &'static str, kind: &'static str, default_on: bool) -> EventDef {
    EventDef { id, label, kind, default_on, pre: 0, post: 0 }
}

const fn evt(id: &'static str, label: &'static str, kind: &'static str, default_on: bool, pre: u32, post: u32) -> EventDef {
    EventDef { id, label, kind, default_on, pre, post }
}

const SHOOTER: &[EventDef] = &[
    ev("kill", "Öldürme", "kill", true),
    ev("2k", "2K (çift öldürme)", "kill", true),
    ev("3k", "3K", "kill", true),
    ev("4k", "4K", "kill", true),
    evt("ace", "Ace / 5K", "ace", true, 20, 6),
    ev("death", "Ölüm", "death", false),
    ev("assist", "Asist", "assist", false),
    ev("win", "Galibiyet", "win", true),
];

pub const GAMES: &[GameDef] = &[
    GameDef {
        game: "Counter-Strike 2",
        aliases: &["cs2", "counter-strike"],
        source: "api",
        source_label: "Resmi API (Game State Integration)",
        note: "Oyun klasörüne GSI dosyası yazılır; oyun açıksa yeniden başlat.",
        streak_window: 0,
        setup: "gsi",
        events: &[
            ev("kill", "Öldürme", "kill", true),
            ev("2k", "2K", "kill", true),
            ev("3k", "3K", "kill", true),
            ev("4k", "4K", "kill", true),
            evt("ace", "Ace", "ace", true, 25, 6),
            ev("headshot", "Headshot", "kill", true),
            ev("knife", "Bıçak öldürme", "kill", true),
            ev("death", "Ölüm", "death", true),
            ev("assist", "Asist", "assist", true),
            evt("matchend", "Maç sonu (son raunt + skor ekranı)", "matchend", true, 12, 8),
        ],
    },
    GameDef {
        game: "Dota 2",
        aliases: &["dota2", "dota"],
        source: "api",
        source_label: "Resmi API (Game State Integration)",
        note: "Oyun klasörüne GSI dosyası yazılır; oyun açıksa yeniden başlat.",
        streak_window: 18,
        setup: "gsi",
        events: &[
            ev("kill", "Öldürme", "kill", true),
            ev("double_kill", "Double Kill", "kill", true),
            ev("triple_kill", "Triple Kill", "kill", true),
            ev("ultra_kill", "ULTRA KILL!", "kill", true),
            evt("rampage", "RAMPAGE!!!", "ace", true, 30, 6),
            ev("death", "Ölüm", "death", true),
            ev("assist", "Asist", "assist", true),
            ev("aegis_picked", "Aegis alındı", "objective", true),
        ],
    },
    GameDef {
        game: "League of Legends",
        aliases: &["lol", "league"],
        source: "api",
        source_label: "Resmi API (Live Client Data)",
        note: "Kurulum gerekmez; maç sırasında yerel istemci verisi okunur.",
        streak_window: 0,
        setup: "",
        events: &[
            ev("kill", "Rakip öldürme (Enemy Slain)", "kill", true),
            ev("double_kill", "Double Kill", "kill", true),
            ev("triple_kill", "Triple Kill", "kill", true),
            ev("quadra_kill", "Quadra Kill", "kill", true),
            evt("penta_kill", "Pentakill", "ace", true, 30, 6),
            ev("ace", "Ace", "ace", true),
            ev("baron_steal", "Baron çalma", "objective", true),
            ev("baron_kill", "Baron", "objective", true),
            ev("herald_steal", "Herald çalma", "objective", true),
            ev("herald_kill", "Herald", "objective", false),
            ev("dragon_steal", "Ejder çalma", "objective", true),
            ev("dragon_kill", "Ejder", "objective", false),
            ev("voidgrub_steal", "Voidgrub çalma", "objective", true),
            ev("voidgrub_kill", "Voidgrub", "objective", false),
            ev("turret", "Kule yıkma", "objective", false),
            ev("inhibitor", "İnhibitör yıkma", "objective", false),
            ev("death", "Ölüm (Player Slain)", "death", true),
            ev("assist", "Asist", "assist", true),
        ],
    },
    GameDef {
        game: "Rocket League",
        aliases: &["rocketleague"],
        source: "plugin",
        source_label: "Resmi Stats API (eklenti gerekli)",
        note: "DefaultStatsAPI.ini ayarı yazılır; oyunu yeniden başlat.",
        streak_window: 0,
        setup: "rl_stats",
        events: &[
            ev("goal", "Gol", "goal", true),
            ev("overtime_goal", "Uzatma golü", "goal", true),
            ev("long_goal", "Uzak gol", "goal", true),
            ev("aerial_goal", "Hava golü", "goal", true),
            ev("bicycle_goal", "Rövaşata gol", "goal", true),
            ev("backwards_goal", "Ters gol", "goal", true),
            ev("turtle_goal", "Kaplumbağa gol", "goal", true),
            ev("hoops_swish_goal", "Hoops swish gol", "goal", true),
            ev("own_goal", "Kendi kalesine", "goal", false),
            ev("pool_shot", "Pool shot", "goal", true),
            ev("save", "Kurtarış", "save", true),
            ev("epic_save", "Muhteşem kurtarış", "save", true),
            ev("high_five", "High five", "assist", false),
            ev("low_five", "Low five", "assist", false),
            ev("demolish", "Demo", "kill", true),
            ev("demolished", "Parçalanma (demo yeme)", "death", true),
            ev("assist", "Asist", "assist", true),
        ],
    },
    GameDef {
        game: "PUBG: BATTLEGROUNDS",
        aliases: &["pubg", "tslgame"],
        source: "replay",
        source_label: "Maç replay dosyası + ekran algılama",
        note: "Oyun ayarlarında Replay açık olmalı. Canlı öldürme, asist, düşürülme ve ölüm ekrandan, maç sonunda yıkıp takımının bitirdiği anlar replay'den asist olur. Dereceli maçta oyun replay bilgisini boş yazar; yalnızca ekran algılama çalışır.",
        streak_window: 12,
        setup: "",
        events: &[
            ev("kill", "Öldürme", "kill", true),
            ev("knock", "Rakibi düşürme (Groggy)", "kill", true),
            ev("assist", "Asist", "assist", true),
            ev("down", "Düşürülme", "death", false),
            ev("death", "Ölüm", "death", false),
            evt("chicken_dinner", "Chicken Dinner", "win", true, 20, 8),
        ],
    },
    GameDef {
        game: "VALORANT",
        aliases: &["valorant"],
        source: "screen",
        source_label: "Ekran algılama (öldürme bildirimi)",
        note: "Riot canlı olay API'si sunmuyor; öldürme bildirimi bir kez öğretilir (Ekran tetikleyicileri).",
        streak_window: 25,
        setup: "screen",
        events: &[
            ev("kill", "Öldürme", "kill", true),
            ev("2k", "2K", "kill", true),
            ev("3k", "3K", "kill", true),
            ev("4k", "4K", "kill", true),
            evt("ace", "Ace", "ace", true, 25, 6),
            ev("knife_kill", "Bıçak öldürme", "kill", true),
            ev("death", "Ölüm", "death", false),
            ev("assist", "Asist", "assist", false),
        ],
    },
    GameDef {
        game: "Fortnite",
        aliases: &["fortniteclient"],
        source: "screen",
        source_label: "Ekran algılama (eleme bildirimi)",
        note: "Eleme ve Victory Royale bildirimi bir kez öğretilir. Mesafe atışları için replay ayrıştırma planlı.",
        streak_window: 10,
        setup: "screen",
        events: &[
            ev("kill", "Rakip eleme", "kill", true),
            ev("2k", "Double kill", "kill", true),
            ev("3k", "Multi kill", "kill", true),
            ev("death", "Elendin", "death", false),
            ev("assist", "Asist", "assist", false),
            evt("victory_royale", "Victory Royale", "win", true, 20, 8),
        ],
    },
    GameDef {
        game: "EA SPORTS FC 26",
        aliases: &["fc26", "ea sports fc", "fc 25", "ea sports fc 25", "fc online"],
        source: "screen",
        source_label: "Ekran algılama (GOL bildirimi)",
        note: "Gol ve kurtarış bildirimi bir kez öğretilir.",
        streak_window: 0,
        setup: "screen",
        events: &[
            evt("goal", "Gol", "goal", true, 15, 8),
            ev("goal_opponent", "Rakip golü", "goal", false),
            ev("save", "Kurtarış", "save", false),
            ev("pack_opening", "Paket açma", "highlight", false),
        ],
    },
    GameDef {
        game: "War Thunder",
        aliases: &["aces"],
        source: "api",
        source_label: "Yerel oyun API'si (127.0.0.1:8111)",
        note: "Oyunun kendi HUD mesajları okunur; oyun dili İngilizce olmalı. Ayarlardan oyun içi kullanıcı adını gir.",
        streak_window: 15,
        setup: "warthunder",
        events: &[
            ev("plane_kill", "Uçak düşürme", "kill", true),
            ev("tank_kill", "Tank imha", "kill", true),
            ev("ship_kill", "Gemi imha", "kill", true),
            ev("crash", "Kaza", "death", false),
            ev("death", "Ölüm", "death", false),
        ],
    },
    GameDef {
        game: "Minecraft",
        aliases: &["javaw", "minecraft launcher"],
        source: "log",
        source_label: "Oyun günlüğü (logs/latest.log)",
        note: "Ölüm/öldürme mesajları ve başarımlar günlük dosyasından okunur (Java sürümü, oyun dili İngilizce olmalı).",
        streak_window: 0,
        setup: "",
        events: &[
            ev("kill", "Oyuncu öldürme", "kill", true),
            ev("death", "Ölüm", "death", true),
            ev("advancement", "Başarım", "objective", true),
            ev("challenge", "Görev (challenge)", "objective", true),
        ],
    },
    GameDef {
        game: "Rematch",
        aliases: &[],
        source: "screen",
        source_label: "Ekran algılama",
        note: "Gol bildirimi bir kez öğretilir.",
        streak_window: 0,
        setup: "screen",
        events: &[evt("goal", "Gol", "goal", true, 15, 6)],
    },
    GameDef {
        game: "R.E.P.O.",
        aliases: &["repo"],
        source: "screen",
        source_label: "Ekran algılama",
        note: "Ölüm ekranı bir kez öğretilir.",
        streak_window: 0,
        setup: "screen",
        events: &[ev("death", "Ölüm", "death", true), ev("item_break", "Eşya kırma", "highlight", false)],
    },
    GameDef {
        game: "RuneScape: Dragonwilds",
        aliases: &["dragonwilds"],
        source: "screen",
        source_label: "Ekran algılama",
        note: "Ölüm ekranı bir kez öğretilir.",
        streak_window: 0,
        setup: "screen",
        events: &[ev("death", "Oyuncu öldü", "death", true)],
    },
    GameDef {
        game: "YAPYAP",
        aliases: &[],
        source: "screen",
        source_label: "Ekran algılama",
        note: "Ölüm ekranı bir kez öğretilir.",
        streak_window: 0,
        setup: "screen",
        events: &[ev("death", "Ölüm", "death", true)],
    },
    GameDef { game: "Apex Legends", aliases: &["r5apex"], source: "screen", source_label: "Ekran algılama", note: "Öldürme bildirimi bir kez öğretilir.", streak_window: 12, setup: "screen", events: SHOOTER },
    GameDef { game: "Overwatch 2", aliases: &["overwatch"], source: "screen", source_label: "Ekran algılama", note: "Eleme bildirimi bir kez öğretilir.", streak_window: 10, setup: "screen", events: SHOOTER },
    GameDef { game: "Rainbow Six Siege", aliases: &["rainbowsix", "r6"], source: "screen", source_label: "Ekran algılama", note: "Öldürme bildirimi bir kez öğretilir.", streak_window: 30, setup: "screen", events: SHOOTER },
    GameDef { game: "Battlefield 6", aliases: &["bf6"], source: "screen", source_label: "Ekran algılama", note: "Öldürme bildirimi bir kez öğretilir.", streak_window: 10, setup: "screen", events: SHOOTER },
    GameDef { game: "Marvel Rivals", aliases: &["marvelrivals"], source: "screen", source_label: "Ekran algılama", note: "Eleme bildirimi bir kez öğretilir.", streak_window: 10, setup: "screen", events: SHOOTER },
    GameDef { game: "THE FINALS", aliases: &["discovery"], source: "screen", source_label: "Ekran algılama", note: "Eleme bildirimi bir kez öğretilir.", streak_window: 10, setup: "screen", events: SHOOTER },
    GameDef { game: "Call of Duty", aliases: &["cod"], source: "screen", source_label: "Ekran algılama", note: "Öldürme bildirimi bir kez öğretilir.", streak_window: 8, setup: "screen", events: SHOOTER },
    GameDef { game: "Deadlock", aliases: &[], source: "screen", source_label: "Ekran algılama", note: "Öldürme bildirimi bir kez öğretilir.", streak_window: 12, setup: "screen", events: SHOOTER },
    GameDef { game: "Delta Force", aliases: &["deltaforce"], source: "screen", source_label: "Ekran algılama", note: "Öldürme bildirimi bir kez öğretilir.", streak_window: 10, setup: "screen", events: SHOOTER },
    GameDef {
        game: "GTA V",
        aliases: &["gta5", "fivem"],
        source: "generic",
        source_label: "Genel algılama",
        note: "FiveM sunucu olayları yalnızca Medal'ın sunucu eklentisiyle gelir; burada ses/ekran vurguları ve öğretilen ekran tetikleyicileri çalışır.",
        streak_window: 0,
        setup: "screen",
        events: &[ev("kill", "Öldürme", "kill", true), ev("death", "Ölüm (WASTED)", "death", false), ev("highlight", "Olası an (ses vurgusu)", "highlight", true)],
    },
    GameDef {
        game: "Roblox",
        aliases: &["robloxplayerbeta"],
        source: "generic",
        source_label: "Genel algılama",
        note: "Deneyim olayları yalnızca geliştiricinin eklediği SDK ile gelir; burada ses vurguları ve ekran tetikleyicileri çalışır.",
        streak_window: 0,
        setup: "screen",
        events: GENERIC,
    },
];

/// Katalogda kendi olayları olmayan oyunların olayları; öğretilen ekran tetikleyicisinden gelir.
pub const GENERIC: &[EventDef] = &[
    ev("kill", "Öldürme", "kill", true),
    ev("death", "Ölüm", "death", false),
    ev("assist", "Asist", "assist", false),
    ev("win", "Galibiyet", "win", true),
    ev("highlight", "Olası an (ses vurgusu / bağırma)", "highlight", true),
];

fn norm(s: &str) -> String {
    s.to_lowercase().replace(['-', '_', ':', '.', ' '], "")
}

pub fn game(name: &str) -> Option<&'static GameDef> {
    if name.trim().is_empty() {
        return None;
    }
    let n = norm(name);
    GAMES.iter().find(|g| norm(g.game) == n || g.aliases.iter().any(|a| norm(a) == n))
        .or_else(|| GAMES.iter().find(|g| n.starts_with(&norm(g.game)) || norm(g.game).starts_with(&n) && n.len() >= 4))
}

/// Tetikleyicinin genel türü; olayı katalog kimliği olabilir (victory_royale, knife_kill…).
pub fn kind<'a>(game: &str, id: &'a str) -> &'a str {
    event(game, id).map_or(id, |e| e.kind)
}

/// Bekleme süresi dolmadan yeniden çıkan bildirim yeni olay mı? Ölüm ve maç sonu saniyeler içinde tekrarlanamaz.
pub fn repeats(kind: &str) -> bool {
    !matches!(kind, "death" | "ace" | "win" | "matchend")
}

pub fn event(game_name: &str, id: &str) -> Option<&'static EventDef> {
    if game_name.trim().is_empty() {
        return None;
    }
    game(game_name).map_or(GENERIC, |g| g.events).iter().find(|e| e.id == id)
}

/// Oyunun kataloğunda bu kimlik tanımlı mı?
pub fn known(game_name: &str, id: &str) -> bool {
    event(game_name, id).is_some()
}

/// Arka arkaya öldürme sayısından olay kimliği (oyunun kataloğunda varsa).
pub fn streak_id(game_name: &str, count: u32) -> Option<&'static str> {
    let g = game(game_name)?;
    // Oyunda o sayı için olay yoksa bir alttakine düşer (Fortnite'ta 4 eleme = "Multi kill").
    for c in (2..=count.min(5)).rev() {
        let candidates: &[&str] = match c {
            2 => &["2k", "double_kill"],
            3 => &["3k", "triple_kill"],
            4 => &["4k", "ultra_kill", "quadra_kill"],
            _ => &["ace", "rampage", "penta_kill"],
        };
        if let Some(id) = candidates.iter().copied().find(|id| g.events.iter().any(|e| e.id == *id)) {
            return Some(id);
        }
    }
    None
}

/// Ayarlar ekranı için katalog (JSON): kendi olayları olanlar, ardından tanınan (`names`) öteki oyunlar.
pub fn catalog_json(names: &[String]) -> serde_json::Value {
    let mut games: Vec<serde_json::Value> = GAMES.iter().map(|g| serde_json::json!(g)).collect();
    let mut seen: std::collections::HashSet<String> = GAMES.iter().map(|g| g.game.to_lowercase()).collect();
    for name in names.iter().filter(|n| !n.trim().is_empty()) {
        if !seen.insert(name.to_lowercase()) {
            continue;
        }
        let mut entry = serde_json::json!(game(name).unwrap_or(&GameDef {
            game: "",
            aliases: &[],
            source: "generic",
            source_label: "Genel algılama",
            note: "Resmi verisi yok. Bildirimi bir kez öğretince öldürme, ölüm, asist ve galibiyet kendiliğinden kaydedilir; ses vurguları öğretmeden çalışır.",
            streak_window: 0,
            setup: "screen",
            events: GENERIC,
        }));
        entry["game"] = name.as_str().into();
        games.push(entry);
    }
    serde_json::json!({ "games": games, "generic": GENERIC })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_games_by_name_and_alias() {
        assert_eq!(game("Counter-Strike 2").unwrap().game, "Counter-Strike 2");
        assert_eq!(game("cs2").unwrap().game, "Counter-Strike 2");
        assert_eq!(game("PUBG: BATTLEGROUNDS").unwrap().source, "replay");
        assert_eq!(game("EA SPORTS FC 25").unwrap().game, "EA SPORTS FC 26");
        assert!(game("Elden Ring").is_none());
        assert!(game("").is_none());
    }

    #[test]
    fn every_known_game_can_be_taught() {
        let list = catalog_json(&["Palworld".into(), "palworld".into(), "EA SPORTS FC 25".into(), "VALORANT".into(), "Kendi Oyunum".into()]);
        let games = list["games"].as_array().unwrap();
        let find = |name: &str| games.iter().filter(|g| g["game"] == name).collect::<Vec<_>>();
        for name in ["Palworld", "Kendi Oyunum"] {
            assert_eq!(find(name).len(), 1, "{name}");
            assert_eq!((&find(name)[0]["source"], &find(name)[0]["setup"]), (&"generic".into(), &"screen".into()));
        }
        assert_eq!((games.len(), find("VALORANT").len(), find("palworld").len()), (GAMES.len() + 3, 1, 0));
        assert_eq!(find("EA SPORTS FC 25")[0]["events"], find("EA SPORTS FC 26")[0]["events"], "katalogdaki oyunun başka adı");
        for g in games {
            assert!(g["events"].as_array().unwrap().iter().any(|e| e["kind"] != "highlight"), "{} için öğretilecek olay yok", g["game"]);
        }
        for id in ["kill", "death", "assist", "win"] {
            assert!(known("Palworld", id), "{id}");
        }
        assert!(!known("VALORANT", "chicken_dinner") && !known("Palworld", "3k"));
    }

    #[test]
    fn ids_are_unique_per_game() {
        for g in GAMES {
            let mut ids: Vec<&str> = g.events.iter().map(|e| e.id).collect();
            ids.sort();
            let before = ids.len();
            ids.dedup();
            assert_eq!(before, ids.len(), "{} içinde yinelenen olay", g.game);
        }
    }

    #[test]
    fn every_taught_shooter_offers_assist() {
        let missing: Vec<&str> = GAMES
            .iter()
            .filter(|g| g.source == "screen" && g.events.iter().any(|e| e.id == "kill") && !g.events.iter().any(|e| e.id == "assist"))
            .map(|g| g.game)
            .collect();
        assert!(missing.is_empty(), "asist seçilemiyor: {missing:?}");
    }

    #[test]
    fn streaks_map_to_game_specific_ids() {
        assert_eq!(streak_id("VALORANT", 3), Some("3k"));
        assert_eq!(streak_id("Dota 2", 2), Some("double_kill"));
        assert_eq!(streak_id("Dota 2", 5), Some("rampage"));
        assert_eq!(streak_id("Fortnite", 4), Some("3k"));
        assert_eq!(streak_id("Minecraft", 3), None);
        assert_eq!(streak_id("VALORANT", 1), None);
    }
}
