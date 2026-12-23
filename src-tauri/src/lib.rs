#[cfg(test)]
mod olcum;
mod audio_mix;
mod affinity;
mod asset_scope;
mod assets;
mod autoedit;
mod auto_events;
mod auto_status;
mod capture;
mod cleanup;
mod cloud;
mod compress;
mod demo;
mod devices;
mod supercut;
mod discord_rpc;
mod editor;
mod editor_core;
mod elevate;
mod engine;
mod ffmpeg;
mod fit;
mod games;
mod hdr;
mod jobs;
mod kick_listener;
mod models;
mod montage;
mod nim_namer;
mod obs;
mod people;
mod record;
mod rocket_league;
mod scale;
mod scoring;
mod screen_detect;
mod hud_detect;
mod pubg_replay;
mod share;
mod stats;
mod telemetry;
mod teach;
mod tool;
mod toast;
mod voice;
mod win;
mod warthunder;
mod minecraft;
mod youtube;

use std::sync::OnceLock;

use engine::Engine;
use win::{Dialog, Pick};
use models::{AppSnapshot, Clip, UserSettings, WindowInfo};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, State};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

#[tauri::command]
fn snapshot(state: State<Engine>) -> AppSnapshot {
    let snap = state.snapshot();
    asset_scope::allow_clips(&snap.clips);
    snap
}

/// Klip/maç listesi olmadan ayarlar + canlı durum. Sonraki değişiklikler `live` olayıyla gelir.
#[tauri::command]
fn status(state: State<Engine>) -> AppSnapshot {
    state.status()
}

/// FAZ S1 · Kurtarılan ya da kilitlenen kayıt dosyaları; okunan bildirim bir daha gelmez.
#[tauri::command]
fn storage_notices() -> Vec<engine::fs_atomic::StorageNotice> {
    engine::fs_atomic::take_notices()
}

/// Canlı durumu, bir pencere görünürken ve yalnızca değiştiğinde arayüze iter.
fn push_live(app: &tauri::AppHandle) {
    let mut last = None;
    loop {
        std::thread::sleep(std::time::Duration::from_millis(500));
        let shown = app.webview_windows().values().any(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false));
        if let Some(live) = next_live(&mut last, shown.then(|| app.state::<Engine>().live())) {
            let _ = app.emit("live", live);
        }
        if shown && engine::fs_atomic::has_notices() {
            let _ = app.emit_to("main", "storage-notice", 0);
        }
    }
}

/// Gönderilecek durum. `now` boşsa (pencere yok ya da gizli) son gönderilen unutulur; pencere açılınca yeniden yollanır.
fn next_live(last: &mut Option<models::LiveState>, now: Option<models::LiveState>) -> Option<models::LiveState> {
    if *last == now {
        return None;
    }
    last.clone_from(&now);
    now
}

/// FAZ S1 · Okunamayan kayıt dosyasının üzerine yazılmasına kullanıcı onay verdi.
#[tauri::command]
fn storage_allow_overwrite(file: String) -> Result<(), String> {
    engine::fs_atomic::allow_overwrite(&file)
}

/// Klasörden silinen dosyaları kütüphaneden düşer (pencere öne gelince arayüz çağırır).
#[tauri::command]
async fn sync_library(app: tauri::AppHandle) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let changed = app.state::<Engine>().sync_library(false);
        if changed {
            let _ = app.emit("library-changed", 0);
        }
        changed
    })
    .await
    .unwrap_or(false)
}

#[tauri::command]
fn list_windows() -> Result<Vec<WindowInfo>, String> {
    games::list_windows()
}

#[tauri::command]
fn select_window(state: State<Engine>, hwnd: u64) {
    state.select_window(hwnd);
}

#[tauri::command]
fn save_settings(app: tauri::AppHandle, state: State<Engine>, settings: UserSettings) -> Result<UserSettings, String> {
    let game_mode_before = state.snapshot().settings.disable_game_mode;
    let saved = state.save_settings(settings)?;
    // Yalnızca anahtar değişince yazılır; kullanıcının Windows'taki kendi seçimi her kayıtta ezilmez.
    if saved.disable_game_mode != game_mode_before {
        elevate::set_game_mode(!saved.disable_game_mode);
    }
    apply_ui_scale(&app, saved.ui_scale);
    apply_launch(saved.launch_on_startup);
    bind_shortcuts(&app);
    audio_mix::refresh_live_overlay(&saved);
    Ok(saved)
}

#[tauri::command]
fn is_elevated() -> bool {
    elevate::is_elevated()
}

#[tauri::command]
fn toggle_live_overlay(state: State<Engine>, active: bool) -> Result<bool, String> {
    let settings = state.snapshot().settings;
    Ok(audio_mix::set_live_overlay(&settings, active))
}

#[tauri::command]
async fn start_replay(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().start_replay())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn start_session(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().start_session())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn stop_session(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().stop_session())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_replay(app: tauri::AppHandle, active: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let engine = app.state::<Engine>();
        if active {
            engine.start_replay()?;
        } else {
            engine.pause_replay()?;
        }
        Ok(engine.replay_enabled())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn stop_capture(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().stop())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_instant_clip(app: tauri::AppHandle, seconds: u32) -> Result<Clip, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Engine>();
        let settings = state.snapshot().settings;
        if obs::should_delegate(&settings) {
            obs::save_replay(&settings)?;
            return Ok(state.adopt_file(String::new(), "OBS tamponu kaydedildi".into(), "OBS".into()));
        }
        let clip = state.save_clip(seconds)?;
        finish_clip(&state, &clip);
        Ok(clip)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn trial_clip(app: tauri::AppHandle) -> Result<Clip, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().trial_clip())
        .await
        .map_err(|e| e.to_string())?
}

/// Maç olaylarından klipler: kapalı olaylar ve anlık algılayıcının zaten kliplediği anlar atlanır.
fn pubg_saves(engine: &Engine, settings: &UserSettings, found: &pubg_replay::ReplayMatch) -> Vec<Clip> {
    const GAME: &str = "PUBG: BATTLEGROUNDS";
    if settings.capture_off(GAME) || settings.muted_games.iter().any(|g| g.eq_ignore_ascii_case(GAME)) {
        return Vec::new();
    }
    let covered = engine.auto_clip_spans(GAME, found.start);
    let inside = |at: std::time::SystemTime| covered.iter().any(|(a, b)| at >= *a && at <= *b);
    let timing = settings.for_game(GAME);
    let before = std::time::Duration::from_secs(timing.pre_roll_seconds.max(3) as u64);
    let after = std::time::Duration::from_secs(timing.post_roll_seconds.clamp(2, 30) as u64);
    let mut saved = Vec::new();
    for group in pubg_replay::group(&found.events, |kind| settings.event_enabled_sub(GAME, kind, pubg_replay::event_id(kind))) {
        if inside(group.first) || inside(group.last) {
            continue;
        }
        let to = group.last + after;
        let from = (group.first - before).max(to - std::time::Duration::from_secs(90));
        match engine.save_range(from, to, group.title.clone(), group.kind.to_string(), "PUBG replay".into(), Some(GAME), &[]) {
            Ok(clip) => saved.push(clip),
            Err(error) => eprintln!("[pubg] {}: {error}", group.title),
        }
    }
    saved
}

/// Otomatik klibe seçili düzenleme şablonunu uygular; düzenlenmiş kopya ayrı klip olur.
fn auto_edit(clip: &Clip) {
    if clip.kind != "clip" || clip.markers.is_empty() || matches!(clip.event_type.as_str(), "manual" | "voice" | "replay" | "") {
        return;
    }
    let clip = clip.clone();
    std::thread::spawn(move || {
        affinity::pin_background();
        let _turn = HEAVY.lock().unwrap_or_else(|e| e.into_inner());
        if share::games_open() {
            DEFERRED.lock().unwrap_or_else(|e| e.into_inner()).push(Deferred::AutoEdit(clip));
            return;
        }
        let Some(host) = HOST.get() else { return };
        let engine = host.state::<Engine>();
        match engine.auto_edit_clip(&clip.id) {
            Ok(Some(edited)) => {
                finish_clip(&engine, &edited);
                let _ = host.emit("clip-saved", &edited);
                let _ = host.emit("notice", format!("Otomatik düzenlendi: {}", edited.title));
            }
            Ok(None) => {}
            Err(error) => eprintln!("[düzenleme] {error}"),
        }
    });
}

/// Yeniden kodlama işleri tek tek çalışır: aynı anda onlarca NVENC oturumu açılırsa çoğu başarısız olur.
static HEAVY: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Sıra gelene kadar bekler; beklerken iptal edilebilir.
fn heavy_turn() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    use std::sync::TryLockError::*;
    loop {
        jobs::check()?;
        match HEAVY.try_lock() {
            Err(WouldBlock) => {
                jobs::detail("Sırada");
                std::thread::sleep(std::time::Duration::from_millis(200));
            }
            Ok(turn) => {
                jobs::detail("");
                return Ok(turn);
            }
            Err(Poisoned(e)) => return Ok(e.into_inner()),
        }
    }
}

/// Klibi arka planda AV1'e çevirir; süre ve boyut doğrulanmazsa dosyaya dokunulmaz.
/// `compress_clip` kütüphanedeki boyutu, parmak izini ve "sıkıştırıldı" işaretini de günceller.
fn transcode_later(id: String) {
    std::thread::spawn(move || {
        affinity::pin_background();
        let _turn = HEAVY.lock().unwrap_or_else(|e| e.into_inner());
        // Sıra beklerken oyun açılmış olabilir.
        if share::games_open() {
            DEFERRED.lock().unwrap_or_else(|e| e.into_inner()).push(Deferred::Av1(id));
            return;
        }
        let Some((codec, _)) = compress::pick_encoder() else { return };
        if let Some(host) = HOST.get() {
            let engine = host.state::<Engine>();
            let path = engine.snapshot().clips.into_iter().find(|c| c.id == id).map(|c| c.path).unwrap_or_default();
            if compress::wants_av1(std::path::Path::new(&path), codec) && engine.compress_clip(&id).is_ok() {
                let _ = host.emit("library-changed", 0);
            }
        }
    });
}

/// Oyun açıkken ertelenen ağır işler (yeniden kodlama): oyun kapanınca sırayla yapılır.
static DEFERRED: std::sync::Mutex<Vec<Deferred>> = std::sync::Mutex::new(Vec::new());

enum Deferred {
    AutoEdit(Clip),
    Av1(String),
}

/// Oyun kapanınca ertelenen işleri yapar; arka plan döngüsünden çağrılır.
fn run_deferred() {
    if share::games_open() {
        return;
    }
    let jobs = std::mem::take(&mut *DEFERRED.lock().unwrap_or_else(|e| e.into_inner()));
    for job in jobs {
        match job {
            Deferred::AutoEdit(clip) => auto_edit(&clip),
            Deferred::Av1(id) => transcode_later(id),
        }
    }
}

fn finish_clip(engine: &Engine, clip: &Clip) {
    if clip.detail != "Otomatik düzenleme" {
        if share::games_open() {
            DEFERRED.lock().unwrap_or_else(|e| e.into_inner()).push(Deferred::AutoEdit(clip.clone()));
        } else {
            auto_edit(clip);
        }
    }
    // Puanlama klibin tamamını çözer; oyun açıkken yapılmaz (kare hızını düşürür). Oyun kapanınca
    // arka plan döngüsü puansız klipleri kendiliğinden ölçer.
    if matches!(clip.kind.as_str(), "clip" | "trim") && !share::games_open() {
        let id = clip.id.clone();
        std::thread::spawn(move || {
            affinity::pin_background();
            if let Some(host) = HOST.get() {
                if host.state::<Engine>().score_clip(&id).is_some() {
                    let _ = host.emit("library-changed", 0);
                }
            }
        });
    }
    let settings = engine.settings();
    if settings.use_av1 && clip.kind != "screenshot" {
        if share::games_open() {
            DEFERRED.lock().unwrap_or_else(|e| e.into_inner()).push(Deferred::Av1(clip.id.clone()));
        } else {
            transcode_later(clip.id.clone());
        }
    }
    share::queue_discord(&settings, &clip.path, &clip.title);
    if clip.kind != "screenshot" && !clip.uploaded {
        match settings.auto_upload.as_str() {
            "now" => {
                let id = clip.id.clone();
                std::thread::spawn(move || {
                    if let Some(host) = HOST.get() {
                        let settings = host.state::<Engine>().snapshot().settings;
                        match host.state::<Engine>().share_clip(&id, "", settings.share_expiry_days) {
                            Ok(shared) => {
                                let _ = host.emit("notice", format!("Bağlantı hazır: {}", shared.title));
                                let _ = host.emit("library-changed", 0);
                            }
                            Err(error) if error == jobs::CANCELLED => {}
                            Err(error) => {
                                let _ = host.emit("notice", format!("Otomatik yükleme başarısız: {error}"));
                            }
                        }
                    }
                });
            }
            "on_game_exit" => cloud::queue_for_later(&clip.id),
            _ => {}
        }
    }
    youtube::enqueue(&settings, &clip.path, &clip.title);
    cleanup::run(std::path::Path::new(&settings.output_dir), &settings);
    let key = cloud::secret_or(cloud::NIM_API_KEY, &settings.nim_api_key);
    if key.is_empty() {
        return;
    }
    let id = clip.id.clone();
    let game = clip.game.clone();
    std::thread::spawn(move || {
        if let Some(name) = nim_namer::suggest(&key, &game) {
            if let Some(host) = HOST.get() {
                let _ = host.state::<Engine>().rename_clip(&id, name);
            }
        }
    });
}

static HOST: OnceLock<tauri::AppHandle> = OnceLock::new();

pub(crate) fn host() -> Option<&'static tauri::AppHandle> {
    HOST.get()
}

/// Sesli komut duyuldu: klip kısayoluyla aynı işi yap.
pub(crate) fn voice_clip(heard: &str) {
    if let Some(app) = HOST.get() {
        let _ = app.emit("notice", format!("Sesli komut: “{}”", heard.trim()));
        // Süre açıkça verilir: oyuna özel klip kısayolu olsa da sesli komut çalışır.
        let snap = app.state::<Engine>().snapshot();
        run_action(app, Action::Voice(snap.settings.for_game(&snap.live.game).clip_seconds));
    }
}

/// Arka plan iş parçacıklarından arayüze olay gönderir.
pub(crate) fn emit<S: serde::Serialize + Clone>(name: &str, payload: S) {
    if let Some(host) = HOST.get() {
        let _ = host.emit(name, payload);
    }
}

#[tauri::command]
fn add_bookmark(state: State<Engine>, label: String) -> Result<(), String> {
    state.bookmark(label)
}

#[tauri::command]
async fn take_screenshot(app: tauri::AppHandle) -> Result<Clip, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Engine>();
        let clip = state.screenshot()?;
        finish_clip(&state, &clip);
        Ok(clip)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn trim_clip(app: tauri::AppHandle, id: String, start: f64, end: f64) -> Result<Clip, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().trim(id, start, end))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_clip(app: tauri::AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().delete_clip(&id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn delete_match(state: State<Engine>, id: String) -> Result<(), String> {
    state.delete_match(&id)
}

#[tauri::command]
fn clear_matches(state: State<Engine>) {
    state.clear_matches();
}

#[tauri::command]
fn open_gpu_settings() {
    let mut command = capture::hidden("cmd");
    command.args(["/c", "start", "ms-settings:display-advancedgraphics"]);
    let _ = command.status();
}

/// Demosu yeni bağlanan maçlarda canlı algılamanın kaçırdığı anları uzun kayıttan tamamlar.
fn complete_missed(app: &tauri::AppHandle, matches: &[String]) {
    let engine = app.state::<Engine>();
    let (mut clips, mut marks) = (0, 0);
    for id in matches {
        let (made, marked) = engine.complete_from_demo(id);
        for clip in &made {
            finish_clip(&engine, clip);
            let _ = app.emit("clip-saved", clip);
        }
        clips += made.len();
        marks += marked;
    }
    if marks > 0 {
        let _ = app.emit("library-changed", 0);
        let _ = app.emit("notice", format!("Maç demosundan {marks} kaçan an bulundu, {clips} klip kesildi"));
    }
}

/// Maça demo bağla: dosya seçtirir (CS2 replays klasöründen başlar), ayrıştırır, kaydeder.
#[tauri::command]
async fn import_match_demo(app: tauri::AppHandle, id: String) -> Result<Option<models::MatchRecord>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let start = demo::replay_dirs().into_iter().next();
        let picked = Dialog {
            pick: Pick::File,
            title: "AxT Capture - Maç demosunu seç",
            filters: &[("CS2 demo (*.dem)", "*.dem")],
            name: "",
            folder: start.as_deref(),
        }
        .show()?;
        let Some(path) = picked.first() else { return Ok(None) };
        let record = app.state::<Engine>().import_demo(&id, std::path::Path::new(path))?;
        complete_missed(&app, &[id]);
        Ok(Some(record))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Bu kodlayıcı seçiliyken kayıtta gerçekten kullanılacak olan (otomatik seçim ve yedek dahil).
#[tauri::command]
async fn recording_encoder(app: tauri::AppHandle, encoder: String) -> Result<&'static str, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut settings = app.state::<Engine>().settings();
        settings.use_av1 = encoder == "av1_nvenc";
        settings.encoder = encoder;
        capture::pick_encoder(&settings)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn attach_match_demos(app: tauri::AppHandle) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let attached = app.state::<Engine>().attach_demos();
        complete_missed(&app, &attached);
        Ok(attached.len())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_folder() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(pick_folder_blocking).await.map_err(|e| e.to_string())?
}

fn pick_folder_blocking() -> Result<Option<String>, String> {
    let picked = Dialog { pick: Pick::Folder, title: "AxT Capture - Klasör seç", filters: &[], name: "", folder: None }.show()?;
    if let Some(path) = picked.first() {
        asset_scope::allow_tree(path);
    }
    Ok(picked.into_iter().next())
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    let target = if path.trim().is_empty() {
        models::default_output_dir()
    } else {
        asset_scope::ensure_in_roots(path.trim())?
    };
    let _ = std::fs::create_dir_all(&target);
    // Gezgin'e dosya verilirse onu çalıştırır.
    if !target.is_dir() {
        return Err("Klasör bulunamadı.".into());
    }
    let mut command = capture::hidden("explorer");
    command.arg(&target);
    let _ = command.spawn();
    Ok(())
}

#[tauri::command]
async fn test_microphone() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(audio_mix::mic_test).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn update_clip(
    state: State<Engine>,
    id: String,
    title: Option<String>,
    people: Option<Vec<String>>,
    hashtags: Option<Vec<String>>,
    albums: Option<Vec<String>>,
) -> Result<Clip, String> {
    state.update_clip(&id, title, people, hashtags, albums)
}

#[tauri::command]
async fn refresh_people(app: tauri::AppHandle, id: String) -> Result<Clip, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().refresh_people(&id))
        .await
        .map_err(|e| e.to_string())?
}

// ---- FAZ J: albümler ----
#[tauri::command]
fn albums_list(state: State<Engine>) -> Vec<engine::AlbumView> {
    state.albums_list()
}

#[tauri::command]
fn album_create(state: State<Engine>, name: String) -> Result<Vec<engine::AlbumView>, String> {
    state.album_create(&name)
}

#[tauri::command]
fn album_add(state: State<Engine>, name: String, ids: Vec<String>) -> Result<Vec<engine::AlbumView>, String> {
    state.album_members_set(&name, &ids, true)
}

#[tauri::command]
fn album_remove(state: State<Engine>, name: String, ids: Vec<String>) -> Result<Vec<engine::AlbumView>, String> {
    state.album_members_set(&name, &ids, false)
}

#[tauri::command]
fn album_rename(state: State<Engine>, name: String, new_name: String) -> Result<Vec<engine::AlbumView>, String> {
    state.album_rename(&name, &new_name)
}

#[tauri::command]
fn album_delete(state: State<Engine>, name: String) -> Result<Vec<engine::AlbumView>, String> {
    state.album_delete(&name)
}

#[tauri::command]
fn album_set(state: State<Engine>, name: String, order: Option<Vec<String>>, cover: Option<String>) -> Result<Vec<engine::AlbumView>, String> {
    state.album_set(&name, order, cover)
}

#[tauri::command]
async fn album_export(app: tauri::AppHandle, name: String, folder: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().album_export(&name, &folder))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn tag_catalog(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().tag_catalog())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn film_reel(app: tauri::AppHandle, id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().film_reel(&id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_clips(app: tauri::AppHandle, ids: Vec<String>, folder: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().export_clips(&ids, &folder))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_gpus() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(win::nvidia_cards).await.unwrap_or_default()
}

#[tauri::command]
fn cycle_game(app: tauri::AppHandle) -> Result<String, String> {
    app.state::<Engine>().cycle_game()
}

#[tauri::command]
async fn list_webcams() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(devices::list_webcams).await.unwrap_or_default()
}

#[tauri::command]
async fn webcam_preview(device: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let out = std::env::temp_dir().join(format!("axt-webcam-{}.jpg", chrono::Local::now().timestamp_millis()));
        devices::webcam_preview(&device, &out)?;
        Ok(out.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_audio_apps() -> Vec<devices::AudioApp> {
    tauri::async_runtime::spawn_blocking(devices::audio_apps).await.unwrap_or_default()
}

#[tauri::command]
async fn rescan_linked(app: tauri::AppHandle) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().scan_linked())
        .await
        .map_err(|e| e.to_string())
}

/// Ekran görüntüsünden şablon oluşturur; şablon yolunu döner.
#[tauri::command]
async fn make_screen_template(app: tauri::AppHandle, image: String, region: Vec<f32>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let image = asset_scope::ensure_in_roots(&image)?;
        let root = std::path::PathBuf::from(app.state::<Engine>().snapshot().settings.output_dir).join("templates");
        let out = root.join(format!("sablon-{}.png", chrono::Local::now().timestamp_millis()));
        let frac = [
            region.first().copied().unwrap_or(0.0),
            region.get(1).copied().unwrap_or(0.0),
            region.get(2).copied().unwrap_or(0.1),
            region.get(3).copied().unwrap_or(0.05),
        ];
        screen_detect::make_template(&image, frac, &out)?;
        Ok(out.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(serde::Deserialize)]
struct TeachSample {
    path: String,
    second: f64,
}

/// Kliplerde işaretlenen anlardan şablon çıkarır; şablon yolunu, beklenen puanı ve arama alanını döner.
#[tauri::command]
async fn teach_screen_trigger(app: tauri::AppHandle, samples: Vec<TeachSample>, region: Vec<f32>) -> Result<(String, teach::Lesson), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let samples = samples.iter().map(|s| Ok((asset_scope::ensure_in_roots(&s.path)?, s.second))).collect::<Result<Vec<_>, String>>()?;
        let root = std::path::PathBuf::from(app.state::<Engine>().snapshot().settings.output_dir).join("templates");
        let out = root.join(format!("sablon-{}.png", chrono::Local::now().timestamp_millis()));
        let lesson = teach::learn(&samples, &region, &out)?;
        Ok((out.to_string_lossy().to_string(), lesson))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Bir klibin saniye saniye eşleşme puanları.
#[tauri::command]
async fn scan_screen_trigger(trigger: models::ScreenTrigger, path: String) -> Result<Vec<f32>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        asset_scope::ensure_in_roots(&trigger.template)?;
        teach::scores(&asset_scope::ensure_in_roots(&path)?, &trigger)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Taranmış kliplerde hangi anların bulunduğu; `expected` verilirse eşik de seçilir.
#[tauri::command]
fn screen_trigger_report(trigger: models::ScreenTrigger, clips: Vec<teach::Tried>, expected: Option<f32>) -> teach::Report {
    teach::report(&trigger, &clips, expected)
}

/// İçe aktarılan tetikleyici paketindeki şablon görüntüsünü kaydeder.
#[tauri::command]
fn save_screen_template(state: State<Engine>, bytes: Vec<u8>) -> Result<String, String> {
    if bytes.len() < 8 || &bytes[1..4] != b"PNG" {
        return Err("Şablon PNG değil.".into());
    }
    let root = std::path::PathBuf::from(state.snapshot().settings.output_dir).join("templates");
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let out = root.join(format!("sablon-{}-{}.png", chrono::Local::now().timestamp_millis(), bytes.len()));
    std::fs::write(&out, bytes).map_err(|e| e.to_string())?;
    Ok(out.to_string_lossy().to_string())
}

/// Arayüz ölçeği: webview yakınlaştırması (tuval, video ve metin birlikte büyür).
fn apply_ui_scale(app: &tauri::AppHandle, scale: f32) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_zoom(clamp_ui_scale(scale) as f64);
    }
}

fn clamp_ui_scale(scale: f32) -> f32 {
    if scale.is_finite() {
        scale.clamp(0.8, 1.75)
    } else {
        1.0
    }
}

/// Ctrl + / Ctrl − / Ctrl 0 ve ayarlardaki kaydırıcı; ölçeği kaydedip hemen uygular.
#[tauri::command]
fn set_ui_scale(app: tauri::AppHandle, state: State<Engine>, scale: f32) -> Result<f32, String> {
    let mut settings = state.snapshot().settings;
    settings.ui_scale = (clamp_ui_scale(scale) * 20.0).round() / 20.0;
    let saved = state.save_settings(settings)?;
    apply_ui_scale(&app, saved.ui_scale);
    Ok(saved.ui_scale)
}

/// Yerleşik HUD algılayıcısını bir klip üzerinde dener (saniye, olay türü, başlık).
#[tauri::command]
async fn test_hud_detect(game: String, path: String) -> Result<Vec<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        hud_detect::scan_video(&asset_scope::ensure_in_roots(&path)?, &game).map(|events| {
            events
                .into_iter()
                .map(|(second, event)| serde_json::json!({ "second": second, "kind": event.kind, "title": event.title }))
                .collect()
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Bir algılayıcıyı görüntü/video üzerinde dener; eşleşme puanını (0–1) döner.
#[tauri::command]
async fn test_screen_trigger(trigger: models::ScreenTrigger, path: String) -> Result<f32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        asset_scope::ensure_in_roots(&trigger.template)?;
        screen_detect::score(&asset_scope::ensure_in_roots(&path)?, &trigger)
    })
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn share_clip(app: tauri::AppHandle, id: String, privacy: String, expiry_days: u32) -> Result<Clip, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().share_clip(&id, &privacy, expiry_days))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn refresh_share_link(app: tauri::AppHandle, id: String) -> Result<Clip, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().refresh_share_link(&id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn copy_clip_file(path: String) -> Result<(), String> {
    asset_scope::ensure_in_roots(&path)?;
    tauri::async_runtime::spawn_blocking(move || win::copy_file(&path)).await.map_err(|e| e.to_string())?
}

/// Klibi seçilen boyuta sığdırıp panoya koyar. Kaynak değişmez, kopya kütüphaneye eklenmez.
#[tauri::command]
async fn fit_clip(app: tauri::AppHandle, id: String, megabytes: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let snap = app.state::<Engine>().snapshot();
        let clip = snap.clips.iter().find(|c| c.id == id).ok_or("Kayıt bulunamadı.")?;
        jobs::run("compress", &format!("{} · {megabytes} MB'a sığdır", clip.title), || {
            let _turn = heavy_turn()?;
            let copy = fit::shareable(std::path::Path::new(&clip.path), &clip.title, megabytes)?;
            win::copy_file(&copy.to_string_lossy())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Gizli anahtar kaydı: paylaşım (S3/HTTP), Discord webhook, NIM ve Steam anahtarı. Boş değer siler.
#[tauri::command]
fn store_share_secret(name: String, value: String) -> Result<(), String> {
    if !matches!(name.as_str(), "s3-secret" | "http-token" | cloud::DISCORD_WEBHOOK | cloud::NIM_API_KEY | cloud::STEAM_API_KEY) {
        return Err("Bilinmeyen anahtar.".into());
    }
    cloud::store_secret(&name, &value)
}

#[tauri::command]
fn share_secret_status() -> serde_json::Value {
    serde_json::json!({
        "s3": cloud::has_secret("s3-secret"),
        "http": cloud::has_secret("http-token"),
        "discord": cloud::has_secret(cloud::DISCORD_WEBHOOK),
        "nim": cloud::has_secret(cloud::NIM_API_KEY),
        "steam": cloud::has_secret(cloud::STEAM_API_KEY),
    })
}

/// Klibi hemen Discord webhook'una gönderir (8 MB altı).
#[tauri::command]
async fn send_to_discord(app: tauri::AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let snap = app.state::<Engine>().snapshot();
        let clip = snap.clips.iter().find(|c| c.id == id).ok_or("Kayıt bulunamadı.")?;
        share::send_discord_now(&snap.settings, &clip.path, &clip.title)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn storage_info(state: State<Engine>) -> serde_json::Value {
    state.storage_info()
}

// ---- FAZ M: Son Silinenler, yedekleme, yeniden bağlama ----
#[tauri::command]
fn trash_list(state: State<Engine>) -> Vec<engine::TrashEntry> {
    state.trash_list()
}

#[tauri::command]
async fn trash_restore(app: tauri::AppHandle, ids: Vec<String>) -> Result<Vec<models::Clip>, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().trash_restore(&ids)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn trash_purge(app: tauri::AppHandle, ids: Vec<String>) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().trash_purge(&ids)).await.map_err(|e| e.to_string())
}

/// Yedek dosyası seçtirir; iptalde None.
fn backup_file(pick: Pick, title: &str, name: &str) -> Result<Option<String>, String> {
    let filters = [("AxT yedeği", "*.axtbackup"), ("Tüm dosyalar", "*.*")];
    let filters = if pick == Pick::Save { &filters[..1] } else { &filters[..] };
    Ok(Dialog { pick, title, filters, name, folder: None }.show()?.into_iter().next())
}

#[tauri::command]
async fn backup_create(app: tauri::AppHandle, projects: bool) -> Result<Option<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let name = format!("AxT-yedek-{}.axtbackup", chrono::Local::now().format("%Y%m%d-%H%M"));
        let Some(path) = backup_file(Pick::Save, "AxT Capture - Yedeği kaydet", &name)? else { return Ok(None) };
        app.state::<Engine>().backup_write(std::path::Path::new(&path), projects).map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn backup_restore(app: tauri::AppHandle, with_settings: bool) -> Result<Option<serde_json::Value>, String> {
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = backup_file(Pick::File, "AxT Capture - Yedeği geri yükle", "")? else { return Ok(None) };
        handle.state::<Engine>().backup_restore(std::path::Path::new(&path), with_settings).map(Some)
    })
    .await
    .map_err(|e| e.to_string())?;
    if matches!(result, Ok(Some(_))) && with_settings {
        bind_shortcuts(&app);
    }
    let _ = app.emit("library-changed", 0);
    result
}

#[tauri::command]
async fn relink_missing(app: tauri::AppHandle, folder: String) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Engine>().relink_missing(&folder).map(|(found, missing)| serde_json::json!({ "found": found, "missing": missing }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn supercut(app: tauri::AppHandle, match_id: String, kinds: Vec<String>, pre: f64, post: f64) -> Result<models::Clip, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().supercut(&match_id, &kinds, pre, post))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn split_session(app: tauri::AppHandle, id: String) -> Result<Vec<models::Clip>, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().split_session(&id))
        .await
        .map_err(|e| e.to_string())?
}

// ---- Toplu sıkıştırma (kalite korunarak) ----
/// Süren toplu sıkıştırmanın iş kimliği; yoksa 0.
static COMPRESS_JOB: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[tauri::command]
fn compress_library_info(state: State<Engine>) -> serde_json::Value {
    let list = state.compress_candidates();
    serde_json::json!({ "count": list.len(), "bytes": list.iter().map(|c| c.2).sum::<u64>(), "running": COMPRESS_JOB.load(std::sync::atomic::Ordering::SeqCst) != 0 })
}

#[tauri::command]
fn compress_library_stop() {
    jobs::cancel(COMPRESS_JOB.load(std::sync::atomic::Ordering::SeqCst));
}

/// Kütüphanedeki videoları sırayla sabit kalitede yeniden kodlar. Oyun açıkken bekler.
/// İlerleme: `compress-progress` olayı { running, paused, done, total, saved, current }.
#[tauri::command]
fn compress_library_start(app: tauri::AppHandle) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    // İş kimliği iş başlayınca yazılır; arada ikinci kez başlatılmasın.
    if COMPRESS_JOB.compare_exchange(0, u64::MAX, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        return Err("Sıkıştırma zaten sürüyor.".into());
    }
    std::thread::spawn(move || {
        affinity::pin_background();
        let engine = app.state::<Engine>();
        let list = engine.compress_candidates();
        let total = list.len();
        let mut saved: u64 = 0;
        let emit = |done: usize, saved: u64, current: &str, paused: bool, running: bool| {
            let _ = app.emit("compress-progress", serde_json::json!({ "running": running, "paused": paused, "done": done, "total": total, "saved": saved, "current": current }));
        };
        if compress::pick_encoder().is_none() {
            COMPRESS_JOB.store(0, Ordering::SeqCst);
            emit(0, 0, "", false, false);
            let _ = app.emit("notice", compress::NO_ENCODER);
            return;
        }
        let finished = jobs::run("compress", "Kütüphane sıkıştırılıyor", || {
            COMPRESS_JOB.store(jobs::id(), Ordering::SeqCst);
            for (i, (id, title, _)) in list.iter().enumerate() {
                jobs::step(i, total)?;
                while share::games_open() {
                    emit(i, saved, title, true, true);
                    jobs::detail("Oyunun kapanması bekleniyor");
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    jobs::check()?;
                }
                emit(i, saved, title, false, true);
                jobs::detail(&format!("{}/{total} · {title}", i + 1));
                if let Ok(gain) = engine.compress_clip(id) {
                    saved += gain;
                }
            }
            jobs::check()
        });
        COMPRESS_JOB.store(0, Ordering::SeqCst);
        emit(total, saved, "", false, false);
        let _ = app.emit("library-changed", 0);
        let end = if finished.is_ok() { "bitti" } else { "durduruldu" };
        let _ = app.emit("notice", format!("Sıkıştırma {end} · {} MB kazanıldı", saved / 1_000_000));
    });
    Ok(())
}

// ---- FAZ K: ayarlar ----
#[tauri::command]
async fn list_mics() -> Vec<devices::MicDevice> {
    tauri::async_runtime::spawn_blocking(devices::list_mics).await.unwrap_or_default()
}

#[tauri::command]
async fn perf_stats() -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(devices::perf_stats).await.unwrap_or_default()
}

#[tauri::command]
async fn storage_analysis(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().storage_analysis())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn purge_editor_files(app: tauri::AppHandle, drafts: bool) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().purge_editor_files(drafts))
        .await
        .map_err(|e| e.to_string())
}

/// Ön yüz hatalarını (geliştirme sürümünde) uygulama çıktısına yazar.
#[tauri::command]
fn frontend_log(level: String, message: String) {
    let text: String = message.chars().take(4000).collect();
    eprintln!("[ui:{level}] {text}");
}

#[tauri::command]
fn reveal_file(path: String) -> Result<(), String> {
    let path = asset_scope::local_file(&path)?;
    let mut command = capture::hidden("explorer");
    command.arg(format!("/select,{}", path.to_string_lossy().replace('/', "\\")));
    command.spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn toggle_favorite(state: State<Engine>, id: String) -> Result<Clip, String> {
    state.toggle_favorite(&id)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn export_edit(
    app: tauri::AppHandle,
    id: String,
    start: f64,
    end: f64,
    speed: f64,
    vertical: bool,
    zoom: f64,
    captions: Vec<models::Caption>,
) -> Result<Clip, String> {
    // Yeniden kodlama saniyeler sürer: ana thread'de çalışırsa pencere donar.
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().export_edit(id, start, end, speed, vertical, zoom, captions))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn mark_moment(app: tauri::AppHandle, kind: String) -> Result<Option<Clip>, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Engine>().mark_moment(kind))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn list_monitors() -> Vec<record::MonitorInfo> {
    record::list_monitors()
}

#[tauri::command]
fn studio_stats(state: State<Engine>) -> stats::StudioStats {
    let snap = state.snapshot();
    stats::collect(&snap.clips, youtube::used_today())
}

#[tauri::command]
async fn make_montage(app: tauri::AppHandle, ids: Vec<String>, title: Option<String>) -> Result<Clip, String> {
    // Montaj tüm klipleri yeniden kodlar (dakikalar sürebilir): arayüz donmasın.
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Engine>();
        let snap = state.snapshot();
        let chosen: Vec<_> = if ids.is_empty() {
            snap.clips.iter().filter(|c| c.kind != "screenshot").cloned().take(8).collect()
        } else {
            snap.clips.iter().filter(|c| ids.contains(&c.id)).cloned().collect()
        };
        let title = title.map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).unwrap_or_else(|| "Montaj".into());
        // Tek oyunun klipleriyse montaj o oyunda listelenir.
        let game = match chosen.first() {
            Some(first) if chosen.iter().all(|c| c.game == first.game) => first.game.clone(),
            _ => "Montaj".into(),
        };
        let dir = std::path::PathBuf::from(&snap.settings.output_dir).join("clips");
        let _ = std::fs::create_dir_all(&dir);
        let output = dir.join(format!("montage-{}.mp4", chrono::Local::now().timestamp()));
        montage::build_titled(&chosen, &output, &title)?;
        Ok(state.adopt_file(output.to_string_lossy().to_string(), title, game))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn save_coach_note(state: State<Engine>, id: String, note: String) -> Result<(), String> {
    state.set_coach_note(&id, note)
}

#[tauri::command]
fn store_youtube_token(token: String) -> Result<(), String> {
    youtube::store_token(&token)
}

#[tauri::command]
fn install_game_hook(state: State<Engine>, game: String) -> Result<(), String> {
    telemetry::install_hook(state.settings().gsi_port, &game)
}

/// Her oyunun otomatik klip durumu ve klip alınmıyorsa nedeni (dosya okur; ana iş parçacığında koşmaz).
#[tauri::command(async)]
fn auto_clip_status(state: State<Engine>) -> Vec<auto_status::Status> {
    let settings = state.settings();
    let mut names: Vec<String> = auto_events::GAMES.iter().map(|g| g.game.to_string()).collect();
    for game in games::list() {
        if !names.iter().any(|n| n.eq_ignore_ascii_case(&game.name)) {
            names.push(game.name);
        }
    }
    names.iter().map(|game| auto_status::status(&settings, game)).collect()
}

/// Auto Clipping: oyun ve olay kataloğu (ayarlar ekranı).
#[tauri::command]
fn auto_clip_catalog() -> serde_json::Value {
    auto_events::catalog_json(&games::list().into_iter().map(|g| g.name).collect::<Vec<_>>())
}

/// Tanınan oyunların süreçleri, adları ve türleri.
#[tauri::command]
fn list_games() -> Vec<games::ListedGame> {
    games::list()
}

/// Son gelen otomatik olaylar (canlı gösterge).
#[tauri::command]
fn auto_clip_events(state: State<Engine>) -> serde_json::Value {
    state.event_log()
}

/// "Test olayı gönder": seçili oyun ve olay için otomatik klip hattını uçtan uca dener.
#[tauri::command]
fn auto_clip_test(game: String, event: String) -> Result<(), String> {
    let def = auto_events::event(&game, &event).or_else(|| auto_events::GENERIC.iter().find(|e| e.id == event)).copied();
    let def = def.ok_or("Bilinmeyen olay.")?;
    telemetry::report(telemetry::GameEvent {
        subkind: event.clone(),
        game: game.clone(),
        map: String::new(),
        kind: def.kind.into(),
        title: format!("{} - {} (test)", def.label, game),
        detail: "test olayı".into(),
        seconds: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        headshots: 0,
        in_match: true,
        source: "test".into(),
        hwnd: 0,
        stats: None,

        ..Default::default()
    });
    Ok(())
}

fn bind_shortcuts(app: &tauri::AppHandle) {
    let settings = app.state::<Engine>().snapshot().settings;
    let _ = app.global_shortcut().unregister_all();
    let mut map = vec![
        (parse_hotkey(&settings.shot_hotkey, Code::F7), Action::Shot),
        (parse_hotkey(&settings.clip_hotkey, Code::F8), Action::Clip(None)),
        (parse_hotkey(&settings.session_hotkey, Code::F9), Action::Session),
        (parse_hotkey(&settings.mark_hotkey, Code::F10), Action::Mark),
    ];
    // Farklı uzunlukta klip kısayolları; ana kısayollarla çakışanlar atlanır.
    for extra in &settings.clip_hotkeys {
        if extra.hotkey.trim().is_empty() || extra.seconds == 0 {
            continue;
        }
        let shortcut = parse_hotkey(&extra.hotkey, Code::F8);
        if map.iter().all(|(s, _)| s.id() != shortcut.id()) {
            map.push((shortcut, Action::Clip(Some(extra.seconds.clamp(5, 1200)))));
        }
    }
    // FAZ K6 · Oyuna özel klip kısayolları: yalnızca o oyun kaydedilirken çalışır.
    for profile in &settings.game_profiles {
        let key = profile.clip_hotkey.trim();
        if key.is_empty() {
            continue;
        }
        let shortcut = parse_hotkey(key, Code::F8);
        if map.iter().all(|(s, _)| s.id() != shortcut.id()) {
            map.push((shortcut, Action::GameClip(shortcut.id())));
        }
    }
    for (key, fallback, action) in [
        (&settings.game_switch_hotkey, Code::F6, Action::GameSwitch),
        (&settings.overlay_hotkey, Code::KeyX, Action::Overlay),
        (&settings.link_hotkey, Code::F8, Action::Link),
    ] {
        if key.trim().is_empty() {
            continue;
        }
        let shortcut = parse_hotkey(key, fallback);
        if map.iter().all(|(s, _)| s.id() != shortcut.id()) {
            map.push((shortcut, action));
        }
    }
    for (shortcut, action) in map {
        let app_handle = app.clone();
        let bound = app.global_shortcut().on_shortcut(shortcut, move |_app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            let app = app_handle.clone();
            // Kısayol olay döngüsünde çalışır; kayıt işini arka plana al ki arayüz donmasın.
            std::thread::spawn(move || run_action(&app, action));
        });
        if let Err(error) = bound {
            let _ = app.emit("notice", format!("Kısayol kaydedilemedi ({error}). Başka bir tuş seç."));
        }
    }
}

/// "F8", "Alt+F10", "Ctrl+Shift+S" gibi kısayolları çözer.
fn parse_hotkey(key: &str, fallback: Code) -> Shortcut {
    let text = key.trim();
    if text.is_empty() {
        return Shortcut::new(None, fallback);
    }
    let normalized = text
        .split('+')
        .map(|part| match part.trim().to_ascii_lowercase().as_str() {
            "ctrl" | "control" => "Control".to_string(),
            "alt" => "Alt".to_string(),
            "shift" => "Shift".to_string(),
            "win" | "super" | "meta" => "Super".to_string(),
            other => other.to_ascii_uppercase(),
        })
        .collect::<Vec<_>>()
        .join("+");
    normalized
        .parse::<Shortcut>()
        .unwrap_or_else(|_| Shortcut::new(None, fallback))
}

/// Windows açılışında çalıştırılacak komut satırı.
fn startup_command(exe: &std::path::Path) -> String {
    format!("\"{}\"", exe.display())
}

#[cfg(test)]
#[test]
fn startup_command_is_quoted() {
    // Tırnaksız "C:\\Program Files\\…" yazılırsa Windows önce C:\\Program.exe'yi dener.
    assert_eq!(startup_command(std::path::Path::new(r"C:\Program Files\AxT Capture\axt.exe")), r#""C:\Program Files\AxT Capture\axt.exe""#);
}

fn apply_launch(enabled: bool) {
    let Ok(exe) = std::env::current_exe() else { return };
    let path = startup_command(&exe);
    let mut command = capture::hidden("reg");
    if enabled {
        command.args(["add", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "/v", "AxTCapture", "/t", "REG_SZ", "/d", &path, "/f"]);
    } else {
        command.args(["delete", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "/v", "AxTCapture", "/f"]);
    }
    let _ = command.status();
}

#[derive(Clone, Copy)]
enum Action {
    Shot,
    /// None: ana kısayol (oyun ayarındaki klip süresi), Some: özel süreli kısayol.
    Clip(Option<u32>),
    /// Oyuna özel klip kısayolu (kısayol kimliği); başka oyunda basılırsa yok sayılır.
    GameClip(u32),
    Session,
    Mark,
    GameSwitch,
    /// Oyun içi kaplamayı aç/kapat.
    Overlay,
    /// Klip al, yükle, linki panoya kopyala.
    Link,
    /// Sesli komut duyuldu (süre).
    Voice(u32),
}

fn run_action(app: &tauri::AppHandle, action: Action) {
    let engine = app.state::<Engine>();
    let settings = engine.snapshot().settings;
    let quiet = settings.streamer_mode || !settings.notify_on_clip;
    let (notice, good) = match action {
        Action::Shot => {
            if !settings.screenshots_enabled {
                ("Ekran görüntüsü kapalı.".to_string(), false)
            } else {
                match engine.screenshot() {
                    Ok(clip) => {
                        let _ = app.emit("clip-saved", &clip);
                        ("Ekran görüntüsü alındı".to_string(), true)
                    }
                    Err(error) => (error, false),
                }
            }
        }
        Action::GameClip(id) => {
            let snap = engine.snapshot();
            let matches = snap.settings.game_clip_hotkey(&snap.live.game).is_some_and(|k| parse_hotkey(k, Code::F8).id() == id);
            if !matches {
                return;
            }
            if !quiet {
                toast::show("Klip kaydediliyor…", true);
            }
            match engine.save_clip(snap.settings.for_game(&snap.live.game).clip_seconds) {
                Ok(clip) => {
                    finish_clip(&engine, &clip);
                    let _ = app.emit("clip-saved", &clip);
                    (format!("Klip kaydedildi · {:.0} sn", clip.duration_secs), true)
                }
                Err(error) => (error, false),
            }
        }
        Action::Clip(None) if {
            // Bu oyunun kendi klip kısayolu varsa ana kısayol bu oyunda çalışmaz (geçersiz kılma).
            let snap = engine.snapshot();
            snap.settings.game_clip_hotkey(&snap.live.game).is_some_and(|k| parse_hotkey(k, Code::F8).id() != parse_hotkey(&snap.settings.clip_hotkey, Code::F8).id())
        } => {
            let snap = engine.snapshot();
            (format!("{} için klip kısayolu: {}", snap.live.game, snap.settings.game_clip_hotkey(&snap.live.game).unwrap_or_default()), false)
        }
        Action::Clip(seconds) => {
            if !quiet {
                toast::show("Klip kaydediliyor…", true);
            }
            let seconds = seconds.unwrap_or_else(|| {
                let snap = engine.snapshot();
                snap.settings.for_game(&snap.live.game).clip_seconds
            });
            match engine.save_clip(seconds) {
                Ok(clip) => {
                    finish_clip(&engine, &clip);
                    let _ = app.emit("clip-saved", &clip);
                    (format!("Klip kaydedildi · {:.0} sn", clip.duration_secs), true)
                }
                Err(error) => (error, false),
            }
        }
        Action::Voice(seconds) => {
            if !quiet {
                toast::show("Sesli komut: klip kaydediliyor…", true);
            }
            match engine.save_voice_clip(seconds, "") {
                Ok(clip) => {
                    finish_clip(&engine, &clip);
                    let _ = app.emit("clip-saved", &clip);
                    (format!("Sesli komutla klip kaydedildi · {:.0} sn", clip.duration_secs), true)
                }
                Err(error) => (error, false),
            }
        }
        Action::Session => {
            let mode = engine.snapshot().live.mode;
            if mode == "session" {
                match engine.stop_session() {
                    Ok(()) => ("Oturum kaydı bitti, dosya hazırlanıyor…".to_string(), true),
                    Err(error) => (error, false),
                }
            } else {
                match engine.start_session() {
                    Ok(()) => ("Oturum kaydı başladı".to_string(), true),
                    Err(error) => (error, false),
                }
            }
        }
        Action::Mark => match engine.bookmark("Yer imi".into()) {
            Ok(()) => ("Yer imi eklendi".to_string(), true),
            Err(error) => (error, false),
        },
        Action::GameSwitch => match engine.cycle_game() {
            Ok(game) => (format!("Kayıt oyunu: {game}"), true),
            Err(error) => (error, false),
        },
        Action::Overlay => {
            toggle_overlay(app);
            return;
        }
        Action::Link => {
            toast::show("Klip alınıyor, link hazırlanıyor…", true);
            let seconds = {
                let snap = engine.snapshot();
                snap.settings.for_game(&snap.live.game).clip_seconds
            };
            match engine.save_clip(seconds) {
                Ok(clip) => {
                    let _ = app.emit("clip-saved", &clip);
                    match engine.share_clip(&clip.id, "", settings.share_expiry_days) {
                        Ok(shared) => {
                            engine::copy_text(&shared.share_url);
                            finish_clip(&engine, &shared);
                            let _ = app.emit("library-changed", 0);
                            ("Link panoya kopyalandı".to_string(), true)
                        }
                        Err(error) => {
                            finish_clip(&engine, &clip);
                            (format!("Klip kaydedildi ama yüklenemedi: {error}"), false)
                        }
                    }
                }
                Err(error) => (error, false),
            }
        }
    };
    // Link kısayolu sessiz modda da sonucu söyler: kullanıcı panoya bir şey gelmesini bekliyor.
    let quiet = quiet && !matches!(action, Action::Link);
    if !quiet || !good {
        toast::show(&notice, good);
    }
    let _ = app.emit("notice", notice);
}

/// Kaplama penceresinin çalıştırabildiği komutlar (Overlay.jsx). Silme, klibi kimliğiyle çöpe taşır.
const OVERLAY_COMMANDS: &[&str] = &[
    "snapshot", "storage_info", "hide_overlay", "save_instant_clip", "take_screenshot", "start_session", "stop_session",
    "add_bookmark", "share_clip", "copy_text", "delete_clip", "trim_clip", "toggle_favorite", "frontend_log", "release_window",
];

fn command_allowed(window: &str, command: &str) -> bool {
    window == "main" || (window == "overlay" && OVERLAY_COMMANDS.contains(&command))
}

/// Oyun içi kaplama: oyunun üstünde saydam, her zaman üstte, görev çubuğunda görünmeyen pencere.
/// Kenarlıksız pencere modunda oyunun üstünde görünür; exclusive tam ekranda görünmez.
/// Pencereyi gösterir ya da gizler ve arayüze bildirir. WebView2, gizlenen ve küçültülen pencerede
/// `document.hidden` değerini değiştirmez (denendi); arayüz yoklamalarını bu olayla durdurur.
fn set_shown(window: &tauri::WebviewWindow, shown: bool) {
    let _ = if shown { window.show() } else { window.hide() };
    tell_shown(window.app_handle(), window.label(), shown);
}

fn tell_shown(app: &tauri::AppHandle, label: &str, shown: bool) {
    let _ = app.emit("window-shown", serde_json::json!({ "label": label, "shown": shown }));
}

/// Pencere açma ve bırakma sırayla yapılır; kapanmakta olan pencere gösterilmeye çalışılmaz.
static WINDOWS: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Bırakılan ana pencerenin yeri: konum, boyut, ekranı kaplıyor mu.
type Place = (tauri::PhysicalPosition<i32>, tauri::PhysicalSize<u32>, bool);
static MAIN_PLACE: std::sync::Mutex<Option<Place>> = std::sync::Mutex::new(None);

/// Ana pencereyi öne getirir; yoksa kurar. Pencere kurmak olay döngüsünü beklediğinden ayrı iş
/// parçacığında çalışır: olay işleyicisinin içinde Windows'ta kilitlenir.
fn open_main(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let scale = app.state::<Engine>().settings().ui_scale;
        if let Err(error) = show_main(&app, scale) {
            eprintln!("Pencere açılamadı: {error}");
            toast::show("AxT Capture penceresi açılamadı", false);
        }
    });
}

fn show_main(app: &tauri::AppHandle, scale: f32) -> tauri::Result<()> {
    let _turn = WINDOWS.lock().unwrap_or_else(|e| e.into_inner());
    let window = match app.get_webview_window("main") {
        Some(window) => window,
        None => {
            let config = app.config().app.windows.iter().find(|w| w.label == "main").ok_or(tauri::Error::WindowNotFound)?;
            let window = tauri::WebviewWindowBuilder::from_config(app, config)?.visible(false).build()?;
            apply_ui_scale(app, scale);
            restore_place(&window);
            window
        }
    };
    set_shown(&window, true);
    let _ = window.unminimize();
    let _ = window.set_focus();
    Ok(())
}

fn restore_place(window: &tauri::WebviewWindow) {
    let Some((at, size, maximized)) = *MAIN_PLACE.lock().unwrap_or_else(|e| e.into_inner()) else { return };
    if maximized {
        let _ = window.maximize();
        return;
    }
    // O ekran artık takılı değilse pencere ortada açılır.
    let (x, y) = (at.x as f64 + size.width as f64 / 2.0, at.y as f64 + 20.0);
    if window.app_handle().monitor_from_point(x, y).ok().flatten().is_some() {
        let _ = window.set_position(at);
        let _ = window.set_size(size);
    }
}

/// Tepsideyken boşta kalan pencereyi kapatır; WebView2 belleği geri verilir. Kaybolacak bir iş olup
/// olmadığına arayüz karar verir (src/lib/idle.js). Görünen pencere kapatılmaz.
#[tauri::command(async)]
fn release_window(window: tauri::WebviewWindow) -> bool {
    let _turn = WINDOWS.lock().unwrap_or_else(|e| e.into_inner());
    if window.is_visible().unwrap_or(true) {
        return false;
    }
    if window.label() == "main" && !window.is_minimized().unwrap_or(true) {
        if let (Ok(at), Ok(size), Ok(maximized)) = (window.outer_position(), window.inner_size(), window.is_maximized()) {
            *MAIN_PLACE.lock().unwrap_or_else(|e| e.into_inner()) = Some((at, size, maximized));
        }
    }
    if window.destroy().is_err() {
        return false;
    }
    let (app, label) = (window.app_handle(), window.label());
    for _ in 0..100 {
        if app.get_webview_window(label).is_none() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    true
}

/// Tepsideyken hiç pencere kalmayabilir; uygulama yalnızca açıkça istenince kapanır.
fn stay_in_tray(event: tauri::RunEvent) {
    if let tauri::RunEvent::ExitRequested { code: None, api, .. } = event {
        api.prevent_exit();
    }
}

fn quit_app(app: &tauri::AppHandle) {
    let _ = app.state::<Engine>().stop();
    app.exit(0)
}

fn context() -> tauri::Context {
    tauri::generate_context!()
}

fn toggle_overlay(app: &tauri::AppHandle) {
    let _turn = WINDOWS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(window) = app.get_webview_window("overlay") {
        if window.is_visible().unwrap_or(false) {
            set_shown(&window, false);
        } else {
            set_shown(&window, true);
            let _ = window.set_focus();
            let _ = app.emit_to("overlay", "overlay-shown", 0);
        }
        return;
    }
    let monitor = app.primary_monitor().ok().flatten();
    let builder = tauri::WebviewWindowBuilder::new(app, "overlay", tauri::WebviewUrl::App("index.html#overlay".into()))
        .title("AxT Capture kaplama")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(true);
    let builder = match &monitor {
        Some(m) => {
            let scale = m.scale_factor();
            let size = m.size().to_logical::<f64>(scale);
            let pos = m.position().to_logical::<f64>(scale);
            builder.inner_size(size.width, size.height).position(pos.x, pos.y)
        }
        None => builder.maximized(true),
    };
    match builder.build() {
        Ok(window) => {
            exclude_from_capture(&window);
            let _ = window.set_focus();
        }
        Err(error) => {
            let _ = app.emit("notice", format!("Kaplama açılamadı: {error}"));
        }
    }
}

/// Kaplama kendi kayıtlarımıza (ekran/masaüstü yakalama) girmesin.
fn exclude_from_capture(window: &tauri::WebviewWindow) {
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        #[link(name = "user32")]
        extern "system" {
            fn SetWindowDisplayAffinity(hwnd: isize, affinity: u32) -> i32;
        }
        const WDA_EXCLUDEFROMCAPTURE: u32 = 0x11;
        unsafe {
            SetWindowDisplayAffinity(hwnd.0 as isize, WDA_EXCLUDEFROMCAPTURE);
        }
    }
}

fn updater(app: &tauri::AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    let url = app.state::<Engine>().snapshot().settings.update_url.trim().to_string();
    if url.is_empty() {
        return Err("Güncelleme adresi ayarlanmadı (Ayarlar → Güncellemeler).".into());
    }
    let url = tauri::Url::parse(&url).map_err(|e| format!("Güncelleme adresi geçersiz: {e}"))?;
    app.updater_builder()
        .endpoints(vec![url])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())
}

/// Yeni sürüm varsa numarasını döner.
#[tauri::command]
async fn check_update(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let update = updater(&app)?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| u.version))
}

/// Yeni sürümü indirir (imzası doğrulanır), kurar ve uygulamayı yeniden başlatır.
#[tauri::command]
async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    let update = updater(&app)?.check().await.map_err(|e| e.to_string())?.ok_or("Zaten en güncel sürüm.")?;
    let _ = app.state::<Engine>().stop();
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart();
}

#[tauri::command]
fn hide_overlay(app: tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("overlay") {
        set_shown(&window, false);
    }
}

#[tauri::command]
fn copy_text(text: String) {
    engine::copy_text(&text);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    std::panic::set_hook(Box::new(|info| {
        let msg = format!("PANIC: {}\nLocation: {:?}\nBacktrace:\n{:?}", info, info.location(), std::backtrace::Backtrace::capture());
        let dir = crate::models::default_output_dir();
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join("crash.log"), &msg);
        eprintln!("{}", msg);
    }));

    elevate::wait_for_previous();
    if elevate::relaunch_if_needed(engine::load_settings().run_as_admin) {
        return;
    }

    let commands: Box<dyn Fn(tauri::ipc::Invoke) -> bool + Send + Sync> = Box::new(tauri::generate_handler![
        snapshot,
        jobs::jobs_list,
        jobs::jobs_clear,
        jobs::job_cancel,
        jobs::job_open,
        jobs::job_report,
        jobs::job_close,
        import_match_demo,
        attach_match_demos,
        recording_encoder,
        check_update,
        install_update,
        hide_overlay,
        release_window,
        copy_text,
        list_windows,
        select_window,
        save_settings,
        set_ui_scale,
        test_hud_detect,
        start_replay,
        start_session,
        stop_session,
        set_replay,
        stop_capture,
        save_instant_clip,
        trial_clip,
        add_bookmark,
        take_screenshot,
        trim_clip,
        delete_clip,
        delete_match,
        clear_matches,
        open_gpu_settings,
        test_microphone,
        mark_moment,
        toggle_favorite,
        update_clip,
        albums_list,
        album_create,
        album_add,
        album_remove,
        album_rename,
        album_delete,
        album_set,
        album_export,
        refresh_people,
        tag_catalog,
        film_reel,
        storage_info,
        list_mics,
        compress_library_info,
        compress_library_start,
        compress_library_stop,
        trash_list,
        trash_restore,
        trash_purge,
        backup_create,
        backup_restore,
        relink_missing,
        status,
        storage_notices,
        storage_allow_overwrite,
        sync_library,
        supercut,
        split_session,
        perf_stats,
        storage_analysis,
        purge_editor_files,
        export_clips,
        list_gpus,
        cycle_game,
        list_webcams,
        webcam_preview,
        list_audio_apps,
        rescan_linked,
        make_screen_template,
        save_screen_template,
        test_screen_trigger,
        teach_screen_trigger,
        scan_screen_trigger,
        screen_trigger_report,
        share_clip,
        refresh_share_link,
        copy_clip_file,
        fit_clip,
        store_share_secret,
        share_secret_status,
        send_to_discord,
        reveal_file,
        frontend_log,
        export_edit,
        install_game_hook,
        auto_clip_status,
        auto_clip_catalog,
        list_games,
        auto_clip_events,
        auto_clip_test,
        list_monitors,
        studio_stats,
        make_montage,
        save_coach_note,
        store_youtube_token,
        toggle_live_overlay,
        is_elevated,
        pick_folder,
        open_folder,
        editor::editor_probe,
        editor::editor_paths,
        editor::editor_pick_files,
        editor::editor_import_bytes,
        editor::editor_waveform,
        editor::editor_audio_stream,
        editor::editor_filmstrip,
        editor::editor_proxy,
        editor::editor_preview_proxy,
        editor::editor_reverse,
        assets::assets_search,
        assets::assets_fetch,
        assets::assets_manifest,
        assets::assets_installed,
        assets::assets_licenses,
        assets::app_info,
        assets::assets_install,
        assets::assets_remove,
        editor::editor_scan_folder,
        editor::editor_render_begin,
        editor::editor_render_chunk,
        editor::editor_render_finish,
        editor::editor_render_cancel,
        editor::editor_save_snapshot,
        editor::editor_projects_list,
        editor::editor_project_save,
        editor::editor_project_load,
        editor::editor_project_delete,
        editor::editor_library_get,
        editor::editor_library_save,
        editor::editor_whisper_status,
        editor::editor_whisper_install,
        editor::editor_transcribe
    ]);
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            open_main(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Engine::new())
        .setup(|app| {
            let _ = HOST.set(app.handle().clone());
            asset_scope::allow_settings(&app.state::<Engine>().settings());
            let handle = app.handle().clone();
            let port = app.state::<Engine>().snapshot().settings.gsi_port;
            let reminded = std::sync::Mutex::new(String::new());
            telemetry::spawn(port, move |event| {
                let engine = handle.state::<Engine>();
                let remind = event.kind == "heartbeat" && { let s = engine.settings(); s.remind_clip && !s.streamer_mode };
                let game_name = event.game.clone();
                if let Some(clip) = engine.ingest(event) {
                    finish_clip(&engine, &clip);
                    let _ = handle.emit("clip-saved", &clip);
                    // FAZ M7 · Yakalanan olay bildirimi (oyun içi; kayda girmez). Ayrı anahtar.
                    let s = engine.settings();
                    if s.notify_events && s.notify_on_clip && !s.streamer_mode {
                        toast::show(&format!("Yakalandı: {}", clip.title), true);
                        let _ = handle.emit("notice", format!("Otomatik klip: {}", clip.title));
                    }
                } else if remind && !game_name.is_empty() {
                    let mut last = reminded.lock().unwrap_or_else(|e| e.into_inner());
                    if *last != game_name {
                        *last = game_name.clone();
                        let _ = handle.emit("notice", format!("{game_name} açık. Klip almak için kısayolu kullan."));
                    }
                }
            });
            // PUBG maç sonu analizi (Medal'in PUBG yöntemi): maç bitip oyun replay klasörünü yazınca
            // kendi olaylarını oku ve maç boyunca tutulan kayıttan klipleri kes.
            let pubg = app.handle().clone();
            std::thread::spawn(move || {
                affinity::pin_background();
                let mut seen = std::time::SystemTime::now();
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    let engine = pubg.state::<Engine>();
                    let settings = engine.settings();
                    if !settings.pubg_replay {
                        seen = std::time::SystemTime::now();
                        continue;
                    }
                    for dir in pubg_replay::finished_since(seen) {
                        if let Ok(done) = std::fs::metadata(dir.join("PUBG.final")).and_then(|m| m.modified()) {
                            seen = seen.max(done);
                        }
                        // Oyun klasörü yazmayı bitirsin.
                        std::thread::sleep(std::time::Duration::from_secs(2));
                        let me = pubg_replay::own_steam_ids();
                        let Ok(found) = pubg_replay::parse(&dir, &me) else { continue };
                        for clip in pubg_saves(&engine, &settings, &found) {
                            finish_clip(&engine, &clip);
                            let _ = pubg.emit("clip-saved", &clip);
                            let _ = pubg.emit("notice", format!("Maç sonu klibi: {}", clip.title));
                        }
                    }
                }
            });
            // Açılıştan biraz sonra güncelleme var mı bak; varsa yalnızca haber ver.
            let update_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(20)).await;
                if let Ok(Some(version)) = check_update(update_app.clone()).await {
                    let _ = update_app.emit("update-available", &version);
                    let _ = update_app.emit("notice", format!("AxT Capture {version} hazır. Ayarlar → Güncellemeler'den kurabilirsin."));
                }
            });
            // Discord Rich Presence: oyun açıkken "Counter-Strike 2 with AxT Capture" (Medal gibi).
            let presence_app = app.handle().clone();
            std::thread::spawn(move || {
                affinity::pin_background();
                let opened = chrono::Local::now();
                let mut presence: Option<(String, discord_rpc::Presence)> = None;
                let mut shown = (String::new(), 0i64);
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(15));
                    let id = presence_app.state::<Engine>().settings().discord_presence_id.trim().to_string();
                    if id.is_empty() {
                        presence = None;
                        continue;
                    }
                    let snap = presence_app.state::<Engine>().snapshot();
                    if presence.as_ref().map_or(true, |(current, _)| *current != id) {
                        presence = discord_rpc::Presence::connect(&id).ok().map(|p| (id.clone(), p));
                        shown = (String::new(), 0);
                    }
                    let Some((_, rpc)) = presence.as_mut() else { continue };
                    let game = snap.live.game.clone();
                    let result = if game.is_empty() || game == "Masaüstü" {
                        shown = (String::new(), 0);
                        rpc.clear()
                    } else {
                        if shown.0 != game {
                            shown = (game.clone(), chrono::Utc::now().timestamp());
                        }
                        let count = snap
                            .clips
                            .iter()
                            .filter(|c| c.game == game && matches!(c.kind.as_str(), "clip" | "trim"))
                            .filter(|c| chrono::DateTime::parse_from_rfc3339(&c.created_at).is_ok_and(|t| t >= opened))
                            .count();
                        rpc.set_game(&game, count, shown.1)
                    };
                    if result.is_err() {
                        // Discord kapandı ya da bağlantı koptu; sonraki turda yeniden bağlan.
                        presence = None;
                    }
                }
            });
            // Maç sonu: "tüm maçı kaydet" vurgularını kes ve özet videoyu hazırla.
            let matches_app = app.handle().clone();
            std::thread::spawn(move || {
                affinity::pin_background();
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    let engine = matches_app.state::<Engine>();
                    // Oyun kapandı: ertelenen özetler ve yeniden kodlamalar.
                    if !share::games_open() {
                        run_deferred();
                        if engine.has_summaries() {
                            for clip in engine.build_summaries() {
                                let _ = matches_app.emit("clip-saved", &clip);
                                let _ = matches_app.emit("notice", format!("Maç özetin hazır: {}", clip.title));
                                toast::show("Maç özetin hazır", true);
                            }
                            let _ = matches_app.emit("library-changed", 0);
                        }
                    }
                    if !engine.has_match_jobs() {
                        continue;
                    }
                    // Son olayın olay sonrası süresi tampona yazılsın.
                    std::thread::sleep(std::time::Duration::from_secs(12));
                    let quiet = {
                        let s = engine.settings();
                        s.streamer_mode || !s.notify_on_clip
                    };
                    for (clip, summary) in engine.process_match_jobs() {
                        finish_clip(&engine, &clip);
                        let _ = matches_app.emit("clip-saved", &clip);
                        if summary {
                            if !quiet {
                                toast::show("Maç özetin hazır", true);
                            }
                            let _ = matches_app.emit("notice", format!("Maç özetin hazır: {}", clip.title));
                        } else {
                            let _ = matches_app.emit("notice", format!("Maç vurgusu: {}", clip.title));
                        }
                    }
                    let _ = matches_app.emit("library-changed", 0);
                }
            });
            let pusher = app.handle().clone();
            std::thread::spawn(move || {
                affinity::pin_background();
                push_live(&pusher);
            });
            let watcher = app.handle().clone();
            std::thread::spawn(move || {
                affinity::pin_background();
                let mut was_open = false;
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(60));
                    let open = share::games_open();
                    let engine = watcher.state::<Engine>();
                    let settings = engine.settings();
                    cleanup::run(std::path::Path::new(&settings.output_dir), &settings);
                    engine.expire_shares();
                    // İndirilen CS2 demolarını maçlarla eşleştir (oyun kapalıyken; ayrıştırma önbelleklidir).
                    let attached = if open { Vec::new() } else { engine.attach_demos() };
                    if !attached.is_empty() {
                        let _ = watcher.emit("notice", "Maç demosu bulundu: tüm oyuncuların istatistikleri eklendi".to_string());
                        complete_missed(&watcher, &attached);
                        let _ = watcher.emit("library-changed", 0);
                    }
                    engine.trash_expire();
                    engine.fingerprint_backlog(5);
                    // Depolama sıkıştırma: gece ve oyun kapalıyken, dakikada en fazla bir klip.
                    if !open && settings.compress_after_days > 0 && compress::night(chrono::Timelike::hour(&chrono::Local::now())) {
                        static TOLD: std::sync::Once = std::sync::Once::new();
                        if compress::pick_encoder().is_none() {
                            TOLD.call_once(|| drop(watcher.emit("notice", compress::NO_ENCODER)));
                        } else if let Some((title, saved)) = engine.compress_one(settings.compress_after_days) {
                            let _ = watcher.emit("notice", format!("Sıkıştırıldı: {title} ({} MB kazanıldı)", saved / 1_000_000));
                            let _ = watcher.emit("library-changed", 0);
                        }
                    }
                    // Puanı olmayan eski klipleri oyun yokken azar azar ölç.
                    if !open && engine.score_backlog(4) > 0 {
                        let _ = watcher.emit("library-changed", 0);
                    }
                    if !open {
                        // "Oyun kapanınca" yüklemeleri
                        let pending = cloud::take_pending();
                        let expiry = settings.share_expiry_days;
                        let any = !pending.is_empty();
                        for id in pending {
                            match engine.share_clip(&id, "", expiry) {
                                Ok(shared) => {
                                    let _ = watcher.emit("notice", format!("Bağlantı hazır: {}", shared.title));
                                }
                                Err(error) if error == jobs::CANCELLED => {}
                                Err(error) => {
                                    let _ = watcher.emit("notice", format!("Yükleme başarısız: {error}"));
                                }
                            }
                        }
                        if any {
                            let _ = watcher.emit("library-changed", 0);
                        }
                    }
                    if was_open && !open {
                        if settings.focus_on_exit {
                            open_main(&watcher);
                        }
                        let clips: Vec<_> = engine.snapshot().clips.into_iter().filter(|c| c.kind == "clip").take(6).collect();
                        let dir = std::path::PathBuf::from(&settings.output_dir).join("clips");
                        let output = dir.join(format!("auto-montage-{}.mp4", chrono::Local::now().timestamp()));
                        if montage::build(&clips, &output).is_ok() {
                            let clip = engine.adopt_file(output.to_string_lossy().to_string(), "Oyun sonu montajı".into(), "Montaj".into());
                            let _ = watcher.emit("notice", format!("Montaj hazır: {}", clip.title));
                        }
                    }
                    was_open = open;
                }
            });
            // Klip klasöründen elle silinen dosyalar kütüphaneden de düşer. Klasör değişmediyse tur
            // yalnızca klasörün değişme zamanına bakar.
            let sync_app = app.handle().clone();
            std::thread::spawn(move || {
                affinity::pin_background();
                let mut first = true;
                loop {
                    if sync_app.state::<Engine>().sync_library(first) {
                        let _ = sync_app.emit("library-changed", 0);
                    }
                    first = false;
                    std::thread::sleep(std::time::Duration::from_secs(3));
                }
            });
            let linked_app = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(8));
                let added = linked_app.state::<Engine>().scan_linked();
                if added > 0 {
                    let _ = linked_app.emit("notice", format!("{added} harici kayıt kütüphaneye eklendi"));
                    let _ = linked_app.emit("library-changed", added);
                }
                std::thread::sleep(std::time::Duration::from_secs(112));
            });
            let kick_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    let settings = kick_app.state::<Engine>().settings();
                    let mut wait = 8;
                    if settings.kick_enabled {
                        let wanted = || {
                            let now = kick_app.state::<Engine>().settings();
                            now.kick_enabled && now.kick_channel == settings.kick_channel
                        };
                        let on_clip = || {
                            let app = kick_app.clone();
                            // Klip kaydı saniyeler sürebilir; sohbet bağlantısı beklemesin.
                            tauri::async_runtime::spawn_blocking(move || {
                                let engine = app.state::<Engine>();
                                if let Ok(clip) = engine.save_clip(engine.settings().clip_seconds) {
                                    finish_clip(&engine, &clip);
                                    let _ = app.emit("clip-saved", &clip);
                                }
                            });
                        };
                        if let Err(e) = kick_listener::listen(settings.kick_channel.trim(), wanted, on_clip).await {
                            eprintln!("[kick] {e}");
                            wait = 60;
                        }
                    }
                    tokio::time::sleep(std::time::Duration::from_secs(wait)).await;
                }
            });
            let boot = app.state::<Engine>().snapshot().settings;
            apply_launch(boot.launch_on_startup);
            voice::forget_recordings();
            if !boot.start_minimized {
                open_main(app.handle());
            }
            {
                let engine = app.state::<Engine>();
                if boot.record_on_start && boot.recording_mode == "session" {
                    let _ = engine.start_session();
                } else if boot.auto_buffer || boot.record_on_start {
                    // Medal gibi: uygulama açıkken anlık tekrar her zaman hazır.
                    let _ = engine.start_replay();
                }
            }
            bind_shortcuts(app.handle());
            let show = MenuItem::with_id(app, "show", "AxT Capture'ı aç", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let icon = app.default_window_icon().cloned();
            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("AxT Capture")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => open_main(app),
                    "quit" => quit_app(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        open_main(tray.app_handle());
                    }
                });
            if let Some(icon) = icon {
                tray = tray.icon(icon);
            }
            if let Err(e) = tray.build(app) {
                eprintln!("Tray oluşturulamadı: {e}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let app = window.app_handle();
                if window.label() == "main" && app.state::<Engine>().settings().quit_on_close {
                    return quit_app(app);
                }
                let _ = window.hide();
                tell_shown(window.app_handle(), window.label(), false);
            }
            // Simge durumuna küçültme ve geri açma; aynı durum yinelenince olay yollanmaz.
            if let tauri::WindowEvent::Resized(_) = event {
                static SMALL: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
                let small = window.is_minimized().unwrap_or(false);
                if window.label() == "main" && SMALL.swap(small, std::sync::atomic::Ordering::Relaxed) != small {
                    tell_shown(window.app_handle(), "main", !small);
                }
            }
        })
        .invoke_handler(move |invoke| {
            if command_allowed(invoke.message.webview_ref().label(), invoke.message.command()) {
                return commands(invoke);
            }
            invoke.resolver.reject("Bu pencere bu komutu çalıştıramaz.");
            true
        })
        .build(context())
        .expect("AxT Capture başlatılamadı")
        .run(|_, event| stay_in_tray(event));
}

#[cfg(test)]
mod hotkey_tests {
    use super::*;
    use tauri_plugin_global_shortcut::Modifiers;

    #[test]
    fn parses_plain_and_combined_hotkeys() {
        assert_eq!(parse_hotkey("F8", Code::F7), Shortcut::new(None, Code::F8));
        assert_eq!(parse_hotkey("Alt+F8", Code::F7), Shortcut::new(Some(Modifiers::ALT), Code::F8));
        assert_eq!(parse_hotkey("ctrl+shift+f10", Code::F7), Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::F10));
        assert_eq!(parse_hotkey("Alt+C", Code::F7), Shortcut::new(Some(Modifiers::ALT), Code::KeyC));
        assert_eq!(parse_hotkey("", Code::F6), Shortcut::new(None, Code::F6));
        assert_ne!(parse_hotkey("Alt+F8", Code::F7).id(), parse_hotkey("F8", Code::F7).id());
    }
}

#[cfg(test)]
mod window_access_tests {
    use super::*;

    #[test]
    fn overlay_can_run_only_its_own_commands() {
        for command in ["save_settings", "backup_restore", "trash_purge", "open_folder", "store_share_secret", "install_update", "editor::editor_probe", "editor_probe"] {
            assert!(command_allowed("main", command));
            assert!(!command_allowed("overlay", command), "{command}");
            assert!(!command_allowed("baska", command), "{command}");
        }
    }

    #[test]
    fn live_state_is_sent_once_per_change_and_again_when_a_window_opens() {
        let at = |seconds| models::LiveState { session_seconds: seconds, ..Default::default() };
        let mut last = None;
        assert_eq!(next_live(&mut last, Some(at(1))), Some(at(1)));
        assert_eq!(next_live(&mut last, Some(at(1))), None);
        assert_eq!(next_live(&mut last, Some(at(2))), Some(at(2)));
        assert_eq!(next_live(&mut last, None), None);
        assert_eq!(next_live(&mut last, Some(at(2))), Some(at(2)));
    }

    /// Kaplama yeni bir komut kullanmaya başlarsa listeye de eklenmeli; yoksa düğme sessizce çalışmaz.
    #[test]
    fn overlay_ui_commands_are_all_allowed() {
        let ui = include_str!("../../src/shell/Overlay.jsx");
        let bridge = include_str!("../../src/lib/desktop.js");
        let quoted = |text: &str| text.split('\'').next().unwrap_or("").to_string();
        let mut used: Vec<String> = ui.split("call('").skip(1).map(quoted).collect();
        used.extend(["stop_session", "start_session", "release_window"].map(String::from));
        for helper in ui.split("desktop.").skip(1).map(|t| t.split('(').next().unwrap_or("")) {
            let body = bridge.split(&format!("\n  {helper}: ")).nth(1).unwrap_or_else(|| panic!("desktop.{helper} yok"));
            used.push(quoted(body.split("call('").nth(1).unwrap()));
        }
        assert!(used.len() > 8);
        for command in used {
            assert!(command_allowed("overlay", &command), "{command}");
        }
    }

    /// Gerçek pencerelerle (AXT_WINDOW_TEST=1): ayrı veri klasörüyle açılır, ayarlara dokunmaz. Dışarıdan
    /// bellek ölçülebilsin diye her aşamada adını yazıp AXT_WINDOW_TEST saniye bekler.
    #[test]
    fn hidden_window_is_released_and_comes_back() {
        let Some(wait) = std::env::var("AXT_WINDOW_TEST").ok().and_then(|v| v.parse().ok()) else { return };
        let stage = move |name: &str| {
            println!("AŞAMA {name}");
            std::thread::sleep(std::time::Duration::from_secs(wait));
        };
        let mut context = context();
        context.config_mut().identifier = "com.axthrowa.axtcapture.test".into();
        let app = tauri::Builder::default().any_thread().invoke_handler(tauri::generate_handler![release_window]).build(context).unwrap();
        let handle = app.handle().clone();
        let steps = std::thread::spawn(move || {
            let find = |label: &str| handle.get_webview_window(label);
            let ask = |label: &str| find(label).unwrap().eval("window.__TAURI_INTERNALS__.invoke('release_window')").unwrap();
            let gone = |label: &str| (0..100).any(|_| { std::thread::sleep(std::time::Duration::from_millis(50)); find(label).is_none() });
            let run = || -> Result<(), String> {
                stage("başlangıç");
                show_main(&handle, 1.0).map_err(|e| e.to_string())?;
                stage("açık");
                ask("main");
                std::thread::sleep(std::time::Duration::from_secs(1));
                let window = find("main").ok_or("görünen pencere kapandı")?;
                let size = tauri::PhysicalSize::new(1300u32, 800u32);
                window.set_size(size).unwrap();
                window.set_position(tauri::PhysicalPosition::new(60, 50)).unwrap();
                let at = window.outer_position().unwrap();
                set_shown(&window, false);
                stage("gizli");
                ask("main");
                if !gone("main") {
                    return Err("gizli pencere kapanmadı".into());
                }
                stage("bırakıldı");
                toggle_overlay(&handle);
                set_shown(&find("overlay").ok_or("kaplama ana pencere olmadan açılmadı")?, false);
                std::thread::sleep(std::time::Duration::from_secs(2));
                ask("overlay");
                if !gone("overlay") {
                    return Err("gizli kaplama kapanmadı".into());
                }
                let started = std::time::Instant::now();
                show_main(&handle, 1.0).map_err(|e| e.to_string())?;
                println!("yeniden açılış {:?}", started.elapsed());
                let window = find("main").ok_or("pencere geri gelmedi")?;
                let now = (window.outer_position().unwrap(), window.inner_size().unwrap(), window.is_visible().unwrap());
                if now != (at, size, true) {
                    return Err(format!("yeri değişti: {now:?}, beklenen {at:?} {size:?}"));
                }
                stage("yeniden");
                Ok(())
            };
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(run));
            handle.exit(0);
            result
        });
        app.run_return(|_, event| stay_in_tray(event));
        assert_eq!(steps.join().unwrap().expect("çöktü"), Ok(()));
    }

    #[test]
    fn overlay_has_its_own_minimal_capability() {
        let read = |text: &str| serde_json::from_str::<serde_json::Value>(text).unwrap();
        let main = read(include_str!("../capabilities/default.json"));
        assert_eq!(main["windows"], serde_json::json!(["main"]));
        let overlay = read(include_str!("../capabilities/overlay.json"));
        assert_eq!(overlay["windows"], serde_json::json!(["overlay"]));
        assert_eq!(overlay["permissions"], serde_json::json!(["core:event:default"]));
    }
}
