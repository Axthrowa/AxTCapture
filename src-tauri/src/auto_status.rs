//! "Bu oyunda neden otomatik klip alınmıyor?": ayar, kurulum ve gelen veriden oyun başına tek durum.

use std::time::Duration;

use serde::Serialize;

use crate::auto_events;
use crate::models::UserSettings;
use crate::telemetry::{self, SILENCE};

/// Olay kaynağının oyun tarafındaki kurulumu.
#[derive(Debug, Clone, PartialEq, Default)]
pub enum Setup {
    #[default]
    Ready,
    Missing(String),
    /// Oyunun klasörü bu bilgisayarda bulunamadı.
    NotFound(String),
    /// Dosyalar tamam ama veri bize ulaşamaz.
    Blocked(String),
}

#[derive(Debug, Default)]
struct Facts {
    blocked: Option<String>,
    untaught: Option<String>,
    setup: Setup,
    /// Kaynak olay olmasa da düzenli veri yollar mı? (CS2, Dota 2, LoL)
    steady: bool,
    /// Olaylar yalnızca maç bitince gelir; sessizlik arıza değildir.
    late: bool,
    open_for: Option<Duration>,
    data_age: Option<Duration>,
}

#[derive(Debug, Serialize)]
pub struct Status {
    pub game: String,
    /// off | untaught | missing | absent | ready | working | silent
    pub state: &'static str,
    pub note: String,
    pub open: bool,
}

/// Yalnızca olay olunca konuşan kaynaklar (ekran, günlük, eklenti) bu kadar uzun sessiz kalırsa kuşku duyulur.
const QUIET: Duration = Duration::from_secs(30 * 60);

fn judge(facts: &Facts) -> (&'static str, String) {
    if let Some(reason) = &facts.blocked {
        return ("off", reason.clone());
    }
    if let Some(reason) = &facts.untaught {
        return ("untaught", reason.clone());
    }
    let limit = if facts.steady { SILENCE } else { QUIET };
    // Olay kaynağı yalnızca olay olunca konuşuyorsa bu oturumdaki tek olay da çalıştığını gösterir.
    if let Some(open) = facts.open_for {
        if facts.data_age.is_some_and(|age| if facts.steady { age < SILENCE } else { age <= open }) {
            return ("working", if facts.steady { "Oyundan veri geliyor.".into() } else { "Bu oturumda oyundan veri geldi.".into() });
        }
    }
    match (&facts.setup, facts.open_for) {
        (Setup::Missing(reason), _) => return ("missing", reason.clone()),
        (Setup::NotFound(reason), Some(_)) => return ("missing", reason.clone()),
        (Setup::NotFound(reason), None) => return ("absent", reason.clone()),
        (Setup::Blocked(reason), _) => return ("silent", reason.clone()),
        (Setup::Ready, _) => {}
    }
    match facts.open_for {
        None => ("ready", "Hazır. Oyun açılınca dinlenir.".into()),
        Some(_) if facts.late => ("ready", "Olaylar maç bitince replay dosyasından gelir.".into()),
        Some(open) if open >= limit && facts.steady => ("silent", format!("{} dakikadır oyundan veri gelmiyor. Oyunu yeniden başlat.", limit.as_secs() / 60)),
        Some(open) if open >= limit => (
            "silent",
            format!("{} dakikadır hiç olay gelmedi. Bu sürede yakalanması gereken bir an olduysa kurulumu ya da öğrettiğin bildirimi denetle.", limit.as_secs() / 60),
        ),
        Some(_) => ("ready", "Oyun açık, veri bekleniyor.".into()),
    }
}

/// Ayarlar bu oyunda olay klibini baştan engelliyorsa nedeni.
fn blocked(s: &UserSettings, game: &str) -> Option<String> {
    let has = |list: &[String]| list.iter().any(|g| g.eq_ignore_ascii_case(game));
    let events = auto_events::game(game).map_or(auto_events::GENERIC, |g| g.events);
    let reason = if !s.auto_buffer {
        "Kayıt ayarlarında “Klip almayı aç” kapalı."
    } else if !s.auto_capture_events {
        "Yukarıdaki “Olayları otomatik yakala” kapalı."
    } else if has(&s.auto_clip_off_games) {
        "Bu oyunu listeden kapattın."
    } else if has(&s.muted_games) {
        "Bu oyunu susturdun."
    } else if s.capture_off(game) {
        "Oyun Ayarları'nda bu oyunun kaydı kapalı."
    } else if crate::hud_detect::supports(game) && !s.pubg_replay && !s.hud_detect {
        "Replay ve ekran algılama kapalı."
    } else if !events.iter().any(|e| e.kind != "highlight" && s.event_enabled_sub(game, e.kind, e.id)) {
        "Hiçbir olay seçili değil."
    } else {
        return None;
    };
    Some(reason.into())
}

/// Ekrandan öğretilen oyunda tetikleyicinin durumu: (kapalı nedeni, öğretme eksiği).
fn trigger_state(s: &UserSettings, game: &str) -> (Option<String>, Option<String>) {
    let mut taught = s.screen_triggers.iter().filter(|t| t.enabled && t.game.eq_ignore_ascii_case(game)).peekable();
    if taught.peek().is_none() {
        return (None, Some("Bildirimi henüz öğretmedin. “Öğret”e basıp bir klibinde göster.".into()));
    }
    let mut usable = taught.filter(|t| std::path::Path::new(&t.template).is_file()).peekable();
    if usable.peek().is_none() {
        return (None, Some("Öğrettiğin görüntü dosyası bulunamadı. Yeniden öğret.".into()));
    }
    let on = usable.any(|t| s.event_enabled_sub(game, auto_events::kind(game, &t.event), &t.event));
    ((!on).then(|| "Öğrettiğin olay aşağıdaki listede kapalı.".into()), None)
}

pub fn status(s: &UserSettings, game: &str) -> Status {
    let setup = auto_events::game(game).map_or("screen", |g| g.setup);
    let (off, untaught) = if setup == "screen" { trigger_state(s, game) } else { (None, None) };
    let (open_for, data_age) = telemetry::feed(game);
    let facts = Facts {
        blocked: blocked(s, game).or(off),
        untaught,
        setup: match setup {
            "gsi" => telemetry::gsi_setup(s.gsi_port, game),
            "rl_stats" => crate::rocket_league::setup(&telemetry::steam_libraries()),
            "warthunder" if s.war_thunder_name.trim().is_empty() => Setup::Missing("Oyun içi kullanıcı adını yaz.".into()),
            _ => Setup::Ready,
        },
        steady: telemetry::steady(game),
        late: crate::hud_detect::supports(game) && !s.hud_detect,
        open_for,
        data_age,
    };
    let (state, note) = judge(&facts);
    Status { game: game.into(), state, note, open: open_for.is_some() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{GameProfile, ScreenTrigger};

    const MIN: Duration = Duration::from_secs(60);

    fn state(facts: Facts) -> &'static str {
        judge(&facts).0
    }

    #[test]
    fn steady_source_is_judged_by_its_heartbeat() {
        let cs2 = |setup, open: u32, data: Option<u32>| Facts { steady: true, setup, open_for: (open > 0).then(|| MIN * open), data_age: data.map(|m| MIN * m), ..Default::default() };
        assert_eq!(state(cs2(Setup::Ready, 0, None)), "ready");
        assert_eq!(state(cs2(Setup::Ready, 1, None)), "ready", "ilk dakikalarda arıza denmez");
        assert_eq!(state(cs2(Setup::Ready, 20, None)), "silent");
        assert_eq!(state(cs2(Setup::Ready, 20, Some(1))), "working");
        assert_eq!(state(cs2(Setup::Ready, 20, Some(9))), "silent", "veri kesildi");
        assert_eq!(state(cs2(Setup::Ready, 0, Some(1))), "ready", "oyun kapandı");
        assert_eq!(state(cs2(Setup::Missing("x".into()), 0, None)), "missing");
        assert_eq!(state(cs2(Setup::NotFound("x".into()), 0, None)), "absent");
        assert_eq!(state(cs2(Setup::Blocked("port".into()), 0, None)), "silent", "oyun açılmadan da söylenir");
        assert_eq!(state(cs2(Setup::NotFound("x".into()), 3, None)), "missing", "oyun açıkken bulunamadı denmez");
        assert_eq!(state(cs2(Setup::NotFound("x".into()), 3, Some(0))), "working", "gelen veri kurulum tahmininden güçlüdür");
    }

    #[test]
    fn event_only_source_is_not_blamed_early() {
        let taught = |open: u32, data: Option<u32>| Facts { open_for: Some(MIN * open), data_age: data.map(|m| MIN * m), ..Default::default() };
        assert_eq!(state(taught(10, None)), "ready");
        assert_eq!(state(taught(31, None)), "silent");
        assert_eq!(state(taught(40, Some(35))), "working", "bu oturumda olay geldi");
        assert_eq!(state(taught(5, Some(35))), "ready", "olay önceki oturumdan");
        assert_eq!(state(Facts { late: true, ..taught(90, None) }), "ready");
    }

    #[test]
    fn settings_come_before_everything_else() {
        let facts = Facts { blocked: Some("kapalı".into()), untaught: Some("x".into()), open_for: Some(MIN), data_age: Some(MIN), ..Default::default() };
        assert_eq!(judge(&facts), ("off", "kapalı".to_string()));
        assert_eq!(state(Facts { blocked: None, ..facts }), "untaught");
    }

    #[test]
    fn every_switch_that_stops_clips_is_named() {
        let game = "Counter-Strike 2";
        let s = UserSettings::default;
        assert_eq!(blocked(&s(), game), None);
        let profile = |p: GameProfile| UserSettings { game_profiles: vec![GameProfile { game: game.into(), ..p }], ..s() };
        for (settings, word) in [
            (UserSettings { auto_buffer: false, ..s() }, "Klip almayı aç"),
            (UserSettings { auto_capture_events: false, ..s() }, "Olayları otomatik yakala"),
            (UserSettings { auto_clip_off_games: vec!["counter-strike 2".into()], ..s() }, "kapattın"),
            (UserSettings { muted_games: vec![game.into()], ..s() }, "sustur"),
            (profile(GameProfile { recording_mode: "off".into(), ..Default::default() }), "Oyun Ayarları"),
            (profile(GameProfile { events: vec!["__none__".into()], ..Default::default() }), "olay seçili değil"),
        ] {
            let reason = blocked(&settings, game).unwrap_or_default();
            assert!(reason.contains(word), "{word}: {reason}");
        }
        let pubg = UserSettings { pubg_replay: false, hud_detect: false, ..s() };
        assert!(blocked(&pubg, "PUBG: BATTLEGROUNDS").is_some());
        assert_eq!(blocked(&pubg, game), None);
    }

    #[test]
    fn screen_game_needs_a_usable_trigger() {
        let image = std::env::temp_dir().join(format!("axt-status-{}.png", std::process::id()));
        std::fs::write(&image, b"x").unwrap();
        let trigger = |template: String, enabled| ScreenTrigger { game: "valorant".into(), event: "death".into(), template, enabled, ..Default::default() };
        let with = |t: Vec<ScreenTrigger>| status(&UserSettings { screen_triggers: t, ..Default::default() }, "VALORANT");
        let good = image.to_string_lossy().to_string();
        assert_eq!(with(vec![]).state, "untaught");
        assert_eq!(with(vec![trigger(good.clone(), false)]).state, "untaught");
        assert!(with(vec![trigger("yok.png".into(), true)]).note.contains("bulunamadı"));
        assert_eq!(with(vec![trigger(good.clone(), true)]).state, "ready");
        // Öğretilen olay oyunun listesinde kapatılmışsa klip gelmez.
        let only_kill = UserSettings {
            screen_triggers: vec![trigger(good, true)],
            game_profiles: vec![GameProfile { game: "VALORANT".into(), events: vec!["kill".into()], ..Default::default() }],
            ..Default::default()
        };
        assert_eq!(status(&only_kill, "VALORANT").state, "off");
        let _ = std::fs::remove_file(image);
    }

    #[test]
    fn war_thunder_needs_the_player_name() {
        let mut s = UserSettings::default();
        assert_eq!(status(&s, "War Thunder").state, "missing");
        s.war_thunder_name = "Ben".into();
        assert_eq!(status(&s, "War Thunder").state, "ready");
    }
}
