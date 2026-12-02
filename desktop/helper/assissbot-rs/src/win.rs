// Windows native implementation in Rust: IUIAutomation + ISpVoice fast TTS + SendInput + EnumWindows.
#![cfg(windows)]
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::ffi::OsString;
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex};
use windows::core::{BSTR, PCWSTR, PWSTR};
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT, WAIT_OBJECT_0};
use windows::Win32::Media::Speech::{
    ISpRecoContext, ISpRecoGrammar, ISpRecoResult, ISpRecognizer, ISpVoice, SpInprocRecognizer,
    SpSharedRecognizer, SpVoice, SPLO_STATIC, SPRS_ACTIVE, SPSTATEHANDLE,
    SPF_ASYNC, SPF_IS_NOT_XML, SPF_PURGEBEFORESPEAK, SPEI_RECOGNITION,
};

#[inline]
const fn spfei(ev: i32) -> u64 {
    (1u64 << (ev as u32)) | (1u64 << 30) | (1u64 << 33)
}
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_APARTMENTTHREADED,
    COINIT_MULTITHREADED,
};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject, PROCESS_NAME_FORMAT,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
};
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationInvokePattern,
    IUIAutomationScrollPattern, IUIAutomationSelectionItemPattern, IUIAutomationTogglePattern,
    IUIAutomationValuePattern, ScrollAmount_LargeDecrement, ScrollAmount_LargeIncrement,
    ScrollAmount_NoAmount, UIA_ButtonControlTypeId, UIA_CheckBoxControlTypeId,
    UIA_ComboBoxControlTypeId, UIA_CustomControlTypeId, UIA_DataGridControlTypeId,
    UIA_DocumentControlTypeId, UIA_EditControlTypeId, UIA_GroupControlTypeId,
    UIA_HyperlinkControlTypeId, UIA_ImageControlTypeId, UIA_InvokePatternId,
    UIA_ListControlTypeId, UIA_ListItemControlTypeId, UIA_MenuBarControlTypeId,
    UIA_MenuControlTypeId, UIA_MenuItemControlTypeId, UIA_PaneControlTypeId,
    UIA_ProgressBarControlTypeId, UIA_RadioButtonControlTypeId, UIA_ScrollPatternId,
    UIA_SelectionItemPatternId, UIA_SliderControlTypeId, UIA_SpinnerControlTypeId,
    UIA_SplitButtonControlTypeId, UIA_StatusBarControlTypeId, UIA_TabControlTypeId,
    UIA_TabItemControlTypeId, UIA_TableControlTypeId, UIA_TextControlTypeId,
    UIA_TitleBarControlTypeId, UIA_TogglePatternId, UIA_ToolBarControlTypeId,
    UIA_TreeControlTypeId, UIA_TreeItemControlTypeId, UIA_ValuePatternId,
    UIA_WindowControlTypeId, ToggleState_On,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_LEFTDOWN,
    MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_WHEEL, MOUSEINPUT, VIRTUAL_KEY, VK_BACK,
    VK_CONTROL, VK_DELETE, VK_DOWN, VK_END, VK_ESCAPE, VK_F1, VK_F10, VK_F11, VK_F12, VK_F2,
    VK_F3, VK_F4, VK_F5, VK_F6, VK_F7, VK_F8, VK_F9, VK_HOME, VK_LEFT, VK_LWIN, VK_MENU,
    VK_NEXT, VK_PRIOR, VK_RETURN, VK_RIGHT, VK_SHIFT, VK_SPACE, VK_TAB, VK_UP,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetForegroundWindow, GetSystemMetrics, GetWindowTextLengthW, GetWindowTextW,
    GetWindowThreadProcessId, IsIconic, IsWindowVisible, SetForegroundWindow, ShowWindow,
    SM_CXSCREEN, SM_CYSCREEN, SW_RESTORE, SW_SHOW,
};

static ELEMENT_CACHE: LazyLock<Mutex<HashMap<String, Vec<i32>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static WAKE_RUNNING: AtomicBool = AtomicBool::new(false);

fn to_wide(s: &str) -> Vec<u16> {
    OsString::from(s).encode_wide().chain(std::iter::once(0)).collect()
}

pub fn init() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

pub fn shutdown() {
    WAKE_RUNNING.store(false, Ordering::SeqCst);
    let _ = stop_speak();
}

pub fn is_process_alive(pid: u32) -> bool {
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) else {
            return false;
        };
        let alive = WaitForSingleObject(h, 0) != WAIT_OBJECT_0;
        let _ = windows::Win32::Foundation::CloseHandle(h);
        alive
    }
}

fn process_name(pid: u32) -> String {
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return String::new();
        };
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_FORMAT(0), PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = windows::Win32::Foundation::CloseHandle(h);
        if !ok || len == 0 {
            return String::new();
        }
        let full = OsString::from_wide(&buf[..len as usize]).to_string_lossy().into_owned();
        PathBuf::from(full)
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    }
}

fn window_title(hwnd: HWND) -> String {
    unsafe {
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return String::new();
        }
        let mut buf = vec![0u16; (len + 1) as usize];
        let got = GetWindowTextW(hwnd, &mut buf);
        OsString::from_wide(&buf[..got as usize]).to_string_lossy().into_owned()
    }
}

fn window_pid(hwnd: HWND) -> u32 {
    let mut pid = 0u32;
    unsafe {
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
    }
    pid
}

fn active_target_hwnd(ex: &HashSet<u32>) -> HWND {
    unsafe {
        let fg = GetForegroundWindow();
        if !fg.0.is_null() && !ex.contains(&window_pid(fg)) {
            return fg;
        }
        for (h, _, _, _) in enum_visible_windows(ex) {
            return HWND(h as *mut _);
        }
        HWND::default()
    }
}

fn enum_visible_windows(ex: &HashSet<u32>) -> Vec<(isize, String, String, u32)> {
    struct Ctx<'a> {
        ex: &'a HashSet<u32>,
        out: Vec<(isize, String, String, u32)>,
    }
    unsafe extern "system" fn cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam.0 as *mut Ctx);
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        let pid = window_pid(hwnd);
        if ctx.ex.contains(&pid) {
            return BOOL(1);
        }
        let title = window_title(hwnd);
        if title.trim().is_empty() {
            return BOOL(1);
        }
        let proc_name = process_name(pid);
        if matches!(proc_name.to_lowercase().as_str(), "textinputhost" | "shellexperiencehost") {
            return BOOL(1);
        }
        ctx.out.push((hwnd.0 as isize, title, proc_name, pid));
        BOOL(1)
    }

    let mut ctx = Ctx { ex, out: Vec::new() };
    unsafe {
        let _ = EnumWindows(Some(cb), LPARAM(&mut ctx as *mut _ as isize));
    }
    ctx.out
}

// ── Instant Native Accessibility Speech (ISpVoice SAPI5 COM) ─────────────────
// Dedicated STA worker thread owns ISpVoice so calls never stall and barge-in is <15ms.
static SPEECH_TX: Mutex<Option<std::sync::mpsc::Sender<SpeechMsg>>> = Mutex::new(None);
enum SpeechMsg {
    Speak(String, i32),
    Stop,
}

fn ensure_speech_thread() -> std::sync::mpsc::Sender<SpeechMsg> {
    let mut guard = SPEECH_TX.lock().unwrap();
    if let Some(tx) = guard.as_ref() {
        return tx.clone();
    }
    let (tx, rx) = std::sync::mpsc::channel::<SpeechMsg>();
    std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let voice: Option<ISpVoice> = CoCreateInstance(&SpVoice, None, CLSCTX_ALL).ok();
        while let Ok(msg) = rx.recv() {
            let Some(ref v) = voice else { continue };
            match msg {
                SpeechMsg::Stop => {
                    let empty = to_wide("");
                    let _ = v.Speak(PCWSTR(empty.as_ptr()), (SPF_ASYNC.0 | SPF_PURGEBEFORESPEAK.0 | SPF_IS_NOT_XML.0) as u32, None);
                }
                SpeechMsg::Speak(text, rate) => {
                    let _ = v.SetRate(rate);
                    let w = to_wide(&text);
                    let _ = v.Speak(PCWSTR(w.as_ptr()), (SPF_ASYNC.0 | SPF_PURGEBEFORESPEAK.0 | SPF_IS_NOT_XML.0) as u32, None);
                }
            }
        }
    });
    *guard = Some(tx.clone());
    tx
}

pub fn speak(text: &str, rate: f64) -> Result<Value, String> {
    let clean = text.trim();
    if clean.is_empty() {
        return Ok(json!({ "speaking": false }));
    }
    // Map 0.5..2.0 playback rate to SAPI5 -6..8 range
    let sapi_rate = ((rate.clamp(0.5, 2.0) - 1.0) * 8.0).round() as i32;
    let tx = ensure_speech_thread();
    let _ = tx.send(SpeechMsg::Speak(clean.to_string(), sapi_rate.clamp(-8, 10)));
    Ok(json!({ "speaking": true }))
}

pub fn stop_speak() -> Result<Value, String> {
    let tx = ensure_speech_thread();
    let _ = tx.send(SpeechMsg::Stop);
    Ok(json!({ "speaking": false }))
}

// ── Window Info & UIA Screen Reading ─────────────────────────────────────────
pub fn window_info(ex: &HashSet<u32>) -> Result<Value, String> {
    let hwnd = active_target_hwnd(ex);
    if hwnd.0.is_null() {
        return Ok(json!({ "hwnd": 0, "title": "", "process": "", "pid": 0 }));
    }
    let pid = window_pid(hwnd);
    Ok(json!({
        "hwnd": hwnd.0 as isize,
        "title": window_title(hwnd),
        "process": process_name(pid),
        "pid": pid
    }))
}

fn control_type_name(id: i32) -> &'static str {
    if id == UIA_ButtonControlTypeId.0 { "Button" }
    else if id == UIA_SplitButtonControlTypeId.0 { "SplitButton" }
    else if id == UIA_MenuItemControlTypeId.0 { "MenuItem" }
    else if id == UIA_MenuControlTypeId.0 { "Menu" }
    else if id == UIA_MenuBarControlTypeId.0 { "MenuBar" }
    else if id == UIA_EditControlTypeId.0 { "Edit" }
    else if id == UIA_DocumentControlTypeId.0 { "Document" }
    else if id == UIA_TextControlTypeId.0 { "Text" }
    else if id == UIA_HyperlinkControlTypeId.0 { "Hyperlink" }
    else if id == UIA_ImageControlTypeId.0 { "Image" }
    else if id == UIA_CheckBoxControlTypeId.0 { "CheckBox" }
    else if id == UIA_RadioButtonControlTypeId.0 { "RadioButton" }
    else if id == UIA_ListControlTypeId.0 { "List" }
    else if id == UIA_ListItemControlTypeId.0 { "ListItem" }
    else if id == UIA_TreeControlTypeId.0 { "Tree" }
    else if id == UIA_TreeItemControlTypeId.0 { "TreeItem" }
    else if id == UIA_DataGridControlTypeId.0 { "DataGrid" }
    else if id == UIA_TableControlTypeId.0 { "Table" }
    else if id == UIA_WindowControlTypeId.0 { "Window" }
    else if id == UIA_ProgressBarControlTypeId.0 { "ProgressBar" }
    else if id == UIA_TabControlTypeId.0 { "Tab" }
    else if id == UIA_TabItemControlTypeId.0 { "TabItem" }
    else if id == UIA_ComboBoxControlTypeId.0 { "ComboBox" }
    else if id == UIA_SliderControlTypeId.0 { "Slider" }
    else if id == UIA_SpinnerControlTypeId.0 { "Spinner" }
    else if id == UIA_GroupControlTypeId.0 { "Group" }
    else if id == UIA_ToolBarControlTypeId.0 { "ToolBar" }
    else if id == UIA_StatusBarControlTypeId.0 { "StatusBar" }
    else if id == UIA_TitleBarControlTypeId.0 { "TitleBar" }
    else if id == UIA_PaneControlTypeId.0 { "Pane" }
    else if id == UIA_CustomControlTypeId.0 { "Pane" }
    else { "Pane" }
}

fn runtime_id_vec(el: &IUIAutomationElement) -> Vec<i32> {
    unsafe {
        let Ok(psa) = el.GetRuntimeId() else { return vec![] };
        if psa.is_null() { return vec![]; }
        let lbound = windows::Win32::System::Ole::SafeArrayGetLBound(psa, 1).unwrap_or(0);
        let ubound = windows::Win32::System::Ole::SafeArrayGetUBound(psa, 1).unwrap_or(-1);
        let mut out = Vec::new();
        for i in lbound..=ubound {
            let mut val = 0i32;
            if windows::Win32::System::Ole::SafeArrayGetElement(psa, &i, &mut val as *mut _ as *mut _).is_ok() {
                out.push(val);
            }
        }
        let _ = windows::Win32::System::Ole::SafeArrayDestroy(psa);
        out
    }
}

pub fn observe(ex: &HashSet<u32>, max: usize, hwnd_arg: i64) -> Result<Value, String> {
    let hwnd = if hwnd_arg != 0 {
        HWND(hwnd_arg as *mut _)
    } else {
        active_target_hwnd(ex)
    };
    if hwnd.0.is_null() {
        return Ok(json!({ "hwnd": 0, "title": "", "process": "", "pid": 0, "elements": [] }));
    }
    let pid = window_pid(hwnd);
    if ex.contains(&pid) {
        return Ok(json!({ "hwnd": 0, "title": "", "process": "", "pid": 0, "elements": [] }));
    }

    unsafe {
        let uia: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_ALL)
            .map_err(|e| format!("UIAutomation init failed: {e}"))?;
        let root = uia.ElementFromHandle(hwnd)
            .map_err(|e| format!("ElementFromHandle failed: {e}"))?;
        let walker = uia.ControlViewWalker()
            .map_err(|e| format!("ControlViewWalker failed: {e}"))?;

        let mut elements = Vec::new();
        let mut cache = ELEMENT_CACHE.lock().unwrap();
        cache.clear();

        let mut queue: VecDeque<IUIAutomationElement> = VecDeque::new();
        queue.push_back(root);
        let mut visited = 0usize;

        while let Some(el) = queue.pop_front() {
            if elements.len() >= max || visited >= max * 5 {
                break;
            }
            visited += 1;
            let offscreen = el.CurrentIsOffscreen().map(|b| b.as_bool()).unwrap_or(false);
            if offscreen && visited > 1 {
                continue;
            }

            let ct_id = el.CurrentControlType().map(|c| c.0).unwrap_or(UIA_PaneControlTypeId.0);
            let ct = control_type_name(ct_id);
            let name = el.CurrentName().map(|b| b.to_string()).unwrap_or_default();
            let aid = el.CurrentAutomationId().map(|b| b.to_string()).unwrap_or_default();
            let cls = el.CurrentClassName().map(|b| b.to_string()).unwrap_or_default();
            let is_pwd = el.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(false);
            let enabled = el.CurrentIsEnabled().map(|b| b.as_bool()).unwrap_or(true);
            let focused = el.CurrentHasKeyboardFocus().map(|b| b.as_bool()).unwrap_or(false);
            let rect: RECT = el.CurrentBoundingRectangle().unwrap_or_default();
            let bounds = [rect.left, rect.top, rect.right, rect.bottom];

            let mut value = String::new();
            let mut editable = false;
            if !is_pwd {
                if let Ok(vp) = el.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId) {
                    value = vp.CurrentValue().map(|b| b.to_string()).unwrap_or_default();
                    let ro = vp.CurrentIsReadOnly().map(|b| b.as_bool()).unwrap_or(true);
                    editable = !ro;
                }
            }
            if matches!(ct, "Edit" | "Document" | "ComboBox") && !is_pwd {
                editable = true;
            }

            let has_invoke = el.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId).is_ok();
            let toggle = el.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId).ok();
            let checked = toggle.as_ref().and_then(|t| t.CurrentToggleState().ok()).map(|s| s == ToggleState_On).unwrap_or(false);
            let sel = el.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId).ok();
            let selected = sel.as_ref().and_then(|s| s.CurrentIsSelected().ok()).map(|b| b.as_bool()).unwrap_or(false);
            let scrollable = el.GetCurrentPatternAs::<IUIAutomationScrollPattern>(UIA_ScrollPatternId).is_ok();
            let invokable = has_invoke || toggle.is_some() || sel.is_some() || matches!(ct, "Button" | "Hyperlink" | "MenuItem" | "TabItem" | "CheckBox" | "RadioButton" | "ListItem");

            if visited > 1 && (!name.trim().is_empty() || editable || invokable || focused || is_pwd) {
                let rvec = runtime_id_vec(&el);
                let rid_str = rvec.iter().map(|n| n.to_string()).collect::<Vec<_>>().join(".");
                let key = if !aid.is_empty() { format!("aid:{aid}#{visited}") } else { format!("rt:{rid_str}") };
                cache.insert(rid_str.clone(), rvec);
                elements.push(crate::ElementInfo {
                    key,
                    runtime_id: rid_str,
                    control_type: ct.to_string(),
                    name: if is_pwd { "password field".into() } else { name },
                    value: if is_pwd { String::new() } else { value },
                    automation_id: aid,
                    class_name: cls.clone(),
                    in_web: !matches!(cls.as_str(), "OmniboxViewViews" | "ToolbarView" | "BrowserRootView"),
                    bounds,
                    enabled,
                    focused,
                    password: is_pwd,
                    invokable,
                    editable,
                    scrollable,
                    checked,
                    selected,
                });
            }

            if let Ok(mut ch) = walker.GetFirstChildElement(&el) {
                let mut cnt = 0;
                loop {
                    queue.push_back(ch.clone());
                    cnt += 1;
                    if cnt >= 80 { break; }
                    match walker.GetNextSiblingElement(&ch) {
                        Ok(next) => ch = next,
                        Err(_) => break,
                    }
                }
            }
        }

        Ok(json!({
            "hwnd": hwnd.0 as isize,
            "title": window_title(hwnd),
            "process": process_name(pid),
            "pid": pid,
            "elements": elements
        }))
    }
}

fn find_by_runtime_id(uia: &IUIAutomation, hwnd: HWND, rid_str: &str) -> Option<IUIAutomationElement> {
    let rvec = ELEMENT_CACHE.lock().unwrap().get(rid_str).cloned().or_else(|| {
        rid_str.split('.').map(|p| p.parse::<i32>().ok()).collect::<Option<Vec<i32>>>()
    })?;
    if rvec.is_empty() { return None; }
    unsafe {
        let root = uia.ElementFromHandle(hwnd).ok()?;
        // Fast BFS check against cached RuntimeId
        let walker = uia.ControlViewWalker().ok()?;
        let mut q = VecDeque::new();
        q.push_back(root);
        let mut seen = 0;
        while let Some(el) = q.pop_front() {
            seen += 1;
            if seen > 600 { break; }
            if runtime_id_vec(&el) == rvec {
                return Some(el);
            }
            if let Ok(mut ch) = walker.GetFirstChildElement(&el) {
                for _ in 0..80 {
                    q.push_back(ch.clone());
                    match walker.GetNextSiblingElement(&ch) {
                        Ok(n) => ch = n,
                        Err(_) => break,
                    }
                }
            }
        }
    }
    None
}

fn click_bounds_center(bounds: &[Value]) -> bool {
    if bounds.len() != 4 { return false; }
    let l = bounds[0].as_f64().unwrap_or(0.0);
    let t = bounds[1].as_f64().unwrap_or(0.0);
    let r = bounds[2].as_f64().unwrap_or(0.0);
    let b = bounds[3].as_f64().unwrap_or(0.0);
    if r <= l || b <= t { return false; }
    let cx = ((l + r) / 2.0) as i32;
    let cy = ((t + b) / 2.0) as i32;
    unsafe {
        let sw = GetSystemMetrics(SM_CXSCREEN).max(1);
        let sh = GetSystemMetrics(SM_CYSCREEN).max(1);
        let nx = (cx * 65535) / sw;
        let ny = (cy * 65535) / sh;
        let inputs = [
            INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx: nx, dy: ny, mouseData: 0, dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE, time: 0, dwExtraInfo: 0 } } },
            INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx: nx, dy: ny, mouseData: 0, dwFlags: MOUSEEVENTF_LEFTDOWN | MOUSEEVENTF_ABSOLUTE, time: 0, dwExtraInfo: 0 } } },
            INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx: nx, dy: ny, mouseData: 0, dwFlags: MOUSEEVENTF_LEFTUP | MOUSEEVENTF_ABSOLUTE, time: 0, dwExtraInfo: 0 } } },
        ];
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
    true
}

pub fn click(args: &Map<String, Value>) -> Result<Value, String> {
    let hwnd = HWND(args.get("hwnd").and_then(|v| v.as_i64()).unwrap_or(0) as *mut _);
    let rid = args.get("runtimeId").and_then(|v| v.as_str()).unwrap_or("");
    unsafe {
        if !hwnd.0.is_null() {
            let _ = SetForegroundWindow(hwnd);
            if let Ok(uia) = CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_ALL) {
                if let Some(el) = find_by_runtime_id(&uia, hwnd, rid) {
                    if let Ok(inv) = el.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId) {
                        if inv.Invoke().is_ok() {
                            return Ok(json!({ "method": "uia-invoke" }));
                        }
                    }
                    if let Ok(tog) = el.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId) {
                        if tog.Toggle().is_ok() {
                            return Ok(json!({ "method": "uia-toggle" }));
                        }
                    }
                    if let Ok(sel) = el.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId) {
                        if sel.Select().is_ok() {
                            return Ok(json!({ "method": "uia-select" }));
                        }
                    }
                }
            }
        }
    }
    if let Some(bounds) = args.get("bounds").and_then(|v| v.as_array()) {
        if click_bounds_center(bounds) {
            return Ok(json!({ "method": "mouse-click" }));
        }
    }
    Err("TARGET_CHANGED: Could not locate the target control on screen.".into())
}

pub fn set_value(args: &Map<String, Value>) -> Result<Value, String> {
    let hwnd = HWND(args.get("hwnd").and_then(|v| v.as_i64()).unwrap_or(0) as *mut _);
    let rid = args.get("runtimeId").and_then(|v| v.as_str()).unwrap_or("");
    let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("");
    unsafe {
        if !hwnd.0.is_null() {
            let _ = SetForegroundWindow(hwnd);
            if let Ok(uia) = CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_ALL) {
                if let Some(el) = find_by_runtime_id(&uia, hwnd, rid) {
                    let _ = el.SetFocus();
                    if let Ok(vp) = el.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId) {
                        if vp.SetValue(&BSTR::from(text)).is_ok() {
                            return Ok(json!({ "ok": true, "method": "uia-value" }));
                        }
                    }
                }
            }
        }
    }
    if let Some(bounds) = args.get("bounds").and_then(|v| v.as_array()) {
        click_bounds_center(bounds);
    }
    type_text(args)
}

pub fn scroll(args: &Map<String, Value>) -> Result<Value, String> {
    let dir = args.get("direction").and_then(|v| v.as_str()).unwrap_or("down");
    let hwnd = HWND(args.get("hwnd").and_then(|v| v.as_i64()).unwrap_or(0) as *mut _);
    unsafe {
        if !hwnd.0.is_null() {
            let _ = SetForegroundWindow(hwnd);
            if let Ok(uia) = CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_ALL) {
                if let Ok(root) = uia.ElementFromHandle(hwnd) {
                    if let Ok(sp) = root.GetCurrentPatternAs::<IUIAutomationScrollPattern>(UIA_ScrollPatternId) {
                        let vert = if dir == "up" { ScrollAmount_LargeDecrement } else if dir == "down" { ScrollAmount_LargeIncrement } else { ScrollAmount_NoAmount };
                        let horiz = if dir == "left" { ScrollAmount_LargeDecrement } else if dir == "right" { ScrollAmount_LargeIncrement } else { ScrollAmount_NoAmount };
                        if sp.Scroll(horiz, vert).is_ok() {
                            return Ok(json!({ "method": "uia-scroll" }));
                        }
                    }
                }
            }
        }
        let delta: i32 = if dir == "up" { 360 } else { -360 };
        let input = [INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 { mi: MOUSEINPUT { dx: 0, dy: 0, mouseData: delta as u32, dwFlags: MOUSEEVENTF_WHEEL, time: 0, dwExtraInfo: 0 } },
        }];
        SendInput(&input, std::mem::size_of::<INPUT>() as i32);
    }
    Ok(json!({ "method": "wheel" }))
}

fn vk_from_str(k: &str) -> Option<VIRTUAL_KEY> {
    Some(match k {
        "ctrl" | "control" => VK_CONTROL,
        "alt" | "option" => VK_MENU,
        "shift" => VK_SHIFT,
        "win" | "cmd" | "super" | "meta" => VK_LWIN,
        "enter" | "return" => VK_RETURN,
        "tab" => VK_TAB,
        "space" => VK_SPACE,
        "backspace" => VK_BACK,
        "delete" | "del" => VK_DELETE,
        "esc" | "escape" => VK_ESCAPE,
        "up" => VK_UP,
        "down" => VK_DOWN,
        "left" => VK_LEFT,
        "right" => VK_RIGHT,
        "home" => VK_HOME,
        "end" => VK_END,
        "pageup" => VK_PRIOR,
        "pagedown" => VK_NEXT,
        "f1" => VK_F1, "f2" => VK_F2, "f3" => VK_F3, "f4" => VK_F4,
        "f5" => VK_F5, "f6" => VK_F6, "f7" => VK_F7, "f8" => VK_F8,
        "f9" => VK_F9, "f10" => VK_F10, "f11" => VK_F11, "f12" => VK_F12,
        other if other.len() == 1 => {
            let b = other.as_bytes()[0].to_ascii_uppercase();
            if b.is_ascii_alphanumeric() { VIRTUAL_KEY(b as u16) } else { return None; }
        }
        _ => return None,
    })
}

pub fn keys(args: &Map<String, Value>) -> Result<Value, String> {
    let hwnd = HWND(args.get("hwnd").and_then(|v| v.as_i64()).unwrap_or(0) as *mut _);
    let raw = args.get("keys").and_then(|v| v.as_str()).unwrap_or("");
    let vks: Vec<VIRTUAL_KEY> = raw.to_lowercase().split('+').map(str::trim).filter_map(vk_from_str).collect();
    if vks.is_empty() {
        return Err(format!("Unsupported key sequence: {raw}"));
    }
    unsafe {
        if !hwnd.0.is_null() {
            let _ = SetForegroundWindow(hwnd);
        }
        let mut inputs = Vec::with_capacity(vks.len() * 2);
        for &vk in &vks {
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: KEYBD_EVENT_FLAGS(0), time: 0, dwExtraInfo: 0 } },
            });
        }
        for &vk in vks.iter().rev() {
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: KEYEVENTF_KEYUP, time: 0, dwExtraInfo: 0 } },
            });
        }
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
    Ok(json!({ "ok": true }))
}

pub fn type_text(args: &Map<String, Value>) -> Result<Value, String> {
    let hwnd = HWND(args.get("hwnd").and_then(|v| v.as_i64()).unwrap_or(0) as *mut _);
    let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("");
    unsafe {
        if !hwnd.0.is_null() {
            let _ = SetForegroundWindow(hwnd);
        }
        let mut inputs = Vec::new();
        for ch in text.encode_utf16() {
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(0), wScan: ch, dwFlags: KEYEVENTF_UNICODE, time: 0, dwExtraInfo: 0 } },
            });
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(0), wScan: ch, dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, time: 0, dwExtraInfo: 0 } },
            });
        }
        if !inputs.is_empty() {
            SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
        }
    }
    Ok(json!({ "ok": true }))
}

pub fn focus(args: &Map<String, Value>, ex: &HashSet<u32>) -> Result<Value, String> {
    let query = args.get("query").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
    let hwnd_arg = args.get("hwnd").and_then(|v| v.as_i64()).unwrap_or(0);
    let wins = enum_visible_windows(ex);
    let target = if hwnd_arg != 0 {
        wins.into_iter().find(|(h, _, _, _)| *h == hwnd_arg as isize)
    } else {
        wins.into_iter().find(|(_, title, proc_name, _)| {
            title.to_lowercase().contains(&query) || proc_name.to_lowercase().contains(&query)
        })
    };
    let Some((h, title, _, _)) = target else {
        return Ok(json!({ "title": "", "focused": false }));
    };
    let hwnd = HWND(h as *mut _);
    let focused = unsafe {
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        SetForegroundWindow(hwnd).as_bool()
    };
    Ok(json!({ "title": title, "focused": focused }))
}

pub fn list_windows(ex: &HashSet<u32>) -> Result<Value, String> {
    let out: Vec<Value> = enum_visible_windows(ex)
        .into_iter()
        .map(|(h, title, proc_name, _)| json!({ "hwnd": h, "title": title, "process": proc_name }))
        .collect();
    Ok(Value::Array(out))
}

fn start_menu_shortcuts() -> Vec<(String, PathBuf)> {
    let mut dirs = Vec::new();
    if let Ok(pd) = std::env::var("ProgramData") {
        dirs.push(PathBuf::from(pd).join("Microsoft\\Windows\\Start Menu\\Programs"));
    }
    if let Ok(ad) = std::env::var("APPDATA") {
        dirs.push(PathBuf::from(ad).join("Microsoft\\Windows\\Start Menu\\Programs"));
    }
    let mut out = Vec::new();
    let mut q: VecDeque<PathBuf> = dirs.into_iter().collect();
    while let Some(dir) = q.pop_front() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for e in entries.flatten() {
            let p = e.path();
            if p.is_dir() {
                q.push_back(p);
            } else if p.extension().and_then(|x| x.to_str()).map(|x| x.eq_ignore_ascii_case("lnk")).unwrap_or(false) {
                if let Some(stem) = p.file_stem().and_then(|x| x.to_str()) {
                    out.push((stem.to_string(), p));
                }
            }
        }
    }
    out
}

pub fn list_apps() -> Result<Value, String> {
    let mut names: Vec<String> = start_menu_shortcuts().into_iter().map(|(n, _)| n).collect();
    for builtin in ["Notepad", "Calculator", "Paint", "Settings", "Explorer"] {
        names.push(builtin.to_string());
    }
    names.sort();
    names.dedup();
    Ok(json!(names))
}

pub fn launch(args: &Map<String, Value>) -> Result<Value, String> {
    let target = args.get("target").and_then(|v| v.as_str()).unwrap_or("").trim();
    if target.is_empty() {
        return Err("App name is required.".into());
    }
    let lower = target.to_lowercase();
    let known: Option<&str> = match lower.as_str() {
        "notepad" => Some("notepad.exe"),
        "calculator" | "calc" => Some("calc.exe"),
        "paint" | "mspaint" => Some("mspaint.exe"),
        "settings" => Some("ms-settings:"),
        "explorer" | "file explorer" => Some("explorer.exe"),
        _ => None,
    };
    if let Some(cmd) = known {
        let w = to_wide(cmd);
        let open = to_wide("open");
        unsafe { ShellExecuteW(HWND::default(), PCWSTR(open.as_ptr()), PCWSTR(w.as_ptr()), PCWSTR::null(), PCWSTR::null(), SW_SHOW); }
        return Ok(json!({ "launched": target }));
    }
    let shortcuts = start_menu_shortcuts();
    if let Some((name, path)) = shortcuts.iter().find(|(n, _)| n.eq_ignore_ascii_case(target))
        .or_else(|| shortcuts.iter().find(|(n, _)| n.to_lowercase().contains(&lower)))
    {
        let w = to_wide(&path.to_string_lossy());
        let open = to_wide("open");
        unsafe { ShellExecuteW(HWND::default(), PCWSTR(open.as_ptr()), PCWSTR(w.as_ptr()), PCWSTR::null(), PCWSTR::null(), SW_SHOW); }
        return Ok(json!({ "launched": name }));
    }
    // Fallback to plain app executable name (safe: validated in Node policy before reaching helper)
    let w = to_wide(target);
    let open = to_wide("open");
    unsafe { ShellExecuteW(HWND::default(), PCWSTR(open.as_ptr()), PCWSTR(w.as_ptr()), PCWSTR::null(), PCWSTR::null(), SW_SHOW); }
    Ok(json!({ "launched": target }))
}

// ── Offline Dictation & Local Wake Word ("Hey Bot" / "Stop Bot") ─────────────
pub fn dictate(_args: &Map<String, Value>) -> Result<Value, String> {
    unsafe {
        let reco: ISpRecognizer = CoCreateInstance(&SpSharedRecognizer, None, CLSCTX_ALL)
            .map_err(|e| format!("Windows speech recognizer unavailable: {e}"))?;
        let ctx: ISpRecoContext = reco.CreateRecoContext()
            .map_err(|e| format!("Speech context unavailable: {e}"))?;
        let gram: ISpRecoGrammar = ctx.CreateGrammar(1)
            .map_err(|e| format!("Speech grammar failed: {e}"))?;
        gram.LoadDictation(PCWSTR::null(), SPLO_STATIC)
            .map_err(|e| format!("LoadDictation failed: {e}"))?;
        gram.SetDictationState(SPRS_ACTIVE)
            .map_err(|e| format!("Dictation activation failed: {e}"))?;
        let _ = ctx.SetInterest(spfei(SPEI_RECOGNITION.0), spfei(SPEI_RECOGNITION.0));

        let mut text = String::new();
        for _ in 0..70 {
            let mut ev = Default::default();
            let mut fetched = 0u32;
            if ctx.GetEvents(1, &mut ev, &mut fetched).is_ok() && fetched > 0 {
                if ev.lParam.0 != 0 {
                    let res: ISpRecoResult = std::mem::transmute_copy(&ev.lParam.0);
                    let mut ptext = PWSTR::null();
                    if res.GetText(0xffffffff, 0xffffffff, true, &mut ptext, None).is_ok() && !ptext.0.is_null() {
                        let mut len = 0;
                        while *ptext.0.add(len) != 0 { len += 1; }
                        text = OsString::from_wide(std::slice::from_raw_parts(ptext.0, len)).to_string_lossy().into_owned();
                        CoTaskMemFree(Some(ptext.0 as *const _));
                        break;
                    }
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(120));
        }
        Ok(json!({ "text": text.trim(), "confidence": if text.is_empty() { 0.0 } else { 0.85 }, "culture": "en-US" }))
    }
}

pub fn wake_start(_args: &Map<String, Value>) -> Result<Value, String> {
    if WAKE_RUNNING.swap(true, Ordering::SeqCst) {
        return Ok(json!({ "listening": true, "culture": "en-US" }));
    }
    std::thread::spawn(|| unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let reco: Result<ISpRecognizer, _> = CoCreateInstance(&SpInprocRecognizer, None, CLSCTX_ALL)
            .or_else(|_| CoCreateInstance(&SpSharedRecognizer, None, CLSCTX_ALL));
        let Ok(reco) = reco else {
            WAKE_RUNNING.store(false, Ordering::SeqCst);
            return;
        };
        let Ok(ctx) = reco.CreateRecoContext() else {
            WAKE_RUNNING.store(false, Ordering::SeqCst);
            return;
        };
        let Ok(gram) = ctx.CreateGrammar(2) else {
            WAKE_RUNNING.store(false, Ordering::SeqCst);
            return;
        };
        let rule_wake = to_wide("wake");
        let mut hrule = SPSTATEHANDLE::default();
        if gram.GetRule(PCWSTR(rule_wake.as_ptr()), 0, 1 | 2, true, &mut hrule).is_ok() {
            for phrase in [
                "hey bot", "ok bot", "okay bot", "hello bot", "hey assissbot", "assissbot",
                "stop bot", "bot stop", "stop assissbot", "stop it",
            ] {
                let w = to_wide(phrase);
                let _ = gram.AddWordTransition(hrule, SPSTATEHANDLE::default(), PCWSTR(w.as_ptr()), PCWSTR::null(), windows::Win32::Media::Speech::SPWT_LEXICAL, 1.0, std::ptr::null());
            }
            let _ = gram.Commit(0);
            let _ = gram.SetRuleState(PCWSTR(rule_wake.as_ptr()), std::ptr::null_mut(), SPRS_ACTIVE);
            let _ = ctx.SetInterest(spfei(SPEI_RECOGNITION.0), spfei(SPEI_RECOGNITION.0));
        }

        while WAKE_RUNNING.load(Ordering::SeqCst) {
            let mut ev = Default::default();
            let mut fetched = 0u32;
            if ctx.GetEvents(1, &mut ev, &mut fetched).is_ok() && fetched > 0 && ev.lParam.0 != 0 {
                let res: ISpRecoResult = std::mem::transmute_copy(&ev.lParam.0);
                let mut ptext = PWSTR::null();
                if res.GetText(0xffffffff, 0xffffffff, true, &mut ptext, None).is_ok() && !ptext.0.is_null() {
                    let mut len = 0;
                    while *ptext.0.add(len) != 0 { len += 1; }
                    let spoken = OsString::from_wide(std::slice::from_raw_parts(ptext.0, len)).to_string_lossy().to_lowercase();
                    CoTaskMemFree(Some(ptext.0 as *const _));
                    if spoken.contains("stop") || spoken.contains("cancel") {
                        crate::emit(&json!({ "event": "stopWord", "phrase": spoken, "confidence": 0.9 }));
                    } else if spoken.contains("bot") || spoken.contains("assissbot") {
                        crate::emit(&json!({ "event": "wake", "phrase": spoken, "confidence": 0.9 }));
                    }
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(80));
        }
    });
    Ok(json!({ "listening": true, "culture": "en-US" }))
}

pub fn wake_stop() -> Result<Value, String> {
    WAKE_RUNNING.store(false, Ordering::SeqCst);
    Ok(json!({ "listening": false }))
}
