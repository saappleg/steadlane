package now.steadlane.app.ui.theme

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import now.steadlane.app.ui.i18n.trNow

private val SteadlaneGreen = androidx.compose.ui.graphics.Color(0xFF123D38)
private val DeepGreen = androidx.compose.ui.graphics.Color(0xFF173B34)
private val GreenGray = androidx.compose.ui.graphics.Color(0xFF465A51)
private val GreenMist = androidx.compose.ui.graphics.Color(0xFFE1EAE4)
private val Fog = androidx.compose.ui.graphics.Color(0xFFF0F2F0)
private val White = androidx.compose.ui.graphics.Color(0xFFFFFFFF)
private val CanvasLight = androidx.compose.ui.graphics.Color(0xFFF6F7F5)
private val SurfaceLight = androidx.compose.ui.graphics.Color(0xFFFFFFFF)
private val InkLight = androidx.compose.ui.graphics.Color(0xFF151B18)
private val MutedLight = androidx.compose.ui.graphics.Color(0xFF4F5E56)
private val OutlineLight = androidx.compose.ui.graphics.Color(0xFF738079)
private val ErrorLight = androidx.compose.ui.graphics.Color(0xFF9C2B25)
private val ErrorContainerLight = androidx.compose.ui.graphics.Color(0xFFF9DEDC)
private val ErrorInkLight = androidx.compose.ui.graphics.Color(0xFF410E0B)
private val WarmFocus = androidx.compose.ui.graphics.Color(0xFF715000)

private val GreenSoft = androidx.compose.ui.graphics.Color(0xFFA7CFC2)
private val GreenDarkContainer = androidx.compose.ui.graphics.Color(0xFF274B42)
private val GreenOnContainer = androidx.compose.ui.graphics.Color(0xFFD5E8DF)
private val GreenMuted = androidx.compose.ui.graphics.Color(0xFFB2C7BE)
private val CanvasDark = androidx.compose.ui.graphics.Color(0xFF111512)
private val SurfaceDark = androidx.compose.ui.graphics.Color(0xFF1A201C)
private val SurfaceDarkRaised = androidx.compose.ui.graphics.Color(0xFF272E29)
private val InkDark = androidx.compose.ui.graphics.Color(0xFFE8ECE8)
private val MutedDark = androidx.compose.ui.graphics.Color(0xFFBBC5BE)
private val OutlineDark = androidx.compose.ui.graphics.Color(0xFF89948D)
private val ErrorDark = androidx.compose.ui.graphics.Color(0xFFFFB9B1)
private val ErrorInkDark = androidx.compose.ui.graphics.Color(0xFF690005)
private val ErrorDarkContainer = androidx.compose.ui.graphics.Color(0xFF93000A)
private val ErrorSoft = androidx.compose.ui.graphics.Color(0xFFFFDAD6)
private val WarmFocusSoft = androidx.compose.ui.graphics.Color(0xFFF1D28A)

private val LightColors = lightColorScheme(
    primary = SteadlaneGreen,
    onPrimary = White,
    primaryContainer = GreenMist,
    onPrimaryContainer = DeepGreen,
    secondary = GreenGray,
    onSecondary = White,
    secondaryContainer = Fog,
    onSecondaryContainer = DeepGreen,
    tertiary = WarmFocus,
    onTertiary = White,
    background = CanvasLight,
    onBackground = InkLight,
    surface = SurfaceLight,
    onSurface = InkLight,
    surfaceVariant = Fog,
    onSurfaceVariant = MutedLight,
    outline = OutlineLight,
    error = ErrorLight,
    onError = White,
    errorContainer = ErrorContainerLight,
    onErrorContainer = ErrorInkLight,
)

private val DarkColors = darkColorScheme(
    primary = GreenSoft,
    onPrimary = DeepGreen,
    primaryContainer = GreenDarkContainer,
    onPrimaryContainer = GreenOnContainer,
    secondary = GreenMuted,
    onSecondary = DeepGreen,
    secondaryContainer = SurfaceDarkRaised,
    onSecondaryContainer = InkDark,
    tertiary = WarmFocusSoft,
    onTertiary = DeepGreen,
    background = CanvasDark,
    onBackground = InkDark,
    surface = SurfaceDark,
    onSurface = InkDark,
    surfaceVariant = SurfaceDarkRaised,
    onSurfaceVariant = MutedDark,
    outline = OutlineDark,
    error = ErrorDark,
    onError = ErrorInkDark,
    errorContainer = ErrorDarkContainer,
    onErrorContainer = ErrorSoft,
)

private val SteadlaneTypography = Typography(
    displaySmall = TextStyle(
        fontSize = 36.sp,
        lineHeight = 42.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = (-0.8).sp,
    ),
    headlineLarge = TextStyle(
        fontSize = 32.sp,
        lineHeight = 38.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = (-0.6).sp,
    ),
    headlineMedium = TextStyle(
        fontSize = 26.sp,
        lineHeight = 32.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = (-0.25).sp,
    ),
    titleLarge = TextStyle(fontSize = 21.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold),
    titleMedium = TextStyle(fontSize = 17.sp, lineHeight = 24.sp, fontWeight = FontWeight.Medium),
    bodyLarge = TextStyle(fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.Normal),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 21.sp, fontWeight = FontWeight.Normal),
    labelLarge = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold),
    labelMedium = TextStyle(fontSize = 12.sp, lineHeight = 17.sp, fontWeight = FontWeight.Medium),
)

private val SteadlaneShapes = Shapes(
    extraSmall = androidx.compose.foundation.shape.RoundedCornerShape(6.dp),
    small = androidx.compose.foundation.shape.RoundedCornerShape(10.dp),
    medium = androidx.compose.foundation.shape.RoundedCornerShape(16.dp),
    large = androidx.compose.foundation.shape.RoundedCornerShape(21.dp),
    extraLarge = androidx.compose.foundation.shape.RoundedCornerShape(26.dp),
)

@Composable
fun SteadlaneTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val colors = if (darkTheme) DarkColors else LightColors
    val view = LocalView.current
    SideEffect {
        val activity = view.context as? Activity
        activity?.window?.let { window ->
            WindowCompat.setDecorFitsSystemWindows(window, false)
            window.statusBarColor = colors.background.toArgb()
            window.navigationBarColor = colors.background.toArgb()
            WindowCompat.getInsetsController(window, view).apply {
                isAppearanceLightStatusBars = !darkTheme
                isAppearanceLightNavigationBars = !darkTheme
            }
        }
    }
    MaterialTheme(
        colorScheme = colors,
        typography = SteadlaneTypography,
        shapes = SteadlaneShapes,
        content = content,
    )
}

internal data class AppearanceSettings(
    val theme: AppearancePreference,
    val reduceMotion: Boolean,
    val setTheme: (AppearancePreference) -> Unit,
    val setReduceMotion: (Boolean) -> Unit,
)

internal val LocalAppearanceSettings = androidx.compose.runtime.staticCompositionLocalOf<AppearanceSettings> {
    error(trNow("Appearance settings are not available outside the Steadlane activity", "Los ajustes de apariencia no están disponibles fuera de la actividad de Steadlane"))
}
