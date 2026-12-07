#!/usr/bin/env python3
"""Render the Steadline tablet ad: 1920x1080, 30 fps, offline MP4.

Everything is drawn locally and encoded with ffmpeg, so the finished file has
no network dependency and plays from the tablet's storage.

    python3 tools/render_ride_ad.py                    # full 30s ad
    python3 tools/render_ride_ad.py --stills 2,8,13,19,26

Set the destination the QR code opens before the final render:

    AD_URL="https://steadlane.com/book" AD_URL_LABEL="steadlane.com" \
        python3 tools/render_ride_ad.py
"""

from __future__ import annotations

import argparse
import io
import math
import os
import shutil
import subprocess
import sys
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np
import segno
from PIL import Image, ImageDraw

import adkit
import adscenes
from adkit import BRASS, INK, MUTED, SURFACE, W, H, FPS, DURATION, card_sprite, draw_text, font, rgba

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "ad"
AD_URL = os.environ.get("AD_URL", "https://steadlane.com")
AD_URL_LABEL = os.environ.get("AD_URL_LABEL", "steadlane.com")

# scene windows in seconds
SCENES = [
    (0.0, 4.2, adscenes.scene_intro),
    (4.2, 10.2, adscenes.scene_fare),
    (10.2, 16.2, adscenes.scene_steps),
    (16.2, 21.8, adscenes.scene_service),
    (21.8, 30.0, None),  # end card, bound below once the QR exists
]
FADE = 0.55


def find_ffmpeg() -> str:
    for candidate in (os.environ.get("FFMPEG"), shutil.which("ffmpeg"),
                      "/tmp/ffkit/node_modules/ffmpeg-static/ffmpeg"):
        if candidate and Path(candidate).exists():
            return candidate
    raise SystemExit("ffmpeg not found; set FFMPEG=/path/to/ffmpeg")


def build_qr_card(url: str):
    """QR on a plain white card so it stays scannable after H.264 compression."""
    qr = segno.make(url, error="m")
    modules = qr.symbol_size(border=0, scale=1)[0]
    scale = max(1, 300 // modules)
    buf = io.BytesIO()
    qr.save(buf, kind="png", scale=scale, border=0, dark="#10231f", light="#ffffff")
    buf.seek(0)
    qr_img = Image.open(buf).convert("RGBA")

    card, pad = card_sprite(460, 580, 20, SURFACE, shadow=0.20, blur=34, lift=16, border=adkit.BORDER)
    card.alpha_composite(qr_img, (pad + (460 - qr_img.width) // 2, pad + 56))
    d = ImageDraw.Draw(card)
    d.rectangle((pad + 64, pad + 396, pad + 396, pad + 398), fill=rgba(BRASS))
    draw_text(d, (pad + 64, pad + 420), "SCAN TO BOOK", font("Inter", 13, 600), MUTED, 2.8)
    draw_text(d, (pad + 64, pad + 444), "Book a ride or", font("Inter", 22, 600), INK, -0.4)
    draw_text(d, (pad + 64, pad + 476), "set up service.", font("Inter", 22, 600), INK, -0.4)
    return card, pad


def frame_at(t: float, qr_card) -> Image.Image:
    idx = len(SCENES) - 1
    for i, (start, end, _) in enumerate(SCENES):
        if start <= t < end:
            idx = i
            break
    start, end, fn = SCENES[idx]
    if fn is None:
        current = adscenes.scene_end(t - start, qr_card, AD_URL_LABEL)
    else:
        current = fn(t - start)

    if idx > 0 and t - start < FADE:
        pstart, pend, pfn = SCENES[idx - 1]
        previous = pfn(pend - pstart - 0.001)
        p = adkit.ease_in_out((t - start) / FADE)
        return Image.blend(previous, current, p)
    return current


def make_score(path: Path) -> None:
    """Quiet, warm bed: slow D-major pads with soft transition ticks."""
    sr = 44100
    n = int(sr * DURATION)
    t = np.arange(n) / sr
    left = np.zeros(n)
    right = np.zeros(n)
    rng = np.random.default_rng(7)

    sections = [
        (0.0, 7.8, [146.83, 185.00, 220.00, 277.18, 329.63]),
        (7.4, 15.4, [123.47, 146.83, 185.00, 220.00, 293.66]),
        (15.0, 22.6, [98.00, 123.47, 146.83, 185.00, 246.94]),
        (22.2, 30.0, [110.00, 138.59, 164.81, 185.00, 246.94]),
    ]
    for start, dur, notes in sections:
        i0, i1 = int(start * sr), min(n, int((start + dur) * sr))
        tt = t[i0:i1] - start
        env = np.clip(np.minimum(tt / 2.0, (dur - tt) / 2.0), 0.0, 1.0)
        env = 0.5 - 0.5 * np.cos(np.pi * env)
        for j, f in enumerate(notes):
            phase = rng.uniform(0, 2 * math.pi)
            amp = 0.052 / max(1, len(notes)) * (1.0 - 0.11 * j)
            trem = 1.0 + 0.07 * np.sin(2 * math.pi * (0.11 + 0.013 * j) * tt + phase)
            left[i0:i1] += amp * env * trem * np.sin(2 * math.pi * f * 0.9986 * tt + phase)
            right[i0:i1] += amp * env * trem * np.sin(2 * math.pi * f * 1.0014 * tt + phase)
        sub = notes[0] / 2
        left[i0:i1] += 0.030 * env * np.sin(2 * math.pi * sub * tt)
        right[i0:i1] += 0.030 * env * np.sin(2 * math.pi * sub * tt)

    # Air: gently high-shelved noise for a little room tone.
    noise = rng.normal(0.0, 1.0, n)
    spec = np.fft.rfft(noise)
    freqs = np.fft.rfftfreq(n, 1 / sr)
    shape = (freqs / 3200.0) ** 2 / (1.0 + (freqs / 3200.0) ** 2)
    air = np.fft.irfft(spec * shape, n)
    air /= max(1e-9, np.max(np.abs(air)))
    left += air * 0.010
    right += np.roll(air, 311) * 0.010

    # Soft ticks on the scene cuts.
    for cut in (4.2, 10.2, 16.2, 21.8):
        i0 = int(cut * sr)
        length = int(0.5 * sr)
        tt = np.arange(length) / sr
        env = np.exp(-tt * 11) * (1 - np.exp(-tt * 700))
        for f, amp in ((1174.66, 0.030), (1567.98, 0.014)):
            tone = amp * env * np.sin(2 * math.pi * f * tt)
            left[i0:i0 + length] += tone * 0.9
            right[i0:i0 + length] += tone * 0.7

    # Final swell into the end card, then a clean tail.
    swell_i0 = int(21.8 * sr)
    tail = np.linspace(0, 1, n - swell_i0) ** 2
    boost = 1.0 + 0.55 * tail * np.exp(-(t[swell_i0:] - 21.8) * 0.35)
    left[swell_i0:] *= boost
    right[swell_i0:] *= boost

    fade_in = np.clip(t / 0.9, 0, 1)
    fade_out = np.clip((DURATION - t) / 1.4, 0, 1)
    master = fade_in * fade_out
    left *= master
    right *= master

    peak = max(np.max(np.abs(left)), np.max(np.abs(right)))
    gain = 0.70 / max(peak, 1e-9)
    stereo = np.stack([left * gain, right * gain], axis=1)
    data = (np.clip(stereo, -1, 1) * 32767).astype(np.int16)

    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(sr)
        wav.writeframes(data.tobytes())


def encode(video: Path, audio: Path) -> None:
    ffmpeg = find_ffmpeg()
    cmd = [
        ffmpeg, "-y", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-i", str(audio),
        "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
        "-profile:v", "high", "-level", "4.0",
        "-x264-params", "keyint=60:min-keyint=60:scenecut=0",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2",
        "-shortest", "-movflags", "+faststart", str(video),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    total = int(DURATION * FPS)
    qr_card = build_qr_card(AD_URL)
    for i in range(total):
        img = frame_at(i / FPS, qr_card)
        proc.stdin.write(img.convert("RGB").tobytes())
        if i % 60 == 0:
            print(f"  frame {i:4d}/{total}", flush=True)
    proc.stdin.close()
    if proc.wait() != 0:
        raise SystemExit("ffmpeg failed")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--stills", help="comma separated timestamps to dump as PNG")
    args = parser.parse_args()

    OUT_DIR.mkdir(exist_ok=True)
    qr_card = build_qr_card(AD_URL)
    print(f"QR target: {AD_URL}")

    if args.stills:
        times = [float(v) for v in args.stills.split(",")]
        still_dir = OUT_DIR / "stills"
        still_dir.mkdir(exist_ok=True)
        for t in times:
            img = frame_at(t, qr_card).convert("RGB")
            path = still_dir / f"frame-{t:05.2f}.png"
            img.save(path)
            print("wrote", path)
        return

    audio = OUT_DIR / "score.wav"
    print("synthesising score…")
    make_score(audio)

    video = OUT_DIR / "steadlane-ride-ad-1080p.mp4"
    print("rendering frames and encoding…")
    encode(video, audio)

    poster = frame_at(27.4, qr_card).convert("RGB")
    poster.save(OUT_DIR / "steadlane-ride-ad-poster.png")
    size_mb = video.stat().st_size / 1_048_576
    print(f"done: {video} ({size_mb:.1f} MB)")


if __name__ == "__main__":
    main()
