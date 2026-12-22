pub fn window_bounds(hwnd: u64) -> Option<(i32, i32, u32, u32)> {
    if hwnd == 0 {
        return None;
    }
    #[repr(C)]
    struct Rect { left: i32, top: i32, right: i32, bottom: i32 }
    #[link(name = "user32")]
    extern "system" {
        fn IsWindow(hwnd: isize) -> i32;
        fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
    }
    unsafe {
        if IsWindow(hwnd as isize) == 0 {
            return None;
        }
        let mut rect = Rect { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(hwnd as isize, &mut rect) == 0 {
            return None;
        }
        let width = (rect.right - rect.left).max(2) as u32 / 2 * 2;
        let height = (rect.bottom - rect.top).max(2) as u32 / 2 * 2;
        if width < 320 || height < 240 {
            return None;
        }
        Some((rect.left, rect.top, width, height))
    }
}

pub fn monitor_bounds(index: u32) -> (i32, i32, u32, u32) {
    let list = list_monitors();
    let item = list.iter().find(|m| m.index == index).or(list.iter().find(|m| m.is_primary)).or(list.first());
    if let Some(item) = item {
        let width = (item.width as u32).max(2) / 2 * 2;
        let height = (item.height as u32).max(2) / 2 * 2;
        return (item.x, item.y, width, height);
    }
    (0, 0, 1920, 1080)
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub id: String,
    pub index: u32,
    pub name: String,
    pub is_primary: bool,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    #[serde(skip)]
    pub handle: u64,
}

/// Windows hiç ekran bildirmezse kullanılan varsayılan.
fn no_monitor() -> MonitorInfo {
    MonitorInfo { id: "\\\\.\\DISPLAY1".into(), index: 0, name: "Monitör 1 (1920x1080 - Birincil Oyun Ekranı)".into(), is_primary: true, x: 0, y: 0, width: 1920, height: 1080, handle: 0 }
}

pub fn list_monitors() -> Vec<MonitorInfo> {
    #[repr(C)]
    struct Rect { left: i32, top: i32, right: i32, bottom: i32 }
    #[repr(C)]
    struct Info { cb_size: u32, monitor: Rect, work: Rect, flags: u32 }
    struct State { items: Vec<MonitorInfo> }
    unsafe extern "system" fn callback(hmon: isize, _hdc: isize, rect: *const Rect, data: isize) -> i32 {
        let state = &mut *(data as *mut State);
        let mut info = Info { cb_size: std::mem::size_of::<Info>() as u32, monitor: Rect { left: 0, top: 0, right: 0, bottom: 0 }, work: Rect { left: 0, top: 0, right: 0, bottom: 0 }, flags: 0 };
        #[link(name = "user32")]
        extern "system" {
            fn GetMonitorInfoW(hmon: isize, info: *mut Info) -> i32;
        }
        GetMonitorInfoW(hmon, &mut info);
        let bounds = if rect.is_null() { &info.monitor } else { &*rect };
        let index = state.items.len() as u32;
        let width = bounds.right - bounds.left;
        let height = bounds.bottom - bounds.top;
        let primary = info.flags & 1 != 0;
        state.items.push(MonitorInfo {
            id: format!("\\\\.\\DISPLAY{}", index + 1),
            index,
            name: format!("Monitör {} ({}x{}{})", index + 1, width, height, if primary { " - Birincil Oyun Ekranı" } else { "" }),
            is_primary: primary,
            x: bounds.left,
            y: bounds.top,
            width,
            height,
            handle: hmon as u64,
        });
        1
    }
    #[link(name = "user32")]
    extern "system" {
        fn EnumDisplayMonitors(hdc: isize, clip: *const u8, proc: unsafe extern "system" fn(isize, isize, *const Rect, isize) -> i32, data: isize) -> i32;
    }
    let mut state = State { items: Vec::new() };
    unsafe { EnumDisplayMonitors(0, std::ptr::null(), callback, &mut state as *mut State as isize); }
    if state.items.is_empty() {
        state.items.push(no_monitor());
    }
    state.items
}


/// Kaydedilecek monitör: oyun penceresi varsa onun bulunduğu ekran, yoksa ayarlardaki ekran.
pub fn monitor_for(index: u32, hwnd: u64) -> MonitorInfo {
    let mut handle = 0;
    if hwnd != 0 {
        #[link(name = "user32")]
        extern "system" {
            fn MonitorFromWindow(hwnd: isize, flags: u32) -> isize;
        }
        handle = unsafe { MonitorFromWindow(hwnd as isize, 0) } as u64;
    }
    choose(&list_monitors(), index, handle)
}

fn choose(list: &[MonitorInfo], index: u32, handle: u64) -> MonitorInfo {
    list.iter()
        .find(|m| handle != 0 && m.handle == handle)
        .or(list.iter().find(|m| m.index == index))
        .or(list.iter().find(|m| m.is_primary))
        .or(list.first())
        .cloned()
        .unwrap_or_else(no_monitor)
}

#[cfg(test)]
#[test]
fn monitor_choice_never_panics() {
    let screen = |index, handle, is_primary| MonitorInfo { index, handle, is_primary, ..no_monitor() };
    let list = [screen(0, 10, false), screen(1, 11, true)];
    assert_eq!(choose(&list, 1, 10).handle, 10);
    assert_eq!(choose(&list, 0, 99).handle, 10);
    assert_eq!(choose(&list, 7, 0).handle, 11);
    // Ekran takılı değil (uzak masaüstü kapanışı, kapalı dizüstü).
    assert_eq!((choose(&[], 0, 0).width, choose(&[], 0, 0).handle), (1920, 0));
}
