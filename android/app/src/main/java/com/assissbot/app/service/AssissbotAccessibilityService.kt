package com.assissbot.app.service

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.graphics.Rect
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.assissbot.app.domain.execution.SensitiveApps
import com.assissbot.app.domain.perception.Bounds
import com.assissbot.app.domain.perception.ElementRole
import com.assissbot.app.domain.perception.PerceptionHub
import com.assissbot.app.domain.perception.ScreenElement
import com.assissbot.app.domain.perception.ScreenObservation
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Assissbot AccessibilityService – lets the AI agent:
 *  - Read all visible text on screen
 *  - Click elements by text / contentDescription / resourceId
 *  - Input text into focused fields
 *  - Scroll in any direction
 *  - Press system keys (Back, Home, Recents)
 *
 * The service exposes a companion-object singleton so that domain-layer
 * ScreenTool can call it from the same process without a binder.
 */
class AssissbotAccessibilityService : AccessibilityService() {

    // ─── Singleton access ────────────────────────────────────────────────────

    companion object {
        private val _instance = MutableStateFlow<AssissbotAccessibilityService?>(null)
        val instance: StateFlow<AssissbotAccessibilityService?> = _instance.asStateFlow()

        fun isActive(): Boolean = _instance.value != null

        private const val OBSERVE_DEBOUNCE_MS = 350L
        private const val MAX_ELEMENTS = 300
    }

    // ─── Lifecycle ────────────────────────────────────────────────────────────

    private val mainHandler = Handler(Looper.getMainLooper())
    private val observeRunnable = Runnable { captureObservation() }

    override fun onServiceConnected() {
        _instance.value = this
        PerceptionHub.refresher = { observe() }
        captureObservation()
    }

    override fun onInterrupt() { /* required, usually empty */ }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        event ?: return
        when (event.eventType) {
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED,
            AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED,
            AccessibilityEvent.TYPE_WINDOWS_CHANGED,
            AccessibilityEvent.TYPE_VIEW_SCROLLED -> {
                // Coalesce bursts of events into one observation (debounce).
                mainHandler.removeCallbacks(observeRunnable)
                mainHandler.postDelayed(observeRunnable, OBSERVE_DEBOUNCE_MS)
            }
        }
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(observeRunnable)
        _instance.value = null
        PerceptionHub.refresher = null
        PerceptionHub.reset()
        super.onDestroy()
    }

    // ─── Perception Engine: structured, versioned observations ────────────────

    /** Build a semantic observation of the active window and feed the Delta engine. */
    private fun captureObservation() {
        val obs = observe() ?: return
        if (obs.packageName == packageName) return   // don't narrate Assissbot's own UI
        PerceptionHub.ingest(obs)
    }

    /**
     * Snapshot the active window as a [ScreenObservation]. Password fields are recorded as
     * "password field" with NO text — Assissbot never reads or stores credentials.
     */
    fun observe(): ScreenObservation? {
        val root = rootInActiveWindow ?: return null
        val pkg = root.packageName?.toString().orEmpty()
        val title = root.window?.title?.toString().orEmpty()
        val elements = ArrayList<ScreenElement>(128)
        if (SensitiveApps.isPrivate(pkg)) {
            // Payment / banking apps: record only that the app is open. No content is
            // captured, stored, or ever sent to an AI provider.
            root.recycle()
            elements += ScreenElement(
                key = "private",
                role = ElementRole.TEXT,
                label = "Private app — Assissbot does not read this screen. Complete this step yourself."
            )
            return ScreenObservation(PerceptionHub.nextVersion(), pkg, title, System.currentTimeMillis(), elements)
        }
        val idCounts = HashMap<String, Int>()
        walk(root, "0", elements, idCounts)
        root.recycle()
        // Window-level secrecy: if anything on screen mentions an OTP / PIN / login code (or
        // this is an SMS / notification surface), mask every bare 4–8 digit number on it.
        val forceRedact = SensitiveApps.isCodeSurface(pkg) || elements.any { SensitiveApps.hasSecretContext(it.label) }
        if (forceRedact) {
            for (i in elements.indices) {
                val e = elements[i]
                elements[i] = e.copy(
                    label = SensitiveApps.redact(e.label, force = true),
                    value = SensitiveApps.redact(e.value, isInputValue = e.editable, force = true)
                )
            }
        }
        return ScreenObservation(
            version = PerceptionHub.nextVersion(),
            packageName = pkg,
            windowTitle = title,
            timestampMs = System.currentTimeMillis(),
            elements = elements
        )
    }

    private fun walk(
        node: AccessibilityNodeInfo,
        path: String,
        out: MutableList<ScreenElement>,
        idCounts: MutableMap<String, Int>
    ) {
        if (out.size >= MAX_ELEMENTS || !node.isVisibleToUser) return

        val cls = node.className?.toString().orEmpty()
        val rid = node.viewIdResourceName?.substringAfter('/').orEmpty()
        val isPassword = node.isPassword
        val text = if (isPassword) "" else node.text?.toString()?.trim().orEmpty()
        val desc = node.contentDescription?.toString()?.trim().orEmpty()
        val hint = node.hintText?.toString()?.trim().orEmpty()

        val role = when {
            node.isEditable -> ElementRole.INPUT
            cls.endsWith("CheckBox") -> ElementRole.CHECKBOX
            cls.endsWith("Switch") || cls.endsWith("ToggleButton") -> ElementRole.SWITCH
            cls.contains("ProgressBar") -> ElementRole.PROGRESS
            cls.contains("Dialog") -> ElementRole.DIALOG
            (cls.endsWith("ImageView") || cls.endsWith("ImageButton")) && !node.isClickable -> ElementRole.IMAGE
            node.isClickable -> ElementRole.BUTTON
            node.isScrollable -> ElementRole.LIST
            text.isNotEmpty() || desc.isNotEmpty() -> ElementRole.TEXT
            else -> ElementRole.CONTAINER
        }

        val label = SensitiveApps.redact(when {
            isPassword -> "password field"
            role == ElementRole.INPUT -> desc.ifEmpty { hint }.ifEmpty { rid }
            else -> text.ifEmpty { desc }
        })
        // Typed values are redacted when they look like codes/PINs (e.g. an OTP field).
        val value = if (role == ElementRole.INPUT && !isPassword) SensitiveApps.redact(text, isInputValue = true) else ""

        val meaningful = label.isNotEmpty() || node.isClickable || node.isEditable ||
            node.isScrollable || role == ElementRole.PROGRESS || role == ElementRole.DIALOG
        if (meaningful) {
            val key = if (rid.isNotEmpty()) {
                val n = (idCounts[rid] ?: 0) + 1
                idCounts[rid] = n
                "rid:$rid#$n"
            } else "p:$path"
            val r = Rect().also { node.getBoundsInScreen(it) }
            out += ScreenElement(
                key = key,
                role = role,
                label = label,
                value = value,
                resourceId = rid,
                bounds = Bounds(r.left, r.top, r.right, r.bottom),
                clickable = node.isClickable,
                editable = node.isEditable,
                scrollable = node.isScrollable,
                enabled = node.isEnabled,
                checked = node.isChecked,
                selected = node.isSelected,
                focused = node.isFocused
            )
        }

        for (i in 0 until node.childCount) {
            node.getChild(i)?.let { child ->
                walk(child, "$path.$i", out, idCounts)
                child.recycle()
            }
        }
    }

    // ─── Screen reading ───────────────────────────────────────────────────────

    /**
     * Returns a structured dump of all visible text and interactive elements.
     * Format: each node on its own line as "[TYPE] text | id=... | desc=..."
     */
    fun readScreen(): String =
        // Always via the redacted semantic observation (private apps, passwords and
        // one-time codes are never exposed).
        observe()?.toPrompt() ?: "No active window available."

    private fun collectNodes(node: AccessibilityNodeInfo, sb: StringBuilder, depth: Int) {
        val indent = "  ".repeat(depth.coerceAtMost(6))
        val text = node.text?.toString()?.trim()
        val desc = node.contentDescription?.toString()?.trim()
        val cls = node.className?.toString()?.substringAfterLast('.') ?: ""
        val id = node.viewIdResourceName?.substringAfter('/') ?: ""
        val clickable = node.isClickable
        val editable = node.isEditable

        val label = when {
            !text.isNullOrEmpty() -> text
            !desc.isNullOrEmpty() -> desc
            else -> null
        }

        if (label != null || clickable || editable) {
            val type = when {
                editable -> "INPUT"
                clickable -> "BUTTON"
                else -> "TEXT"
            }
            sb.appendLine(buildString {
                append("$indent[$type] ")
                if (label != null) append(label)
                if (id.isNotEmpty()) append(" | id=$id")
                if (desc != null && desc != label) append(" | desc=$desc")
            })
        }

        for (i in 0 until node.childCount) {
            node.getChild(i)?.let { child ->
                collectNodes(child, sb, depth + 1)
                child.recycle()
            }
        }
    }

    // ─── Click ────────────────────────────────────────────────────────────────

    /**
     * Finds the first node matching [query] (text, contentDescription, or resourceId)
     * and performs a click on it.
     * @return true if element found and clicked, false otherwise.
     */
    fun clickElement(query: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val node = findNode(root, query)
        val clicked = node?.performAction(AccessibilityNodeInfo.ACTION_CLICK) ?: false
        node?.recycle()
        root.recycle()
        return clicked
    }

    // ─── Input text ───────────────────────────────────────────────────────────

    /**
     * Finds the first editable field matching [fieldHint] (or the currently focused field
     * if [fieldHint] is blank) and types [text] into it.
     */
    fun inputText(text: String, fieldHint: String = ""): Boolean {
        val root = rootInActiveWindow ?: return false
        val node = if (fieldHint.isBlank()) {
            findFocusedEditable(root)
        } else {
            findEditableNode(root, fieldHint)
        }
        if (node == null) {
            root.recycle()
            return false
        }
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle().apply {
            putString(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        val result = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        node.recycle()
        root.recycle()
        return result
    }

    // ─── Scroll ───────────────────────────────────────────────────────────────

    /**
     * Scrolls the first scrollable container in the given direction.
     * [direction]: "up" | "down" | "left" | "right"
     */
    fun scroll(direction: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val action = when (direction.lowercase()) {
            "up" -> AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            "down" -> AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            "left" -> AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            "right" -> AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            else -> return false
        }
        val node = findScrollable(root)
        val result = node?.performAction(action) ?: false
        node?.recycle()
        root.recycle()
        return result
    }

    // ─── Swipe gesture ────────────────────────────────────────────────────────

    /**
     * Performs a swipe gesture across the screen center.
     * Useful for apps that don't expose accessibility nodes (e.g. games, maps).
     */
    fun swipe(direction: String, onResult: (Boolean) -> Unit) {
        val display = resources.displayMetrics
        val w = display.widthPixels.toFloat()
        val h = display.heightPixels.toFloat()

        val (startX, startY, endX, endY) = when (direction.lowercase()) {
            "up" -> listOf(w / 2, h * 0.7f, w / 2, h * 0.3f)
            "down" -> listOf(w / 2, h * 0.3f, w / 2, h * 0.7f)
            "left" -> listOf(w * 0.8f, h / 2, w * 0.2f, h / 2)
            "right" -> listOf(w * 0.2f, h / 2, w * 0.8f, h / 2)
            else -> { onResult(false); return }
        }

        val path = Path().apply {
            moveTo(startX, startY)
            lineTo(endX, endY)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 300))
            .build()
        dispatchGesture(gesture, object : GestureResultCallback() {
            override fun onCompleted(gestureDescription: GestureDescription) = onResult(true)
            override fun onCancelled(gestureDescription: GestureDescription) = onResult(false)
        }, null)
    }

    // ─── System actions ───────────────────────────────────────────────────────

    fun pressBack() = performGlobalAction(GLOBAL_ACTION_BACK)
    fun pressHome() = performGlobalAction(GLOBAL_ACTION_HOME)
    fun pressRecents() = performGlobalAction(GLOBAL_ACTION_RECENTS)
    fun pressNotifications() = performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)

    // ─── Tap by coordinate ───────────────────────────────────────────────────

    fun tapAt(x: Float, y: Float, onResult: (Boolean) -> Unit) {
        val path = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 50))
            .build()
        dispatchGesture(gesture, object : GestureResultCallback() {
            override fun onCompleted(g: GestureDescription) = onResult(true)
            override fun onCancelled(g: GestureDescription) = onResult(false)
        }, null)
    }

    // ─── Node search helpers ─────────────────────────────────────────────────

    private fun findNode(root: AccessibilityNodeInfo, query: String): AccessibilityNodeInfo? {
        val lq = query.lowercase()
        return searchTree(root) { node ->
            node.text?.toString()?.lowercase()?.contains(lq) == true ||
            node.contentDescription?.toString()?.lowercase()?.contains(lq) == true ||
            node.viewIdResourceName?.substringAfter('/')?.lowercase()?.contains(lq) == true
        }
    }

    private fun findEditableNode(root: AccessibilityNodeInfo, hint: String): AccessibilityNodeInfo? {
        val lh = hint.lowercase()
        return searchTree(root) { node ->
            node.isEditable && (
                node.text?.toString()?.lowercase()?.contains(lh) == true ||
                node.contentDescription?.toString()?.lowercase()?.contains(lh) == true ||
                node.hintText?.toString()?.lowercase()?.contains(lh) == true
            )
        }
    }

    private fun findFocusedEditable(root: AccessibilityNodeInfo): AccessibilityNodeInfo? =
        searchTree(root) { it.isEditable && it.isFocused }
            ?: searchTree(root) { it.isEditable }

    private fun findScrollable(root: AccessibilityNodeInfo): AccessibilityNodeInfo? =
        searchTree(root) { it.isScrollable }

    /** BFS through the node tree, returns first node where [predicate] is true. */
    private fun searchTree(
        root: AccessibilityNodeInfo,
        predicate: (AccessibilityNodeInfo) -> Boolean
    ): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (predicate(node)) return node
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { queue.add(it) }
            }
        }
        return null
    }

    // ─── Element-exact actions (target resolved by PerceptionHub) ───────────────

    /**
     * Find the live node occupying exactly [target]'s bounds — the element the policy
     * authorized — so we never act on a different node that merely shares a label.
     */
    /** Raw (un-redacted) label of a live node, using the same rules as [walk]. */
    private fun rawLabel(n: AccessibilityNodeInfo): String {
        if (n.isPassword) return "password field"
        val text = n.text?.toString()?.trim().orEmpty()
        val desc = n.contentDescription?.toString()?.trim().orEmpty()
        return if (n.isEditable)
            desc.ifEmpty { n.hintText?.toString()?.trim().orEmpty() }.ifEmpty { n.viewIdResourceName?.substringAfter('/').orEmpty() }
        else text.ifEmpty { desc }
    }

    private fun sameLabel(raw: String, target: ScreenElement) =
        SensitiveApps.redact(raw, force = true) == SensitiveApps.redact(target.label, force = true)

    /**
     * Find the live node that IS [target]: identical bounds AND identical label (or resource
     * id), preferring the deepest such node. Never a different node that merely overlaps.
     */
    private fun nodeFor(root: AccessibilityNodeInfo, target: ScreenElement): AccessibilityNodeInfo? {
        val r = Rect()
        var best: AccessibilityNodeInfo? = null
        var bestDepth = -1
        fun visit(n: AccessibilityNodeInfo, depth: Int) {
            n.getBoundsInScreen(r)
            val boundsMatch = r.left == target.bounds.left && r.top == target.bounds.top &&
                r.right == target.bounds.right && r.bottom == target.bounds.bottom
            val idMatch = target.resourceId.isNotEmpty() &&
                n.viewIdResourceName?.substringAfter('/') == target.resourceId
            if (boundsMatch && (sameLabel(rawLabel(n), target) || idMatch) &&
                (!target.editable || n.isEditable) && depth > bestDepth) {
                best = n; bestDepth = depth
            }
            for (i in 0 until n.childCount) n.getChild(i)?.let { visit(it, depth + 1) }
        }
        visit(root, 0)
        return best
    }

    /**
     * Click exactly [target]. If the matched node itself is not clickable, climb at most two
     * ancestors — and only through ancestors that carry NO different label (pure wrappers)
     * and fully contain the target. Otherwise return false so the caller can gesture-tap the
     * target's own centre instead of activating a differently-labelled control.
     */
    fun clickExact(target: ScreenElement): Boolean {
        val root = rootInActiveWindow ?: return false
        var node = nodeFor(root, target)
        var clicked = false
        var hops = 0
        val r = Rect()
        while (node != null && hops <= 2 && !clicked) {
            if (hops > 0) {
                val own = rawLabel(node)
                node.getBoundsInScreen(r)
                val wraps = r.left <= target.bounds.left && r.top <= target.bounds.top &&
                    r.right >= target.bounds.right && r.bottom >= target.bounds.bottom
                if (!wraps || (own.isNotEmpty() && !sameLabel(own, target))) break
            }
            if (node.isClickable) clicked = node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            if (!clicked) { node = node.parent; hops++ }
        }
        root.recycle()
        return clicked
    }

    /** Type into exactly [target] (an editable element resolved by PerceptionHub). */
    fun inputExact(target: ScreenElement, text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val node = nodeFor(root, target)
        if (node == null || !node.isEditable) { root.recycle(); return false }
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle().apply {
            putString(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        val ok = node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        root.recycle()
        return ok
    }

    // ─── Bounding box helper ─────────────────────────────────────────────────

    fun getNodeBounds(query: String): Rect? {
        val root = rootInActiveWindow ?: return null
        val node = findNode(root, query) ?: return null
        val bounds = Rect()
        node.getBoundsInScreen(bounds)
        node.recycle()
        root.recycle()
        return bounds
    }
}
