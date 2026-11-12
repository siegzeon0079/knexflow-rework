#[tauri::command]
fn get_platform_info() -> serde_json::Value {
    serde_json::json!({
        "platform": "tauri-v2",
        "arch": std::env::consts::ARCH,
        "os": std::env::consts::OS,
        "version": env!("CARGO_PKG_VERSION"),
        "vendor_id": "0x2A3A",
        "product_id": "0x03E8"
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![get_platform_info])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
