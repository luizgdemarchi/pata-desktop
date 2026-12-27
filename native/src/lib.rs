use base64::{engine::general_purpose::STANDARD, Engine};
use image::{ImageReader, RgbaImage};
use serde_json::{json, Value};
use std::io::{self, BufRead, BufReader, Cursor, Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "Resposta inválida")
}
fn frame(reader: &mut impl BufRead, max: u64) -> io::Result<Option<Value>> {
    let mut line = Vec::new();
    if reader.take(max + 1).read_until(b'\n', &mut line)? == 0 {
        return Ok(None);
    }
    if line.last() != Some(&b'\n') {
        return Err(invalid());
    }
    Ok(Some(serde_json::from_slice(&line)?))
}
fn send(out: &mut impl Write, msg: Value) -> io::Result<()> {
    writeln!(out, "{msg}")?;
    out.flush()
}

// A separate process per preview keeps snapshots out of subsequent requests.
pub fn capture(path: &Path, window: Option<u64>) -> io::Result<Value> {
    let mut child = Command::new(path)
        .args(["mcp", "--direct", "--legacy-mcp"])
        .env("DO_NOT_TRACK", "1")
        .env("CUA_TELEMETRY_ENABLED", "false")
        .env("CUA_DRIVER_RS_TELEMETRY_ENABLED", "false")
        .env("CUA_DRIVER_RS_UPDATE_CHECK", "false")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    let (tx, rx) = mpsc::channel();
    let worker = std::thread::spawn(move || {
        let mut call = |id: u32, method: &str, params: Value| -> io::Result<Value> {
            send(
                &mut input,
                json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}),
            )?;
            loop {
                let v = frame(&mut output, 64 << 20)?.ok_or_else(invalid)?;
                if v["id"] == id && v.get("method").is_none() {
                    if v.get("error").is_some() || v["result"]["isError"] == true {
                        return Err(invalid());
                    }
                    if id == 1 {
                        send(
                            &mut input,
                            json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
                        )?;
                    }
                    return v.get("result").cloned().ok_or_else(invalid);
                }
            }
        };
        let result = (|| {
            call(
                1,
                "initialize",
                json!({"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"pata-preview","version":"0.1.0"}}),
            )?;
            let list = call(
                2,
                "tools/call",
                json!({"name":"list_windows","arguments":{}}),
            )?;
            let items = list["structuredContent"]["windows"]
                .as_array()
                .ok_or_else(invalid)?;
            if let Some(id) = window {
                let pid = items
                    .iter()
                    .find(|w| w["window_id"] == id && w["minimized"] != true)
                    .and_then(|w| w["pid"].as_u64())
                    .ok_or_else(invalid)?;
                let shot = call(
                    3,
                    "tools/call",
                    json!({"name":"get_window_state","arguments":{"pid":pid,"window_id":id,"max_image_dimension":1600,"include_accessibility_tree":false}}),
                )?;
                let part = shot["content"]
                    .as_array()
                    .and_then(|a| a.iter().find(|i| i["type"] == "image"))
                    .ok_or_else(invalid)?;
                let pixels = decode(part)?;
                return encode(&pixels);
            }
            let rows: Vec<_> = items
                .iter()
                .filter_map(|w| {
                    let window = w["window_id"].as_u64()?;
                    let app = w["app_name"].as_str().unwrap_or_default();
                    Some(json!({"window": window, "app": app}))
                })
                .collect();
            Ok(json!({"type":"text","text":serde_json::to_string_pretty(&rows)?}))
        })();
        let _ = tx.send(result);
    });
    let result = rx.recv_timeout(Duration::from_secs(45));
    let _ = child.kill();
    let _ = child.wait();
    if result.is_ok() {
        let _ = worker.join();
    }
    result.map_err(|_| io::Error::from(io::ErrorKind::TimedOut))?
}

fn decode(part: &Value) -> io::Result<RgbaImage> {
    let format = match part["mimeType"].as_str() {
        Some("image/png") => image::ImageFormat::Png,
        Some("image/jpeg") => image::ImageFormat::Jpeg,
        _ => return Err(invalid()),
    };
    let data = part["data"]
        .as_str()
        .filter(|s| s.len() <= 48 << 20)
        .ok_or_else(invalid)?;
    let bytes = STANDARD.decode(data).map_err(|_| invalid())?;
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(128 << 20);
    reader.limits(limits);
    Ok(reader.decode().map_err(|_| invalid())?.into_rgba8())
}
fn encode(pixels: &RgbaImage) -> io::Result<Value> {
    let mut buffer = Cursor::new(Vec::new());
    pixels
        .write_to(&mut buffer, image::ImageFormat::Png)
        .map_err(|_| invalid())?;
    Ok(json!({"type":"image","mimeType":"image/png","data":STANDARD.encode(buffer.into_inner())}))
}

pub fn mask(part: &Value, regions: &[[f64; 4]]) -> io::Result<Value> {
    let mut pixels = decode(part)?;
    let (w, h) = (pixels.width() as f64, pixels.height() as f64);
    for &[x, y, width, height] in regions {
        if !(x >= 0.
            && y >= 0.
            && width > 0.
            && height > 0.
            && x + width <= 100.
            && y + height <= 100.)
        {
            return Err(invalid());
        }
        let left = (w * x / 100.).floor() as u32;
        let right = (w * (x + width) / 100.).ceil() as u32;
        let top = (h * y / 100.).floor() as u32;
        let bottom = (h * (y + height) / 100.).ceil() as u32;
        if left >= right || top >= bottom || right > pixels.width() || bottom > pixels.height() {
            return Err(invalid());
        }
        for row in top..bottom {
            for col in left..right {
                pixels.put_pixel(col, row, image::Rgba([0, 0, 0, 255]))
            }
        }
    }
    encode(&pixels)
}

pub fn serve(
    mut input: impl BufRead,
    mut output: impl Write,
    mut review: impl FnMut(Option<u64>) -> Option<Value>,
) -> io::Result<()> {
    let mut initialized = false;
    let mut ready = false;
    while let Some(v) = frame(&mut input, 1 << 20)? {
        if v["jsonrpc"] != "2.0" {
            return Err(invalid());
        }
        let method = v["method"].as_str().unwrap_or("");
        if v.get("id").is_none() {
            if initialized && method == "notifications/initialized" {
                ready = true
            }
            continue;
        }
        let id = &v["id"];
        let p = &v["params"];
        let result = match method {
            "ping" => json!({}),
            "initialize" if !initialized => {
                initialized = true;
                json!({"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"pata-preview","version":"0.1.0"}})
            }
            "tools/list" if ready => json!({"tools":[
                {"name":"list_windows","description":"Lista aplicativos e IDs com autorização local.","inputSchema":{"type":"object","properties":{},"additionalProperties":false}},
                {"name":"screenshot","description":"Captura uma janela com revisão local.","inputSchema":{"type":"object","properties":{"window":{"type":"integer","minimum":0}},"required":["window"],"additionalProperties":false}}
            ]}),
            "tools/call" if ready => {
                let args = &p["arguments"];
                let target = match p["name"].as_str() {
                    Some("list_windows") if p.get("arguments").is_none() || args == &json!({}) => {
                        Some(None)
                    }
                    Some("screenshot") if args.as_object().is_some_and(|a| a.len() == 1) => {
                        args["window"].as_u64().map(Some)
                    }
                    _ => None,
                };
                match target.and_then(&mut review) {
                    Some(item) => json!({"content":[item]}),
                    None => {
                        json!({"isError":true,"content":[{"type":"text","text":"Pedido inválido, recusado ou indisponível."}]})
                    }
                }
            }
            _ => {
                send(
                    &mut output,
                    json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Método indisponível"}}),
                )?;
                continue;
            }
        };
        send(
            &mut output,
            json!({"jsonrpc":"2.0","id":id,"result":result}),
        )?
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn masks_round_outwards() {
        let image = encode(&RgbaImage::from_pixel(10, 10, image::Rgba([255; 4]))).unwrap();
        let clean = decode(&mask(&image, &[[9., 0., 2., 10.]]).unwrap()).unwrap();
        assert_eq!(clean.get_pixel(1, 0).0, [0, 0, 0, 255]);
        assert_eq!(clean.get_pixel(2, 0).0, [255; 4]);
        assert!(mask(&image, &[[99., 0., 2., 1.]]).is_err());
        assert!(mask(&json!({}), &[]).is_err());
    }
    #[test]
    fn only_review_valid_calls_after_handshake() {
        let mut data = Vec::new();
        for (id, method, params) in [
            (1, "tools/call", json!({"name":"list_windows"})),
            (2, "initialize", json!({})),
            (0, "notifications/initialized", json!({})),
            (3, "tools/call", json!({"name":"click"})),
            (
                4,
                "tools/call",
                json!({"name":"screenshot","arguments":{"window":8,"pid":1}}),
            ),
            (
                5,
                "tools/call",
                json!({"name":"screenshot","arguments":{"window":8}}),
            ),
            (6, "tools/call", json!({"name":"list_windows"})),
        ] {
            let mut msg = json!({"jsonrpc":"2.0","method":method,"params":params});
            if id != 0 {
                msg["id"] = json!(id)
            }
            send(&mut data, msg).unwrap();
        }
        let mut requests = Vec::new();
        let mut out = Vec::new();
        serve(data.as_slice(), &mut out, |w| {
            requests.push(w);
            w.map(|_| json!({"type":"text","text":"ok"}))
        })
        .unwrap();
        assert_eq!(requests, [Some(8), None]);
        let rows: Vec<Value> = String::from_utf8(out)
            .unwrap()
            .lines()
            .map(|s| serde_json::from_str(s).unwrap())
            .collect();
        assert_eq!(rows[4]["result"]["content"][0]["text"], "ok");
        assert_eq!(rows[5]["result"]["isError"], true);
    }
}
