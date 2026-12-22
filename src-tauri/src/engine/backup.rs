//! FAZ M9 · Yedekle & geri yükle: ayarlar + kütüphane kaydı + albümler + maçlar (+ isteğe bağlı editör
//! projeleri) tek bir `.axtbackup` (JSON) dosyasında. Video dosyaları yedeğe girmez; geri yüklemede
//! kayıtlar birleştirilir (var olanlar korunur), yerinde olmayan dosyalar "yeniden bağla" ile bulunur.

use super::*;
use serde_json::{json, Value};

pub const BACKUP_VERSION: u32 = 1;

/// Kimliğe göre birleştir: var olan kalır, olmayan eklenir. Eklenen sayısını döner.
pub fn merge_by(existing: &mut Vec<Value>, incoming: &[Value], key: &str, case_insensitive: bool) -> usize {
    let norm = |v: &Value| {
        let s = v.get(key).and_then(|x| x.as_str()).unwrap_or("").to_string();
        if case_insensitive { s.to_lowercase() } else { s }
    };
    let mut added = 0;
    for item in incoming {
        let k = norm(item);
        if k.is_empty() || existing.iter().any(|e| norm(e) == k) {
            continue;
        }
        existing.push(item.clone());
        added += 1;
    }
    added
}

fn read_json(path: &Path) -> Value {
    fs::read_to_string(path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null)
}

/// Yedekten gelen ayarlar: tercihler alınır; klasörler, program yolu, sunucu adresleri, yönetici modu ve
/// sırlar bu bilgisayardaki kalır. Yedek dosyası başkasından gelmiş olabilir.
fn restored_settings(next: UserSettings, current: &UserSettings) -> UserSettings {
    let current = current.clone();
    UserSettings {
        output_dir: current.output_dir,
        sync_dir: current.sync_dir,
        fallback_dir: current.fallback_dir,
        linked_dirs: current.linked_dirs,
        ffmpeg_dir: current.ffmpeg_dir,
        run_as_admin: current.run_as_admin,
        update_url: current.update_url,
        obs_url: current.obs_url,
        share_target: current.share_target,
        share_http_url: current.share_http_url,
        s3_endpoint: current.s3_endpoint,
        s3_region: current.s3_region,
        s3_bucket: current.s3_bucket,
        s3_access_key: current.s3_access_key,
        s3_public_base: current.s3_public_base,
        discord_webhook: current.discord_webhook,
        nim_api_key: current.nim_api_key,
        steam_api_key: current.steam_api_key,
        obs_password: current.obs_password,
        youtube_client_secret: current.youtube_client_secret,
        ..next
    }
}

/// Yol, köklerden birinin altında mı? Dosyanın var olması gerekmez; `..` içeren yol kabul edilmez.
fn inside(path: &str, roots: &[PathBuf]) -> bool {
    let lower = |p: &Path| PathBuf::from(p.to_string_lossy().to_lowercase());
    let path = lower(Path::new(path));
    // Windows parça sonundaki boşluk ve noktaları atar: ".. " da üst klasördür.
    let climbs = path.components().any(|c| match c {
        std::path::Component::ParentDir => true,
        std::path::Component::Normal(name) => name.to_string_lossy().trim_end_matches([' ', '.']).is_empty(),
        _ => false,
    });
    !climbs && roots.iter().any(|root| root.is_absolute() && path.starts_with(lower(root)))
}

/// Kökler dışını gösteren kayıt korunur ama yolu, hiç oluşturulmayan bir klasöre çevrilir: silme ve
/// yeniden adlandırma yabancı dosyaya dokunamaz, "yeniden bağla" videoyu yine bulur. Klasör yok diye
/// `sync_library` de kaydı düşürmez.
fn confine(clip: &mut Clip, roots: &[PathBuf], root: &Path) {
    if !inside(&clip.path, roots) {
        clip.path = match Path::new(&clip.path).file_name() {
            Some(name) => root.join("yeniden-bagla").join(name).to_string_lossy().to_string(),
            None => String::new(),
        };
    }
    if !inside(&clip.thumbnail_path, roots) {
        clip.thumbnail_path = if clip.kind == "screenshot" { clip.path.clone() } else { String::new() };
    }
}

impl Engine {
    pub fn backup_bundle(&self, projects: bool) -> Value {
        let root = self.output_root();
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let clips = self.clips.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let matches = self.matches.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let mut proj = serde_json::Map::new();
        if projects {
            if let Ok(entries) = fs::read_dir(self.editor_root().join("projects")) {
                for e in entries.flatten() {
                    let p = e.path();
                    if p.extension().is_some_and(|x| x == "json") {
                        if let Some(name) = p.file_name() {
                            proj.insert(name.to_string_lossy().to_string(), read_json(&p));
                        }
                    }
                }
            }
        }
        json!({
            "app": "AxT Capture",
            "version": BACKUP_VERSION,
            "createdAt": Local::now().to_rfc3339(),
            "settings": settings,
            "clips": clips,
            "albums": fs_atomic::read_json_or_recover::<Value>(&root.join("albums.json")),
            "matches": matches,
            "ignored": load_ignored(&root),
            "projects": proj,
        })
    }

    pub fn backup_write(&self, path: &Path, projects: bool) -> Result<serde_json::Value, String> {
        let bundle = self.backup_bundle(projects);
        let text = serde_json::to_string(&bundle).map_err(|e| e.to_string())?;
        fs_atomic::write_bytes_atomic(path, text.as_bytes())?;
        Ok(json!({
            "path": path.to_string_lossy(),
            "bytes": text.len(),
            "clips": bundle["clips"].as_array().map_or(0, |a| a.len()),
            "projects": bundle["projects"].as_object().map_or(0, |o| o.len()),
        }))
    }

    /// Yedeği birleştirerek geri yükler. `with_settings`: ayarlar da alınır (bkz. `restored_settings`).
    pub fn backup_restore(&self, path: &Path, with_settings: bool) -> Result<Value, String> {
        let bundle = read_json(path);
        if bundle.get("app").and_then(|a| a.as_str()) != Some("AxT Capture") {
            return Err("Bu dosya bir AxT Capture yedeği değil.".into());
        }
        let root = self.output_root();
        // Kütüphane kayıtları
        let incoming: Vec<Clip> = serde_json::from_value(bundle["clips"].clone()).unwrap_or_default();
        let roots = crate::asset_scope::settings_dirs(&self.settings.lock().unwrap_or_else(|e| e.into_inner()));
        let added_clips = {
            let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            let mut n = 0;
            for mut c in incoming {
                if c.id.is_empty() || clips.iter().any(|x| x.id == c.id || x.path.eq_ignore_ascii_case(&c.path)) {
                    continue;
                }
                confine(&mut c, &roots, &root);
                clips.push(c);
                n += 1;
            }
            clips.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            save_clips(&root, &clips);
            n
        };
        // Albümler
        let mut albums = fs_atomic::read_json_or_recover::<Value>(&root.join("albums.json")).as_array().cloned().unwrap_or_default();
        let added_albums = merge_by(&mut albums, bundle["albums"].as_array().map(|a| a.as_slice()).unwrap_or(&[]), "name", true);
        if added_albums > 0 {
            let _ = fs_atomic::write_json(&root.join("albums.json"), &albums);
        }
        // Maçlar
        let incoming: Vec<MatchRecord> = serde_json::from_value(bundle["matches"].clone()).unwrap_or_default();
        let added_matches = {
            let mut matches = self.matches.lock().unwrap_or_else(|e| e.into_inner());
            let before = matches.len();
            let mut n = 0;
            for m in incoming {
                if !matches.iter().any(|x| x.id == m.id) {
                    matches.push(m);
                    n += 1;
                }
            }
            matches.sort_by(|a, b| b.started_at.cmp(&a.started_at));
            matches.truncate(40.max(before));
            save_matches(&root, &matches);
            n
        };
        // Yoksay listesi
        let mut ignored = load_ignored(&root);
        for p in bundle["ignored"].as_array().into_iter().flatten().filter_map(|v| v.as_str()) {
            if !ignored.iter().any(|x| x == p) {
                ignored.push(p.to_string());
            }
        }
        save_ignored(&root, &ignored);
        // Editör projeleri (yalnızca olmayanlar)
        let mut added_projects = 0;
        if let Some(projects) = bundle["projects"].as_object() {
            let dir = self.editor_root().join("projects");
            let _ = fs::create_dir_all(&dir);
            for (name, value) in projects {
                let safe = Path::new(name).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                if !safe.ends_with(".json") {
                    continue;
                }
                let target = dir.join(&safe);
                if !target.exists() && fs_atomic::write_json(&target, value).is_ok() {
                    added_projects += 1;
                }
            }
        }
        // Ayarlar
        let mut settings_restored = false;
        if with_settings {
            if let Ok(next) = serde_json::from_value::<UserSettings>(bundle["settings"].clone()) {
                let current = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
                self.save_settings(restored_settings(next, &current))?;
                settings_restored = true;
            }
        }
        let missing = self.clips.lock().unwrap_or_else(|e| e.into_inner()).iter().filter(|c| !c.external && !Path::new(&c.path).exists()).count();
        Ok(json!({
            "clips": added_clips,
            "albums": added_albums,
            "matches": added_matches,
            "projects": added_projects,
            "settings": settings_restored,
            "missing": missing,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A1: yedek dosyası program klasörü, yol, sunucu adresi ya da sır dayatamaz; tercihler geri gelir.
    #[test]
    fn restored_settings_keep_local_paths_and_servers() {
        let current = UserSettings { output_dir: r"D:\Klipler".into(), ffmpeg_dir: r"C:\benim".into(), ..Default::default() };
        let evil = || r"\\kotu\pay".to_string();
        let next = UserSettings {
            output_dir: evil(),
            sync_dir: evil(),
            fallback_dir: evil(),
            ffmpeg_dir: evil(),
            linked_dirs: vec![evil()],
            obs_url: evil(),
            update_url: evil(),
            share_target: "http".into(),
            share_http_url: evil(),
            s3_endpoint: evil(),
            s3_region: evil(),
            s3_bucket: evil(),
            s3_access_key: evil(),
            s3_public_base: evil(),
            discord_webhook: evil(),
            nim_api_key: evil(),
            steam_api_key: evil(),
            obs_password: evil(),
            youtube_client_secret: evil(),
            run_as_admin: true,
            clip_hotkey: "F7".into(),
            ..Default::default()
        };
        let merged = restored_settings(next, &current);
        assert_eq!(merged.clip_hotkey, "F7", "tercihler geri yüklenir");
        assert_eq!((merged.output_dir.as_str(), merged.ffmpeg_dir.as_str()), (r"D:\Klipler", r"C:\benim"));
        assert!(!merged.run_as_admin);
        assert_eq!(merged.share_target, current.share_target);
        let secrets = [&merged.discord_webhook, &merged.nim_api_key, &merged.steam_api_key, &merged.obs_password, &merged.youtube_client_secret];
        assert!(secrets.iter().all(|s| s.is_empty()), "yedekten sır alınmaz");
        assert!(!serde_json::to_string(&merged).unwrap().contains("kotu"), "yabancı yol/adres kaldı");
    }

    /// A6: kütüphane kökleri dışını gösteren kayıt geri yüklenir ama silinince o dosyaya dokunmaz.
    #[test]
    fn restored_clip_cannot_delete_files_outside_the_library() {
        let base = std::env::temp_dir().join(format!("axt-restore-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let root = base.join("kutuphane");
        let engine = Engine::for_test(UserSettings { output_dir: root.to_string_lossy().to_string(), trash_days: 0, use_recycle_bin: false, ..Default::default() });
        let (victim, picture, inside) = (base.join("belge.mp4"), base.join("resim.jpg"), root.join("clips").join("ic.mp4"));
        for file in [&victim, &picture, &inside] {
            fs::write(file, b"x").unwrap();
        }
        let clip = |id: &str, path: &Path| json!(Clip {
            id: id.into(),
            path: path.to_string_lossy().to_string(),
            thumbnail_path: picture.to_string_lossy().to_string(),
            created_at: "2026-01-01T00:00:00+03:00".into(),
            ..Default::default()
        });
        let climbing = root.join("clips").join("..").join("..").join("belge.mp4");
        let file = base.join("kotu.axtbackup");
        fs::write(&file, json!({ "app": "AxT Capture", "clips": [clip("dis", &victim), clip("nokta", &climbing), clip("ic", &inside)] }).to_string()).unwrap();

        let result = engine.backup_restore(&file, false).unwrap();
        assert_eq!((result["clips"].as_u64(), result["missing"].as_u64()), (Some(3), Some(2)), "kayıtlar kaybolmaz, yeniden bağlanabilir");
        let kept = engine.clips.lock().unwrap().iter().find(|c| c.id == "ic").unwrap().path.clone();
        assert_eq!(PathBuf::from(kept), inside, "kütüphane içindeki yol değişmez");
        // Eşitleme, dosyası bulunmayan geri yüklenmiş kaydı düşürmez.
        engine.sync_library(true);
        assert_eq!(engine.clips.lock().unwrap().len(), 3);
        for id in ["dis", "nokta", "ic"] {
            engine.delete_clip(id).unwrap();
        }
        assert!(victim.exists() && picture.exists(), "kütüphane dışındaki dosyalar silinmemeli");
        assert!(!inside.exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn merge_keeps_existing() {
        let mut a = vec![json!({"name": "Ace'ler", "order": ["x"]}), json!({"name": "Komik"})];
        let b = vec![json!({"name": "ace'ler", "order": []}), json!({"name": "Yeni"}), json!({"name": ""})];
        assert_eq!(merge_by(&mut a, &b, "name", true), 1);
        assert_eq!(a.len(), 3);
        assert_eq!(a[0]["order"][0], "x");
        assert_eq!(merge_by(&mut a, &[json!({"name": "komik"})], "name", false), 1);
    }
}
