//! FAZ K9 · "Yer aç" penceresi: depolama analizi ve editör dosyalarını temizleme.
//! Klipler bu pencereden silinmez; yalnızca yeniden üretilebilen editör önbelleği, yarım kalan
//! dışa aktarma klasörleri ve (istenirse) taslaklar temizlenir.

use super::Engine;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Klasörün toplam boyutu (alt klasörler dahil, kısayollar izlenmez).
pub fn dir_size(path: &Path) -> u64 {
    let mut total = 0u64;
    let mut stack = vec![(path.to_path_buf(), 0u32)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                if depth < 12 {
                    stack.push((entry.path(), depth + 1));
                }
            } else {
                total += meta.len();
            }
        }
    }
    total
}

fn file_size(path: &str) -> u64 {
    if path.is_empty() {
        return 0;
    }
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

/// Klasörün içini siler (klasörün kendisi kalır); `keep` true dönen girdilere dokunulmaz.
/// Silinen bayt sayısını döner; kullanımda olan dosyalar sessizce atlanır.
pub fn purge_dir(dir: &Path, keep: &dyn Fn(&Path, &fs::Metadata) -> bool) -> u64 {
    let mut freed = 0u64;
    let Ok(entries) = fs::read_dir(dir) else { return 0 };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if keep(&path, &meta) || meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            let size = dir_size(&path);
            if fs::remove_dir_all(&path).is_ok() {
                freed += size;
            } else {
                // Bir kısmı kullanımdaysa kalanları tek tek sil.
                freed += purge_dir(&path, keep);
                let _ = fs::remove_dir(&path);
            }
        } else if fs::remove_file(&path).is_ok() {
            freed += meta.len();
        }
    }
    freed
}

/// Son değişikliği `age` süresinden yeni mi? (sürmekte olan dışa aktarmaya dokunmamak için)
pub fn is_recent(meta: &fs::Metadata, age: Duration) -> bool {
    meta.modified()
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .map_or(true, |d| d < age)
}

impl Engine {
    fn editor_parts(&self) -> (PathBuf, PathBuf, PathBuf, PathBuf, PathBuf) {
        let e = self.editor_root();
        (e.join("cache"), e.join("render"), e.join("projects"), e.join("assets"), e.join("whisper"))
    }

    /// Depolama analizi: klipler, editör dosyaları, ek dosyalar, disk boş alanı.
    pub fn storage_analysis(&self) -> serde_json::Value {
        let settings = self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let root = self.output_root();
        let clips = self.clips.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let (mut clip_bytes, mut session_bytes, mut shot_bytes, mut thumb_bytes) = (0u64, 0u64, 0u64, 0u64);
        for c in clips.iter() {
            let thumb = if c.thumbnail_path != c.path { file_size(&c.thumbnail_path) } else { 0 };
            thumb_bytes += thumb;
            if c.external {
                continue; // harici klasördeki videolar bizim diskimizi kullanmaz sayılır
            }
            let size = file_size(&c.path);
            match c.kind.as_str() {
                "session" => session_bytes += size,
                "screenshot" => shot_bytes += size,
                _ => clip_bytes += size,
            }
        }
        let (cache, render, projects, assets, whisper) = self.editor_parts();
        let cache_bytes = dir_size(&cache);
        let render_bytes = dir_size(&render);
        let draft_bytes = dir_size(&projects);
        let packs_bytes = dir_size(&assets.join("packs"));
        let imported_bytes = dir_size(&assets).saturating_sub(packs_bytes);
        let whisper_bytes = dir_size(&whisper);
        let buffer_bytes = dir_size(&root.join("buffer"));
        let trash_bytes = dir_size(&root.join("trash"));
        let temp_bytes = fs::read_dir(std::env::temp_dir())
            .map(|d| d.flatten().filter(|e| e.file_name().to_string_lossy().starts_with("axt-")).map(|e| if e.path().is_dir() { dir_size(&e.path()) } else { e.metadata().map(|m| m.len()).unwrap_or(0) }).sum())
            .unwrap_or(0u64);
        let limit = if settings.cleanup_enabled { settings.cleanup_gb as u64 * 1024 * 1024 * 1024 } else { 0 };
        let free = crate::devices::free_bytes(&root).unwrap_or(0);
        let drive: String = root
            .components()
            .next()
            .map(|c| c.as_os_str().to_string_lossy().trim_end_matches(['\\', '/']).to_string())
            .unwrap_or_default();
        let clips_total = clip_bytes + session_bytes + shot_bytes;
        let editor_total = cache_bytes + render_bytes + draft_bytes + imported_bytes;
        let extra_total = thumb_bytes + buffer_bytes + whisper_bytes + packs_bytes + temp_bytes + trash_bytes;
        serde_json::json!({
            "drive": drive,
            "freeBytes": free,
            "limitBytes": limit,
            "usedBytes": clips_total + editor_total + extra_total,
            "clips": { "total": clips_total, "clips": clip_bytes, "sessions": session_bytes, "shots": shot_bytes, "count": clips.len() },
            "editor": { "total": editor_total, "cache": cache_bytes, "render": render_bytes, "drafts": draft_bytes, "imported": imported_bytes },
            "extra": { "total": extra_total, "thumbnails": thumb_bytes, "buffer": buffer_bytes, "whisper": whisper_bytes, "packs": packs_bytes, "temp": temp_bytes, "trash": trash_bytes },
            "purgeable": cache_bytes + render_bytes + temp_bytes,
            "purgeableDrafts": draft_bytes + imported_bytes,
        })
    }

    /// Editör önbelleği + yarım kalan dışa aktarmalar + geçici dosyalar; `drafts` ise taslaklar ve
    /// editöre içe aktarılan medya da (efekt paketleri kalır). Boşaltılan bayt sayısını döner.
    pub fn purge_editor_files(&self, drafts: bool) -> u64 {
        let (cache, render, projects, assets, _) = self.editor_parts();
        let mut freed = purge_dir(&cache, &|_, _| false);
        // Son 10 dakikada değişen dışa aktarma klasörü sürmekte olan bir işe ait olabilir.
        freed += purge_dir(&render, &|_, meta| is_recent(meta, Duration::from_secs(600)));
        if let Ok(entries) = fs::read_dir(std::env::temp_dir()) {
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                let Ok(meta) = e.metadata() else { continue };
                if !name.starts_with("axt-") || is_recent(&meta, Duration::from_secs(600)) {
                    continue;
                }
                let size = if meta.is_dir() { dir_size(&e.path()) } else { meta.len() };
                let ok = if meta.is_dir() { fs::remove_dir_all(e.path()).is_ok() } else { fs::remove_file(e.path()).is_ok() };
                if ok {
                    freed += size;
                }
            }
        }
        if drafts {
            freed += purge_dir(&projects, &|_, _| false);
            freed += purge_dir(&assets, &|p, _| p.file_name().is_some_and(|n| n == "packs"));
        }
        freed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn purge_keeps_recent_and_kept_entries() {
        let base = std::env::temp_dir().join(format!("axt-test-purge-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("a/b")).unwrap();
        fs::create_dir_all(base.join("packs")).unwrap();
        fs::write(base.join("a/b/x.bin"), vec![0u8; 1000]).unwrap();
        fs::write(base.join("y.bin"), vec![0u8; 24]).unwrap();
        fs::write(base.join("packs/p.bin"), vec![0u8; 7]).unwrap();
        assert_eq!(dir_size(&base), 1031);
        let freed = purge_dir(&base, &|p, _| p.file_name().is_some_and(|n| n == "packs"));
        assert_eq!(freed, 1024);
        assert_eq!(dir_size(&base), 7);
        // yeni dosyalar korunur
        fs::write(base.join("z.bin"), vec![0u8; 5]).unwrap();
        assert_eq!(purge_dir(&base, &|_, m| is_recent(m, Duration::from_secs(600))), 0);
        let _ = fs::remove_dir_all(&base);
    }
}
