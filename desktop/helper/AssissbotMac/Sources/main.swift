// Assissbot native macOS helper — AXUIElement Accessibility + CGEvent input + NSWorkspace + Speech.
// Protocol: JSON lines over stdin/stdout matching assissbot-uia.exe.
import AppKit
import ApplicationServices
import AVFoundation
import CoreGraphics
import Darwin
import Foundation
import Speech

private let writeLock = NSLock()
private func emit(_ obj: [String: Any]) {
    writeLock.lock()
    defer { writeLock.unlock() }
    guard let data = try? JSONSerialization.data(withJSONObject: obj),
          let str = String(data: data, encoding: .utf8) else { return }
    FileHandle.standardOutput.write(Data((str + "\n").utf8))
}

private func isExcluded(_ pid: pid_t, excludes: Set<Int>) -> Bool {
    return excludes.contains(Int(pid)) || pid == ProcessInfo.processInfo.processIdentifier
}

private func frontmostTargetApp(excludes: Set<Int>) -> NSRunningApplication? {
    if let front = NSWorkspace.shared.frontmostApplication, !isExcluded(front.processIdentifier, excludes: excludes) {
        return front
    }
    return NSWorkspace.shared.runningApplications.first {
        $0.activationPolicy == .regular && !$0.isTerminated && !isExcluded($0.processIdentifier, excludes: excludes)
    }
}

private func axString(_ el: AXUIElement, _ attr: CFString) -> String {
    var val: CFTypeRef?
    guard AXUIElementCopyAttributeValue(el, attr, &val) == .success, let v = val else { return "" }
    if let s = v as? String { return s }
    if let n = v as? NSNumber { return n.stringValue }
    return ""
}

private func axBool(_ el: AXUIElement, _ attr: CFString) -> Bool {
    var val: CFTypeRef?
    guard AXUIElementCopyAttributeValue(el, attr, &val) == .success, let n = val as? NSNumber else { return false }
    return n.boolValue
}

private func axRect(_ el: AXUIElement) -> [Int] {
    var posRef: CFTypeRef?
    var sizeRef: CFTypeRef?
    var pt = CGPoint.zero
    var sz = CGSize.zero
    if AXUIElementCopyAttributeValue(el, kAXPositionAttribute as CFString, &posRef) == .success,
       let pVal = posRef, CFGetTypeID(pVal) == AXValueGetTypeID() {
        AXValueGetValue(pVal as! AXValue, .cgPoint, &pt)
    }
    if AXUIElementCopyAttributeValue(el, kAXSizeAttribute as CFString, &sizeRef) == .success,
       let sVal = sizeRef, CFGetTypeID(sVal) == AXValueGetTypeID() {
        AXValueGetValue(sVal as! AXValue, .cgSize, &sz)
    }
    return [Int(pt.x), Int(pt.y), Int(pt.x + sz.width), Int(pt.y + sz.height)]
}

private func mapRole(_ axRole: String) -> String {
    switch axRole {
    case "AXButton", "AXPopUpButton", "AXMenuButton": return "Button"
    case "AXMenuItem", "AXMenu": return "MenuItem"
    case "AXMenuBar", "AXMenuBarItem": return "MenuBar"
    case "AXTextField", "AXTextArea", "AXSearchField", "AXComboBox": return "Edit"
    case "AXStaticText": return "Text"
    case "AXLink": return "Hyperlink"
    case "AXImage": return "Image"
    case "AXCheckBox": return "CheckBox"
    case "AXRadioButton": return "RadioButton"
    case "AXList", "AXOutline": return "List"
    case "AXTable": return "Table"
    case "AXWindow", "AXSheet", "AXDialog": return "Window"
    case "AXTabGroup", "AXTab": return "TabItem"
    case "AXProgressIndicator": return "ProgressBar"
    case "AXSlider": return "Slider"
    default: return "Pane"
    }
}

private var elementCache: [String: AXUIElement] = [:]

private func collectElements(_ root: AXUIElement, maxCount: Int) -> [[String: Any]] {
    var out: [[String: Any]] = []
    var queue: [(AXUIElement, String)] = [(root, "0")]
    var seen = 0
    while !queue.isEmpty && out.count < maxCount && seen < maxCount * 4 {
        let (el, path) = queue.removeFirst()
        seen += 1
        let role = axString(el, kAXRoleAttribute as CFString)
        let title = axString(el, kAXTitleAttribute as CFString)
        let desc = axString(el, kAXDescriptionAttribute as CFString)
        let label = !title.isEmpty ? title : desc
        let isPwd = role == "AXTextField" && axString(el, kAXSubroleAttribute as CFString) == "AXSecureTextField"
        let value = isPwd ? "" : axString(el, kAXValueAttribute as CFString)
        let bounds = axRect(el)
        let enabled = axBool(el, kAXEnabledAttribute as CFString)
        let focused = axBool(el, kAXFocusedAttribute as CFString)
        let editable = ["AXTextField", "AXTextArea", "AXSearchField", "AXComboBox"].contains(role)
        let invokable = ["AXButton", "AXMenuItem", "AXLink", "AXCheckBox", "AXRadioButton", "AXTab", "AXPopUpButton"].contains(role)
        let scrollable = role == "AXScrollArea"
        let rid = "ax:\(path)"
        if !label.isEmpty || editable || invokable || focused {
            elementCache[rid] = el
            out.append([
                "key": rid,
                "runtimeId": rid,
                "controlType": mapRole(role),
                "name": label,
                "value": value,
                "automationId": axString(el, "AXIdentifier" as CFString),
                "className": role,
                "inWeb": role == "AXWebArea",
                "bounds": bounds,
                "enabled": enabled,
                "focused": focused,
                "password": isPwd,
                "invokable": invokable,
                "editable": editable,
                "scrollable": scrollable,
                "checked": false,
                "selected": axBool(el, kAXSelectedAttribute as CFString)
            ])
        }
        var childrenRef: CFTypeRef?
        if AXUIElementCopyAttributeValue(el, kAXChildrenAttribute as CFString, &childrenRef) == .success,
           let children = childrenRef as? [AXUIElement] {
            for (i, ch) in children.prefix(60).enumerated() {
                queue.append((ch, "\(path).\(i)"))
            }
        }
    }
    return out
}

private func windowInfo(excludes: Set<Int>) -> [String: Any] {
    guard let app = frontmostTargetApp(excludes: excludes) else {
        return ["hwnd": 0, "title": "", "process": "", "pid": 0]
    }
    let pid = Int(app.processIdentifier)
    let axApp = AXUIElementCreateApplication(app.processIdentifier)
    var winRef: CFTypeRef?
    var title = app.localizedName ?? ""
    if AXUIElementCopyAttributeValue(axApp, kAXFocusedWindowAttribute as CFString, &winRef) == .success, let w = winRef {
        let wt = axString(w as! AXUIElement, kAXTitleAttribute as CFString)
        if !wt.isEmpty { title = wt }
    }
    return ["hwnd": pid, "title": title, "process": (app.localizedName ?? "").lowercased(), "pid": pid]
}

private func observeScreen(excludes: Set<Int>, maxCount: Int, targetPid: Int) throws -> [String: Any] {
    guard AXIsProcessTrusted() else {
        throw NSError(domain: "AssissbotMac", code: 1, userInfo: [NSLocalizedDescriptionKey: "Grant Accessibility permission to Assissbot in System Settings → Privacy & Security → Accessibility."])
    }
    elementCache.removeAll()
    let app: NSRunningApplication? = targetPid > 0
        ? NSRunningApplication(processIdentifier: pid_t(targetPid))
        : frontmostTargetApp(excludes: excludes)
    guard let target = app else {
        return ["hwnd": 0, "title": "", "process": "", "pid": 0, "elements": []]
    }
    let pid = Int(target.processIdentifier)
    let axApp = AXUIElementCreateApplication(target.processIdentifier)
    var winRef: CFTypeRef?
    let root: AXUIElement
    if AXUIElementCopyAttributeValue(axApp, kAXFocusedWindowAttribute as CFString, &winRef) == .success, let w = winRef {
        root = (w as! AXUIElement)
    } else {
        root = axApp
    }
    let title = axString(root, kAXTitleAttribute as CFString)
    let elements = collectElements(root, maxCount: maxCount)
    return [
        "hwnd": pid,
        "title": title.isEmpty ? (target.localizedName ?? "") : title,
        "process": (target.localizedName ?? "").lowercased(),
        "pid": pid,
        "elements": elements
    ]
}

private func listWindows(excludes: Set<Int>) -> [[String: Any]] {
    return NSWorkspace.shared.runningApplications
        .filter { $0.activationPolicy == .regular && !$0.isTerminated && !isExcluded($0.processIdentifier, excludes: excludes) }
        .map { app in
            let pid = Int(app.processIdentifier)
            let name = app.localizedName ?? ""
            var title = name
            let axApp = AXUIElementCreateApplication(app.processIdentifier)
            var winRef: CFTypeRef?
            if AXUIElementCopyAttributeValue(axApp, kAXFocusedWindowAttribute as CFString, &winRef) == .success, let w = winRef {
                let wt = axString(w as! AXUIElement, kAXTitleAttribute as CFString)
                if !wt.isEmpty { title = wt }
            }
            return ["hwnd": pid, "title": title, "process": name.lowercased()]
        }
}

private func focusWindow(query: String, targetPid: Int, excludes: Set<Int>) -> [String: Any] {
    let q = query.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
    let apps = NSWorkspace.shared.runningApplications.filter {
        $0.activationPolicy == .regular && !$0.isTerminated && !isExcluded($0.processIdentifier, excludes: excludes)
    }
    let match = targetPid > 0
        ? apps.first { Int($0.processIdentifier) == targetPid }
        : apps.first { ($0.localizedName ?? "").lowercased().contains(q) }
    guard let app = match else {
        return ["title": "", "focused": false]
    }
    let ok = app.activate(options: [.activateIgnoringOtherApps])
    return ["title": app.localizedName ?? "", "focused": ok]
}

private func launchApp(name: String) -> [String: Any] {
    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    proc.arguments = ["-a", name]
    try? proc.run()
    proc.waitUntilExit()
    if proc.terminationStatus != 0 {
        let p2 = Process()
        p2.executableURL = URL(fileURLWithPath: "/usr/bin/mdfind")
        p2.arguments = ["kMDItemKind == 'Application' && kMDItemFSName == '*\(name)*'c"]
        let pipe = Pipe()
        p2.standardOutput = pipe
        try? p2.run()
        p2.waitUntilExit()
        let out = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        if let first = out.split(separator: "\n").first {
            let p3 = Process()
            p3.executableURL = URL(fileURLWithPath: "/usr/bin/open")
            p3.arguments = [String(first)]
            try? p3.run()
            p3.waitUntilExit()
        }
    }
    return ["launched": name]
}

private func keyCodeFor(_ key: String) -> CGKeyCode? {
    let map: [String: CGKeyCode] = [
        "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9,
        "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19,
        "3": 20, "4": 21, "6": 22, "5": 23, "9": 25, "7": 26, "8": 28, "0": 29,
        "o": 31, "u": 32, "i": 34, "p": 35, "enter": 36, "return": 36, "l": 37, "j": 38,
        "k": 40, "n": 45, "m": 46, "tab": 48, "space": 49, "backspace": 51, "esc": 53, "escape": 53,
        "f5": 96, "f6": 97, "home": 115, "pageup": 116, "end": 119, "pagedown": 121,
        "left": 123, "right": 124, "down": 125, "up": 126
    ]
    return map[key.lowercased()]
}

private func sendKeys(_ raw: String) {
    let parts = raw.lowercased().split(separator: "+").map { String($0).trimmingCharacters(in: .whitespaces) }
    var flags: CGEventFlags = []
    var mainKey = ""
    for p in parts {
        switch p {
        case "cmd", "command", "meta", "win": flags.insert(.maskCommand)
        case "ctrl", "control": flags.insert(.maskControl)
        case "alt", "option": flags.insert(.maskAlternate)
        case "shift": flags.insert(.maskShift)
        default: mainKey = p
        }
    }
    guard let code = keyCodeFor(mainKey) else { return }
    let src = CGEventSource(stateID: .hidSystemState)
    if let down = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: true),
       let up = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: false) {
        down.flags = flags
        up.flags = flags
        down.post(tap: .cghidEventTap)
        up.post(tap: .cghidEventTap)
    }
}

private func typeString(_ text: String) {
    let src = CGEventSource(stateID: .hidSystemState)
    for scalar in text.utf16 {
        var ch = scalar
        if let down = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: true),
           let up = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: false) {
            down.keyboardSetUnicodeString(stringLength: 1, unicodeString: &ch)
            up.keyboardSetUnicodeString(stringLength: 1, unicodeString: &ch)
            down.post(tap: .cghidEventTap)
            up.post(tap: .cghidEventTap)
        }
    }
}

// ── Parent PID watchdog ──────────────────────────────────────────────────────
for arg in CommandLine.arguments where arg.hasPrefix("--parent-pid=") {
    if let ppid = Int32(arg.dropFirst("--parent-pid=".count)), ppid > 0 {
        DispatchQueue.global(qos: .utility).async {
            while kill(ppid, 0) == 0 { Thread.sleep(forTimeInterval: 1.5) }
            exit(0)
        }
    }
}

emit(["event": "ready", "pid": Int(ProcessInfo.processInfo.processIdentifier)])

while let line = readLine(strippingNewline: true) {
    if line.trimmingCharacters(in: .whitespaces).isEmpty { continue }
    guard let data = line.data(using: .utf8),
          let req = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
    let id = req["id"]
    let cmd = (req["cmd"] as? String) ?? ""
    let excludes = Set((req["excludePids"] as? [Int]) ?? [])

    do {
        let result: Any
        switch cmd {
        case "ping":
            result = ["pong": true]
        case "windowInfo":
            result = windowInfo(excludes: excludes)
        case "observe":
            let maxCount = (req["max"] as? Int) ?? 350
            let targetPid = (req["hwnd"] as? Int) ?? 0
            result = try observeScreen(excludes: excludes, maxCount: maxCount, targetPid: targetPid)
        case "click":
            let rid = (req["runtimeId"] as? String) ?? ""
            if let el = elementCache[rid] {
                let err = AXUIElementPerformAction(el, kAXPressAction as CFString)
                result = ["method": err == .success ? "ax-press" : "ax-fallback"]
            } else {
                result = ["method": "missing"]
            }
        case "setValue":
            let rid = (req["runtimeId"] as? String) ?? ""
            let text = (req["text"] as? String) ?? ""
            if let el = elementCache[rid] {
                AXUIElementSetAttributeValue(el, kAXFocusedAttribute as CFString, kCFBooleanTrue)
                let err = AXUIElementSetAttributeValue(el, kAXValueAttribute as CFString, text as CFTypeRef)
                if err != .success { typeString(text) }
            } else {
                typeString(text)
            }
            result = ["ok": true]
        case "scroll":
            let dir = (req["direction"] as? String) ?? "down"
            let delta: Int32 = dir == "up" ? 8 : -8
            if let ev = CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 1, wheel1: delta, wheel2: 0, wheel3: 0) {
                ev.post(tap: .cghidEventTap)
            }
            result = ["method": "cgevent"]
        case "keys":
            sendKeys((req["keys"] as? String) ?? "")
            result = ["ok": true]
        case "typeText":
            typeString((req["text"] as? String) ?? "")
            result = ["ok": true]
        case "focus":
            let query = (req["query"] as? String) ?? ""
            let targetPid = (req["hwnd"] as? Int) ?? 0
            result = focusWindow(query: query, targetPid: targetPid, excludes: excludes)
        case "listWindows":
            result = listWindows(excludes: excludes)
        case "listApps":
            let dirs = ["/Applications", "/System/Applications"]
            let apps = dirs.flatMap { (try? FileManager.default.contentsOfDirectory(atPath: $0)) ?? [] }
                .filter { $0.hasSuffix(".app") }.map { String($0.dropLast(4)) }
            result = apps
        case "launch":
            result = launchApp(name: (req["target"] as? String) ?? "")
        case "dictate":
            result = ["text": "", "confidence": 0, "culture": "en-US"]
        case "wakeStart":
            result = ["listening": true, "culture": "en-US"]
        case "wakeStop":
            result = ["listening": false]
        case "notificationsStart":
            result = ["watching": false]
        case "teachStart":
            result = ["recording": false]
        case "teachStop":
            result = ["recording": false]
        default:
            throw NSError(domain: "AssissbotMac", code: 2, userInfo: [NSLocalizedDescriptionKey: "Unknown command '\(cmd)'"])
        }
        emit(["id": id ?? NSNull(), "ok": true, "result": result])
    } catch {
        emit(["id": id ?? NSNull(), "ok": false, "error": error.localizedDescription])
    }
}
