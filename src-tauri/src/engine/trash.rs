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

/// trash.json okuma–yazma sırası: silme, geri yükleme ve temizlik farklı iş parçacıklarından gelir.
static TRASH: Mutex<()> = Mutex::new(());

fn trash_dir(root: &Path) -> PathBuf {
    root.join("trash")
}

fn trash_file(root: &Path) -> PathBuf {
    root.join("trash.json")
}

pub(super) fn load_trash(root: &Path) -> Vec<TrashEntry> {
    fs_atomic::read_json_or_recover(&trash_file(root))
}

fn save_trash(root: &Path, list: &[TrashEntry]) {
    let _ = fs_atomic::write_json(&trash_file(root), list);
}

/// Dosyası taşınan ya da silinen kayıtları düşürür. Liste yeniden okunur: bu sırada yeni klip silinmiş olabilir.
fn drop_entries(root: &Path, ids: &[String]) {
    let _trash = TRASH.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load_trash(root);
    list.retain(|e| !ids.contains(&e.clip.id));
    save_trash(root, &list);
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
        let _trash = TRASH.lock().unwrap_or_else(|e| e.into_inner());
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
        let mut restored = Vec::new();
        for entry in load_trash(&root) {
            if !ids.contains(&entry.clip.id) {
                continue;
            }
            let original = PathBuf::from(&entry.clip.path);
            let dir = original.parent().filter(|d| d.exists()).map(Path::to_path_buf).unwrap_or_else(|| root.join("clips"));
            let _ = fs::create_dir_all(&dir);
            let name = original.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| format!("{}.mp4", entry.clip.id));
            let target = free_name(&dir, &name);
            if !move_file(Path::new(&entry.file), &target) {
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
        if !restored.is_empty() {
            drop_entries(&root, &restored.iter().map(|c| c.id.clone()).collect::<Vec<_>>());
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
        let gone: Vec<TrashEntry> = load_trash(&root).into_iter().filter(|e| ids.is_empty() || ids.contains(&e.clip.id)).collect();
        let mut freed = 0;
        for e in &gone {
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
        drop_entries(&root, &gone.into_iter().map(|e| e.clip.id).collect::<Vec<_>>());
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

    fn engine_with(clips: usize) -> (PathBuf, Engine) {
        let root = std::env::temp_dir().join(format!("axt-trash-{}", new_id()));
        let engine = Engine::for_test(UserSettings {
            output_dir: root.to_string_lossy().to_string(),
            trash_days: 3,
            use_recycle_bin: false,
            ..Default::default()
        });
        for i in 0..clips {
            let path = root.join("clips").join(format!("{i}.mp4"));
            fs::write(&path, b"x").unwrap();
            engine.clips.lock().unwrap().push(Clip { id: i.to_string(), path: path.to_string_lossy().to_string(), ..Default::default() });
        }
        (root, engine)
    }

    /// Başka diske taşıma dakikalar sürebilir; o sırada kütüphane kilitli kalırsa pencere donar.
    #[test]
    fn library_stays_usable_while_a_clip_moves_to_trash() {
        let (root, engine) = engine_with(2);
        let hold = TRASH.lock().unwrap_or_else(|e| e.into_inner());
        thread::scope(|s| {
            let job = s.spawn(|| engine.delete_clip("0"));
            let moved = root.join("trash").join("0.mp4");
            let started = Instant::now();
            while !moved.exists() && started.elapsed() < Duration::from_secs(5) {
                thread::sleep(Duration::from_millis(5));
            }
            let free = engine.clips.try_lock().is_ok();
            drop(hold);
            job.join().unwrap().unwrap();
            assert!(free, "silme sürerken kütüphane kilitli");
        });
        assert_eq!(engine.trash_list().len(), 1);
        assert_eq!(load_clips(&root).iter().map(|c| c.id.clone()).collect::<Vec<_>>(), ["1"]);
        let _ = fs::remove_dir_all(&root);
    }

    /// Süresi dolanlar temizlenirken silinen klibin kaydı kaybolmamalı; yoksa dosya çöpte sahipsiz kalır.
    #[test]
    fn purge_keeps_entries_added_meanwhile() {
        let (root, engine) = engine_with(60);
        for i in 0..30 {
            engine.delete_clip(&i.to_string()).unwrap();
        }
        thread::scope(|s| {
            s.spawn(|| (0..30).for_each(|i| { engine.trash_purge(&[i.to_string()]); }));
            s.spawn(|| (30..60).for_each(|i| engine.delete_clip(&i.to_string()).unwrap()));
        });
        let mut left: Vec<usize> = engine.trash_list().iter().map(|e| e.clip.id.parse().unwrap()).collect();
        left.sort();
        assert_eq!(left, (30..60).collect::<Vec<_>>());
        let _ = fs::remove_dir_all(&root);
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
