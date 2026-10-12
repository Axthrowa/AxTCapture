//! FAZ M11 · Diskte taşınan / yeniden adlandırılan dosyaları kütüphaneye yeniden bağlama.
//! Eşleşme sırası: parmak izi (boyut + baş/son 1 MB SHA-256) → aynı boyut + aynı ad → aynı boyut + uzantı (tek aday).

use super::*;
use sha2::{Digest, Sha256};
use std::io::{Read, Seek, SeekFrom};

const PART: u64 = 1024 * 1024;
const MEDIA: [&str; 9] = ["mp4", "mkv", "mov", "webm", "avi", "m4v", "png", "jpg", "jpeg"];

pub fn fingerprint(path: &Path) -> Option<String> {
    let mut f = fs::File::open(path).ok()?;
    let size = f.metadata().ok()?.len();
    if size == 0 {
        return None;
    }
    let mut h = Sha256::new();
    h.update(size.to_le_bytes());
    let mut buf = vec![0u8; PART.min(size) as usize];
    f.read_exact(&mut buf).ok()?;
    h.update(&buf);
    if size > PART {
        let start = size.saturating_sub(PART).max(PART.min(size));
        f.seek(SeekFrom::Start(start)).ok()?;
        let mut tail = Vec::new();
        f.take(PART).read_to_end(&mut tail).ok()?;
        h.update(&tail);
    }
    Some(hex::encode(&h.finalize()[..16]))
}

/// Klasördeki medya dosyaları (alt klasörler dahil, en çok 6 seviye): (yol, boyut).
fn scan(dir: &Path) -> Vec<(PathBuf, u64)> {
    let mut out = Vec::new();
    let mut stack = vec![(dir.to_path_buf(), 0)];
    while let Some((d, depth)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&d) else { continue };
        for e in entries.flatten() {
            let p = e.path();
            let Ok(meta) = e.metadata() else { continue };
            if meta.is_dir() {
                if depth < 6 {
                    stack.push((p, depth + 1));
                }
            } else if p.extension().and_then(|x| x.to_str()).is_some_and(|x| MEDIA.contains(&x.to_ascii_lowercase().as_str())) {
                out.push((p, meta.len()));
            }
        }
    }
    out
}

fn ext_of(p: &Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// Kayıp klip için en iyi aday (parmak izi hesaplayıcı dışarıdan verilir; testte sahte).
pub fn best_match<'a>(clip: &Clip, candidates: &'a [(PathBuf, u64)], fp: &dyn Fn(&Path) -> Option<String>) -> Option<&'a PathBuf> {
    let old = Path::new(&clip.path);
    let name = old.file_name().map(|n| n.to_string_lossy().to_lowercase());
    let same_size: Vec<&(PathBuf, u64)> = candidates.iter().filter(|(_, s)| clip.size_bytes > 0 && *s == clip.size_bytes).collect();
    if !clip.fingerprint.is_empty() {
        if let Some((p, _)) = same_size.iter().find(|(p, _)| fp(p).as_deref() == Some(clip.fingerprint.as_str())) {
            return Some(p);
        }
        // Parmak izi varsa ama tutmuyorsa dosya değişmiştir; yalnızca ad + boyut kabul edilir.
    }
    if let Some((p, _)) = same_size.iter().find(|(p, _)| p.file_name().map(|n| n.to_string_lossy().to_lowercase()) == name) {
        return Some(p);
    }
    if clip.fingerprint.is_empty() {
        let same_ext: Vec<_> = same_size.iter().filter(|(p, _)| ext_of(p) == ext_of(old)).collect();
        if same_ext.len() == 1 {
            return Some(&same_ext[0].0);
        }
    }
    // Ad aynı, boyut bilinmiyorsa (eski kayıt)
    if clip.size_bytes == 0 {
        return candidates.iter().find(|(p, _)| p.file_name().map(|n| n.to_string_lossy().to_lowercase()) == name).map(|(p, _)| p);
    }
    None
}

impl Engine {
    /// Kayıp kliplerin dosyalarını `folder` altında arar ve yolları günceller. (bulunan, hâlâ kayıp)
    pub fn relink_missing(&self, folder: &str) -> Result<(usize, usize), String> {
        let dir = PathBuf::from(folder);
        if !dir.is_dir() {
            return Err("Klasör bulunamadı.".into());
        }
        let candidates = scan(&dir);
        let root = self.output_root();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        let mut used: Vec<PathBuf> = clips.iter().map(|c| PathBuf::from(&c.path)).collect();
        let (mut found, mut missing) = (0, 0);
        for clip in clips.iter_mut().filter(|c| !Path::new(&c.path).exists()) {
            let pool: Vec<(PathBuf, u64)> = candidates.iter().filter(|(p, _)| !used.contains(p)).cloned().collect();
            match best_match(clip, &pool, &|p| fingerprint(p)) {
                Some(p) => {
                    let p = p.clone();
                    let thumb_old = PathBuf::from(&clip.thumbnail_path);
                    clip.path = p.to_string_lossy().to_string();
                    if clip.kind == "screenshot" {
                        clip.thumbnail_path = clip.path.clone();
                    } else if !thumb_old.exists() {
                        let t = p.with_extension("jpg");
                        clip.thumbnail_path = if t.exists() { t.to_string_lossy().to_string() } else { String::new() };
                    }
                    if clip.fingerprint.is_empty() {
                        clip.fingerprint = fingerprint(&p).unwrap_or_default();
                    }
                    used.push(p);
                    found += 1;
                }
                None => missing += 1,
            }
        }
        save_clips(&root, &clips);
        drop(clips);
        // Küçük resmi olmayanlara yeniden üret
        let todo: Vec<(String, String)> = self.clips.lock().unwrap_or_else(|e| e.into_inner()).iter().filter(|c| c.thumbnail_path.is_empty() && c.kind != "screenshot" && Path::new(&c.path).exists()).map(|c| (c.id.clone(), c.path.clone())).collect();
        for (id, path) in todo.into_iter().take(50) {
            if let Some(t) = capture::thumbnail(Path::new(&path)) {
                let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(c) = clips.iter_mut().find(|c| c.id == id) {
                    c.thumbnail_path = t.to_string_lossy().to_string();
                }
            }
        }
        save_clips(&root, &self.clips.lock().unwrap_or_else(|e| e.into_inner()));
        Ok((found, missing))
    }

    /// Eski kayıtlara parmak izi ekler (arka plan döngüsünden, dakikada birkaç dosya).
    pub fn fingerprint_backlog(&self, limit: usize) -> usize {
        let todo: Vec<(String, String)> = self
            .clips
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|c| c.fingerprint.is_empty() && !c.external && Path::new(&c.path).exists())
            .take(limit)
            .map(|c| (c.id.clone(), c.path.clone()))
            .collect();
        if todo.is_empty() {
            return 0;
        }
        let done: Vec<(String, String)> = todo.into_iter().filter_map(|(id, p)| fingerprint(Path::new(&p)).map(|f| (id, f))).collect();
        let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
        for (id, f) in &done {
            if let Some(c) = clips.iter_mut().find(|c| &c.id == id) {
                c.fingerprint = f.clone();
            }
        }
        save_clips(&self.output_root(), &clips);
        done.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clip(path: &str, size: u64, fp: &str) -> Clip {
        Clip { path: path.into(), size_bytes: size, fingerprint: fp.into(), ..Default::default() }
    }

    #[test]
    fn relink_prefers_fingerprint_then_name() {
        let c = vec![(PathBuf::from("D:/x/yeni ad.mp4"), 100), (PathBuf::from("D:/y/abc.mp4"), 100), (PathBuf::from("D:/z/abc.mp4"), 5)];
        let fp = |p: &Path| Some(if p.ends_with("yeni ad.mp4") { "F1".to_string() } else { "F2".to_string() });
        // parmak izi tutan: yeniden adlandırılmış dosya
        assert_eq!(best_match(&clip("C:/k/abc.mp4", 100, "F1"), &c, &fp), Some(&c[0].0));
        // parmak izi yok: aynı ad + aynı boyut
        assert_eq!(best_match(&clip("C:/k/abc.mp4", 100, ""), &c, &fp), Some(&c[1].0));
        // parmak izi tutmuyor, ad da yok
        assert_eq!(best_match(&clip("C:/k/qq.mp4", 100, "F9"), &c, &fp), None);
        // boyut bilinmiyor: ada göre
        assert_eq!(best_match(&clip("C:/k/abc.mp4", 0, ""), &c, &fp), Some(&c[1].0));
    }

    #[test]
    fn fingerprint_changes_with_content() {
        let dir = std::env::temp_dir().join(format!("axt-test-fp-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let a = dir.join("a.bin");
        fs::write(&a, vec![1u8; 3 * 1024 * 1024]).unwrap();
        let f1 = fingerprint(&a).unwrap();
        let b = dir.join("b.bin");
        fs::write(&b, vec![1u8; 3 * 1024 * 1024]).unwrap();
        assert_eq!(fingerprint(&b).unwrap(), f1, "aynı içerik aynı iz");
        let mut data = vec![1u8; 3 * 1024 * 1024];
        *data.last_mut().unwrap() = 2;
        fs::write(&b, data).unwrap();
        assert_ne!(fingerprint(&b).unwrap(), f1);
        let _ = fs::remove_dir_all(&dir);
    }
}
