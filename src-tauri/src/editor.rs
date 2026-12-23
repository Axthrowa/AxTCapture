//! Video düzenleyici komutları (Tauri). Ağır işler arka plan iş parçacığında çalışır.

use crate::tool::{LONG, Tool};
use crate::editor_core::{self as core, AudioEntry, MediaInfo, Proxy, Segment};
use crate::engine::Engine;
use crate::models::Clip;
use crate::win::{Dialog, Pick};
use serde::Deserialize;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::{Arc, Mutex, OnceLock};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager};

fn root(app: &AppHandle) -> PathBuf {
    let dir = app.state::<Engine>().editor_root();
    let _ = fs::create_dir_all(&dir);
    dir
}

fn cache_dir(app: &AppHandle) -> PathBuf {
    root(app).join("cache")
}

/// Arayüzden gelen medya yolu ffmpeg'e verilmeden önce denetlenir.
fn media_file(path: &str) -> Result<(), String> {
    crate::asset_scope::local_file(path).map(|_| ())
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

fn header(request: &Request<'_>, name: &str) -> Option<String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(|s| urlencoding_decode(s))
}

fn urlencoding_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn raw_body(request: &Request<'_>) -> Result<Vec<u8>, String> {
    match request.body() {
        InvokeBody::Raw(data) => Ok(data.clone()),
        _ => Err("Ham veri bekleniyordu.".into()),
    }
}

fn stamp() -> String {
    chrono::Local::now().format("%Y%m%d_%H%M%S_%3f").to_string()
}

// ---------------------------------------------------------------------------
// Medya
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn editor_probe(path: String) -> Result<MediaInfo, String> {
    let info = blocking({
        let path = path.clone();
        move || media_file(&path).and_then(|_| core::probe(&path))
    })
    .await?;
    crate::asset_scope::allow_file(&path);
    Ok(info)
}

#[tauri::command]
pub async fn editor_paths(app: AppHandle) -> Result<serde_json::Value, String> {
    let r = root(&app);
    Ok(serde_json::json!({ "root": r, "assets": r.join("assets"), "projects": r.join("projects") }))
}

#[tauri::command]
pub async fn editor_pick_files(filter: String) -> Result<Vec<String>, String> {
    blocking(move || {
        const VIDEO: &str = "*.mp4;*.mkv;*.mov;*.webm;*.avi;*.m4v";
        const AUDIO: &str = "*.mp3;*.wav;*.ogg;*.m4a;*.aac;*.flac;*.opus";
        const IMAGE: &str = "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp";
        let all = [VIDEO, AUDIO, IMAGE].join(";");
        let kind = match filter.as_str() {
            "video" => ("Videolar", VIDEO),
            "audio" => ("Sesler", AUDIO),
            "image" => ("Görseller", IMAGE),
            _ => ("Tüm medya", all.as_str()),
        };
        let files = Dialog { pick: Pick::Files, title: "AxT Capture - Medya seç", filters: &[kind, ("Tüm dosyalar", "*.*")], name: "", folder: None }.show()?;
        files.iter().for_each(|f| crate::asset_scope::allow_file(f));
        Ok(files)
    })
    .await
}

#[tauri::command]
pub async fn editor_import_bytes(app: AppHandle, request: Request<'_>) -> Result<MediaInfo, String> {
    let name = core::sanitize(&header(&request, "x-name").unwrap_or_else(|| "dosya.bin".into()));
    let data = raw_body(&request)?;
    let dir = root(&app).join("assets");
    blocking(move || {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let mut target = dir.join(&name);
        let builtin = name.starts_with("axt_sfx_");
        if target.exists() {
            let same = fs::metadata(&target).map(|m| m.len() == data.len() as u64).unwrap_or(false);
            if !(builtin && same) {
                target = dir.join(format!("{}_{}", stamp(), name));
            }
        }
        if !target.exists() {
            fs::write(&target, &data).map_err(|e| e.to_string())?;
        }
        core::probe(&target.to_string_lossy())
    })
    .await
}

#[tauri::command]
pub async fn editor_waveform(app: AppHandle, path: String, stream: Option<usize>) -> Result<Vec<u8>, String> {
    let cache = cache_dir(&app);
    blocking(move || media_file(&path).and_then(|_| core::waveform(&cache, &path, stream.unwrap_or(0)))).await
}

/// Bir ses akışını önizleme için ayrı dosyaya çıkarır (oyun / Discord / mikrofon izleri).
#[tauri::command]
pub async fn editor_audio_stream(app: AppHandle, path: String, stream: usize) -> Result<String, String> {
    let cache = cache_dir(&app);
    blocking(move || media_file(&path).and_then(|_| core::audio_stream_file(&cache, &path, stream))).await
}

#[tauri::command]
pub async fn editor_filmstrip(app: AppHandle, path: String) -> Result<String, String> {
    let cache = cache_dir(&app);
    blocking(move || media_file(&path).and_then(|_| core::filmstrip(&cache, &path))).await
}

#[tauri::command]
pub async fn editor_proxy(app: AppHandle, path: String, start: f64, end: f64, max_w: u32, max_h: u32) -> Result<Proxy, String> {
    let cache = cache_dir(&app);
    blocking(move || media_file(&path).and_then(|_| core::proxy(&cache, &path, start, end, max_w.max(64), max_h.max(64)))).await
}

/// Seçili bölümün ters çevrilmiş kopyası (FAZ I1 · Ters oynat).
#[tauri::command]
pub async fn editor_reverse(app: AppHandle, path: String, start: f64, end: f64) -> Result<String, String> {
    let cache = cache_dir(&app);
    blocking(move || media_file(&path).and_then(|_| core::reverse_segment(&cache, &path, start, end))).await
}

#[tauri::command]
pub async fn editor_preview_proxy(app: AppHandle, path: String) -> Result<String, String> {
    let cache = cache_dir(&app);
    blocking(move || media_file(&path).and_then(|_| core::preview_proxy(&cache, &path))).await
}

#[tauri::command]
pub async fn editor_scan_folder(path: String) -> Result<Vec<MediaInfo>, String> {
    blocking(move || {
        if !crate::asset_scope::local_file(&path).is_ok_and(|p| p.is_dir()) {
            return Err(format!("Klasör bulunamadı: {path}"));
        }
        crate::asset_scope::allow_tree(&path);
        Ok(core::scan_folder(&path))
    })
    .await
}

// ---------------------------------------------------------------------------
// Dışa aktarma
// ---------------------------------------------------------------------------

struct Session {
    dir: PathBuf,
    mode: String,
    fps: u32,
    /// Görüntü dosyası ya da kodlayıcının girişi. Kodlayıcı yavaşsa yazma bekler: kilit oturuma özeldir.
    sink: Mutex<Option<Box<dyn Write + Send>>>,
    child: Mutex<Option<Child>>,
    video: PathBuf,
}

fn sessions() -> &'static Mutex<HashMap<String, Arc<Session>>> {
    static S: OnceLock<Mutex<HashMap<String, Arc<Session>>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderSpec {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub mode: String,
    #[serde(default)]
    pub quality: String,
}

#[tauri::command]
pub async fn editor_render_begin(app: AppHandle, spec: RenderSpec) -> Result<String, String> {
    let token = format!("r{}", stamp());
    let dir = root(&app).join("render").join(&token);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let fps = spec.fps.clamp(1, 240);
    let (sink, child, video): (Option<Box<dyn Write + Send>>, _, _) = if spec.mode == "h264" {
        let video = dir.join("video.h264");
        (Some(Box::new(fs::File::create(&video).map_err(|e| e.to_string())?)), None, video)
    } else {
        let video = dir.join("video.mp4");
        let mut child = blocking({
            let video = video.clone();
            let q = spec.quality.clone();
            move || core::spawn_jpeg_encoder(fps, &q, &video)
        })
        .await?;
        (child.stdin.take().map(|s| Box::new(s) as _), Some(child), video)
    };
    let _ = (spec.width, spec.height);
    let session = Session { dir, mode: spec.mode, fps, sink: Mutex::new(sink), child: Mutex::new(child), video };
    sessions().lock().unwrap_or_else(|e| e.into_inner()).insert(token.clone(), Arc::new(session));
    Ok(token)
}

#[tauri::command]
pub async fn editor_render_chunk(request: Request<'_>) -> Result<(), String> {
    let token = header(&request, "x-token").ok_or("Oturum anahtarı yok.")?;
    let data = raw_body(&request)?;
    blocking(move || write_chunk(&token, &data)).await
}

fn write_chunk(token: &str, data: &[u8]) -> Result<(), String> {
    let session = sessions().lock().unwrap_or_else(|e| e.into_inner()).get(token).cloned().ok_or("Dışa aktarma oturumu bulunamadı.")?;
    let mut sink = session.sink.lock().unwrap_or_else(|e| e.into_inner());
    sink.as_mut().ok_or("Kodlayıcı girişi kapalı.")?.write_all(data).map_err(|e| format!("Görüntü yazılamadı: {e}"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinishArgs {
    pub token: String,
    pub audio: Vec<AudioEntry>,
    pub duration: f64,
    pub fps: u32,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub game: String,
    /// "mp4" (varsayılan), "webm", "gif", "mp3", "wav"
    #[serde(default)]
    pub format: String,
    /// Hedef dosya boyutu (MB); 0 = sınırsız
    #[serde(default)]
    pub target_mb: f64,
    #[serde(default)]
    pub gif_width: u32,
    /// Ses izlerini ayrı tut: karışık + zaman çizelgesindeki her ses izi ayrı (MKV)
    #[serde(default)]
    pub separate_tracks: bool,
    /// FAZ H5: yumuşak altyazı izi (SRT metni) — MKV/MP4 içine açılıp kapatılabilir iz olarak eklenir
    #[serde(default)]
    pub soft_subtitles: String,
    #[serde(default)]
    pub subtitle_language: String,
    /// Arayüzün "İşler" listesinde açtığı iş; ses ve dosya adımı onun parçası olur.
    #[serde(default)]
    pub job: Option<u64>,
}

#[tauri::command]
pub async fn editor_render_finish(app: AppHandle, args: FinishArgs) -> Result<Clip, String> {
    let session = sessions()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&args.token)
        .ok_or("Dışa aktarma oturumu bulunamadı.")?;
    let output_dir = app.state::<Engine>().output_dir().join("clips");
    let title = if args.title.trim().is_empty() { "Düzenleme".to_string() } else { args.title.clone() };
    let game = args.game.clone();
    let path = blocking(move || crate::jobs::within(args.job, 0.9, || {
        let (dir, mode, fps, video) = (session.dir.clone(), session.mode.clone(), session.fps, session.video.clone());
        drop(session.sink.lock().unwrap_or_else(|e| e.into_inner()).take());
        let child = session.child.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(mut c) = child {
            let st = c.wait().map_err(|e| e.to_string())?;
            if !st.success() {
                let _ = fs::remove_dir_all(&dir);
                return Err("Kodlayıcı hata ile kapandı.".into());
            }
        }
        if fs::metadata(&video).map(|m| m.len()).unwrap_or(0) < 64 {
            let _ = fs::remove_dir_all(&dir);
            return Err("Görüntü verisi alınamadı.".into());
        }
        fs::create_dir_all(&output_dir).map_err(|e| e.to_string())?;
        let multi = args.separate_tracks && (args.format.is_empty() || args.format == "mp4" || args.format == "mkv");
        let out = output_dir.join(format!("edit_{}.{}", stamp(), if multi { "mkv" } else { "mp4" }));
        let v = video.to_string_lossy().to_string();
        let rate = args.fps.max(fps).to_string();
        let vargs: Vec<String> = if mode == "h264" {
            vec!["-fflags".to_string(), "+genpts".to_string(), "-f".to_string(), "h264".to_string(), "-framerate".to_string(), rate, "-i".to_string(), v]
        } else {
            vec!["-i".to_string(), v]
        };
        let total = args.duration.max(0.05);
        let mux = |copy: bool| if multi { core::mux_tracks(&vargs, copy, &args.audio, total, &out) } else { core::mux(&vargs, copy, &args.audio, total, &out) };
        // akış kopyalanamazsa yeniden kodla
        let res = mux(true).or_else(|_| crate::jobs::check().and_then(|_| mux(false)));
        let _ = fs::remove_dir_all(&dir);
        res.inspect_err(|_| drop(fs::remove_file(&out)))?;
        if multi {
            if !args.soft_subtitles.trim().is_empty() {
                core::add_soft_subs(&out, &args.soft_subtitles, &args.subtitle_language)?;
            }
            return Ok(out);
        }
        let format = if args.format.is_empty() { "mp4" } else { args.format.as_str() };
        let done = core::convert(&out, format, args.target_mb, args.duration.max(0.05), args.gif_width).inspect_err(|_| {
            // Başarısız dönüştürmede işlenmiş MP4 kalır; yalnızca iptalde silinir.
            if crate::jobs::check().is_err() {
                let _ = fs::remove_file(&out);
            }
        })?;
        if !args.soft_subtitles.trim().is_empty() && matches!(format, "mp4" | "mkv") {
            core::add_soft_subs(&done, &args.soft_subtitles, &args.subtitle_language)?;
        }
        Ok(done)
    }))
    .await?;
    let engine = app.state::<Engine>();
    let clip = engine.adopt_media(path.to_string_lossy().to_string(), title, game, "edit");
    let _ = app.emit("clip-saved", &clip);
    Ok(clip)
}

#[tauri::command]
pub fn editor_render_cancel(token: String) -> Result<(), String> {
    let session = sessions().lock().unwrap_or_else(|e| e.into_inner()).remove(&token);
    if let Some(s) = session {
        // Önce kodlayıcı kapanır: bekleyen yazma böylece hata alıp kilidi bırakır.
        if let Some(mut c) = s.child.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = c.kill();
            let _ = c.wait();
        }
        drop(s.sink.lock().unwrap_or_else(|e| e.into_inner()).take());
        let _ = fs::remove_dir_all(&s.dir);
    }
    Ok(())
}

#[tauri::command]
pub async fn editor_save_snapshot(app: AppHandle, request: Request<'_>) -> Result<Clip, String> {
    let data = raw_body(&request)?;
    let name = header(&request, "x-name").unwrap_or_else(|| "kare.png".into());
    let dir = app.state::<Engine>().output_dir().join("shots");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("edit_{}.png", stamp()));
    fs::write(&path, &data).map_err(|e| e.to_string())?;
    let title = Path::new(&name).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "Kare".into());
    let clip = app.state::<Engine>().adopt_media(path.to_string_lossy().to_string(), title, String::new(), "screenshot");
    let _ = app.emit("clip-saved", &clip);
    Ok(clip)
}

// ---------------------------------------------------------------------------
// Projeler ve kütüphane
// ---------------------------------------------------------------------------

fn projects_dir(app: &AppHandle) -> PathBuf {
    let d = root(app).join("projects");
    let _ = fs::create_dir_all(&d);
    d
}

fn safe_id(id: &str) -> Result<String, String> {
    let s: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').collect();
    if s.is_empty() { Err("Geçersiz proje kimliği.".into()) } else { Ok(s) }
}

#[tauri::command]
pub async fn editor_projects_list(app: AppHandle) -> Result<Vec<serde_json::Value>, String> {
    let dir = projects_dir(&app);
    blocking(move || {
        let mut list = Vec::new();
        if let Ok(entries) = fs::read_dir(&dir) {
            for e in entries.flatten() {
                if e.path().extension().map(|x| x.to_string_lossy() != "json").unwrap_or(true) {
                    continue;
                }
                if let Ok(text) = fs::read_to_string(e.path()) {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
                        let items = v["items"].as_array();
                        let thumb = items
                            .and_then(|a| a.iter().find_map(|i| i["media"]["thumb"].as_str().filter(|t| !t.is_empty())))
                            .unwrap_or("");
                        let source = items
                            .and_then(|a| a.iter().find_map(|i| i["media"]["path"].as_str()))
                            .unwrap_or("");
                        let duration = items
                            .map(|a| {
                                a.iter()
                                    .map(|i| i["start"].as_f64().unwrap_or(0.0) + i["duration"].as_f64().unwrap_or(0.0))
                                    .fold(0.0, f64::max)
                            })
                            .unwrap_or(0.0);
                        list.push(serde_json::json!({
                            "id": v["id"], "name": v["name"], "updatedAt": v["updatedAt"], "aspect": v["aspect"],
                            "items": items.map(|a| a.len()).unwrap_or(0),
                            "thumb": thumb, "source": source, "duration": duration,
                        }));
                    }
                }
            }
        }
        list.sort_by(|a, b| b["updatedAt"].as_str().unwrap_or("").cmp(a["updatedAt"].as_str().unwrap_or("")));
        Ok(list)
    })
    .await
}

#[tauri::command]
pub async fn editor_project_save(app: AppHandle, id: String, data: String) -> Result<(), String> {
    let path = projects_dir(&app).join(format!("{}.json", safe_id(&id)?));
    blocking(move || {
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, data).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &path).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn editor_project_load(app: AppHandle, id: String) -> Result<String, String> {
    let path = projects_dir(&app).join(format!("{}.json", safe_id(&id)?));
    let text = fs::read_to_string(path).map_err(|_| "Proje açılamadı.".to_string())?;
    crate::asset_scope::allow_project(&text);
    Ok(text)
}

#[tauri::command]
pub async fn editor_project_delete(app: AppHandle, id: String) -> Result<(), String> {
    let path = projects_dir(&app).join(format!("{}.json", safe_id(&id)?));
    let _ = fs::remove_file(path);
    Ok(())
}

#[tauri::command]
pub async fn editor_library_get(app: AppHandle) -> Result<String, String> {
    let text = fs::read_to_string(root(&app).join("library.json")).unwrap_or_else(|_| "{\"folders\":[]}".into());
    crate::asset_scope::allow_editor_library(&text);
    Ok(text)
}

#[tauri::command]
pub async fn editor_library_save(app: AppHandle, data: String) -> Result<(), String> {
    crate::asset_scope::allow_editor_library(&data);
    fs::write(root(&app).join("library.json"), data).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Otomatik altyazı (whisper.cpp, yerel)
// ---------------------------------------------------------------------------

fn whisper_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let exe = std::env::current_exe().ok();
    whisper_dirs_in(&root(app), exe.as_deref().and_then(Path::parent), crate::elevate::is_elevated())
}

/// Yönetici yetkisiyle veri klasöründeki whisper çalıştırılmaz: oraya yönetici olmayan programlar da yazabilir.
fn whisper_dirs_in(data: &Path, app_dir: Option<&Path>, elevated: bool) -> Vec<PathBuf> {
    Some(data).filter(|_| !elevated).into_iter().chain(app_dir).map(|d| d.join("whisper")).collect()
}

#[cfg(test)]
mod whisper_tests {
    use super::*;

    #[test]
    fn unzip_keeps_folders_and_stays_inside_the_target() {
        let root = std::env::temp_dir().join(format!("axt-zip-ğ-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let write = |name: &str| {
            let zip = root.join("a.zip");
            let mut out = zip::ZipWriter::new(fs::File::create(&zip).unwrap());
            out.start_file(name, zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated)).unwrap();
            out.write_all(&[7; 5000]).unwrap();
            out.finish().unwrap();
            zip
        };
        unzip(&write("Release/whisper-cli.exe"), &root.join("bin")).unwrap();
        assert_eq!(fs::read(root.join("bin/Release/whisper-cli.exe")).unwrap(), [7; 5000]);
        assert!(unzip(&write("../kacti.exe"), &root.join("bin")).is_err());
        assert!(!root.join("kacti.exe").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn elevated_app_ignores_whisper_in_the_data_folder() {
        let (data, app) = (Path::new(r"C:\veri"), Path::new(r"C:\uygulama"));
        assert_eq!(whisper_dirs_in(data, Some(app), false), [data.join("whisper"), app.join("whisper")]);
        assert_eq!(whisper_dirs_in(data, Some(app), true), [app.join("whisper")]);
    }
}

fn whisper_find(app: &AppHandle) -> (Option<PathBuf>, Option<PathBuf>) {
    whisper_find_model(app, "")
}

/// İstenen model (ggml-<ad>.bin) varsa onu, yoksa bulunan ilk modeli döner.
fn whisper_find_model(app: &AppHandle, preferred: &str) -> (Option<PathBuf>, Option<PathBuf>) {
    let mut exe = None;
    let mut model = None;
    let want = format!("ggml-{preferred}.bin");
    for d in whisper_dirs(app) {
        if exe.is_none() {
            exe = core::find_file(&d, 3, &|n| n == "whisper-cli.exe" || n == "whisper-cli");
        }
        if model.is_none() && !preferred.is_empty() {
            model = core::find_file(&d, 2, &|n| n == want);
        }
    }
    if model.is_none() {
        for d in whisper_dirs(app) {
            if model.is_none() {
                model = core::find_file(&d, 2, &|n| n.starts_with("ggml-") && n.ends_with(".bin"));
            }
        }
    }
    (exe, model)
}

fn whisper_models(app: &AppHandle) -> Vec<String> {
    let mut out = Vec::new();
    for name in ["tiny", "base", "small", "medium"] {
        let want = format!("ggml-{name}.bin");
        if whisper_dirs(app).iter().any(|d| core::find_file(d, 2, &|n| n == want).is_some()) {
            out.push(name.to_string());
        }
    }
    out
}

const WHISPER_ELEVATED: &str = "Uygulama yönetici olarak çalışırken Whisper güvenlik için kapalıdır. Kullanmak için uygulamayı yönetici olmadan aç.";

/// Whisper yok sayılıyor mu (yönetici yetkisi ve uygulamanın yanında whisper yok).
fn whisper_blocked(app: &AppHandle) -> bool {
    crate::elevate::is_elevated() && whisper_find(app).0.is_none()
}

/// Kurulu whisper programı ve modeli (sesli komut için).
pub(crate) fn whisper_paths() -> Option<(PathBuf, PathBuf)> {
    let app = crate::host()?;
    match whisper_find(app) {
        (Some(exe), Some(model)) => Some((exe, model)),
        _ => None,
    }
}

#[tauri::command]
pub async fn editor_whisper_status(app: AppHandle) -> Result<serde_json::Value, String> {
    let (exe, model) = whisper_find(&app);
    Ok(serde_json::json!({
        "available": exe.is_some() && model.is_some(),
        "blocked": if whisper_blocked(&app) { WHISPER_ELEVATED } else { "" },
        "exe": exe.map(|p| p.to_string_lossy().to_string()),
        "model": model.map(|p| p.to_string_lossy().to_string()),
        "models": whisper_models(&app),
        "folder": root(&app).join("whisper"),
    }))
}

/// Çalıştırılan program ve model sabit sürümdür: `latest` ya da değişen dosya, indirilen kodu denetimsiz bırakır.
/// Yükseltirken adresi ve özeti birlikte değiştir (GitHub sürüm sayfası / Hugging Face LFS kaydı).
const WHISPER_ZIP: (&str, &str) = (
    "https://github.com/ggml-org/whisper.cpp/releases/download/v1.7.6/whisper-bin-x64.zip",
    "0d2eca299c248f965bd0341bcb219db4b433c7f0c0ce2200d4df85765e8156a9",
);
const WHISPER_MODELS: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1";

fn whisper_model_sha(model: &str) -> &'static str {
    match model {
        "tiny" => "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
        "small" => "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
        "medium" => "6c14d5adee5f86394037b4e4e8b59f1673b6cee10e3cf0b11bbdbee79c156208",
        _ => "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    }
}

fn download(app: &AppHandle, url: &str, sha: &str, target: &Path, from: f64, to: f64) -> Result<(), String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(None::<std::time::Duration>)
        .user_agent("AxTCapture")
        .build()
        .map_err(|e| e.to_string())?;
    let mut resp = client.get(url).send().map_err(|e| format!("İndirilemedi: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("İndirilemedi ({}): {url}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    let tmp = target.with_extension("part");
    let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 256 * 1024];
    let mut got = 0u64;
    let mut last = std::time::Instant::now();
    loop {
        let n = resp.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        got += n as u64;
        if let Err(e) = crate::jobs::check() {
            drop(file);
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }
        if total > 0 && last.elapsed().as_millis() > 200 {
            last = std::time::Instant::now();
            let v = from + (to - from) * (got as f64 / total as f64);
            crate::jobs::progress(v);
            let _ = app.emit("editor-progress", serde_json::json!({ "kind": "whisper", "value": v }));
        }
    }
    drop(file);
    crate::assets::verify_sha256(&tmp, sha, url)?;
    fs::rename(&tmp, target).map_err(|e| e.to_string())
}

fn unzip(zip: &Path, dir: &Path) -> Result<(), String> {
    let file = fs::File::open(zip).map_err(|e| e.to_string())?;
    zip::ZipArchive::new(file).and_then(|mut archive| archive.extract(dir)).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn editor_whisper_install(app: AppHandle, model: String) -> Result<(), String> {
    if whisper_blocked(&app) {
        return Err(WHISPER_ELEVATED.into());
    }
    let dir = root(&app).join("whisper");
    let model = if matches!(model.as_str(), "tiny" | "base" | "small" | "medium") { model } else { "base".to_string() };
    let app2 = app.clone();
    blocking(move || crate::jobs::run("download", "Altyazı modeli (Whisper)", || {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let (exe, have_model) = whisper_find(&app2);
        if exe.is_none() {
            let zip = dir.join("whisper-bin-x64.zip");
            download(&app2, WHISPER_ZIP.0, WHISPER_ZIP.1, &zip, 0.0, 0.15)?;
            let opened = unzip(&zip, &dir.join("bin"));
            let _ = fs::remove_file(&zip);
            opened.map_err(|e| format!("Whisper arşivi açılamadı: {e}"))?;
        }
        let _ = have_model;
        // İstenen model yoksa onu indir (başka bir model kurulu olsa bile)
        let target = dir.join(format!("ggml-{model}.bin"));
        if !target.exists() && whisper_find_model(&app2, &model).1.map(|p| !p.ends_with(format!("ggml-{model}.bin"))).unwrap_or(true) {
            download(&app2, &format!("{WHISPER_MODELS}/ggml-{model}.bin"), whisper_model_sha(&model), &target, 0.15, 1.0)?;
        }
        let (exe, m) = whisper_find_model(&app2, &model);
        if exe.is_none() || m.is_none() {
            return Err("Whisper kurulumu tamamlanamadı.".into());
        }
        Ok(())
    }))
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscribeArgs {
    pub audio: Vec<AudioEntry>,
    pub duration: f64,
    #[serde(default)]
    pub language: String,
    /// "tiny" | "base" | "small" | "medium" (boş: kurulu olan)
    #[serde(default)]
    pub model: String,
    /// Konuşmayı İngilizceye çevirerek yaz (whisper --translate)
    #[serde(default)]
    pub translate: bool,
    /// Satır başına en fazla karakter (0: 48)
    #[serde(default)]
    pub max_len: u32,
}

#[tauri::command]
pub async fn editor_transcribe(app: AppHandle, args: TranscribeArgs) -> Result<Vec<Segment>, String> {
    if whisper_blocked(&app) {
        return Err(WHISPER_ELEVATED.into());
    }
    let (exe, model) = whisper_find_model(&app, &args.model);
    let exe = exe.ok_or("Whisper kurulu değil.")?;
    let model = model.ok_or("Whisper modeli bulunamadı.")?;
    let work = root(&app).join("render").join(format!("stt_{}", stamp()));
    blocking(move || crate::jobs::run("subtitle", "Konuşma yazıya dökülüyor", || {
        fs::create_dir_all(&work).map_err(|e| e.to_string())?;
        let wav = work.join("audio.wav");
        core::mix_to_wav(&args.audio, args.duration.max(0.1), &wav)?;
        let base = work.join("out");
        let lang = if args.language.is_empty() { "auto".to_string() } else { args.language.clone() };
        let threads = std::thread::available_parallelism().map(|n| n.get().min(8)).unwrap_or(4);
        let wargs = core::whisper_args(&model, &wav, &lang, threads, &base, args.translate, args.max_len);
        let program = exe.to_string_lossy().to_string();
        let out = core::cmd(&program)
            .current_dir(exe.parent().unwrap_or(Path::new(".")))
            .args(&wargs)
            .tool_output(LONG)
            .map_err(|e| {
                let _ = fs::remove_dir_all(&work);
                format!("Whisper çalıştırılamadı: {e}")
            })?;
        let srt = fs::read_to_string(base.with_extension("srt")).unwrap_or_default();
        let _ = fs::remove_dir_all(&work);
        if !out.status.success() && srt.is_empty() {
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(format!("Whisper hata verdi: {}", err.lines().rev().take(3).collect::<Vec<_>>().join(" | ")));
        }
        Ok(core::parse_srt(&srt))
    }))
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    struct Slow(mpsc::Sender<()>, mpsc::Receiver<()>);
    impl Write for Slow {
        fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
            let _ = self.0.send(());
            let _ = self.1.recv_timeout(Duration::from_secs(3));
            Ok(data.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    fn open(token: &str, sink: Box<dyn Write + Send>) {
        let session = Session { dir: PathBuf::new(), mode: String::new(), fps: 60, sink: Mutex::new(Some(sink)), child: Mutex::new(None), video: PathBuf::new() };
        sessions().lock().unwrap().insert(token.into(), Arc::new(session));
    }

    /// Kodlayıcısı yavaş bir dışa aktarma, diğer oturumları (ve iptali) bekletmemeli.
    #[test]
    fn slow_encoder_blocks_only_its_own_session() {
        let (entered_tx, entered) = mpsc::channel();
        let (release, release_rx) = mpsc::channel();
        open("t-yavas", Box::new(Slow(entered_tx, release_rx)));
        open("t-hizli", Box::new(std::io::sink()));
        let slow = std::thread::spawn(|| write_chunk("t-yavas", b"x"));
        entered.recv_timeout(Duration::from_secs(3)).unwrap();
        let (done_tx, done) = mpsc::channel();
        std::thread::spawn(move || done_tx.send(write_chunk("t-hizli", b"y")));
        let quick = done.recv_timeout(Duration::from_secs(1));
        let _ = release.send(());
        slow.join().unwrap().unwrap();
        assert!(matches!(quick, Ok(Ok(()))), "ikinci oturum birincinin yazmasını bekledi");
        assert!(write_chunk("t-yok", b"x").is_err());
        sessions().lock().unwrap().retain(|k, _| !k.starts_with("t-"));
    }
}
