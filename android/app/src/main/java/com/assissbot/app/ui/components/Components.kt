package com.assissbot.app.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.assissbot.app.R
import com.assissbot.app.ui.theme.Assissbot
import com.assissbot.app.ui.theme.Motion
import com.assissbot.app.ui.theme.Space

/** Subtle press feedback (0.97) — the interface confirms it heard the touch. */
@Composable
fun Modifier.pressScale(interaction: MutableInteractionSource): Modifier {
    val pressed by interaction.collectIsPressedAsState()
    val reduced = Assissbot.reducedMotion
    val scale by animateFloatAsState(
        targetValue = if (pressed && !reduced) Motion.PRESS_SCALE else 1f,
        animationSpec = tween(Motion.PRESS_MS, easing = Motion.EaseOut),
        label = "press"
    )
    return this.graphicsLayer { scaleX = scale; scaleY = scale }
}

/** The Assissbot flame mark, tinted to the current foreground. */
@Composable
fun AssissbotMark(size: Dp, modifier: Modifier = Modifier, tint: Color = MaterialTheme.colorScheme.onBackground) {
    Image(
        painter = painterResource(R.drawable.assissbot_mark),
        contentDescription = null,
        colorFilter = ColorFilter.tint(tint),
        modifier = modifier.size(size)
    )
}

/** Hairline-bordered surface — depth through borders, not shadows. */
@Composable
fun HairlineCard(
    modifier: Modifier = Modifier,
    padding: Dp = Space.md,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    val interaction = remember { MutableInteractionSource() }
    val shape = MaterialTheme.shapes.large
    Column(
        modifier = modifier
            .then(if (onClick != null) Modifier.pressScale(interaction) else Modifier)
            .clip(shape)
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .border(1.dp, Assissbot.state.hairline, shape)
            .then(if (onClick != null) Modifier.clickable(interaction, indication = null, onClick = onClick) else Modifier)
            .padding(padding),
        content = content
    )
}

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text.uppercase(),
        style = MaterialTheme.typography.labelSmall,
        color = Assissbot.state.textFaint,
        modifier = modifier.padding(start = Space.xxs, bottom = Space.xs)
    )
}

enum class ButtonKind { PRIMARY, SECONDARY, DANGER, GHOST }

@Composable
fun AssissbotButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    kind: ButtonKind = ButtonKind.PRIMARY,
    icon: ImageVector? = null,
    enabled: Boolean = true
) {
    val interaction = remember { MutableInteractionSource() }
    val cs = MaterialTheme.colorScheme
    val (bg, fg, border) = when (kind) {
        ButtonKind.PRIMARY -> Triple(cs.primary, cs.onPrimary, Color.Transparent)
        ButtonKind.SECONDARY -> Triple(cs.surfaceContainerHigh, cs.onSurface, Assissbot.state.hairline)
        ButtonKind.DANGER -> Triple(Assissbot.state.stop, Color.White, Color.Transparent)
        ButtonKind.GHOST -> Triple(Color.Transparent, cs.onSurface, Assissbot.state.hairline)
    }
    val shape = RoundedCornerShape(14.dp)
    Row(
        modifier = modifier
            .heightIn(min = 52.dp)
            .pressScale(interaction)
            .graphicsLayer { alpha = if (enabled) 1f else 0.4f }
            .clip(shape)
            .background(bg)
            .border(1.dp, border, shape)
            .clickable(interaction, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = Space.lg),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(Space.xs))
        }
        Text(text, style = MaterialTheme.typography.labelLarge, color = fg, textAlign = TextAlign.Center)
    }
}

/** Small status capsule with an optional state dot. */
@Composable
fun StatusPill(text: String, dot: Color? = null, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceContainerHigh)
            .border(1.dp, Assissbot.state.hairline, CircleShape)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (dot != null) {
            Box(Modifier.size(6.dp).clip(CircleShape).background(dot))
            Spacer(Modifier.width(6.dp))
        }
        Text(text, style = MaterialTheme.typography.labelMedium, color = Assissbot.state.textMuted)
    }
}

/** Segmented control (Board / List / Timeline style). */
@Composable
fun Segmented(
    options: List<Pair<String, String>>,
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .border(1.dp, Assissbot.state.hairline, RoundedCornerShape(12.dp))
            .padding(3.dp)
    ) {
        options.forEach { (id, label) ->
            val isSel = id == selected
            Box(
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 40.dp)
                    .clip(RoundedCornerShape(9.dp))
                    .background(if (isSel) MaterialTheme.colorScheme.surfaceContainerHighest else Color.Transparent)
                    .semantics { this.selected = isSel; role = Role.Tab }
                    .clickable { onSelect(id) },
                contentAlignment = Alignment.Center
            ) {
                Text(
                    label,
                    style = MaterialTheme.typography.labelLarge,
                    color = if (isSel) MaterialTheme.colorScheme.onSurface else Assissbot.state.textFaint
                )
            }
        }
    }
}

/** Settings-style row: 56dp minimum, title + optional subtitle + trailing slot. */
@Composable
fun ListRow(
    title: String,
    subtitle: String? = null,
    leading: ImageVector? = null,
    onClick: (() -> Unit)? = null,
    trailing: @Composable RowScope.() -> Unit = {}
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = Space.md, vertical = Space.sm),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (leading != null) {
            Icon(leading, contentDescription = null, tint = Assissbot.state.textMuted, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(Space.sm))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface)
            if (subtitle != null) {
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = Assissbot.state.textFaint)
            }
        }
        trailing()
    }
}

/** Entrance that never starts from nothing: 0.95 + fade in, faster fade out. */
@Composable
fun Reveal(visible: Boolean, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val reduced = Assissbot.reducedMotion
    AnimatedVisibility(
        visible = visible,
        modifier = modifier,
        enter = fadeIn(tween(Motion.ENTER_MS, easing = Motion.EaseOut)) +
            (if (reduced) fadeIn(tween(0)) else scaleIn(tween(Motion.ENTER_MS, easing = Motion.EaseOut), initialScale = Motion.ENTER_SCALE)),
        exit = fadeOut(tween(Motion.EXIT_MS, easing = Motion.EaseOut)) +
            (if (reduced) fadeOut(tween(0)) else scaleOut(tween(Motion.EXIT_MS, easing = Motion.EaseOut), targetScale = Motion.ENTER_SCALE))
    ) { content() }
}

/** Accessible description helper. */
fun Modifier.describe(text: String) = this.semantics { contentDescription = text }
