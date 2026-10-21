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
            "albums": read_json(&root.join("albums.json")),
            "matches": matches,
            "ignored": load_ignored(&root),
            "projects": proj,
        })
    }

    pub fn backup_write(&self, path: &Path, projects: bool) -> Result<serde_json::Value, String> {
        let bundle = self.backup_bundle(projects);
        let text = serde_json::to_string(&bundle).map_err(|e| e.to_string())?;
        fs::write(path, &text).map_err(|e| e.to_string())?;
        Ok(json!({
            "path": path.to_string_lossy(),
            "bytes": text.len(),
            "clips": bundle["clips"].as_array().map_or(0, |a| a.len()),
            "projects": bundle["projects"].as_object().map_or(0, |o| o.len()),
        }))
    }

    /// Yedeği birleştirerek geri yükler. `with_settings`: ayarlar da alınır (kayıt klasörü bu bilgisayardaki kalır).
    pub fn backup_restore(&self, path: &Path, with_settings: bool) -> Result<Value, String> {
        let bundle = read_json(path);
        if bundle.get("app").and_then(|a| a.as_str()) != Some("AxT Capture") {
            return Err("Bu dosya bir AxT Capture yedeği değil.".into());
        }
        let root = self.output_root();
        // Kütüphane kayıtları
        let incoming: Vec<Clip> = serde_json::from_value(bundle["clips"].clone()).unwrap_or_default();
        let added_clips = {
            let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            let mut n = 0;
            for c in incoming {
                if c.id.is_empty() || clips.iter().any(|x| x.id == c.id || x.path.eq_ignore_ascii_case(&c.path)) {
                    continue;
                }
                clips.push(c);
                n += 1;
            }
            clips.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            save_clips(&root, &clips);
            n
        };
        // Albümler
        let mut albums = read_json(&root.join("albums.json")).as_array().cloned().unwrap_or_default();
        let added_albums = merge_by(&mut albums, bundle["albums"].as_array().map(|a| a.as_slice()).unwrap_or(&[]), "name", true);
        if added_albums > 0 {
            let _ = super::store::write_atomic(&root.join("albums.json"), &serde_json::to_string_pretty(&albums).unwrap_or_default());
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
                if !target.exists() && fs::write(&target, serde_json::to_string_pretty(value).unwrap_or_default()).is_ok() {
                    added_projects += 1;
                }
            }
        }
        // Ayarlar
        let mut settings_restored = false;
        if with_settings {
            if let Ok(mut next) = serde_json::from_value::<UserSettings>(bundle["settings"].clone()) {
                next.output_dir = self.settings.lock().unwrap_or_else(|e| e.into_inner()).output_dir.clone();
                self.save_settings(next)?;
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
