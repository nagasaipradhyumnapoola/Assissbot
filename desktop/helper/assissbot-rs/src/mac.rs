// macOS native implementation in Rust: AXUIElement Accessibility + CGEvent + /usr/bin/say TTS.
#![cfg(target_os = "macos")]
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::ffi::{c_void, CStr, CString};
use std::fs;
use std::process::{Child, Command};
use std::sync::Mutex;

type CFTypeRef = *const c_void;
type CFStringRef = *const c_void;
type CFArrayRef = *const c_void;
type CFAllocatorRef = *const c_void;
type AXUIElementRef = *const c_void;
type AXValueRef = *const c_void;
type CGEventRef = *const c_void;
type CGEventSourceRef = *const c_void;

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct CGPoint { x: f64, y: f64 }
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct CGSize { width: f64, height: f64 }

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn AXUIElementCreateApplication(pid: i32) -> AXUIElementRef;
    fn AXUIElementCopyAttributeValue(element: AXUIElementRef, attribute: CFStringRef, value: *mut CFTypeRef) -> i32;
    fn AXUIElementSetAttributeValue(element: AXUIElementRef, attribute: CFStringRef, value: CFTypeRef) -> i32;
    fn AXUIElementPerformAction(element: AXUIElementRef, action: CFStringRef) -> i32;
    fn AXValueGetValue(value: AXValueRef, the_type: i32, value_ptr: *mut c_void) -> bool;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRetain(cf: CFTypeRef) -> CFTypeRef;
    fn CFRelease(cf: CFTypeRef);
    fn CFGetTypeID(cf: CFTypeRef) -> usize;
    fn CFStringGetTypeID() -> usize;
    fn CFArrayGetTypeID() -> usize;
    fn CFBooleanGetTypeID() -> usize;
    fn CFBooleanGetValue(boolean: CFTypeRef) -> bool;
    fn CFStringCreateWithCString(alloc: CFAllocatorRef, c_str: *const i8, encoding: u32) -> CFStringRef;
    fn CFStringGetCString(the_string: CFStringRef, buffer: *mut i8, buffer_size: isize, encoding: u32) -> bool;
    fn CFArrayGetCount(the_array: CFArrayRef) -> isize;
    fn CFArrayGetValueAtIndex(the_array: CFArrayRef, idx: isize) -> CFTypeRef;
    static kCFBooleanTrue: CFTypeRef;
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventSourceCreate(state_id: i32) -> CGEventSourceRef;
    fn CGEventCreateKeyboardEvent(source: CGEventSourceRef, virtual_key: u16, key_down: bool) -> CGEventRef;
    fn CGEventSetFlags(event: CGEventRef, flags: u64);
    fn CGEventKeyboardSetUnicodeString(event: CGEventRef, string_length: usize, unicode_string: *const u16);
    fn CGEventCreateScrollWheelEvent2(source: CGEventSourceRef, units: u32, wheel_count: u32, wheel1: i32, wheel2: i32, wheel3: i32) -> CGEventRef;
    fn CGEventCreateMouseEvent(source: CGEventSourceRef, mouse_type: u32, mouse_cursor_position: CGPoint, mouse_button: u32) -> CGEventRef;
    fn CGEventPost(tap: u32, event: CGEventRef);
}

const K_CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;
const K_AX_VALUE_CGPOINT_TYPE: i32 = 1;
const K_AX_VALUE_CGSIZE_TYPE: i32 = 2;

static SAY_CHILD: Mutex<Option<Child>> = Mutex::new(None);
static ELEMENT_CACHE: Mutex<Vec<(String, usize)>> = Mutex::new(Vec::new());

fn cf_str(s: &str) -> CFStringRef {
    let c = CString::new(s).unwrap_or_default();
    unsafe { CFStringCreateWithCString(std::ptr::null(), c.as_ptr(), K_CF_STRING_ENCODING_UTF8) }
}

fn from_cf_string(cf: CFTypeRef) -> String {
    if cf.is_null() { return String::new(); }
    unsafe {
        if CFGetTypeID(cf) != CFStringGetTypeID() { return String::new(); }
        let mut buf = vec![0i8; 2048];
        if CFStringGetCString(cf, buf.as_mut_ptr(), buf.len() as isize, K_CF_STRING_ENCODING_UTF8) {
            CStr::from_ptr(buf.as_ptr()).to_string_lossy().into_owned()
        } else {
            String::new()
        }
    }
}

fn ax_attr(el: AXUIElementRef, name: &str) -> Option<CFTypeRef> {
    let key = cf_str(name);
    let mut val: CFTypeRef = std::ptr::null();
    let err = unsafe { AXUIElementCopyAttributeValue(el, key, &mut val) };
    unsafe { CFRelease(key); }
    if err == 0 && !val.is_null() { Some(val) } else { None }
}

fn ax_string(el: AXUIElementRef, name: &str) -> String {
    let Some(val) = ax_attr(el, name) else { return String::new() };
    let s = from_cf_string(val);
    unsafe { CFRelease(val); }
    s
}

fn ax_bool(el: AXUIElementRef, name: &str) -> bool {
    let Some(val) = ax_attr(el, name) else { return false };
    let b = unsafe { CFGetTypeID(val) == CFBooleanGetTypeID() && CFBooleanGetValue(val) };
    unsafe { CFRelease(val); }
    b
}

fn ax_rect(el: AXUIElementRef) -> [i32; 4] {
    let mut pt = CGPoint::default();
    let mut sz = CGSize::default();
    if let Some(pos) = ax_attr(el, "AXPosition") {
        unsafe {
            AXValueGetValue(pos, K_AX_VALUE_CGPOINT_TYPE, &mut pt as *mut _ as *mut c_void);
            CFRelease(pos);
        }
    }
    if let Some(size) = ax_attr(el, "AXSize") {
        unsafe {
            AXValueGetValue(size, K_AX_VALUE_CGSIZE_TYPE, &mut sz as *mut _ as *mut c_void);
            CFRelease(size);
        }
    }
    [pt.x as i32, pt.y as i32, (pt.x + sz.width) as i32, (pt.y + sz.height) as i32]
}

fn map_role(r: &str) -> &'static str {
    match r {
        "AXButton" | "AXPopUpButton" | "AXMenuButton" => "Button",
        "AXMenuItem" | "AXMenu" => "MenuItem",
        "AXMenuBar" | "AXMenuBarItem" => "MenuBar",
        "AXTextField" | "AXTextArea" | "AXSearchField" | "AXComboBox" => "Edit",
        "AXStaticText" => "Text",
        "AXLink" => "Hyperlink",
        "AXImage" => "Image",
        "AXCheckBox" => "CheckBox",
        "AXRadioButton" => "RadioButton",
        "AXList" | "AXOutline" => "List",
        "AXTable" => "Table",
        "AXWindow" | "AXSheet" | "AXDialog" => "Window",
        "AXTabGroup" | "AXTab" => "TabItem",
        "AXProgressIndicator" => "ProgressBar",
        "AXSlider" => "Slider",
        _ => "Pane",
    }
}

pub fn speak(text: &str, rate: f64) -> Result<Value, String> {
    let _ = stop_speak();
    let clean = text.trim();
    if clean.is_empty() { return Ok(json!({ "speaking": false })); }
    let wpm = ((rate.clamp(0.5, 2.0)) * 195.0).round() as i32;
    let child = Command::new("/usr/bin/say")
        .arg("-r").arg(wpm.to_string())
        .arg(clean)
        .spawn()
        .map_err(|e| format!("say failed: {e}"))?;
    *SAY_CHILD.lock().unwrap() = Some(child);
    Ok(json!({ "speaking": true }))
}

pub fn stop_speak() -> Result<Value, String> {
    if let Some(mut c) = SAY_CHILD.lock().unwrap().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
    Ok(json!({ "speaking": false }))
}

pub fn shutdown() {
    let _ = stop_speak();
}

fn running_gui_apps(ex: &HashSet<u32>) -> Vec<(u32, String)> {
    let script = "tell application \"System Events\" to get {unix id, name} of (every application process whose background only is false)";
    let Ok(out) = Command::new("/usr/bin/osascript").arg("-e").arg(script).output() else { return vec![]; };
    let text = String::from_utf8_lossy(&out.stdout);
    let parts: Vec<&str> = text.trim().split(", ").collect();
    if parts.is_empty() { return vec![]; }
    let half = parts.len() / 2;
    let mut apps = Vec::new();
    for i in 0..half {
        if let Ok(pid) = parts[i].trim().parse::<u32>() {
            if !ex.contains(&pid) {
                apps.push((pid, parts[half + i].trim().to_string()));
            }
        }
    }
    apps
}

fn frontmost_app(ex: &HashSet<u32>) -> Option<(u32, String)> {
    let script = "tell application \"System Events\" to get {unix id, name} of first application process whose frontmost is true";
    if let Ok(out) = Command::new("/usr/bin/osascript").arg("-e").arg(script).output() {
        let text = String::from_utf8_lossy(&out.stdout);
        let parts: Vec<&str> = text.trim().split(", ").collect();
        if parts.len() == 2 {
            if let Ok(pid) = parts[0].trim().parse::<u32>() {
                if !ex.contains(&pid) {
                    return Some((pid, parts[1].trim().to_string()));
                }
            }
        }
    }
    running_gui_apps(ex).into_iter().next()
}

pub fn window_info(ex: &HashSet<u32>) -> Result<Value, String> {
    let Some((pid, name)) = frontmost_app(ex) else {
        return Ok(json!({ "hwnd": 0, "title": "", "process": "", "pid": 0 }));
    };
    let app_el = unsafe { AXUIElementCreateApplication(pid as i32) };
    let mut title = name.clone();
    if let Some(win) = ax_attr(app_el, "AXFocusedWindow") {
        let wt = ax_string(win, "AXTitle");
        if !wt.is_empty() { title = wt; }
        unsafe { CFRelease(win); }
    }
    unsafe { CFRelease(app_el); }
    Ok(json!({ "hwnd": pid, "title": title, "process": name.to_lowercase(), "pid": pid }))
}

pub fn observe(ex: &HashSet<u32>, max: usize, hwnd: i64) -> Result<Value, String> {
    if !unsafe { AXIsProcessTrusted() } {
        return Err("Grant Accessibility permission to Assissbot in System Settings → Privacy & Security → Accessibility.".into());
    }
    let target = if hwnd > 0 {
        Some((hwnd as u32, running_gui_apps(ex).into_iter().find(|(p, _)| *p == hwnd as u32).map(|(_, n)| n).unwrap_or_default()))
    } else {
        frontmost_app(ex)
    };
    let Some((pid, name)) = target else {
        return Ok(json!({ "hwnd": 0, "title": "", "process": "", "pid": 0, "elements": [] }));
    };

    let mut cache = ELEMENT_CACHE.lock().unwrap();
    for (_, ptr) in cache.drain(..) {
        unsafe { CFRelease(ptr as CFTypeRef); }
    }

    let app_el = unsafe { AXUIElementCreateApplication(pid as i32) };
    let root = ax_attr(app_el, "AXFocusedWindow").unwrap_or(app_el);
    let wt = ax_string(root, "AXTitle");
    let title = if wt.is_empty() { name.clone() } else { wt };

    let mut out = Vec::new();
    let mut queue = std::collections::VecDeque::new();
    queue.push_back((root, "0".to_string()));
    let mut seen = 0usize;

    while let Some((el, path)) = queue.pop_front() {
        if out.len() >= max || seen >= max * 4 { break; }
        seen += 1;
        let role = ax_string(el, "AXRole");
        let t = ax_string(el, "AXTitle");
        let d = ax_string(el, "AXDescription");
        let label = if !t.is_empty() { t } else { d };
        let is_pwd = role == "AXTextField" && ax_string(el, "AXSubrole") == "AXSecureTextField";
        let value = if is_pwd { String::new() } else { ax_string(el, "AXValue") };
        let editable = matches!(role.as_str(), "AXTextField" | "AXTextArea" | "AXSearchField" | "AXComboBox");
        let invokable = matches!(role.as_str(), "AXButton" | "AXMenuItem" | "AXLink" | "AXCheckBox" | "AXRadioButton" | "AXTab" | "AXPopUpButton");
        let focused = ax_bool(el, "AXFocused");

        if !label.is_empty() || editable || invokable || focused {
            let rid = format!("ax:{path}");
            // Keep retained pointer if we already own or clone? AXChildren items are retained when copied; keep root retained separately
            out.push(crate::ElementInfo {
                key: rid.clone(),
                runtime_id: rid.clone(),
                control_type: map_role(&role).to_string(),
                name: label,
                value,
                automation_id: ax_string(el, "AXIdentifier"),
                class_name: role.clone(),
                in_web: role == "AXWebArea",
                bounds: ax_rect(el),
                enabled: ax_bool(el, "AXEnabled"),
                focused,
                password: is_pwd,
                invokable,
                editable,
                scrollable: role == "AXScrollArea",
                checked: false,
                selected: ax_bool(el, "AXSelected"),
            });
            unsafe { CFRetain(el); }
            cache.push((rid, el as usize));
        }

        if let Some(arr) = ax_attr(el, "AXChildren") {
            unsafe {
                if CFGetTypeID(arr) == CFArrayGetTypeID() {
                    let count = CFArrayGetCount(arr).min(60);
                    for i in 0..count {
                        let ch = CFArrayGetValueAtIndex(arr, i);
                        if !ch.is_null() {
                            CFRetain(ch);
                            queue.push_back((ch, format!("{path}.{i}")));
                        }
                    }
                }
                CFRelease(arr);
            }
        }
        unsafe { CFRelease(el); }
    }
    for (el, _) in queue {
        unsafe { CFRelease(el); }
    }
    if root != app_el {
        unsafe { CFRelease(app_el); }
    }

    Ok(json!({ "hwnd": pid, "title": title, "process": name.to_lowercase(), "pid": pid, "elements": out }))
}

pub fn click(args: &Map<String, Value>) -> Result<Value, String> {
    let rid = args.get("runtimeId").and_then(|v| v.as_str()).unwrap_or("");
    if let Some(ptr) = ELEMENT_CACHE.lock().unwrap().iter().find(|(k, _)| k == rid).map(|(_, p)| *p) {
        let act = cf_str("AXPress");
        let err = unsafe { AXUIElementPerformAction(ptr as AXUIElementRef, act) };
        unsafe { CFRelease(act); }
        if err == 0 {
            return Ok(json!({ "method": "ax-press" }));
        }
    }
    if let Some(bounds) = args.get("bounds").and_then(|v| v.as_array()) {
        if bounds.len() == 4 {
            let x = ((bounds[0].as_f64().unwrap_or(0.0) + bounds[2].as_f64().unwrap_or(0.0)) / 2.0) as f64;
            let y = ((bounds[1].as_f64().unwrap_or(0.0) + bounds[3].as_f64().unwrap_or(0.0)) / 2.0) as f64;
            unsafe {
                let src = CGEventSourceCreate(1);
                let pt = CGPoint { x, y };
                let down = CGEventCreateMouseEvent(src, 1, pt, 0);
                let up = CGEventCreateMouseEvent(src, 2, pt, 0);
                CGEventPost(0, down);
                CGEventPost(0, up);
                CFRelease(down); CFRelease(up); CFRelease(src);
            }
            return Ok(json!({ "method": "cgevent-click" }));
        }
    }
    Ok(json!({ "method": "missing" }))
}

pub fn set_value(args: &Map<String, Value>) -> Result<Value, String> {
    let rid = args.get("runtimeId").and_then(|v| v.as_str()).unwrap_or("");
    let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("");
    if let Some(ptr) = ELEMENT_CACHE.lock().unwrap().iter().find(|(k, _)| k == rid).map(|(_, p)| *p) {
        let f_key = cf_str("AXFocused");
        let v_key = cf_str("AXValue");
        let cf_val = cf_str(text);
        unsafe {
            AXUIElementSetAttributeValue(ptr as AXUIElementRef, f_key, kCFBooleanTrue);
            let err = AXUIElementSetAttributeValue(ptr as AXUIElementRef, v_key, cf_val);
            CFRelease(f_key); CFRelease(v_key); CFRelease(cf_val);
            if err == 0 { return Ok(json!({ "ok": true })); }
        }
    }
    type_text(args)
}

pub fn scroll(args: &Map<String, Value>) -> Result<Value, String> {
    let dir = args.get("direction").and_then(|v| v.as_str()).unwrap_or("down");
    let delta = if dir == "up" { 8 } else { -8 };
    unsafe {
        let ev = CGEventCreateScrollWheelEvent2(std::ptr::null(), 1, 1, delta, 0, 0);
        if !ev.is_null() {
            CGEventPost(0, ev);
            CFRelease(ev);
        }
    }
    Ok(json!({ "method": "cgevent" }))
}

fn key_code(k: &str) -> Option<u16> {
    Some(match k {
        "a" => 0, "s" => 1, "d" => 2, "f" => 3, "h" => 4, "g" => 5, "z" => 6, "x" => 7, "c" => 8, "v" => 9,
        "b" => 11, "q" => 12, "w" => 13, "e" => 14, "r" => 15, "y" => 16, "t" => 17, "1" => 18, "2" => 19,
        "3" => 20, "4" => 21, "6" => 22, "5" => 23, "9" => 25, "7" => 26, "8" => 28, "0" => 29,
        "o" => 31, "u" => 32, "i" => 34, "p" => 35, "enter" | "return" => 36, "l" => 37, "j" => 38,
        "k" => 40, "n" => 45, "m" => 46, "tab" => 48, "space" => 49, "backspace" => 51, "esc" | "escape" => 53,
        "f5" => 96, "f6" => 97, "home" => 115, "pageup" => 116, "end" => 119, "pagedown" => 121,
        "left" => 123, "right" => 124, "down" => 125, "up" => 126,
        _ => return None,
    })
}

pub fn keys(args: &Map<String, Value>) -> Result<Value, String> {
    let raw = args.get("keys").and_then(|v| v.as_str()).unwrap_or("");
    let mut flags: u64 = 0;
    let mut main = String::new();
    for p in raw.to_lowercase().split('+').map(str::trim) {
        match p {
            "cmd" | "command" | "meta" | "win" => flags |= 0x0010_0000,
            "ctrl" | "control" => flags |= 0x0004_0000,
            "alt" | "option" => flags |= 0x0008_0000,
            "shift" => flags |= 0x0002_0000,
            other => main = other.to_string(),
        }
    }
    let Some(code) = key_code(&main) else { return Ok(json!({ "ok": false })); };
    unsafe {
        let src = CGEventSourceCreate(1);
        let down = CGEventCreateKeyboardEvent(src, code, true);
        let up = CGEventCreateKeyboardEvent(src, code, false);
        CGEventSetFlags(down, flags);
        CGEventSetFlags(up, flags);
        CGEventPost(0, down);
        CGEventPost(0, up);
        CFRelease(down); CFRelease(up); CFRelease(src);
    }
    Ok(json!({ "ok": true }))
}

pub fn type_text(args: &Map<String, Value>) -> Result<Value, String> {
    let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("");
    unsafe {
        let src = CGEventSourceCreate(1);
        for u in text.encode_utf16() {
            let down = CGEventCreateKeyboardEvent(src, 0, true);
            let up = CGEventCreateKeyboardEvent(src, 0, false);
            CGEventKeyboardSetUnicodeString(down, 1, &u);
            CGEventKeyboardSetUnicodeString(up, 1, &u);
            CGEventPost(0, down);
            CGEventPost(0, up);
            CFRelease(down); CFRelease(up);
        }
        CFRelease(src);
    }
    Ok(json!({ "ok": true }))
}

pub fn focus(args: &Map<String, Value>, ex: &HashSet<u32>) -> Result<Value, String> {
    let query = args.get("query").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
    let hwnd = args.get("hwnd").and_then(|v| v.as_i64()).unwrap_or(0) as u32;
    let apps = running_gui_apps(ex);
    let target = if hwnd > 0 {
        apps.into_iter().find(|(p, _)| *p == hwnd)
    } else {
        apps.into_iter().find(|(_, n)| n.to_lowercase().contains(&query))
    };
    let Some((_, name)) = target else { return Ok(json!({ "title": "", "focused": false })); };
    let script = format!("tell application \"{}\" to activate", name.replace('"', "\\\""));
    let ok = Command::new("/usr/bin/osascript").arg("-e").arg(script).status().map(|s| s.success()).unwrap_or(false);
    Ok(json!({ "title": name, "focused": ok }))
}

pub fn list_windows(ex: &HashSet<u32>) -> Result<Value, String> {
    let list: Vec<Value> = running_gui_apps(ex).into_iter().map(|(pid, name)| {
        json!({ "hwnd": pid, "title": name, "process": name.to_lowercase() })
    }).collect();
    Ok(Value::Array(list))
}

pub fn list_apps() -> Result<Value, String> {
    let mut apps = Vec::new();
    for dir in ["/Applications", "/System/Applications"] {
        if let Ok(entries) = fs::read_dir(dir) {
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                if let Some(stem) = name.strip_suffix(".app") {
                    apps.push(Value::String(stem.to_string()));
                }
            }
        }
    }
    Ok(Value::Array(apps))
}

pub fn launch(args: &Map<String, Value>) -> Result<Value, String> {
    let target = args.get("target").and_then(|v| v.as_str()).unwrap_or("");
    let _ = Command::new("/usr/bin/open").arg("-a").arg(target).status();
    Ok(json!({ "launched": target }))
}
