"""Synthesises every Monsoon Ops sound and music loop from scratch.

No samples or recordings are used: each sound is built from sine partials and
filtered noise. Needs numpy, scipy and ffmpeg.

    python3 tools/make_audio.py [name ...]     # no names: build everything
"""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.io import wavfile

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "assets" / "audio"
TAU = 2 * np.pi


# ---------------------------------------------------------------- building blocks

def secs(t):
    return np.arange(int(t * SR)) / SR


def noise(n, rng, lo=20, hi=20000, tilt=0.0):
    """Noise between lo and hi Hz. It is periodic, so a long one loops with no seam.
    tilt is in dB per octave."""
    f = np.fft.rfftfreq(n, 1 / SR)
    g = 1 / (1 + (lo / np.maximum(f, 1)) ** 6) / (1 + (f / hi) ** 6)
    g *= (np.maximum(f, 20) / 1000) ** (tilt / 6.02)
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * g, n)
    return x / (np.std(x) + 1e-9)


def decay(t, tau, attack=0.001):
    return np.minimum(t / attack, 1) * np.exp(-t / tau)


def modes(t, parts):
    """Struck object: parts are (frequency, level, decay seconds)."""
    return sum(a * np.sin(TAU * f * t) * np.exp(-t / d) for f, a, d in parts)


def put(buf, sig, t, gain=1.0, pan=0.0):
    """Mix mono sig into the stereo loop at t seconds, wrapping round its end."""
    i = (int(t * SR) + np.arange(len(sig))) % len(buf)
    a = (pan + 1) * np.pi / 4
    buf[i, 0] += sig * gain * np.cos(a)
    buf[i, 1] += sig * gain * np.sin(a)


def room(x, rng, length, wet, lo=150, hi=5000, wrap=False):
    """Reverb from a synthetic impulse. wrap makes the tail run into the start."""
    x = np.atleast_2d(x.T).T
    n = len(x) if wrap else len(x) + int(length * SR)
    t = np.arange(min(n, int(length * SR))) / SR
    out = np.zeros((n, x.shape[1]))
    out[: len(x)] = x
    for c in range(x.shape[1]):
        ir = noise(len(t), rng, lo, hi) * np.exp(-6.9 * t / length)
        ir /= np.sqrt(np.sum(ir ** 2))
        out[:, c] += wet * np.fft.irfft(np.fft.rfft(x[:, c], n) * np.fft.rfft(ir, n), n)
    return out


def hz(name):
    semis = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[name[0]]
    semis += name.count("#") - name[1:].count("b")
    return 440 * 2 ** ((semis - 9) / 12 + int(name[-1]) - 4)


# ------------------------------------------------------------------- instruments

def reed(note, dur, rng, bright=1.0, attack=0.06):
    """Low wooden reed: mostly odd partials, with breath and a slow vibrato."""
    t = secs(dur + 0.12)
    env = np.minimum(t / attack, 1) * np.clip((dur + 0.12 - t) / 0.12, 0, 1) ** 1.5
    env *= 0.8 + 0.2 * np.sin(np.pi * np.clip(t / dur, 0, 1))
    vib = 0.0035 * np.clip((t - 0.35) / 0.6, 0, 1) * np.sin(TAU * 4.7 * t)
    ph = TAU * np.cumsum(hz(note) * (1 + vib - 0.012 * np.exp(-t / 0.03))) / SR
    x = np.zeros_like(t)
    for k in range(1, 14):
        level = (1.0 if k % 2 else 0.22) * k ** (-1.35 / bright)
        x += level * np.sin(k * ph + k) * env ** (1 + 0.12 * k)
    return x + 0.05 * noise(len(t), rng, 500, 3500, -3) * env


def flute(note, dur, rng):
    """Breathy low wooden flute."""
    t = secs(dur + 0.3)
    env = np.minimum(t / 0.14, 1) ** 1.3 * np.clip((dur + 0.3 - t) / 0.3, 0, 1) ** 1.5
    vib = 0.005 * np.clip((t - 0.5) / 0.8, 0, 1) * np.sin(TAU * 4.3 * t)
    f = hz(note)
    ph = TAU * np.cumsum(f * (1 + vib - 0.02 * np.exp(-t / 0.05))) / SR
    x = np.sin(ph) + 0.28 * np.sin(2 * ph) + 0.12 * np.sin(3 * ph) + 0.04 * np.sin(4 * ph)
    return (x + 0.13 * noise(len(t), rng, f * 0.9, f * 5, -4)) * env


def bowed(base, dur, rng):
    """Bowed sheet metal: inharmonic partials that swell one after another and beat."""
    t = secs(dur)
    x = np.zeros_like(t)
    for i, r in enumerate([1, 1.51, 2.26, 2.93, 4.18, 5.43, 6.79]):
        peak = dur * rng.uniform(0.35, 0.65)
        swell = np.where(t < peak, t / peak, (dur - t) / (dur - peak)) ** (1.4 + 0.25 * i)
        for d in (-1, 1):
            f = base * r * (1 + d * rng.uniform(0.0008, 0.002))
            x += swell * np.sin(TAU * f * t + rng.uniform(0, TAU)) * 0.5 / (1 + i) ** 0.9
    return x


def drum_low(rng, pitch=72):
    t = secs(0.6)
    ph = TAU * np.cumsum(pitch * (1 + 0.9 * np.exp(-t / 0.018))) / SR
    return np.sin(ph) * decay(t, 0.16) + 0.15 * noise(len(t), rng, 150, 1200) * decay(t, 0.015)


def drum_slap(rng, pitch=330):
    t = secs(0.25)
    skin = modes(t, [(pitch, 0.5, 0.04), (pitch * 1.59, 0.35, 0.03), (pitch * 2.14, 0.25, 0.02)])
    return (skin + 0.4 * noise(len(t), rng, 900, 5000) * np.exp(-t / 0.018)) * np.minimum(t / 0.001, 1)


def shaker(rng, dur=0.07):
    t = secs(dur * 3)
    return 0.3 * noise(len(t), rng, 3500, 9000) * np.minimum(t / (dur * 0.5), 1) * np.exp(-t / (dur * 0.6))


# ----------------------------------------------------------------- sound effects

def step_mud(seed):
    rng = np.random.default_rng(100 + seed)
    t = secs(0.34)
    thud = np.sin(TAU * np.cumsum(rng.uniform(62, 78) * (1 + 0.8 * np.exp(-t / 0.02))) / SR) * decay(t, 0.05, 0.004)
    press = noise(len(t), rng, 180, 900, -3) * decay(t, 0.045, 0.006)
    at = rng.uniform(0.09, 0.12)                       # the boot pulling free
    suck = noise(len(t), rng, 500, 2600, -2) * np.exp(-((t - at - 0.05) / 0.035) ** 2)
    suck *= 0.55 + 0.45 * np.sin(TAU * np.cumsum(rng.uniform(30, 42) + 160 * t) / SR)
    x = 0.8 * thud + 0.28 * press + 0.2 * suck
    for _ in range(3):                                 # small bubbles
        b = secs(0.03)
        pip = np.sin(TAU * np.cumsum(rng.uniform(500, 950) * (1 + 14 * b)) / SR) * decay(b, 0.008, 0.002)
        i = int(rng.uniform(0.08, 0.24) * SR)
        x[i: i + len(b)] += 0.1 * pip
    return x


def step_metal(seed):
    rng = np.random.default_rng(200 + seed)
    t = secs(0.5)
    base = rng.uniform(205, 235)
    ring = modes(t, [(base * r * rng.uniform(0.99, 1.01), a, d) for r, a, d in
                     [(1, .5, .09), (2.32, .4, .13), (3.87, .3, .1), (5.61, .2, .08), (8.3, .12, .05)]])
    rattle = sum(np.where(t > d, modes(np.maximum(t - d, 0), [(base * 6.7, .1, .02), (base * 9.1, .07, .015)]), 0)
                 for d in rng.uniform(0.02, 0.09, 3))
    thud = np.sin(TAU * 88 * t) * decay(t, 0.035, 0.002)
    return (ring * np.minimum(t / 0.002, 1) * 0.5 + rattle + 0.7 * thud
            + 0.12 * noise(len(t), rng, 800, 5000) * decay(t, 0.008))


def step_concrete(seed):
    rng = np.random.default_rng(300 + seed)
    t = secs(0.26)
    x = 0.8 * np.sin(TAU * rng.uniform(100, 125) * t) * decay(t, 0.028, 0.002)
    x += 0.3 * noise(len(t), rng, 300, 2400, -3) * decay(t, 0.016)
    x += 0.07 * noise(len(t), rng, 1800, 6500) * np.exp(-((t - 0.07) / 0.022) ** 2)
    return room(x, rng, 0.4, 0.12)[:, 0]


def pistol_shot():
    """Orlo P4: dry crack, short body, and a wet valley behind it."""
    rng = np.random.default_rng(41)
    t = secs(0.5)
    crack = noise(len(t), rng, 700, 12000, -1) * decay(t, 0.009, 0.0003)
    body = noise(len(t), rng, 90, 1400, -4) * decay(t, 0.05, 0.001)
    boom = np.sin(TAU * np.cumsum(48 + 110 * np.exp(-t / 0.025)) / SR) * decay(t, 0.09, 0.001)
    x = np.tanh(1.7 * (0.55 * crack + 0.5 * body + 1.0 * boom))
    slide = modes(t, [(1730, .05, .018), (2890, .05, .014), (4410, .03, .01)])
    for at in (0.055, 0.088):
        i = int(at * SR)
        x[i:] += slide[: len(x) - i]
    wet = room(np.stack([x, x], 1), rng, 1.7, 0.33, 120, 2600)
    for delay, g, side in ((0.19, 0.10, 0), (0.31, 0.07, 1), (0.46, 0.04, 0)):   # slaps off the far bank
        i = int(delay * SR)
        echo = np.convolve(x, np.ones(24) / 24, "same")
        wet[i: i + len(x), side] += g * echo
    return wet


def alert():
    """Being noticed: a field-telephone bell struck once, over two falling reed notes."""
    rng = np.random.default_rng(51)
    buf = np.zeros((int(1.5 * SR), 2))
    t = secs(1.2)
    for i in range(7):                                  # clapper rattling between two gongs
        g = 1180 if i % 2 else 1395
        put(buf, modes(t, [(g, .5, .22), (g * 2.41, .3, .12), (g * 3.9, .15, .06)]) * np.minimum(t / .001, 1),
            i * 0.043, 0.3 * (1 - i * 0.09), -0.3 if i % 2 else 0.3)
    put(buf, drum_low(rng, 62), 0, 0.9)
    put(buf, reed("Bb2", 0.24, rng, 1.35, 0.012), 0.0, 0.42, -0.15)
    put(buf, reed("A2", 0.62, rng, 1.35, 0.02), 0.25, 0.42, 0.15)
    put(buf, bowed(311, 1.1, rng), 0.05, 0.1)
    return room(buf, rng, 0.9, 0.2)


def _door(close):
    rng = np.random.default_rng(61 + close)
    n = int((1.15 if close else 1.35) * SR)
    t = np.arange(n) / SR
    clank = lambda at, g, b: g * np.where(t >= at, modes(np.maximum(t - at, 0), [
        (b, .5, .12), (b * 2.17, .4, .16), (b * 3.46, .28, .1), (b * 5.2, .18, .07), (b * 7.9, .1, .04)]), 0)
    bolt = lambda at, g: g * np.where(t >= at, 1, 0) * noise(n, rng, 1200, 7000) * np.exp(-np.maximum(t - at, 0) / .01)
    a, b = (0.0, 0.62) if close else (0.3, 1.15)
    span = np.clip((t - a) / (b - a), 0, 1)
    swing = np.sin(np.pi * span) ** 0.6
    speed = 150 + 60 * span if close else 205 - 55 * span
    ph = TAU * np.cumsum(speed * (1 + 0.03 * np.sin(TAU * 7 * t))) / SR
    groan = sum(np.sin(k * ph + k * k) / k ** 1.1 for k in (1, 2, 3, 5, 7)) * swing
    groan *= 0.6 + 0.4 * noise(n, rng, 20, 60).clip(-1, 1)
    x = 0.09 * groan + 0.05 * noise(n, rng, 250, 1800, -3) * swing
    if close:
        x += 0.9 * np.where(t >= .62, np.sin(TAU * 58 * t) * np.exp(-np.maximum(t - .62, 0) / .09), 0)
        x += clank(.62, .5, 131) + bolt(.62, .2) + clank(.84, .22, 420) + bolt(.84, .12)
    else:
        x += clank(0, .22, 420) + bolt(0, .12) + clank(.13, .25, 290) + bolt(.13, .14) + clank(1.15, .2, 131)
    return room(x, rng, 1.0, 0.22)


def pebble():
    """A thrown stone: one hard knock, then smaller bounces that close up."""
    rng = np.random.default_rng(62)
    x = np.zeros(int(0.7 * SR))
    at, gap, g = 0.0, 0.17, 1.0
    while gap > 0.018:
        t, f = secs(0.06), rng.uniform(1500, 2300)
        tick = modes(t, [(f, .5, .006), (f * 1.83, .35, .004), (f * 2.9, .2, .003)]) * np.minimum(t / .0005, 1)
        tick += .35 * np.sin(TAU * 190 * t) * decay(t, .012)
        i = int(at * SR)
        x[i: i + len(t)] += g * tick
        at, gap, g = at + gap, gap * 0.68, g * 0.62
    return room(x, rng, 0.5, 0.1)[:, 0]


def pickup():
    """Canvas rustle, then two soft wooden taps."""
    rng = np.random.default_rng(63)
    t = secs(0.45)
    x = 0.16 * noise(len(t), rng, 1200, 6000, -2) * np.exp(-((t - .07) / .04) ** 2)
    for at, f in ((0.13, 587.3), (0.22, 880.0)):
        d = np.maximum(t - at, 0)
        x += np.where(t >= at, modes(d, [(f, .5, .07), (f * 3.9, .15, .02)]) * np.minimum(d / .002, 1), 0)
    return x


def guard_curious():
    """A guard half notices: a dull tap and a low reed that bends upward, like a question."""
    rng = np.random.default_rng(64)
    buf = np.zeros((int(0.9 * SR), 2))
    put(buf, drum_slap(rng, 240), 0, 0.3)
    put(buf, reed("A2", 0.16, rng, 1.0, 0.03), 0.03, 0.35)
    put(buf, reed("Bb2", 0.34, rng, 1.0, 0.05), 0.2, 0.35)
    return room(buf, rng, 0.7, 0.2)


def door_locked():
    """A handle that stops short, tried twice."""
    rng = np.random.default_rng(65)
    t = secs(0.6)
    x = np.zeros_like(t)
    for at, g in ((0, 1), (.07, .55), (.21, .9), (.27, .5)):
        d = np.maximum(t - at, 0)
        hit = modes(d, [(310, .5, .03), (742, .35, .035), (1480, .2, .02), (2600, .1, .012)]) * np.minimum(d / .001, 1)
        hit += .5 * np.sin(TAU * 105 * d) * np.exp(-d / .03) + .2 * noise(len(t), rng, 1000, 6000) * np.exp(-d / .005)
        x += g * np.where(t >= at, hit, 0)
    return room(x, rng, 0.6, 0.14)


def takedown():
    """Cloth, a breath let out, and a heavy soft fall."""
    rng = np.random.default_rng(66)
    t = secs(0.95)
    x = 0.2 * noise(len(t), rng, 500, 4000, -3) * (np.exp(-((t - .06) / .04) ** 2) + .8 * np.exp(-((t - .24) / .07) ** 2))
    x += 0.1 * noise(len(t), rng, 500, 1500) * np.exp(-((t - .2) / .09) ** 2)
    for at, f, g in ((.05, 120, .4), (.5, 62, 1), (.62, 84, .4)):
        d = np.maximum(t - at, 0)
        x += g * np.where(t >= at, np.sin(TAU * f * (d + .02 * (1 - np.exp(-d / .02)))) * np.exp(-d / .06) * np.minimum(d / .003, 1)
                          + .2 * noise(len(t), rng, 200, 1500, -3) * np.exp(-d / .03), 0)
    return room(x, rng, 0.5, 0.1)[:, 0]


def rain_loop():
    """12 seconds of steady rain on broad leaves, mud and water. Loops with no seam."""
    rng = np.random.default_rng(71)
    n = 12 * SR
    t = np.arange(n) / SR
    buf = np.stack([0.11 * noise(n, rng, 900, 9000, -2.5) + 0.07 * noise(n, rng, 120, 700, -3) for _ in range(2)], 1)
    buf *= (1 + 0.12 * np.sin(TAU * t / 12) + 0.06 * np.sin(TAU * t / 4 + 1))[:, None]
    for _ in range(2600):                               # drops: leaf taps and a few plinks
        d = secs(0.05)
        if rng.random() < 0.85:
            s = noise(len(d), rng, rng.uniform(500, 1500), rng.uniform(2500, 7000)) * decay(d, rng.uniform(.002, .007), .0006)
        else:
            s = 1.1 * np.sin(TAU * np.cumsum(rng.uniform(700, 1900) * (1 + 9 * d)) / SR) * decay(d, .009, .001)
        put(buf, s, rng.uniform(0, 12), 0.1 * rng.random() ** 2.2 + 0.006, rng.uniform(-0.9, 0.9))
    return buf


# ------------------------------------------------------------------------- music
# Both loops are in D and share one five-note figure, D F E Bb A, one note for
# each silent gauge. Calm states it slowly with gaps; alarm breaks it into 7/8.

def dam_hum(n, level):
    t = np.arange(n) / SR
    whole = lambda f: round(f * n / SR) * SR / n        # whole cycles, so that it loops
    x = sum(a * np.sin(TAU * whole(f) * t + p) for f, a, p in
            [(36.71, .8, 0), (36.85, .5, 1), (73.42, .5, 2), (73.6, .35, .5), (110.1, .16, 1), (146.8, .07, 0)])
    x *= 1 + 0.25 * np.sin(TAU * whole(0.055) * t)
    return level * np.stack([x, np.roll(x, 400)], 1)


def music_calm():
    """18 bars of 4/4 at 60 bpm: 72 seconds."""
    rng = np.random.default_rng(81)
    bar, n = 4.0, 72 * SR
    buf = dam_hum(n, 0.1)
    for b, f, pan in ((0, 146.8, -.5), (4, 174.6, .5), (8, 130.8, -.3), (11, 220.0, .4), (14, 155.6, 0)):
        put(buf, bowed(f, 13, rng), b * bar, 0.085, pan)
    for b, beat, note, dur in (
            (1, 0, "D4", 2.6), (1, 3, "F4", 0.9), (2, 0, "E4", 3.2), (3, 1, "Bb3", 1.4), (3, 2.5, "A3", 3.4),
            (9, 0, "D4", 1.4), (9, 1.5, "F4", 1.4), (9, 3, "G4", 0.8), (10, 0, "E4", 4.0),
            (11, 2, "C4", 1.3), (11, 3.5, "Bb3", 1.2), (12, 1, "A3", 4.5),
            (15, 2, "E4", 1.6), (16, 0, "D4", 4.2)):
        put(buf, flute(note, dur, rng), b * bar + beat, 0.16, -0.25)
    for b, beat, note, dur in (
            (5, 0, "D2", 3.0), (5, 3.5, "F2", 1.2), (6, 1, "E2", 3.5), (7, 1, "Bb1", 1.8), (7, 3, "A1", 3.6),
            (13, 0, "D2", 2.6), (13, 3, "C2", 0.9), (14, 0, "Bb1", 4.0), (15, 0.5, "A1", 1.3), (17, 0, "A1", 2.6)):
        put(buf, reed(note, dur, rng, 0.9, 0.12), b * bar + beat, 0.17, 0.25)
    for b in range(18):
        if b in (0, 3, 8, 12, 17):                      # bars of air
            continue
        put(buf, drum_low(rng, 66), b * bar, 0.3, 0.1)
        if b % 2:
            put(buf, drum_low(rng, 66), b * bar + 2.5, 0.16, 0.1)
            put(buf, drum_slap(rng, 290), b * bar + 2.75, 0.07, 0.35)
        for beat in (1, 3):
            put(buf, shaker(rng), b * bar + beat + rng.normal(0, .008), 0.09, -0.45)
    return room(buf, rng, 3.2, 0.34, wrap=True)


def music_alarm():
    """32 bars of 7/8 (grouped 2+2+3) at 300 quavers a minute: 44.8 seconds."""
    rng = np.random.default_rng(91)
    q = 0.2
    bar, n = 7 * q, int(round(32 * 7 * q * SR))
    buf = dam_hum(n, 0.07)
    riffs = {"D": ["D2", "D2", "F2", "D2", "E2", "Bb2", "A2"], "Bb": ["Bb1", "Bb1", "D2", "Bb1", "F2", "E2", "D2"],
             "G": ["G1", "G1", "Bb1", "G1", "D2", "C#2", "D2"], "A": ["A1", "A1", "C2", "A1", "E2", "F2", "E2"]}
    plan = ["D"] * 4 + ["Bb", "Bb", "A", "A"] + ["D"] * 4 + ["G", "G", "A", "A"] + ["D"] * 4 + ["Bb", "G", "A", "A"] + ["D"] * 6 + ["A", "A"]
    for b, chord in enumerate(plan):
        at = b * bar
        hush = b in (16, 17)                            # a held breath half way
        for i, note in enumerate(riffs[chord]):
            if hush and i not in (0, 4):
                continue
            put(buf, reed(note, q * (0.9 if i in (0, 2, 4) else 0.6), rng, 1.3, 0.01), at + i * q,
                0.25 if i in (0, 2, 4) else 0.17, 0.12)
        for i, g in ((0, .62), (2, .42), (4, .55), (5, .2)):
            if not hush or i == 0:
                put(buf, drum_low(rng, 68 if i != 2 else 84), at + i * q, g)
        for i, g in ((1, .12), (3, .22), (6, .26)) + (((6.5, .2),) if b % 4 == 3 else ()):
            put(buf, drum_slap(rng, 340 if i != 1 else 290), at + i * q, g, 0.35)
        if not hush:
            for i in range(14):
                put(buf, shaker(rng, 0.035), at + i * q / 2 + rng.normal(0, .002), 0.13 if i in (0, 4, 8) else 0.06, -0.4)
        if b % 8 == 0:                                  # struck pipe marks each section
            t = secs(2.2)
            pipe = modes(t, [(293.7, .5, .7), (293.7 * 2.76, .35, .4), (293.7 * 5.4, .2, .18)]) * np.minimum(t / .002, 1)
            put(buf, pipe, at, 0.2, -0.5)
    for b, i, note, dur in (                            # the five-note figure, high and slow over the riff
            (8, 0, "D4", 6), (9, 0, "F4", 6), (10, 0, "E4", 12), (12, 0, "Bb3", 6), (13, 0, "A3", 14),
            (18, 0, "D4", 4), (18, 4, "F4", 3), (19, 0, "E4", 7), (20, 0, "G4", 4), (20, 4, "F4", 3), (21, 0, "D4", 7),
            (22, 0, "C#4", 7), (23, 0, "E4", 7), (24, 0, "D4", 4), (24, 4, "F4", 3), (25, 0, "E4", 7), (26, 0, "Bb3", 7),
            (27, 0, "A3", 14)):
        put(buf, flute(note, dur * q * .95, rng), b * bar + i * q, 0.19, -0.2)
        put(buf, reed(note, dur * q * .95, rng, 1.0, 0.03), b * bar + i * q, 0.07, -0.3)
    for b, f in ((6, 311.1), (14, 277.2), (22, 311.1), (30, 277.2)):   # bowed metal leaning in
        put(buf, bowed(f, 2.9, rng), b * bar, 0.13, 0.5)
    return room(buf, rng, 1.1, 0.2, wrap=True)


# ------------------------------------------------------------------------ export

def tail_fade(x, t=0.03):
    n = int(t * SR)
    x = np.array(x, float)
    x[-n:] *= (np.linspace(1, 0, n) if x.ndim == 1 else np.linspace(1, 0, n)[:, None])
    return x


# name: (maker, peak level in dB, loops)
SOUNDS = {f"step_{k}_{i}": (lambda f=f, i=i: f(i), -7, False)
          for k, f in (("mud", step_mud), ("metal", step_metal), ("concrete", step_concrete)) for i in range(1, 5)}
SOUNDS |= {
    "pistol_shot": (pistol_shot, -1.5, False),
    "alert": (alert, -3, False),
    "door_open": (lambda: _door(False), -5, False),
    "door_close": (lambda: _door(True), -4, False),
    "door_locked": (door_locked, -7, False),
    "pebble": (pebble, -7, False),
    "pickup": (pickup, -8, False),
    "guard_curious": (guard_curious, -7, False),
    "takedown": (takedown, -5, False),
    "rain_loop": (rain_loop, -9, True),
    "music_calm": (music_calm, -6, True),
    "music_alarm": (music_alarm, -4, True),
}


def main(names):
    OUT.mkdir(parents=True, exist_ok=True)
    for name in names or SOUNDS:
        make, peak, loops = SOUNDS[name]
        x = make()
        f = np.fft.rfftfreq(len(x), 1 / SR)             # drop rumble below hearing
        cut = (1 / (1 + (22 / np.maximum(f, .1)) ** 4)).reshape((-1,) + (1,) * (x.ndim - 1))
        x = np.fft.irfft(np.fft.rfft(x, axis=0) * cut, len(x), axis=0)
        x = x if loops else tail_fade(x)
        x = np.squeeze(x * 10 ** (peak / 20) / np.max(np.abs(x)))
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "x.wav"
            wavfile.write(wav, SR, (x * 32767).astype(np.int16))
            run = ["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-map_metadata", "-1", "-fflags", "+bitexact"]
            subprocess.run(run + ["-c:a", "libvorbis", "-q:a", "4", str(OUT / f"{name}.ogg")], check=True)
            subprocess.run(run + ["-c:a", "libmp3lame", "-q:a", "4", str(OUT / f"{name}.mp3")], check=True)
        print(f"{name:18} {len(x) / SR:6.2f} s")


if __name__ == "__main__":
    main(sys.argv[1:])
