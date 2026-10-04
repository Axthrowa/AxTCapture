pub fn pin_background() {
    let cores = core_affinity::get_core_ids().unwrap_or_default();
    if cores.len() < 3 {
        return;
    }
    let target = cores[cores.len() - 1];
    let _ = core_affinity::set_for_current(target);
}
