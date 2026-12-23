//! FAZ S1 · Atomik yazma ve yedekli okuma.
//!
//! Yazma: `<ad>.tmp`'ye yaz → `sync_all` → yedekleri döndür (`.bak1`→`.bak2`→`.bak3`, mevcut dosya
//! `.bak1`'e kopyalanır) → `.tmp`'yi asıl dosyanın üzerine taşı (Windows'ta `MoveFileExW` +
//! `MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`). Yarıda kesilen yazma asıl dosyaya dokunmaz.
//!
//! Okuma: asıl dosya ayrıştırılamazsa `.bak1..3` denenir. Kurtarılırsa bozuk dosya
//! `<ad>.corrupt-<zaman>` olarak saklanır ve arayüze bildirim kuyruğa alınır. Hiçbiri okunamazsa
//! varsayılan (boş) değer döner ve dosya kilitlenir: kullanıcı onaylamadan boşla üzerine yazılmaz.

use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde::de::DeserializeOwned;
use serde::Serialize;

const BACKUPS: usize = 3;

/// Arayüze gösterilecek depolama bildirimi (`status` yoklamasıyla iletilir; açılışta olay kaybolmasın).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageNotice {
    pub file: String,
    /// "recovered" | "blocked"
    pub kind: String,
    pub message: String,
}

/// Aynı dosyaya iki iş parçacığı aynı `.tmp` üzerinden yazmasın; tüm atomik işlemler sıralanır.
static IO: Mutex<()> = Mutex::new(());
static BLOCKED: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);
static NOTICES: Mutex<Vec<StorageNotice>> = Mutex::new(Vec::new());

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn sibling(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(suffix);
    path.with_file_name(name)
}

fn backup(path: &Path, n: usize) -> PathBuf {
    sibling(path, &format!(".bak{n}"))
}

fn file_label(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

fn notify(path: &Path, kind: &str, message: String) {
    lock(&NOTICES).push(StorageNotice { file: path.to_string_lossy().to_string(), kind: kind.into(), message });
}

/// Arayüzün henüz almadığı bildirim var mı?
pub fn has_notices() -> bool {
    !lock(&NOTICES).is_empty()
}

/// Bekleyen bildirimleri alır (`storage-notice` olayını duyan arayüz boşaltır).
pub fn take_notices() -> Vec<StorageNotice> {
    std::mem::take(&mut *lock(&NOTICES))
}

/// Dosya okunamadığı için üzerine yazma kilitli mi?
pub fn is_blocked(path: &Path) -> bool {
    lock(&BLOCKED).as_ref().is_some_and(|set| set.contains(path))
}

/// Kullanıcı onayı: bozuk dosya `<ad>.corrupt-<zaman>` olarak kenara alınır, kilit kalkar.
/// Yalnızca gerçekten kilitli bir dosya için çalışır (arayüzden gelen yol güvenilmez).
pub fn allow_overwrite(file: &str) -> Result<(), String> {
    let _io = lock(&IO);
    let path = PathBuf::from(file);
    let mut blocked = lock(&BLOCKED);
    if !blocked.as_ref().is_some_and(|set| set.contains(&path)) {
        return Err("Bu dosya kilitli değil.".into());
    }
    if path.exists() {
        fs::rename(&path, corrupt_name(&path)).map_err(|e| format!("Bozuk dosya kenara alınamadı: {e}"))?;
    }
    if let Some(set) = blocked.as_mut() {
        set.remove(&path);
    }
    Ok(())
}

fn corrupt_name(path: &Path) -> PathBuf {
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S-%3f");
    sibling(path, &format!(".corrupt-{stamp}"))
}

/// JSON'u atomik yazar ve son 3 sürümü yedekler. Dosya kilitliyse yazmaz, hata döner.
pub fn write_json<T: Serialize + ?Sized>(path: &Path, value: &T) -> Result<(), String> {
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    write_atomic(path, text.as_bytes(), true)
}

/// Yedek döndürmeden atomik yazma (kullanıcının seçtiği dışa aktarma dosyaları için).
pub fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    write_atomic(path, bytes, false)
}

/// Dosyanın `.bak1..3` yedeklerini siler: içinde artık diskte durmaması gereken veri (düz sırlar) varsa.
pub fn drop_backups(path: &Path) {
    let _io = lock(&IO);
    for n in 1..=BACKUPS {
        let _ = fs::remove_file(backup(path, n));
    }
}

fn write_atomic(path: &Path, bytes: &[u8], keep_backups: bool) -> Result<(), String> {
    let _io = lock(&IO);
    if is_blocked(path) {
        return Err(format!("{} okunamadığı için üzerine yazılmadı (onay bekleniyor).", file_label(path)));
    }
    if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = sibling(path, ".tmp");
    let written = (|| {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()
    })();
    if let Err(e) = written {
        let _ = fs::remove_file(&tmp);
        return Err(format!("{} yazılamadı: {e}", file_label(path)));
    }
    if keep_backups && path.exists() {
        for n in (1..BACKUPS).rev() {
            let from = backup(path, n);
            if from.exists() {
                let _ = fs::rename(&from, backup(path, n + 1));
            }
        }
        if let Err(e) = fs::copy(path, backup(path, 1)) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("{} yedeklenemedi: {e}", file_label(path)));
        }
    }
    replace(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("{} kaydedilemedi: {e}", file_label(path))
    })
}

#[cfg(windows)]
fn replace(from: &Path, to: &Path) -> std::io::Result<()> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH};
    unsafe {
        MoveFileExW(
            &HSTRING::from(from.as_os_str()),
            &HSTRING::from(to.as_os_str()),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    }
    .map_err(std::io::Error::other)
}

#[cfg(not(windows))]
fn replace(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::rename(from, to)
}

fn parse<T: DeserializeOwned>(path: &Path) -> Option<T> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

/// JSON okur; bozuksa yedeklerden kurtarır. Hiçbiri okunamazsa varsayılan döner ve dosyayı kilitler.
/// Dosya ve yedeklerin hiçbiri yoksa (ilk açılış) varsayılan döner, kilit konmaz.
pub fn read_json_or_recover<T: DeserializeOwned + Default>(path: &Path) -> T {
    let _io = lock(&IO);
    if let Some(value) = parse(path) {
        return value;
    }
    let exists = path.exists();
    for n in 1..=BACKUPS {
        let bak = backup(path, n);
        let Some(value) = parse::<T>(&bak) else { continue };
        let kept = if exists {
            let corrupt = corrupt_name(path);
            if fs::rename(path, &corrupt).is_err() {
                // Bozuk dosya kenara alınamadıysa üzerine yazılmasın.
                break;
            }
            format!(" Bozuk dosya {} olarak saklandı.", file_label(&corrupt))
        } else {
            String::new()
        };
        let _ = fs::copy(&bak, path);
        notify(
            path,
            "recovered",
            format!("{} okunamadı; yedekten ({}) geri yüklendi.{kept}", file_label(path), file_label(&bak)),
        );
        return value;
    }
    let any_backup = (1..=BACKUPS).any(|n| backup(path, n).exists());
    if exists || any_backup {
        lock(&BLOCKED).get_or_insert_with(HashSet::new).insert(path.to_path_buf());
        notify(
            path,
            "blocked",
            format!(
                "{} ve yedekleri okunamadı. Boş liste gösteriliyor; dosya onayınız olmadan değiştirilmeyecek.",
                file_label(path)
            ),
        );
    }
    T::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("axt-fs-atomic-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn notices_for(path: &Path) -> Vec<StorageNotice> {
        let file = path.to_string_lossy().to_string();
        let mut all = lock(&NOTICES);
        let (mine, rest): (Vec<_>, Vec<_>) = all.drain(..).partition(|n| n.file == file);
        *all = rest;
        mine
    }

    fn corrupt_copies(dir: &Path) -> usize {
        fs::read_dir(dir).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().contains(".corrupt-")).count()
    }

    #[test]
    fn interrupted_write_keeps_old_list() {
        let dir = dir("interrupted");
        let path = dir.join("clips.json");
        write_json(&path, &vec!["a", "b"]).unwrap();
        // Süreç .tmp'yi yazarken "çöktü": yarım .tmp kaldı, asıl dosyaya dokunulmadı.
        fs::write(sibling(&path, ".tmp"), b"[\"a\", \"b\", \"yar").unwrap();
        let read: Vec<String> = read_json_or_recover(&path);
        assert_eq!(read, vec!["a", "b"]);
        assert!(notices_for(&path).is_empty());
        // Sonraki yazma artık .tmp'nin üzerine yazar ve başarılı olur.
        write_json(&path, &vec!["c"]).unwrap();
        assert_eq!(read_json_or_recover::<Vec<String>>(&path), vec!["c"]);
        assert!(!sibling(&path, ".tmp").exists());
    }

    #[test]
    fn corrupt_file_recovers_from_backup_and_notifies() {
        let dir = dir("recover");
        let path = dir.join("clips.json");
        write_json(&path, &vec!["v1"]).unwrap();
        write_json(&path, &vec!["v2"]).unwrap(); // .bak1 = v1
        fs::write(&path, b"{bozuk").unwrap();
        let read: Vec<String> = read_json_or_recover(&path);
        assert_eq!(read, vec!["v1"]);
        let notes = notices_for(&path);
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].kind, "recovered");
        assert_eq!(corrupt_copies(&dir), 1, "bozuk dosya saklanmalı");
        // Asıl dosya yedekten geri yüklendi.
        assert_eq!(parse::<Vec<String>>(&path).unwrap(), vec!["v1"]);
        assert!(!is_blocked(&path));
    }

    #[test]
    fn all_backups_corrupt_returns_empty_and_never_overwrites() {
        let dir = dir("blocked");
        let path = dir.join("clips.json");
        fs::write(&path, b"{bozuk").unwrap();
        for n in 1..=BACKUPS {
            fs::write(backup(&path, n), b"[bozuk").unwrap();
        }
        let read: Vec<String> = read_json_or_recover(&path);
        assert!(read.is_empty());
        assert!(is_blocked(&path));
        assert_eq!(notices_for(&path)[0].kind, "blocked");
        assert!(write_json(&path, &Vec::<String>::new()).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"{bozuk", "dosya değişmemeli");
        // Kullanıcı onaylayınca bozuk dosya saklanır, yazma serbest kalır.
        allow_overwrite(&path.to_string_lossy()).unwrap();
        assert_eq!(corrupt_copies(&dir), 1);
        write_json(&path, &vec!["yeni"]).unwrap();
        assert_eq!(read_json_or_recover::<Vec<String>>(&path), vec!["yeni"]);
    }

    #[test]
    fn missing_file_is_fresh_start_not_blocked() {
        let dir = dir("fresh");
        let path = dir.join("matches.json");
        let read: Vec<String> = read_json_or_recover(&path);
        assert!(read.is_empty());
        assert!(!is_blocked(&path));
        assert!(notices_for(&path).is_empty());
        assert!(allow_overwrite(&path.to_string_lossy()).is_err(), "kilitli olmayan dosya için onay reddedilir");
    }

    #[test]
    fn keeps_last_three_versions() {
        let dir = dir("rotate");
        let path = dir.join("ignored.json");
        for v in 1..=5 {
            write_json(&path, &vec![v]).unwrap();
        }
        assert_eq!(parse::<Vec<u32>>(&path).unwrap(), vec![5]);
        assert_eq!(parse::<Vec<u32>>(&backup(&path, 1)).unwrap(), vec![4]);
        assert_eq!(parse::<Vec<u32>>(&backup(&path, 2)).unwrap(), vec![3]);
        assert_eq!(parse::<Vec<u32>>(&backup(&path, 3)).unwrap(), vec![2]);
        assert!(!backup(&path, 4).exists());
    }

    #[test]
    fn drop_backups_removes_old_versions_and_keeps_the_file() {
        let dir = dir("drop");
        let path = dir.join("settings.json");
        for v in 1..=4 {
            write_json(&path, &vec![v]).unwrap();
        }
        drop_backups(&path);
        assert_eq!(parse::<Vec<u32>>(&path).unwrap(), vec![4]);
        assert!((1..=BACKUPS).all(|n| !backup(&path, n).exists()));
    }
}
