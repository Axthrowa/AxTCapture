//! Yardımcı programları (ffmpeg, ffprobe, whisper) uygulamaya bağlı ve süre sınırlı çalıştırır.

use std::io::{self, Read};
use std::process::{Child, Command, ExitStatus, Output, Stdio};
use std::sync::OnceLock;
use std::time::Duration;
use windows::Win32::Foundation::HANDLE;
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
        let mut child = self.stdin(Stdio::null()).spawn()?;
        bind_to_app(&child);
        wait_within(&mut child, limit)
    }

    fn tool_output(&mut self, limit: Option<Duration>) -> io::Result<Output> {
        let mut child = self.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
        bind_to_app(&child);
        let (mut out, mut err) = (child.stdout.take(), child.stderr.take());
        let read = |pipe: Option<&mut dyn Read>| {
            let mut data = Vec::new();
            if let Some(pipe) = pipe {
                let _ = pipe.read_to_end(&mut data);
            }
            data
        };
        std::thread::scope(|s| {
            let stdout = s.spawn(|| read(out.as_mut().map(|p| p as _)));
            let stderr = s.spawn(|| read(err.as_mut().map(|p| p as _)));
            let status = wait_within(&mut child, limit);
            let (stdout, stderr) = (stdout.join().unwrap_or_default(), stderr.join().unwrap_or_default());
            Ok(Output { status: status?, stdout, stderr })
        })
    }
}

fn wait_within(child: &mut Child, limit: Option<Duration>) -> io::Result<ExitStatus> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::WAIT_TIMEOUT;
    use windows::Win32::System::Threading::WaitForSingleObject;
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
        // İki akış da boru arabelleğinden (64 KB) büyük: biri okunmazsa süreç takılır.
        let out = Command::new("powershell")
            .args(["-NoProfile", "-Command", "[Console]::Out.Write('a'*200000); [Console]::Error.Write('b'*200000); exit 3"])
            .tool_output(QUICK)
            .unwrap();
        assert_eq!((out.stdout.len(), out.stderr.len(), out.status.code()), (200_000, 200_000, Some(3)));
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
