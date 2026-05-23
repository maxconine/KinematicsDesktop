// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{Manager, RunEvent};
use std::sync::{Arc, Mutex};
use std::process::Child;

/// Holds a handle to the Python sidecar process so we can terminate it on exit.
struct SidecarState(Arc<Mutex<Option<Child>>>);

/// Command: ping the backend health endpoint to verify it's alive.
#[tauri::command]
async fn check_backend_health() -> Result<String, String> {
    let client = reqwest::Client::new();
    match client
        .get("http://127.0.0.1:8765/health")
        .timeout(std::time::Duration::from_secs(5))
        .send()
        .await
    {
        Ok(resp) => {
            if resp.status().is_success() {
                Ok("healthy".to_string())
            } else {
                Err(format!("Backend returned status {}", resp.status()))
            }
        }
        Err(e) => Err(format!("Backend unreachable: {e}")),
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            // Spawn the Python kinematics sidecar binary
            let sidecar_command = app
                .shell()
                .sidecar("kinematics-server")
                .expect("Failed to create sidecar command");

            let (_rx, child) = sidecar_command
                .spawn()
                .expect("Failed to spawn kinematics sidecar");

            // Store the child process handle so we can kill it on exit
            app.manage(SidecarState(Arc::new(Mutex::new(Some(child)))));

            // Give the sidecar a moment to start up
            std::thread::sleep(std::time::Duration::from_millis(1500));

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![check_backend_health])
        .build(tauri::generate_context!())
        .expect("Error while building Tauri application")
        .run(|app_handle, event| {
            if let RunEvent::ExitRequested { .. } = event {
                // Kill the Python sidecar cleanly on exit
                if let Some(state) = app_handle.try_state::<SidecarState>() {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(mut child) = guard.take() {
                            let _ = child.kill();
                        }
                    }
                }
            }
        });
}
