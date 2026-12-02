// Assissbot native Rust helper — fast UI Automation, Accessibility speech, input & wake engine.
// Protocol: JSON lines over stdin/stdout (Windows + macOS).
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::{self, BufRead, Write};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[cfg(windows)]
mod win;
#[cfg(target_os = "macos")]
mod mac;

static WRITE_LOCK: Mutex<()> = Mutex::new(());

pub fn emit(val: &Value) {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut out = io::stdout().lock();
    let _ = writeln!(out, "{}", val);
    let _ = out.flush();
}

#[derive(Deserialize)]
struct Request {
    id: Option<Value>,
    cmd: String,
    #[serde(default, rename = "excludePids")]
    exclude_pids: Vec<u32>,
    #[serde(flatten)]
    args: serde_json::Map<String, Value>,
}

#[derive(Serialize, Clone)]
pub struct ElementInfo {
    pub key: String,
    #[serde(rename = "runtimeId")]
    pub runtime_id: String,
    #[serde(rename = "controlType")]
    pub control_type: String,
    pub name: String,
    pub value: String,
    #[serde(rename = "automationId")]
    pub automation_id: String,
    #[serde(rename = "className")]
    pub class_name: String,
    #[serde(rename = "inWeb")]
    pub in_web: bool,
    pub bounds: [i32; 4],
    pub enabled: bool,
    pub focused: bool,
    pub password: bool,
    pub invokable: bool,
    pub editable: bool,
    pub scrollable: bool,
    pub checked: bool,
    pub selected: bool,
}

fn build_excludes(list: &[u32]) -> HashSet<u32> {
    let mut set: HashSet<u32> = list.iter().copied().collect();
    set.insert(std::process::id());
    set
}

fn spawn_parent_watchdog(args: &[String]) {
    for a in args {
        if let Some(raw) = a.strip_prefix("--parent-pid=") {
            if let Ok(ppid) = raw.parse::<u32>() {
                if ppid > 0 {
                    thread::spawn(move || loop {
                        thread::sleep(Duration::from_millis(1200));
                        if !is_process_alive(ppid) {
                            cleanup_and_exit(0);
                        }
                    });
                }
            }
        }
    }
}

fn is_process_alive(pid: u32) -> bool {
    #[cfg(windows)]
    {
        win::is_process_alive(pid)
    }
    #[cfg(unix)]
    {
        extern "C" {
            fn kill(pid: i32, sig: i32) -> i32;
        }
        unsafe { kill(pid as i32, 0) == 0 }
    }
}

fn cleanup_and_exit(code: i32) -> ! {
    #[cfg(windows)]
    win::shutdown();
    #[cfg(target_os = "macos")]
    mac::shutdown();
    std::process::exit(code);
}

fn dispatch(cmd: &str, args: &serde_json::Map<String, Value>, excludes: &HashSet<u32>) -> Result<Value, String> {
    let shared_excludes = Arc::new(excludes.clone());
    match cmd {
        "ping" => Ok(json!({ "pong": true, "engine": "rust" })),
        "speak" => {
            let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("");
            let rate = args.get("rate").and_then(|v| v.as_f64()).unwrap_or(1.0);
            platform_speak(text, rate)
        }
        "stopSpeak" => platform_stop_speak(),
        "windowInfo" => platform_window_info(&shared_excludes),
        "observe" => {
            let max = args.get("max").and_then(|v| v.as_u64()).unwrap_or(350) as usize;
            let hwnd = args.get("hwnd").and_then(|v| v.as_i64()).unwrap_or(0);
            platform_observe(&shared_excludes, max, hwnd)
        }
        "click" => platform_click(args),
        "setValue" => platform_set_value(args),
        "scroll" => platform_scroll(args),
        "keys" => platform_keys(args),
        "typeText" => platform_type_text(args),
        "focus" => platform_focus(args, &shared_excludes),
        "listWindows" => platform_list_windows(&shared_excludes),
        "listApps" => platform_list_apps(),
        "launch" => platform_launch(args),
        "dictate" => platform_dictate(args),
        "wakeStart" => platform_wake_start(args),
        "wakeStop" => platform_wake_stop(),
        "notificationsStart" => Ok(json!({ "watching": true })),
        "teachStart" => Ok(json!({ "recording": false })),
        "teachStop" => Ok(json!({ "recording": false })),
        other => Err(format!("Unknown command '{other}'")),
    }
}

#[cfg(windows)]
fn platform_speak(text: &str, rate: f64) -> Result<Value, String> { win::speak(text, rate) }
#[cfg(windows)]
fn platform_stop_speak() -> Result<Value, String> { win::stop_speak() }
#[cfg(windows)]
fn platform_window_info(ex: &HashSet<u32>) -> Result<Value, String> { win::window_info(ex) }
#[cfg(windows)]
fn platform_observe(ex: &HashSet<u32>, max: usize, hwnd: i64) -> Result<Value, String> { win::observe(ex, max, hwnd) }
#[cfg(windows)]
fn platform_click(args: &serde_json::Map<String, Value>) -> Result<Value, String> { win::click(args) }
#[cfg(windows)]
fn platform_set_value(args: &serde_json::Map<String, Value>) -> Result<Value, String> { win::set_value(args) }
#[cfg(windows)]
fn platform_scroll(args: &serde_json::Map<String, Value>) -> Result<Value, String> { win::scroll(args) }
#[cfg(windows)]
fn platform_keys(args: &serde_json::Map<String, Value>) -> Result<Value, String> { win::keys(args) }
#[cfg(windows)]
fn platform_type_text(args: &serde_json::Map<String, Value>) -> Result<Value, String> { win::type_text(args) }
#[cfg(windows)]
fn platform_focus(args: &serde_json::Map<String, Value>, ex: &HashSet<u32>) -> Result<Value, String> { win::focus(args, ex) }
#[cfg(windows)]
fn platform_list_windows(ex: &HashSet<u32>) -> Result<Value, String> { win::list_windows(ex) }
#[cfg(windows)]
fn platform_list_apps() -> Result<Value, String> { win::list_apps() }
#[cfg(windows)]
fn platform_launch(args: &serde_json::Map<String, Value>) -> Result<Value, String> { win::launch(args) }
#[cfg(windows)]
fn platform_dictate(args: &serde_json::Map<String, Value>) -> Result<Value, String> { win::dictate(args) }
#[cfg(windows)]
fn platform_wake_start(args: &serde_json::Map<String, Value>) -> Result<Value, String> { win::wake_start(args) }
#[cfg(windows)]
fn platform_wake_stop() -> Result<Value, String> { win::wake_stop() }

#[cfg(target_os = "macos")]
fn platform_speak(text: &str, rate: f64) -> Result<Value, String> { mac::speak(text, rate) }
#[cfg(target_os = "macos")]
fn platform_stop_speak() -> Result<Value, String> { mac::stop_speak() }
#[cfg(target_os = "macos")]
fn platform_window_info(ex: &HashSet<u32>) -> Result<Value, String> { mac::window_info(ex) }
#[cfg(target_os = "macos")]
fn platform_observe(ex: &HashSet<u32>, max: usize, hwnd: i64) -> Result<Value, String> { mac::observe(ex, max, hwnd) }
#[cfg(target_os = "macos")]
fn platform_click(args: &serde_json::Map<String, Value>) -> Result<Value, String> { mac::click(args) }
#[cfg(target_os = "macos")]
fn platform_set_value(args: &serde_json::Map<String, Value>) -> Result<Value, String> { mac::set_value(args) }
#[cfg(target_os = "macos")]
fn platform_scroll(args: &serde_json::Map<String, Value>) -> Result<Value, String> { mac::scroll(args) }
#[cfg(target_os = "macos")]
fn platform_keys(args: &serde_json::Map<String, Value>) -> Result<Value, String> { mac::keys(args) }
#[cfg(target_os = "macos")]
fn platform_type_text(args: &serde_json::Map<String, Value>) -> Result<Value, String> { mac::type_text(args) }
#[cfg(target_os = "macos")]
fn platform_focus(args: &serde_json::Map<String, Value>, ex: &HashSet<u32>) -> Result<Value, String> { mac::focus(args, ex) }
#[cfg(target_os = "macos")]
fn platform_list_windows(ex: &HashSet<u32>) -> Result<Value, String> { mac::list_windows(ex) }
#[cfg(target_os = "macos")]
fn platform_list_apps() -> Result<Value, String> { mac::list_apps() }
#[cfg(target_os = "macos")]
fn platform_launch(args: &serde_json::Map<String, Value>) -> Result<Value, String> { mac::launch(args) }
#[cfg(target_os = "macos")]
fn platform_dictate(_args: &serde_json::Map<String, Value>) -> Result<Value, String> { Ok(json!({ "text": "", "confidence": 0, "culture": "en-US" })) }
#[cfg(target_os = "macos")]
fn platform_wake_start(_args: &serde_json::Map<String, Value>) -> Result<Value, String> { Ok(json!({ "listening": true, "culture": "en-US" })) }
#[cfg(target_os = "macos")]
fn platform_wake_stop() -> Result<Value, String> { Ok(json!({ "listening": false })) }

fn main() {
    let args: Vec<String> = std::env::args().collect();
    spawn_parent_watchdog(&args);

    #[cfg(windows)]
    win::init();

    emit(&json!({ "event": "ready", "pid": std::process::id(), "engine": "rust" }));

    let stdin = io::stdin();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        match serde_json::from_str::<Request>(trimmed) {
            Ok(req) => {
                let ex = build_excludes(&req.exclude_pids);
                match dispatch(&req.cmd, &req.args, &ex) {
                    Ok(res) => emit(&json!({ "id": req.id, "ok": true, "result": res })),
                    Err(err) => emit(&json!({ "id": req.id, "ok": false, "error": err })),
                }
            }
            Err(e) => emit(&json!({ "id": Value::Null, "ok": false, "error": format!("Invalid JSON: {e}") })),
        }
    }
    cleanup_and_exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn excludes_always_contains_self() {
        let set = build_excludes(&[1234, 5678]);
        assert!(set.contains(&1234));
        assert!(set.contains(&std::process::id()));
    }

    #[test]
    fn unknown_command_returns_err() {
        let ex = HashSet::new();
        let args = serde_json::Map::new();
        let res = dispatch("nonexistent_cmd", &args, &ex);
        assert!(res.is_err());
    }
}
