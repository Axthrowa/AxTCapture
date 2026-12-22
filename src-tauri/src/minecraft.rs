//! Minecraft (Java): oyunun kendi günlük dosyası (`logs/latest.log`) izlenir.
//! Ölüm/öldürme mesajları, başarımlar ve görevler satır satır okunur. Oyun belleğine dokunulmaz.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use crate::telemetry::GameEvent;

pub const GAME: &str = "Minecraft";

fn name_cell() -> &'static Mutex<String> {
    static NAME: OnceLock<Mutex<String>> = OnceLock::new();
    NAME.get_or_init(|| Mutex::new(String::new()))
}

/// Ayarlardaki kullanıcı adı (boşsa günlükteki "Setting user:" satırından öğrenilir).
pub fn set_name(name: &str) {
    let name = name.trim();
    if !name.is_empty() {
        *name_cell().lock().unwrap_or_else(|e| e.into_inner()) = name.to_string();
    }
}

/// Minecraft'ın ölüm mesajlarında geçen kalıplar (ölen oyuncu adından sonra gelir).
const DEATH: &[&str] = &[
    " was slain by", " was shot by", " was killed", " was blown up by", " blew up", " was fireballed by",
    " was pummeled by", " was impaled by", " was squashed by", " was skewered by", " was stung to death",
    " was struck by lightning", " was poked to death", " was pricked to death", " was obliterated by",
    " drowned", " died", " fell ", " hit the ground too hard", " burned to death", " went up in flames",
    " walked into fire", " tried to swim in lava", " suffocated", " starved to death", " froze to death",
    " withered away", " experienced kinetic energy", " didn't want to live", " went off with a bang",
    " was frozen to death", " left the confines of this world",
];

/// Öldürenin adının geçtiği kalıplar ("X was slain by Ben").
const BY: &[&str] = &[" was slain by ", " was shot by ", " was killed by ", " was blown up by ", " was fireballed by ", " was impaled by ", " was pummeled by "];

#[derive(Debug, PartialEq)]
pub struct Parsed {
    pub id: &'static str,
    pub kind: &'static str,
    pub title: String,
}

/// Günlük satırından mesaj kısmı: "[12:00:00] [Render thread/INFO]: [System] [CHAT] Steve drowned"
fn message(line: &str) -> &str {
    let mut msg = line.rsplit_once("]: ").map(|(_, m)| m).unwrap_or(line);
    for prefix in ["[System] ", "[CHAT] "] {
        msg = msg.strip_prefix(prefix).unwrap_or(msg);
    }
    msg.trim()
}

pub fn user_from_line(line: &str) -> Option<String> {
    line.split_once("Setting user: ").map(|(_, n)| n.trim().to_string()).filter(|n| !n.is_empty())
}

pub fn parse(line: &str, me: &str) -> Option<Parsed> {
    if me.is_empty() {
        return None;
    }
    let msg = message(line);
    if msg.starts_with('<') {
        return None; // oyuncu sohbeti
    }
    if let Some(rest) = msg.strip_prefix(me) {
        if rest.starts_with(" has made the advancement") || rest.starts_with(" has reached the goal") {
            let what = rest.split_once('[').map(|(_, a)| a.trim_end_matches(']')).unwrap_or("");
            return Some(Parsed { id: "advancement", kind: "objective", title: format!("Başarım: {what} - Minecraft") });
        }
        if rest.starts_with(" has completed the challenge") {
            let what = rest.split_once('[').map(|(_, a)| a.trim_end_matches(']')).unwrap_or("");
            return Some(Parsed { id: "challenge", kind: "objective", title: format!("Görev: {what} - Minecraft") });
        }
        if DEATH.iter().any(|d| rest.starts_with(d)) {
            return Some(Parsed { id: "death", kind: "death", title: "Ölüm - Minecraft".into() });
        }
        return None;
    }
    for by in BY {
        if let Some((victim, killer)) = msg.split_once(by) {
            let killer = killer.split(" using ").next().unwrap_or(killer).trim();
            if killer == me && !victim.contains(' ') {
                return Some(Parsed { id: "kill", kind: "kill", title: format!("{victim} öldürüldü - Minecraft") });
            }
        }
    }
    None
}

/// Bilinen başlatıcıların oyun klasörleri arasında en son yazılan günlük (çalışan oyununki).
fn newest_log(appdata: &Path, home: &Path) -> Option<PathBuf> {
    let mut games = vec![appdata.join(".minecraft")];
    for instances in [
        appdata.join("PrismLauncher/instances"),
        appdata.join("ModrinthApp/profiles"),
        appdata.join("ATLauncher/instances"),
        home.join("curseforge/minecraft/Instances"),
    ] {
        for dir in std::fs::read_dir(instances).into_iter().flatten().flatten().map(|e| e.path()) {
            games.extend([dir.join(".minecraft"), dir.join("minecraft"), dir]);
        }
    }
    games
        .into_iter()
        .map(|dir| dir.join("logs").join("latest.log"))
        .filter_map(|log| Some((std::fs::metadata(&log).ok()?.modified().ok()?, log)))
        .max()
        .map(|(_, log)| log)
}

pub fn run(on_event: Arc<dyn Fn(GameEvent) + Send + Sync>) {
    let (Some(appdata), Some(home)) = (std::env::var_os("APPDATA"), std::env::var_os("USERPROFILE")) else { return };
    let mut path: Option<PathBuf> = None;
    let mut searched = Instant::now();
    let mut offset: Option<u64> = None;
    let mut carry = String::new();
    loop {
        // Oyun kapalıyken günlük açılmaz. Açılınca dosyanın o anki sonundan başlanır.
        if !crate::games::is_open("Minecraft") {
            path = None;
            offset = None;
            carry.clear();
            thread::sleep(Duration::from_secs(5));
            continue;
        }
        thread::sleep(Duration::from_millis(700));
        if path.is_none() || searched.elapsed() > Duration::from_secs(15) {
            searched = Instant::now();
            let newest = newest_log(Path::new(&appdata), Path::new(&home));
            if newest != path {
                path = newest;
                offset = None;
                carry.clear();
            }
        }
        let Some(mut file) = path.as_ref().and_then(|p| File::open(p).ok()) else {
            path = None;
            thread::sleep(Duration::from_secs(5));
            continue;
        };
        let len = file.metadata().map(|m| m.len()).unwrap_or(0);
        let start = match offset {
            // İlk açılışta eski oturumun satırları işlenmez; yalnızca kullanıcı adı öğrenilir.
            None => {
                let mut text = String::new();
                let _ = file.read_to_string(&mut text);
                if let Some(user) = text.lines().rev().find_map(user_from_line) {
                    set_name_if_empty(&user);
                }
                offset = Some(len);
                continue;
            }
            Some(o) if len < o => 0, // yeni oturum: dosya baştan yazıldı
            Some(o) => o,
        };
        if len == start {
            continue;
        }
        if file.seek(SeekFrom::Start(start)).is_err() {
            continue;
        }
        let mut chunk = Vec::new();
        let _ = file.take(len - start).read_to_end(&mut chunk);
        offset = Some(len);
        carry.push_str(&String::from_utf8_lossy(&chunk));
        let complete = carry.rfind('\n').map(|i| i + 1).unwrap_or(0);
        let lines: Vec<String> = carry[..complete].lines().map(|l| l.to_string()).collect();
        carry.drain(..complete);
        for line in lines {
            if let Some(user) = user_from_line(&line) {
                set_name_if_empty(&user);
                continue;
            }
            let me = name_cell().lock().unwrap_or_else(|e| e.into_inner()).clone();
            if let Some(p) = parse(&line, &me) {
                on_event(GameEvent {
                    subkind: p.id.into(),
                    game: GAME.into(),
                    map: String::new(),
                    kind: p.kind.into(),
                    title: p.title,
                    detail: "Minecraft günlüğü".into(),
                    seconds: 0,
                    kills: 0,
                    deaths: 0,
                    assists: 0,
                    headshots: 0,
                    in_match: true,
                    source: "minecraft-log".into(),
                    hwnd: 0,
                    stats: None,

                    ..Default::default()
                });
            }
        }
    }
}

fn set_name_if_empty(name: &str) {
    let mut cell = name_cell().lock().unwrap_or_else(|e| e.into_inner());
    if cell.is_empty() {
        *cell = name.to_string();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Prism, CurseForge gibi başlatıcılarda günlük .minecraft altında değildir; en son yazılan okunur.
    #[test]
    fn follows_the_launcher_that_is_running() {
        let root = std::env::temp_dir().join(format!("axt-mc-{}", std::process::id()));
        let (appdata, home) = (root.join("Roaming"), root.join("home"));
        assert_eq!(newest_log(&appdata, &home), None);
        let write = |path: PathBuf, age: u64| {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            let file = File::create(&path).unwrap();
            file.set_modified(std::time::SystemTime::now() - Duration::from_secs(age)).unwrap();
            path
        };
        let vanilla = write(appdata.join(".minecraft/logs/latest.log"), 500);
        assert_eq!(newest_log(&appdata, &home), Some(vanilla));
        for (age, path) in [
            (400, appdata.join("PrismLauncher/instances/Paket/.minecraft/logs/latest.log")),
            (300, appdata.join("PrismLauncher/instances/Yeni/minecraft/logs/latest.log")),
            (200, appdata.join("ModrinthApp/profiles/Paket/logs/latest.log")),
            (100, home.join("curseforge/minecraft/Instances/Paket/logs/latest.log")),
        ] {
            let log = write(path, age);
            assert_eq!(newest_log(&appdata, &home), Some(log));
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn reads_deaths_kills_and_advancements() {
        let me = "Axthrowa";
        let line = |m: &str| format!("[13:01:02] [Render thread/INFO]: [System] [CHAT] {m}");
        assert_eq!(parse(&line("Axthrowa was slain by Zombie"), me).unwrap().id, "death");
        assert_eq!(parse(&line("Axthrowa tried to swim in lava"), me).unwrap().id, "death");
        assert_eq!(parse(&line("Axthrowa fell from a high place"), me).unwrap().id, "death");
        let k = parse(&line("Rakip was slain by Axthrowa using [Elmas Kılıç]"), me).unwrap();
        assert_eq!((k.id, k.kind), ("kill", "kill"));
        let a = parse(&line("Axthrowa has made the advancement [Stone Age]"), me).unwrap();
        assert_eq!(a.id, "advancement");
        assert!(a.title.contains("Stone Age"));
        assert_eq!(parse(&line("Axthrowa has completed the challenge [Hot Tourist Destinations]"), me).unwrap().id, "challenge");
        assert!(parse(&line("<Axthrowa> was slain by"), me).is_none());
        assert!(parse(&line("Başkası drowned"), me).is_none());
        assert!(parse("[13:00:00] [Server thread/INFO]: Axthrowa joined the game", me).is_none());
        assert_eq!(user_from_line("[12:59:59] [main/INFO]: Setting user: Axthrowa").as_deref(), Some("Axthrowa"));
    }
}
