use serde_json::{json, Value};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;
use tauri::State;

struct Request {
    id: u64,
    preview: Value,
    answer: mpsc::Sender<bool>,
}
#[derive(Clone, Default)]
struct Queue(Arc<Mutex<Option<Request>>>);

#[tauri::command]
fn pending(queue: State<Queue>, seen: u64) -> Option<Value> {
    let guard = queue.0.lock().ok()?;
    let Some(request) = guard.as_ref() else {
        return (seen != 0).then(|| json!({}));
    };
    (request.id != seen).then(|| json!({"id":request.id,"preview":request.preview}))
}

#[tauri::command]
fn decide(queue: State<Queue>, id: u64, allow: bool) {
    if let Ok(mut guard) = queue.0.lock() {
        if guard.as_ref().is_some_and(|r| r.id == id) {
            if let Some(request) = guard.take() {
                let _ = request.answer.send(allow);
            }
        }
    }
}

fn main() {
    let driver = std::env::var_os("PATA_DRIVER")
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_absolute() && p.is_file())
        .expect("Defina PATA_DRIVER com o caminho absoluto do motor.");
    let queue = Queue::default();
    tauri::Builder::default()
        .manage(queue.clone())
        .invoke_handler(tauri::generate_handler![pending, decide])
        .setup(move |app| {
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut id = 0;
                let mut ask = |preview: Value| -> Option<()> {
                    id += 1;
                    let (tx, rx) = mpsc::channel();
                    *queue.0.lock().ok()? = Some(Request {
                        id,
                        preview,
                        answer: tx,
                    });
                    let allowed = rx.recv_timeout(Duration::from_secs(60)).unwrap_or(false);
                    queue.0.lock().ok()?.take();
                    allowed.then_some(())
                };
                let result =
                    pata_core::serve(std::io::stdin().lock(), std::io::stdout(), |window| {
                        ask(json!({"type":"request","window":window}))?;
                        let mut item = pata_core::capture(&driver, window).ok()?;
                        if window.is_some() {
                            if let Some(value) = std::env::var_os("PATA_MASKS") {
                                let regions: Vec<[f64; 4]> =
                                    serde_json::from_str(value.to_str()?).ok()?;
                                if regions.is_empty() || regions.len() > 32 {
                                    return None;
                                }
                                item = pata_core::mask(&item, &regions).ok()?;
                            }
                        }
                        ask(item.clone())?;
                        Some(item)
                    });
                handle.exit(if result.is_ok() { 0 } else { 1 });
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Falha ao iniciar o Pata Preview");
}
