fn main() {
    // Uygulama manifesti (Common Controls v6) uygulamayla birlikte test programlarına da gömülür.
    // Tauri bunu yalnızca uygulamaya eklerse testler STATUS_ENTRYPOINT_NOT_FOUND ile açılmaz
    // (TaskDialogIndirect). İçerik Tauri'nin varsayılan manifestiyle aynı.
    let attributes = if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        let manifest = std::path::Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("windows-app-manifest.xml");
        println!("cargo:rerun-if-changed=windows-app-manifest.xml");
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg=/MANIFESTINPUT:{}", manifest.display());
        tauri_build::Attributes::new().windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest())
    } else {
        tauri_build::Attributes::new()
    };
    tauri_build::try_build(attributes).expect("tauri build betiği başarısız");
}
