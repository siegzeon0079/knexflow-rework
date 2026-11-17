use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};

struct TrayState {
    status_item: Mutex<Option<MenuItem<tauri::Wry>>>,
}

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

#[tauri::command]
fn update_shell_state(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, TrayState>,
    title: String,
    connected: bool,
    status_label: String,
) -> Result<(), String> {
    if let Err(err) = window.set_title(&title) {
        log::warn!("Failed to set window title: {}", err);
    }

    let clean_status = if status_label.trim().is_empty() {
        if connected {
            "USB Active".to_string()
        } else {
            "Disconnected".to_string()
        }
    } else {
        status_label.trim().to_string()
    };

    if let Some(tray) = app.tray_by_id("main-tray") {
        let tooltip = format!("K'NEX Flow — {}", clean_status);
        let _ = tray.set_tooltip(Some(&tooltip));
    }

    if let Ok(guard) = state.status_item.lock() {
        if let Some(ref item) = *guard {
            let _ = item.set_text(format!("Status: {}", clean_status));
        }
    }

    Ok(())
}

#[tauri::command]
fn compile_program(app: tauri::AppHandle, payload: serde_json::Value) -> Result<serde_json::Value, String> {
    let json_input = serde_json::to_string(&payload)
        .map_err(|e| format!("Failed to serialize compile payload: {}", e))?;

    // Candidate directories for python library resolution
    let mut python_path_candidates = Vec::new();

    // 1. Current working directory ./python
    let p_cwd = std::path::PathBuf::from("python");
    if p_cwd.is_dir() {
        python_path_candidates.push(p_cwd);
    }

    // 2. Tauri bundled resource_dir/python (for NSIS/MSI installs)
    if let Ok(res_dir) = app.path().resource_dir() {
        let res_py = res_dir.join("python");
        if res_py.is_dir() {
            python_path_candidates.push(res_py);
        }
        let res_up_py = res_dir.join("_up_/python");
        if res_up_py.is_dir() {
            python_path_candidates.push(res_up_py);
        }
    }

    // 3. Relative to current executable
    if let Ok(curr) = std::env::current_exe() {
        if let Some(parent) = curr.parent() {
            let c1 = parent.join("../../../python"); // target/release -> workspace root/python
            if c1.is_dir() {
                python_path_candidates.push(c1);
            }
            let c2 = parent.join("../../python");
            if c2.is_dir() {
                python_path_candidates.push(c2);
            }
            let c3 = parent.join("python");
            if c3.is_dir() {
                python_path_candidates.push(c3);
            }
        }
    }

    if python_path_candidates.is_empty() {
        return Err("Local python/knexflow_library directory not found; use in-process KnexBytecodeCompiler.".to_string());
    }

    // Clean Windows UNC prefix \\?\ if present
    let python_path_env = python_path_candidates.first().and_then(|p| {
        p.canonicalize().ok().map(|can| {
            let s = can.to_string_lossy().to_string();
            s.trim_start_matches(r"\\?\").to_string()
        })
    });

    let python_candidates = ["python", "python3", "py"];
    let mut last_error = String::from("No Python interpreter found.");

    for py in python_candidates {
        let mut cmd = std::process::Command::new(py);
        cmd.args(["-B", "-m", "knexflow_library", "compile", "--stdin"]);
        cmd.stdin(std::process::Stdio::piped());
        cmd.stdout(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());

        if let Some(ref p_env) = python_path_env {
            cmd.env("PYTHONPATH", p_env);
        }
        cmd.env("PYTHONUTF8", "1");
        cmd.env("PYTHONDONTWRITEBYTECODE", "1");

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        match cmd.spawn() {
            Ok(mut child) => {
                if let Some(mut stdin) = child.stdin.take() {
                    use std::io::Write;
                    let _ = stdin.write_all(json_input.as_bytes());
                    let _ = stdin.flush();
                }
                match child.wait_with_output() {
                    Ok(output) => {
                        let stdout_str = String::from_utf8_lossy(&output.stdout);
                        let stderr_str = String::from_utf8_lossy(&output.stderr);
                        if output.status.success() {
                            match serde_json::from_str::<serde_json::Value>(&stdout_str) {
                                Ok(manifest) => return Ok(manifest),
                                Err(err) => return Err(format!("Failed to parse compiler output JSON: {} (raw: {})", err, stdout_str.trim())),
                            }
                        } else {
                            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&stdout_str) {
                                if let Some(e) = v.get("error").and_then(|e| e.as_str()) {
                                    return Err(e.to_string());
                                }
                            }
                            let err_msg = if !stderr_str.trim().is_empty() {
                                stderr_str.trim()
                            } else if !stdout_str.trim().is_empty() {
                                stdout_str.trim()
                            } else {
                                "Compiler process exited with error."
                            };
                            return Err(err_msg.to_string());
                        }
                    }
                    Err(err) => {
                        last_error = format!("Error waiting for compiler process '{}': {}", py, err);
                    }
                }
            }
            Err(err) => {
                last_error = format!("Failed to spawn Python interpreter '{}': {}", py, err);
            }
        }
    }

    Err(last_error)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(TrayState {
            status_item: Mutex::new(None),
        })
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .setup(|app| {
            let status_item = MenuItem::with_id(
                app,
                "tray_status",
                "Status: Disconnected",
                false,
                None::<&str>,
            )?;
            let estop_item = MenuItem::with_id(
                app,
                "tray_estop",
                "Emergency Stop (E-Stop)",
                true,
                None::<&str>,
            )?;
            let show_item = MenuItem::with_id(
                app,
                "tray_show",
                "Show Studio Window",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(
                app,
                "tray_quit",
                "Quit K'NEX Flow",
                true,
                None::<&str>,
            )?;

            if let Ok(mut guard) = app.state::<TrayState>().status_item.lock() {
                *guard = Some(status_item.clone());
            }

            let sep1 = PredefinedMenuItem::separator(app)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(
                app,
                &[&status_item, &sep1, &estop_item, &show_item, &sep2, &quit_item],
            )?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .tooltip("K'NEX Flow — Disconnected")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "tray_estop" => {
                        let _ = app.emit("knex:tray-estop", ());
                    }
                    "tray_show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "tray_quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }

            tray_builder.build(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_platform_info,
            compile_program,
            update_shell_state
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
