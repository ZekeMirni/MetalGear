"""Tileable surfaces: each is 1024 px and covers 4 x 4 metres. Written as colour,
normal (_n, green up) and, as an extra, occlusion/roughness/metal (_orm, glTF channels)."""
import sys

import numpy as np

from artkit import ASSETS, mix, normal_map, rgb, smooth, to_image

N, M = 1024, 4.0
PX = N / M
Y, X = np.meshgrid(np.arange(N) / PX, np.arange(N) / PX, indexing="ij")      # metres; Y runs down the image


def field(rng, lo, hi, tilt=-1.0, stretch=(1, 1)):
    """Seamless noise, 0 to 1, evenly spread. lo and hi: cycles per metre.
    A large stretch draws the pattern out along that axis (x, y)."""
    fy, fx = np.meshgrid(np.fft.fftfreq(N, 1 / PX), np.fft.fftfreq(N, 1 / PX), indexing="ij")
    f = np.hypot(fx * stretch[0], fy * stretch[1])
    g = np.where((f >= lo) & (f <= hi), np.maximum(f, 1e-6) ** tilt, 0)
    x = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * g))
    x = (x - x.mean()) / x.std()
    return 0.5 + 0.5 * np.tanh(x * 0.75)


def line(v, period, width):
    """1 on thin lines at every multiple of period, 0 elsewhere."""
    d = np.abs((v + period / 2) % period - period / 2)
    return smooth(width, width * 0.35, d)


def cells(rng, count):
    """Distance to the nearest and second-nearest scattered point, with the point's id. Seamless."""
    from scipy.spatial import cKDTree
    p = rng.random((count, 2)) * M
    jx, jy = .16 * field(rng, .5, 12, -1.3), .16 * field(rng, .5, 12, -1.3)
    d, i = cKDTree(p, boxsize=M).query(np.stack([X + jx, Y + jy], -1).reshape(-1, 2) % M, k=2)
    return d[:, 0].reshape(N, N), d[:, 1].reshape(N, N), i[:, 0].reshape(N, N)


def dots(points, r):
    """Domes of radius r at the given points, 0 to 1."""
    out = np.zeros((N, N))
    for x, y in points:
        dx = np.abs((X - x + M / 2) % M - M / 2)
        dy = np.abs((Y - y + M / 2) % M - M / 2)
        out = np.maximum(out, np.sqrt(np.clip(1 - (dx ** 2 + dy ** 2) / r ** 2, 0, 1)))
    return out


def save(name, color, height, rough, metal=0.0):
    from scipy import ndimage
    hollow = ndimage.gaussian_filter(height, 7, mode="wrap") - height
    ao = np.clip(1 - 18 * np.maximum(hollow, 0), 0.35, 1)
    out = ASSETS / "textures"
    out.mkdir(parents=True, exist_ok=True)
    orm = np.stack([ao, np.clip(rough, .05, 1) * np.ones((N, N)), metal * np.ones((N, N))], -1)
    for suffix, im, q in (("", color * (0.6 + 0.4 * ao)[..., None], 86), ("_n", normal_map(height, PX), 88), ("_orm", orm, 76)):
        to_image(np.clip(im, 0, 1)).save(out / f"{name}{suffix}.webp", quality=q, method=6)
    print(name, flush=True)


def mud():
    """Wet jungle floor: trodden clay, puddles, leaf litter and roots."""
    rng = np.random.default_rng(1)
    big, mid, fine = field(rng, .25, 3), field(rng, 1, 14), field(rng, 10, 120, -.6)
    h = 0.055 * big + 0.022 * mid + 0.004 * fine
    pool = smooth(0.36, 0.30, big * .75 + mid * .25)
    col = mix(rgb("#3b2d1d"), rgb("#6a5236"), mid * .6 + fine * .4)
    moss = smooth(.56, .74, field(rng, .5, 9)) * (1 - pool)
    col = mix(col, mix(rgb("#2f3c1a"), rgb("#56682b"), fine), moss * .8)
    h += .008 * moss * fine
    for _ in range(620):                                 # fallen leaves
        cx, cy, a, L = rng.random() * M, rng.random() * M, rng.random() * 6.28, rng.uniform(.05, .13)
        dx, dy = (X - cx + M / 2) % M - M / 2, (Y - cy + M / 2) % M - M / 2
        u, v = (dx * np.cos(a) + dy * np.sin(a)) / L, (-dx * np.sin(a) + dy * np.cos(a)) / (L * rng.uniform(.28, .45))
        k = smooth(1.0, .82, np.abs(v) / np.maximum(1 - u * u, .02) + (np.abs(u) > 1) * 9)
        if k.max() == 0:
            continue
        tone = mix(rgb("#4a3318"), rgb(["#7d5a2a", "#5f6a2a", "#8a6b35"][rng.integers(3)]), rng.random())
        rib = smooth(.12, .02, np.abs(v))
        col = mix(col, tone * (.75 + .4 * fine)[..., None], k * .9)
        h = h * (1 - k) + k * (ndimage_mean(h, cx, cy) + .007 + .004 * rib - .004 * v ** 2)
    pool *= smooth(.02, .0, h - .034)
    col = mix(col, rgb("#1f1a12"), pool * .75)
    h = h * (1 - pool) + pool * .030
    rough = .78 - .3 * mid * (1 - moss) - .1 * moss
    save("mud", col, h, rough * (1 - pool) + .07 * pool)


def ndimage_mean(h, x, y):
    return h[int(y * PX) % N, int(x * PX) % N]


def _concrete(rng, light, dark):
    big, mid, fine = field(rng, .25, 2.5), field(rng, 2, 20), field(rng, 15, 128, -.4)
    col = mix(rgb(dark), rgb(light), .5 * big + .3 * mid + .2 * fine)
    return big, mid, fine, col


def concrete():
    """Dam wall: poured in board-marked lifts, with tie holes, stains and mineral runs."""
    rng = np.random.default_rng(2)
    big, mid, fine, col = _concrete(rng, "#a3a595", "#72766a")
    board = .25
    idx = np.floor(Y / board).astype(int)
    tone = rng.random(16)[idx]
    grain = field(rng, 1, 90, -.7, (20, 1))
    h = .004 * tone + .003 * grain + .0018 * fine + .004 * mid
    joint = np.maximum(line(Y, board, .006) * .5, np.maximum(line(Y, 2, .016), line(X, 2, .016)))
    h -= .012 * joint
    col = col * (.88 + .2 * tone + .12 * grain)[..., None]
    col = mix(col, rgb("#3f4138"), joint * .6)
    holes = dots([(x, y) for x in (.5, 1.5, 2.5, 3.5) for y in (.5, 1.5, 2.5, 3.5)], .035)
    h -= .02 * holes
    col = mix(col, rgb("#2c2d27"), np.minimum(holes * 1.5, 1) * .8)
    runs = field(rng, .4, 30, -.5, (1, 28))
    below = np.exp(-((Y % 2) / .7)) * smooth(.45, .75, runs)   # streaks that start at each lift joint
    col = mix(col, rgb("#4d5138"), below * .75)
    lime = smooth(.72, .9, field(rng, .5, 40, -.5, (1, 20))) * smooth(.4, .7, big)
    col = mix(col, rgb("#cfcdbb"), lime * .55)
    rust = smooth(.02, .0, np.abs((X - .5 + .5) % 1 - .5) - .012 * runs) * np.exp(-((Y - .5) % 1) / .28) * .8
    col = mix(col, rgb("#7a4526"), rust * smooth(.35, .6, big))
    save("concrete", col, h, .78 - .28 * below - .1 * mid)


def concrete_floor():
    """Worn slab floor with damp patches, cracks and saw joints."""
    rng = np.random.default_rng(3)
    big, mid, fine, col = _concrete(rng, "#8b9183", "#5a6057")
    h = .003 * mid + .0012 * fine
    d1, d2, _ = cells(rng, 26)
    crack = smooth(.016, .002, d2 - d1 + .012 * field(rng, 8, 60)) * smooth(.45, .7, field(rng, .3, 1.5))
    joint = np.maximum(line(X, 2, .012), line(Y, 2, .012))
    h -= .008 * crack + .012 * joint
    col = mix(col, rgb("#2e312b"), np.maximum(crack * .8, joint * .75))
    stone = smooth(.78, .9, field(rng, 14, 60, 0))
    col = mix(col, rgb("#a5a797"), stone * .35)
    wet = smooth(.52, .68, field(rng, .25, 4, -1.4))
    col *= (1 - .42 * wet)[..., None]
    save("concrete_floor", col, h * (1 - .5 * wet), .72 * (1 - wet) + .14 * wet + .1 * fine)


def metal_floor():
    """Painted steel plates with raised bars, for catwalks and the turbine hall."""
    rng = np.random.default_rng(4)
    mid, fine = field(rng, .5, 20), field(rng, 15, 128, -.4)
    u, v = (X + Y) / .125, (X - Y) / .125
    cu, cv = np.floor(X / .0625), np.floor(Y / .0625)
    lx, ly = (X % .0625) / .0625 - .5, (Y % .0625) / .0625 - .5
    s = np.where((cu + cv) % 2 == 0, 1, -1)
    a, b = (lx + s * ly) / 1.414, (lx - s * ly) / 1.414
    bar = smooth(1, .55, (a / .42) ** 2 + (b / .1) ** 2)
    seam = np.maximum(line(X, 1, .007), line(Y, 2, .007))
    near = np.minimum(np.abs((X + .5) % 1 - .5), np.abs((Y + 1) % 2 - 1))
    bar *= smooth(.03, .045, near)
    bolts = dots([(x + sx * .06, y + sy * .06) for x in range(4) for y in (0, 2) for sx in (-1, 1) for sy in (-1, 1)], .016)
    h = .0035 * bar - .008 * seam + .006 * bolts + .0012 * mid
    worn = np.clip(smooth(.6, .95, field(rng, .4, 60, -.7)) * .7 + bar * smooth(.3, .7, mid) * .8, 0, 1)
    col = mix(rgb("#55665c") * (.8 + .4 * fine)[..., None], rgb("#8f9189"), worn)
    rust = np.maximum(smooth(.68, 1.0, field(rng, .5, 40, -.8)), smooth(.05, .0, near) * smooth(.4, .8, mid))
    col = mix(col, mix(rgb("#46261a"), rgb("#7a4a2c"), fine), rust * .8)
    col = mix(col, rgb("#1d1f1a"), seam * .85)
    save("metal_floor", col, h, .42 - .12 * worn + .38 * rust, .25 + .6 * worn * (1 - rust))


def timber():
    """Sawn boards, upright in the image, grey and green with damp."""
    rng = np.random.default_rng(5)
    w = .2
    i = np.floor(X / w).astype(int)
    shift = rng.random(20)[i] * 4
    tone = rng.random(20)[i]
    g = field(rng, 1, 110, -.7, (1, 22))
    roll = (np.arange(N)[:, None] + (shift * PX).astype(int)) % N   # each board gets its own stretch of grain
    g = g[roll, np.arange(N)[None]]
    fine = field(rng, 15, 128, -.4)
    gap = line(X, w, .009)
    end = smooth(.009, .003, np.abs((Y - shift + 2) % 4 - 2))
    col = mix(rgb("#3f3122"), rgb("#8b7150"), g * .65 + tone * .35)
    col = mix(col, rgb("#77776a"), smooth(.3, 1, field(rng, .4, 30, -1, (1, 3))) * .6)
    col = mix(col, rgb("#3d4a22"), smooth(.5, 1, field(rng, .5, 40, -.9, (1, 3))) * .55)
    crown = ((X % w) / w - .5) ** 2
    h = .006 * g + .003 * tone - .012 * crown - .02 * np.maximum(gap, end) + .001 * fine
    nails = dots([(k * w + e, (shift[0, int(k * w * PX) + 4] + o) % 4) for k in range(20) for e in (.05, .15) for o in (.06, 3.94)], .008)
    col = mix(col, rgb("#15130e"), np.maximum(np.maximum(gap, end), nails) * .9)
    save("timber", col, h, .8 - .2 * g)


def corrugated():
    """Zinc sheets with upright waves, rust and lapped joints."""
    rng = np.random.default_rng(6)
    wave = .5 + .5 * np.cos(2 * np.pi * X / .1)
    mid, fine = field(rng, .5, 16), field(rng, 15, 128, -.4)
    lap = Y % 2
    edge = smooth(.014, .0, lap)
    h = .018 * wave - .007 * smooth(0, .01, lap) * (lap < .05) + .0008 * fine
    sheet = rng.random(4)[np.floor(X).astype(int) % 4] * .5 + rng.random(2)[np.floor(Y / 2).astype(int) % 2] * .5
    col = mix(rgb("#767c78"), rgb("#a4aaa3"), .6 * mid + .4 * sheet) * (.9 + .15 * fine)[..., None]
    streak = field(rng, .6, 40, -.5, (1, 25))
    rust = np.clip(smooth(.5, .75, streak) * (.35 + .9 * np.exp(-lap / .6)) + .8 * smooth(.66, 1.0, field(rng, .4, 40, -.9)), 0, 1)
    col = mix(col, mix(rgb("#4b2817"), rgb("#84502f"), fine * .6 + mid * .4), rust * .85)
    col = mix(col, rgb("#22211c"), edge * .8)
    screws = dots([(x * .2 + .1, y) for x in range(20) for y in (.12, 2.12)], .012)
    h += .006 * screws
    col = mix(col, rgb("#4f4a42"), np.minimum(screws * 2, 1) * .7)
    save("corrugated", col, h, .42 + .4 * rust, .75 * (1 - rust))


if __name__ == "__main__":
    for f in [globals()[n] for n in sys.argv[1:]] or (mud, concrete, concrete_floor, metal_floor, timber, corrugated):
        f()
