package com.assissbot.app.ui.theme

import android.app.Activity
import android.provider.Settings
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat

/*
 * Assissbot design system — see DESIGN_SYSTEM.md / MOTION_SYSTEM.md.
 *
 * Monochrome, zinc-scale neutrals (shadcn/Geist-like), hairline borders instead of shadows,
 * colour reserved for STATE only (listening, awaiting confirmation, verified, failed, stop).
 * Typography is the platform sans-serif so every Indian script falls back to Noto
 * automatically — no bundled font, no tofu, small APK.
 */

// ── Neutral scale ────────────────────────────────────────────────────────────
object Zinc {
    val z0 = Color(0xFF000000)
    val z50 = Color(0xFF09090B)
    val z100 = Color(0xFF111113)
    val z150 = Color(0xFF18181B)
    val z200 = Color(0xFF1F1F23)
    val z300 = Color(0xFF27272A)
    val z400 = Color(0xFF3F3F46)
    val z500 = Color(0xFF52525B)
    val z600 = Color(0xFF71717A)
    val z700 = Color(0xFFA1A1AA)
    val z800 = Color(0xFFD4D4D8)
    val z850 = Color(0xFFE4E4E7)
    val z900 = Color(0xFFF4F4F5)
    val z950 = Color(0xFFFAFAFA)
    val white = Color(0xFFFFFFFF)
}

/** Semantic state colours — the only colour in the product. */
@Immutable
data class StateColors(
    val listening: Color,
    val awaiting: Color,
    val verified: Color,
    val failed: Color,
    val stop: Color,
    val hairline: Color,
    val surfaceRaised: Color,
    val textMuted: Color,
    val textFaint: Color
)

private val DarkState = StateColors(
    listening = Color(0xFFFAFAFA),
    awaiting = Color(0xFFFFB020),
    verified = Color(0xFF34D399),
    failed = Color(0xFFF87171),
    stop = Color(0xFFFF453A),
    hairline = Zinc.z200,
    surfaceRaised = Zinc.z100,
    textMuted = Zinc.z700,
    textFaint = Zinc.z600
)

private val LightState = StateColors(
    listening = Zinc.z50,
    awaiting = Color(0xFFB45309),
    verified = Color(0xFF047857),
    failed = Color(0xFFB91C1C),
    stop = Color(0xFFD70015),
    hairline = Zinc.z850,
    surfaceRaised = Zinc.white,
    textMuted = Zinc.z500,
    textFaint = Zinc.z600
)

private val HighContrastState = StateColors(
    listening = Zinc.white,
    awaiting = Color(0xFFFFD60A),
    verified = Color(0xFF30D158),
    failed = Color(0xFFFF6961),
    stop = Color(0xFFFF453A),
    hairline = Zinc.white,
    surfaceRaised = Zinc.z0,
    textMuted = Zinc.white,
    textFaint = Zinc.z850
)

private val DarkColors: ColorScheme = darkColorScheme(
    primary = Zinc.z950, onPrimary = Zinc.z50,
    primaryContainer = Zinc.z200, onPrimaryContainer = Zinc.z950,
    secondary = Zinc.z700, onSecondary = Zinc.z50,
    secondaryContainer = Zinc.z150, onSecondaryContainer = Zinc.z900,
    tertiary = Zinc.z800, onTertiary = Zinc.z50,
    background = Zinc.z0, onBackground = Zinc.z950,
    surface = Zinc.z0, onSurface = Zinc.z950,
    surfaceVariant = Zinc.z150, onSurfaceVariant = Zinc.z700,
    surfaceContainerLowest = Zinc.z0, surfaceContainerLow = Zinc.z50,
    surfaceContainer = Zinc.z100, surfaceContainerHigh = Zinc.z150, surfaceContainerHighest = Zinc.z200,
    outline = Zinc.z300, outlineVariant = Zinc.z200,
    error = Color(0xFFF87171), onError = Zinc.z50,
    inverseSurface = Zinc.z950, inverseOnSurface = Zinc.z50
)

private val LightColors: ColorScheme = lightColorScheme(
    primary = Zinc.z50, onPrimary = Zinc.z950,
    primaryContainer = Zinc.z900, onPrimaryContainer = Zinc.z50,
    secondary = Zinc.z500, onSecondary = Zinc.white,
    secondaryContainer = Zinc.z900, onSecondaryContainer = Zinc.z50,
    tertiary = Zinc.z400, onTertiary = Zinc.white,
    background = Zinc.white, onBackground = Zinc.z50,
    surface = Zinc.white, onSurface = Zinc.z50,
    surfaceVariant = Zinc.z900, onSurfaceVariant = Zinc.z500,
    surfaceContainerLowest = Zinc.white, surfaceContainerLow = Zinc.z950,
    surfaceContainer = Zinc.z900, surfaceContainerHigh = Zinc.z850, surfaceContainerHighest = Zinc.z800,
    outline = Zinc.z800, outlineVariant = Zinc.z850,
    error = Color(0xFFB91C1C), onError = Zinc.white,
    inverseSurface = Zinc.z50, inverseOnSurface = Zinc.z950
)

private val HighContrastColors: ColorScheme = DarkColors.copy(
    onSurfaceVariant = Zinc.white, outline = Zinc.white, outlineVariant = Zinc.white,
    surfaceContainer = Zinc.z0, surfaceContainerHigh = Zinc.z0, surfaceVariant = Zinc.z0
)

// ── Typography: tight grotesk feel on the system sans (full Indic coverage) ─
private val Sans = FontFamily.SansSerif

val AssissbotTypography = Typography(
    displayLarge = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 44.sp, lineHeight = 48.sp, letterSpacing = (-1.6).sp),
    displayMedium = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 34.sp, lineHeight = 40.sp, letterSpacing = (-1.1).sp),
    headlineLarge = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 28.sp, lineHeight = 34.sp, letterSpacing = (-0.8).sp),
    headlineMedium = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 24.sp, lineHeight = 30.sp, letterSpacing = (-0.6).sp),
    headlineSmall = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 20.sp, lineHeight = 26.sp, letterSpacing = (-0.4).sp),
    titleLarge = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 18.sp, lineHeight = 24.sp, letterSpacing = (-0.3).sp),
    titleMedium = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 16.sp, lineHeight = 22.sp, letterSpacing = (-0.2).sp),
    titleSmall = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 14.sp, lineHeight = 20.sp, letterSpacing = (-0.1).sp),
    bodyLarge = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Normal, fontSize = 16.sp, lineHeight = 24.sp, letterSpacing = (-0.1).sp),
    bodyMedium = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Normal, fontSize = 14.sp, lineHeight = 21.sp),
    bodySmall = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Normal, fontSize = 12.sp, lineHeight = 17.sp, letterSpacing = 0.1.sp),
    labelLarge = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 14.sp, lineHeight = 18.sp),
    labelMedium = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = 0.2.sp),
    labelSmall = TextStyle(fontFamily = Sans, fontWeight = FontWeight.Medium, fontSize = 11.sp, lineHeight = 14.sp, letterSpacing = 0.6.sp)
)

// ── Geometry ─────────────────────────────────────────────────────────────────
val AssissbotShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(28.dp)
)

object Space {
    val xxs = 4.dp; val xs = 8.dp; val sm = 12.dp; val md = 16.dp
    val lg = 20.dp; val xl = 24.dp; val xxl = 32.dp; val xxxl = 48.dp
    /** Minimum touch target (Material / WCAG). */
    val touch = 48.dp
}

// ── Motion tokens (MOTION_SYSTEM.md) ─────────────────────────────────────────
object Motion {
    /** Strong ease-out for entering / responding UI. */
    val EaseOut = CubicBezierEasing(0.23f, 1f, 0.32f, 1f)
    /** On-screen movement / morphing. */
    val EaseInOut = CubicBezierEasing(0.77f, 0f, 0.175f, 1f)
    /** Sheets & drawers. */
    val Drawer = CubicBezierEasing(0.32f, 0.72f, 0f, 1f)
    const val PRESS_MS = 160
    const val FAST_MS = 180
    const val ENTER_MS = 240
    const val EXIT_MS = 180
    const val SHEET_MS = 320
    const val PRESS_SCALE = 0.97f
    const val ENTER_SCALE = 0.95f
}

enum class ThemeMode { SYSTEM, LIGHT, DARK, HIGH_CONTRAST }

@Immutable
data class AssissbotExtras(
    val state: StateColors,
    val reducedMotion: Boolean,
    val highContrast: Boolean
)

val LocalAssissbot = staticCompositionLocalOf {
    AssissbotExtras(DarkState, reducedMotion = false, highContrast = false)
}

/** Convenience accessors. */
object Assissbot {
    val state: StateColors @Composable get() = LocalAssissbot.current.state
    val reducedMotion: Boolean @Composable get() = LocalAssissbot.current.reducedMotion
}

@Composable
fun AssissbotTheme(
    mode: ThemeMode = ThemeMode.DARK,
    content: @Composable () -> Unit
) {
    val systemDark = isSystemInDarkTheme()
    val dark = when (mode) {
        ThemeMode.SYSTEM -> systemDark
        ThemeMode.LIGHT -> false
        ThemeMode.DARK, ThemeMode.HIGH_CONTRAST -> true
    }
    val colors = when {
        mode == ThemeMode.HIGH_CONTRAST -> HighContrastColors
        dark -> DarkColors
        else -> LightColors
    }
    val state = when {
        mode == ThemeMode.HIGH_CONTRAST -> HighContrastState
        dark -> DarkState
        else -> LightState
    }

    // Respect the system "remove animations" setting (reduced motion).
    val context = LocalContext.current
    val reducedMotion = remember {
        runCatching {
            Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        }.getOrDefault(false)
    }

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window ?: return@SideEffect
            val insets = WindowCompat.getInsetsController(window, view)
            insets.isAppearanceLightStatusBars = !dark
            insets.isAppearanceLightNavigationBars = !dark
        }
    }

    CompositionLocalProvider(
        LocalAssissbot provides AssissbotExtras(state, reducedMotion, mode == ThemeMode.HIGH_CONTRAST)
    ) {
        MaterialTheme(
            colorScheme = colors,
            typography = AssissbotTypography,
            shapes = AssissbotShapes,
            content = content
        )
    }
}
