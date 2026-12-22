//! PUBG maç sonu analizi (Medal'in PUBG yöntemi): oyun her maçın sonunda kendi replay klasörünü
//! yazar (%LOCALAPPDATA%\TslGame\Saved\Demos\<maç>). Klasördeki olay listesi (öldürme, yere yıkma),
//! maç başlangıç saati ve maç sonu özeti (sıralama) okunur; kendi olayların gerçek saatleri bulunur
//! ve maç boyunca tutulan kayıttan klipler kesilir. Oyun belleğine/sürecine dokunulmaz, yalnızca oyunun
//! diske yazdığı dosyalar okunur.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::Value;

/// Steam64 = bu taban + hesap kimliği (userdata klasör adı).
const STEAM64_BASE: u64 = 76_561_197_960_265_728;
/// Bu kadar yakın olaylar tek klipte birleşir.
const GROUP_GAP: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, PartialEq)]
pub struct ReplayEvent {
    pub at: SystemTime,
    pub kind: &'static str,
}

#[derive(Debug, Clone)]
pub struct ReplayMatch {
    pub dir: PathBuf,
    pub start: SystemTime,
    pub end: SystemTime,
    pub mode: String,
    pub events: Vec<ReplayEvent>,
}

/// Birleştirilmiş klip: olaylar ve başlık.
#[derive(Debug, Clone, PartialEq)]
pub struct ReplayClip {
    pub first: SystemTime,
    pub last: SystemTime,
    pub kind: &'static str,
    pub title: String,
    pub kinds: Vec<&'static str>,
}

pub fn demos_dir() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|base| PathBuf::from(base).join("TslGame").join("Saved").join("Demos"))
}

/// Bu bilgisayardaki Steam hesaplarının Steam64 kimlikleri.
pub fn own_steam_ids() -> Vec<String> {
    crate::people::own_account_ids().into_iter().map(|id| (STEAM64_BASE + id as u64).to_string()).collect()
}

/// `after` anından sonra tamamlanmış (PUBG.final yazılmış) maç klasörleri, eskiden yeniye.
pub fn finished_since(after: SystemTime) -> Vec<PathBuf> {
    let Some(root) = demos_dir() else { return Vec::new() };
    let mut found: Vec<(SystemTime, PathBuf)> = std::fs::read_dir(root)
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|entry| {
                    let dir = entry.path();
                    let done = std::fs::metadata(dir.join("PUBG.final")).and_then(|m| m.modified()).ok()?;
                    (done > after).then_some((done, dir))
                })
                .collect()
        })
        .unwrap_or_default();
    found.sort();
    found.into_iter().map(|(_, dir)| dir).collect()
}

/// Dosya: 4 bayt uzunluk + JSON. Bazı dosyalarda her bayt 1 eksik yazılmış (basit gizleme).
fn read_json(path: &Path) -> Option<Value> {
    let bytes = std::fs::read(path).ok()?;
    let body = if bytes.len() > 4 { &bytes[4..] } else { &bytes[..] };
    let start = body.iter().position(|&b| b == b'{' || b == b'z')?;
    let body = &body[start..];
    let parse = |raw: &[u8]| -> Option<Value> {
        let text = String::from_utf8_lossy(raw);
        let mut stream = serde_json::Deserializer::from_str(&text).into_iter::<Value>();
        stream.next()?.ok()
    };
    if body[0] == b'{' {
        parse(body)
    } else {
        let shifted: Vec<u8> = body.iter().map(|b| b.wrapping_add(1)).collect();
        parse(&shifted)
    }
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

/// Bir maç klasörünü okur; `own` bu bilgisayardaki Steam64 kimlikleri.
pub fn parse(dir: &Path, own: &[String]) -> Result<ReplayMatch, String> {
    let info = read_json(&dir.join("PUBG.replayinfo")).ok_or("Replay bilgisi okunamadı.")?;
    let start_ms = info.get("Timestamp").and_then(Value::as_u64).ok_or("Maç başlangıç saati yok.")?;
    let length_ms = info.get("LengthInMS").and_then(Value::as_u64).unwrap_or(0);
    let start = UNIX_EPOCH + Duration::from_millis(start_ms);
    let mut rows: Vec<(u64, &'static str, Value)> = Vec::new();
    let mut summary: Option<(u64, Value)> = None;
    for entry in std::fs::read_dir(dir.join("events")).map_err(|e| e.to_string())?.flatten() {
        let Some(event) = read_json(&entry.path()) else { continue };
        let group = text(&event, "group");
        let id = text(&event, "id");
        let time = event.get("time1").and_then(Value::as_u64).unwrap_or(0);
        if id.is_empty() {
            continue;
        }
        match group {
            "kill" | "DBNO" => {
                let Some(data) = read_json(&dir.join("data").join(id)) else { continue };
                rows.push((time, if group == "kill" { "kill" } else { "DBNO" }, data));
            }
            // Maç sonu özeti: en son yazılan (en büyük gerçek zamanlı) kayıt sıralamayı içerir.
            "ReplaySummary" if time > 0 && time < 86_400_000 => {
                if let Some(data) = read_json(&dir.join("data").join(id)) {
                    if summary.as_ref().map_or(true, |(t, _)| time > *t) {
                        summary = Some((time, data));
                    }
                }
            }
            _ => {}
        }
    }
    // "Ben" kaydedendir: bu bilgisayarda hesabı olan takım arkadaşı da maçta olabilir. Kimliği Steam64 ise
    // bizden biri olmalı (başkasının kaydı değil); Epic/Kakao hesabı ancak buradan öğrenilir.
    let me: Vec<String> = match summary.as_ref().map_or("", |(_, data)| text(data, "recordUserId")) {
        "" => own.to_vec(),
        id if id.starts_with("7656") && !own.is_empty() && !own.iter().any(|o| o == id) => Vec::new(),
        id => vec![id.to_string()],
    };
    let mine = |id: &str| !id.is_empty() && me.iter().any(|m| m == id);
    // Özet yalnızca kendi takımını listeler.
    let players = summary.as_ref().and_then(|(_, data)| data.get("playerStateSummaries")).and_then(Value::as_array);
    let mut combat: Vec<Combat> = rows
        .iter()
        .map(|(time, group, data)| {
            let (killer, victim) = (text(data, "instigatorNetId"), text(data, "victimNetId"));
            Combat {
                at: start + Duration::from_millis(*time),
                group,
                mine_killer: mine(killer) && !mine(victim),
                mine_victim: mine(victim),
                team_killer: players.map_or(true, |list| list.iter().any(|p| text(p, "uniqueId") == killer)),
                victim: victim.to_string(),
            }
        })
        .collect();
    if let Some((time, _)) = summary {
        let won = players.is_some_and(|list| list.iter().any(|p| mine(text(p, "uniqueId")) && p.get("ranking").and_then(Value::as_u64) == Some(1)));
        if won {
            // Galibiyet anı: maçın bittiği an (takım arkadaşın kazandırdıysa onu izliyorsundur).
            combat.push(Combat {
                at: start + Duration::from_millis(time),
                group: "win",
                mine_killer: false,
                mine_victim: false,
                team_killer: false,
                victim: String::new(),
            });
        }
    }
    let mut events = classify_combat(&combat);
    events.sort_by_key(|e| e.at);
    Ok(ReplayMatch {
        dir: dir.to_path_buf(),
        start,
        end: start + Duration::from_millis(length_ms),
        mode: info.get("Mode").and_then(Value::as_str).unwrap_or("").to_string(),
        events,
    })
}

/// Replay satırı: kim yıktı / kim bitirdi. Asist, ayrı bir alan olarak yazılmaz.
struct Combat {
    at: SystemTime,
    group: &'static str,
    mine_killer: bool,
    mine_victim: bool,
    /// Yapan bizim takımdan mı? Takım bilinmiyorsa doğru sayılır.
    team_killer: bool,
    victim: String,
}

/// Kanama süresi. Bu pencerede takım arkadaşının bitirdiği yıkma asisttir.
const FINISH_WINDOW: Duration = Duration::from_secs(120);

/// Kendi bitirmen öldürme, takım arkadaşının bitirdiği yıkman asist olur.
/// Hasar asisti replay dosyasında yok; yalnızca yıkıp bitirmeme ayrılır.
fn classify_combat(rows: &[Combat]) -> Vec<ReplayEvent> {
    let finish_of = |index: usize, victim: &str, at: SystemTime| {
        rows.iter().skip(index + 1).find(|row| {
            row.group == "kill"
                && !victim.is_empty()
                && row.victim == victim
                && row.at.duration_since(at).unwrap_or(Duration::MAX) <= FINISH_WINDOW
        })
    };
    let mut out = Vec::new();
    for (index, row) in rows.iter().enumerate() {
        let kind = match row.group {
            "win" => "win",
            "kill" if row.mine_killer => "kill",
            "kill" if row.mine_victim => "death",
            "DBNO" if row.mine_victim => "down",
            "DBNO" if row.mine_killer => match finish_of(index, &row.victim, row.at) {
                Some(finish) if !finish.mine_killer && finish.team_killer => "assist",
                _ => "knock",
            },
            _ => continue,
        };
        // Asist bildirimi bitirme anında çıkar; klip o ana otursun.
        let at = if kind == "assist" { finish_of(index, &row.victim, row.at).map(|f| f.at).unwrap_or(row.at) } else { row.at };
        out.push(ReplayEvent { at, kind });
    }
    out
}

/// Replay olayının katalogdaki kimliği (`auto_events`).
pub fn event_id(kind: &str) -> &str {
    if kind == "win" { "chicken_dinner" } else { kind }
}

fn rank(kind: &str) -> u8 {
    match kind {
        "win" => 6,
        "kill" => 4,
        "assist" => 3,
        "knock" => 3,
        "death" => 2,
        "down" => 1,
        _ => 0,
    }
}

fn title(kinds: &[&'static str]) -> (&'static str, String) {
    let kills = kinds.iter().filter(|k| **k == "kill").count();
    let best = kinds.iter().copied().max_by_key(|k| rank(k)).unwrap_or("kill");
    let text = if best == "win" {
        "PUBG Chicken Dinner".to_string()
    } else if kills >= 2 {
        match kills {
            2 => "PUBG çift öldürme".to_string(),
            3 => "PUBG üçlü öldürme".to_string(),
            n => format!("PUBG {n} öldürme serisi"),
        }
    } else {
        match best {
            "kill" => "PUBG öldürme",
            "assist" => "PUBG asist",
            "knock" => "PUBG yere yıkma",
            "death" => "PUBG ölüm",
            _ => "PUBG yere düştün",
        }
        .to_string()
    };
    (best, text)
}

/// Yakın olayları birleştirir (Medal gibi art arda öldürmeler tek klip).
pub fn group(events: &[ReplayEvent], enabled: impl Fn(&str) -> bool) -> Vec<ReplayClip> {
    let mut out: Vec<ReplayClip> = Vec::new();
    for event in events.iter().filter(|e| enabled(e.kind)) {
        match out.last_mut() {
            Some(clip) if event.at.duration_since(clip.last).unwrap_or_default() <= GROUP_GAP => {
                clip.last = event.at;
                clip.kinds.push(event.kind);
            }
            _ => out.push(ReplayClip { first: event.at, last: event.at, kind: event.kind, title: String::new(), kinds: vec![event.kind] }),
        }
    }
    for clip in &mut out {
        let (kind, text) = title(&clip.kinds);
        clip.kind = kind;
        clip.title = text;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(s: u64) -> SystemTime {
        UNIX_EPOCH + Duration::from_secs(1_000 + s)
    }

    #[test]
    fn win_follows_the_chicken_dinner_switch() {
        const GAME: &str = "PUBG: BATTLEGROUNDS";
        let mut settings = crate::models::UserSettings::default();
        settings.game_profiles = vec![crate::models::GameProfile { game: GAME.into(), events: vec!["chicken_dinner".into()], ..Default::default() }];
        let on = |kind: &str| settings.event_enabled_sub(GAME, kind, event_id(kind));
        assert!(on("win"));
        assert!(!on("kill"));
        for kind in ["win", "kill", "death", "down", "knock", "assist"] {
            assert!(crate::auto_events::known(GAME, event_id(kind)), "{kind} katalogda yok");
        }
    }

    #[test]
    fn groups_close_events_and_names_them() {
        let events = vec![
            ReplayEvent { at: at(0), kind: "knock" },
            ReplayEvent { at: at(4), kind: "kill" },
            ReplayEvent { at: at(9), kind: "kill" },
            ReplayEvent { at: at(60), kind: "down" },
            ReplayEvent { at: at(75), kind: "death" },
        ];
        let clips = group(&events, |_| true);
        assert_eq!(clips.len(), 3);
        assert_eq!(clips[0].title, "PUBG çift öldürme");
        assert_eq!(clips[0].kind, "kill");
        assert_eq!((clips[0].first, clips[0].last), (at(0), at(9)));
        assert_eq!(clips[1].title, "PUBG yere düştün");
        assert_eq!(clips[2].title, "PUBG ölüm");
        // Kapalı olaylar atlanır.
        let only_kills = group(&events, |k| k == "kill");
        assert_eq!(only_kills.len(), 1);
        assert_eq!(only_kills[0].first, at(4));
    }

    fn hit(second: u64, group: &'static str, mine_killer: bool, victim: &str) -> Combat {
        Combat { at: at(second), group, mine_killer, mine_victim: false, team_killer: true, victim: victim.into() }
    }

    #[test]
    fn teammate_finish_is_assist_own_finish_stays_kill() {
        let rows = vec![
            hit(0, "DBNO", true, "a"),
            hit(8, "kill", false, "a"),
            hit(30, "DBNO", true, "b"),
            hit(34, "kill", true, "b"),
            hit(90, "kill", true, "c"),
            Combat { at: at(100), group: "DBNO", mine_killer: false, mine_victim: true, team_killer: false, victim: "me".into() },
            Combat { at: at(110), group: "kill", mine_killer: false, mine_victim: true, team_killer: false, victim: "me".into() },
        ];
        let kinds: Vec<_> = classify_combat(&rows).into_iter().map(|e| (e.kind, e.at)).collect();
        assert_eq!(
            kinds,
            vec![
                ("assist", at(8)),
                ("knock", at(30)),
                ("kill", at(34)),
                ("kill", at(90)),
                ("down", at(100)),
                ("death", at(110)),
            ]
        );
    }

    /// Gerçek dosya düzeni: takım arkadaşının hesabı da bu bilgisayarda olabilir, "ben" yalnızca kaydedendir.
    #[test]
    fn only_the_recorder_is_me() {
        let (me, mate, foe) = ("76561198000000001", "76561198000000002", "76561198000000009");
        let build = |recorder: &str| {
            let dir = std::env::temp_dir().join(format!("axt-pubg-{}", uuid::Uuid::new_v4()));
            for sub in ["events", "data"] {
                std::fs::create_dir_all(dir.join(sub)).unwrap();
            }
            let write = |path: PathBuf, value: Value| std::fs::write(path, format!("0000{value}")).unwrap();
            write(dir.join("PUBG.replayinfo"), serde_json::json!({ "Timestamp": 1_000_000, "LengthInMS": 900_000, "Mode": "duo-fpp" }));
            let add = |id: &str, group: &str, time: u64, data: Value| {
                write(dir.join("events").join(id), serde_json::json!({ "id": id, "group": group, "time1": time }));
                write(dir.join("data").join(id), data);
            };
            let hit = |by: &str, victim: &str| serde_json::json!({ "instigatorNetId": by, "victimNetId": victim });
            add("k1", "kill", 10_000, hit(mate, "r1"));
            add("k2", "kill", 20_000, hit(recorder, "r2"));
            add("d3", "DBNO", 30_000, hit(recorder, "r3"));
            add("k3", "kill", 35_000, hit(mate, "r3"));
            add("d4", "DBNO", 40_000, hit(recorder, "r4"));
            add("k4", "kill", 45_000, hit(foe, "r4"));
            add("k5", "kill", 50_000, hit(foe, mate));
            add("k6", "kill", 60_000, hit(foe, recorder));
            add("s1", "ReplaySummary", 70_000, serde_json::json!({ "recordUserId": recorder, "playerStateSummaries": [
                { "uniqueId": recorder, "teamNumber": 3, "ranking": 5 }, { "uniqueId": mate, "teamNumber": 3, "ranking": 5 } ] }));
            dir
        };
        let kinds = |dir: &Path, own: &[&str]| {
            let own: Vec<String> = own.iter().map(|s| s.to_string()).collect();
            parse(dir, &own).unwrap().events.iter().map(|e| e.kind).collect::<Vec<_>>()
        };
        let dir = build(me);
        let expected = ["kill", "assist", "knock", "death"];
        // Olay sırası: öldürme 20 sn, asist bitirme anında 35 sn, düşmanın bitirdiği yıkma 40 sn, ölüm 60 sn.
        assert_eq!(kinds(&dir, &[me, mate]), expected, "takım arkadaşının öldürmesi ve ölümü bizim değil");
        assert_eq!(kinds(&dir, &["76561198000000077"]), [""; 0], "başkasının kaydı");
        let _ = std::fs::remove_dir_all(&dir);
        // Epic/Kakao: Steam hesabı yok, kimlik kaydedenden öğrenilir.
        let epic = build("account.0123456789abcdef");
        assert_eq!(kinds(&epic, &[]), expected);
        let _ = std::fs::remove_dir_all(&epic);
    }

    #[test]
    fn decodes_shifted_json() {
        let dir = std::env::temp_dir().join("axt_pubg_json");
        std::fs::create_dir_all(&dir).unwrap();
        let plain = br#"{"ranking":1}"#;
        let mut shifted = vec![0u8; 4];
        shifted.extend(plain.iter().map(|b| b.wrapping_sub(1)));
        std::fs::write(dir.join("s"), &shifted).unwrap();
        let mut normal = vec![0u8; 4];
        normal.extend_from_slice(plain);
        std::fs::write(dir.join("n"), &normal).unwrap();
        assert_eq!(read_json(&dir.join("s")).unwrap()["ranking"], 1);
        assert_eq!(read_json(&dir.join("n")).unwrap()["ranking"], 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Bu bilgisayardaki gerçek PUBG replay'leri: AXT_PROBE=pubg
    #[test]
    fn local_replays() {
        if std::env::var("AXT_PROBE").as_deref() != Ok("pubg") {
            return;
        }
        let me = own_steam_ids();
        println!("steam kimliği sayısı: {}", me.len());
        for dir in finished_since(UNIX_EPOCH) {
            match parse(&dir, &me) {
                Ok(m) => {
                    let kinds: Vec<&str> = m.events.iter().map(|e| e.kind).collect();
                    let clips = group(&m.events, |_| true);
                    let end = m.end.duration_since(UNIX_EPOCH).unwrap().as_secs();
                    println!("{} · bitiş {end} · olaylar {:?} · klipler {:?}", m.mode, kinds, clips.iter().map(|c| c.title.as_str()).collect::<Vec<_>>());
                }
                Err(e) => println!("{}: {e}", dir.display()),
            }
        }
    }
}
