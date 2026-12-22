use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use serde_json::Value;

use crate::auto_status::Setup;
use crate::models::{default_output_dir, MatchStats};

#[derive(Debug, Clone, Default)]
pub struct GameEvent {
    pub game: String,
    pub map: String,
    /// Genel olay türü: kill, death, assist, ace, clutch, goal… (eski ayarlar bununla çalışır)
    pub kind: String,
    /// Medal düzeyinde ayrıntılı olay kimliği: "3k", "headshot", "baron_steal", "aerial_goal"…
    /// Boşsa yalnızca `kind` kullanılır. Kimlikler `auto_events.rs` kataloğundadır.
    pub subkind: String,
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
    /// Maç ayrıntıları; yalnızca bunu bilen kaynaklar doldurur.
    pub stats: Option<MatchStats>,
    /// Olayın yaşandığı an; boşsa şimdi. Ekran algılama olayı birkaç saniye sonra fark eder.
    pub at: Option<SystemTime>,
    /// Emin olunmayan olay klip üretmez, yalnızca oturuma yer imi bırakır.
    pub unsure: bool,
}

impl GameEvent {
    pub fn when(&self) -> SystemTime {
        self.at.unwrap_or_else(SystemTime::now)
    }
}

static SINK: std::sync::OnceLock<std::sync::Arc<dyn Fn(GameEvent) + Send + Sync>> = std::sync::OnceLock::new();
static LAST_FEED_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Kaynağın çalıştığını gösteren her veri: olaysız geçen maçta gelen nabız da sayılır.
fn is_feed(event: &GameEvent) -> bool {
    // Ses vurgusu ve test düğmesi bizden gelir; oyunun veri yolladığını göstermez.
    !matches!(event.source.as_str(), "pencere" | "test" | "ses-oyun" | "ses-mikrofon") && event.kind != "status" && !event.unsure
}

/// Düzenli veri yollayan kaynak bu süre susarsa arıza sayılır.
pub const SILENCE: Duration = Duration::from_secs(300);

/// Olay olmasa da menüde ya da maçta düzenli nabız yollayan oyunlar.
pub fn steady(game: &str) -> bool {
    matches!(game, "Counter-Strike 2" | "Dota 2" | "League of Legends")
}

/// Oyun başına: pencere ne zamandır açık, kaynağından en son ne zaman veri geldi?
#[derive(Default)]
struct Feeds(std::collections::HashMap<String, Feed>);

#[derive(Default)]
struct Feed {
    /// (açıldığı an, pencerenin en son görüldüğü an)
    window: Option<(Instant, Instant)>,
    data: Option<Instant>,
}

impl Feeds {
    /// Pencere 2 saniyede bir yoklanır; bu kadar görünmezse oyun kapanmıştır.
    const CLOSED: Duration = Duration::from_secs(10);

    fn note(&mut self, event: &GameEvent, now: Instant) {
        if event.game.is_empty() {
            return;
        }
        if event.source == "pencere" {
            let window = &mut self.0.entry(event.game.clone()).or_default().window;
            let opened = window.filter(|(_, seen)| now.duration_since(*seen) < Self::CLOSED).map_or(now, |(opened, _)| opened);
            *window = Some((opened, now));
        } else if is_feed(event) {
            self.0.entry(event.game.clone()).or_default().data = Some(now);
        }
    }

    /// (ne zamandır açık, son veri kaç saniye önce)
    fn of(&self, game: &str, now: Instant) -> (Option<Duration>, Option<Duration>) {
        let Some(feed) = self.0.get(game) else { return (None, None) };
        let open = feed.window.filter(|(_, seen)| now.duration_since(*seen) < Self::CLOSED).map(|(opened, _)| now.duration_since(opened));
        (open, feed.data.map(|at| now.duration_since(at)))
    }
}

static FEEDS: std::sync::LazyLock<std::sync::Mutex<Feeds>> = std::sync::LazyLock::new(Default::default);

pub fn feed(game: &str) -> (Option<Duration>, Option<Duration>) {
    FEEDS.lock().unwrap_or_else(|e| e.into_inner()).of(game, Instant::now())
}

fn note_feed(event: &GameEvent) {
    FEEDS.lock().unwrap_or_else(|e| e.into_inner()).note(event, Instant::now());
    if !is_feed(event) {
        return;
    }
    LAST_FEED_MS.store(now_ms(), std::sync::atomic::Ordering::Relaxed);
}

/// Oyun değişince sayaç sıfırlanır; pencere kalp atışı kaynak sayılmaz.
pub fn reset_feed() {
    LAST_FEED_MS.store(0, std::sync::atomic::Ordering::Relaxed);
}

/// Resmi olay kaynağından (GSI, API, log, ekran) bu süredir veri gelmediyse doğru.
pub fn feed_silent(for_how_long: Duration) -> bool {
    let last = LAST_FEED_MS.load(std::sync::atomic::Ordering::Relaxed);
    if last == 0 {
        return true;
    }
    now_ms().saturating_sub(last) >= for_how_long.as_millis() as u64
}

/// Telemetri dışındaki algılayıcılar (ses, ekran) olaylarını aynı yoldan iletir.
pub fn report(event: GameEvent) {
    if let Some(sink) = SINK.get() {
        sink(event);
    }
}

pub fn spawn(port: u16, on_event: impl Fn(GameEvent) + Send + Sync + 'static) {
    let inner = std::sync::Arc::new(on_event);
    // Klip kaydı olay sonrası süre + dışa aktarma kadar sürer. Algılayıcı (GSI sunucusu, LoL yoklaması)
    // bu sırada beklerse art arda gelen öldürmeler kaçar; bu yüzden olaylar ayrı iş parçacığında işlenir.
    let on_event: std::sync::Arc<dyn Fn(GameEvent) + Send + Sync> = std::sync::Arc::new(move |event: GameEvent| {
        note_feed(&event);
        if event.kind == "heartbeat" || event.kind == "status" {
            inner(event);
        } else {
            let inner = std::sync::Arc::clone(&inner);
            thread::spawn(move || inner(event));
        }
    });
    let _ = SINK.set(std::sync::Arc::clone(&on_event));
    let rl = std::sync::Arc::clone(&on_event);
    thread::spawn(move || crate::rocket_league::run(rl));
    let gsi = std::sync::Arc::clone(&on_event);
    let lol = std::sync::Arc::clone(&on_event);
    let watch = std::sync::Arc::clone(&on_event);
    thread::spawn(move || serve_gsi(port, gsi));
    thread::spawn(move || poll_lol(lol));
    thread::spawn(move || watch_games(watch));
    let wt = std::sync::Arc::clone(&on_event);
    thread::spawn(move || crate::warthunder::run(wt));
    let mc = std::sync::Arc::clone(&on_event);
    thread::spawn(move || crate::minecraft::run(mc));
}

fn watch_games(on_event: std::sync::Arc<dyn Fn(GameEvent) + Send + Sync>) {
    let mut previous = String::new();
    loop {
        thread::sleep(Duration::from_secs(2));
        if let Some(game) = crate::games::detect_game() {
            if game.game != previous {
                previous = game.game.clone();
            }
            on_event(GameEvent { subkind: String::new(),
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
                stats: None,

                ..Default::default()
            });
        } else if !previous.is_empty() {
            previous.clear();
            on_event(GameEvent { subkind: String::new(),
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
                stats: None,

                ..Default::default()
            });
        }
    }
}

/// GSI dinleyicisi portu alamadı ve yeniden deniyor.
static PORT_BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Port başka programdaysa boşalana kadar dener; uyarı bir kez verilir.
fn bind_retry(port: u16, every: Duration, on_fail: impl Fn(String)) -> TcpListener {
    let mut told = false;
    loop {
        match TcpListener::bind(("127.0.0.1", port)) {
            Ok(listener) => return listener,
            Err(error) if !told => {
                told = true;
                on_fail(format!("GSI portu {port} açılamadı, yeniden denenecek: {error}"));
            }
            Err(_) => {}
        }
        thread::sleep(every);
    }
}

/// Olay verisi susunca gösterilecek uyarı; yalnızca kaynağı menüde ya da maçta düzenli nabız yollayan oyunlar için.
pub fn silence_hint(game: &str) -> Option<String> {
    let fix = match game {
        "Counter-Strike 2" | "Dota 2" => "Ayarlar → Otomatik klip'te durumuna bak ve oyunu yeniden başlat.",
        "League of Legends" => "Oyunun maç verisi okunamıyor.",
        _ => return None,
    };
    Some(format!("{game}: 5 dakikadır olay verisi gelmiyor, otomatik klip alınmaz. {fix}"))
}

fn serve_gsi(port: u16, on_event: std::sync::Arc<dyn Fn(GameEvent) + Send + Sync>) {
    let token = gsi_token();
    refresh_cfgs(&gsi_files(port, token));
    let listener = bind_retry(port, Duration::from_secs(10), |text| {
        PORT_BUSY.store(true, std::sync::atomic::Ordering::Relaxed);
        on_event(status(text));
    });
    PORT_BUSY.store(false, std::sync::atomic::Ordering::Relaxed);
    on_event(status(format!("GSI dinleniyor · 127.0.0.1:{port}")));
    let mut cs2 = Cs2Track::default();
    let mut dota = DotaTrack::default();
    let mut warned = false;
    for stream in listener.incoming().flatten() {
        let (path, payload) = match accept(stream, token) {
            Ok(request) => request,
            Err(401) if !warned => {
                warned = true;
                on_event(status("GSI isteği reddedildi: belirteç yok. CS2/Dota açıksa yeniden başlat.".into()));
                continue;
            }
            Err(_) => continue,
        };
        warned = false;
        if path.contains("/gsi/dota") {
            dota.push(&payload).into_iter().for_each(|event| on_event(event));
        } else {
            cs2.push(&payload).into_iter().for_each(|event| on_event(event));
        }
    }
}

/// GSI cfg'sine yazılan ve her istekte beklenen belirteç: başka bir yerel süreç sahte olay yollayamasın.
/// Kimlik deposunda kalıcıdır; yazılamazsa bu oturumda geçerlidir (cfg her açılışta yenilenir).
fn gsi_token() -> &'static str {
    static TOKEN: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    TOKEN.get_or_init(|| {
        let saved = crate::cloud::secret_or("gsi-token", "");
        if !saved.is_empty() {
            return saved;
        }
        let token = uuid::Uuid::new_v4().simple().to_string();
        let _ = crate::cloud::store_secret("gsi-token", &token);
        token
    })
}

/// Bir GSI isteğini okur, belirtecini denetler ve yanıtlar. Hata: istemciye dönen HTTP durum kodu.
fn accept(mut stream: std::net::TcpStream, token: &str) -> Result<(String, Value), u16> {
    let result = read_request(&mut stream).and_then(|(path, body)| {
        let payload: Value = serde_json::from_slice(&body).unwrap_or_default();
        let sent = payload["auth"]["token"].as_str().unwrap_or("");
        if !token.is_empty() && sent == token { Ok((path, payload)) } else { Err(401) }
    });
    let code = result.as_ref().err().copied().unwrap_or(200);
    let _ = stream.write_all(format!("HTTP/1.1 {code} GSI\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes());
    result
}

fn status(text: String) -> GameEvent {
    GameEvent { subkind: String::new(),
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
        stats: None,

        ..Default::default()
    }
}

const GSI_MAX_BYTES: usize = 1_000_000;

fn read_request(stream: &mut std::net::TcpStream) -> Result<(String, Vec<u8>), u16> {
    // Süre isteğin tamamı içindir: damla damla yazan istemci tek iş parçacıklı dinleyiciyi tutamasın.
    let deadline = Instant::now() + Duration::from_secs(2);
    let mut read = |tmp: &mut [u8]| {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(408);
        }
        stream.set_read_timeout(Some(left)).ok();
        stream.read(tmp).map_err(|_| 408u16)
    };
    let mut buf = Vec::new();
    let mut tmp = [0u8; 8192];
    let header_end;
    loop {
        let n = read(&mut tmp)?;
        if n == 0 {
            return Err(400);
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos;
            break;
        }
        if buf.len() > GSI_MAX_BYTES {
            return Err(413);
        }
    }
    let header = String::from_utf8_lossy(&buf[..header_end]).to_string();
    // Oyunlar Origin göndermez; tarayıcı her siteler arası istekte gönderir. Web sayfaları sahte olay yollayamasın.
    if header.lines().any(|line| line.to_ascii_lowercase().starts_with("origin:")) {
        return Err(403);
    }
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
    if length > GSI_MAX_BYTES {
        return Err(413);
    }
    let mut body = buf[header_end + 4..].to_vec();
    while body.len() < length {
        let n = read(&mut tmp)?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(length);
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
    ace_sent: bool,
    seen: bool,
    team: String,
    stats: MatchStats,
    /// Global round evresi (izlerken de güncellenir): freezetime | live | over.
    round_phase: String,
    /// Bu round'daki kendi verilerimiz; round bitince `stats`e işlenir.
    r_kills: u32,
    r_damage: u32,
    r_assist: bool,
    r_died: bool,
    r_closed: bool,
    /// Bildirilen son ölüm sayısı: can 0, sayaç ve kamera değişimi aynı ölümü iki kez saydırmasın.
    deaths_told: u32,
    /// Maç sonu olayı gönderildi (skor ekranı bir kez kliplenir).
    ended: bool,
}

impl Cs2Track {
    /// Bir GSI yükündeki tüm olaylar; olay yoksa tek kalp atışı.
    fn push(&mut self, payload: &Value) -> Vec<GameEvent> {
        let Some(player) = payload.get("player") else { return Vec::new() };
        let map = payload
            .pointer("/map/name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let round = num(payload.pointer("/map/round"));
        // Ana menü: harita yok. Maç bitti ya da çıkıldı; son istatistiklerle kapat ve sıfırla.
        if map.is_empty() {
            let event = self.board("heartbeat", "", "", false);
            *self = Cs2Track::default();
            return vec![event];
        }
        // Yeni maç (harita değişti ya da round sayacı geri gitti): eski sayılar karışmasın.
        if self.seen && (map != self.map || round + 1 < self.round) {
            *self = Cs2Track::default();
        }
        let map_phase = payload.pointer("/map/phase").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let place = crate::people::pretty_map(&map);
        let place = if place.is_empty() { "CS2".to_string() } else { place };
        let mut out = Vec::new();
        // Ölüyken GSI `player` alanına izlenen oyuncuyu koyar; onun kill/asistleri bizim değil.
        let me = payload.pointer("/provider/steamid").and_then(|v| v.as_str()).unwrap_or("");
        let id = player.get("steamid").and_then(|v| v.as_str()).unwrap_or("");
        if !me.is_empty() && !id.is_empty() && id != me {
            observe_cs2(payload, player, &map);
            if !self.r_closed && self.round_phase == "live" {
                self.r_died = true;
            }
            // Can 0 karesi gelmeden kamera başkasına geçti: yine öldük.
            let fighting = matches!(payload.pointer("/round/phase").and_then(|v| v.as_str()), Some("live" | "over"));
            if self.seen && self.health > 0 && fighting {
                self.health = 0;
                self.deaths += 1;
                self.deaths_told = self.deaths;
                out.push(self.moment("death", "death", &format!("Ölüm - {place}"), &format!("{map} · raunt {round}"), 16));
            }
            self.round_tick(payload, &map_phase);
            out.extend(self.match_end(&map_phase, &map));
            if out.is_empty() {
                out.push(self.board("heartbeat", "", "", map_phase != "gameover"));
            }
            return out;
        }
        let state = player.get("state").cloned().unwrap_or(Value::Null);
        let stats = player.get("match_stats").cloned().unwrap_or(Value::Null);
        let kills = num(stats.get("kills").or_else(|| state.get("kills")));
        let deaths = num(stats.get("deaths").or_else(|| state.get("deaths")));
        let assists = num(stats.get("assists"));
        let round_kills = num(state.get("round_kills"));
        let round_hs = num(state.get("round_killhs"));
        let health = num(state.get("health"));
        let phase = payload
            .pointer("/round/phase")
            .or_else(|| payload.pointer("/map/phase"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let team = player.get("team").and_then(|v| v.as_str()).unwrap_or("");
        if !team.is_empty() {
            self.team = team.to_string();
        }
        self.stats.mvps = num(stats.get("mvps"));
        self.stats.score = num(stats.get("score"));
        let weapon = active_weapon(player);
        observe_cs2(payload, player, &map);
        if !self.seen {
            self.deaths_told = deaths;
            self.remember(kills, deaths, assists, round_kills, round_hs, health, round, &phase, &map);
            self.round_tick(payload, &map_phase);
            return vec![self.board("heartbeat", "", "", map_phase != "gameover")];
        }
        if !self.r_closed && map_phase != "warmup" {
            self.r_kills = self.r_kills.max(round_kills);
            self.r_damage = self.r_damage.max(num(state.get("round_totaldmg")));
            self.r_assist |= assists > self.assists;
            if health == 0 && matches!(self.round_phase.as_str(), "live" | "over") {
                self.r_died = true;
            }
        }
        if round != self.round || map != self.map {
            self.ace_sent = false;
        }
        // (tür, ayrıntılı kimlik, başlık, açıklama, süre)
        let mut picked: Vec<(&str, &str, String, String, u32)> = Vec::new();
        if round_kills >= 5 && !self.ace_sent && round_kills > self.round_kills {
            self.ace_sent = true;
            picked.push(("ace", "ace", format!("ACE - {place}"), format!("{map} · raunt {round}"), 30));
        } else if kills > self.kills || round_kills > self.round_kills {
            let knife = weapon.contains("knife") || weapon.contains("bayonet");
            let (sub, title) = cs2_kill(round_kills, round_hs > self.round_hs, knife, &place);
            picked.push(("kill", sub, title, format!("{weapon} · {map} · raunt {round}"), 20));
        }
        if assists > self.assists {
            picked.push(("assist", "assist", format!("Asist - {place}"), format!("{map} · raunt {round}"), 16));
        }
        let counted = deaths > self.deaths_told;
        if counted || (health == 0 && self.health > 0) {
            // Sayaç cana göre geç gelebilir; geldiğinde ikinci ölüm sayılmaz.
            self.deaths_told = if counted { deaths } else { deaths + 1 };
            picked.push(("death", "death", format!("Ölüm - {place}"), format!("{map} · raunt {round}"), 16));
        } else if health > 0 {
            self.deaths_told = deaths;
        }
        if round_hs > self.round_hs {
            self.total_hs += round_hs - self.round_hs;
        } else if round != self.round {
            self.total_hs += round_hs;
        }
        self.remember(kills, deaths, assists, round_kills, round_hs, health, round, &phase, &map);
        self.round_tick(payload, &map_phase);
        out.extend(picked.iter().map(|(kind, sub, title, detail, seconds)| self.moment(kind, sub, title, detail, *seconds)));
        out.extend(self.match_end(&map_phase, &map));
        if out.is_empty() {
            out.push(self.board("heartbeat", "", "", map_phase != "gameover"));
        }
        out
    }

    fn moment(&self, kind: &str, sub: &str, title: &str, detail: &str, seconds: u32) -> GameEvent {
        let mut event = self.board(kind, title, detail, true);
        event.seconds = seconds;
        event.subkind = sub.into();
        event
    }

    /// Maç bitti (skor ekranı): bir kez "matchend" olayı. Klip son raundu ve skor ekranını kapsar;
    /// montajcı bu klibi en sona koyar. Maç kaydı bir sonraki karede (in_match=false) kapanır.
    fn match_end(&mut self, map_phase: &str, map: &str) -> Option<GameEvent> {
        if map_phase != "gameover" || self.ended || !self.seen {
            return None;
        }
        self.ended = true;
        let place = crate::people::pretty_map(map);
        let place = if place.is_empty() { "CS2".to_string() } else { place };
        let result = match self.stats.result.as_str() {
            "win" => "Zafer",
            "loss" => "Mağlubiyet",
            _ => "Berabere",
        };
        let title = format!("Maç sonu · {result} {}-{} · {place}", self.stats.team_score, self.stats.enemy_score);
        let mut event = self.board("matchend", &title, map, true);
        event.subkind = "matchend".into();
        Some(event)
    }

    /// Round sonu ve maç sonu: kendi round verilerimizi işler, skoru ve sonucu günceller.
    fn round_tick(&mut self, payload: &Value, map_phase: &str) {
        let round_phase = payload.pointer("/round/phase").and_then(|v| v.as_str()).unwrap_or("");
        let ct = num(payload.pointer("/map/team_ct/score"));
        let t = num(payload.pointer("/map/team_t/score"));
        let (ours, theirs) = match self.team.as_str() {
            "CT" => (ct, t),
            "T" => (t, ct),
            _ => (self.stats.team_score, self.stats.enemy_score),
        };
        self.stats.team_score = ours;
        self.stats.enemy_score = theirs;
        if map_phase == "warmup" {
            self.round_phase = round_phase.to_string();
            return;
        }
        if round_phase == "over" && self.round_phase != "over" && !self.r_closed {
            self.close_round();
        }
        if matches!(round_phase, "freezetime" | "live") && self.r_closed {
            self.r_kills = 0;
            self.r_damage = 0;
            self.r_assist = false;
            self.r_died = false;
            self.r_closed = false;
        }
        if !round_phase.is_empty() {
            self.round_phase = round_phase.to_string();
        }
        if map_phase == "gameover" {
            if !self.r_closed && self.stats.rounds < ct + t {
                self.close_round();
            }
            self.stats.result = match ours.cmp(&theirs) {
                std::cmp::Ordering::Greater => "win",
                std::cmp::Ordering::Less => "loss",
                std::cmp::Ordering::Equal => "draw",
            }
            .into();
        }
    }

    fn close_round(&mut self) {
        self.r_closed = true;
        self.stats.rounds += 1;
        self.stats.damage += self.r_damage;
        if self.r_kills > 0 || self.r_assist || !self.r_died {
            self.stats.kast_rounds += 1;
        }
        if self.r_kills > 0 {
            self.stats.multi_kills[(self.r_kills.min(5) - 1) as usize] += 1;
        }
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
        GameEvent { subkind: String::new(),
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
            stats: self.seen.then(|| self.stats.clone()),

            ..Default::default()
        }
    }
}

/// CS2 öldürmesinin ayrıntılı kimliği (Medal: 2K/3K/4K, Headshot, bıçak) ve başlığı. Demo da bunu kullanır.
pub(crate) fn cs2_kill(round_kills: u32, headshot: bool, knife: bool, place: &str) -> (&'static str, String) {
    if round_kills >= 2 {
        (match round_kills { 2 => "2k", 3 => "3k", _ => "4k" }, format!("{round_kills}K - {place}"))
    } else if headshot {
        ("headshot", format!("Headshot - {place}"))
    } else if knife {
        ("knife", format!("Bıçak - {place}"))
    } else {
        ("kill", format!("Kill - {place}"))
    }
}

/// Maç kadrosu: kendimiz (provider), ölüyken izlenen takım arkadaşı ve varsa `allplayers`.
fn observe_cs2(payload: &Value, player: &Value, map: &str) {
    const GAME: &str = "Counter-Strike 2";
    if map.is_empty() {
        return;
    }
    let mode = payload.pointer("/map/mode").and_then(|v| v.as_str()).unwrap_or("");
    crate::people::begin_match(GAME, map, mode);
    let me = payload.pointer("/provider/steamid").and_then(|v| v.as_str()).unwrap_or("");
    let id = player.get("steamid").and_then(|v| v.as_str()).unwrap_or("");
    let name = player.get("name").and_then(|v| v.as_str()).unwrap_or("");
    let team = player.get("team").and_then(|v| v.as_str()).unwrap_or("");
    if !me.is_empty() && id == me {
        crate::people::set_me(GAME, me, team);
    } else if !id.is_empty() {
        crate::people::set_me(GAME, me, "");
        crate::people::observe(GAME, name, id, team);
    }
    if let Some(all) = payload.get("allplayers").and_then(|v| v.as_object()) {
        for (steamid, other) in all {
            let name = other.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let team = other.get("team").and_then(|v| v.as_str()).unwrap_or("");
            if steamid == me {
                crate::people::set_me(GAME, me, team);
            } else {
                crate::people::observe(GAME, name, steamid, team);
            }
        }
    }
}

#[derive(Default)]
struct DotaTrack {
    /// Envanterde Aegis var mı (alındığı an olay olur)
    aegis: bool,
    kills: u32,
    deaths: u32,
    assists: u32,
    seen: bool,
    map: String,
}

impl DotaTrack {
    /// Bir GSI yükündeki tüm olaylar; olay yoksa tek kalp atışı.
    fn push(&mut self, payload: &Value) -> Vec<GameEvent> {
        let Some(player) = payload.get("player") else { return Vec::new() };
        let kills = num(player.get("kills"));
        let deaths = num(player.get("deaths"));
        let assists = num(player.get("assists"));
        let map = payload.pointer("/map/name").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let state = payload.pointer("/map/game_state").and_then(|v| v.as_str()).unwrap_or("");
        let in_match = state.contains("GAME_IN_PROGRESS") || state.contains("PRE_GAME");
        let has_aegis = payload
            .get("items")
            .and_then(|v| v.as_object())
            .is_some_and(|items| items.values().any(|i| i.get("name").and_then(|n| n.as_str()) == Some("item_aegis")));
        let aegis_now = self.seen && has_aegis && !self.aegis;
        self.aegis = has_aegis;
        let happened = [
            ("objective", "Aegis alındı - Dota 2", 18, u32::from(aegis_now)),
            // Aynı yükte gelen çift öldürme iki olaydır; seri (Double Kill…) olay sayısından bulunur.
            ("kill", "Dota 2 öldürme", 18, kills.saturating_sub(self.kills).min(5)),
            ("death", "Dota 2 ölüm", 16, u32::from(deaths > self.deaths)),
            ("assist", "Dota 2 asist", 16, u32::from(assists > self.assists)),
        ];
        let known = std::mem::replace(&mut self.seen, true);
        self.kills = kills;
        self.deaths = deaths;
        self.assists = assists;
        self.map = map;
        let mut out: Vec<GameEvent> = happened
            .into_iter()
            .filter(|_| known)
            .flat_map(|(kind, title, seconds, times)| (0..times).map(move |_| (kind, title, seconds)))
            .map(|(kind, title, seconds)| self.event(kind, title, &self.map, seconds, true))
            .collect();
        for event in out.iter_mut().filter(|e| e.kind == "objective") {
            event.subkind = "aegis_picked".into();
        }
        if out.is_empty() {
            out.push(self.event("heartbeat", "", &self.map, 0, in_match));
        }
        out
    }

    fn event(&self, kind: &str, title: &str, detail: &str, seconds: u32, in_match: bool) -> GameEvent {
        GameEvent { subkind: String::new(),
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
            stats: None,

            ..Default::default()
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
    let mut lol = LolTrack::default();
    loop {
        thread::sleep(Duration::from_millis(700));
        // LoL açık değilken yerel API'ye bağlanmayı deneme (başka oyun oynanırken boşa iş).
        if !lol.active && !crate::games::is_open("League of Legends") {
            thread::sleep(Duration::from_secs(3));
            continue;
        }
        let response = client
            .get("https://127.0.0.1:2999/liveclientdata/allgamedata")
            .send();
        let Ok(response) = response else {
            if let Some(event) = lol.miss() {
                on_event(event);
            }
            continue;
        };
        let Ok(data) = response.json::<Value>() else {
            continue;
        };
        lol.push(&data).into_iter().for_each(|event| on_event(event));
    }
}

/// Art arda bu kadar yanıtsız istekten sonra maç kapanmış sayılır (yaklaşık 5 sn).
const LOL_MISSES: u32 = 5;

#[derive(Default)]
struct LolTrack {
    active: bool,
    misses: u32,
    seen: std::collections::HashSet<u64>,
    name: String,
    team: String,
    kills: u32,
    deaths: u32,
    assists: u32,
}

impl LolTrack {
    /// Yerel API yanıt vermedi. Oyun takılınca tek istek düşebilir; maç hemen kapatılmaz.
    fn miss(&mut self) -> Option<GameEvent> {
        self.misses += 1;
        if !self.active || self.misses < LOL_MISSES {
            return None;
        }
        self.active = false;
        self.seen.clear();
        Some(lol_event("heartbeat", "", 0, self.kills, self.deaths, self.assists, false))
    }

    fn push(&mut self, data: &Value) -> Vec<GameEvent> {
        self.misses = 0;
        // API her yanıtta maçın bütün olaylarını yollar; bağlandığımız andan öncekiler geçmiştir.
        let history = !self.active;
        if history {
            self.active = true;
            self.name = data
                .pointer("/activePlayer/riotIdGameName")
                .or_else(|| data.pointer("/activePlayer/summonerName"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            self.team = player_team(data, &self.name);
        }
        let name = self.name.clone();
        {
            const GAME: &str = "League of Legends";
            let mode = data.pointer("/gameData/gameMode").and_then(|v| v.as_str()).unwrap_or("");
            let map = data.pointer("/gameData/mapName").and_then(|v| v.as_str()).unwrap_or("");
            crate::people::begin_match(GAME, map, mode);
            crate::people::set_me(GAME, &name, &self.team);
            for player in data.get("allPlayers").and_then(|v| v.as_array()).into_iter().flatten() {
                let riot = player.get("riotIdGameName").and_then(|v| v.as_str()).unwrap_or("");
                let summoner = player.get("summonerName").and_then(|v| v.as_str()).unwrap_or("");
                let shown = if riot.is_empty() { summoner } else { riot };
                let other_team = player.get("team").and_then(|v| v.as_str()).unwrap_or("");
                if !same_player(player, &name) {
                    crate::people::observe(GAME, shown, shown, other_team);
                }
            }
        }
        if let Some(scores) = data
            .get("allPlayers")
            .and_then(|v| v.as_array())
            .and_then(|players| players.iter().find(|p| same_player(p, &name)))
        {
            self.kills = num(scores.get("scores").and_then(|s| s.get("kills")));
            self.deaths = num(scores.get("scores").and_then(|s| s.get("deaths")));
            self.assists = num(scores.get("scores").and_then(|s| s.get("assists")));
        }
        let events = data.pointer("/events/Events").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        let mut out = Vec::new();
        for ev in events {
            let id = ev.get("EventID").and_then(|v| v.as_u64()).unwrap_or(0);
            if !self.seen.insert(id) || history {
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
                Some(("kill", "kill", format!("LoL öldürme · {victim}"), 20))
            } else if event_name == "ChampionKill" && mine(victim) {
                Some(("death", "death", format!("LoL ölüm · {killer}"), 16))
            } else if event_name == "ChampionKill" && assisted {
                Some(("assist", "assist", format!("LoL asist · {victim}"), 16))
            } else if event_name == "Multikill" && mine(killer) {
                let streak = num(ev.get("KillStreak"));
                let (label, sub) = match streak {
                    5.. => ("LoL pentakill", "penta_kill"),
                    4 => ("LoL quadra", "quadra_kill"),
                    3 => ("LoL triple", "triple_kill"),
                    _ => ("LoL double kill", "double_kill"),
                };
                let kind = if streak >= 5 { "ace" } else { "kill" };
                Some((kind, sub, label.to_string(), 28))
            } else if event_name == "Ace" {
                let acing = ev.get("AcingTeam").and_then(|v| v.as_str()).unwrap_or("");
                if !self.team.is_empty() && acing == self.team {
                    Some(("ace", "ace", "LoL ace".into(), 24))
                } else {
                    None
                }
            } else if matches!(event_name, "DragonKill" | "BaronKill" | "HeraldKill" | "HordeKill") && (mine(killer) || assisted) {
                let (label, base) = match event_name {
                    "BaronKill" => ("LoL baron", "baron"),
                    "HeraldKill" => ("LoL Herald", "herald"),
                    "HordeKill" => ("LoL Voidgrub", "voidgrub"),
                    _ => ("LoL ejder", "dragon"),
                };
                let stolen = ev.get("Stolen").map(|v| v.as_bool() == Some(true) || v.as_str() == Some("True")).unwrap_or(false);
                let title = if stolen { format!("{label} çalma") } else { label.to_string() };
                let sub = match (base, stolen) {
                    ("baron", true) => "baron_steal",
                    ("baron", false) => "baron_kill",
                    ("herald", true) => "herald_steal",
                    ("herald", false) => "herald_kill",
                    ("voidgrub", true) => "voidgrub_steal",
                    ("voidgrub", false) => "voidgrub_kill",
                    (_, true) => "dragon_steal",
                    _ => "dragon_kill",
                };
                Some(("objective", sub, title, 18))
            } else if matches!(event_name, "TurretKilled" | "InhibKilled") && (mine(killer) || assisted) {
                let (label, sub) = if event_name == "InhibKilled" { ("LoL inhibitör yıkıldı", "inhibitor") } else { ("LoL kule yıkıldı", "turret") };
                Some(("objective", sub, label.into(), 16))
            } else {
                None
            };
            if let Some((kind, sub, title, seconds)) = built {
                let mut event = lol_event(kind, &title, seconds, self.kills, self.deaths, self.assists, true);
                event.subkind = sub.to_string();
                out.push(event);
            }
        }
        if out.is_empty() {
            out.push(lol_event("heartbeat", "", 0, self.kills, self.deaths, self.assists, true));
        }
        out
    }
}

fn lol_event(kind: &str, title: &str, seconds: u32, kills: u32, deaths: u32, assists: u32, in_match: bool) -> GameEvent {
    GameEvent { subkind: String::new(),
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
        stats: None,

        ..Default::default()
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

/// Bulunan oyunlar için (cfg yolu, içerik) listesi.
fn gsi_files(port: u16, token: &str) -> Vec<(PathBuf, String)> {
    let (cs2, dota) = gsi_texts(port, token);
    let mut files = Vec::new();
    for library in steam_libraries() {
        let cs2_dir = library.join("steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg");
        if cs2_dir.is_dir() {
            files.push((cs2_dir.join("gamestate_integration_axt.cfg"), cs2.clone()));
        }
        let dota_dir = library.join("steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration");
        if dota_dir.parent().is_some_and(|parent| parent.is_dir()) {
            files.push((dota_dir.join("gamestate_integration_axt.cfg"), dota.clone()));
        }
    }
    files
}

/// CS2 ve Dota 2 cfg metinleri.
fn gsi_texts(port: u16, token: &str) -> (String, String) {
    let cs2 = gsi_cfg(
        "AxT Capture CS2",
        &format!("http://127.0.0.1:{port}/gsi/cs2"),
        token,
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
        token,
        r#""provider" "1"
   "map" "1"
   "player" "1"
   "items" "1""#,
    );
    (cs2, dota)
}

fn files_setup(files: &[(PathBuf, String)]) -> Setup {
    if files.is_empty() {
        Setup::NotFound("Oyun Steam kütüphanelerinde bulunamadı.".into())
    } else if files.iter().all(|(path, text)| fs::read_to_string(path).is_ok_and(|now| now == *text)) {
        Setup::Ready
    } else {
        Setup::Missing("Oyunun veri yollaması için gereken GSI dosyası yok.".into())
    }
}

/// Bu oyunun cfg dosyaları (CS2 ya da Dota 2).
fn game_files(port: u16, game: &str) -> Vec<(PathBuf, String)> {
    let dota = game == "Dota 2";
    gsi_files(port, gsi_token()).into_iter().filter(|(path, _)| path.to_string_lossy().contains("dota 2 beta") == dota).collect()
}

pub fn gsi_setup(port: u16, game: &str) -> Setup {
    match files_setup(&game_files(port, game)) {
        Setup::Ready if PORT_BUSY.load(std::sync::atomic::Ordering::Relaxed) => {
            Setup::Blocked(format!("Oyun verisinin geldiği {port} numaralı bağlantı noktasını başka bir program kullanıyor."))
        }
        setup => setup,
    }
}

/// Oyunun olay kaynağını kurar (GSI cfg'si ya da Rocket League Stats API ayarı) ve sonucu dosyadan doğrular.
pub fn install_hook(port: u16, game: &str) -> Result<(), String> {
    let setup = if game == "Rocket League" {
        let roots = steam_libraries();
        crate::rocket_league::enable_stats_api(&roots);
        crate::rocket_league::setup(&roots)
    } else {
        let files = game_files(port, game);
        for (path, text) in &files {
            fs::create_dir_all(path.parent().unwrap_or(path)).map_err(|e| e.to_string())?;
            fs::write(path, text).map_err(|e| format!("{} yazılamadı: {e}", path.display()))?;
        }
        if files.is_empty() {
            let (cs2, dota) = gsi_texts(port, gsi_token());
            let sample = default_output_dir().join("gamestate_integration_axt.cfg");
            fs::create_dir_all(default_output_dir()).ok();
            fs::write(&sample, if game == "Dota 2" { dota } else { cs2 }).map_err(|e| e.to_string())?;
            return Err(format!("{game} Steam kütüphanelerinde bulunamadı. Örnek cfg şuraya yazıldı: {}", sample.display()));
        }
        files_setup(&files)
    };
    match setup {
        Setup::Ready | Setup::Blocked(_) => Ok(()),
        Setup::Missing(_) => Err("Oyunun ayar dosyası değiştirilemedi. Uygulamayı yönetici olarak çalıştırıp yeniden dene.".into()),
        Setup::NotFound(reason) => Err(reason),
    }
}

/// Daha önce kurduğumuz cfg'leri güncel içeriğe getirir (eski sürümler belirteçsiz yazıyordu); yenisini kurmaz.
fn refresh_cfgs(files: &[(PathBuf, String)]) {
    for (path, text) in files {
        if fs::read_to_string(path).is_ok_and(|old| old != *text) {
            let _ = fs::write(path, text);
        }
    }
}

fn gsi_cfg(title: &str, uri: &str, token: &str, data: &str) -> String {
    format!(
        "\"{title}\"\n{{\n \"uri\" \"{uri}\"\n \"timeout\" \"5.0\"\n \"buffer\" \"0.1\"\n \"throttle\" \"0.1\"\n \"heartbeat\" \"30.0\"\n \"auth\"\n {{\n   \"token\" \"{token}\"\n }}\n \"data\"\n {{\n   {data}\n }}\n}}\n"
    )
}

pub(crate) fn steam_libraries() -> Vec<PathBuf> {
    // Steam başka diske kurulmuş olabilir; yeri kayıt defterinde yazar.
    static STEAM: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();
    let mut roots = vec![
        PathBuf::from(r"C:\Program Files (x86)\Steam"),
        PathBuf::from(r"C:\Program Files\Steam"),
    ];
    roots.extend(STEAM.get_or_init(crate::people::steam_root).clone());
    for text in roots.clone().iter().filter_map(|root| fs::read_to_string(root.join("steamapps/libraryfolders.vdf")).ok()) {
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// İsteği gerçek soketten yollar: (dinleyicinin sonucu, istemciye giden yanıt).
    fn gsi_send(head: &str, body: &str) -> (Result<(String, Value), u16>, String) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let request = format!("POST /gsi HTTP/1.1\r\nHost: x\r\n{head}\r\n{body}");
        let client = std::thread::spawn(move || {
            let mut stream = std::net::TcpStream::connect(addr).unwrap();
            stream.write_all(request.as_bytes()).unwrap();
            stream.shutdown(std::net::Shutdown::Write).unwrap();
            let mut reply = String::new();
            let _ = stream.read_to_string(&mut reply);
            reply
        });
        let (stream, _) = listener.accept().unwrap();
        (accept(stream, "gizli"), client.join().unwrap())
    }

    fn gsi_post(extra: &str, body: &str) -> (Result<(String, Value), u16>, String) {
        gsi_send(&format!("{extra}Content-Length: {}\r\n", body.len()), body)
    }

    #[test]
    fn gsi_rejects_browser_requests() {
        let body = r#"{"auth":{"token":"gizli"}}"#;
        assert!(gsi_post("", body).0.is_ok());
        assert!(gsi_post("Origin: https://kotu.example\r\n", body).0.is_err());
    }

    #[test]
    fn gsi_requires_our_token() {
        let (ok, reply) = gsi_post("", r#"{"auth":{"token":"gizli"},"map":{}}"#);
        assert_eq!(ok.unwrap().0, "/gsi");
        assert!(reply.starts_with("HTTP/1.1 200"), "{reply}");
        for body in [r#"{"map":{}}"#, r#"{"auth":{"token":"baska"}}"#, r#"{"auth":{"token":""}}"#, "bozuk"] {
            let (result, reply) = gsi_post("", body);
            assert!(result.is_err(), "{body}");
            assert!(reply.starts_with("HTTP/1.1 401"), "{body}: {reply}");
        }
    }

    #[test]
    fn gsi_rejects_oversized_body() {
        let (result, reply) = gsi_send("Content-Length: 2000000\r\n", r#"{"auth":{"token":"gizli"}}"#);
        assert!(result.is_err());
        assert!(reply.starts_with("HTTP/1.1 413"), "{reply}");
    }

    /// Damla damla yazan istemci dinleyiciyi toplam süreden uzun tutamaz.
    #[test]
    fn gsi_slow_client_is_cut_off() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            let mut stream = std::net::TcpStream::connect(addr).unwrap();
            for _ in 0..50 {
                if stream.write_all(b"x").is_err() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        });
        let (stream, _) = listener.accept().unwrap();
        let started = std::time::Instant::now();
        assert!(accept(stream, "gizli").is_err());
        assert!(started.elapsed() < Duration::from_secs(3), "{:?}", started.elapsed());
    }

    /// Kurulu eski cfg (belirteçsiz) yenilenir; kurulmamış oyuna dosya yazılmaz.
    #[test]
    fn stale_gsi_cfg_is_refreshed_only_where_installed() {
        let dir = std::env::temp_dir().join(format!("axt-gsi-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let (old, absent) = (dir.join("eski.cfg"), dir.join("yok.cfg"));
        fs::write(&old, "eski").unwrap();
        let cfg = gsi_cfg("AxT", "http://127.0.0.1:1/gsi", "gizli", "\"map\" \"1\"");
        assert!(cfg.contains("\"auth\"") && cfg.contains("\"token\" \"gizli\""), "{cfg}");
        refresh_cfgs(&[(old.clone(), cfg.clone()), (absent.clone(), cfg.clone())]);
        assert_eq!(fs::read_to_string(&old).unwrap(), cfg);
        assert!(!absent.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    /// Olaysız ama sağlıklı maç "kaynak sustu" sayılıp gereksiz oturum kaydı başlatmamalı.
    #[test]
    fn healthy_quiet_source_counts_as_feed() {
        let from = |kind: &str, source: &str| GameEvent { kind: kind.into(), source: source.into(), ..status(String::new()) };
        assert!(is_feed(&from("heartbeat", "cs2-gsi")));
        assert!(is_feed(&from("kill", "cs2-gsi")));
        assert!(!is_feed(&from("heartbeat", "pencere")), "pencerenin açık olması kaynak değildir");
        assert!(!is_feed(&status("GSI dinleniyor".into())), "dinleyici açıldı diye oyun veri yolluyor sayılmaz");
        for source in ["ses-oyun", "ses-mikrofon", "test"] {
            assert!(!is_feed(&from("highlight", source)), "{source}: bizden gelen olay, oyunun veri yolladığını göstermez");
        }
    }

    /// Durum rozeti: oyun ne zamandır açık, kaynağından en son ne zaman veri geldi?
    #[test]
    fn feed_is_tracked_per_game() {
        let from = |game: &str, source: &str| GameEvent { kind: "heartbeat".into(), game: game.into(), source: source.into(), ..Default::default() };
        let start = Instant::now();
        let at = |s: u64| start + Duration::from_secs(s);
        let secs = Duration::from_secs;
        let mut feeds = Feeds::default();
        for s in (0..=20).step_by(2) {
            feeds.note(&from("Dota 2", "pencere"), at(s));
        }
        feeds.note(&from("Dota 2", "dota-gsi"), at(12));
        feeds.note(&from("VALORANT", "ses-oyun"), at(12));
        assert_eq!(feeds.of("Dota 2", at(20)), (Some(secs(20)), Some(secs(8))));
        assert_eq!(feeds.of("VALORANT", at(20)), (None, None));
        assert_eq!(feeds.of("Dota 2", at(60)), (None, Some(secs(48))), "oyun kapandı");
        feeds.note(&from("Dota 2", "pencere"), at(100));
        assert_eq!(feeds.of("Dota 2", at(101)).0, Some(secs(1)), "yeniden açılınca süre baştan başlar");
    }

    #[test]
    fn missing_or_foreign_cfg_is_reported() {
        let dir = std::env::temp_dir().join(format!("axt-gsi-setup-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let files = vec![(dir.join("a.cfg"), "yeni".to_string())];
        assert!(matches!(files_setup(&files), Setup::Missing(_)));
        fs::write(&files[0].0, "eski").unwrap();
        assert!(matches!(files_setup(&files), Setup::Missing(_)));
        fs::write(&files[0].0, "yeni").unwrap();
        assert_eq!(files_setup(&files), Setup::Ready);
        assert!(matches!(files_setup(&[]), Setup::NotFound(_)));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn busy_port_is_retried_until_free() {
        let other = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = other.local_addr().unwrap().port();
        let told = std::sync::Arc::new(std::sync::atomic::AtomicU32::new(0));
        let count = std::sync::Arc::clone(&told);
        let job = thread::spawn(move || {
            bind_retry(port, Duration::from_millis(20), |_| { count.fetch_add(1, std::sync::atomic::Ordering::SeqCst); })
        });
        thread::sleep(Duration::from_millis(150));
        drop(other);
        assert_eq!(job.join().unwrap().local_addr().unwrap().port(), port, "port boşalınca dinlemeye başlamalı");
        assert_eq!(told.load(std::sync::atomic::Ordering::SeqCst), 1, "uyarı her denemede yinelenmemeli");
    }

    #[test]
    fn silence_is_reported_only_for_steady_sources() {
        for game in ["Counter-Strike 2", "Dota 2", "League of Legends"] {
            assert!(silence_hint(game).is_some_and(|t| t.contains(game)), "{game}");
        }
        for game in ["Minecraft", "War Thunder", "VALORANT", "Masaüstü", ""] {
            assert!(silence_hint(game).is_none(), "{game}: olaysız geçen süre arıza değildir");
        }
    }

    /// Takipçinin okuduğu her bölüm cfg'de istenmeli; istenmeyen bölümü oyun hiç yollamaz.
    #[test]
    fn dota_cfg_asks_for_items() {
        let (_, dota) = gsi_texts(3000, "t");
        for part in ["map", "player", "items"] {
            assert!(dota.contains(&format!("\"{part}\" \"1\"")), "{part}");
        }
    }

    #[test]
    fn dota_reports_every_kill_in_one_payload() {
        let state = |kills: u32| json!({ "map": { "name": "start", "game_state": "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS" }, "player": { "kills": kills, "deaths": 0, "assists": 0 } });
        let mut track = DotaTrack::default();
        track.push(&state(1));
        assert_eq!(kinds(&track.push(&state(3))), ["kill", "kill"]);
        assert_eq!(kinds(&track.push(&state(3))), ["heartbeat"]);
    }

    fn cs2(player: &str, kills: u32, assists: u32) -> Value {
        json!({
            "provider": { "steamid": "me" },
            "map": { "name": "de_dust2", "round": 3, "phase": "live" },
            "round": { "phase": "live" },
            "player": {
                "steamid": player,
                "name": player,
                "team": "CT",
                "state": { "health": 100, "round_kills": kills, "round_killhs": 0 },
                "match_stats": { "kills": kills, "deaths": 0, "assists": assists }
            }
        })
    }

    #[test]
    fn cs2_ignores_spectated_player_kills() {
        let mut track = Cs2Track::default();
        track.push(&cs2("me", 0, 0));
        // Canlı rauntta kamera takım arkadaşına geçti: öldük. Onun sayıları bizim değil.
        let spectated = track.push(&cs2("mate", 4, 2));
        assert_eq!(kinds(&spectated), ["death"]);
        assert_eq!((spectated[0].kills, spectated[0].assists), (0, 0));
        assert_eq!(kinds(&track.push(&cs2("mate", 5, 3))), ["heartbeat"]);
        assert_eq!(kinds(&track.push(&cs2("me", 1, 0))), ["kill"]);
        assert_eq!(kinds(&track.push(&cs2("me", 1, 1))), ["assist"]);
        assert_eq!(kinds(&track.push(&cs2("me", 2, 2))), ["kill", "assist"]);
        assert_eq!(kinds(&track.push(&cs2("me", 2, 2))), ["heartbeat"]);
    }

    fn kinds(events: &[GameEvent]) -> Vec<&str> {
        events.iter().map(|e| e.kind.as_str()).collect()
    }

    /// Canlı rauntta kendi karemiz: (öldürme, ölüm, asist, raunt öldürmesi, can).
    fn own(kills: u32, deaths: u32, assists: u32, round_kills: u32, health: u32) -> Value {
        frame("me", "live", "live", 0, 0, (kills, deaths, assists, round_kills, health, 0))
    }

    #[test]
    fn cs2_reports_everything_in_one_payload() {
        let mut t = Cs2Track::default();
        t.push(&own(0, 0, 0, 0, 100));
        // Takas: öldürme, asist ve ölüm aynı GSI yükünde.
        assert_eq!(kinds(&t.push(&own(1, 1, 1, 1, 0))), ["kill", "assist", "death"]);
        assert_eq!(kinds(&t.push(&own(1, 1, 1, 1, 0))), ["heartbeat"]);
    }

    #[test]
    fn cs2_death_is_reported_once_however_it_arrives() {
        // Can 0 karesi kaçtı (hemen doğma): yalnızca sayaç arttı.
        let mut t = Cs2Track::default();
        t.push(&own(0, 0, 0, 0, 100));
        assert_eq!(kinds(&t.push(&own(0, 1, 0, 0, 100))), ["death"]);
        assert_eq!(kinds(&t.push(&own(0, 1, 0, 0, 100))), ["heartbeat"]);
        // Sayaç bir kare geç geldi: ikinci ölüm değil.
        assert_eq!(kinds(&t.push(&own(0, 1, 0, 0, 0))), ["death"]);
        assert_eq!(kinds(&t.push(&own(0, 2, 0, 0, 0))), ["heartbeat"]);
        // GSI can 0 karesi yollamadan izlenen oyuncuya geçti; sayaç sonraki rauntta görünüyor.
        t.push(&own(0, 2, 0, 0, 100));
        assert_eq!(kinds(&t.push(&frame("mate", "live", "live", 0, 0, (5, 0, 0, 1, 100, 0)))), ["death"]);
        assert_eq!(kinds(&t.push(&frame("me", "live", "freezetime", 0, 1, (0, 3, 0, 0, 100, 0)))), ["heartbeat"]);
        // Raunt başı hazırlığında başkasını görmek ölüm değildir.
        assert_eq!(kinds(&t.push(&frame("mate", "live", "freezetime", 0, 1, (5, 0, 0, 0, 100, 0)))), ["heartbeat"]);
    }

    #[test]
    fn dota_reports_everything_in_one_payload() {
        let frame = |kills: u32, deaths: u32, assists: u32| {
            json!({ "map": { "name": "start", "game_state": "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS" },
                    "player": { "kills": kills, "deaths": deaths, "assists": assists } })
        };
        let mut t = DotaTrack::default();
        assert_eq!(kinds(&t.push(&frame(3, 1, 4))), ["heartbeat"], "maç ortasında bağlanınca eski sayılar olay değildir");
        assert_eq!(kinds(&t.push(&frame(4, 2, 5))), ["kill", "death", "assist"]);
        assert_eq!(kinds(&t.push(&frame(4, 2, 5))), ["heartbeat"]);
        assert_eq!(kinds(&t.push(&frame(4, 3, 5))), ["death"]);
    }

    /// LoL yerel API yanıtı: olaylar (kimlik, öldüren, ölen, asist yapan) maç başından beri birikir.
    fn lol(events: &[(u64, &str, &str, &str)]) -> Value {
        let events: Vec<Value> = events
            .iter()
            .map(|(id, killer, victim, assister)| json!({ "EventID": id, "EventName": "ChampionKill", "KillerName": killer, "VictimName": victim, "Assisters": [assister] }))
            .collect();
        json!({
            "activePlayer": { "riotIdGameName": "ben" },
            "allPlayers": [{ "riotIdGameName": "ben", "team": "ORDER", "scores": { "kills": 1, "deaths": 1, "assists": 1 } }],
            "events": { "Events": events }
        })
    }

    #[test]
    fn lol_does_not_replay_old_events() {
        let mut t = LolTrack::default();
        let mut feed = vec![(1, "ben", "x", ""), (2, "y", "ben", "")];
        assert_eq!(kinds(&t.push(&lol(&feed))), ["heartbeat"], "maç ortasında bağlanınca geçmiş kliplenmez");
        feed.push((3, "ben", "z", ""));
        feed.push((4, "dost", "z", "ben"));
        feed.push((5, "z", "ben", ""));
        assert_eq!(kinds(&t.push(&lol(&feed))), ["kill", "assist", "death"]);
        // Tek yanıtsız istek maçı kapatmaz, o sırada olan öldürme kaybolmaz.
        assert!(t.miss().is_none());
        feed.push((6, "ben", "w", ""));
        assert_eq!(kinds(&t.push(&lol(&feed))), ["kill"]);
        // Oyun gerçekten kapandı: maç bir kez kapanır, geri dönülürse geçmiş yine kliplenmez.
        let closed: Vec<GameEvent> = (0..10).filter_map(|_| t.miss()).collect();
        assert_eq!(closed.len(), 1);
        assert!(!closed[0].in_match);
        assert_eq!(kinds(&t.push(&lol(&feed))), ["heartbeat"]);
    }

    /// Bir GSI karesi: kim izleniyor, round evresi, skor ve kendi sayılarımız.
    fn frame(player: &str, map_phase: &str, round_phase: &str, ct: u32, t: u32, s: (u32, u32, u32, u32, u32, u32)) -> Value {
        let (kills, deaths, assists, round_kills, health, dmg) = s;
        json!({
            "provider": { "steamid": "me" },
            "map": { "name": "de_mirage", "round": ct + t, "phase": map_phase,
                     "team_ct": { "score": ct }, "team_t": { "score": t } },
            "round": { "phase": round_phase },
            "player": {
                "steamid": player, "name": player, "team": "CT",
                "state": { "health": health, "round_kills": round_kills, "round_killhs": 0, "round_totaldmg": dmg },
                "match_stats": { "kills": kills, "deaths": deaths, "assists": assists, "mvps": 1, "score": 9 }
            }
        })
    }

    #[test]
    fn cs2_collects_round_stats_and_keeps_them_in_menu() {
        let mut t = Cs2Track::default();
        // Round 1: 2 kill, 150 hasar, hayatta.
        t.push(&frame("me", "live", "freezetime", 0, 0, (0, 0, 0, 0, 100, 0)));
        t.push(&frame("me", "live", "live", 0, 0, (2, 0, 0, 2, 100, 150)));
        t.push(&frame("me", "live", "over", 1, 0, (2, 0, 0, 2, 100, 150)));
        // Round 2: öldük, takım arkadaşını izlerken o 3 kill aldı.
        t.push(&frame("me", "live", "freezetime", 1, 0, (2, 0, 0, 0, 100, 0)));
        t.push(&frame("me", "live", "live", 1, 0, (2, 1, 0, 0, 0, 40)));
        t.push(&frame("mate", "live", "live", 1, 0, (9, 0, 0, 3, 100, 300)));
        t.push(&frame("mate", "live", "over", 1, 1, (9, 0, 0, 3, 100, 300)));
        // Maç sonu: önce skor ekranı klibi (maç hâlâ açık), sonraki karede maç kapanır.
        let scene = t.push(&frame("me", "gameover", "over", 1, 1, (2, 1, 0, 0, 100, 0))).remove(0);
        assert_eq!(scene.kind, "matchend");
        assert!(scene.in_match);
        assert_eq!(scene.title, "Maç sonu · Berabere 1-1 · Mirage");
        let end = t.push(&frame("me", "gameover", "over", 1, 1, (2, 1, 0, 0, 100, 0))).remove(0);
        assert!(!end.in_match);
        assert_eq!(end.kind, "heartbeat", "maç sonu bir kez kliplenir");
        let stats = end.stats.unwrap();
        assert_eq!((stats.rounds, stats.damage, stats.kast_rounds), (2, 190, 1));
        assert_eq!(stats.multi_kills, [0, 1, 0, 0, 0]);
        assert_eq!((stats.team_score, stats.enemy_score, stats.result.as_str()), (1, 1, "draw"));
        // Menüye dönüş: istatistikler sıfırlanmadan kapanış olayında gelir.
        let menu = t.push(&json!({ "provider": { "steamid": "me" }, "player": { "steamid": "me" } })).remove(0);
        assert!(!menu.in_match);
        assert_eq!((menu.kills, menu.deaths), (2, 1));
        assert_eq!(menu.stats.unwrap().rounds, 2);
    }
}
