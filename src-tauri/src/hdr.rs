//! HDR monitör algılama ve HDR → SDR ton eşleme filtresi.
//!
//! HDR açık bir ekranda 8 bit yakalama soluk/patlamış renk verir. Bunun yerine kare 16 bit
//! scRGB (doğrusal, BT.709, 1.0 = 80 nit) alınır, Windows'un "SDR içerik parlaklığı" 1.0'a
//! indirilir, üstündeki parlak bölgeler sıkıştırılır ve sRGB'ye kodlanır.

/// Ton eşlemede varsayılan ekran tepe parlaklığı (nit). Çoğu HDR monitör 600–1000 nit arası.
const PEAK_NITS: f32 = 1000.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HdrMonitor {
    /// scRGB biriminde SDR beyazı (Windows varsayılanı 200 nit → 2.5).
    pub sdr_white: f32,
}

/// Monitör HDR modundaysa SDR beyaz seviyesini döndürür; değilse (ya da okunamazsa) None.
#[cfg(windows)]
pub fn monitor_hdr(hmonitor: u64) -> Option<HdrMonitor> {
    use windows::Win32::Devices::Display::*;
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, HMONITOR, MONITORINFO, MONITORINFOEXW};

    // Test: HDR ekranı olmayan makinede ton eşleme hattını uçtan uca çalıştırmak için.
    #[cfg(test)]
    if let Some(sdr_white) = std::env::var("AXT_FAKE_HDR").ok().and_then(|v| v.parse().ok()) {
        return Some(HdrMonitor { sdr_white });
    }
    if hmonitor == 0 {
        return None;
    }
    let device = unsafe {
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if !GetMonitorInfoW(HMONITOR(hmonitor as *mut _), &mut info as *mut MONITORINFOEXW as *mut MONITORINFO).as_bool() {
            return None;
        }
        wide(&info.szDevice)
    };

    unsafe {
        let (mut paths_len, mut modes_len) = (0u32, 0u32);
        if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut paths_len, &mut modes_len).is_err() {
            return None;
        }
        let mut paths = vec![DISPLAYCONFIG_PATH_INFO::default(); paths_len as usize];
        let mut modes = vec![DISPLAYCONFIG_MODE_INFO::default(); modes_len as usize];
        if QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut paths_len, paths.as_mut_ptr(), &mut modes_len, modes.as_mut_ptr(), None).is_err() {
            return None;
        }
        paths.truncate(paths_len as usize);
        for path in &paths {
            let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
            source.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
            source.header.size = std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32;
            source.header.adapterId = path.sourceInfo.adapterId;
            source.header.id = path.sourceInfo.id;
            if DisplayConfigGetDeviceInfo(&mut source.header) != 0 || !wide(&source.viewGdiDeviceName).eq_ignore_ascii_case(&device) {
                continue;
            }
            let mut color = DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO::default();
            color.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_ADVANCED_COLOR_INFO;
            color.header.size = std::mem::size_of::<DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO>() as u32;
            color.header.adapterId = path.targetInfo.adapterId;
            color.header.id = path.targetInfo.id;
            // bit 0: destekleniyor, bit 1: açık.
            if DisplayConfigGetDeviceInfo(&mut color.header) != 0 || color.Anonymous.value & 0b10 == 0 {
                return None;
            }
            let mut white = DISPLAYCONFIG_SDR_WHITE_LEVEL::default();
            white.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SDR_WHITE_LEVEL;
            white.header.size = std::mem::size_of::<DISPLAYCONFIG_SDR_WHITE_LEVEL>() as u32;
            white.header.adapterId = path.targetInfo.adapterId;
            white.header.id = path.targetInfo.id;
            // SDRWhiteLevel: 1000 = 80 nit (scRGB 1.0).
            let sdr_white = if DisplayConfigGetDeviceInfo(&mut white.header) == 0 && white.SDRWhiteLevel >= 1000 {
                white.SDRWhiteLevel as f32 / 1000.0
            } else {
                2.5
            };
            return Some(HdrMonitor { sdr_white });
        }
    }
    None
}

#[cfg(not(windows))]
pub fn monitor_hdr(_hmonitor: u64) -> Option<HdrMonitor> {
    None
}

#[cfg(windows)]
fn wide(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

/// gfxcapture'ın 16 bit karesini CPU'da SDR BGRA'ya çeviren zincir (`hwdownload` dahil).
/// SDR beyazı 1.0'a ölçeklenir; mobius ondan aşağısını neredeyse olduğu gibi bırakır, tepeleri yumuşatır.
pub fn tonemap_chain(hdr: HdrMonitor) -> String {
    let gain = 1.0 / hdr.sdr_white.max(1.0);
    let peak = (PEAK_NITS / (hdr.sdr_white.max(1.0) * 80.0)).max(1.0);
    format!(
        "hwdownload,format=rgbaf16le,format=gbrpf32le,\
         colorchannelmixer=rr={gain:.4}:gg={gain:.4}:bb={gain:.4},\
         tonemap=mobius:param=0.7:peak={peak:.3}:desat=0,\
         zscale=tin=linear:t=iec61966-2-1:pin=bt709:p=bt709,format=bgra"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chain_scales_sdr_white_and_peak() {
        let chain = tonemap_chain(HdrMonitor { sdr_white: 2.5 });
        assert!(chain.starts_with("hwdownload,format=rgbaf16le,"));
        assert!(chain.contains("rr=0.4000"));
        // 1000 nit / 200 nit = 5x SDR beyazı.
        assert!(chain.contains("peak=5.000"));
        assert!(chain.ends_with("format=bgra"));
    }

    #[test]
    fn detection_reads_every_monitor_without_failing() {
        // SDR ekranda None, HDR ekranda makul bir SDR beyazı (80–480 nit) döner.
        for monitor in crate::record::list_monitors() {
            if let Some(hdr) = monitor_hdr(monitor.handle) {
                assert!((1.0..=6.0).contains(&hdr.sdr_white), "{hdr:?}");
            }
        }
        assert_eq!(monitor_hdr(0), None);
    }

    #[test]
    fn bright_sdr_white_never_inverts_peak() {
        let chain = tonemap_chain(HdrMonitor { sdr_white: 6.0 });
        assert!(chain.contains("peak=2.083"));
        let chain = tonemap_chain(HdrMonitor { sdr_white: 20.0 });
        assert!(chain.contains("peak=1.000"));
    }
}
