//! Yardımcı programları (ffmpeg, ffprobe, whisper) uygulamaya bağlı ve süre sınırlı çalıştırır.

use crate::jobs::Part;
use std::io::{self, BufRead, Read};
use std::process::{Child, Command, ExitStatus, Output, Stdio};
use std::sync::OnceLock;
use std::time::Duration;
use windows::Win32::Foundation::HANDLE;
use windows::Win32::NetworkManagement::IpHelper::{GetExtendedTcpTable, MIB_TCPROW_OWNER_PID, TCP_TABLE_OWNER_PID_ALL};
use windows::Win32::System::JobObjects::*;

/// Bilgi okuma, tek kare, kodlayıcı denemesi: bundan uzun süren süreç takılmıştır.
pub const QUICK: Option<Duration> = Some(Duration::from_secs(60));
/// Yeniden kodlama ve birleştirme videonun uzunluğu kadar sürebilir.
pub const LONG: Option<Duration> = None;

pub trait Tool {
    fn tool_status(&mut self, limit: Option<Duration>) -> io::Result<ExitStatus>;
    fn tool_output(&mut self, limit: Option<Duration>) -> io::Result<Output>;
}

impl Tool for Command {
    fn tool_status(&mut self, limit: Option<Duration>) -> io::Result<ExitStatus> {
        let job = job_for(self, limit);
        let mut child = self.stdin(Stdio::null()).spawn()?;
        bind_to_app(&child);
        std::thread::scope(|s| {
            watch(s, &mut child, &job);
            wait_within(&mut child, limit, &job)
        })
    }

    fn tool_output(&mut self, limit: Option<Duration>) -> io::Result<Output> {
        self.stdout(Stdio::piped());
        let job = job_for(self, limit);
        let mut child = self.stdin(Stdio::null()).stderr(Stdio::piped()).spawn()?;
        bind_to_app(&child);
        let read = |pipe: Option<&mut dyn Read>| {
            let mut data = Vec::new();
            if let Some(pipe) = pipe {
                let _ = pipe.read_to_end(&mut data);
            }
            data
        };
        std::thread::scope(|s| {
            watch(s, &mut child, &job);
            let (mut out, mut err) = (child.stdout.take(), child.stderr.take());
            let stdout = s.spawn(move || read(out.as_mut().map(|p| p as _)));
            let stderr = s.spawn(move || read(err.as_mut().map(|p| p as _)));
            let status = wait_within(&mut child, limit, &job);
            let (stdout, stderr) = (stdout.join().unwrap_or_default(), stderr.join().unwrap_or_default());
            Ok(Output { status: status?, stdout, stderr })
        })
    }
}

/// Uzun bir işin içinde çalışan program ve üreteceği videonun süresi (bilinmiyorsa 0).
type InJob = Option<(Part, f64)>;

/// Süre sınırı olmayan program, bu iş parçacığındaki işe bağlanır. Süre biliniyorsa ffmpeg
/// ilerlemesini çıkış akışına yazar.
fn job_for(command: &mut Command, limit: Option<Duration>) -> InJob {
    let job = limit.is_none().then(crate::jobs::part).flatten()?;
    let seconds = crate::jobs::take_expected();
    if seconds > 0.0 {
        command.args(["-progress", "pipe:1"]).stdout(Stdio::piped());
    }
    Some((job, seconds))
}

/// ffmpeg'in yazdığı ilerlemeyi işe aktarır.
fn watch<'s>(scope: &'s std::thread::Scope<'s, '_>, child: &mut Child, job: &InJob) {
    let Some((job, seconds)) = job.clone().filter(|j| j.1 > 0.0) else { return };
    let Some(out) = child.stdout.take() else { return };
    scope.spawn(move || {
        for line in io::BufReader::new(out).lines().map_while(Result::ok) {
            if let Some(us) = line.strip_prefix("out_time_us=").and_then(|v| v.trim().parse::<f64>().ok()) {
                job.progress(us / 1e6 / seconds);
            }
        }
    });
}

fn wait_within(child: &mut Child, limit: Option<Duration>, job: &InJob) -> io::Result<ExitStatus> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::WAIT_TIMEOUT;
    use windows::Win32::System::Threading::WaitForSingleObject;
    while let Some((job, _)) = job {
        // Beklemeden önce bakılır: çok kısa süren program iptal edilmiş işi tamamlamasın.
        if job.cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::Error::other(crate::jobs::CANCELLED));
        }
        if unsafe { WaitForSingleObject(HANDLE(child.as_raw_handle() as _), 100) } != WAIT_TIMEOUT {
            break;
        }
    }
    if let Some(limit) = limit {
        if unsafe { WaitForSingleObject(HANDLE(child.as_raw_handle() as _), limit.as_millis() as u32) } == WAIT_TIMEOUT {
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::Error::new(io::ErrorKind::TimedOut, "yardımcı program yanıt vermedi, durduruldu"));
        }
    }
    child.wait()
}

/// Son tanıtıcısı kapanınca (uygulama çökse bile) içindeki süreçleri kapatan iş nesnesi.
/// Uygulamanın kendisi içinde değildir: uygulamadan açılan tarayıcı ve Gezgin kapanmamalı.
fn app_job() -> HANDLE {
    static JOB: OnceLock<isize> = OnceLock::new();
    let job = *JOB.get_or_init(|| unsafe {
        let Ok(job) = CreateJobObjectW(None, None) else { return 0 };
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let _ = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const std::ffi::c_void,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        job.0 as isize
    });
    HANDLE(job as _)
}

/// Süreci uygulamaya bağlar: uygulama çökse bile arkada çalışmaya devam etmez.
pub fn bind_to_app(child: &Child) {
    use std::os::windows::io::AsRawHandle;
    let job = app_job();
    if !job.is_invalid() {
        unsafe {
            let _ = AssignProcessToJobObject(job, HANDLE(child.as_raw_handle() as _));
        }
    }
}

/// Bu bilgisayardaki TCP bağlantısının öteki ucu `child` ya da onun açtığı bir süreç mi?
/// Windows bağlantı listesini vermezse true: ses kaydı bu denetim yüzünden kesilmemeli.
pub fn is_our_connection(stream: &std::net::TcpStream, child: u32) -> bool {
    let (Ok(peer), Ok(local)) = (stream.peer_addr(), stream.local_addr()) else { return false };
    let Some(rows) = tcp_rows() else { return true };
    let port = |raw: u32| u16::from_be(raw as u16);
    rows.iter()
        .find(|r| port(r.dwLocalPort) == peer.port() && port(r.dwRemotePort) == local.port())
        .is_some_and(|r| r.dwOwningPid == child || in_app_job(r.dwOwningPid))
}

fn tcp_rows() -> Option<Vec<MIB_TCPROW_OWNER_PID>> {
    const AF_INET: u32 = 2;
    const ROW: usize = std::mem::size_of::<MIB_TCPROW_OWNER_PID>() / 4;
    let mut bytes = 0u32;
    // Liste iki çağrı arasında büyüyebilir; yer payı bırakılıp yeniden denenir.
    for _ in 0..5 {
        let mut table = vec![0u32; bytes as usize / 4 + 64 * ROW];
        bytes = (table.len() * 4) as u32;
        let code = unsafe { GetExtendedTcpTable(Some(table.as_mut_ptr() as _), &mut bytes, false, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0) };
        if code == 0 {
            let row = |r: &[u32]| MIB_TCPROW_OWNER_PID {
                dwState: r[0], dwLocalAddr: r[1], dwLocalPort: r[2], dwRemoteAddr: r[3], dwRemotePort: r[4], dwOwningPid: r[5],
            };
            return Some(table[1..].chunks_exact(ROW).take(table[0] as usize).map(row).collect());
        }
    }
    None
}

fn in_app_job(pid: u32) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    let job = app_job();
    if job.is_invalid() {
        return false;
    }
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return false };
        let mut inside = windows::core::BOOL(0);
        let ok = IsProcessInJob(process, Some(job), &mut inside).is_ok();
        let _ = CloseHandle(process);
        ok && inside.as_bool()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    fn ping(seconds: &str) -> Command {
        let mut command = Command::new("ping");
        command.args(["-n", seconds, "127.0.0.1"]).stdout(std::process::Stdio::null());
        command
    }

    #[test]
    fn stuck_tool_is_stopped_at_the_limit() {
        for output in [false, true] {
            let started = Instant::now();
            let limit = Some(Duration::from_millis(300));
            let error = if output { ping("8").tool_output(limit).map(|_| ()) } else { ping("8").tool_status(limit).map(|_| ()) };
            assert_eq!(error.unwrap_err().kind(), io::ErrorKind::TimedOut);
            assert!(started.elapsed() < Duration::from_secs(4), "{:?}", started.elapsed());
        }
    }

    #[test]
    fn output_keeps_both_streams_and_exit_code() {
        use std::os::windows::process::CommandExt;
        // İki akış da boru arabelleğinden (64 KB) büyük: biri okunmazsa süreç takılır.
        let out = Command::new("cmd")
            .raw_arg(format!("/c (for /l %i in (1,1,1000) do @(echo {0}& echo {0}1>&2)) & exit 3", "a".repeat(200)))
            .tool_output(QUICK)
            .unwrap();
        assert_eq!(out.status.code(), Some(3));
        assert!(out.stdout.len() >= 200_000 && out.stderr.len() >= 200_000, "{} {}", out.stdout.len(), out.stderr.len());
        assert!(Command::new("axt-olmayan-program").tool_status(QUICK).is_err());
    }

    /// Uygulama kapanınca Windows bu işteki süreçleri kapatır; kapatma bayrağı ve üyelik denetlenir.
    #[test]
    fn child_belongs_to_the_kill_on_close_job() {
        use std::os::windows::io::AsRawHandle;
        use windows::core::BOOL;
        let mut child = ping("8").spawn().unwrap();
        bind_to_app(&child);
        let job = app_job();
        let mut member = BOOL(0);
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        unsafe {
            let _ = IsProcessInJob(HANDLE(child.as_raw_handle() as _), Some(job), &mut member);
            let _ = QueryInformationJobObject(
                Some(job),
                JobObjectExtendedLimitInformation,
                &mut info as *mut _ as *mut std::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                None,
            );
        }
        let _ = child.kill();
        let _ = child.wait();
        assert!(!job.is_invalid() && member.as_bool());
        assert!(info.BasicLimitInformation.LimitFlags.contains(JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE));
    }
}
