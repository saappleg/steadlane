"""Drawing helpers for the Steadline offline ride ad (1920x1080)."""

from __future__ import annotations

import math
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1920, 1080
FPS = 30
DURATION = 30.0

MARGIN = 132
CONTENT_RIGHT = W - MARGIN

# Brand palette, taken from the Steadline site tokens.
INK = (27, 48, 42)
MUTED = (82, 103, 96)
CANVAS = (243, 246, 244)
SURFACE = (255, 255, 255)
SUBTLE = (237, 242, 239)
BRAND = (18, 61, 56)
DEEP = (15, 44, 40)
CREAM = (243, 246, 244)
CREAM_MUTED = (176, 198, 190)
BRASS = (198, 160, 96)
BRASS_SOFT = (214, 179, 109)
BORDER = (197, 209, 203)
HAIRLINE = (228, 234, 230)

_REPO_FONTS = Path(__file__).resolve().parent / "fonts"
FONT_DIR = Path(
    os.environ.get(
        "STEADLANE_FONT_DIR",
        str(_REPO_FONTS if _REPO_FONTS.exists() else Path.home() / ".local/share/steadlane-fonts"),
    )
)

_FILES = {
    ("Inter", 400): "Inter-400.ttf",
    ("Inter", 500): "Inter-500.ttf",
    ("Inter", 600): "Inter-600.ttf",
    ("Inter", 700): "Inter-700.ttf",
    ("tight", 600): "Inter-Tight-600.ttf",
    ("tight", 700): "Inter-Tight-700.ttf",
}
_cache: dict[tuple[str, int, int], ImageFont.FreeTypeFont] = {}


def font(family: str = "Inter", size: int = 32, weight: int = 400) -> ImageFont.FreeTypeFont:
    key = (family, size, weight)
    if key not in _cache:
        path = FONT_DIR / _FILES[(family, weight)]
        _cache[key] = ImageFont.truetype(str(path), size)
    return _cache[key]


# ---------------------------------------------------------------- easing


def clamp01(x: float) -> float:
    return max(0.0, min(1.0, x))


def seg(t: float, start: float, dur: float) -> float:
    """Normalized progress of a segment starting at `start` for `dur` seconds."""
    if dur <= 0:
        return 1.0 if t >= start else 0.0
    return clamp01((t - start) / dur)


def ease_out(x: float, power: float = 3.0) -> float:
    return 1.0 - (1.0 - x) ** power


def ease_in_out(x: float) -> float:
    return 0.5 - 0.5 * math.cos(math.pi * x)


def ease_out_back(x: float, s: float = 1.4) -> float:
    return 1.0 + (s + 1.0) * (x - 1.0) ** 3 + s * (x - 1.0) ** 2


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def mix(c1, c2, t: float):
    t = clamp01(t)
    return tuple(round(lerp(a, b, t)) for a, b in zip(c1, c2))


# ---------------------------------------------------------------- text


def rgba(color, alpha: float = 1.0):
    alpha = clamp01(alpha)
    if len(color) == 4:
        return color[:3] + (round(color[3] * alpha),)
    return color + (round(255 * alpha),)


def text_width(s: str, f: ImageFont.FreeTypeFont, tracking: float = 0.0) -> float:
    if not s:
        return 0.0
    return sum(f.getlength(c) for c in s) + tracking * (len(s) - 1)


def draw_text(d, xy, s, f, fill, tracking: float = 0.0, alpha: float = 1.0, anchor: str = "la"):
    """Draw text with optional letter-spacing (Pillow has no tracking)."""
    if not s:
        return
    color = rgba(fill, alpha)
    x, y = xy
    if tracking == 0.0:
        d.text((x, y), s, font=f, fill=color, anchor=anchor)
        return
    if anchor[0] == "r":
        x -= text_width(s, f, tracking)
    elif anchor[0] == "m":
        x -= text_width(s, f, tracking) / 2.0
    for ch in s:
        d.text((x, y), ch, font=f, fill=color, anchor="la")
        x += f.getlength(ch) + tracking


def draw_para(d, xy, lines, f, fill, line_height: float, tracking: float = 0.0, alpha: float = 1.0):
    x, y = xy
    for i, line in enumerate(lines):
        draw_text(d, (x, y + i * line_height), line, f, fill, tracking, alpha)


def eyebrow(d, xy, s, color=BRASS, alpha=1.0, size=15, tracking=3.0, anchor="la"):
    draw_text(d, xy, s.upper(), font("Inter", size, 600), color, tracking, alpha, anchor)


def draw_arrow(d, x, y, color=BRASS, alpha=1.0, length=20, up=False):
    """Stroke arrow, because the latin font subset has no arrow glyphs."""
    c = rgba(color, alpha)
    if up:
        tip_x, tip_y = x + length * 0.72, y - length * 0.72
        d.line((x, y, tip_x, tip_y), fill=c, width=2)
        d.line((tip_x, tip_y, tip_x - 7, tip_y + 1), fill=c, width=2)
        d.line((tip_x, tip_y, tip_x - 1, tip_y + 7), fill=c, width=2)
    else:
        d.line((x, y, x + length, y), fill=c, width=2)
        d.line((x + length, y, x + length - 7, y - 6), fill=c, width=2)
        d.line((x + length, y, x + length - 7, y + 6), fill=c, width=2)


# ---------------------------------------------------------------- shapes


def new_layer() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    return layer, ImageDraw.Draw(layer)


def card_sprite(w: int, h: int, radius: int, fill=SURFACE, shadow: float = 0.16, blur: int = 34,
                lift: int = 16, border=None):
    """Rounded card with a soft shadow, returned with transparent padding."""
    pad = int(blur * 2.2) + lift
    sw, sh = w + pad * 2, h + pad * 2
    sprite = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sprite)
    sd.rounded_rectangle(
        (pad, pad + lift, pad + w, pad + h + lift),
        radius=radius,
        fill=(12, 34, 30, int(255 * shadow)),
    )
    sprite = sprite.filter(ImageFilter.GaussianBlur(blur))
    body = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    bd = ImageDraw.Draw(body)
    bd.rounded_rectangle((pad, pad, pad + w, pad + h), radius=radius, fill=fill)
    if border:
        bd.rounded_rectangle(
            (pad, pad, pad + w, pad + h), radius=radius, outline=rgba(border), width=2
        )
    sprite = Image.alpha_composite(sprite, body)
    return sprite, pad


def paste(base: Image.Image, sprite: Image.Image, x: int, y: int, alpha: float = 1.0):
    if alpha <= 0.003:
        return
    if alpha < 0.999:
        mask = sprite.getchannel("A").point(lambda v: int(v * alpha))
        base.paste(sprite, (x, y), mask)
    else:
        base.alpha_composite(sprite, (x, y))


# ---------------------------------------------------------------- backgrounds


def _route_points(points, samples=320):
    """Catmull-Rom spline through control points."""
    pts = [points[0]] + list(points) + [points[-1]]
    out = []
    for i in range(len(pts) - 3):
        p0, p1, p2, p3 = pts[i], pts[i + 1], pts[i + 2], pts[i + 3]
        for j in range(samples // (len(pts) - 3)):
            t = j / (samples // (len(pts) - 3))
            t2, t3 = t * t, t * t * t
            x = 0.5 * (
                (2 * p1[0])
                + (-p0[0] + p2[0]) * t
                + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
            )
            y = 0.5 * (
                (2 * p1[1])
                + (-p0[1] + p2[1]) * t
                + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
            )
            out.append((x, y))
    return out


def draw_route(layer, points, color, alpha=1.0, width=2, progress=1.0, dots=True):
    d = ImageDraw.Draw(layer)
    pts = _route_points(points)
    cut = max(2, int(len(pts) * clamp01(progress)))
    d.line(pts[:cut], fill=rgba(color, alpha), width=width, joint="curve")
    if dots and progress > 0.02:
        for p in (points[0], points[-1]):
            r = 7
            d.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), fill=rgba(color, alpha))
            d.ellipse(
                (p[0] - r + 3, p[1] - r + 3, p[0] + r - 3, p[1] + r - 3),
                fill=rgba(DEEP if color is CREAM else SURFACE, alpha),
            )


def _tint(color, mask) -> Image.Image:
    """Solid colour layer masked by a greyscale alpha map."""
    flat = Image.new("RGB", (W, H), color)
    flat.putalpha(mask)
    return flat.convert("RGBA")


def _paper_texture():
    noise = Image.effect_noise((W, H), 12).convert("L")
    noise = noise.filter(ImageFilter.GaussianBlur(0.4))
    return _tint((70, 84, 78), noise.point(lambda v: max(0, int((v - 118) * 0.10))))


def _vignette(strength=0.10):
    small = Image.new("L", (96, 54), 0)
    d = ImageDraw.Draw(small)
    d.ellipse((-18, -22, 114, 76), fill=255)
    small = small.filter(ImageFilter.GaussianBlur(16)).resize((W, H), Image.LANCZOS)
    dark = Image.new("RGBA", (W, H), (10, 26, 22, 255))
    dark.putalpha(small.point(lambda v: int((255 - v) * strength)))
    return dark


_PAPER = None
_DARK = None
_VIGNETTE = None


def paper_bg() -> Image.Image:
    global _PAPER, _VIGNETTE
    if _VIGNETTE is None:
        _VIGNETTE = _vignette(0.12)
    if _PAPER is None:
        base = Image.new("RGBA", (W, H), CANVAS + (255,))
        base = Image.alpha_composite(base, _paper_texture())
        base = Image.alpha_composite(base, _VIGNETTE)
        _PAPER = base
    return _PAPER.copy()


def dark_bg() -> Image.Image:
    global _DARK, _VIGNETTE
    if _VIGNETTE is None:
        _VIGNETTE = _vignette(0.12)
    if _DARK is None:
        base = Image.new("RGBA", (W, H), DEEP + (255,))
        glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        gd.ellipse((1080, -420, 2380, 820), fill=(30, 96, 86, 120))
        gd.ellipse((-520, 620, 900, 1700), fill=(22, 74, 66, 90))
        glow = glow.filter(ImageFilter.GaussianBlur(200))
        base = Image.alpha_composite(base, glow)
        dark_tex = _tint(
            (210, 230, 220), _paper_texture().getchannel("A").point(lambda v: int(v * 0.5))
        )
        base = Image.alpha_composite(base, dark_tex)
        base = Image.alpha_composite(base, _vignette(0.28))
        _DARK = base
    return _DARK.copy()


def wordmark(d, xy, color=INK, alpha=1.0, size=34, anchor="la"):
    draw_text(d, xy, "steadlane", font("tight", size, 700), color, -0.9, alpha, anchor)
