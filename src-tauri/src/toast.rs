//! Oyunun üstünde kısa bildirim (Medal tarzı "Klip kaydedildi").
//! Pencere WDA_EXCLUDEFROMCAPTURE ile işaretlenir; kayıtlara ve ekran görüntülerine girmez.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::*;

const WIDTH: i32 = 380;
const HEIGHT: i32 = 54;
const VISIBLE: Duration = Duration::from_millis(2400);

static SENDER: OnceLock<Mutex<Sender<(String, bool)>>> = OnceLock::new();

pub fn show(text: &str, good: bool) {
    let sender = SENDER.get_or_init(|| {
        let (tx, rx) = mpsc::channel();
        std::thread::Builder::new()
            .name("axt-toast".into())
            .spawn(move || unsafe { run(rx) })
            .ok();
        Mutex::new(tx)
    });
    if let Ok(tx) = sender.lock() {
        let _ = tx.send((text.chars().take(60).collect(), good));
    }
}

unsafe extern "system" fn proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    DefWindowProcW(hwnd, message, wparam, lparam)
}

unsafe fn run(rx: Receiver<(String, bool)>) {
    let class = windows::core::w!("AxTCaptureToast");
    let instance = GetModuleHandleW(None).unwrap_or_default();
    let window_class = WNDCLASSW {
        lpfnWndProc: Some(proc),
        hInstance: instance.into(),
        lpszClassName: class,
        ..Default::default()
    };
    let _ = RegisterClassW(&window_class);
    let Ok(hwnd) = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE,
        class,
        windows::core::w!("AxT"),
        WS_POPUP,
        0,
        0,
        WIDTH,
        HEIGHT,
        None,
        None,
        Some(instance.into()),
        None,
    ) else {
        return;
    };
    // Kayıttan hariç tut (Windows 10 2004+).
    let _ = SetWindowDisplayAffinity(hwnd, WINDOW_DISPLAY_AFFINITY(0x11));
    let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0), 236, LWA_ALPHA);
    let region = CreateRoundRectRgn(0, 0, WIDTH + 1, HEIGHT + 1, 18, 18);
    let _ = SetWindowRgn(hwnd, Some(region), false);

    let mut hide_at: Option<Instant> = None;
    let mut current = (String::new(), true);
    loop {
        let mut message = MSG::default();
        while PeekMessageW(&mut message, Some(hwnd), 0, 0, PM_REMOVE).as_bool() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        match rx.recv_timeout(Duration::from_millis(40)) {
            Ok(next) => {
                current = next;
                place(hwnd);
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
                paint(hwnd, &current.0, current.1);
                hide_at = Some(Instant::now() + VISIBLE);
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if let Some(at) = hide_at {
                    if Instant::now() >= at {
                        let _ = ShowWindow(hwnd, SW_HIDE);
                        hide_at = None;
                    } else {
                        // Oyun pencereyi örtmüşse yeniden çiz.
                        paint(hwnd, &current.0, current.1);
                    }
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    let _ = DestroyWindow(hwnd);
}

/// Ön plandaki pencerenin (oyunun) monitöründe, üst ortaya yerleştir.
unsafe fn place(hwnd: HWND) {
    let foreground = GetForegroundWindow();
    let monitor = MonitorFromWindow(foreground, MONITOR_DEFAULTTOPRIMARY);
    let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    let (left, top, width) = if GetMonitorInfoW(monitor, &mut info).as_bool() {
        (info.rcMonitor.left, info.rcMonitor.top, info.rcMonitor.right - info.rcMonitor.left)
    } else {
        (0, 0, 1920)
    };
    let x = left + (width - WIDTH) / 2;
    let y = top + 36;
    let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), x, y, WIDTH, HEIGHT, SWP_NOACTIVATE);
}

unsafe fn paint(hwnd: HWND, text: &str, good: bool) {
    let dc = GetDC(Some(hwnd));
    if dc.is_invalid() {
        return;
    }
    let rect = RECT { left: 0, top: 0, right: WIDTH, bottom: HEIGHT };
    let background = CreateSolidBrush(COLORREF(0x001A1512));
    FillRect(dc, &rect, background);
    let _ = DeleteObject(background.into());

    // Sol renk şeridi: başarı yeşil, hata kırmızı.
    let accent = CreateSolidBrush(if good { COLORREF(0x0080D34A) } else { COLORREF(0x005050E8) });
    let bar = RECT { left: 0, top: 0, right: 6, bottom: HEIGHT };
    FillRect(dc, &bar, accent);
    let _ = DeleteObject(accent.into());

    SetBkMode(dc, TRANSPARENT);
    let font = CreateFontW(
        20, 0, 0, 0, 600, 0, 0, 0,
        FONT_CHARSET(1),
        FONT_OUTPUT_PRECISION(0),
        FONT_CLIP_PRECISION(0),
        FONT_QUALITY(5),
        0,
        windows::core::w!("Segoe UI"),
    );
    let old = SelectObject(dc, font.into());
    SetTextColor(dc, COLORREF(0x00FFFFFF));
    let label = format!("{}  {}", if good { "●" } else { "!" }, text);
    let mut wide: Vec<u16> = label.encode_utf16().collect();
    let mut area = RECT { left: 20, top: 0, right: WIDTH - 12, bottom: HEIGHT };
    let _ = DrawTextW(dc, &mut wide, &mut area, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);
    SelectObject(dc, old);
    let _ = DeleteObject(font.into());
    let _ = ReleaseDC(Some(hwnd), dc);
}
