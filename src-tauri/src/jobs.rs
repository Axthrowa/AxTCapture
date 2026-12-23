//! Uzun işler: arayüzdeki "İşler" listesi, ilerleme ve iptal.
//!
//! `run` işi listeye yazar ve bu iş parçacığının işi yapar. `tool.rs` çalışan ffmpeg'i, `upload`
//! giden dosyayı bu işe bağlar: ilerleme oradan gelir, iptalde ikisi de durur.

use std::cell::{Cell, RefCell};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const CANCELLED: &str = "İptal edildi";
/// Listede tutulan biten iş sayısı.
const KEEP: usize = 20;

#[derive(Clone, serde::Serialize)]
pub struct Row {
    pub id: u64,
    /// "export", "compress", "upload", "montage", "download", "subtitle"
    pub kind: String,
    pub title: String,
    pub detail: String,
    /// 0-1; ne kadar süreceği bilinmiyorsa yok.
    pub value: Option<f64>,
    /// "running", "done", "failed", "cancelled"
    pub state: &'static str,
}

struct Job {
    row: Mutex<Row>,
    cancelled: AtomicBool,
    /// Arayüzde yürüyen iş: sayfa kapanırsa bitirecek kimse kalmaz.
    ui: bool,
}

/// Bu iş parçacığının işi; `from`-`to` şu anki adımın, `share` tüm adımların payı.
#[derive(Clone)]
pub struct Part {
    job: Arc<Job>,
    share: (f64, f64),
    from: f64,
    to: f64,
}

static JOBS: Mutex<Vec<Arc<Job>>> = Mutex::new(Vec::new());
thread_local! {
    static CURRENT: RefCell<Option<Part>> = const { RefCell::new(None) };
    static EXPECT: Cell<f64> = const { Cell::new(0.0) };
}

fn open(kind: &str, title: &str, ui: bool) -> Arc<Job> {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let row = Row { id, kind: kind.into(), title: title.into(), detail: String::new(), value: None, state: "running" };
    let job = Arc::new(Job { row: Mutex::new(row), cancelled: AtomicBool::new(false), ui });
    let mut jobs = JOBS.lock().unwrap_or_else(|e| e.into_inner());
    jobs.push(job.clone());
    let mut extra = jobs.iter().filter(|j| !j.running()).count().saturating_sub(KEEP);
    jobs.retain(|j| j.running() || { let keep = extra == 0; extra = extra.saturating_sub(1); keep });
    drop(jobs);
    tell(true);
    job
}

fn find(id: u64) -> Option<Arc<Job>> {
    JOBS.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|j| j.with(|r| r.id) == id).cloned()
}

/// Listeyi arayüze yollar; ilerleme saniyede en fazla dört kez gider.
fn tell(now: bool) {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if now || last.is_none_or(|t| t.elapsed() > Duration::from_millis(250)) {
        *last = Some(Instant::now());
        crate::emit("jobs", list());
    }
}

impl Job {
    fn with<T>(&self, f: impl FnOnce(&mut Row) -> T) -> T {
        f(&mut self.row.lock().unwrap_or_else(|e| e.into_inner()))
    }

    fn running(&self) -> bool {
        self.with(|r| r.state == "running")
    }

    /// İptal edilen iş yine de tamamlandıysa "bitti" yazılır; hata iptalden geldiyse "iptal" kalır.
    fn finish(&self, error: Option<&str>) {
        let cancelled = self.cancelled.load(Ordering::Relaxed);
        self.with(|r| match error {
            None => (r.state, r.value, r.detail) = ("done", Some(1.0), String::new()),
            Some(_) if cancelled => (r.state, r.detail) = ("cancelled", String::new()),
            Some(e) => (r.state, r.detail) = ("failed", e.into()),
        });
        tell(true);
    }

    fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
        self.with(|r| if r.state == "running" { r.state = "cancelled" });
    }
}

impl Part {
    pub fn cancelled(&self) -> bool {
        self.job.cancelled.load(Ordering::Relaxed)
    }

    pub fn progress(&self, value: f64) {
        let value = self.from + (self.to - self.from) * value.clamp(0.0, 1.0);
        self.job.with(|r| r.value = Some(value));
        tell(false);
    }
}

/// Panikte de eski hâle döner: iş parçacıkları havuzdan gelir, yeniden kullanılır.
struct Entered(Option<Part>);

fn enter(mut part: Part) -> Entered {
    part.share = (part.from, part.to);
    EXPECT.set(0.0);
    Entered(CURRENT.replace(Some(part)))
}

impl Drop for Entered {
    fn drop(&mut self) {
        CURRENT.set(self.0.take());
    }
}

struct Closing(Arc<Job>, bool);

impl Drop for Closing {
    fn drop(&mut self) {
        if !self.1 {
            self.0.finish(Some("Beklenmeyen hata"));
        }
    }
}

/// `work`ü listede görünen bir iş olarak çalıştırır. Bir işin içindeyken çağrılırsa o işin parçası olur.
pub fn run<T>(kind: &str, title: &str, work: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    if let Some(part) = part() {
        let _entered = enter(part);
        return work();
    }
    let job = open(kind, title, false);
    let mut closing = Closing(job.clone(), false);
    let result = within(Some(job.with(|r| r.id)), 0.0, work);
    closing.1 = true;
    job.finish(result.as_ref().err().map(String::as_str));
    result
}

/// Açık bir işin `from`dan sonrasını burada yürütür (düzenleyicinin son adımı); işi kapatmaz.
pub fn within<T>(id: Option<u64>, from: f64, work: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let Some(job) = id.and_then(find) else { return work() };
    let _entered = enter(Part { job: job.clone(), share: (from, 1.0), from, to: 1.0 });
    let result = check().and_then(|_| work());
    if result.is_err() { check()? }
    result
}

/// Bu iş parçacığının işi.
pub fn part() -> Option<Part> {
    CURRENT.with_borrow(Clone::clone)
}

/// Süren işin kimliği; yoksa 0.
pub fn id() -> u64 {
    part().map_or(0, |p| p.job.with(|r| r.id))
}

/// İş iptal edildiyse hata döner; uzun adımların arasında çağrılır.
pub fn check() -> Result<(), String> {
    if part().is_some_and(|p| p.cancelled()) { Err(CANCELLED.into()) } else { Ok(()) }
}

pub fn progress(value: f64) {
    if let Some(p) = part() {
        p.progress(value);
    }
}

pub fn detail(text: &str) {
    if let Some(p) = part() {
        p.job.with(|r| r.detail = text.into());
        tell(true);
    }
}

/// `count` eşit adımdan `i`.sine (0'dan) geçer.
pub fn step(i: usize, count: usize) -> Result<(), String> {
    check()?;
    CURRENT.with_borrow_mut(|c| {
        if let Some(p) = c {
            let (from, width) = (p.share.0, (p.share.1 - p.share.0) / count.max(1) as f64);
            (p.from, p.to) = (from + width * i as f64, from + width * (i + 1) as f64);
        }
    });
    progress(0.0);
    Ok(())
}

/// Sıradaki ffmpeg'in üreteceği videonun süresi: ilerleme buna göre hesaplanır.
pub fn expect(seconds: f64) {
    EXPECT.set(seconds);
}

pub(crate) fn take_expected() -> f64 {
    EXPECT.replace(0.0)
}

/// Yüklenecek dosya ve boyutu. Dosya belleğe alınmaz, gönderilirken diskten okunur.
pub fn upload(path: &Path) -> std::io::Result<(Upload, u64)> {
    let file = std::fs::File::open(path)?;
    let total = file.metadata()?.len();
    Ok((Upload { file, sent: 0, total, part: part() }, total))
}

pub struct Upload {
    file: std::fs::File,
    sent: u64,
    total: u64,
    part: Option<Part>,
}

impl std::io::Read for Upload {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let n = std::io::Read::read(&mut self.file, buf)?;
        if let Some(part) = &self.part {
            if part.cancelled() {
                return Err(std::io::Error::other(CANCELLED));
            }
            self.sent += n as u64;
            part.progress(self.sent as f64 / self.total.max(1) as f64);
        }
        Ok(n)
    }
}

fn list() -> Vec<Row> {
    JOBS.lock().unwrap_or_else(|e| e.into_inner()).iter().map(|j| j.with(|r| r.clone())).collect()
}

/// İşi durdurur. Listede hemen "iptal" görünür; çalışan program ya da yükleme ardından kapanır.
pub fn cancel(id: u64) {
    if let Some(job) = find(id) {
        job.cancel();
        tell(true);
    }
}

#[tauri::command]
pub fn jobs_list() -> Vec<Row> {
    list()
}

#[tauri::command]
pub fn job_cancel(id: u64) {
    cancel(id);
}

/// Biten işleri listeden kaldırır.
#[tauri::command]
pub fn jobs_clear() {
    JOBS.lock().unwrap_or_else(|e| e.into_inner()).retain(|j| j.running());
    tell(true);
}

/// Arayüzde yürüyen iş. Aynı anda bir tane olur; açık kalan eskisinin sayfası kapanmıştır.
#[tauri::command]
pub fn job_open(kind: String, title: String) -> u64 {
    let left: Vec<_> = JOBS.lock().unwrap_or_else(|e| e.into_inner()).iter().filter(|j| j.ui && j.running()).cloned().collect();
    left.iter().for_each(|j| j.finish(Some("Yarıda kaldı")));
    open(&kind, &title, true).with(|r| r.id)
}

/// İş sürüyorsa true; iptal edildiyse arayüz durmalı.
#[tauri::command]
pub fn job_report(id: u64, value: f64, detail: String) -> bool {
    let Some(job) = find(id) else { return false };
    job.with(|r| (r.value, r.detail) = (Some(value.clamp(0.0, 1.0)), detail));
    tell(false);
    job.running()
}

#[tauri::command]
pub fn job_close(id: u64, error: Option<String>) {
    if let Some(job) = find(id) {
        job.finish(error.as_deref());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tool::{LONG, Tool};
    use std::io::Read;
    use std::process::Command;
    use std::time::{Duration, Instant};

    fn row(id: u64) -> Row {
        list().into_iter().find(|r| r.id == id).expect("iş listede yok")
    }

    #[test]
    fn job_ends_as_done_failed_or_cancelled() {
        let mut ids = [0; 3];
        run("export", "biten", || { ids[0] = id(); assert_eq!(row(id()).state, "running"); Ok(()) }).unwrap();
        let _ = run("export", "bozulan", || { ids[1] = id(); Err::<(), _>("disk dolu".to_string()) });
        let error = run("export", "iptal", || { ids[2] = id(); cancel(id()); check() }).unwrap_err();
        assert_eq!(error, CANCELLED);
        assert_eq!(ids.map(|i| row(i).state), ["done", "failed", "cancelled"]);
        assert_eq!(row(ids[1]).detail, "disk dolu");
        assert_eq!(id(), 0, "iş parçacığında iş kalmamalı");
    }

    #[test]
    fn crashed_job_does_not_stay_running() {
        let mut seen = 0;
        let crash = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run("export", "çöken", || -> Result<(), String> { seen = id(); panic!("deneme") })));
        assert!(crash.is_err());
        assert_eq!((row(seen).state, id()), ("failed", 0));
    }

    /// Kütüphane sıkıştırması gibi çok parçalı iş tek satırdır; parçanın ilerlemesi payına düşer.
    #[test]
    fn inner_job_reports_into_its_share_of_the_outer_one() {
        run("compress", "dış", || {
            let outer = id();
            step(1, 4)?;
            run("compress", "iç", || { assert_eq!(id(), outer); progress(0.5); Ok(()) })?;
            assert_eq!(row(outer).value, Some(0.375));
            assert_eq!(row(outer).title, "dış");
            run("montage", "iç adımlı", || { step(1, 2)?; progress(0.5); Ok(()) })?;
            assert_eq!(row(outer).value, Some(0.4375));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn cancel_stops_the_running_tool() {
        let started = Instant::now();
        let error = run("export", "ffmpeg", || {
            let job = id();
            std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(300)); cancel(job) });
            Command::new("ping").args(["-n", "9", "127.0.0.1"]).stdout(std::process::Stdio::null()).tool_status(LONG).map_err(|e| e.to_string())
        })
        .unwrap_err();
        assert_eq!(error, CANCELLED);
        assert!(started.elapsed() < Duration::from_secs(4), "{:?}", started.elapsed());
    }

    /// Çok kısa süren program, iptal edilmiş işi "bitti" saydırmamalı.
    #[test]
    fn cancelled_job_does_not_accept_a_quick_tool() {
        for _ in 0..5 {
            let result = run("export", "kısa", || {
                cancel(id());
                Command::new("cmd").args(["/c", "exit"]).tool_status(LONG).map(drop).map_err(|e| e.to_string())
            });
            assert_eq!(result.unwrap_err(), CANCELLED);
        }
    }

    #[test]
    fn ffmpeg_reports_how_far_it_got() {
        for output in [false, true] {
            run("export", "ilerleme", || {
                expect(4.0);
                let mut c = crate::capture::hidden("ffmpeg");
                c.args(["-v", "error", "-f", "lavfi", "-i", "sine=d=2", "-f", "null", "-"]);
                let ok = if output { c.tool_output(LONG).unwrap().status } else { c.tool_status(LONG).unwrap() };
                assert!(ok.success());
                let value = row(id()).value.unwrap_or(0.0);
                assert!((0.45..=0.55).contains(&value), "{value}");
                Ok(())
            })
            .unwrap();
        }
    }

    #[test]
    fn upload_reports_progress_and_stops_when_cancelled() {
        let file = std::env::temp_dir().join(format!("axt-is-{}", uuid::Uuid::new_v4()));
        std::fs::write(&file, vec![7u8; 1000]).unwrap();
        let _ = run("upload", "yükleme", || {
            let (mut body, len) = upload(&file).unwrap();
            assert_eq!(len, 1000);
            body.read_exact(&mut [0; 500]).unwrap();
            assert_eq!(row(id()).value, Some(0.5));
            cancel(id());
            assert!(body.read(&mut [0; 10]).is_err(), "iptalden sonra yükleme sürdü");
            check()
        });
        std::fs::remove_file(file).unwrap();
    }

    /// Düzenleyicinin dışa aktarması arayüzde çizilir; son adımı (ses ve dosya) burada, aynı işin içinde.
    #[test]
    fn job_opened_by_the_ui_is_finished_by_the_ui() {
        let job = job_open("export".into(), "Düzenleme".into());
        assert!(job_report(job, 0.4, "12 / 30 kare".into()));
        assert_eq!((row(job).value, row(job).detail.as_str()), (Some(0.4), "12 / 30 kare"));
        within(Some(job), 0.9, || { progress(0.5); Ok(()) }).unwrap();
        assert_eq!(row(job).value, Some(0.95));
        cancel(job);
        assert!(!job_report(job, 0.5, String::new()), "arayüz iptali öğrenmeli");
        assert_eq!(within(Some(job), 0.9, || Ok(())).unwrap_err(), CANCELLED);
        job_close(job, Some("İptal edildi".into()));
        assert_eq!(row(job).state, "cancelled");
    }
}
