//! Kütüphane işlemleri: paylaşım, dışa aktarma, kırpma, silme, puanlama, sıkıştırma, düzenleme.

use crate::tool::{LONG, QUICK, Tool};
use super::*;

/// Tam denetimler arası en uzun süre (klasör değişme zamanını güncellemeyen disklerde de yakalansın).
const FULL_SYNC_EVERY: Duration = Duration::from_secs(60);

#[derive(Default)]
pub(super) struct SyncState {
    /// Klip klasörleri ve son görülen değişme zamanları; değişmediyse tur atlanır.
    stamps: Vec<(PathBuf, Option<SystemTime>)>,
    checked: Option<Instant>,
    /// Bir önceki turda dosyası bulunamayanlar. Kayıt ancak ikinci turda da yoksa kaldırılır:
    /// yeniden kodlama gibi işler dosyayı kısa süreliğine yerinden oynatabilir.
    suspects: Vec<String>,
}

impl Engine {
    /// Klasörden elle silinen dosyaların kayıtlarını kütüphaneden kaldırır. Aynı klasörde yeniden
    /// adlandırılmış dosya parmak iziyle yeniden bağlanır. Klasörün kendisi yoksa (disk takılı değil,
    /// klasör taşınmış) kayda dokunulmaz; "dosya bulunamadı" olarak kalır ve yeniden bağlanabilir.
    /// `now`: ikinci turu beklemeden kaldır (açılışta). Kütüphane değiştiyse true döner.
    pub fn sync_library(&self, now: bool) -> bool {
        let root = self.output_root();
        let mut state = self.library_sync.lock().unwrap_or_else(|e| e.into_inner());
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let mut dirs: Vec<PathBuf> = Vec::new();
        for clip in clips.iter() {
            if let Some(dir) = Path::new(&clip.path).parent() {
                if !dirs.iter().any(|d| d == dir) {
                    dirs.push(dir.to_path_buf());
                }
            }
        }
        let stamps: Vec<(PathBuf, Option<SystemTime>)> =
            dirs.into_iter().map(|d| { let at = fs::metadata(&d).and_then(|m| m.modified()).ok(); (d, at) }).collect();
        let due = state.checked.map_or(true, |t| t.elapsed() >= FULL_SYNC_EVERY);
        if !now && !due && state.suspects.is_empty() && stamps == state.stamps {
            return false;
        }
        state.stamps = stamps;
        state.checked = Some(Instant::now());

        let gone: Vec<usize> = clips
            .iter()
            .enumerate()
            .filter(|(_, c)| !c.path.is_empty() && !Path::new(&c.path).exists())
            .map(|(i, _)| i)
            .collect();
        let mut changed = false;
        let mut remove: Vec<usize> = Vec::new();
        let mut unreachable: Vec<String> = Vec::new();
        let mut suspects: Vec<String> = Vec::new();
        let mut listings: HashMap<PathBuf, Vec<(PathBuf, u64)>> = HashMap::new();
        for index in gone {
            let dir = match Path::new(&clips[index].path).parent() {
                Some(dir) if dir.is_dir() => dir.to_path_buf(),
                _ => {
                    unreachable.push(clips[index].id.clone());
                    continue;
                }
            };
            if !now && !state.suspects.contains(&clips[index].id) {
                suspects.push(clips[index].id.clone());
                continue;
            }
            // Yeniden adlandırılmış olabilir: aynı klasörde, hiçbir kayda bağlı olmayan dosyalar arasında ara.
            let listing = listings.entry(dir.clone()).or_insert_with(|| {
                fs::read_dir(&dir)
                    .map(|entries| entries.flatten().filter_map(|e| e.metadata().ok().filter(|m| m.is_file()).map(|m| (e.path(), m.len()))).collect())
                    .unwrap_or_default()
            });
            let free: Vec<(PathBuf, u64)> = listing
                .iter()
                .filter(|(p, size)| *size == clips[index].size_bytes && !clips.iter().any(|c| Path::new(&c.path) == p.as_path()))
                .cloned()
                .collect();
            match super::relink::best_match(&clips[index], &free, &|p| super::relink::fingerprint(p)).cloned() {
                Some(found) => {
                    clips[index].path = found.to_string_lossy().to_string();
                    if clips[index].kind == "screenshot" {
                        clips[index].thumbnail_path = clips[index].path.clone();
                    }
                    changed = true;
                }
                None => remove.push(index),
            }
        }
        for index in remove.into_iter().rev() {
            let clip = clips.remove(index);
            if clip.kind != "screenshot" && !clip.thumbnail_path.is_empty() {
                let _ = fs::remove_file(&clip.thumbnail_path);
            }
            let _ = fs::remove_file(PathBuf::from(&clip.path).with_extension("reel.jpg"));
            changed = true;
        }
        if changed {
            save_clips(&root, &clips);
        }
        state.suspects = suspects;
        let mut missing = self.missing.lock().unwrap_or_else(|e| e.into_inner());
        let shown_changed = *missing != unreachable;
        *missing = unreachable;
        changed || shown_changed
    }

    /// Testler için: sonraki tur klasör zamanına bakmadan tam denetim yapar. Windows dosya zamanı
    /// ~15 ms adımlarla ilerler; hızlı makinede silme önceki turla aynı adıma düşüp atlanabiliyor.
    #[cfg(test)]
    pub(super) fn force_full_sync(&self) {
        self.library_sync.lock().unwrap_or_else(|e| e.into_inner()).checked = None;
    }

    /// Klibi paylaşım hedefine yükler ve bağlantıyı klibe yazar.
    pub fn share_clip(&self, id: &str, privacy: &str, expiry_days: u32) -> Result<Clip, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let (path, title) = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|c| c.id == id)
            .map(|c| (PathBuf::from(&c.path), c.title.clone()))
            .ok_or("Kayıt bulunamadı.")?;
        crate::jobs::run("upload", &title, || self.upload_clip(&settings, id, &path, privacy, expiry_days))
    }

    fn upload_clip(&self, settings: &UserSettings, id: &str, path: &Path, privacy: &str, expiry_days: u32) -> Result<Clip, String> {
        let privacy = if privacy.is_empty() { settings.share_privacy.as_str() } else { privacy };
        let mut uploaded = crate::cloud::upload(settings, path, privacy, expiry_days)?;
        // Herkese açık S3 linkinde Discord önizlemesi için Open Graph sayfası; olmazsa doğrudan video linki kalır.
        if privacy != "private" && settings.share_target == "s3" && !settings.s3_public_base.trim().is_empty() {
            let (title, thumb) = self
                .clips
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .iter()
                .find(|c| c.id == id)
                .map(|c| (c.title.clone(), PathBuf::from(&c.thumbnail_path)))
                .unwrap_or_default();
            let size = capture::probe_size(path).unwrap_or((1920, 1080));
            if let Ok(page) = crate::cloud::publish_page(settings, &uploaded.key, &uploaded.url, &title, Some(&thumb), size) {
                uploaded.url = page;
            }
        }
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|c| c.id == id).ok_or("Kayıt bulunamadı.")?;
        clip.share_url = uploaded.url;
        clip.share_key = uploaded.key;
        clip.share_delete_at = uploaded.delete_at;
        clip.share_link_expires = uploaded.link_expires;
        clip.share_privacy = privacy.to_string();
        clip.uploaded = true;
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
    }

    /// Özel (imzalı) bağlantının süresi dolduysa yeniler.
    pub fn refresh_share_link(&self, id: &str) -> Result<Clip, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|c| c.id == id).ok_or("Kayıt bulunamadı.")?;
        if clip.share_key.is_empty() {
            return Err("Bu bağlantı yenilenemez.".into());
        }
        let (url, until) = crate::cloud::refresh_link(&settings, &clip.share_key)?;
        clip.share_url = url;
        clip.share_link_expires = until;
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
    }

    /// Süresi dolan paylaşımları depolamadan siler.
    /// Kalıcı silinen klibin paylaşılmış kopyasını depolamadan da kaldırır (arka planda).
    pub(super) fn drop_share(&self, clip: &Clip) {
        if clip.share_key.is_empty() {
            return;
        }
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let key = clip.share_key.clone();
        thread::spawn(move || {
            let _ = crate::cloud::s3_delete(&settings, &key);
            for companion in crate::cloud::companion_keys(&key) {
                let _ = crate::cloud::s3_delete(&settings, &companion);
            }
        });
    }

    pub fn expire_shares(&self) -> usize {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let now = chrono::Utc::now();
        let due: Vec<(String, String)> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| !c.share_key.is_empty() && !c.share_delete_at.is_empty())
            .filter(|c| chrono::DateTime::parse_from_rfc3339(&c.share_delete_at).map_or(false, |t| t < now))
            .map(|c| (c.id.clone(), c.share_key.clone()))
            .collect();
        let mut removed = 0;
        for (id, key) in due {
            if crate::cloud::s3_delete(&settings, &key).is_ok() {
                for companion in crate::cloud::companion_keys(&key) {
                    let _ = crate::cloud::s3_delete(&settings, &companion);
                }
                let root = self.output_root();
                let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(clip) = clips.iter_mut().find(|c| c.id == id) {
                    clip.share_url.clear();
                    clip.share_key.clear();
                    clip.share_delete_at.clear();
                    clip.share_link_expires.clear();
                }
                save_clips(&root, &clips);
                removed += 1;
            }
        }
        removed
    }

    /// Seçilen klipleri bir klasöre kopyalar (toplu dışa aktarma).
    pub fn export_clips(&self, ids: &[String], folder: &str) -> Result<usize, String> {
        let dest = PathBuf::from(folder);
        fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        let chosen: Vec<Clip> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| ids.contains(&c.id))
            .cloned()
            .collect();
        crate::jobs::run("export", &format!("{} dosya kopyalanıyor", chosen.len()), || {
            let count = chosen.len();
            let mut copied = 0;
            for (i, clip) in chosen.into_iter().enumerate() {
                crate::jobs::step(i, count)?;
                let src = PathBuf::from(&clip.path);
                let ext = src.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_else(|| "mp4".into());
                let base: String = clip
                    .title
                    .chars()
                    .map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c })
                    .collect::<String>()
                    .trim()
                    .to_string();
                let base = if base.is_empty() { clip.id.clone() } else { base };
                let mut target = dest.join(format!("{base}.{ext}"));
                let mut n = 2;
                while target.exists() {
                    target = dest.join(format!("{base} ({n}).{ext}"));
                    n += 1;
                }
                if fs::copy(&src, &target).is_ok() {
                    copied += 1;
                }
            }
            Ok(copied)
        })
    }

    pub fn trim(&self, id: String, start: f64, end: f64) -> Result<Clip, String> {
        if end <= start {
            return Err("Bitiş, başlangıçtan sonra olmalı.".into());
        }
        let source = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|c| c.id == id)
            .cloned()
            .ok_or("Kayıt bulunamadı.")?;
        if source.kind == "screenshot" {
            return Err("Görüntü dosyası kırpılamaz.".into());
        }
        if !ffmpeg_available() {
            return Err("Kırpma için FFmpeg gerekli; uygulamayı yeniden kur.".into());
        }
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let new_clip_id = new_id();
        let output = clips_dir(&settings, &self.output_root()).join(format!("{new_clip_id}.mp4"));
    crate::jobs::expect(end - start);
    let made = hidden_command("ffmpeg")
        .args([
            "-y",
            "-ss",
            &format!("{start:.3}"),
            "-to",
            &format!("{end:.3}"),
            "-i",
            &source.path,
            // Tüm ses izleri (oyun / Discord / mikrofon) korunur
            "-map",
            "0",
            "-c",
            "copy",
            &output.to_string_lossy(),
        ])
        .tool_status(LONG)
        .map_err(|e| e.to_string());
        if !made.as_ref().is_ok_and(|s| s.success()) || !output.exists() {
            let _ = fs::remove_file(&output);
            made?;
            return Err("ffmpeg kırpma başarısız.".into());
        }
        let clip = Clip {
            id: new_clip_id,
            title: format!("{} kırpma", source.game),
            game: source.game,
            path: output.to_string_lossy().to_string(),
            created_at: Local::now().to_rfc3339(),
            kind: "trim".into(),
            duration_secs: end - start,
            bookmarks: source
                .bookmarks
                .into_iter()
                .filter(|b| b.seconds >= start && b.seconds <= end)
                .map(|mut b| {
                    b.seconds -= start;
                    b
                })
                .collect(),
            event_type: source.event_type,
            detail: source.detail,
            favorite: source.favorite,
            captions: source.captions,
            coach_note: source.coach_note,
            uploaded: false,
            thumbnail_path: String::new(),
            ..Default::default()
        };
        Ok(self.push_clip(clip))
    }

    /// Bu oyunun, verilen andan sonra kaydedilmiş otomatik kliplerinin kapsadığı aralıklar.
    pub fn auto_clip_spans(&self, game: &str, since: SystemTime) -> Vec<(SystemTime, SystemTime)> {
        self.clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| c.game == game && c.kind == "clip" && !matches!(c.event_type.as_str(), "manual" | "voice" | "replay" | ""))
            .filter_map(|c| {
                let end: SystemTime = chrono::DateTime::parse_from_rfc3339(&c.created_at).ok()?.into();
                (end >= since).then(|| (end - Duration::from_secs_f64(c.duration_secs.max(0.0) + 4.0), end))
            })
            .collect()
    }

    pub fn delete_clip(&self, id: &str) -> Result<(), String> {
        let root = self.output_root();
        let clip = {
            let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            let Some(index) = clips.iter().position(|c| c.id == id) else { return Ok(()) };
            let clip = clips.remove(index);
            if clip.external {
                // Bağlı klasördeki dosyaya dokunma; yeniden taramada geri gelmesin diye yoksay listesine ekle.
                let mut ignored = load_ignored(&root);
                if !ignored.contains(&clip.path) {
                    ignored.push(clip.path.clone());
                }
                save_ignored(&root, &ignored);
                self.drop_share(&clip);
                let _ = fs::remove_file(&clip.thumbnail_path);
                save_clips(&root, &clips);
                return Ok(());
            }
            clip
        };
        // Dosya işleri kilit dışında: başka diske taşımak dakikalar sürebilir.
        self.remove_files(&clip);
        save_clips(&root, &self.clips.lock().unwrap_or_else(|e| e.into_inner()));
        Ok(())
    }

    fn remove_files(&self, clip: &Clip) {
        let (recycle, trash_days) = {
            let s = self.settings.lock().unwrap_or_else(|e| e.into_inner());
            (s.use_recycle_bin, s.trash_days)
        };
        // FAZ M4 · Son Silinenler: dosya önce çöp klasörüne gider.
        if trash_days > 0 && self.move_to_trash(clip) {
            return;
        }
        self.drop_share(clip);
        if recycle {
            let path = clip.path.clone();
            thread::spawn(move || send_to_recycle_bin(&path));
        } else {
            let _ = fs::remove_file(&clip.path);
        }
        if clip.kind != "screenshot" && !clip.thumbnail_path.is_empty() {
            let _ = fs::remove_file(&clip.thumbnail_path);
        }
        let _ = fs::remove_file(PathBuf::from(&clip.path).with_extension("reel.jpg"));
    }

    pub fn set_coach_note(&self, id: &str, note: String) -> Result<(), String> {
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
        clip.coach_note = note;
        save_clips(&root, &clips);
        Ok(())
    }

    /// Ayarlı şablon varsa klibin düzenlenmiş kopyasını üretip kütüphaneye ekler.
    pub fn auto_edit_clip(&self, id: &str) -> Result<Option<Clip>, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let Some(look) = crate::autoedit::template(&settings.auto_edit) else { return Ok(None) };
        let source = self.clips.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|c| c.id == id).cloned().ok_or("Kayıt bulunamadı.")?;
        let duration = if source.duration_secs > 0.0 { source.duration_secs } else { capture::probe_duration(Path::new(&source.path)).unwrap_or(0.0) };
        let new_id = new_id();
        let output = clips_dir(&settings, &self.output_root()).join(format!("{new_id}.mp4"));
        if !crate::autoedit::plan(&source.markers, duration).iter().any(|p| p.moment) {
            return Ok(None);
        }
        crate::jobs::run("export", &format!("{} · otomatik düzenleme", source.title), || {
            crate::autoedit::render(Path::new(&source.path), &output, &source.markers, duration, look)
        })?;
        let clip = Clip {
            id: new_id,
            title: format!("{} · düzenlendi", source.title),
            game: source.game.clone(),
            map: source.map.clone(),
            path: output.to_string_lossy().to_string(),
            created_at: Local::now().to_rfc3339(),
            kind: "clip".into(),
            duration_secs: capture::probe_duration(&output).unwrap_or(0.0),
            event_type: source.event_type.clone(),
            detail: "Otomatik düzenleme".into(),
            people: source.people.clone(),
            hashtags: source.hashtags.clone(),
            ..Default::default()
        };
        Ok(Some(self.push_clip(clip)))
    }

    /// `days` günden eski, sıkıştırılmamış bir klibi yeniden kodlar. (başlık, kazanılan bayt) döner.
    pub fn compress_one(&self, days: u32) -> Option<(String, u64)> {
        let cutoff = Local::now() - chrono::Duration::days(days as i64);
        let candidate = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| !c.compressed && !c.external && matches!(c.kind.as_str(), "clip" | "trim" | "session"))
            .filter(|c| chrono::DateTime::parse_from_rfc3339(&c.created_at).is_ok_and(|t| t < cutoff))
            .find(|c| Path::new(&c.path).exists())
            .cloned()?;
        // Başarısız olsa da işaretlenir (compress_clip): aynı dosya her gece yeniden denenmesin.
        self.compress_clip(&candidate.id).ok().map(|saved| (candidate.title, saved))
    }

    /// Toplu sıkıştırma adayları: (kimlik, başlık, boyut). Sıkıştırılmamış, bu bilgisayardaki videolar.
    pub fn compress_candidates(&self) -> Vec<(String, String, u64)> {
        self.clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| !c.compressed && !c.external && matches!(c.kind.as_str(), "clip" | "trim" | "session" | "montage"))
            .filter_map(|c| fs::metadata(&c.path).ok().map(|m| (c.id.clone(), c.title.clone(), m.len())))
            .collect()
    }

    /// Tek klibi kalite korunarak yeniden kodlar; kazanılan bayt. Sonuç ne olursa olsun klip işaretlenir.
    pub fn compress_clip(&self, id: &str) -> Result<u64, String> {
        self.compress_with(id, crate::compress::pick_encoder())
    }

    /// Kodlayıcı yoksa klip işaretlenmez: ekran kartı ya da sürücü değişince yeniden denenir.
    pub(super) fn compress_with(&self, id: &str, encoder: Option<crate::compress::Encoder>) -> Result<u64, String> {
        let (_, args) = encoder.ok_or(crate::compress::NO_ENCODER)?;
        let (path, title) = self.clips.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|c| c.id == id).map(|c| (c.path.clone(), c.title.clone())).ok_or("Klip bulunamadı.")?;
        let result = crate::jobs::run("compress", &title, || crate::compress::recompress(Path::new(&path), &args));
        // İptal edilen klip işaretlenmez: sonraki sıkıştırmada yeniden sırası gelir.
        if result.as_ref().is_err_and(|e| e == crate::jobs::CANCELLED) {
            return result;
        }
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(stored) = clips.iter_mut().find(|c| c.id == id) {
            stored.compressed = true;
            if result.is_ok() {
                stored.size_bytes = fs::metadata(&stored.path).map(|m| m.len()).unwrap_or(stored.size_bytes);
                stored.fingerprint = super::relink::fingerprint(Path::new(&stored.path)).unwrap_or_default();
            }
        }
        save_clips(&root, &clips);
        result
    }

    /// Klibi ölçüp puanlar; dosya yoksa ya da ffmpeg ölçemezse None.
    pub fn score_clip(&self, id: &str) -> Option<f32> {
        let clip = self.clips.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|c| c.id == id).cloned()?;
        let signals = crate::scoring::analyze(Path::new(&clip.path))?;
        let value = crate::scoring::score(&clip, signals);
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let stored = clips.iter_mut().find(|c| c.id == id)?;
        stored.score = Some(value);
        save_clips(&root, &clips);
        Some(value)
    }

    /// Puanı olmayan en yeni `limit` klibi puanlar; puanlanan sayısını döner.
    pub fn score_backlog(&self, limit: usize) -> usize {
        let ids: Vec<String> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| c.score.is_none() && matches!(c.kind.as_str(), "clip" | "trim") && Path::new(&c.path).exists())
            .take(limit)
            .map(|c| c.id.clone())
            .collect();
        ids.iter().filter(|id| self.score_clip(id).is_some()).count()
    }

    pub fn rename_clip(&self, id: &str, title: String) -> Result<Clip, String> {
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
        let safe: String = title.chars().filter(|ch| ch.is_ascii_alphanumeric() || *ch == '-' || *ch == '_').take(48).collect();
        if !safe.is_empty() {
            let src = PathBuf::from(&clip.path);
            if let Some(ext) = src.extension() {
                let ext = ext.to_string_lossy();
                // `fs::rename` Windows'ta var olan dosyanın üzerine yazar: ad doluysa -2, -3 … eklenir.
                // Klibin kendi dosyası (yalnızca büyük/küçük harf değişimi) dolu sayılmaz.
                let own = |p: &Path| p.as_os_str().eq_ignore_ascii_case(src.as_os_str());
                let dest = std::iter::once(format!("{safe}.{ext}"))
                    .chain((2..).map(|n| format!("{safe}-{n}.{ext}")))
                    .map(|name| src.with_file_name(name))
                    .find(|p| own(p) || !p.exists())
                    .unwrap_or_else(|| src.clone());
                if src != dest && fs::rename(&src, &dest).is_ok() {
                    clip.path = dest.to_string_lossy().to_string();
                }
            }
            clip.title = safe;
        }
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
    }

    pub fn adopt_file(&self, path: String, title: String, game: String) -> Clip {
        let clip = Clip {
            id: new_id(),
            title,
            game,
            path,
            created_at: Local::now().to_rfc3339(),
            kind: "montage".into(),
            duration_secs: 0.0,
            bookmarks: Vec::new(),
            event_type: "montage".into(),
            detail: String::new(),
            favorite: false,
            captions: Vec::new(),
            coach_note: String::new(),
            uploaded: false,
            thumbnail_path: String::new(),
            ..Default::default()
        };
        self.push_clip(clip)
    }

    /// Düzenleyiciden çıkan dosyayı kütüphaneye ekler (küçük resim ve süre otomatik).
    pub fn adopt_media(&self, path: String, title: String, game: String, kind: &str) -> Clip {
        let clip = Clip {
            id: new_id(),
            title,
            game,
            path,
            created_at: Local::now().to_rfc3339(),
            kind: kind.into(),
            duration_secs: 0.0,
            bookmarks: Vec::new(),
            event_type: if kind == "screenshot" { "screenshot".into() } else { "edit".into() },
            ..Default::default()
        };
        self.push_clip(clip)
    }

    pub fn toggle_favorite(&self, id: &str) -> Result<Clip, String> {
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips
            .iter_mut()
            .find(|clip| clip.id == id)
            .ok_or("Kayıt bulunamadı.")?;
        clip.favorite = !clip.favorite;
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
    }

    /// Başlık, kişi, etiket ve albüm düzenleme.
    pub fn update_clip(
        &self,
        id: &str,
        title: Option<String>,
        people: Option<Vec<String>>,
        hashtags: Option<Vec<String>>,
        albums: Option<Vec<String>>,
    ) -> Result<Clip, String> {
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
        if let Some(title) = title {
            let title = title.trim();
            if !title.is_empty() {
                clip.title = title.chars().take(120).collect();
            }
        }
        if let Some(people) = people {
            clip.people = clean_list(people, false);
            clip.people_edited = true;
        }
        if let Some(tags) = hashtags {
            clip.hashtags = clean_list(tags, true);
        }
        if let Some(albums) = albums {
            clip.albums = clean_list(albums, false);
        }
        let saved = clip.clone();
        save_clips(&root, &clips);
        Ok(saved)
    }

    /// Kişi önerilerini yeniden hesaplar (Steam "birlikte oynananlar" maç bitince yazılır).
    pub fn refresh_people(&self, id: &str) -> Result<Clip, String> {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let (game, created) = {
            let clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            let clip = clips.iter().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
            (clip.game.clone(), clip.created_at.clone())
        };
        let found = crate::people::suggest(&game, crate::people::unix_of(&created), &crate::cloud::secret_or(crate::cloud::STEAM_API_KEY, &settings.steam_api_key), false);
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let clip = clips.iter_mut().find(|clip| clip.id == id).ok_or("Kayıt bulunamadı.")?;
        let before = clip.people_suggested.len();
        for person in found {
            let dup = clip.people_suggested.iter().any(|p| {
                (!person.steam_id.is_empty() && p.steam_id == person.steam_id) || p.name.eq_ignore_ascii_case(&person.name)
            });
            if !dup {
                clip.people_suggested.push(person);
            }
        }
        let changed = clip.people_suggested.len() != before;
        if changed && settings.auto_tag_friends && !clip.people_edited {
            auto_tag(clip);
        }
        let saved = clip.clone();
        if changed {
            save_clips(&root, &clips);
        }
        Ok(saved)
    }

    /// Bağlı harici klasörlerdeki (OBS, ShadowPlay…) yeni videoları kütüphaneye ekler.
    /// Dosyalar taşınmaz/kopyalanmaz; küçük resimler uygulamanın klasörüne yazılır.
    pub fn scan_linked(&self) -> usize {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if settings.linked_dirs.is_empty() {
            return 0;
        }
        let root = self.output_root();
        let ignored = load_ignored(&root);
        let known: std::collections::HashSet<String> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .map(|c| c.path.to_lowercase())
            .collect();
        let mut found = Vec::new();
        for dir in &settings.linked_dirs {
            let base = PathBuf::from(dir);
            collect_videos(&base, &base, 0, &mut found);
        }
        let thumbs = root.join("clips").join("linked");
        let _ = fs::create_dir_all(&thumbs);
        let mut added = 0;
        for (path, game) in found {
            let text = path.to_string_lossy().to_string();
            if known.contains(&text.to_lowercase()) || ignored.contains(&text) {
                continue;
            }
            // Hâlâ yazılan dosyayı (OBS kaydı sürüyor) atla.
            let Ok(meta) = fs::metadata(&path) else { continue };
            let age = meta.modified().ok().and_then(|m| m.elapsed().ok()).map(|d| d.as_secs()).unwrap_or(0);
            if age < 20 {
                continue;
            }
            let id = format!("ext{}", new_id());
            let duration = capture::probe_duration(&path).unwrap_or(0.0);
            let thumb = thumbs.join(format!("{id}.jpg"));
            let made = hidden_command("ffmpeg")
                .args(["-hide_banner", "-loglevel", "error", "-y", "-ss", &format!("{:.2}", duration / 2.0), "-i"])
                .arg(&path)
                .args(["-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", "-update", "1"])
                .arg(&thumb)
                .tool_status(QUICK)
                .map(|s| s.success())
                .unwrap_or(false);
            let created: chrono::DateTime<Local> = meta.modified().map(chrono::DateTime::from).unwrap_or_else(|_| Local::now());
            let clip = Clip {
                id,
                title: path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
                game,
                path: text,
                created_at: created.to_rfc3339(),
                kind: "clip".into(),
                duration_secs: duration,
                event_type: "import".into(),
                thumbnail_path: if made { thumb.to_string_lossy().to_string() } else { String::new() },
                size_bytes: meta.len(),
                external: true,
                ..Default::default()
            };
            let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            clips.push(clip);
            clips.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            save_clips(&root, &clips);
            added += 1;
            if added >= 40 {
                break; // büyük klasörler sonraki taramalarda tamamlanır
            }
        }
        added
    }
}
