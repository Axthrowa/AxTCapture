use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub label: String,
    pub seconds: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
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
    /// Etiketlenen kişiler (oyun içi adlar).
    #[serde(default)]
    pub people: Vec<String>,
    /// Maçtan otomatik bulunan kişi önerileri.
    #[serde(default)]
    pub people_suggested: Vec<crate::people::Person>,
    /// Kullanıcı etiketleri elle değiştirdiyse otomatik etiketleme dokunmaz.
    #[serde(default)]
    pub people_edited: bool,
    #[serde(default)]
    pub hashtags: Vec<String>,
    #[serde(default)]
    pub albums: Vec<String>,
    /// Zaman çizgisindeki oyun olayları (öldürme, ace…).
    #[serde(default)]
    pub markers: Vec<Marker>,
    #[serde(default)]
    pub size_bytes: u64,
    #[serde(default)]
    pub map: String,
    /// Bağlı harici klasörden (OBS, ShadowPlay…) gelen dosya; silinince yalnızca kütüphaneden kalkar.
    #[serde(default)]
    pub external: bool,
    /// Klip puanı (0-100); henüz ölçülmediyse boş.
    #[serde(default)]
    pub score: Option<f32>,
    /// Depolama sıkıştırmasından geçti (ya da geçmesine gerek yok).
    #[serde(default)]
    pub compressed: bool,
    /// Paylaşım bağlantısı (kendi depolaman).
    #[serde(default)]
    pub share_url: String,
    #[serde(default)]
    pub share_key: String,
    #[serde(default)]
    pub share_delete_at: String,
    #[serde(default)]
    pub share_link_expires: String,
    #[serde(default)]
    pub share_privacy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Marker {
    pub seconds: f64,
    pub kind: String,
    pub label: String,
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
    /// Açılışta yönetici olarak yeniden başlat (UAC sorar). Eski `always_run_as_admin` varsayılanı
    /// kullanıcı seçmeden açıktı; sürpriz UAC olmasın diye yeni alan, varsayılan kapalı.
    #[serde(default)]
    pub run_as_admin: bool,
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
    /// Maçta bulunan Steam arkadaşlarını kliplere otomatik etiketle.
    #[serde(default = "yes")]
    pub auto_tag_friends: bool,
    /// İsteğe bağlı: lobi üyeleri ve arkadaş olmayan oyuncuların adları için Steam Web API anahtarı.
    #[serde(default)]
    pub steam_api_key: String,
    #[serde(default = "yes")]
    pub cleanup_enabled: bool,
    #[serde(default = "cap_gb")]
    pub cleanup_gb: u32,
    #[serde(default = "cap_days")]
    pub cleanup_days: u32,
    /// Silinen klipler Geri Dönüşüm Kutusu'na gider (kalıcı silme yerine).
    #[serde(default)]
    pub use_recycle_bin: bool,
    /// Farklı uzunlukta klip kısayolları (ör. Alt+F8 → 2 dk).
    #[serde(default)]
    pub clip_hotkeys: Vec<ClipHotkey>,
    /// Aktif oyunu elle değiştirme kısayolu (boşsa kapalı).
    #[serde(default)]
    pub game_switch_hotkey: String,
    /// "low" | "standard" | "high" | "custom" — eski ayar dosyalarında özel kabul edilir.
    #[serde(default = "quality_custom")]
    pub quality_preset: String,
    /// NVENC için GPU sırası; -1 otomatik.
    #[serde(default = "auto_gpu")]
    pub gpu_index: i32,
    /// Oyun başına geçersiz kılmalar (kayıt modu, kalite, ses, otomatik klip olayları).
    #[serde(default)]
    pub game_profiles: Vec<GameProfile>,
    /// "sources" (oyun/masaüstü/Discord/mikrofon) ya da "apps" (seçili uygulamalar, her birine ayrı seviye).
    #[serde(default = "audio_sources")]
    pub audio_mode: String,
    #[serde(default)]
    pub audio_apps: Vec<AppVolume>,
    #[serde(default = "full_volume")]
    pub game_volume: u32,
    #[serde(default = "full_volume")]
    pub desktop_volume: u32,
    #[serde(default = "full_volume")]
    pub discord_volume: u32,
    #[serde(default = "full_volume")]
    pub mic_volume: u32,
    /// "off" | "overlay" (görüntüye bindir) | "track" (ayrı video izi) | "both"
    #[serde(default = "webcam_off")]
    pub webcam_mode: String,
    #[serde(default)]
    pub webcam_device: String,
    /// Kameranın konumu: boş alan içinde yüzde (0 = sol/üst, 100 = sağ/alt).
    #[serde(default = "webcam_corner")]
    pub webcam_x: u32,
    #[serde(default = "webcam_corner")]
    pub webcam_y: u32,
    /// Kamera genişliği, çıktı genişliğinin yüzdesi.
    #[serde(default = "webcam_width")]
    pub webcam_size: u32,
    #[serde(default = "webcam_round")]
    pub webcam_radius: u32,
    /// Birincil diskte bu kadar GB'tan az yer kalınca klipler yedek klasöre yazılır.
    #[serde(default)]
    pub fallback_dir: String,
    #[serde(default = "min_free")]
    pub min_free_gb: u32,
    /// Kütüphaneye bağlanan harici kayıt klasörleri (OBS, ShadowPlay…).
    #[serde(default)]
    pub linked_dirs: Vec<String>,
    /// Oyun yokken masaüstünü kaydet; kapalıysa anlık tekrar bir oyun açılınca başlar.
    #[serde(default = "yes")]
    pub capture_without_game: bool,
    /// Ekran tabanlı olay algılayıcıları (şablon eşleme).
    #[serde(default)]
    pub screen_triggers: Vec<ScreenTrigger>,
    /// Yerleşik ekran algılayıcıları (PUBG öldürme/yere yıkma) açık mı?
    #[serde(default = "yes")]
    pub hud_detect: bool,
    /// PUBG maç sonu analizi (Medal yöntemi): oyunun replay olaylarından klip.
    #[serde(default = "yes")]
    pub pubg_replay: bool,
    /// Tüm maçı tamponda tut, maç bitince yalnızca olayların çevresini klip olarak kes (Outplayed yöntemi).
    #[serde(default)]
    pub match_highlights: bool,
    /// Maç bitince o maçın kliplerinden tek bir özet video yap.
    #[serde(default = "yes")]
    pub match_summary: bool,
    /// Oyun içi kaplamayı açıp kapatan kısayol.
    #[serde(default = "hot_overlay")]
    pub overlay_hotkey: String,
    /// Klip al, yükle, linki panoya kopyala.
    #[serde(default = "hot_link")]
    pub link_hotkey: String,
    /// Discord Rich Presence için Discord Developer Portal'daki uygulamanın Client ID'si (boş = kapalı).
    #[serde(default)]
    pub discord_presence_id: String,
    /// Güncelleme bildirimi (latest.json) adresi; boşsa güncelleme denetlenmez.
    #[serde(default)]
    pub update_url: String,
    /// Bu kadar günden eski klipler gece yeniden kodlanır (0 = kapalı).
    #[serde(default)]
    pub compress_after_days: u32,
    /// Otomatik kliplere uygulanan düzenleme şablonu: "" | "slowmo" | "zoom" | "slowmo_zoom".
    #[serde(default)]
    pub auto_edit: String,
    /// Sesli komutla klip: mikrofonda komut (yerel whisper) duyulunca klip al.
    #[serde(default)]
    pub voice_command: bool,
    #[serde(default = "voice_phrase")]
    pub voice_phrase: String,
    /// Arayüz ölçeği (1.0 = %100).
    #[serde(default = "default_ui_scale")]
    pub ui_scale: f32,
    /// Ses vurgularını (bağırma, ani ses) zaman çizgisine "olası an" olarak işaretle.
    #[serde(default = "yes")]
    pub auto_highlight: bool,
    /// Paylaşım hedefi: "" (kapalı) | "s3" | "http". Gizli anahtarlar keyring'de.
    #[serde(default)]
    pub share_target: String,
    #[serde(default)]
    pub s3_endpoint: String,
    #[serde(default)]
    pub s3_region: String,
    #[serde(default)]
    pub s3_bucket: String,
    #[serde(default)]
    pub s3_access_key: String,
    /// Kovanın herkese açık adresi (ör. https://cdn.alanin.com); boşsa imzalı bağlantı üretilir.
    #[serde(default)]
    pub s3_public_base: String,
    #[serde(default)]
    pub share_http_url: String,
    /// "public" | "unlisted" | "private"
    #[serde(default = "unlisted")]
    pub share_privacy: String,
    /// Bağlantı/nesne ömrü (gün); 0 = kalıcı.
    #[serde(default = "fourteen")]
    pub share_expiry_days: u32,
    /// "never" | "now" | "on_game_exit"
    #[serde(default = "never")]
    pub auto_upload: String,
}

fn fourteen() -> u32 {
    14
}

fn default_ui_scale() -> f32 {
    1.15
}

fn never() -> String {
    "never".into()
}

/// Kendi kaydımızın karelerinde aranan şablon (ör. "Düşman yok edildi" bildirimi).
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScreenTrigger {
    pub id: String,
    pub game: String,
    /// Üretilen olay türü: kill, ace, goal…
    pub event: String,
    #[serde(default)]
    pub label: String,
    /// Kare içinde kesir olarak bölge: [x, y, genişlik, yükseklik]
    pub region: Vec<f32>,
    /// Şablon PNG yolu
    pub template: String,
    #[serde(default = "trigger_threshold")]
    pub threshold: f32,
    #[serde(default = "trigger_cooldown")]
    pub cooldown: u32,
    #[serde(default = "yes")]
    pub enabled: bool,
}

fn trigger_threshold() -> f32 {
    0.75
}

fn trigger_cooldown() -> u32 {
    6
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppVolume {
    pub exe: String,
    #[serde(default = "full_volume")]
    pub volume: u32,
}

/// Oyun başına ayar. Boş/0/None alanlar genel ayarı kullanır.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GameProfile {
    pub game: String,
    /// "" | "clips" | "session" | "off"
    #[serde(default)]
    pub recording_mode: String,
    #[serde(default)]
    pub clip_seconds: u32,
    #[serde(default)]
    pub resolution: String,
    #[serde(default)]
    pub fps: u32,
    #[serde(default)]
    pub bitrate_mbps: u32,
    #[serde(default)]
    pub audio_game: Option<bool>,
    #[serde(default)]
    pub audio_desktop: Option<bool>,
    #[serde(default)]
    pub audio_discord: Option<bool>,
    #[serde(default)]
    pub audio_mic: Option<bool>,
    /// Otomatik klip üreten olaylar (boşsa genel ayar).
    #[serde(default)]
    pub events: Vec<String>,
    #[serde(default)]
    pub pre_roll_seconds: u32,
    #[serde(default)]
    pub post_roll_seconds: u32,
}

impl UserSettings {
    pub fn profile(&self, game: &str) -> Option<&GameProfile> {
        if game.is_empty() {
            return None;
        }
        self.game_profiles.iter().find(|p| p.game.eq_ignore_ascii_case(game))
    }

    /// Oyun profili uygulanmış ayarlar.
    pub fn for_game(&self, game: &str) -> UserSettings {
        let mut out = self.clone();
        let Some(p) = self.profile(game) else { return out };
        if matches!(p.recording_mode.as_str(), "clips" | "session") {
            out.recording_mode = p.recording_mode.clone();
        }
        if p.clip_seconds > 0 {
            out.clip_seconds = p.clip_seconds;
        }
        if !p.resolution.is_empty() {
            out.resolution = p.resolution.clone();
        }
        if p.fps > 0 {
            out.fps = p.fps;
        }
        if p.bitrate_mbps > 0 {
            out.bitrate_mbps = p.bitrate_mbps;
        }
        if let Some(v) = p.audio_game {
            out.audio_game = v;
        }
        if let Some(v) = p.audio_desktop {
            out.audio_desktop = v;
        }
        if let Some(v) = p.audio_discord {
            out.audio_discord = v;
        }
        if let Some(v) = p.audio_mic {
            out.audio_mic = v;
        }
        if p.pre_roll_seconds > 0 {
            out.pre_roll_seconds = p.pre_roll_seconds;
        }
        if p.post_roll_seconds > 0 {
            out.post_roll_seconds = p.post_roll_seconds;
        }
        out
    }

    /// Bu oyun için kayıt kapalı mı?
    pub fn capture_off(&self, game: &str) -> bool {
        self.profile(game).is_some_and(|p| p.recording_mode == "off")
    }

    /// Olay bu oyunda klip üretir mi? Profil olay listesi varsa o, yoksa genel anahtarlar.
    pub fn event_enabled(&self, game: &str, kind: &str) -> bool {
        if let Some(p) = self.profile(game).filter(|p| !p.events.is_empty()) {
            return p.events.iter().any(|e| e == kind);
        }
        match kind {
            "kill" | "headshot" | "knock" => self.auto_kill,
            "death" | "down" => self.auto_death,
            "assist" => self.auto_assist,
            "ace" => self.auto_ace,
            "clutch" => self.auto_clutch,
            "highlight" => self.auto_highlight,
            // Diğer oyunların olayları (gol, kurtarış, demo…) varsayılan açık.
            _ => true,
        }
    }
}

fn audio_sources() -> String {
    "sources".into()
}

fn full_volume() -> u32 {
    100
}

fn webcam_off() -> String {
    "off".into()
}

fn webcam_corner() -> u32 {
    97
}

fn webcam_width() -> u32 {
    22
}

fn webcam_round() -> u32 {
    18
}

fn min_free() -> u32 {
    5
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClipHotkey {
    pub hotkey: String,
    pub seconds: u32,
}

fn quality_custom() -> String {
    "custom".into()
}

fn auto_gpu() -> i32 {
    -1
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

fn voice_phrase() -> String {
    "klip al".into()
}

fn hot_overlay() -> String {
    "Alt+X".into()
}

fn hot_link() -> String {
    "Ctrl+F8".into()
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
            run_as_admin: false,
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
            auto_tag_friends: true,
            steam_api_key: String::new(),
            cleanup_enabled: true,
            cleanup_gb: 15,
            cleanup_days: 30,
            use_recycle_bin: false,
            clip_hotkeys: Vec::new(),
            game_switch_hotkey: String::new(),
            quality_preset: "high".into(),
            gpu_index: -1,
            game_profiles: Vec::new(),
            audio_mode: audio_sources(),
            audio_apps: Vec::new(),
            game_volume: 100,
            desktop_volume: 100,
            discord_volume: 100,
            mic_volume: 100,
            webcam_mode: webcam_off(),
            webcam_device: String::new(),
            webcam_x: webcam_corner(),
            webcam_y: webcam_corner(),
            webcam_size: webcam_width(),
            webcam_radius: webcam_round(),
            fallback_dir: String::new(),
            min_free_gb: min_free(),
            linked_dirs: Vec::new(),
            capture_without_game: true,
            screen_triggers: Vec::new(),
            hud_detect: true,
            pubg_replay: true,
            match_highlights: false,
            match_summary: true,
            overlay_hotkey: hot_overlay(),
            link_hotkey: hot_link(),
            discord_presence_id: String::new(),
            update_url: String::new(),
            compress_after_days: 0,
            auto_edit: String::new(),
            voice_command: false,
            voice_phrase: voice_phrase(),
            ui_scale: default_ui_scale(),
            auto_highlight: true,
            share_target: String::new(),
            s3_endpoint: String::new(),
            s3_region: String::new(),
            s3_bucket: String::new(),
            s3_access_key: String::new(),
            s3_public_base: String::new(),
            share_http_url: String::new(),
            share_privacy: unlisted(),
            share_expiry_days: 14,
            auto_upload: never(),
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
    #[serde(default)]
    pub ended_at: String,
    #[serde(default)]
    pub stats: MatchStats,
}

/// Oyun API'sinin verdiği maç ayrıntıları (şimdilik CS2 GSI dolduruyor).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MatchStats {
    /// Oynanan (biten) round sayısı.
    pub rounds: u32,
    /// Toplam verilen hasar.
    pub damage: u32,
    /// Kill, asist veya hayatta kalınan round sayısı (KAST, takas hariç).
    pub kast_rounds: u32,
    pub mvps: u32,
    pub score: u32,
    pub team_score: u32,
    pub enemy_score: u32,
    /// Round başına 1K..5K sayıları.
    pub multi_kills: [u32; 5],
    /// "win" | "loss" | "draw" | "" (maç bitmeden çıkıldı).
    pub result: String,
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

#[cfg(test)]
mod settings_tests {
    use super::*;

    #[test]
    fn old_settings_files_get_safe_defaults() {
        let mut value = serde_json::to_value(UserSettings::default()).unwrap();
        let map = value.as_object_mut().unwrap();
        for key in ["clipHotkeys", "gameSwitchHotkey", "qualityPreset", "gpuIndex"] {
            map.remove(key);
        }
        let loaded: UserSettings = serde_json::from_value(value).unwrap();
        assert_eq!(loaded.quality_preset, "custom");
        assert_eq!(loaded.gpu_index, -1);
        assert!(loaded.clip_hotkeys.is_empty());
        assert!(loaded.game_switch_hotkey.is_empty());
    }

    #[test]
    fn game_profile_overrides_only_set_fields() {
        let mut settings = UserSettings::default();
        settings.fps = 60;
        settings.audio_mic = false;
        settings.game_profiles = vec![GameProfile {
            game: "Counter-Strike 2".into(),
            fps: 144,
            audio_mic: Some(true),
            events: vec!["ace".into()],
            ..Default::default()
        }];
        let cs = settings.for_game("counter-strike 2");
        assert_eq!(cs.fps, 144);
        assert!(cs.audio_mic);
        assert_eq!(cs.resolution, settings.resolution);
        assert!(cs.event_enabled("Counter-Strike 2", "ace"));
        assert!(!cs.event_enabled("Counter-Strike 2", "kill"));
        let other = settings.for_game("Valorant");
        assert_eq!(other.fps, 60);
        assert!(other.event_enabled("Valorant", "kill"));
    }

    #[test]
    fn clip_hotkeys_round_trip() {
        let mut settings = UserSettings::default();
        settings.clip_hotkeys = vec![ClipHotkey { hotkey: "Alt+F8".into(), seconds: 120 }];
        let text = serde_json::to_string(&settings).unwrap();
        assert!(text.contains("\"clipHotkeys\":[{\"hotkey\":\"Alt+F8\",\"seconds\":120}]"));
        let back: UserSettings = serde_json::from_str(&text).unwrap();
        assert_eq!(back.clip_hotkeys, settings.clip_hotkeys);
    }
}
