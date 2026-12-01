package com.assissbot.app.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.assissbot.app.ui.theme.Assissbot

enum class OrbState { IDLE, LISTENING, PROCESSING, SPEAKING, AWAITING, ERROR }

/**
 * The Assissbot voice orb.
 *  - LISTENING: ring radius follows the REAL microphone amplitude (spring-smoothed).
 *  - PROCESSING: a constant-speed arc (linear easing — constant motion).
 *  - SPEAKING: a slow breathing halo (indicates speech, not a fake level meter).
 *  - AWAITING: amber ring — a decision is needed.
 * Reduced motion: no scaling or rotation; state is conveyed by colour/opacity only.
 */
@Composable
fun VoiceOrb(
    state: OrbState,
    amplitude: Float,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    size: Dp = 68.dp,
    contentDescription: String
) {
    val reduced = Assissbot.reducedMotion
    val st = Assissbot.state
    val cs = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }

    val level by animateFloatAsState(
        targetValue = if (state == OrbState.LISTENING && !reduced) amplitude.coerceIn(0f, 1f) else 0f,
        animationSpec = spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessMediumLow),
        label = "level"
    )
    val infinite = rememberInfiniteTransition(label = "orb")
    val sweep by infinite.animateFloat(
        initialValue = 0f, targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(1100, easing = LinearEasing)), label = "sweep"
    )
    val breathe by infinite.animateFloat(
        initialValue = 0.25f, targetValue = 0.6f,
        animationSpec = infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "breathe"
    )

    val ringColor = when (state) {
        OrbState.AWAITING -> st.awaiting
        OrbState.ERROR -> st.failed
        else -> cs.onBackground
    }

    Box(
        modifier = modifier
            .size(size + 36.dp)
            .semantics {
                this.contentDescription = contentDescription
                role = Role.Button
            }
            .clickable(interaction, indication = null, onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Canvas(Modifier.size(size + 36.dp)) {
            val c = Offset(this.size.width / 2, this.size.height / 2)
            val base = size.toPx() / 2
            when (state) {
                OrbState.LISTENING -> {
                    val r = base + 4.dp.toPx() + level * 16.dp.toPx()
                    drawCircle(ringColor.copy(alpha = 0.10f + level * 0.25f), radius = r + 6.dp.toPx())
                    drawCircle(ringColor.copy(alpha = 0.35f + level * 0.5f), radius = r, style = Stroke(1.5.dp.toPx()))
                }
                OrbState.PROCESSING -> {
                    val r = base + 7.dp.toPx()
                    drawCircle(ringColor.copy(alpha = 0.12f), radius = r, style = Stroke(1.5.dp.toPx()))
                    if (!reduced) {
                        drawArc(
                            ringColor.copy(alpha = 0.85f), startAngle = sweep, sweepAngle = 70f, useCenter = false,
                            topLeft = Offset(c.x - r, c.y - r), size = Size(r * 2, r * 2), style = Stroke(1.5.dp.toPx())
                        )
                    }
                }
                OrbState.SPEAKING -> {
                    val a = if (reduced) 0.4f else breathe
                    drawCircle(ringColor.copy(alpha = a * 0.35f), radius = base + 10.dp.toPx())
                    drawCircle(ringColor.copy(alpha = a), radius = base + 5.dp.toPx(), style = Stroke(1.5.dp.toPx()))
                }
                OrbState.AWAITING, OrbState.ERROR -> {
                    drawCircle(ringColor.copy(alpha = 0.9f), radius = base + 6.dp.toPx(), style = Stroke(2.dp.toPx()))
                }
                OrbState.IDLE -> Unit
            }
            drawCircle(cs.primary, radius = base, center = c)
        }
        AssissbotMark(size = size * 0.42f, tint = cs.onPrimary)
    }
}
