pub fn target_size(src_w: u32, src_h: u32, resolution: &str) -> (u32, u32) {
    let src_w = even(src_w.max(2));
    let src_h = even(src_h.max(2));
    let (box_w, box_h) = match resolution {
        "640x360" => (640u32, 360u32),
        "1280x720" => (1280u32, 720u32),
        "2560x1440" => (2560, 1440),
        "3840x2160" => (3840, 2160),
        "1920x1080" => (1920, 1080),
        _ => return (src_w, src_h),
    };
    let scale = (box_w as f32 / src_w as f32).min(box_h as f32 / src_h as f32).min(1.0);
    (
        even((src_w as f32 * scale).round() as u32).max(2),
        even((src_h as f32 * scale).round() as u32).max(2),
    )
}

fn even(value: u32) -> u32 {
    value - (value % 2)
}
