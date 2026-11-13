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
fn compile_program(payload: serde_json::Value) -> Result<serde_json::Value, String> {
    let json_input = serde_json::to_string(&payload)
        .map_err(|e| format!("Failed to serialize compile payload: {}", e))?;

    // Candidate directories for python library resolution
    let mut python_path_candidates = Vec::new();

    // 1. Current working directory ./python
    let p_cwd = std::path::PathBuf::from("python");
    if p_cwd.is_dir() {
        python_path_candidates.push(p_cwd);
    }

    // 2. Relative to current executable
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
        cmd.args(["-m", "knexflow_library", "compile", "--stdin"]);
        cmd.stdin(std::process::Stdio::piped());
        cmd.stdout(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());

        if let Some(ref p_env) = python_path_env {
            cmd.env("PYTHONPATH", p_env);
        }
        cmd.env("PYTHONUTF8", "1");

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
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![get_platform_info, compile_program])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
