"""Scene renderers for the Steadline ride ad."""

from __future__ import annotations

from PIL import Image, ImageDraw

from adkit import (
    BRASS,
    BRASS_SOFT,
    BRAND,
    BORDER,
    CANVAS,
    CREAM,
    CREAM_MUTED,
    DEEP,
    HAIRLINE,
    INK,
    MARGIN,
    MUTED,
    SUBTLE,
    SURFACE,
    W,
    H,
    card_sprite,
    dark_bg,
    draw_arrow,
    draw_para,
    draw_route,
    draw_text,
    ease_in_out,
    ease_out,
    ease_out_back,
    eyebrow,
    font,
    lerp,
    new_layer,
    paper_bg,
    paste,
    rgba,
    seg,
    text_width,
    wordmark,
)

RIGHT = W - MARGIN

# Sprites are static geometry, built once and reused for every frame.
_S = {}


def sprite(key, build):
    if key not in _S:
        _S[key] = build()
    return _S[key]


# ------------------------------------------------------------------ 1. intro


def scene_intro(lt: float):
    im = paper_bg()
    route, rd = new_layer()
    # Faint route motif on the right half: a private drive, not a map cliché.
    draw_route(
        route,
        [(1180, 905), (1370, 790), (1408, 600), (1600, 470), (1812, 352)],
        BRAND,
        alpha=0.16,
        width=2,
        progress=ease_out(seg(lt, 0.15, 1.6)),
    )
    im.alpha_composite(route)

    layer, d = new_layer()

    wordmark(d, (MARGIN, 86), INK, seg(lt, 0.0, 0.6), 34)
    eyebrow(
        d,
        (RIGHT, 94),
        "Private transportation",
        MUTED,
        seg(lt, 0.2, 0.7),
        size=14,
        tracking=3.2,
        anchor="ra",
    )

    # Headline: two lines, each rising into place.
    for i, line in enumerate(["Private rides.", "Priced up front."]):
        p = ease_out(seg(lt, 0.34 + i * 0.17, 0.85))
        draw_text(
            d,
            (MARGIN, 328 + i * 120 + 26 * (1 - p)),
            line,
            font("tight", 116, 700),
            INK,
            -3.4,
            p,
        )

    p_rule = ease_out(seg(lt, 0.92, 0.55))
    d.rectangle((MARGIN, 640, MARGIN + 86 * p_rule, 643), fill=rgba(BRASS, p_rule))

    p_sub = ease_out(seg(lt, 1.25, 0.8))
    draw_para(
        d,
        (MARGIN, 686 + 16 * (1 - p_sub)),
        [
            "Book from this tablet in under a minute.",
            "No app, no account, no price surprises.",
        ],
        font("Inter", 33, 400),
        MUTED,
        47,
        0,
        p_sub,
    )

    # Capability pills along the bottom.
    pills = ["Upfront fare", "No account needed", "Private, by reservation"]
    x = MARGIN
    for i, label in enumerate(pills):
        a = ease_out(seg(lt, 1.72 + i * 0.16, 0.6))
        f = font("Inter", 19, 500)
        w = text_width(label, f) + 40
        y = 862 + 14 * (1 - a)
        d.rounded_rectangle(
            (x, y, x + w, y + 46), radius=23, outline=rgba(BORDER, a), width=2,
            fill=rgba((255, 255, 255, 0.55), a),
        )
        draw_text(d, (x + 20, y + 12), label, f, MUTED, 0, a)
        x += w + 12

    im.alpha_composite(layer)
    return im


# ------------------------------------------------------------------ 2. fare

FARE_ROWS = [
    ("Base fare", "$3.00"),
    ("Distance", "12.0 mi  ×  $1.80"),
    ("Drive time", "18 min  ×  $0.30"),
    ("Booking fee", "$1.00"),
]
FARE_TOTAL = 31.00


def scene_fare(lt: float):
    im = dark_bg()
    route, _ = new_layer()
    draw_route(
        route,
        [(-80, 880), (260, 1000), (620, 905), (900, 1010)],
        CREAM,
        alpha=0.10,
        width=2,
        progress=1.0,
    )
    im.alpha_composite(route)

    layer, d = new_layer()
    eyebrow(d, (MARGIN, 350), "Upfront fare", BRASS_SOFT, seg(lt, 0.25, 0.6), size=15, tracking=3.4)

    for i, line in enumerate(["No guesswork.", "No surprises."]):
        p = ease_out(seg(lt, 0.38 + i * 0.16, 0.85))
        draw_text(
            d, (MARGIN, 392 + i * 96 + 22 * (1 - p)), line, font("tight", 88, 700), CREAM, -2.2, p
        )

    p_body = ease_out(seg(lt, 1.05, 0.8))
    draw_para(
        d,
        (MARGIN, 648 + 14 * (1 - p_body)),
        [
            "Distance and drive time are priced",
            "before you commit — so the number",
            "you see is the number you plan around.",
        ],
        font("Inter", 29, 400),
        CREAM_MUTED,
        44,
        0,
        p_body,
    )

    p_note = ease_out(seg(lt, 1.55, 0.7))
    draw_text(
        d, (MARGIN, 852), "Illustrative estimate · sample rates", font("Inter", 17, 500),
        CREAM_MUTED, 0.6, p_note * 0.72,
    )

    # Fare card
    card, pad = sprite(
        "fare_card",
        lambda: card_sprite(760, 740, 22, SURFACE, shadow=0.34, blur=44, lift=26),
    )
    p_card = ease_out(seg(lt, 0.42, 0.95))
    cx, cy = 1000, 160 + int(52 * (1 - p_card))
    paste(im, card, cx - pad, cy - pad, p_card)
    ox, oy = cx, cy

    layer2, d2 = new_layer()
    d2 = d2
    eyebrow(d2, (ox + 52, oy + 46), "Estimated fare", MUTED, p_card, size=14, tracking=2.8)
    draw_text(
        d2, (ox + 708, oy + 46), "PRIVATE SEDAN", font("Inter", 12, 600), BRASS,
        2.4, p_card * 0.95, anchor="ra",
    )

    count = ease_out(seg(lt, 1.55, 1.05))
    draw_text(
        d2, (ox + 48, oy + 78), f"${FARE_TOTAL * count:,.2f}", font("tight", 104, 700), INK, -2.6,
        p_card,
    )
    draw_text(
        d2, (ox + 52, oy + 206), "Estimated total · 12.0 mi · 18 min", font("Inter", 19, 400),
        MUTED, 0, p_card,
    )
    d2.line((ox + 52, oy + 252, ox + 708, oy + 252), fill=rgba(HAIRLINE, p_card), width=2)

    for i, (label, value) in enumerate(FARE_ROWS):
        p = ease_out(seg(lt, 1.0 + i * 0.13, 0.55))
        y = oy + 284 + i * 58
        draw_text(d2, (ox + 52 - 10 * (1 - p), y), label, font("Inter", 23, 400), MUTED, 0, p)
        draw_text(
            d2, (ox + 708 + 10 * (1 - p), y), value, font("Inter", 23, 500), INK, 0, p, anchor="ra"
        )

    d2.line((ox + 52, oy + 528, ox + 708, oy + 528), fill=rgba(HAIRLINE, p_card), width=2)
    p_tot = ease_out(seg(lt, 1.45, 0.6))
    draw_text(d2, (ox + 52, oy + 548), "Estimated total", font("Inter", 24, 600), INK, 0, p_tot)
    draw_text(
        d2, (ox + 708, oy + 542), f"${FARE_TOTAL * count:,.2f}", font("tight", 34, 700), BRAND, -0.8,
        p_tot, anchor="ra",
    )

    # Route summary with a small connector.
    p_r = ease_out(seg(lt, 1.85, 0.7))
    ry = oy + 622
    d2.ellipse((ox + 52, ry + 6, ox + 64, ry + 18), fill=rgba(BRAND, p_r))
    d2.line((ox + 57, ry + 20, ox + 57, ry + 66), fill=rgba(BORDER, p_r), width=2)
    d2.rectangle((ox + 51, ry + 60, ox + 63, ry + 72), outline=rgba(BRAND, p_r), width=2)
    draw_text(d2, (ox + 84, ry - 2), "Terminal 2 · Door 4", font("Inter", 20, 500), INK, 0, p_r)
    draw_text(
        d2, (ox + 84, ry + 34), "615 W Randolph St", font("Inter", 20, 500), MUTED, 0, p_r
    )

    draw_text(
        d2, (ox + 52, oy + 700), "Sample fare. Final price confirmed when you book.",
        font("Inter", 14, 400), MUTED, 0, p_r * 0.85,
    )

    im.alpha_composite(layer)
    im.alpha_composite(layer2)
    return im


# ------------------------------------------------------------------ 3. steps

STEPS = [
    ("01", "Enter your trip", "Pickup, destination, time, passengers."),
    ("02", "See the fare", "Priced from route distance and drive time."),
    ("03", "Confirm your ride", "Review the trip, then send the request."),
]

SW, SH = 394, 734  # phone screen size in px


def _phone():
    body, pad = card_sprite(420, 760, 44, (21, 38, 34), shadow=0.30, blur=40, lift=26)
    d = ImageDraw.Draw(body)
    d.rounded_rectangle((pad + 13, pad + 13, pad + 407, pad + 747), radius=33, fill=rgba(SURFACE))
    d.rounded_rectangle((pad + 158, pad + 26, pad + 262, pad + 38), radius=6, fill=(21, 38, 34, 255))
    return body, pad


def _field(d, x, y, w, label, value):
    draw_text(d, (x, y), label.upper(), font("Inter", 10, 600), MUTED, 1.6)
    d.rounded_rectangle((x, y + 20, x + w, y + 94), radius=12, outline=rgba(BORDER), width=2)
    draw_text(d, (x + 16, y + 42), value, font("Inter", 16, 500), INK, 0)


def _chip(d, x, y, label):
    f = font("Inter", 13, 500)
    w = int(text_width(label, f)) + 28
    d.rounded_rectangle((x, y, x + w, y + 32), radius=16, fill=rgba(SUBTLE))
    draw_text(d, (x + 14, y + 8), label, f, MUTED)
    return w


def _screen_one():
    scr = Image.new("RGBA", (SW, SH), rgba(SURFACE))
    d = ImageDraw.Draw(scr)
    draw_text(d, (28, 22), "7:38", font("Inter", 12, 600), INK, 0)
    for i in range(3):
        d.rounded_rectangle((SW - 54 + i * 9, 30 - i * 3, SW - 48 + i * 9, 32), radius=1, fill=rgba(MUTED))
    draw_text(d, (28, 58), "New ride", font("Inter", 24, 600), INK, -0.4)
    _field(d, 28, 112, SW - 56, "Pickup", "Terminal 2 · Door 4")
    _field(d, 28, 226, SW - 56, "Destination", "615 W Randolph St")
    w = _chip(d, 28, 342, "Tonight, 7:40 PM")
    _chip(d, 28 + w + 8, 342, "2 passengers")
    # Route preview strip, matching the site's "route details for this preview" step.
    d.rounded_rectangle((28, 396, SW - 28, 556), radius=14, fill=rgba(SUBTLE))
    draw_text(d, (48, 414), "12.0 mi · about 34 min", font("Inter", 11, 500), MUTED, 0.2)
    d.line([(58, 534), (128, 502), (196, 516), (268, 470), (330, 462)],
           fill=rgba(BRAND, 0.45), width=2, joint="curve")
    d.ellipse((52, 528, 64, 540), fill=rgba(BRAND))
    d.ellipse((55, 531, 61, 537), fill=rgba(SURFACE))
    d.rectangle((324, 456, 336, 468), fill=rgba(BRAND))

    d.rounded_rectangle((28, 584, SW - 28, 644), radius=13, fill=rgba(BRAND))
    label = "See fare estimate"
    f = font("Inter", 16, 600)
    draw_text(d, ((SW - text_width(label, f)) / 2, 604), label, f, CREAM)
    note = "Fare shown before you confirm."
    draw_text(d, ((SW - text_width(note, font("Inter", 12, 400))) / 2, 668), note,
              font("Inter", 12, 400), MUTED)
    return scr


def _screen_two():
    scr = Image.new("RGBA", (SW, SH), rgba(SURFACE))
    d = ImageDraw.Draw(scr)
    d.line((30, 74, 44, 68), fill=rgba(INK), width=3)
    d.line((30, 62, 44, 68), fill=rgba(INK), width=3)
    draw_text(d, (56, 54), "Fare preview", font("Inter", 21, 600), INK, -0.3)
    draw_text(d, (28, 100), "$31.00", font("tight", 60, 700), INK, -1.8)
    draw_text(d, (30, 172), "Estimated total · 18 min", font("Inter", 13, 400), MUTED)
    rows = [("Base fare", "$3.00"), ("Distance · 12.0 mi", "$21.60"), ("Drive time · 18 min", "$5.40"), ("Booking fee", "$1.00")]
    for i, (label, value) in enumerate(rows):
        y = 218 + i * 40
        draw_text(d, (30, y), label, font("Inter", 14, 400), MUTED)
        draw_text(d, (SW - 30, y), value, font("Inter", 14, 500), INK, 0, 1.0, anchor="ra")
    d.line((30, 386, SW - 30, 386), fill=rgba(HAIRLINE), width=2)
    d.ellipse((30, 418, 40, 428), fill=rgba(BRAND))
    d.line((35, 430, 35, 480), fill=rgba(BORDER), width=2)
    d.rectangle((29, 474, 41, 486), outline=rgba(BRAND), width=2)
    draw_text(d, (56, 412), "Terminal 2 · Door 4", font("Inter", 14, 500), INK)
    draw_text(d, (56, 448), "615 W Randolph St", font("Inter", 14, 500), MUTED)
    d.rounded_rectangle((28, 520, SW - 28, 580), radius=13, fill=rgba(BRAND))
    label = "Confirm ride"
    f = font("Inter", 16, 600)
    lw = text_width(label, f)
    tx = (SW - (lw + 26)) / 2 + 26
    draw_text(d, (tx, 540), label, f, CREAM)
    cx = tx - 16
    d.line((cx - 8, 550, cx, 558), fill=rgba(CREAM), width=2)
    d.line((cx, 558, cx + 12, 540), fill=rgba(CREAM), width=2)
    note = "We confirm your ride before pickup."
    draw_text(d, ((SW - text_width(note, font("Inter", 12, 400))) / 2, 600), note,
              font("Inter", 12, 400), MUTED)
    d.rounded_rectangle((28, 642, SW - 28, 696), radius=12, fill=rgba(SUBTLE))
    draw_text(d, (44, 656), "Private sedan", font("Inter", 12, 500), INK)
    draw_text(d, (SW - 44, 656), "Arrives 7:40 PM", font("Inter", 12, 500), MUTED, 0, 1.0, anchor="ra")
    return scr


def scene_steps(lt: float):
    im = paper_bg()
    layer, d = new_layer()

    eyebrow(d, (MARGIN, 248), "How it works", BRAND, ease_out(seg(lt, 0.15, 0.6)), size=15, tracking=3.4)
    for i, line in enumerate(["Three steps.", "One short ride."]):
        p = ease_out(seg(lt, 0.28 + i * 0.15, 0.8))
        draw_text(d, (MARGIN, 288 + i * 92 + 20 * (1 - p)), line, font("tight", 82, 700), INK, -2.2, p)

    p_body = ease_out(seg(lt, 0.9, 0.8))
    draw_para(
        d,
        (MARGIN, 500 + 14 * (1 - p_body)),
        ["No download. No account. Start with your", "pickup and destination."],
        font("Inter", 27, 400), MUTED, 40, 0, p_body,
    )

    for i, (num, title, desc) in enumerate(STEPS):
        p = ease_out(seg(lt, 1.15 + i * 0.2, 0.7))
        y = 604 + i * 116
        d.line((MARGIN, y - 26, MARGIN + 700, y - 26), fill=rgba(BORDER, p * 0.8), width=1)
        draw_text(d, (MARGIN - 8 * (1 - p), y), num, font("Inter", 17, 600), BRASS, 2.0, p)
        draw_text(d, (MARGIN + 74 - 8 * (1 - p), y - 8), title, font("Inter", 28, 600), INK, -0.6, p)
        draw_text(d, (MARGIN + 74 - 8 * (1 - p), y + 32), desc, font("Inter", 19, 400), MUTED, 0, p * 0.95)

    im.alpha_composite(layer)

    phone, pad = sprite("phone", _phone)
    p_phone = ease_out(seg(lt, 0.3, 0.95))
    px, py = 1290, 160 + int(96 * (1 - p_phone))
    paste(im, phone, px - pad, py - pad, p_phone)

    one, two = sprite("s1", _screen_one), sprite("s2", _screen_two)
    mix_p = seg(lt, 3.35, 0.45)
    screen = one if mix_p <= 0 else two if mix_p >= 1 else Image.blend(one, two, ease_in_out(mix_p))
    sx, sy = px - pad + pad + 13, py + 13
    im.alpha_composite(screen, (sx, sy))

    # A single, restrained tap tick on the primary button.
    p_tap = seg(lt, 3.02, 0.45)
    if 0 < p_tap < 1:
        tap, td = new_layer()
        r = 12 + 46 * ease_out(p_tap, 2)
        td.ellipse((sx + 300 - r, sy + 614 - r, sx + 300 + r, sy + 614 + r), outline=rgba(SURFACE, (1 - p_tap) * 0.7), width=3)
        im.alpha_composite(tap)

    return im


# ------------------------------------------------------------------ 4. service

DAYS = ["M", "T", "W", "T", "F", "S", "S"]


def scene_service(lt: float):
    im = dark_bg()
    route, _ = new_layer()
    draw_route(
        route, [(-60, 250), (240, 150), (520, 320), (760, 220)], CREAM, alpha=0.09, width=2
    )
    im.alpha_composite(route)

    layer, d = new_layer()
    eyebrow(d, (MARGIN, 350), "Repeat service", BRASS_SOFT, ease_out(seg(lt, 0.2, 0.6)), size=15, tracking=3.4)
    for i, line in enumerate(["Come back", "next week?"]):
        p = ease_out(seg(lt, 0.32 + i * 0.16, 0.85))
        draw_text(d, (MARGIN, 392 + i * 98 + 22 * (1 - p)), line, font("tight", 88, 700), CREAM, -2.2, p)

    p_body = ease_out(seg(lt, 0.95, 0.8))
    draw_para(
        d,
        (MARGIN, 660 + 14 * (1 - p_body)),
        ["Set up service for the routes you ride", "often — weekday commutes, airport", "runs, regular client pickups."],
        font("Inter", 28, 400), CREAM_MUTED, 43, 0, p_body,
    )

    x = MARGIN
    for i, label in enumerate(["Weekday commutes", "Airport runs", "Client pickups"]):
        a = ease_out(seg(lt, 1.5 + i * 0.14, 0.55))
        f = font("Inter", 17, 500)
        w = text_width(label, f) + 34
        y = 852 + 12 * (1 - a)
        d.rounded_rectangle((x, y, x + w, y + 42), radius=21, outline=rgba(CREAM, a * 0.32), width=2)
        draw_text(d, (x + 17, y + 10), label, f, CREAM_MUTED, 0.2, a)
        x += w + 10
    im.alpha_composite(layer)

    card, pad = sprite("service_card", lambda: card_sprite(700, 560, 20, SURFACE, shadow=0.34, blur=42, lift=24))
    p_card = ease_out(seg(lt, 0.35, 0.95))
    cx, cy = 1090, 240 + int(46 * (1 - p_card))
    paste(im, card, cx - pad, cy - pad, p_card)

    layer2, d2 = new_layer()
    eyebrow(d2, (cx + 52, cy + 44), "Your service", MUTED, p_card, size=13, tracking=2.8)
    tag_x = cx + 648
    d2.rounded_rectangle((tag_x - 84, cy + 38, tag_x, cy + 66), radius=14, fill=rgba(SUBTLE, p_card))
    d2.ellipse((tag_x - 70, cy + 48, tag_x - 60, cy + 58), fill=rgba(BRAND, p_card))
    draw_text(d2, (tag_x - 54, cy + 46), "ACTIVE", font("Inter", 11, 600), BRAND, 1.4, p_card)

    draw_text(d2, (cx + 52, cy + 84), "Weekday commute", font("Inter", 31, 600), INK, -0.7, p_card)
    rf = font("Inter", 19, 400)
    draw_text(d2, (cx + 52, cy + 130), "Home", rf, MUTED, 0, p_card)
    arrow_x = cx + 52 + text_width("Home", rf) + 16
    draw_arrow(d2, arrow_x, cy + 143, MUTED, p_card, 20)
    draw_text(d2, (arrow_x + 30, cy + 130), "Office", rf, MUTED, 0, p_card)

    draw_text(d2, (cx + 48, cy + 178), "7:10 AM", font("tight", 56, 700), INK, -1.6, p_card)
    draw_text(d2, (cx + 648, cy + 208), "Mon–Fri", font("Inter", 16, 500), MUTED, 0, p_card * 0.9, anchor="ra")

    strip_y = cy + 300
    for i, letter in enumerate(DAYS):
        c = cx + 52 + 42 + i * 85
        on = i < 5
        p = ease_out(seg(lt, 0.95 + i * 0.1, 0.45))
        if on:
            d2.ellipse((c - 22, strip_y - 22, c + 22, strip_y + 22), fill=rgba(BRAND, p))
            d2.ellipse((c - 5, strip_y - 5, c + 5, strip_y + 5), fill=rgba(CREAM, p))
        else:
            d2.ellipse((c - 22, strip_y - 22, c + 22, strip_y + 22), outline=rgba(BORDER, p), width=2)
        draw_text(d2, (c, strip_y + 34), letter, font("Inter", 13, 600), INK if on else MUTED, 0, p, anchor="ma")

    d2.line((cx + 52, cy + 392, cx + 648, cy + 392), fill=rgba(HAIRLINE, p_card), width=2)
    p_f = ease_out(seg(lt, 1.7, 0.6))
    draw_text(d2, (cx + 52, cy + 420), "Change or pause anytime.", font("Inter", 17, 400), MUTED, 0, p_f)
    mf = font("Inter", 16, 600)
    manage_w = text_width("Manage", mf)
    draw_text(d2, (cx + 648 - manage_w - 26, cy + 420), "Manage", mf, BRAND, 0, p_f)
    draw_arrow(d2, cx + 648 - 20, cy + 432, BRAND, p_f, 16)

    draw_text(d2, (cx + 52, cy + 486), "Set once. Book the same trip in a tap.", font("Inter", 15, 400), MUTED, 0, p_f * 0.8)
    im.alpha_composite(layer2)
    return im


# ------------------------------------------------------------------ 5. end card


def scene_end(lt: float, qr_card, url_label: str):
    im = paper_bg()
    layer, d = new_layer()

    wordmark(d, (MARGIN, 86), INK, seg(lt, 0.0, 0.5), 34)
    eyebrow(d, (RIGHT, 94), "Book  ·  Sign up", MUTED, seg(lt, 0.2, 0.6), size=14, tracking=3.2, anchor="ra")

    card, pad = qr_card
    p_card = ease_out(seg(lt, 0.22, 0.9))
    paste(im, card, MARGIN - pad, 250 - pad + int(36 * (1 - p_card)), p_card)
    im.alpha_composite(layer)

    layer2, d2 = new_layer()
    x = 700
    eyebrow(d2, (x, 296), "Steadlane · private rides", BRASS, ease_out(seg(lt, 0.4, 0.6)), size=15, tracking=3.4)
    for i, line in enumerate(["Scan to book", "your ride."]):
        p = ease_out(seg(lt, 0.5 + i * 0.15, 0.85))
        draw_text(d2, (x, 336 + i * 104 + 22 * (1 - p)), line, font("tight", 96, 700), INK, -2.8, p)

    p_body = ease_out(seg(lt, 1.0, 0.8))
    draw_para(
        d2,
        (x, 582 + 14 * (1 - p_body)),
        ["Point your phone at the code to request a", "private ride — or set up service for the", "routes you ride most."],
        font("Inter", 29, 400), MUTED, 44, 0, p_body,
    )

    p_url = ease_out(seg(lt, 1.35, 0.7))
    d2.rectangle((x, 754, x + 64 * p_url, 757), fill=rgba(BRASS, p_url))
    draw_text(d2, (x, 776), url_label, font("Inter", 30, 600), INK, -0.5, p_url)
    draw_arrow(d2, x + text_width(url_label, font("Inter", 30, 600), -0.5) + 16, 796, BRASS, p_url, 18, True)
    draw_text(d2, (x, 830), "No app needed · booking takes about a minute", font("Inter", 18, 400), MUTED, 0, p_url * 0.9)

    draw_text(d2, (RIGHT, 962), "Sample fares shown · Beta preview", font("Inter", 14, 400), MUTED, 0,
              ease_out(seg(lt, 1.8, 0.6)) * 0.8, anchor="ra")
    draw_text(d2, (MARGIN, 962), "The code works without a tablet connection.", font("Inter", 14, 400), MUTED, 0,
              ease_out(seg(lt, 1.9, 0.6)) * 0.7)
    im.alpha_composite(layer2)
    return im
