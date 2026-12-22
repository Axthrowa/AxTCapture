use crate::models::WindowInfo;
use windows_capture::window::Window;

/// Bilinen oyunlar: (süreç, ad, tür). Arayüzdeki bütün oyun listeleri buradan gelir.
const KNOWN: &[(&str, &str, &str)] = &[
    ("cs2.exe", "Counter-Strike 2", "FPS"),
    ("valorant-win64-shipping.exe", "VALORANT", "FPS"),
    ("overwatch.exe", "Overwatch 2", "Hero Shooter"),
    ("deadlock.exe", "Deadlock", "Hero Shooter"),
    ("rainbowsix.exe", "Rainbow Six Siege", "FPS"),
    ("r5apex.exe", "Apex Legends", "Battle Royale"),
    ("r5apex_dx12.exe", "Apex Legends", "Battle Royale"),
    ("fortniteclient-win64-shipping.exe", "Fortnite", "Battle Royale"),
    ("fortnite.exe", "Fortnite", "Battle Royale"),
    ("tslgame.exe", "PUBG: BATTLEGROUNDS", "Battle Royale"),
    ("tslgame_uc.exe", "PUBG: BATTLEGROUNDS", "Battle Royale"),
    ("tslgame_zk.exe", "PUBG: BATTLEGROUNDS", "Battle Royale"),
    ("tslgame_be.exe", "PUBG: BATTLEGROUNDS", "Battle Royale"),
    ("tslgamelobby.exe", "PUBG: BATTLEGROUNDS", "Battle Royale"),
    ("pubg.exe", "PUBG: BATTLEGROUNDS", "Battle Royale"),
    ("pubglite.exe", "PUBG Lite", "Battle Royale"),
    ("execpubg.exe", "PUBG: BATTLEGROUNDS", "Battle Royale"),
    ("cod.exe", "Call of Duty", "FPS"),
    ("battlefield2042.exe", "Battlefield 2042", "FPS"),
    ("bf6.exe", "Battlefield 6", "FPS"),
    ("bf6event.exe", "Battlefield 6", "FPS"),
    ("destiny2.exe", "Destiny 2", "FPS"),
    ("discovery.exe", "THE FINALS", "FPS"),
    ("haloinfinite.exe", "Halo Infinite", "FPS"),
    ("marvelrivals.exe", "Marvel Rivals", "Hero Shooter"),
    ("spectre-win64-shipping.exe", "Spectre Divide", "FPS"),
    ("deltaforce-win64-shipping.exe", "Delta Force", "FPS"),
    ("fragpunk-win64-shipping.exe", "FragPunk", "FPS"),
    ("stalker2-win64-shipping.exe", "S.T.A.L.K.E.R. 2", "Action"),
    ("league of legends.exe", "League of Legends", "MOBA"),
    ("dota2.exe", "Dota 2", "MOBA"),
    ("smite2.exe", "SMITE 2", "MOBA"),
    ("heroesofthestorm_x64.exe", "Heroes of the Storm", "MOBA"),
    ("sc2_x64.exe", "StarCraft II", "Strategy"),
    ("rocketleague.exe", "Rocket League", "Sports"),
    ("fc25.exe", "EA SPORTS FC 25", "Sports"),
    ("fc26.exe", "EA SPORTS FC 26", "Sports"),
    ("forzahorizon5.exe", "Forza Horizon 5", "Sports"),
    ("gta5.exe", "GTA V", "Action"),
    ("cyberpunk2077.exe", "Cyberpunk 2077", "RPG"),
    ("eldenring.exe", "Elden Ring", "RPG"),
    ("rdr2.exe", "Red Dead Redemption 2", "Action"),
    ("rustclient.exe", "Rust", "Sandbox"),
    ("arkascended.exe", "ARK", "Sandbox"),
    ("palworld-win64-shipping.exe", "Palworld", "Sandbox"),
    ("genshinimpact.exe", "Genshin Impact", "RPG"),
    ("starrail.exe", "Honkai: Star Rail", "RPG"),
    ("zenlesszonezero.exe", "Zenless Zone Zero", "RPG"),
    ("blackmythwukong.exe", "Black Myth: Wukong", "Action"),
    ("monsterhunterwilds.exe", "Monster Hunter Wilds", "RPG"),
    ("minecraft.exe", "Minecraft", "Sandbox"),
    ("aces.exe", "War Thunder", "Action"),
    ("rematch.exe", "Rematch", "Sports"),
    ("rematch-win64-shipping.exe", "Rematch", "Sports"),
    ("repo.exe", "R.E.P.O.", "Action"),
    ("rsdragonwilds.exe", "RuneScape: Dragonwilds", "RPG"),
    ("rsdragonwilds-win64-shipping.exe", "RuneScape: Dragonwilds", "RPG"),
    ("robloxplayerbeta.exe", "Roblox", "Sandbox"),
    ("fallguys_client.exe", "Fall Guys", "Action"),
    ("gmod.exe", "Garry's Mod", "Sandbox"),
    ("terraria.exe", "Terraria", "Sandbox"),
    ("among us.exe", "Among Us", "Action"),
    ("lethal company.exe", "Lethal Company", "Action"),
];

static EXTRA: std::sync::Mutex<Vec<(String, String)>> = std::sync::Mutex::new(Vec::new());

pub fn set_extra(games: &[crate::models::ExtraGame]) {
    if let Ok(mut extra) = EXTRA.lock() {
        *extra = games
            .iter()
            .map(|game| (game.process.to_lowercase(), game.name.clone()))
            .collect();
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ListedGame {
    pub process: String,
    pub name: String,
    pub category: &'static str,
}

/// Uygulamanın tanıdığı oyunlar: kullanıcının ekledikleri dahil, süreç başına bir satır.
pub fn list() -> Vec<ListedGame> {
    merged(&EXTRA.lock().unwrap_or_else(|e| e.into_inner()))
}

/// Algılamada olduğu gibi kullanıcının verdiği ad önceliklidir.
fn merged(extra: &[(String, String)]) -> Vec<ListedGame> {
    let known = KNOWN.iter().filter(|(exe, ..)| !extra.iter().any(|(e, _)| e == exe));
    known
        .map(|(exe, name, category)| ListedGame { process: exe.to_string(), name: name.to_string(), category })
        .chain(extra.iter().map(|(exe, name)| ListedGame { process: exe.clone(), name: name.clone(), category: "Custom" }))
        .collect()
}

fn extra_name(process: &str) -> Option<String> {
    EXTRA.lock().ok()?.iter().find(|(exe, _)| exe == process).map(|(_, name)| name.clone())
}

const IGNORED: &[&str] = &[
    "explorer.exe",
    "searchhost.exe",
    "searchapp.exe",
    "shellexperiencehost.exe",
    "startmenuexperiencehost.exe",
    "textinputhost.exe",
    "applicationframehost.exe",
    "systemsettings.exe",
    "lockapp.exe",
    "discord.exe",
    "steam.exe",
    "steamwebhelper.exe",
    "nvidia share.exe",
    "nvcontainer.exe",
    "gameoverlayui.exe",
    "axt-capture.exe",
    "axt capture.exe",
    "chrome.exe",
    "msedge.exe",
    "firefox.exe",
    "code.exe",
    "cursor.exe",
    "antigravity.exe",
];

pub fn safe_process_name(hwnd: u64) -> String {
    use windows::Win32::Foundation::{HWND, CloseHandle};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT};
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    use windows::core::PWSTR;

    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(HWND(hwnd as _), Some(&mut pid)) };
    if pid == 0 { return String::new(); }
    
    let handle = match unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) } {
        Ok(h) => h,
        Err(_) => return String::new(),
    };
    
    let mut buf = [0u16; 1024];
    let mut size = buf.len() as u32;
    let name = unsafe {
        if QueryFullProcessImageNameW(handle, PROCESS_NAME_FORMAT(0), PWSTR(buf.as_mut_ptr()), &mut size).is_ok() {
            let path = String::from_utf16_lossy(&buf[..size as usize]);
            std::path::Path::new(&path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
        } else {
            String::new()
        }
    };
    let _ = unsafe { CloseHandle(handle) };
    name
}

/// Açık pencereler. Kayıt döngüsü, oyun algılama ve arayüz aynı listeyi saniyede birkaç kez ister;
/// her seferinde tüm pencereleri ve süreçlerini yeniden sormamak için sonuç 1 sn saklanır.
pub fn list_windows() -> Result<Vec<WindowInfo>, String> {
    static CACHE: std::sync::Mutex<Option<(std::time::Instant, Vec<WindowInfo>)>> = std::sync::Mutex::new(None);
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, list)) = cache.as_ref() {
        if at.elapsed() < std::time::Duration::from_secs(1) {
            return Ok(list.clone());
        }
    }
    let list = enumerate_windows()?;
    *OPEN.lock().unwrap_or_else(|e| e.into_inner()) = list.iter().filter(|w| w.known).map(|w| w.game.clone()).collect();
    *cache = Some((std::time::Instant::now(), list.clone()));
    Ok(list)
}

static OPEN: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

/// Bu oyun şu an açık mı? Pencereleri yeniden saymaz; son listeye bakar (oyun algılama onu 2 sn'de bir
/// yeniler). Oyuna özel yoklayıcılar, oyunları kapalıyken boşuna bağlantı denemesin diye kullanır.
pub fn is_open(game: &str) -> bool {
    OPEN.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|g| g == game)
}

fn enumerate_windows() -> Result<Vec<WindowInfo>, String> {
    let foreground = Window::foreground().ok();
    let fg_hwnd = foreground
        .as_ref()
        .map(|w| w.as_raw_hwnd() as usize as u64)
        .unwrap_or(0);

    let windows = Window::enumerate().map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for window in windows {
        let hwnd = window.as_raw_hwnd() as usize as u64;
        let mut process = safe_process_name(hwnd);
        let key = process.to_lowercase();
        if IGNORED.iter().any(|name| *name == key) || key.starts_with("axtcapture") || key.starts_with("axt capture") {
            continue;
        }
        let title = window.title().unwrap_or_default();
        if title.trim().is_empty() {
            continue;
        }
        let lower_title = title.to_lowercase();

        let known_name = extra_name(&key)
            .or_else(|| {
                KNOWN
                    .iter()
                    .find(|(exe, ..)| *exe == key)
                    .map(|(_, name, _)| (*name).to_string())
            })
            .or_else(|| {
                if key.starts_with("tslgame") || key.contains("pubg") {
                    Some("PUBG: BATTLEGROUNDS".to_string())
                } else if lower_title.contains("pubg")
                    || lower_title.contains("battlegrounds")
                    || lower_title.contains("playerunknown")
                {
                    if process.is_empty() {
                        process = "TslGame.exe".to_string();
                    }
                    Some("PUBG: BATTLEGROUNDS".to_string())
                } else if key == "javaw.exe" && lower_title.starts_with("minecraft") {
                    // Minecraft Java sürümü javaw.exe ile çalışır; pencere başlığı "Minecraft 1.x"
                    Some("Minecraft".to_string())
                } else if lower_title.contains("counter-strike 2") || lower_title.starts_with("cs2") {
                    if process.is_empty() {
                        process = "cs2.exe".to_string();
                    }
                    Some("Counter-Strike 2".to_string())
                } else if lower_title.contains("valorant") {
                    if process.is_empty() {
                        process = "VALORANT-Win64-Shipping.exe".to_string();
                    }
                    Some("VALORANT".to_string())
                } else if lower_title.contains("apex legends") {
                    if process.is_empty() {
                        process = "r5apex.exe".to_string();
                    }
                    Some("Apex Legends".to_string())
                } else if lower_title.contains("fortnite") {
                    if process.is_empty() {
                        process = "FortniteClient-Win64-Shipping.exe".to_string();
                    }
                    Some("Fortnite".to_string())
                } else if lower_title.contains("the finals") {
                    if process.is_empty() {
                        process = "Discovery.exe".to_string();
                    }
                    Some("THE FINALS".to_string())
                } else if lower_title.contains("marvel rivals") {
                    if process.is_empty() {
                        process = "MarvelRivals.exe".to_string();
                    }
                    Some("Marvel Rivals".to_string())
                } else if lower_title.contains("rainbow six") {
                    if process.is_empty() {
                        process = "RainbowSix.exe".to_string();
                    }
                    Some("Rainbow Six Siege".to_string())
                } else if lower_title.contains("league of legends") {
                    if process.is_empty() {
                        process = "League of Legends.exe".to_string();
                    }
                    Some("League of Legends".to_string())
                } else if lower_title.contains("battlefield") && lower_title.contains('6') {
                    if process.is_empty() {
                        process = "bf6.exe".to_string();
                    }
                    Some("Battlefield 6".to_string())
                } else if lower_title.contains("dota 2") {
                    if process.is_empty() {
                        process = "dota2.exe".to_string();
                    }
                    Some("Dota 2".to_string())
                } else {
                    None
                }
            });
        let known = known_name.is_some();
        out.push(WindowInfo {
            hwnd,
            game: known_name.unwrap_or_else(|| clean_title(&title)),
            title,
            process,
            known,
            foreground: hwnd == fg_hwnd,
        });
    }
    out.sort_by(|a, b| {
        b.foreground
            .cmp(&a.foreground)
            .then(b.known.cmp(&a.known))
            .then(a.title.cmp(&b.title))
    });
    Ok(out)
}

/// Açık bilinen oyun (önde olan tercih edilir). Oyun yoksa `None`: masaüstü ya da sıradan bir
/// pencere oyun sayılmaz, aksi halde oyun sinyali her pencereye klip/oyun değişimi tetikler.
pub fn detect_game() -> Option<WindowInfo> {
    let windows = list_windows().ok()?;
    if let Some(game) = windows.iter().find(|w| w.known && w.foreground) {
        return Some(game.clone());
    }
    windows.into_iter().find(|w| w.known)
}

fn clean_title(title: &str) -> String {
    let trimmed = title.trim();
    let lower = trimmed.to_lowercase();
    if lower.contains("pubg")
        || lower.contains("battlegrounds")
        || lower.contains("playerunknown")
        || lower.contains("tslgame")
    {
        return "PUBG: BATTLEGROUNDS".into();
    }
    if trimmed.chars().count() > 42 {
        trimmed.chars().take(42).collect()
    } else if trimmed.is_empty() {
        "Oyun".into()
    } else {
        trimmed.to_string()
    }
}

pub fn resolve_target(preferred: u64) -> Result<WindowInfo, String> {
    let windows = list_windows()?;
    if preferred != 0 {
        if let Some(hit) = windows.into_iter().find(|w| w.hwnd == preferred) {
            return Ok(hit);
        }
        return Err("Seçilen oyun penceresi kapandı.".into());
    }
    windows
        .into_iter()
        .find(|w| w.known)
        .ok_or_else(|| {
            "Bilinen bir oyun penceresi yok. Stüdyodan oyunun penceresini seç.".into()
        })
}

pub fn window_from_hwnd(hwnd: u64) -> Window {
    Window::from_raw_hwnd(hwnd as *mut std::ffi::c_void)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pubg_detection_by_process() {
        let pubg_exes = [
            "tslgame.exe",
            "tslgame_uc.exe",
            "tslgame_zk.exe",
            "tslgame_be.exe",
            "tslgamelobby.exe",
            "pubg.exe",
            "pubglite.exe",
            "execpubg.exe",
        ];
        for exe in pubg_exes {
            let matched = KNOWN.iter().find(|(e, ..)| *e == exe)
                .map(|(_, name, _)| *name)
                .or_else(|| {
                    if exe.starts_with("tslgame") || exe.contains("pubg") {
                        Some("PUBG: BATTLEGROUNDS")
                    } else {
                        None
                    }
                });
            assert!(matched.is_some(), "Exe {} should be recognized as PUBG", exe);
            assert!(matched.unwrap().contains("PUBG"));
        }
    }

    #[test]
    fn list_has_every_process_once_and_user_names_win() {
        let extra = [("rustclient.exe".to_string(), "Rust (sunucum)".to_string()), ("oyunum.exe".to_string(), "Oyunum".to_string())];
        let list = merged(&extra);
        assert_eq!(list.len(), KNOWN.len() + 1);
        let of = |exe: &str| list.iter().filter(|g| g.process == exe).map(|g| (g.name.as_str(), g.category)).collect::<Vec<_>>();
        assert_eq!(of("rustclient.exe"), [("Rust (sunucum)", "Custom")]);
        assert_eq!(of("oyunum.exe"), [("Oyunum", "Custom")]);
        assert_eq!(of("cs2.exe"), [("Counter-Strike 2", "FPS")]);
        assert!(KNOWN.iter().all(|(exe, ..)| *exe == exe.to_lowercase()), "algılama küçük harfle karşılaştırır");
    }

    #[test]
    fn test_pubg_detection_by_title() {
        let titles = [
            "PUBG: BATTLEGROUNDS",
            "PLAYERUNKNOWN'S BATTLEGROUNDS",
            "PUBG",
            "TslGame Window",
        ];
        for title in titles {
            let cleaned = clean_title(title);
            assert_eq!(cleaned, "PUBG: BATTLEGROUNDS", "Title '{}' should resolve to PUBG: BATTLEGROUNDS", title);
        }
    }
}
