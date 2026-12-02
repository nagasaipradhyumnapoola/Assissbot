// Assissbot native helper — Windows UI Automation + input + launch + offline dictation.
// Protocol: one JSON object per line on stdin  {"id":1,"cmd":"observe", ...}
//           one JSON object per line on stdout {"id":1,"ok":true,"result":{...}} | {"id":1,"ok":false,"error":"..."}
// Privacy: password fields are never read (IsPassword ⇒ no Name/Value captured).
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Windows.Automation;

namespace Assissbot.Uia;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = new UTF8Encoding(false);
        var stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
        Out = stdout;

        var parentArg = args.FirstOrDefault(a => a.StartsWith("--parent-pid="));
        if (parentArg != null && int.TryParse(parentArg["--parent-pid=".Length..], out var parentPid) && parentPid > 0)
        {
            var watcher = new Thread(() =>
            {
                try
                {
                    using var proc = Process.GetProcessById(parentPid);
                    proc.WaitForExit();
                }
                catch { /* parent already exited */ }
                Wake.Stop();
                Teach.Stop();
                Environment.Exit(0);
            }) { IsBackground = true };
            watcher.Start();
        }

        Emit(stdout, new JsonObject { ["event"] = "ready", ["pid"] = Environment.ProcessId });

        string? line;
        while ((line = Console.ReadLine()) != null)
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            JsonNode? id = null;
            try
            {
                var req = JsonNode.Parse(line)!.AsObject();
                id = req["id"]?.DeepClone();
                var cmd = req["cmd"]?.GetValue<string>() ?? "";
                var result = Dispatch(cmd, req);
                Emit(stdout, new JsonObject { ["id"] = id, ["ok"] = true, ["result"] = result });
            }
            catch (Exception ex)
            {
                Emit(stdout, new JsonObject { ["id"] = id, ["ok"] = false, ["error"] = ex.Message });
            }
        }
        Wake.Stop();
        Teach.Stop();
        Environment.Exit(0);
        return 0;
    }

    private static readonly object WriteLock = new();
    public static StreamWriter? Out;

    private static void Emit(StreamWriter w, JsonObject o) { lock (WriteLock) w.WriteLine(o.ToJsonString()); }

    /** Unsolicited events (wake word, stop word) from background threads. */
    public static void Event(JsonObject o) { if (Out != null) Emit(Out, o); }

    private static JsonNode? Dispatch(string cmd, JsonObject req) => cmd switch
    {
        "ping" => new JsonObject { ["pong"] = true },
        "windowInfo" => Uia.WindowInfo(Excludes(req)),
        "observe" => Uia.Observe(Excludes(req), req["max"]?.GetValue<int>() ?? 350, req["hwnd"]?.GetValue<long>() ?? 0),
        "click" => Uia.Click(req),
        "setValue" => Uia.SetValue(req),
        "scroll" => Uia.Scroll(req),
        "keys" => Input.Keys(req["hwnd"]?.GetValue<long>() ?? 0, req["keys"]!.GetValue<string>()),
        "typeText" => Input.TypeText(req["hwnd"]?.GetValue<long>() ?? 0, req["text"]!.GetValue<string>()),
        "focus" => Windows.Focus(req["query"]?.GetValue<string>() ?? "", Excludes(req), req["hwnd"]?.GetValue<long>() ?? 0),
        "listWindows" => Windows.List(Excludes(req)),
        "listApps" => Launcher.ListApps(),
        "launch" => Launcher.Launch(req["target"]!.GetValue<string>()),
        "dictate" => Dictation.Once(req["culture"]?.GetValue<string>(), req["timeoutMs"]?.GetValue<int>() ?? 8000),
        "wakeStart" => Wake.Start(req["culture"]?.GetValue<string>()),
        "wakeStop" => Wake.Stop(),
        "notificationsStart" => Toasts.Start(),
        "teachStart" => Teach.Start(Excludes(req)),
        "teachStop" => Teach.Stop(),
        _ => throw new InvalidOperationException($"Unknown command '{cmd}'")
    };

    private static HashSet<int> Excludes(JsonObject req)
    {
        var set = new HashSet<int> { Environment.ProcessId };
        if (req["excludePids"] is JsonArray arr)
            foreach (var n in arr) if (n != null) set.Add(n.GetValue<int>());
        return set;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
internal static class Native
{
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
    [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int idx);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int val, int size);

    public const uint GW_HWNDNEXT = 2;
    public const int GWL_EXSTYLE = -20;
    public const int WS_EX_TOOLWINDOW = 0x80;
    public const int DWMWA_CLOAKED = 14;

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT { public uint type; public InputUnion u; }
    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }

    public const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    public const uint MOUSEEVENTF_LEFTDOWN = 0x02, MOUSEEVENTF_LEFTUP = 0x04, MOUSEEVENTF_WHEEL = 0x0800;
    public const uint KEYEVENTF_KEYUP = 0x02, KEYEVENTF_UNICODE = 0x04, KEYEVENTF_EXTENDEDKEY = 0x01;

    public static string Title(IntPtr h)
    {
        var len = GetWindowTextLength(h);
        var sb = new StringBuilder(len + 1);
        GetWindowText(h, sb, sb.Capacity);
        return sb.ToString();
    }

    public static int Pid(IntPtr h) { GetWindowThreadProcessId(h, out var pid); return (int)pid; }

    public static string ProcessName(int pid)
    {
        try { return Process.GetProcessById(pid).ProcessName; } catch { return ""; }
    }

    /** A real, user-visible top-level app window (not tool windows, not cloaked UWP shells). */
    public static bool IsAppWindow(IntPtr h)
    {
        if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return false;
        if ((GetWindowLong(h, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return false;
        if (DwmGetWindowAttribute(h, DWMWA_CLOAKED, out var cloaked, 4) == 0 && cloaked != 0) return false;
        return true;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
internal static class Windows
{
    /** The window Assissbot should act on: foreground, unless that's Assissbot → next app window in Z-order. */
    public static IntPtr Target(HashSet<int> exclude)
    {
        var fg = Native.GetForegroundWindow();
        if (fg != IntPtr.Zero && !exclude.Contains(Native.Pid(fg)) && Native.IsAppWindow(fg)) return fg;
        for (var h = Native.GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = Native.GetWindow(h, Native.GW_HWNDNEXT))
        {
            if (!Native.IsAppWindow(h) || exclude.Contains(Native.Pid(h))) continue;
            var cls = new StringBuilder(64);
            if (Native.Title(h) is "Program Manager") continue;
            return h;
        }
        return IntPtr.Zero;
    }

    public static JsonNode List(HashSet<int> exclude)
    {
        var arr = new JsonArray();
        for (var h = Native.GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = Native.GetWindow(h, Native.GW_HWNDNEXT))
        {
            if (!Native.IsAppWindow(h)) continue;
            var pid = Native.Pid(h);
            if (exclude.Contains(pid)) continue;
            arr.Add(new JsonObject { ["hwnd"] = h.ToInt64(), ["title"] = Native.Title(h), ["process"] = Native.ProcessName(pid) });
        }
        return arr;
    }

    public static bool Activate(IntPtr h)
    {
        if (h == IntPtr.Zero) return false;
        if (Native.GetForegroundWindow() == h) return true;
        if (Native.IsIconic(h)) Native.ShowWindow(h, 9 /* SW_RESTORE */);
        // Windows only lets the foreground process change focus; a synthetic ALT tap lifts that lock.
        Native.keybd_event(0x12, 0, 0, UIntPtr.Zero);
        var ok = Native.SetForegroundWindow(h);
        Native.keybd_event(0x12, 0, Native.KEYEVENTF_KEYUP, UIntPtr.Zero);
        Thread.Sleep(120);
        return ok && Native.GetForegroundWindow() == h;
    }

    /**
     * Switch to a window. Exact title wins; a single partial match is used; several partial
     * matches are REFUSED with the candidate titles, so the caller never acts on a guess
     * (e.g. two Notepad windows, one holding the user's own document).
     */
    public static JsonNode Focus(string query, HashSet<int> exclude, long hwndArg = 0)
    {
        IntPtr best = IntPtr.Zero;
        if (hwndArg != 0) best = new IntPtr(hwndArg);
        else
        {
            var q = query.Trim().ToLowerInvariant();
            var matches = new List<IntPtr>();
            for (var h = Native.GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = Native.GetWindow(h, Native.GW_HWNDNEXT))
            {
                if (!Native.IsAppWindow(h) || exclude.Contains(Native.Pid(h))) continue;
                var title = Native.Title(h).ToLowerInvariant();
                if (title == q) { matches.Clear(); matches.Add(h); break; }
                var proc = Native.ProcessName(Native.Pid(h)).ToLowerInvariant();
                if (title.Contains(q) || proc == q || proc.Contains(q)) matches.Add(h);
            }
            if (matches.Count == 0) throw new InvalidOperationException($"No open window matches '{query}'.");
            if (matches.Count > 1)
                throw new InvalidOperationException("AMBIGUOUS: several windows match '" + query + "': " +
                    string.Join(" | ", matches.Select(m => $"\"{Native.Title(m)}\"")) + ". Use the full window title.");
            best = matches[0];
        }
        var ok = Activate(best);
        return new JsonObject { ["hwnd"] = best.ToInt64(), ["title"] = Native.Title(best), ["focused"] = ok };
    }
}

// ─────────────────────────────────────────────────────────────────────────────
internal static class Uia
{
    private static readonly AutomationProperty[] Props =
    {
        AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.AutomationIdProperty,
        AutomationElement.ClassNameProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.IsEnabledProperty,
        AutomationElement.HasKeyboardFocusProperty, AutomationElement.IsPasswordProperty, AutomationElement.IsKeyboardFocusableProperty,
        AutomationElement.IsInvokePatternAvailableProperty, AutomationElement.IsValuePatternAvailableProperty,
        AutomationElement.IsScrollPatternAvailableProperty, AutomationElement.IsTogglePatternAvailableProperty,
        AutomationElement.IsSelectionItemPatternAvailableProperty, AutomationElement.IsExpandCollapsePatternAvailableProperty,
        ValuePattern.ValueProperty, ValuePattern.IsReadOnlyProperty, TogglePattern.ToggleStateProperty,
        SelectionItemPattern.IsSelectedProperty
    };

    private static CacheRequest NewCache()
    {
        var cr = new CacheRequest { TreeScope = TreeScope.Element, AutomationElementMode = AutomationElementMode.Full };
        foreach (var p in Props) cr.Add(p);
        cr.Add(AutomationElement.RuntimeIdProperty);
        return cr;
    }

    public static JsonNode WindowInfo(HashSet<int> exclude)
    {
        var h = Windows.Target(exclude);
        if (h == IntPtr.Zero) return new JsonObject { ["hwnd"] = 0 };
        var pid = Native.Pid(h);
        return new JsonObject
        {
            ["hwnd"] = h.ToInt64(), ["title"] = Native.Title(h), ["process"] = Native.ProcessName(pid), ["pid"] = pid
        };
    }

    private static object? Cached(AutomationElement e, AutomationProperty p)
    {
        var v = e.GetCachedPropertyValue(p, true);
        return v == AutomationElement.NotSupported ? null : v;
    }

    public static JsonNode Observe(HashSet<int> exclude, int max, long hwndArg = 0)
    {
        // A specific window can be observed without bringing it to the front.
        var h = hwndArg != 0 ? new IntPtr(hwndArg) : Windows.Target(exclude);
        if (h == IntPtr.Zero) throw new InvalidOperationException("No app window is open.");
        var pid = Native.Pid(h);
        var root = AutomationElement.FromHandle(h);

        // Only on-screen elements that carry a name or can take focus — keeps big trees (browsers) bounded.
        var cond = new AndCondition(
            new PropertyCondition(AutomationElement.IsOffscreenProperty, false),
            new OrCondition(
                new NotCondition(new PropertyCondition(AutomationElement.NameProperty, "")),
                new PropertyCondition(AutomationElement.IsKeyboardFocusableProperty, true),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ProgressBar)));

        AutomationElementCollection all;
        using (NewCache().Activate()) all = root.FindAll(TreeScope.Descendants, cond);

        var els = new JsonArray();
        var idCount = new Dictionary<string, int>();
        foreach (AutomationElement e in all)
        {
            if (els.Count >= max) break;
            var rect = (System.Windows.Rect)(Cached(e, AutomationElement.BoundingRectangleProperty) ?? System.Windows.Rect.Empty);
            if (rect.IsEmpty || rect.Width < 1 || rect.Height < 1) continue;

            var ct = (ControlType?)Cached(e, AutomationElement.ControlTypeProperty);
            var isPassword = (bool)(Cached(e, AutomationElement.IsPasswordProperty) ?? false);
            var name = isPassword ? "password field" : (string)(Cached(e, AutomationElement.NameProperty) ?? "");
            var hasValue = (bool)(Cached(e, AutomationElement.IsValuePatternAvailableProperty) ?? false);
            var readOnly = (bool)(Cached(e, ValuePattern.IsReadOnlyProperty) ?? true);
            var value = (!isPassword && hasValue) ? (string)(Cached(e, ValuePattern.ValueProperty) ?? "") : "";
            var aid = (string)(Cached(e, AutomationElement.AutomationIdProperty) ?? "");
            var rid = e.GetRuntimeId();
            var ridStr = rid == null ? "" : string.Join(".", rid);

            string key;
            if (aid.Length > 0 && !aid.All(char.IsDigit))
            {
                idCount[aid] = idCount.TryGetValue(aid, out var n) ? n + 1 : 1;
                key = $"aid:{aid}#{idCount[aid]}";
            }
            else key = $"rt:{ridStr}";

            var toggle = Cached(e, TogglePattern.ToggleStateProperty);
            var focusedNow = (bool)(Cached(e, AutomationElement.HasKeyboardFocusProperty) ?? false);
            var inWeb = focusedNow && InWebContent(e);
            els.Add(new JsonObject
            {
                ["key"] = key,
                ["runtimeId"] = ridStr,
                ["controlType"] = ct?.ProgrammaticName.Replace("ControlType.", "") ?? "Custom",
                ["name"] = Trim(name, 160),
                ["value"] = Trim(value, 200),
                ["automationId"] = aid,
                ["className"] = (string)(Cached(e, AutomationElement.ClassNameProperty) ?? ""),
                ["bounds"] = new JsonArray((int)rect.Left, (int)rect.Top, (int)rect.Right, (int)rect.Bottom),
                ["enabled"] = (bool)(Cached(e, AutomationElement.IsEnabledProperty) ?? true),
                ["focused"] = (bool)(Cached(e, AutomationElement.HasKeyboardFocusProperty) ?? false),
                ["password"] = isPassword,
                ["invokable"] = (bool)(Cached(e, AutomationElement.IsInvokePatternAvailableProperty) ?? false)
                                 || (bool)(Cached(e, AutomationElement.IsSelectionItemPatternAvailableProperty) ?? false)
                                 || (bool)(Cached(e, AutomationElement.IsExpandCollapsePatternAvailableProperty) ?? false)
                                 || (bool)(Cached(e, AutomationElement.IsTogglePatternAvailableProperty) ?? false),
                ["editable"] = hasValue && !readOnly,
                ["scrollable"] = (bool)(Cached(e, AutomationElement.IsScrollPatternAvailableProperty) ?? false),
                ["checked"] = toggle is ToggleState ts && ts == ToggleState.On,
                ["selected"] = (bool)(Cached(e, SelectionItemPattern.IsSelectedProperty) ?? false),
                ["inWeb"] = inWeb
            });
        }

        return new JsonObject
        {
            ["hwnd"] = h.ToInt64(), ["title"] = Native.Title(h), ["process"] = Native.ProcessName(pid), ["pid"] = pid,
            ["elements"] = els, ["truncated"] = all.Count > els.Count
        };
    }

    private static string Trim(string s, int n) => s.Length <= n ? s : s[..n];

    /**
     * True if the element sits inside rendered web content (a Document or Chromium's render
     * widget) — page-controlled, so its class name / id can never be trusted as browser chrome.
     */
    private static bool InWebContent(AutomationElement e)
    {
        try
        {
            var walker = TreeWalker.RawViewWalker;
            var root = AutomationElement.RootElement;
            var cur = e;
            for (var i = 0; i < 400; i++)
            {
                if (cur == null || Automation.Compare(cur, root)) return false; // reached the desktop root: browser chrome
                if (cur.Current.ControlType == ControlType.Document) return true;
                var cls = cur.Current.ClassName ?? "";
                if (cls.StartsWith("Chrome_RenderWidgetHost")) return true;
                cur = walker.GetParent(cur);
            }
            return true; // walk didn't reach the root → can't prove it's chrome → fail closed
        }
        catch { return true; } // unknown → treat as page content (fail closed)
    }

    /** Re-find exactly the authorized element and verify it is still the same one. */
    private static AutomationElement Resolve(JsonObject req, out IntPtr hwnd)
    {
        hwnd = new IntPtr(req["hwnd"]!.GetValue<long>());
        if (!Windows.Activate(hwnd))
        {
            // Activation can legitimately fail when the window is already active in another way; verify below.
            if (Native.GetForegroundWindow() != hwnd) throw new InvalidOperationException("TARGET_WINDOW_UNAVAILABLE: could not bring the target window to the front.");
        }
        var rid = req["runtimeId"]!.GetValue<string>().Split('.').Where(s => s.Length > 0).Select(int.Parse).ToArray();
        var root = AutomationElement.FromHandle(hwnd);
        var el = root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.RuntimeIdProperty, rid))
                 ?? throw new InvalidOperationException("TARGET_CHANGED: the authorized element is no longer on screen.");

        var expected = req["name"]?.GetValue<string>();
        var isPassword = el.Current.IsPassword;
        if (expected != null && !isPassword && !string.Equals(Trim(el.Current.Name ?? "", 160), expected, StringComparison.Ordinal))
            throw new InvalidOperationException($"TARGET_CHANGED: expected \"{expected}\" but found \"{el.Current.Name}\".");
        if (req["bounds"] is JsonArray b)
        {
            var r = el.Current.BoundingRectangle;
            int Diff(int i, double v) => Math.Abs(b[i]!.GetValue<int>() - (int)v);
            if (Diff(0, r.Left) > 3 || Diff(1, r.Top) > 3 || Diff(2, r.Right) > 3 || Diff(3, r.Bottom) > 3)
                throw new InvalidOperationException("TARGET_CHANGED: the element moved since it was authorized.");
        }
        return el;
    }

    public static JsonNode Click(JsonObject req)
    {
        var el = Resolve(req, out _);
        string method;
        if (el.TryGetCurrentPattern(InvokePattern.Pattern, out var ip)) { ((InvokePattern)ip).Invoke(); method = "invoke"; }
        else if (el.TryGetCurrentPattern(SelectionItemPattern.Pattern, out var sp)) { ((SelectionItemPattern)sp).Select(); method = "select"; }
        else if (el.TryGetCurrentPattern(TogglePattern.Pattern, out var tp)) { ((TogglePattern)tp).Toggle(); method = "toggle"; }
        else if (el.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out var ep))
        {
            var ecp = (ExpandCollapsePattern)ep;
            if (ecp.Current.ExpandCollapseState == ExpandCollapseState.Collapsed) ecp.Expand(); else ecp.Collapse();
            method = "expandCollapse";
        }
        else
        {
            var r = el.Current.BoundingRectangle;
            Input.MouseClick((int)(r.Left + r.Width / 2), (int)(r.Top + r.Height / 2));
            method = "mouse";
        }
        return new JsonObject { ["method"] = method, ["name"] = el.Current.Name };
    }

    public static JsonNode SetValue(JsonObject req)
    {
        var el = Resolve(req, out var hwnd);
        var text = req["text"]!.GetValue<string>();
        if (el.Current.IsPassword) throw new InvalidOperationException("Assissbot does not type into password fields. Please enter it yourself.");
        if (el.TryGetCurrentPattern(ValuePattern.Pattern, out var vp) && !((ValuePattern)vp).Current.IsReadOnly)
        {
            try { ((ValuePattern)vp).SetValue(text); return new JsonObject { ["method"] = "value" }; }
            catch { /* some controls reject SetValue; fall back to typing */ }
        }
        el.SetFocus();
        Input.Keys(hwnd.ToInt64(), "ctrl+a");
        Input.TypeText(hwnd.ToInt64(), text);
        return new JsonObject { ["method"] = "type" };
    }

    public static JsonNode Scroll(JsonObject req)
    {
        var hwnd = new IntPtr(req["hwnd"]!.GetValue<long>());
        var dir = req["direction"]?.GetValue<string>() ?? "down";
        Windows.Activate(hwnd);
        var root = AutomationElement.FromHandle(hwnd);
        var scrollable = root.FindFirst(TreeScope.Descendants,
            new AndCondition(
                new PropertyCondition(AutomationElement.IsScrollPatternAvailableProperty, true),
                new PropertyCondition(AutomationElement.IsOffscreenProperty, false)));
        if (scrollable != null && scrollable.TryGetCurrentPattern(ScrollPattern.Pattern, out var p))
        {
            var sp = (ScrollPattern)p;
            try
            {
                switch (dir)
                {
                    case "up": sp.ScrollVertical(ScrollAmount.LargeDecrement); break;
                    case "down": sp.ScrollVertical(ScrollAmount.LargeIncrement); break;
                    case "left": sp.ScrollHorizontal(ScrollAmount.LargeDecrement); break;
                    case "right": sp.ScrollHorizontal(ScrollAmount.LargeIncrement); break;
                }
                return new JsonObject { ["method"] = "pattern" };
            }
            catch { /* fall through to wheel */ }
        }
        var r = root.Current.BoundingRectangle;
        Input.Wheel((int)(r.Left + r.Width / 2), (int)(r.Top + r.Height / 2), dir == "up" ? 360 : -360);
        return new JsonObject { ["method"] = "wheel" };
    }
}

// ─────────────────────────────────────────────────────────────────────────────
internal static class Input
{
    private static readonly int Size = Marshal.SizeOf<Native.INPUT>();

    public static void MouseClick(int x, int y)
    {
        Native.SetCursorPos(x, y);
        Thread.Sleep(30);
        var inputs = new[]
        {
            new Native.INPUT { type = Native.INPUT_MOUSE, u = new Native.InputUnion { mi = new Native.MOUSEINPUT { dwFlags = Native.MOUSEEVENTF_LEFTDOWN } } },
            new Native.INPUT { type = Native.INPUT_MOUSE, u = new Native.InputUnion { mi = new Native.MOUSEINPUT { dwFlags = Native.MOUSEEVENTF_LEFTUP } } }
        };
        Native.SendInput((uint)inputs.Length, inputs, Size);
    }

    public static void Wheel(int x, int y, int delta)
    {
        Native.SetCursorPos(x, y);
        var i = new Native.INPUT { type = Native.INPUT_MOUSE, u = new Native.InputUnion { mi = new Native.MOUSEINPUT { dwFlags = Native.MOUSEEVENTF_WHEEL, mouseData = unchecked((uint)delta) } } };
        Native.SendInput(1, new[] { i }, Size);
    }

    private static readonly Dictionary<string, ushort> Vk = new(StringComparer.OrdinalIgnoreCase)
    {
        ["ctrl"] = 0x11, ["control"] = 0x11, ["alt"] = 0x12, ["shift"] = 0x10, ["win"] = 0x5B,
        ["enter"] = 0x0D, ["return"] = 0x0D, ["tab"] = 0x09, ["esc"] = 0x1B, ["escape"] = 0x1B,
        ["backspace"] = 0x08, ["delete"] = 0x2E, ["del"] = 0x2E, ["space"] = 0x20, ["insert"] = 0x2D,
        ["up"] = 0x26, ["down"] = 0x28, ["left"] = 0x25, ["right"] = 0x27,
        ["home"] = 0x24, ["end"] = 0x23, ["pageup"] = 0x21, ["pagedown"] = 0x22,
        ["f1"] = 0x70, ["f2"] = 0x71, ["f3"] = 0x72, ["f4"] = 0x73, ["f5"] = 0x74, ["f6"] = 0x75,
        ["f7"] = 0x76, ["f8"] = 0x77, ["f9"] = 0x78, ["f10"] = 0x79, ["f11"] = 0x7A, ["f12"] = 0x7B,
        ["browserback"] = 0xA6, ["browserforward"] = 0xA7
    };

    private static ushort ToVk(string k)
    {
        if (Vk.TryGetValue(k, out var v)) return v;
        if (k.Length == 1)
        {
            var c = char.ToUpperInvariant(k[0]);
            if (c is >= 'A' and <= 'Z' or >= '0' and <= '9') return c;
        }
        throw new InvalidOperationException($"Unknown key '{k}'");
    }

    private static bool Extended(ushort vk) => vk is 0x25 or 0x26 or 0x27 or 0x28 or 0x2D or 0x2E or 0x24 or 0x23 or 0x21 or 0x22;

    /** Press a combo like "ctrl+l", "alt+left", "enter", "win+d". */
    public static JsonNode Keys(long hwnd, string combo)
    {
        if (hwnd != 0) Windows.Activate(new IntPtr(hwnd));
        var parts = combo.Split('+', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(ToVk).ToArray();
        var list = new List<Native.INPUT>();
        foreach (var vk in parts)
            list.Add(new Native.INPUT { type = Native.INPUT_KEYBOARD, u = new Native.InputUnion { ki = new Native.KEYBDINPUT { wVk = vk, dwFlags = Extended(vk) ? Native.KEYEVENTF_EXTENDEDKEY : 0 } } });
        foreach (var vk in parts.Reverse())
            list.Add(new Native.INPUT { type = Native.INPUT_KEYBOARD, u = new Native.InputUnion { ki = new Native.KEYBDINPUT { wVk = vk, dwFlags = Native.KEYEVENTF_KEYUP | (Extended(vk) ? Native.KEYEVENTF_EXTENDEDKEY : 0) } } });
        Native.SendInput((uint)list.Count, list.ToArray(), Size);
        Thread.Sleep(60);
        return new JsonObject { ["sent"] = combo };
    }

    /** Type Unicode text (works for every Indian script) via KEYEVENTF_UNICODE. */
    public static JsonNode TypeText(long hwnd, string text)
    {
        if (hwnd != 0) Windows.Activate(new IntPtr(hwnd));
        var list = new List<Native.INPUT>();
        foreach (var ch in text)
        {
            if (ch == '\n') { list.AddRange(KeyTap(0x0D)); continue; }
            list.Add(new Native.INPUT { type = Native.INPUT_KEYBOARD, u = new Native.InputUnion { ki = new Native.KEYBDINPUT { wScan = ch, dwFlags = Native.KEYEVENTF_UNICODE } } });
            list.Add(new Native.INPUT { type = Native.INPUT_KEYBOARD, u = new Native.InputUnion { ki = new Native.KEYBDINPUT { wScan = ch, dwFlags = Native.KEYEVENTF_UNICODE | Native.KEYEVENTF_KEYUP } } });
        }
        foreach (var chunk in list.Chunk(200)) { Native.SendInput((uint)chunk.Length, chunk, Size); Thread.Sleep(10); }
        return new JsonObject { ["typed"] = text.Length };
    }

    private static IEnumerable<Native.INPUT> KeyTap(ushort vk) => new[]
    {
        new Native.INPUT { type = Native.INPUT_KEYBOARD, u = new Native.InputUnion { ki = new Native.KEYBDINPUT { wVk = vk } } },
        new Native.INPUT { type = Native.INPUT_KEYBOARD, u = new Native.InputUnion { ki = new Native.KEYBDINPUT { wVk = vk, dwFlags = Native.KEYEVENTF_KEYUP } } }
    };
}

// ─────────────────────────────────────────────────────────────────────────────
internal static class Launcher
{
    private record AppEntry(string Name, string Path);
    private static List<AppEntry>? _apps;

    /** Every launchable app (desktop + Store) as Windows lists it in Start. */
    private static List<AppEntry> Apps()
    {
        if (_apps != null) return _apps;
        var list = new List<AppEntry>();
        var shellType = Type.GetTypeFromProgID("Shell.Application") ?? throw new InvalidOperationException("Shell unavailable");
        dynamic shell = Activator.CreateInstance(shellType)!;
        dynamic folder = shell.NameSpace("shell:AppsFolder");
        foreach (dynamic item in folder.Items())
        {
            string name = item.Name; string path = item.Path;
            if (!string.IsNullOrWhiteSpace(name) && !string.IsNullOrWhiteSpace(path)) list.Add(new AppEntry(name, path));
        }
        return _apps = list;
    }

    public static JsonNode ListApps()
    {
        var arr = new JsonArray();
        foreach (var a in Apps().OrderBy(a => a.Name)) arr.Add(a.Name);
        return arr;
    }

    private static readonly Dictionary<string, string> Aliases = new(StringComparer.OrdinalIgnoreCase)
    {
        ["settings"] = "ms-settings:", ["windows settings"] = "ms-settings:", ["calculator"] = "calc.exe",
        ["notepad"] = "notepad.exe", ["paint"] = "mspaint.exe", ["file explorer"] = "explorer.exe",
        ["explorer"] = "explorer.exe", ["files"] = "explorer.exe", ["clock"] = "ms-clock:", ["alarms"] = "ms-clock:",
        ["calendar"] = "outlookcal:", ["mail"] = "outlookmail:", ["camera"] = "microsoft.windows.camera:",
        ["photos"] = "ms-photos:", ["store"] = "ms-windows-store:", ["microsoft store"] = "ms-windows-store:"
    };

    public static JsonNode Launch(string target)
    {
        var t = target.Trim();
        // Only installed apps by name (or the fixed alias table). Never paths, commands or URIs:
        // those could run arbitrary programs. Websites go through the app's https-only open_url.
        if (t.Length == 0 || t.Length > 60 || t.IndexOfAny(new[] { ':', '/', '\\', '"', '<', '>', '|' }) >= 0)
            throw new InvalidOperationException("Only installed apps can be opened by name.");

        var apps = Apps();
        var q = t.ToLowerInvariant();
        var match = apps.FirstOrDefault(a => a.Name.Equals(t, StringComparison.OrdinalIgnoreCase))
                    ?? apps.FirstOrDefault(a => a.Name.ToLowerInvariant().StartsWith(q))
                    ?? apps.FirstOrDefault(a => a.Name.ToLowerInvariant().Split(' ').Contains(q))
                    ?? apps.FirstOrDefault(a => a.Name.ToLowerInvariant().Contains(q));
        if (match != null)
        {
            Process.Start(new ProcessStartInfo("explorer.exe", $"shell:AppsFolder\\{match.Path}") { UseShellExecute = true });
            return new JsonObject { ["launched"] = match.Name, ["via"] = "start" };
        }
        if (Aliases.TryGetValue(t, out var alias))
        {
            Process.Start(new ProcessStartInfo(alias) { UseShellExecute = true });
            return new JsonObject { ["launched"] = t, ["via"] = "alias" };
        }
        throw new InvalidOperationException($"No installed app called '{target}' was found.");
    }
}

// ─────────────────────────────────────────────────────────────────────────────
internal static class Dictation
{
    /** Offline speech recognition through Windows' installed recognizer (fallback when cloud speech is unavailable). */
    public static JsonNode Once(string? culture, int timeoutMs)
    {
        var installed = System.Speech.Recognition.SpeechRecognitionEngine.InstalledRecognizers();
        if (installed.Count == 0) throw new InvalidOperationException("No offline Windows speech recognizer is installed.");
        var info = installed.FirstOrDefault(r => culture != null && r.Culture.Name.Equals(culture, StringComparison.OrdinalIgnoreCase))
                   ?? installed.FirstOrDefault(r => r.Culture.TwoLetterISOLanguageName == (culture ?? "en")[..2])
                   ?? installed[0];
        using var engine = new System.Speech.Recognition.SpeechRecognitionEngine(info);
        engine.LoadGrammar(new System.Speech.Recognition.DictationGrammar());
        engine.SetInputToDefaultAudioDevice();
        engine.InitialSilenceTimeout = TimeSpan.FromMilliseconds(Math.Min(timeoutMs, 7000));
        engine.EndSilenceTimeout = TimeSpan.FromMilliseconds(900);
        var r = engine.Recognize(TimeSpan.FromMilliseconds(timeoutMs));
        return new JsonObject
        {
            ["text"] = r?.Text ?? "", ["confidence"] = r?.Confidence ?? 0, ["culture"] = info.Culture.Name
        };
    }
}

// ─────────────────────────────────────────────────────────────────────────────
internal static class Wake
{
    private static System.Speech.Recognition.SpeechRecognitionEngine? _engine;
    private static readonly string[] WakePhrases =
        { "hey bot", "ok bot", "okay bot", "hello bot", "hey assissbot", "assissbot", "ok assissbot", "okay assissbot", "hello assissbot", "hey assist bot", "assist bot", "hey assistant" };
    private static readonly string[] StopPhrases =
        { "stop", "stop bot", "bot stop", "cancel bot", "stop it", "stop assissbot", "assissbot stop", "cancel", "be quiet", "quiet", "ruko", "band karo" };

    /**
     * Always-on, ON-DEVICE wake/stop listener (Windows' built-in recognizer — nothing leaves the
     * PC). A dictation grammar absorbs ordinary speech so it is not forced into a false match.
     */
    public static JsonNode Start(string? culture)
    {
        Stop();
        var installed = System.Speech.Recognition.SpeechRecognitionEngine.InstalledRecognizers();
        if (installed.Count == 0) throw new InvalidOperationException("No offline Windows speech recognizer is installed.");
        var info = installed.FirstOrDefault(r => culture != null && r.Culture.Name.Equals(culture, StringComparison.OrdinalIgnoreCase))
                   ?? installed.FirstOrDefault(r => r.Culture.TwoLetterISOLanguageName == "en")
                   ?? installed[0];
        var engine = new System.Speech.Recognition.SpeechRecognitionEngine(info);

        var wake = new System.Speech.Recognition.Grammar(new System.Speech.Recognition.GrammarBuilder(
            new System.Speech.Recognition.Choices(WakePhrases)) { Culture = info.Culture }) { Name = "wake", Priority = 2 };
        var stop = new System.Speech.Recognition.Grammar(new System.Speech.Recognition.GrammarBuilder(
            new System.Speech.Recognition.Choices(StopPhrases)) { Culture = info.Culture }) { Name = "stop", Priority = 2 };
        var garbage = new System.Speech.Recognition.DictationGrammar { Name = "garbage", Priority = 0 };
        engine.LoadGrammar(wake);
        engine.LoadGrammar(stop);
        engine.LoadGrammar(garbage);
        engine.SetInputToDefaultAudioDevice();
        engine.SpeechRecognized += (_, e) =>
        {
            var g = e.Result.Grammar?.Name;
            var c = e.Result.Confidence;
            if (g == "wake" && c >= 0.72f) Program.Event(new JsonObject { ["event"] = "wake", ["phrase"] = e.Result.Text, ["confidence"] = c });
            else if (g == "stop" && c >= 0.80f) Program.Event(new JsonObject { ["event"] = "stopWord", ["phrase"] = e.Result.Text, ["confidence"] = c });
        };
        engine.RecognizeAsync(System.Speech.Recognition.RecognizeMode.Multiple);
        _engine = engine;
        return new JsonObject { ["listening"] = true, ["culture"] = info.Culture.Name };
    }

    public static JsonNode Stop()
    {
        if (_engine != null)
        {
            try { _engine.RecognizeAsyncCancel(); } catch { /* already stopped */ }
            _engine.Dispose();
            _engine = null;
        }
        return new JsonObject { ["listening"] = false };
    }
}

// ─────────────────────────────────────────────────────────────────────────────
internal static class Toasts
{
    private static bool _started;
    private static readonly HashSet<string> Seen = new();

    /** Watch for Windows toast notifications and emit their app name + text. Read-only. */
    public static JsonNode Start()
    {
        if (_started) return new JsonObject { ["watching"] = true };
        Automation.AddAutomationEventHandler(WindowPattern.WindowOpenedEvent, AutomationElement.RootElement, TreeScope.Subtree, (sender, _) =>
        {
            try
            {
                if (sender is not AutomationElement el) return;
                var cls = el.Current.ClassName ?? "";
                var name = el.Current.Name ?? "";
                if (!(cls.Contains("CoreWindow") || cls.Contains("Toast")) || !name.Contains("notification", StringComparison.OrdinalIgnoreCase)) return;
                // Only the real Windows notification host can produce a toast.
                var host = Native.ProcessName(el.Current.ProcessId).ToLowerInvariant();
                if (host is not ("shellexperiencehost" or "explorer" or "shellhost" or "startmenuexperiencehost")) return;
                Thread.Sleep(250); // let the toast lay out its text
                var texts = el.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text))
                    .Cast<AutomationElement>().Select(t => t.Current.Name?.Trim() ?? "").Where(t => t.Length > 0).Distinct().ToList();
                if (texts.Count == 0) return;
                var key = string.Join("|", texts);
                lock (Seen) { if (!Seen.Add(key)) return; if (Seen.Count > 200) Seen.Clear(); }
                Program.Event(new JsonObject
                {
                    ["event"] = "notification",
                    ["app"] = texts[0],
                    ["text"] = string.Join(". ", texts.Skip(1)).Trim()
                });
            }
            catch { /* toast vanished mid-read */ }
        });
        _started = true;
        return new JsonObject { ["watching"] = true };
    }
}

// ─────────────────────────────────────────────────────────────────────────────
/**
 * Teach Once: while the user explicitly demonstrates a workflow, record WHAT they used —
 * semantic steps (control label, type, app), never coordinates and never keystrokes.
 * Password fields are skipped; private apps are filtered again on the Node side.
 */
internal static class Teach
{
    private static bool _on;
    private static HashSet<int> _exclude = new();
    private static AutomationElement? _focusedEdit;
    private static string _editStart = "";
    private static string? _editTitle;
    private static AutomationEventHandler? _invoked, _selected;
    private static AutomationFocusChangedEventHandler? _focus;

    public static JsonNode Start(HashSet<int> exclude)
    {
        if (_on) return new JsonObject { ["recording"] = true };
        _exclude = exclude;
        _invoked = (s, _) => Record(s as AutomationElement, "click");
        _selected = (s, _) => Record(s as AutomationElement, "select");
        _focus = (s, _) => OnFocus(s as AutomationElement);
        Automation.AddAutomationEventHandler(InvokePattern.InvokedEvent, AutomationElement.RootElement, TreeScope.Subtree, _invoked);
        Automation.AddAutomationEventHandler(SelectionItemPattern.ElementSelectedEvent, AutomationElement.RootElement, TreeScope.Subtree, _selected);
        Automation.AddAutomationFocusChangedEventHandler(_focus);
        _on = true;
        return new JsonObject { ["recording"] = true };
    }

    public static JsonNode Stop()
    {
        if (!_on) return new JsonObject { ["recording"] = false };
        FlushEdit();
        try { if (_invoked != null) Automation.RemoveAutomationEventHandler(InvokePattern.InvokedEvent, AutomationElement.RootElement, _invoked); } catch { }
        try { if (_selected != null) Automation.RemoveAutomationEventHandler(SelectionItemPattern.ElementSelectedEvent, AutomationElement.RootElement, _selected); } catch { }
        try { if (_focus != null) Automation.RemoveAutomationFocusChangedEventHandler(_focus); } catch { }
        _on = false;
        return new JsonObject { ["recording"] = false };
    }

    private static void OnFocus(AutomationElement? el)
    {
        if (!_on || el == null) return;
        try
        {
            FlushEdit(); // leaving a text field: record what ended up in it
            var ct = el.Current.ControlType;
            if ((ct == ControlType.Edit || ct == ControlType.ComboBox || ct == ControlType.Document) && !el.Current.IsPassword
                && el.TryGetCurrentPattern(ValuePattern.Pattern, out var vp))
            {
                _focusedEdit = el;
                _editStart = ((ValuePattern)vp).Current.Value ?? "";
                // The owning window is captured NOW: by the time focus leaves, another window may be in front.
                _editTitle = WindowTitleOf(el);
            }
        }
        catch { /* element vanished */ }
    }

    private static void FlushEdit()
    {
        var el = _focusedEdit;
        _focusedEdit = null;
        if (el == null) return;
        try
        {
            if (el.Current.IsPassword || !el.TryGetCurrentPattern(ValuePattern.Pattern, out var vp)) return;
            var value = ((ValuePattern)vp).Current.Value ?? "";
            if (value == _editStart || value.Length == 0) return;
            Record(el, "type", value.Length > 300 ? value[..300] : value, _editTitle);
        }
        catch { /* gone */ }
    }

    /** Title of the element's OWN top-level window (not whatever happens to be in front). */
    private static string? WindowTitleOf(AutomationElement el)
    {
        try
        {
            var walker = TreeWalker.ControlViewWalker;
            AutomationElement node = el;
            while (true)
            {
                var parent = walker.GetParent(node);
                if (parent == null || parent == AutomationElement.RootElement) break;
                node = parent;
            }
            var h = new IntPtr(node.Current.NativeWindowHandle);
            var t = h != IntPtr.Zero ? Native.Title(h) : (node.Current.Name ?? "");
            return string.IsNullOrWhiteSpace(t) ? null : t;
        }
        catch { return null; } // unknown owner: the caller drops the step (fail closed)
    }

    private static void Record(AutomationElement? el, string kind, string? value = null, string? ownerTitle = null)
    {
        if (!_on || el == null) return;
        try
        {
            var pid = el.Current.ProcessId;
            if (_exclude.Contains(pid) || el.Current.IsPassword) return;
            // Without the owning window we cannot rule out a private app: record nothing.
            var title = kind == "type" ? ownerTitle : WindowTitleOf(el);
            if (string.IsNullOrWhiteSpace(title)) return;
            var label = (el.Current.Name ?? "").Trim();
            if (label.Length == 0) label = (el.Current.AutomationId ?? "").Trim();
            if (label.Length == 0 && kind != "type") return; // nothing a human (or replay) could name
            var o = new JsonObject
            {
                ["event"] = "teach",
                ["kind"] = kind,
                ["process"] = Native.ProcessName(pid),
                ["title"] = title,
                ["label"] = label.Length > 120 ? label[..120] : label,
                ["controlType"] = el.Current.ControlType.ProgrammaticName.Replace("ControlType.", "")
            };
            if (value != null) o["value"] = value;
            Program.Event(o);
        }
        catch { /* element vanished mid-read */ }
    }
}
