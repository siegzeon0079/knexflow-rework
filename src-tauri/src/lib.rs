use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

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

fn ensure_studio_backend() {
    let addr: SocketAddr = "127.0.0.1:8080".parse().unwrap();
    if TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok() {
        log::info!("K'NEX Studio backend already responding on port 8080.");
        return;
    }

    log::info!("Attempting to spawn local Python Studio backend on port 8080...");
    let python_candidates = ["python", "python3", "py"];
    for py in python_candidates {
        let mut cmd = std::process::Command::new(py);
        cmd.args(["-m", "knexflow_library", "studio", "-p", "8080", "--no-browser"]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        if let Ok(_child) = cmd.spawn() {
            log::info!("Spawned background Studio backend with '{}'", py);
            break;
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .setup(|_app| {
            ensure_studio_backend();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_platform_info])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
