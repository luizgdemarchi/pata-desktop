#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    process::{ChildStdin, Command, Stdio},
    sync::Mutex,
};
use tauri::{menu::MenuBuilder, tray::TrayIconBuilder, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[derive(Default)]
struct Service {
    pipe: Mutex<Option<ChildStdin>>,
    latest: Mutex<Value>,
}

impl Service {
    fn send(&self, event: Value) -> Result<(), String> {
        let mut pipe = self.pipe.lock().map_err(|_| "Serviço indisponível")?;
        let writer = pipe.as_mut().ok_or("Serviço indisponível")?;
        writeln!(writer, "{event}").map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn state(service: tauri::State<Service>, revision: u64) -> Option<Value> {
    let value = service.latest.lock().ok()?;
    (value["revision"].as_u64()? != revision).then(|| value.clone())
}

#[tauri::command]
fn dispatch(
    window: tauri::WebviewWindow,
    service: tauri::State<Service>,
    event: Value,
) -> Result<(), String> {
    // Give the original application focus again before the protected-mode
    // guard checks the window and hit target a second time.
    if event["type"] == "answer" && event["allow"] == true {
        let current = service.latest.lock().map_err(|_| "Serviço indisponível")?;
        if current["prompt"]["id"] == event["id"]
            && current["prompt"]["title"] == "pata-desktop · Protegido"
        {
            window.hide().map_err(|e| e.to_string())?;
        }
    }
    service.send(event)
}

fn show(app: &tauri::AppHandle) {
    let app = app.clone();
    // WebView2 creation must not block a native menu callback.
    std::thread::spawn(move || {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        } else if tauri::WebviewWindowBuilder::from_config(&app, &app.config().app.windows[0])
            .and_then(|builder| builder.build())
            .is_err()
        {
            stop(&app);
        }
    });
}

fn stop(app: &tauri::AppHandle) {
    let _ = app.state::<Service>().send(json!({"type":"stop"}));
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(Service::default())
        .invoke_handler(tauri::generate_handler![state, dispatch])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                let _ = window.state::<Service>().send(json!({"type":"hide"}));
            }
        })
        .setup(|app| {
            let menu = MenuBuilder::new(app)
                .text("open", "Abrir Pata")
                .text("stop", "Parar tudo")
                .separator()
                .text("quit", "Sair")
                .build()?;
            let tray = TrayIconBuilder::new()
                .icon(tauri::include_image!("../../desktop/icons/pausado.png"))
                .tooltip("Pata · iniciando")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show(app),
                    "stop" => stop(app),
                    "quit" => {
                        let _ = app.state::<Service>().send(json!({"type":"quit"}));
                    }
                    _ => {}
                })
                .build(app)?;
            let shortcut = if cfg!(target_os = "macos") {
                "Command+Shift+F12"
            } else {
                "Ctrl+Shift+F12"
            };
            let registered = app
                .global_shortcut()
                .on_shortcut(shortcut, |app, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        stop(app);
                    }
                })
                .is_ok();
            let base = if cfg!(debug_assertions) {
                std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("runtime")
            } else {
                if cfg!(target_os = "linux") {
                    std::env::current_exe()?
                        .parent()
                        .expect("Diretório do Pata")
                        .join("runtime")
                } else {
                    app.path().resource_dir()?.join("runtime")
                }
            };
            let executable = if cfg!(windows) { "node.exe" } else { "node" };
            let mut command = Command::new(base.join(executable));
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }
            let mut child = command
                .arg(base.join("start.cjs"))
                .arg(if registered {
                    "registered"
                } else {
                    "unavailable"
                })
                .env_remove("NODE_OPTIONS")
                .env_remove("NODE_PATH")
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()?;
            *app.state::<Service>().pipe.lock().unwrap() = child.stdin.take();
            let output = child.stdout.take().unwrap();
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut last_prompt = None;
                let mut live = false;
                for line in BufReader::new(output).lines().map_while(Result::ok) {
                    let Ok(data) = serde_json::from_str::<Value>(&line) else {
                        break;
                    };
                    if data["activity"] == true {
                        let _ = tray.set_tooltip(Some("Pata · ação em execução"));
                        continue;
                    }
                    let active = data["active"] == true;
                    let _ = tray.set_icon(Some(if active {
                        tauri::include_image!("../../desktop/icons/liberado.png")
                    } else {
                        tauri::include_image!("../../desktop/icons/pausado.png")
                    }));
                    let _ = tray.set_tooltip(Some(format!(
                        "Pata · {}",
                        data["status"].as_str().unwrap_or("")
                    )));
                    let next = data["prompt"]["id"].as_u64();
                    let voice = !data["voice"].is_null();
                    *handle.state::<Service>().latest.lock().unwrap() = data.clone();
                    let _ = handle.emit("pata://state", &data);
                    if (next.is_some() && next != last_prompt) || (voice && !live) {
                        show(&handle);
                    }
                    last_prompt = next;
                    live = voice;
                }
                let _ = handle.emit("pata://unavailable", ());
                let _ = child.kill();
                let _ = child.wait();
                handle.exit(0);
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Falha ao iniciar o Pata")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested {
                code: None,
                ref api,
                ..
            } = event
            {
                api.prevent_exit();
            }
            if let tauri::RunEvent::Exit = event {
                let _ = app.state::<Service>().send(json!({"type":"quit"}));
            }
        });
}
