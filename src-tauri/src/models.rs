use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub label: String,
    pub seconds: f64,
    /// Zaman çubuğundaki simge: kill, death, assist, bookmark…
    #[serde(default = "default_bookmark_kind")]
    pub kind: String,
}

fn default_bookmark_kind() -> String {
    "bookmark".into()
}

/// Eski yer imlerinde tür yoksa zaman çubuğu onları yer imi olarak çizer.
pub(crate) fn marker_kind(kind: &str) -> String {
    if kind.is_empty() { "bookmark".into() } else { kind.to_string() }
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
    /// FAZ M11 · Dosya parmak izi (boyut + baş/son 1 MB SHA-256); taşınan dosyayı yeniden bulmak için.
    #[serde(default)]
    pub fingerprint: String,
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
    /// FAZ G3 · Sır: keyring'de (`cloud::DISCORD_WEBHOOK`). Yalnızca eski dosyadan göç için okunur,
    /// dosyaya, ön yüze ve yedeğe hiç yazılmaz.
    #[serde(default, skip_serializing)]
    pub discord_webhook: String,
    #[serde(default)]
    pub obs_url: String,
    /// FAZ A3 · Sır: keyring'de (`cloud::OBS_PASSWORD`); `settings.json`'a elle yazılan değer açılışta taşınır.
    #[serde(default, skip_serializing)]
    pub obs_password: String,
    #[serde(default)]
    pub youtube_auto: bool,
    #[serde(default = "unlisted")]
    pub youtube_privacy: String,
    #[serde(default)]
    pub youtube_client_id: String,
    /// FAZ A3 · Sır: keyring'de (`cloud::YOUTUBE_CLIENT_SECRET`); elle yazılan değer açılışta taşınır.
    #[serde(default, skip_serializing)]
    pub youtube_client_secret: String,
    #[serde(default)]
    pub kick_enabled: bool,
    #[serde(default = "kick_name")]
    pub kick_channel: String,
    /// FAZ G3 · Sır: keyring'de (`cloud::NIM_API_KEY`); yalnızca göç için okunur.
    #[serde(default, skip_serializing)]
    pub nim_api_key: String,
    /// Maçta bulunan Steam arkadaşlarını kliplere otomatik etiketle.
    #[serde(default = "yes")]
    pub auto_tag_friends: bool,
    /// İsteğe bağlı: lobi üyeleri ve arkadaş olmayan oyuncuların adları için Steam Web API anahtarı.
    /// FAZ G3 · Sır: keyring'de (`cloud::STEAM_API_KEY`); yalnızca göç için okunur.
    #[serde(default, skip_serializing)]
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
    /// Açıksa kamera görüntüye gömülmez; ayrı iz olarak kaydedilir (düzenleyicide gösterilir).
    #[serde(default)]
    pub webcam_only_when_visible: bool,
    /// Oyun içi panonun (Alt+X) genel anahtarı. Oyun profili bunu kapatabilir.
    #[serde(default = "yes")]
    pub show_dashboard: bool,
    /// Maç vurgusu / tüm maç modunda olay kaynağı susarsa uzun kayda geç.
    #[serde(default = "yes")]
    pub event_fallback_session: bool,
    /// Birincil diskte bu kadar GB'tan az yer kalınca klipler yedek klasöre yazılır.
    #[serde(default)]
    pub fallback_dir: String,
    /// Kendi ffmpeg'ini kullanmak isteyenler için ffmpeg.exe/ffprobe.exe klasörü; boşsa paketli olan.
    #[serde(default)]
    pub ffmpeg_dir: String,
    #[serde(default = "min_free")]
    pub min_free_gb: u32,
    /// Kütüphaneye bağlanan harici kayıt klasörleri (OBS, ShadowPlay…).
    #[serde(default)]
    pub linked_dirs: Vec<String>,
    /// Oyun yokken masaüstünü kaydet; kapalıysa anlık tekrar bir oyun açılınca başlar.
    /// Yeni kurulumda kapalı; bu alanı taşımayan eski ayar dosyasında açık sayılır.
    #[serde(default = "yes")]
    pub capture_without_game: bool,
    /// Kurulum sihirbazı bitirildi mi? Yalnızca yeni kurulumda hayır; bu alanı taşımayan eski dosyada evet.
    #[serde(default = "yes")]
    pub setup_done: bool,
    /// Ekran tabanlı olay algılayıcıları (şablon eşleme).
    #[serde(default)]
    pub screen_triggers: Vec<ScreenTrigger>,
    /// Yerleşik ekran algılayıcıları (PUBG öldürme/yere yıkma) açık mı?
    #[serde(default = "yes")]
    pub hud_detect: bool,
    /// PUBG mavi asist yazısını canlı kliplesin mi? Kapalıyken asist yalnızca maç sonu replay'den gelir.
    /// Lobideki mavi arayüz ve izlenen takım arkadaşının yazısı yanlış asist açmasın diye varsayılan kapalı.
    #[serde(default)]
    pub pubg_hud_assist: bool,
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
    /// Medal "Auto Capture Events": tüm oyunlarda otomatik klip ana anahtarı.
    #[serde(default = "yes")]
    pub auto_capture_events: bool,
    /// Otomatik klibi kapatılmış oyunlar (Auto Clipping Games listesindeki anahtar).
    #[serde(default)]
    pub auto_clip_off_games: Vec<String>,
    /// War Thunder oyun içi kullanıcı adı (HUD mesajlarında kendi olaylarını ayırmak için).
    #[serde(default)]
    pub war_thunder_name: String,
    /// Minecraft kullanıcı adı (boşsa günlükteki "Setting user" satırından bulunur).
    #[serde(default)]
    pub minecraft_name: String,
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
    /// FAZ K1 · Oyun açılınca tüm oturumu kaydet, oyun kapanınca bitir (oyun ayarındaki "Uzun kayıt" gibi, tüm oyunlar için).
    #[serde(default)]
    pub auto_session: bool,
    /// FAZ K3 · Mikrofon cihazı (WASAPI uç nokta kimliği); boşsa Windows varsayılanı.
    #[serde(default)]
    pub mic_device: String,
    /// FAZ M1 · Full Match: resmi API'li oyunlarda maçın tamamı tek video olur, olaylar yer imi.
    #[serde(default)]
    pub match_full: bool,
    /// FAZ M4 · Son Silinenler: elle silinen klipler kaç gün saklansın (0 = hemen sil).
    #[serde(default = "three")]
    pub trash_days: u32,
    /// FAZ M7 · Otomatik klip (yakalanan olay) bildirimleri.
    #[serde(default = "yes")]
    pub notify_events: bool,
}

fn three() -> u32 {
    3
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
    /// Bildirimin aranacağı daha geniş alan; boşsa bölgenin çevresi (yeri değişmeyen bildirim).
    #[serde(default)]
    pub search: Vec<f32>,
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
    /// Olay başına olay öncesi / sonrası süre (Outplayed gibi; 0 = oyun/genel ayar).
    #[serde(default)]
    pub event_rolls: Vec<EventRoll>,
    /// FAZ K6 · Bu oyunda ana klip kısayolunun yerine geçen tuş (boşsa genel kısayol).
    #[serde(default)]
    pub clip_hotkey: String,
    /// FAZ M1 · "" (genel ayar) | "normal" | "events" (maç sonunda vurgular) | "full" (tüm maç tek video)
    #[serde(default)]
    pub match_mode: String,
    /// None: genel ayar. Oyun içi panoyu bu oyunda göster.
    #[serde(default)]
    pub show_dashboard: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EventRoll {
    pub id: String,
    #[serde(default)]
    pub pre: u32,
    #[serde(default)]
    pub post: u32,
}

impl UserSettings {
    pub fn profile(&self, game: &str) -> Option<&GameProfile> {
        if game.is_empty() {
            return None;
        }
        self.game_profiles.iter().find(|p| p.game.eq_ignore_ascii_case(game))
    }

    /// Kayıtta kullanılan sabit kalite (CQ, H.264/HEVC ölçeği). Hazır kalite ayarları kendi değerini
    /// getirir; "Özel"de kullanıcının seçtiği CQ geçerlidir.
    pub fn quality_cq(&self) -> u32 {
        match self.quality_preset.as_str() {
            "low" => 30,
            "standard" => 28,
            "balanced" => 28,
            "high" => 26,
            "uhd" => 23,
            _ => self.cq,
        }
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
        if let Some(v) = p.show_dashboard {
            out.show_dashboard = v;
        }
        out
    }

    /// Bu oyun için kayıt kapalı mı?
    /// FAZ K1 · Bu oyun açıkken oturum kendiliğinden kaydedilsin mi? Oyun ayarı önce gelir
    /// ("Klipler" seçilmişse genel "tüm oturumu kaydet" anahtarı bu oyunda çalışmaz).
    pub fn wants_session(&self, game: &str, known: bool) -> bool {
        match self.profile(game).map(|p| p.recording_mode.as_str()) {
            Some("session") => true,
            Some("clips") | Some("off") => false,
            _ => self.auto_session && known,
        }
    }

    /// FAZ M1 · Bu oyundaki maç yakalama biçimi: "normal" (olay anında klip), "events" (maç boyunca
    /// tampon tutulur, vurgular maç sonunda kesilir) ya da "full" (maçın tamamı tek video).
    pub fn match_capture(&self, game: &str) -> &'static str {
        match self.profile(game).map(|p| p.match_mode.as_str()) {
            Some("normal") => "normal",
            Some("events") => "events",
            Some("full") => "full",
            _ if self.match_full => "full",
            _ if self.match_highlights => "events",
            _ => "normal",
        }
    }

    /// FAZ K6 · Oyuna özel klip kısayolu (boşsa None).
    pub fn game_clip_hotkey(&self, game: &str) -> Option<&str> {
        self.profile(game).map(|p| p.clip_hotkey.trim()).filter(|k| !k.is_empty())
    }

    pub fn capture_off(&self, game: &str) -> bool {
        self.profile(game).is_some_and(|p| p.recording_mode == "off")
    }

    /// Olay bu oyunda klip üretir mi? Profil olay listesi varsa o, yoksa genel anahtarlar.
    pub fn event_enabled(&self, game: &str, kind: &str) -> bool {
        self.event_enabled_sub(game, kind, "")
    }

    /// Ayrıntılı olay (ör. "3k", "baron_steal") için karar. Sıra:
    /// ana anahtar → oyun anahtarı → oyun profilindeki olay listesi → katalog varsayılanı (ya da öğretilen tetikleyici) + genel anahtar.
    pub fn event_enabled_sub(&self, game: &str, kind: &str, sub: &str) -> bool {
        // Ses vurguları ("olası an") ayrı ayardır; ana anahtardan etkilenmez.
        if kind != "highlight" {
            if !self.auto_capture_events {
                return false;
            }
            if !game.is_empty() && self.auto_clip_off_games.iter().any(|g| g.eq_ignore_ascii_case(game)) {
                return false;
            }
        }
        let id = if sub.is_empty() { kind } else { sub };
        if let Some(p) = self.profile(game).filter(|p| !p.events.is_empty()) {
            // Eski profiller genel türü ("kill") listeler; kataloğa özgü ayrıntılar ayrıca seçilir.
            return p.events.iter().any(|e| e == id)
                || (p.events.iter().any(|e| e == kind) && !crate::auto_events::known(game, id));
        }
        let general = self.kind_enabled(kind);
        match crate::auto_events::event(game, id) {
            Some(def) => general && (def.default_on || self.taught(game, id)),
            None => general,
        }
    }

    /// Kullanıcı bu olayı ekrandan öğretti mi? Öğretilen olay, katalogda kapalı gelse de açık sayılır.
    fn taught(&self, game: &str, id: &str) -> bool {
        self.screen_triggers.iter().any(|t| t.enabled && t.event == id && t.game.eq_ignore_ascii_case(game))
    }

    /// Olay başına süre: profil → katalog önerisi → oyun/genel ayar. Dönen: (önce, sonra)
    pub fn event_timing(&self, game: &str, id: &str) -> (u32, u32) {
        let base = self.for_game(game);
        let (mut pre, mut post) = (base.pre_roll_seconds, base.post_roll_seconds);
        if let Some(def) = crate::auto_events::event(game, id) {
            if def.pre > 0 && self.profile(game).map_or(true, |p| p.pre_roll_seconds == 0) {
                pre = pre.max(def.pre);
            }
            if def.post > 0 && self.profile(game).map_or(true, |p| p.post_roll_seconds == 0) {
                post = post.max(def.post);
            }
        }
        if let Some(roll) = self.profile(game).and_then(|p| p.event_rolls.iter().find(|r| r.id == id)) {
            if roll.pre > 0 {
                pre = roll.pre;
            }
            if roll.post > 0 {
                post = roll.post;
            }
        }
        (pre.min(180), post.min(180))
    }

    fn kind_enabled(&self, kind: &str) -> bool {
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
            webcam_only_when_visible: false,
            show_dashboard: true,
            event_fallback_session: true,
            fallback_dir: String::new(),
            ffmpeg_dir: String::new(),
            min_free_gb: min_free(),
            linked_dirs: Vec::new(),
            capture_without_game: false,
            setup_done: true,
            screen_triggers: Vec::new(),
            hud_detect: true,
            pubg_hud_assist: false,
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
            auto_capture_events: true,
            auto_clip_off_games: Vec::new(),
            war_thunder_name: String::new(),
            minecraft_name: String::new(),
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
            auto_session: false,
            mic_device: String::new(),
            match_full: false,
            trash_days: 3,
            notify_events: true,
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
    /// FAZ M6 · Şu anki oyunun kaydına başlanma zamanı (oyun içi panodaki oynama süresi).
    pub game_since: String,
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
            game_since: String::new(),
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
    /// Maç sırasında oyun verisinden gelen kendi olayların (klip alınsın alınmasın).
    #[serde(default)]
    pub events: Vec<MatchEvent>,
    /// Eşleşen maç demosu: iki takımın skor tablosu ve tüm kill akışı.
    #[serde(default)]
    pub demo: Option<crate::demo::DemoMatch>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MatchEvent {
    /// Maçın başından saniye.
    pub second: f64,
    /// kill | death | assist | ace | clutch | matchend …
    pub kind: String,
    pub title: String,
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
    /// ffmpeg'in yeri, sürümü ve gfxcapture desteği (açılış denetimi, hata ekranı).
    pub ffmpeg_probe: crate::ffmpeg::Probe,
    pub gsi: String,
    /// Dosyası diskte bulunmayan kliplerin kimlikleri (silinmiş/taşınmış; kütüphanede uyarı gösterilir).
    #[serde(default)]
    pub missing: Vec<String>,
    /// FAZ S1 · Kurtarılan ya da kilitlenen kayıt dosyaları; yalnızca `status` yoklaması doldurur.
    pub storage: Vec<crate::engine::fs_atomic::StorageNotice>,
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
    fn auto_clipping_switches_and_event_selection() {
        let mut s = UserSettings::default();
        // Katalog varsayılanı: CS2 3K açık, Rocket League kendi kalesine kapalı
        assert!(s.event_enabled_sub("Counter-Strike 2", "kill", "3k"));
        assert!(!s.event_enabled_sub("Rocket League", "goal", "own_goal"));
        // Genel tür anahtarı kataloğun önünde gelir
        s.auto_kill = false;
        assert!(!s.event_enabled_sub("Counter-Strike 2", "kill", "3k"));
        s.auto_kill = true;
        // Oyun kapatma ve ana anahtar
        s.auto_clip_off_games = vec!["counter-strike 2".into()];
        assert!(!s.event_enabled_sub("Counter-Strike 2", "kill", "3k"));
        assert!(s.event_enabled_sub("Dota 2", "kill", ""));
        s.auto_clip_off_games.clear();
        s.auto_capture_events = false;
        assert!(!s.event_enabled_sub("Dota 2", "kill", ""));
        assert!(s.event_enabled_sub("Dota 2", "highlight", ""), "ses vurgusu ana anahtardan bağımsız");
        s.auto_capture_events = true;
        // Oyun profili: açık seçim listesi + olay başına süre
        s.game_profiles = vec![GameProfile {
            game: "Counter-Strike 2".into(),
            events: vec!["ace".into(), "headshot".into()],
            event_rolls: vec![EventRoll { id: "ace".into(), pre: 40, post: 9 }],
            ..Default::default()
        }];
        assert!(s.event_enabled_sub("Counter-Strike 2", "ace", "ace"));
        assert!(s.event_enabled_sub("Counter-Strike 2", "kill", "headshot"));
        assert!(!s.event_enabled_sub("Counter-Strike 2", "kill", "3k"));
        assert_eq!(s.event_timing("Counter-Strike 2", "ace"), (40, 9));
        // Katalog önerisi (pentakill 30/6) genel süreden uzunsa kullanılır
        let (pre, post) = s.event_timing("League of Legends", "penta_kill");
        assert!(pre >= 30 && post >= 6);
        // Eski profil yalnızca genel türü listeler: düz öldürme açık, ayrıntılı 3K seçilmemiş
        s.game_profiles[0].events = vec!["kill".into()];
        assert!(s.event_enabled_sub("Counter-Strike 2", "kill", ""));
        assert!(!s.event_enabled_sub("Counter-Strike 2", "kill", "3k"));
    }

    #[test]
    fn taught_trigger_turns_its_event_on() {
        let mut s = UserSettings::default();
        assert!(!s.event_enabled_sub("Apex Legends", "death", "death"), "katalogda varsayılan kapalı");
        s.screen_triggers = vec![ScreenTrigger { game: "apex legends".into(), event: "death".into(), enabled: true, ..Default::default() }];
        assert!(s.event_enabled_sub("Apex Legends", "death", "death"));
        assert!(!s.event_enabled_sub("VALORANT", "death", "death"), "başka oyunu etkilemez");
        // Kullanıcının açık seçimleri tetikleyicinin önündedir.
        s.auto_death = false;
        assert!(!s.event_enabled_sub("Apex Legends", "death", "death"));
        s.auto_death = true;
        s.game_profiles = vec![GameProfile { game: "Apex Legends".into(), events: vec!["kill".into()], ..Default::default() }];
        assert!(!s.event_enabled_sub("Apex Legends", "death", "death"));
        s.game_profiles.clear();
        s.screen_triggers[0].enabled = false;
        assert!(!s.event_enabled_sub("Apex Legends", "death", "death"));
    }

    /// FAZ N · Geri uyumluluk: ilk sürümlerin (tek izli, etiketsiz) klip kaydı ve boş ayar dosyası okunur.
    #[test]
    fn old_clip_and_settings_files_load() {
        let old = r#"[{"id":"1","title":"Klip","game":"Counter-Strike 2","path":"C:\\v\\a.mp4","createdAt":"2026-09-01T10:00:00+03:00","kind":"clip","durationSecs":30.0,"bookmarks":[{"label":"x","seconds":3.0}]}]"#;
        let clips: Vec<Clip> = serde_json::from_str(old).expect("eski klip kaydı");
        let c = &clips[0];
        assert!(c.albums.is_empty() && c.markers.is_empty() && c.fingerprint.is_empty() && !c.favorite);
        assert_eq!(c.event_type, "");
        // Eski ayar dosyası: sonradan eklenen alanlar yok
        let mut raw = serde_json::to_value(UserSettings::default()).unwrap();
        for k in ["autoBuffer", "trashDays", "notifyEvents", "autoSession", "micDevice", "matchFull", "gameProfiles", "clipHotkeys"] {
            raw.as_object_mut().unwrap().remove(k);
        }
        let s: UserSettings = serde_json::from_value(raw).expect("eski ayar");
        assert!(s.auto_buffer, "anlık tekrar varsayılan açık");
        assert_eq!(s.trash_days, 3);
        assert!(s.notify_events && !s.auto_session && s.mic_device.is_empty());
        let p: GameProfile = serde_json::from_str(r#"{"game":"Dota 2"}"#).unwrap();
        assert!(p.clip_hotkey.is_empty() && p.match_mode.is_empty());
    }

    #[test]
    fn auto_session_and_game_hotkey() {
        let mut s = UserSettings::default();
        assert!(!s.wants_session("Valorant", true));
        s.auto_session = true;
        assert!(s.wants_session("Valorant", true));
        assert!(!s.wants_session("Masaüstü", false), "oyun yokken oturum açılmaz");
        s.game_profiles = vec![
            GameProfile { game: "Counter-Strike 2".into(), recording_mode: "clips".into(), clip_hotkey: " Alt+F8 ".into(), ..Default::default() },
            GameProfile { game: "Minecraft".into(), recording_mode: "session".into(), ..Default::default() },
        ];
        assert!(!s.wants_session("counter-strike 2", true));
        s.auto_session = false;
        assert!(s.wants_session("Minecraft", true));
        assert_eq!(s.game_clip_hotkey("Counter-Strike 2"), Some("Alt+F8"));
        assert_eq!(s.game_clip_hotkey("Minecraft"), None);
        let back: UserSettings = serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
        assert_eq!(back.game_profiles[0].clip_hotkey, " Alt+F8 ");
    }

    #[test]
    fn match_capture_modes() {
        let mut s = UserSettings::default();
        assert_eq!(s.match_capture("Counter-Strike 2"), "normal");
        s.match_highlights = true;
        assert_eq!(s.match_capture("Counter-Strike 2"), "events");
        s.match_full = true;
        assert_eq!(s.match_capture("Counter-Strike 2"), "full");
        s.game_profiles = vec![GameProfile { game: "Dota 2".into(), match_mode: "normal".into(), ..Default::default() }];
        assert_eq!(s.match_capture("dota 2"), "normal");
        let mut raw = serde_json::to_value(UserSettings::default()).unwrap();
        raw.as_object_mut().unwrap().remove("trashDays");
        raw.as_object_mut().unwrap().remove("notifyEvents");
        let old: UserSettings = serde_json::from_value(raw).unwrap();
        assert_eq!(old.trash_days, 3);
        assert!(old.notify_events);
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
