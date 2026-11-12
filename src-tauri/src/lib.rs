use std::io::{Read, Write};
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

fn is_studio_alive() -> bool {
    let addr: SocketAddr = "127.0.0.1:8080".parse().unwrap();
    let mut stream = match TcpStream::connect_timeout(&addr, Duration::from_millis(300)) {
        Ok(s) => s,
        Err(_) => return false,
    };
    stream.set_read_timeout(Some(Duration::from_millis(300))).ok();
    if stream.write_all(b"GET /api/info HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n").is_err() {
        return false;
    }
    let mut buf = [0u8; 128];
    match stream.read(&mut buf) {
        Ok(n) if n > 0 => {
            let resp = String::from_utf8_lossy(&buf[..n]);
            resp.contains("200 OK") || resp.contains("K'NEX")
        }
        _ => false,
    }
}

fn ensure_studio_backend() {
    if is_studio_alive() {
        log::info!("K'NEX Studio backend already responding on port 8080.");
        return;
    }

    log::info!("Attempting to spawn local Python Studio backend on port 8080...");
    let python_candidates = ["python", "python3", "py"];
    let mut spawned = false;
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
            spawned = true;
            break;
        }
    }

    if spawned {
        for _ in 0..10 {
            std::thread::sleep(Duration::from_millis(200));
            if is_studio_alive() {
                log::info!("Local Python Studio backend is now active on port 8080.");
                break;
            }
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
