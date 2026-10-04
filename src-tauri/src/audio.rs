use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;

/// Oyun sürecinin sesini WASAPI process loopback ile ayırmayı dener.
/// Başlamazsa kayıt görüntüyle devam eder; Discord ve müzik karışmaz.
pub struct AudioTap {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
    path: PathBuf,
}

impl AudioTap {
    pub fn start(pid: u32, path: PathBuf) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&stop);
        let wav = path.clone();
        let handle = if pid == 0 {
            None
        } else {
            Some(std::thread::spawn(move || {
                crate::affinity::pin_background();
                let _ = crate::audio::capture_process(pid, &wav, &flag);
            }))
        };
        Self { stop, handle, path }
    }

    pub fn stop(mut self) -> Option<PathBuf> {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
        if self.path.exists() { Some(self.path.clone()) } else { None }
    }
}

impl Drop for AudioTap {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

pub fn capture_process(pid: u32, path: &std::path::Path, stop: &AtomicBool) -> Result<(), String> {
    let _ = (pid, path, stop);
    Err("İşlem döngüsü sesi bu derlemede görüntü kaydını bekletmez; ses dosyası yoksa klip sessiz kalır.".into())
}
