//! FAZ J · Albümler. Üyelik klibin `albums` etiketinde durur (geriye uyumlu); sıra, kapak ve boş
//! albümler `albums.json` içinde tutulur. Albüm silinince klipler silinmez.

use super::store::save_clips;
use super::{clean_list, Engine};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AlbumMeta {
    pub name: String,
    pub cover_clip_id: String,
    /// Elle verilen sıra (klip kimlikleri); listede olmayan yeni klipler sona, en yeni önce eklenir
    pub order: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AlbumView {
    pub name: String,
    pub cover_clip_id: String,
    pub clip_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

fn albums_file(root: &Path) -> PathBuf {
    root.join("albums.json")
}

fn load(root: &Path) -> Vec<AlbumMeta> {
    super::fs_atomic::read_json_or_recover(&albums_file(root))
}

fn save(root: &Path, list: &[AlbumMeta]) -> Result<(), String> {
    super::fs_atomic::write_json(&albums_file(root), list)
}

fn now() -> String {
    chrono::Local::now().to_rfc3339()
}

/// Klip üyeliği (id, oluşturma zamanı, albüm adları) + meta → sıralı albüm görünümü.
pub fn merge_albums(meta: &[AlbumMeta], clips: &[(String, String, Vec<String>)]) -> Vec<AlbumView> {
    let mut names: Vec<String> = meta.iter().map(|m| m.name.clone()).collect();
    for (_, _, albums) in clips {
        for a in albums {
            if !names.iter().any(|n| n.eq_ignore_ascii_case(a)) {
                names.push(a.clone());
            }
        }
    }
    names
        .into_iter()
        .map(|name| {
            let m = meta.iter().find(|m| m.name.eq_ignore_ascii_case(&name)).cloned().unwrap_or_default();
            let mut members: Vec<&(String, String, Vec<String>)> = clips.iter().filter(|(_, _, a)| a.iter().any(|x| x.eq_ignore_ascii_case(&name))).collect();
            // en yeni önce, sonra elle verilen sıra öne alınır
            members.sort_by(|a, b| b.1.cmp(&a.1));
            let mut ids: Vec<String> = m.order.iter().filter(|id| members.iter().any(|c| &c.0 == *id)).cloned().collect();
            for c in members {
                if !ids.contains(&c.0) {
                    ids.push(c.0.clone());
                }
            }
            let cover = if !m.cover_clip_id.is_empty() && ids.contains(&m.cover_clip_id) { m.cover_clip_id.clone() } else { ids.first().cloned().unwrap_or_default() };
            AlbumView { name, cover_clip_id: cover, clip_ids: ids, created_at: m.created_at, updated_at: m.updated_at }
        })
        .collect()
}

pub fn rename_in(list: &[String], old: &str, new: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for a in list {
        let v = if a.eq_ignore_ascii_case(old) { new.to_string() } else { a.clone() };
        if !out.iter().any(|x| x.eq_ignore_ascii_case(&v)) {
            out.push(v);
        }
    }
    out
}

impl Engine {
    fn album_members(&self) -> Vec<(String, String, Vec<String>)> {
        self.clips.lock().unwrap_or_else(|e| e.into_inner()).iter().map(|c| (c.id.clone(), c.created_at.clone(), c.albums.clone())).collect()
    }

    pub fn albums_list(&self) -> Vec<AlbumView> {
        merge_albums(&load(&self.output_root()), &self.album_members())
    }

    pub fn album_create(&self, name: &str) -> Result<Vec<AlbumView>, String> {
        let name = clean_list(vec![name.to_string()], false).into_iter().next().ok_or("Albüm adı boş olamaz.")?;
        let root = self.output_root();
        let mut meta = load(&root);
        if !meta.iter().any(|m| m.name.eq_ignore_ascii_case(&name)) {
            meta.push(AlbumMeta { name, created_at: now(), updated_at: now(), ..Default::default() });
            save(&root, &meta)?;
        }
        Ok(self.albums_list())
    }

    /// Albüme ekle (add=true) ya da çıkar
    pub fn album_members_set(&self, name: &str, ids: &[String], add: bool) -> Result<Vec<AlbumView>, String> {
        let root = self.output_root();
        {
            let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            for c in clips.iter_mut().filter(|c| ids.contains(&c.id)) {
                if add {
                    if !c.albums.iter().any(|a| a.eq_ignore_ascii_case(name)) {
                        c.albums.push(name.to_string());
                    }
                } else {
                    c.albums.retain(|a| !a.eq_ignore_ascii_case(name));
                }
            }
            save_clips(&root, &clips);
        }
        let mut meta = load(&root);
        match meta.iter_mut().find(|m| m.name.eq_ignore_ascii_case(name)) {
            Some(m) => {
                m.updated_at = now();
                if !add {
                    m.order.retain(|id| !ids.contains(id));
                }
            }
            None => meta.push(AlbumMeta { name: name.to_string(), created_at: now(), updated_at: now(), ..Default::default() }),
        }
        save(&root, &meta)?;
        Ok(self.albums_list())
    }

    pub fn album_rename(&self, old: &str, new: &str) -> Result<Vec<AlbumView>, String> {
        let new = clean_list(vec![new.to_string()], false).into_iter().next().ok_or("Albüm adı boş olamaz.")?;
        let root = self.output_root();
        {
            let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            for c in clips.iter_mut() {
                if c.albums.iter().any(|a| a.eq_ignore_ascii_case(old)) {
                    c.albums = rename_in(&c.albums, old, &new);
                }
            }
            save_clips(&root, &clips);
        }
        let mut meta = load(&root);
        if let Some(m) = meta.iter_mut().find(|m| m.name.eq_ignore_ascii_case(old)) {
            m.name = new.clone();
            m.updated_at = now();
        } else {
            meta.push(AlbumMeta { name: new.clone(), created_at: now(), updated_at: now(), ..Default::default() });
        }
        // aynı ada sahip iki kayıt kalmasın
        let mut seen: Vec<String> = Vec::new();
        meta.retain(|m| {
            let k = m.name.to_lowercase();
            if seen.contains(&k) { false } else { seen.push(k); true }
        });
        save(&root, &meta)?;
        Ok(self.albums_list())
    }

    /// Albümü siler; klipler kalır, yalnızca etiket kaldırılır
    pub fn album_delete(&self, name: &str) -> Result<Vec<AlbumView>, String> {
        let root = self.output_root();
        {
            let mut clips = self.clips.lock().unwrap_or_else(|e| e.into_inner());
            for c in clips.iter_mut() {
                c.albums.retain(|a| !a.eq_ignore_ascii_case(name));
            }
            save_clips(&root, &clips);
        }
        let mut meta = load(&root);
        meta.retain(|m| !m.name.eq_ignore_ascii_case(name));
        save(&root, &meta)?;
        Ok(self.albums_list())
    }

    pub fn album_set(&self, name: &str, order: Option<Vec<String>>, cover: Option<String>) -> Result<Vec<AlbumView>, String> {
        let root = self.output_root();
        let mut meta = load(&root);
        let idx = match meta.iter().position(|m| m.name.eq_ignore_ascii_case(name)) {
            Some(i) => i,
            None => {
                meta.push(AlbumMeta { name: name.to_string(), created_at: now(), ..Default::default() });
                meta.len() - 1
            }
        };
        if let Some(o) = order {
            meta[idx].order = o;
        }
        if let Some(c) = cover {
            meta[idx].cover_clip_id = c;
        }
        meta[idx].updated_at = now();
        save(&root, &meta)?;
        Ok(self.albums_list())
    }

    /// Albümü klasöre kopyalar (sıralı ön ek: "01 - ...")
    pub fn album_export(&self, name: &str, folder: &str) -> Result<usize, String> {
        let view = self.albums_list().into_iter().find(|a| a.name.eq_ignore_ascii_case(name)).ok_or("Albüm bulunamadı.")?;
        let safe: String = view.name.chars().map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c }).collect();
        let dest = PathBuf::from(folder).join(safe.trim());
        fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        let clips = self.clips.lock().unwrap_or_else(|e| e.into_inner()).clone();
        crate::jobs::run("export", &format!("{} albümü kopyalanıyor", view.name), || {
            let mut copied = 0;
            for (i, id) in view.clip_ids.iter().enumerate() {
                crate::jobs::step(i, view.clip_ids.len())?;
                let Some(clip) = clips.iter().find(|c| &c.id == id) else { continue };
                let src = PathBuf::from(&clip.path);
                let ext = src.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_else(|| "mp4".into());
                let title: String = clip.title.chars().map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c }).collect();
                let target = dest.join(format!("{:02} - {}.{ext}", i + 1, title.trim()));
                if fs::copy(&src, &target).is_ok() {
                    copied += 1;
                }
            }
            Ok(copied)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(id: &str, at: &str, albums: &[&str]) -> (String, String, Vec<String>) {
        (id.into(), at.into(), albums.iter().map(|s| s.to_string()).collect())
    }

    #[test]
    fn albums_merge_order_cover_and_empty() {
        let clips = vec![c("a", "2026-10-01", &["Ace'ler"]), c("b", "2026-10-03", &["ace'ler", "Komik"]), c("c", "2026-10-02", &["Ace'ler"])];
        let meta = vec![
            AlbumMeta { name: "Ace'ler".into(), order: vec!["c".into()], cover_clip_id: "a".into(), ..Default::default() },
            AlbumMeta { name: "Boş".into(), ..Default::default() },
        ];
        let v = merge_albums(&meta, &clips);
        assert_eq!(v.len(), 3);
        assert_eq!(v[0].name, "Ace'ler");
        assert_eq!(v[0].clip_ids, vec!["c", "b", "a"]); // elle sıra önce, sonra en yeni
        assert_eq!(v[0].cover_clip_id, "a");
        assert_eq!(v[1].name, "Boş");
        assert!(v[1].clip_ids.is_empty());
        assert_eq!(v[2].name, "Komik");
        assert_eq!(v[2].cover_clip_id, "b");
    }

    #[test]
    fn rename_merges_duplicates() {
        let r = rename_in(&["Eski".into(), "Yeni".into(), "Diğer".into()], "eski", "Yeni");
        assert_eq!(r, vec!["Yeni", "Diğer"]);
    }
}
