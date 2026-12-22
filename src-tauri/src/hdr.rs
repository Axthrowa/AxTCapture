//! HDR monitör algılama ve HDR → SDR ton eşleme filtresi.
//!
//! HDR açık bir ekranda 8 bit yakalama soluk/patlamış renk verir. Bunun yerine kare 16 bit
//! scRGB (doğrusal, BT.709, 1.0 = 80 nit) alınır, Windows'un "SDR içerik parlaklığı" 1.0'a
//! indirilir, üstündeki parlak bölgeler sıkıştırılır ve sRGB'ye kodlanır.
//!
//! Hesap ekran kartında yapılır (libplacebo, Vulkan). ffmpeg'in işlemci yolu 16 bit kareyi çevirirken
//! 1.0'ın üstünü kırpıyor: SDR beyazı bile düz griye dönüyordu, üstelik 1440p'de 60 FPS'e yetişemiyordu.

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

/// gfxcapture'ın 16 bit karesini SDR'ye, `format` piksellerine çeviren zincir (`hwdownload` dahil).
/// Kare sRGB diye etiketlenir ki libplacebo kendi renk dönüşümünü yapmasın; hesabın tamamı `shader`dadır.
pub fn tonemap_chain(hdr: HdrMonitor, format: &str) -> String {
    let code: String = shader(hdr).bytes().map(|b| format!("{b:02x}")).collect();
    let matrix = if format == "bgra" { "" } else { ":colorspace=bt709:range=tv" };
    format!("hwdownload,format=rgbaf16le,setparams=color_trc=iec61966-2-1,libplacebo=custom_shader_bin={code}:format={format}{matrix}")
}

/// SDR beyazı 1.0'a ölçeklenir; mobius 0,7'nin altını olduğu gibi bırakır, tepeleri yumuşatır.
fn shader(hdr: HdrMonitor) -> String {
    let gain = 1.0 / hdr.sdr_white.max(1.0);
    let peak = (PEAK_NITS / (hdr.sdr_white.max(1.0) * 80.0)).max(1.0);
    format!(
        "//!HOOK MAIN
//!BIND HOOKED
//!DESC HDR to SDR
vec4 hook() {{
    vec3 c = max(HOOKED_texOff(0).rgb * {gain:.4}, 0.0);
    float j = 0.7, peak = {peak:.3};
    float top = max(c.r, max(c.g, c.b));
    if (top > j) {{
        float a = -j * j * (peak - 1.0) / (j * j - 2.0 * j + peak);
        float b = (j * j - 2.0 * j * peak + peak) / max(peak - 1.0, 1e-6);
        c *= (b * b + 2.0 * b * j + j * j) / (b - a) * (top + a) / (top + b) / top;
    }}
    c = min(c, 1.0);
    return vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
}}
"
    )
}

/// Zincir bu bilgisayarda çalışıyor mu? Vulkan ya da libplacebo yoksa (özel ffmpeg) kayıt 8 bit yapılır.
pub fn can_tonemap() -> bool {
    use crate::tool::{QUICK, Tool};
    static READY: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *READY.get_or_init(|| {
        let chain = tonemap_chain(HdrMonitor { sdr_white: 2.5 }, "nv12").replacen("hwdownload,format=rgbaf16le,", "", 1);
        let ok = crate::capture::hidden("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "color=black:s=64x64,format=bgra", "-frames:v", "1", "-vf", &chain, "-f", "null", "-"])
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .tool_status(QUICK)
            .is_ok_and(|s| s.success());
        if !ok {
            eprintln!("HDR ton eşleme kullanılamıyor (Vulkan yok); kayıt 8 bit yapılacak.");
        }
        ok
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 16 bit kayan nokta (yalnızca normal pozitif sayılar ve 0).
    fn half(v: f32) -> u16 {
        if v == 0.0 { 0 } else { (((v.to_bits() >> 13) as i32) - ((127 - 15) << 10)) as u16 }
    }

    /// Verilen scRGB renklerini gerçek zincirden geçirir (yakalama ve indirme dışında), BGRA'yı RGB döndürür.
    fn mapped(colors: &[[f32; 3]], hdr: HdrMonitor) -> Vec<[u8; 3]> {
        use std::io::Write;
        const SIDE: usize = 16;
        let mut raw = Vec::new();
        for _ in 0..SIDE {
            for c in colors {
                for _ in 0..SIDE {
                    raw.extend([c[0], c[1], c[2], 1.0].iter().flat_map(|v| half(*v).to_le_bytes()));
                }
            }
        }
        let chain = tonemap_chain(hdr, "bgra");
        let mut child = crate::capture::hidden("ffmpeg")
            .args(["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgbaf16le", "-s", &format!("{}x{SIDE}", SIDE * colors.len()), "-i", "-"])
            .args(["-vf", &format!("setparams=color_trc=linear:color_primaries=bt709:colorspace=gbr:range=pc,{}", chain.strip_prefix("hwdownload,").unwrap())])
            .args(["-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(&raw).unwrap();
        let out = child.wait_with_output().unwrap().stdout;
        let row = SIDE / 2 * SIDE * colors.len();
        (0..colors.len()).map(|i| (row + i * SIDE + SIDE / 2) * 3).map(|at| [out[at], out[at + 1], out[at + 2]]).collect()
    }

    /// SDR beyazı beyaz kalır, parlak bölgeler birbirinden ayrılır, renk tonu kaymaz.
    #[test]
    fn bright_areas_keep_their_detail_and_colour() {
        if !can_tonemap() {
            return; // CI makinesinde ekran kartı yok
        }
        let grey = |v: f32| [v, v, v];
        let out = mapped(&[grey(0.0), grey(0.5), grey(1.25), grey(2.5), grey(6.0), grey(12.5), [5.0, 1.25, 0.0]], HdrMonitor { sdr_white: 2.5 });
        println!("{out:?}");
        assert!(out[0][0] <= 1);
        // 0,7'nin altı olduğu gibi: 0,2 → sRGB 124; 0,5 → 188.
        assert!(out[1][0].abs_diff(124) <= 2 && out[2][0].abs_diff(188) <= 2, "{out:?}");
        assert!(out[3][0] > 230, "SDR beyazı gri: {out:?}");
        assert!(out[4][0] > out[3][0] && out[5][0] > out[4][0] && out[5][0] >= 253, "parlak bölge düz: {out:?}");
        assert!(out[6][0] > 240 && out[6][1] < 160 && out[6][2] <= 1, "renk kaydı: {out:?}");
    }

    #[test]
    fn chain_scales_sdr_white_and_peak() {
        let hdr = HdrMonitor { sdr_white: 2.5 };
        assert!(tonemap_chain(hdr, "nv12").starts_with("hwdownload,format=rgbaf16le,"));
        assert!(tonemap_chain(hdr, "nv12").ends_with("format=nv12:colorspace=bt709:range=tv"));
        assert!(shader(hdr).contains("* 0.4000"));
        // 1000 nit / 200 nit = 5x SDR beyazı.
        assert!(shader(hdr).contains("peak = 5.000;"));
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
        assert!(shader(HdrMonitor { sdr_white: 6.0 }).contains("peak = 2.083;"));
        assert!(shader(HdrMonitor { sdr_white: 20.0 }).contains("peak = 1.000;"));
    }
}
