//! FAZ M4 · Son Silinenler: elle silinen klipler `trash/` klasöründe N gün (varsayılan 3) bekler.
//! Geri yüklenebilir (geri gelen klip favori olur) ya da kalıcı silinebilir; depolama sınırına sayılmaz.
//! Süresi dolan kayıt, ayar açıksa Geri Dönüşüm Kutusu'na gider.

use super::*;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct TrashEntry {
    pub clip: Clip,
    pub deleted_at: String,
    /// Çöp klasöründeki video ve küçük resim
    pub file: String,
    pub thumb: String,
    pub bytes: u64,
}

fn trash_dir(root: &Path) -> PathBuf {
    root.join("trash")
}

fn trash_file(root: &Path) -> PathBuf {
    root.join("trash.json")
}

pub(super) fn load_trash(root: &Path) -> Vec<TrashEntry> {
    fs::read_to_string(trash_file(root)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save_trash(root: &Path, list: &[TrashEntry]) {
    if let Ok(text) = serde_json::to_string_pretty(list) {
        let _ = super::store::write_atomic(&trash_file(root), &text);
    }
}

/// Aynı adlı dosya varsa "-1", "-2" … ekler.
fn free_name(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let p = Path::new(name);
    let stem = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "dosya".into());
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (1..).map(|i| dir.join(format!("{stem}-{i}{ext}"))).find(|c| !c.exists()).unwrap()
}

/// Taşı; farklı diskteyse kopyala + sil.
fn move_file(from: &Path, to: &Path) -> bool {
    if fs::rename(from, to).is_ok() {
        return true;
    }
    if fs::copy(from, to).is_ok() {
        let _ = fs::remove_file(from);
        return true;
    }
    false
}

/// Süresi dolan girdiler (silinme zamanı + gün sınırı < şimdi).
pub fn expired(list: &[TrashEntry], days: u32, now: chrono::DateTime<chrono::FixedOffset>) -> Vec<usize> {
    list.iter()
        .enumerate()
        .filter(|(_, e)| {
            chrono::DateTime::parse_from_rfc3339(&e.deleted_at)
                .map(|t| now.signed_duration_since(t).num_seconds() > days as i64 * 86_400)
                .unwrap_or(true)
        })
        .map(|(i, _)| i)
        .collect()
}

impl Engine {
    /// Klibi çöpe taşır; dosya taşınamazsa (yoksa) false döner ve klip normal yoldan silinir.
    pub(super) fn move_to_trash(&self, clip: &Clip) -> bool {
        let root = self.output_root();
        let dir = trash_dir(&root);
        if fs::create_dir_all(&dir).is_err() {
            return false;
        }
        let src = PathBuf::from(&clip.path);
        let Some(name) = src.file_name().map(|n| n.to_string_lossy().to_string()) else { return false };
        if !src.exists() {
            return false;
        }
        let bytes = fs::metadata(&src).map(|m| m.len()).unwrap_or(0);
        let target = free_name(&dir, &name);
        if !move_file(&src, &target) {
            return false;
        }
        let mut thumb = String::new();
        if clip.kind != "screenshot" && !clip.thumbnail_path.is_empty() && clip.thumbnail_path != clip.path {
            let t = PathBuf::from(&clip.thumbnail_path);
            if let Some(tn) = t.file_name() {
                let tt = free_name(&dir, &tn.to_string_lossy());
                if move_file(&t, &tt) {
                    thumb = tt.to_string_lossy().to_string();
                }
            }
        }
        let _ = fs::remove_file(src.with_extension("reel.jpg"));
        let mut list = load_trash(&root);
        list.insert(
            0,
            TrashEntry { clip: clip.clone(), deleted_at: Local::now().to_rfc3339(), file: target.to_string_lossy().to_string(), thumb, bytes },
        );
        save_trash(&root, &list);
        true
    }

    pub fn trash_list(&self) -> Vec<TrashEntry> {
        load_trash(&self.output_root())
    }

    /// Geri yükler (klip favori olarak döner). Geri yüklenen klip sayısını döner.
    pub fn trash_restore(&self, ids: &[String]) -> Result<Vec<Clip>, String> {
        let root = self.output_root();
        let mut list = load_trash(&root);
        let mut restored = Vec::new();
        let mut keep = Vec::new();
        for entry in list.drain(..) {
            if !ids.contains(&entry.clip.id) {
                keep.push(entry);
                continue;
            }
            let original = PathBuf::from(&entry.clip.path);
            let dir = original.parent().filter(|d| d.exists()).map(Path::to_path_buf).unwrap_or_else(|| root.join("clips"));
            let _ = fs::create_dir_all(&dir);
            let name = original.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| format!("{}.mp4", entry.clip.id));
            let target = free_name(&dir, &name);
            if !move_file(Path::new(&entry.file), &target) {
                keep.push(entry);
                continue;
            }
            let mut clip = entry.clip.clone();
            clip.path = target.to_string_lossy().to_string();
            if !entry.thumb.is_empty() {
                let t = target.with_extension("jpg");
                if move_file(Path::new(&entry.thumb), &t) {
                    clip.thumbnail_path = t.to_string_lossy().to_string();
                }
            } else if clip.kind == "screenshot" {
                clip.thumbnail_path = clip.path.clone();
            }
            clip.favorite = true; // Outplayed gibi: geri yüklenen klip otomatik temizlikten korunur
            restored.push(clip);
        }
        save_trash(&root, &keep);
        if !restored.is_empty() {
            let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            for c in &restored {
                clips.retain(|x| x.id != c.id);
                clips.insert(0, c.clone());
            }
            clips.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            save_clips(&root, &clips);
        }
        Ok(restored)
    }

    /// Kalıcı siler (ids boşsa tümü). Silinen bayt sayısını döner.
    pub fn trash_purge(&self, ids: &[String]) -> u64 {
        let root = self.output_root();
        let recycle = self.settings.lock().unwrap_or_else(|e| e.into_inner()).use_recycle_bin;
        let list = load_trash(&root);
        let (gone, keep): (Vec<_>, Vec<_>) = list.into_iter().partition(|e| ids.is_empty() || ids.contains(&e.clip.id));
        let mut freed = 0;
        for e in gone {
            freed += e.bytes;
            self.drop_share(&e.clip);
            if recycle {
                send_to_recycle_bin(&e.file);
            } else {
                let _ = fs::remove_file(&e.file);
            }
            if !e.thumb.is_empty() {
                let _ = fs::remove_file(&e.thumb);
            }
        }
        save_trash(&root, &keep);
        freed
    }

    /// Süresi dolanları temizler (arka plan döngüsünden dakikada bir).
    pub fn trash_expire(&self) -> usize {
        let root = self.output_root();
        let days = self.settings.lock().unwrap_or_else(|e| e.into_inner()).trash_days;
        let list = load_trash(&root);
        if list.is_empty() {
            return 0;
        }
        let ids: Vec<String> = expired(&list, days, chrono::DateTime::<chrono::FixedOffset>::from(Local::now())).into_iter().map(|i| list[i].clip.id.clone()).collect();
        if !ids.is_empty() {
            self.trash_purge(&ids);
        }
        ids.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trash_expiry() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-10-11T12:00:00+03:00").unwrap();
        let e = |at: &str| TrashEntry { deleted_at: at.into(), ..Default::default() };
        let list = vec![e("2026-10-10T12:00:00+03:00"), e("2026-10-07T11:00:00+03:00"), e("bozuk")];
        assert_eq!(expired(&list, 3, now), vec![1, 2]);
        assert_eq!(expired(&list, 0, now), vec![0, 1, 2]);
    }

    #[test]
    fn free_name_adds_suffix() {
        let dir = std::env::temp_dir().join(format!("axt-test-trash-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        fs::write(dir.join("a.mp4"), b"x").unwrap();
        assert_eq!(free_name(&dir, "a.mp4"), dir.join("a-1.mp4"));
        assert_eq!(free_name(&dir, "b.mp4"), dir.join("b.mp4"));
        let _ = fs::remove_dir_all(&dir);
    }
}
