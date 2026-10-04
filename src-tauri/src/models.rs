use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub label: String,
    pub seconds: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub id: String,
    pub title: String,
    pub game: String,
    pub path: String,
    pub created_at: String,
    pub kind: String,
    pub duration_secs: f64,
    pub bookmarks: Vec<Bookmark>,
    #[serde(default)]
    pub event_type: String,
    #[serde(default)]
    pub detail: String,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub captions: Vec<Caption>,
    #[serde(default)]
    pub coach_note: String,
    #[serde(default)]
    pub uploaded: bool,
    #[serde(default)]
    pub thumbnail_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Caption {
    pub start: f64,
    pub end: f64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtraGame {
    pub process: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSettings {
    pub buffer_seconds: u32,
    pub clip_seconds: u32,
    pub fps: u32,
    pub bitrate_mbps: u32,
    pub capture_cursor: bool,
    pub output_dir: String,
    #[serde(default = "yes")]
    pub auto_buffer: bool,
    #[serde(default = "yes")]
    pub auto_kill: bool,
    #[serde(default = "yes")]
    pub auto_death: bool,
    #[serde(default = "yes")]
    pub auto_assist: bool,
    #[serde(default = "yes")]
    pub auto_ace: bool,
    #[serde(default = "yes")]
    pub auto_clutch: bool,
    #[serde(default = "default_port")]
    pub gsi_port: u16,
    #[serde(default = "default_resolution")]
    pub resolution: String,
    #[serde(default)]
    pub monitor_index: u32,
    #[serde(default)]
    pub force_window_capture: bool,
    #[serde(default)]
    pub watermark: bool,
    #[serde(default = "watermark_corner")]
    pub watermark_position: String,
    #[serde(default)]
    pub launch_on_startup: bool,
    #[serde(default)]
    pub only_delete_sessions: bool,
    #[serde(default = "default_cq")]
    pub cq: u32,
    #[serde(default)]
    pub encoder: String,
    #[serde(default = "hot_shot")]
    pub shot_hotkey: String,
    #[serde(default = "hot_clip")]
    pub clip_hotkey: String,
    #[serde(default = "hot_session")]
    pub session_hotkey: String,
    #[serde(default = "hot_mark")]
    pub mark_hotkey: String,
    #[serde(default = "yes")]
    pub notify_on_clip: bool,
    #[serde(default)]
    pub muted_games: Vec<String>,
    #[serde(default)]
    pub extra_games: Vec<ExtraGame>,
    #[serde(default = "yes")]
    pub screenshots_enabled: bool,
    #[serde(default = "yes")]
    pub auto_game_switch: bool,
    #[serde(default)]
    pub record_on_start: bool,
    #[serde(default)]
    pub start_minimized: bool,
    #[serde(default)]
    pub quit_on_close: bool,
    #[serde(default)]
    pub focus_on_exit: bool,
    #[serde(default = "yes")]
    pub allow_sounds: bool,
    #[serde(default = "yes")]
    pub sound_bookmark: bool,
    #[serde(default = "yes")]
    pub sound_shot: bool,
    #[serde(default = "yes")]
    pub sound_session: bool,
    #[serde(default = "yes")]
    pub sound_autoclip: bool,
    #[serde(default)]
    pub remind_clip: bool,
    #[serde(default)]
    pub streamer_mode: bool,
    #[serde(default)]
    pub copy_on_save: bool,
    #[serde(default = "aspect_fit")]
    pub aspect_mode: String,
    #[serde(default)]
    pub advanced_window: bool,
    #[serde(default = "clip_mode")]
    pub recording_mode: String,
    #[serde(default)]
    pub disable_game_mode: bool,
    #[serde(default = "yes")]
    pub audio_game: bool,
    #[serde(default)]
    pub audio_desktop: bool,
    #[serde(default)]
    pub audio_discord: bool,
    #[serde(default)]
    pub audio_mic: bool,
    #[serde(default = "yes")]
    pub audio_separate: bool,
    #[serde(default)]
    pub noise_suppression: bool,
    #[serde(default)]
    pub push_to_talk: bool,
    #[serde(default = "ptt_key")]
    pub ptt_hotkey: String,
    #[serde(default)]
    pub mono_mic: bool,
    #[serde(default)]
    pub overlay_inputs: bool,
    #[serde(default = "yes")]
    pub overlay_keyboard: bool,
    #[serde(default = "yes")]
    pub overlay_mouse: bool,
    #[serde(default = "yes")]
    pub overlay_pad: bool,
    #[serde(default = "key_x")]
    pub overlay_key_x: u32,
    #[serde(default = "key_y")]
    pub overlay_key_y: u32,
    #[serde(default = "mouse_x")]
    pub overlay_mouse_x: u32,
    #[serde(default = "mouse_y")]
    pub overlay_mouse_y: u32,
    #[serde(default = "pad_x")]
    pub overlay_pad_x: u32,
    #[serde(default = "pad_y")]
    pub overlay_pad_y: u32,
    #[serde(default = "default_mouse_model")]
    pub mouse_overlay_model: String,
    #[serde(default)]
    pub voice_clipping: bool,
    #[serde(default = "default_voice_thresh")]
    pub voice_threshold: u32,
    #[serde(default = "default_buffer_storage")]
    pub buffer_storage_mode: String,
    #[serde(default)]
    pub hdr_tonemap: bool,
    #[serde(default = "yes")]
    pub always_run_as_admin: bool,
    #[serde(default = "default_scale")]
    pub overlay_scale: u32,
    #[serde(default = "default_pre")]
    pub pre_roll_seconds: u32,
    #[serde(default = "default_post")]
    pub post_roll_seconds: u32,
    #[serde(default)]
    pub sync_dir: String,
    #[serde(default = "yes")]
    pub clip_sound: bool,
    #[serde(default)]
    pub use_av1: bool,
    #[serde(default)]
    pub discord_webhook: String,
    #[serde(default)]
    pub obs_url: String,
    #[serde(default)]
    pub obs_password: String,
    #[serde(default)]
    pub youtube_auto: bool,
    #[serde(default = "unlisted")]
    pub youtube_privacy: String,
    #[serde(default)]
    pub youtube_client_id: String,
    #[serde(default)]
    pub youtube_client_secret: String,
    #[serde(default)]
    pub kick_enabled: bool,
    #[serde(default = "kick_name")]
    pub kick_channel: String,
    #[serde(default)]
    pub nim_api_key: String,
    #[serde(default = "yes")]
    pub cleanup_enabled: bool,
    #[serde(default = "cap_gb")]
    pub cleanup_gb: u32,
    #[serde(default = "cap_days")]
    pub cleanup_days: u32,
}

fn default_resolution() -> String {
    "1920x1080".into()
}

fn default_pre() -> u32 {
    15
}

fn default_post() -> u32 {
    5
}

fn yes() -> bool {
    true
}

fn default_port() -> u16 {
    31337
}

fn unlisted() -> String {
    "unlisted".into()
}

fn kick_name() -> String {
    "Axthrowa".into()
}

fn cap_gb() -> u32 {
    15
}

fn cap_days() -> u32 {
    30
}

fn hot_shot() -> String {
    "F7".into()
}

fn hot_clip() -> String {
    "F8".into()
}

fn hot_session() -> String {
    "F9".into()
}

fn hot_mark() -> String {
    "F10".into()
}

fn watermark_corner() -> String {
    "bottom-right".into()
}

fn default_cq() -> u32 {
    23
}

fn aspect_fit() -> String {
    "fit".into()
}

fn clip_mode() -> String {
    "clips".into()
}

fn ptt_key() -> String {
    "V".into()
}

fn key_x() -> u32 { 4 }
fn key_y() -> u32 { 70 }
fn mouse_x() -> u32 { 26 }
fn mouse_y() -> u32 { 66 }
fn pad_x() -> u32 { 74 }
fn pad_y() -> u32 { 64 }
fn default_mouse_model() -> String { "x2_superstrike".into() }
fn default_voice_thresh() -> u32 { 80 }
fn default_buffer_storage() -> String { "disk".into() }
fn default_scale() -> u32 { 100 }

impl Default for UserSettings {
    fn default() -> Self {
        let base = default_output_dir();
        Self {
            buffer_seconds: 60,
            clip_seconds: 30,
            fps: 60,
            bitrate_mbps: 20,
            capture_cursor: true,
            output_dir: base.to_string_lossy().to_string(),
            auto_buffer: true,
            auto_kill: true,
            auto_death: true,
            auto_assist: true,
            auto_ace: true,
            auto_clutch: true,
            gsi_port: 31337,
            resolution: "1920x1080".into(),
            monitor_index: 0,
            force_window_capture: false,
            watermark: false,
            watermark_position: "bottom-right".into(),
            launch_on_startup: false,
            only_delete_sessions: false,
            cq: 23,
            encoder: String::new(),
            shot_hotkey: "F7".into(),
            clip_hotkey: "F8".into(),
            session_hotkey: "F9".into(),
            mark_hotkey: "F10".into(),
            notify_on_clip: true,
            muted_games: Vec::new(),
            extra_games: Vec::new(),
            screenshots_enabled: true,
            auto_game_switch: true,
            record_on_start: false,
            start_minimized: false,
            quit_on_close: false,
            focus_on_exit: false,
            allow_sounds: true,
            sound_bookmark: true,
            sound_shot: true,
            sound_session: true,
            sound_autoclip: true,
            remind_clip: false,
            streamer_mode: false,
            copy_on_save: false,
            aspect_mode: "fit".into(),
            advanced_window: false,
            recording_mode: "clips".into(),
            disable_game_mode: false,
            audio_game: true,
            audio_desktop: false,
            audio_discord: false,
            audio_mic: false,
            audio_separate: true,
            noise_suppression: false,
            push_to_talk: false,
            ptt_hotkey: "V".into(),
            mono_mic: false,
            overlay_inputs: false,
            overlay_keyboard: true,
            overlay_mouse: true,
            overlay_pad: true,
            overlay_key_x: 4,
            overlay_key_y: 70,
            overlay_mouse_x: 26,
            overlay_mouse_y: 66,
            overlay_pad_x: 74,
            overlay_pad_y: 64,
            mouse_overlay_model: "x2_superstrike".into(),
            voice_clipping: false,
            voice_threshold: 80,
            buffer_storage_mode: "disk".into(),
            hdr_tonemap: false,
            always_run_as_admin: true,
            overlay_scale: 100,
            pre_roll_seconds: 15,
            post_roll_seconds: 5,
            sync_dir: String::new(),
            clip_sound: true,
            use_av1: false,
            discord_webhook: String::new(),
            obs_url: String::new(),
            obs_password: String::new(),
            youtube_auto: false,
            youtube_privacy: "unlisted".into(),
            youtube_client_id: String::new(),
            youtube_client_secret: String::new(),
            kick_enabled: false,
            kick_channel: "Axthrowa".into(),
            nim_api_key: String::new(),
            cleanup_enabled: true,
            cleanup_gb: 15,
            cleanup_days: 30,
        }
    }
}

pub fn default_output_dir() -> std::path::PathBuf {
    let home = std::env::var("USERPROFILE").unwrap_or_else(|_| ".".into());
    std::path::PathBuf::from(home).join("Videos").join("AxTCapture")
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub hwnd: u64,
    pub title: String,
    pub process: String,
    pub game: String,
    pub known: bool,
    pub foreground: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveState {
    pub mode: String,
    pub game: String,
    pub process: String,
    pub hwnd: u64,
    pub buffer_seconds: u32,
    pub session_seconds: u32,
    pub message: String,
    pub bookmarks: Vec<Bookmark>,
    pub score: Scoreboard,
    pub feed: Vec<FeedItem>,
}

impl Default for LiveState {
    fn default() -> Self {
        Self {
            mode: "idle".into(),
            game: String::new(),
            process: String::new(),
            hwnd: 0,
            buffer_seconds: 0,
            session_seconds: 0,
            message: "Oyun penceresi bekleniyor. Masaüstü kaydı yok; bildirimler kadraja girmez.".into(),
            bookmarks: Vec::new(),
            score: Scoreboard::default(),
            feed: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Scoreboard {
    pub game: String,
    pub map: String,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub headshots: u32,
    pub aces: u32,
    pub clutches: u32,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedItem {
    pub kind: String,
    pub title: String,
    pub at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchRecord {
    pub id: String,
    pub game: String,
    pub map: String,
    pub started_at: String,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub headshots: u32,
    pub aces: u32,
    pub clutches: u32,
    pub highlights: u32,
    #[serde(default)]
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub settings: UserSettings,
    pub live: LiveState,
    pub clips: Vec<Clip>,
    pub matches: Vec<MatchRecord>,
    pub ffmpeg: bool,
    pub gsi: String,
}
