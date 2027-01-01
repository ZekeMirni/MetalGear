"""Every prop, as its own .glb. Front is +Z, the base sits on y = 0 in the middle.

    python3 tools/make_props.py [name ...]
"""
import sys

import numpy as np

from artkit import (Model, fbm, grime, lamp, mix, normalize, painted, plain, rgb, rot, smooth, steel, wood)

GREEN, CREAM, MUSTARD, PETROL = "#6f8a78", "#c9c6ad", "#c8962e", "#2f4a52"
RUBBER = plain("#1f211f", .75)


def box_with(base, draw):
    """Painter: base, then draw(ctx, out) may change it."""
    def f(c):
        out = base(c)
        draw(c, out)
        return out
    return f


# ---------------------------------------------------------------------- dam interior

def door():
    """Riveted service door: 1.5 m wide and 2.5 m high with its frame. 'leaf' turns on its hinge."""
    m = Model("door", 1024)
    for s in (-1, 1):
        m.box((s * .68, 1.2, 0), (.14, 2.4, .3), "frame", .015)
    m.box((0, 2.42, 0), (1.5, .16, .3), "frame", .015)
    m.box((0, .012, 0), (1.22, .024, .26), "sill", .002)
    m.box((.68, 1.25, .17), (.11, .2, .05), "reader", .008)               # card reader
    m.box((.68, 1.3, .197), (.05, .03, .008), "lamp", .001)
    m.begin("leaf", (-.6, 0, 0))
    m.box((0, 1.18, 0), (1.2, 2.3, .07), "leaf", .01)
    for y in (.16, .98, 2.2):
        m.box((0, y, .045), (1.12, .1, .03), "rib", .005, skip="z", share="rib")
    m.box((0, 1.66, .045), (.46, .46, .05), "rib", .01, skip="z")          # wired-glass port
    m.box((0, 1.66, .072), (.34, .34, .006), "glass", .001, skip="z")
    m.box((0, .57, .04), (.9, .6, .012), "kick", .001, skip="z")
    for z in (-1, 1):
        m.cyl((.47, 1.14, z * .035), (.47, 1.14, z * .09), .035, "steel", n=8)
        m.box((.4, 1.14, z * .1), (.2, .035, .025), "steel", .005)
    for y in (.35, 1.2, 2.05):
        m.cyl((-.6, y - .07, .05), (-.6, y + .07, .05), .022, "steel", n=6, share="hinge")

    def stencil(c, o):                                                      # hazard edge along the kick plate
        x, y = c["P"][:, 0], c["P"][:, 1]
        s = ((x + y) / .16) % 1 < .5
        o["color"] = mix(o["color"], np.where(s[:, None], rgb(MUSTARD), rgb("#22231f")), .8 * (c["N"][:, 2] > .5))

    m.paint(dict(frame=painted("#59665f", .5), sill=steel(dirt=.7), reader=painted(CREAM, .2), lamp=lamp("#f4f0d8"),
                 leaf=painted(GREEN, .45), rib=painted("#5f7969", .5), glass=plain("#25352f", .12, dirt=.2),
                 kick=box_with(painted("#55594f", .4), stencil), steel=steel()))
    m.save(glow=2)


def camera():
    """Sentry camera on a wall bracket. 'head' turns on its pivot and looks along +Z."""
    m = Model("camera")
    m.box((0, .16, -.2), (.2, .32, .03), "mount", .006)
    for x in (-.07, .07):
        for y in (.05, .27):
            m.cyl((x, y, -.187), (x, y, -.175), .014, "steel", n=6, caps=(False, True), share="bolt")
    m.tube([(0, .12, -.19), (0, .12, -.08), (0, .145, -.02), (0, .2, 0)], .026, "mount", 8, caps=False)
    m.cyl((0, .19, 0), (0, .225, 0), .05, "steel", n=12, bevel=.006)
    m.begin("head", (0, .225, 0))
    m.cyl((0, .225, 0), (0, .255, 0), .038, "steel", n=12)
    m.box((0, .325, .0), (.15, .14, .3), "shell", .022)
    m.tube([(0, .408, -.16), (0, .415, .05), (0, .405, .23)], [(.1, .012)] * 3, "hood", 12, up=(0, 1, 0))  # rain hood
    m.cyl((0, .325, .14), (0, .325, .2), .052, "steel", n=16, bevel=.006, caps=(False, False))
    m.cyl((0, .325, .14), (0, .325, .175), .044, "lens", n=16, caps=(False, True))
    m.cyl((.045, .275, .14), (.045, .275, .162), .016, "lamp", n=10, caps=(False, True))
    m.tube([(0, .33, -.14), (0, .33, -.2), (0, .26, -.2), (0, .2, -.17)], .01, "cable", 6)

    def lens(c):
        r = np.linalg.norm(c["P"][:, :2] - (0, .325), axis=1) / .044
        col = mix(rgb("#0c1418"), rgb("#34616a"), smooth(.75, .2, r) * .7)
        col = mix(col, rgb("#050607"), smooth(.34, .3, r))
        return dict(color=mix(col, rgb("#101010"), smooth(.8, .85, r)), rough=.08, height=-.006 * smooth(1, .2, r))

    m.paint(dict(mount=painted(PETROL, .4), steel=steel(), shell=painted(CREAM, .3), hood=painted(PETROL, .3),
                 lens=lens, lamp=lamp("#fff2cf"), cable=RUBBER))
    m.save(glow=3)


def locker():
    """Hiding place: a hollow steel locker. 'leaf' is its door."""
    m = Model("locker")
    w, h, d, t = .8, 2.0, .65, .03
    m.box((-w / 2 + t / 2, h / 2 + .03, 0), (t, h - .06, d), "shell", .004)
    m.box((w / 2 - t / 2, h / 2 + .03, 0), (t, h - .06, d), "shell", .004)
    m.box((0, h / 2 + .03, -d / 2 + t / 2), (w - 2 * t, h - .06, t), "shell", .002)
    m.box((0, h - .02, 0), (w + .02, .04, d + .02), "shell", .008)
    m.box((0, .05, 0), (w, .1, d), "shell", .008)
    m.cyl((-w / 2 + t, 1.72, 0), (w / 2 - t, 1.72, 0), .012, "steel", n=6, caps=(False, False))
    m.begin("leaf", (-w / 2 + .03, 0, d / 2))
    m.box((0, 1.03, d / 2 + .012), (w - .03, h - .16, .025), "leaf", .006)
    for y in np.arange(6) * .055 + 1.5:
        m.box((0, y, d / 2 + .03), (.42, .03, .022), "slat", .001, share="slat", r=None)
    m.box((0, 1.28, d / 2 + .027), (.2, .09, .006), "label", .001)
    m.box((.3, 1.05, d / 2 + .045), (.03, .16, .04), "steel", .006)

    def label(c, o):
        x, y = c["P"][:, 0], c["P"][:, 1] - 1.28
        ink = ((np.abs(y - .02) < .006) & (np.abs(x) < .07)) | ((np.abs(y + .012) < .012) & (np.abs(x + .03) < .035))
        o["color"] = mix(o["color"], rgb("#26302f"), ink * .8)

    m.paint(dict(shell=painted("#5d7468", .45), leaf=painted("#64806f", .45), slat=painted("#3f5148", .4),
                 label=box_with(plain("#d8d2b4", .7), label), steel=steel()))
    m.save()


def phone():
    """Field telephone on a post with a rain hood: save point, and the guards' lifeline."""
    m = Model("phone")
    m.box((0, .025, 0), (.34, .05, .3), "post", .01)
    m.box((0, .62, -.07), (.09, 1.2, .07), "post", .008)
    m.box((0, 1.25, .0), (.3, .42, .16), "body", .025)
    for s in (-1, 1):
        m.box((s * .2, 1.3, .0), (.02, .58, .3), "hood", .004)
    m.box((0, 1.6, .0), (.44, .025, .36), "hood", .008, r=rot("x", 8))
    m.cyl((.05, 1.17, .08), (.05, 1.17, .092), .065, "dial", n=14, caps=(False, True))
    m.cyl((.05, 1.17, .092), (.05, 1.17, .1), .026, "body", n=12, caps=(False, True))
    m.box((-.09, 1.42, .1), (.05, .03, .05), "steel", .005)
    m.box((-.09, 1.25, .1), (.05, .03, .05), "steel", .005)
    m.cyl((.09, 1.38, .08), (.09, 1.38, .1), .022, "lamp", n=10, caps=(False, True))
    m.tube([(-.09, 1.08, .1), (-.09, .95, .1), (-.05, .88, .07), (-.02, .95, .02), (0, 1.05, 0)], .009, "rubber", 5)
    m.begin("handset", (-.09, 1.27, .13))
    m.tube([(-.09, 1.42, .135), (-.09, 1.37, .16), (-.09, 1.27, .17), (-.09, 1.17, .16), (-.09, 1.12, .135)],
           [.022, .019, .017, .019, .022], "rubber", 7)
    for y in (1.42, 1.12):
        m.cyl((-.09, y, .115), (-.09, y, .15), .034, "rubber", n=10, bevel=.006, share="ear")

    def dial(c):
        d = c["P"][:, :2] - (.05, 1.17)
        r, a = np.hypot(*d.T), np.arctan2(d[:, 1], d[:, 0])
        k = a / (2 * np.pi) * 12
        hole = np.hypot((k - np.round(k)) * r * 2 * np.pi / 12, r - .046) < .0085
        return dict(color=np.where(hole[:, None], rgb("#dcd6b8"), rgb("#23282a")), rough=.35, height=-.002 * hole)

    m.paint(dict(post=painted("#4c5650", .6), body=painted(MUSTARD, .25), hood=painted(PETROL, .35), dial=dial,
                 steel=steel(), lamp=lamp(), rubber=plain("#1b1c1c", .35)))
    m.save(glow=3)


def container():
    """Steel store, 2.4 m wide, 2.4 m high and 4.8 m long, doors at +Z."""
    m = Model("container", 1024)
    w, h, d = 2.4, 2.4, 4.8
    zig = []                                            # one corrugated side, as a profile along z
    n = 20
    for i in range(n):
        z0 = -d / 2 + .1 + i * (d - .2) / n
        s = (d - .2) / n
        zig += [(z0, 0), (z0 + s * .4, 0), (z0 + s * .5, .045), (z0 + s * .9, .045)]
    zig.append((d / 2 - .1, 0))
    for s in (-1, 1):
        P = np.array([[(s * (w / 2 - .06 + o), y, z) for z, o in zig] for y in (h - .1, .14)])
        V = P.reshape(-1, 3)
        k = len(zig)
        for i in range(k - 1):                          # flat facets
            q = V[[i, i + 1, k + i + 1, k + i]]
            nm = np.cross(q[1] - q[0], q[2] - q[0])
            F = [(0, 1, 2), (0, 2, 3)]
            if nm[0] * s < 0:
                nm, F = -nm, [(0, 2, 1), (0, 3, 2)]
            L = np.linalg.norm(q[1] - q[0])
            m.chart(q, F, [(0, 0), (L, 0), (L, h), (0, h)], "side", np.tile(nm, (4, 1)))
        for z in (-d / 2 + .06, d / 2 - .06):
            m.box((s * (w / 2 - .06), h / 2, z), (.12, h, .12), "frame", .002)
        m.box((s * (w / 2 - .05), .07, 0), (.1, .14, d - .2), "frame", .001)
        m.box((s * (w / 2 - .05), h - .05, 0), (.1, .1, d - .2), "frame", .001)
    m.box((0, h - .05, 0), (w - .1, .06, d - .1), "roof", .001)
    m.box((0, 1.25, -d / 2 + .07), (w - .2, h - .2, .06), "side", .001)
    for z in (-d / 2 + .06, d / 2 - .06):
        for y in (.07, h - .06):
            m.box((0, y, z), (w - .22, .12, .12), "frame", .001)
    for s in (-1, 1):
        m.box((s * .545, 1.24, d / 2 - .06), (1.07, 2.1, .05), "doors", .008)
        for x in (.18, .78):
            m.cyl((s * x, .16, d / 2 - .015), (s * x, h - .14, d / 2 - .015), .018, "steel", n=6, caps=(False, False), share="bar")
        m.box((s * .3, 1.1, d / 2), (.26, .03, .025), "steel", .001)

    def mark(c, o):                                     # Meridian's mark: a river line through a half sun
        x, y = c["P"][:, 0] + .58, c["P"][:, 1] - 1.75
        r = np.hypot(x, y)
        on = ((r < .2) & (y > .02)) | ((np.abs(y + .05 - .02 * np.sin(x * 26)) < .018) & (np.abs(x) < .24)) | \
             ((np.abs(y + .11 - .02 * np.sin(x * 26)) < .012) & (np.abs(x) < .18))
        o["color"] = mix(o["color"], rgb(CREAM), on * .75 * (c["N"][:, 2] > .5))

    base = painted("#7c5a37", .6, seed=8)
    m.paint(dict(side=base, doors=box_with(painted("#85613b", .55, seed=9), mark), frame=painted("#5e4630", .7),
                 roof=painted("#6d5236", .9, dirt=.8), steel=steel()))
    m.save()


def turbine():
    """Generator housing, 5 x 2.6 x 5 m. 'rotor' is the turning shaft cap."""
    m = Model("turbine", 1024)
    m.box((0, .11, 0), (5, .22, 5), "plinth", .03)
    m.lathe([(2.38, .2), (2.38, .42), (2.2, .46)], "flange", 28)
    m.lathe([(2.2, .44), (2.2, 1.5)], "drum", 28)
    m.lathe([(2.2, 1.48), (2.34, 1.52), (2.34, 1.68), (2.24, 1.74)], "flange", 28)
    m.lathe([(2.24, 1.74), (1.7, 1.98), (.95, 2.08)], "top", 28)
    m.lathe([(.95, 2.06), (.95, 2.24), (.86, 2.3), (.5, 2.3)], "flange", 20)
    for i in range(14):
        r = rot("y", i * 360 / 14)
        m.box(r @ (0, .97, 2.24), (.1, 1.04, .16), "rib", .001, skip="yYz", share="rib", r=r)
    for i in range(4):
        r = rot("y", 45 + i * 90)
        m.at(r=r)
        m.tube([(0, 1.0, 2.2), (0, 1.0, 2.52), (0, .6, 2.66), (0, .2, 2.66)], .14, "pipe", 8, caps=False, share="pipe")
        m.at()
    m.box((0, 1.0, 2.34), (.8, .62, .22), "panel", .02)
    for i in range(3):
        m.cyl((-.24 + i * .24, 1.12, 2.45), (-.24 + i * .24, 1.12, 2.47), .085, "dial", n=14, caps=(False, True))
    m.begin("rotor", (0, 2.3, 0))
    m.lathe([(.44, 2.24), (.44, 2.42), (.3, 2.5), (.3, 2.56), (0, 2.6)], "steel", 16)
    for i in range(3):
        r = rot("y", i * 120)
        m.box(r @ (0, 2.46, .33), (.1, .07, .24), "mark", .001, r=r, share="key")

    def dial(c):
        cx = np.round((c["P"][:, 0] + .24) / .24) * .24 - .24
        d = np.stack([c["P"][:, 0] - cx, c["P"][:, 1] - 1.12], 1)
        r, a = np.hypot(*d.T), np.degrees(np.arctan2(d[:, 0], d[:, 1]))
        tick = (np.abs((a / 22.5) % 1 - .5) > .4) & (r > .056) & (r < .07) & (np.abs(a) < 125)
        ang = np.radians(-60 + 70 * np.round(cx / .24))
        along, off = d[:, 0] * np.sin(ang) + d[:, 1] * np.cos(ang), d[:, 0] * np.cos(ang) - d[:, 1] * np.sin(ang)
        ink = tick | ((along > -.01) & (along < .058) & (np.abs(off) < .004)) | (r > .077)
        col = np.where(ink[:, None], rgb("#1d201e"), rgb("#e2dcbf"))
        return dict(color=col, rough=.2, glow=col * .25)

    m.paint(dict(plinth=plain("#7d8276", .8, dirt=.7, bump=.003, freq=14), flange=painted("#4d6a62", .45),
                 drum=painted(GREEN, .35), top=painted("#67826f", .45), rib=painted("#58756a", .4), pipe=painted("#8a6a3a", .5),
                 panel=painted(CREAM, .25), dial=dial, steel=steel(rough=.25, dirt=.2), mark=painted(MUSTARD, .1)), ao_distance=1)
    m.save()


def railing():
    """Two metres of catwalk rail, running along X."""
    m = Model("railing", 256)
    for x in (-.98, 0, .98):
        m.cyl((x, 0, 0), (x, 1.05, 0), .024, "rail", n=8, share="post", caps=(False, True))
        m.box((x, .008, 0), (.1, .016, .1), "rail", .001, share="foot")
    for y in (1.05, .58):
        m.cyl((-1, y, 0), (1, y, 0), .024 if y > 1 else .018, "rail", n=8, share=f"r{y}", caps=(False, False))
    m.box((0, .07, 0), (2, .12, .008), "toe", .001)
    m.paint(dict(rail=painted(MUSTARD, .35), toe=painted("#59665f", .5)))
    m.save()


def pipe():
    """Two metres of water main along X, with flanges and feet, for building runs."""
    m = Model("pipe")
    m.cyl((-.95, .42, 0), (.95, .42, 0), .25, "pipe", n=18, caps=(False, False))
    for s in (-1, 1):
        m.cyl((s * .93, .42, 0), (s, .42, 0), .32, "flange", n=18, bevel=.01, share="fl")
        m.box((s * .6, .1, 0), (.12, .2, .42), "foot", .01, share="ft")
        for i in range(8):
            a = (i + .5) * np.pi / 4
            p = np.array((0, .42 + .285 * np.sin(a), .285 * np.cos(a)))
            m.cyl(p + (s * .905, 0, 0), p + (s * .93, 0, 0), .022, "steel", n=6, caps=(s > 0, s < 0), share=f"b{s}")
    m.paint(dict(pipe=painted("#6d8373", .5), flange=painted("#5a7063", .6), foot=plain("#7d8276", .85, bump=.003, freq=14), steel=steel()))
    m.save()


def dam_wall():
    """4 x 3 m dam wall bay with a buttress and a weeping drain. Butts against its neighbours along X."""
    m = Model("dam_wall", 1024)
    m.box((0, 1.5, -.1), (4, 3, .4), "wall", .002)
    m.box((0, 2.88, .14), (4, .24, .12), "wall", .015)
    for s in (-1, 1):
        m.at((s * 1.55, 0, .1), rot("y", -90))
        m.prism([(0, 0), (.5, 0), (.22, 2.76), (0, 2.76)], .42, "wall")
        m.at()
    m.cyl((0, .62, .08), (0, .62, .2), .17, "iron", n=16, bevel=.015, caps=(False, False))
    m.cyl((0, .62, .1), (0, .62, .12), .15, "dark", n=16, caps=(False, True))

    def wall(c):
        P = c["P"]
        n, big = fbm(P, 24, 4, 3), fbm(P, 1.4, 3, 7)
        i = np.floor(P[:, 1] / .25)
        tone = (np.sin(i * 12.9 + np.round(P[:, 2]) * 3) * 43758.5) % 1
        gap = np.abs((P[:, 1] + .125) % .25 - .125)
        joint = smooth(.007, .002, gap) * (np.abs(c["N"][:, 1]) < .5)
        col = mix(rgb("#70756a"), rgb("#a3a595"), .35 * n + .4 * big + .25 * tone)
        run = smooth(.5, .75, fbm(P, 12, 3, 5, (1, .05, 1))) * smooth(-1, 2.8, P[:, 1])
        col = mix(col, rgb("#474d35"), run * .75)
        weep = smooth(.16, .05, np.abs(P[:, 0]) + .05 * (n - .5)) * (P[:, 1] < .6)
        col = mix(mix(col, rgb("#c9c6b2"), smooth(.3, .15, np.abs(P[:, 0])) * (P[:, 1] < .6) * .5 * n), rgb("#31392a"), weep * .8)
        col = mix(col, rgb("#3a4526"), smooth(.55, 0, P[:, 1]) * smooth(.4, .6, big + .25 * n))
        return dict(color=mix(col, rgb("#3b3d35"), joint * .6), rough=.8 - .3 * run - .5 * weep, height=.004 * n + .003 * tone - .008 * joint)

    m.paint(dict(wall=wall, iron=painted("#5a4632", .8), dark=plain("#0b0d0b", .3)), ao_distance=.8)
    m.save()


# -------------------------------------------------------------------- things to carry

def keycard():
    """Meridian pass: twice life size (17 x 11 cm) so that it reads from a high camera."""
    m = Model("keycard", 512)
    m.box((0, .055, 0), (.17, .11, .006), "card", .001)
    m.box((0, .117, 0), (.045, .016, .01), "steel", .001)

    def card(c):
        x, y = c["P"][:, 0], c["P"][:, 1] - .055
        front = c["N"][:, 2] > .5
        col = np.tile(rgb("#b9cfb4"), (len(x), 1)) * (.92 + .12 * fbm(c["P"], 90, 3, 1))[:, None]
        put = lambda k, h, a=1: np.where((k & (np.abs(c["N"][:, 2]) > .5))[:, None], mix(col, rgb(h), np.full(len(x), a)), col)
        col = put(np.abs(y - .035) < .012, MUSTARD)
        if front.any():
            col = np.where(front[:, None], put((np.abs(x + .05) < .024) & (np.abs(y + .012) < .028), "#2f4a52"), col)
            col = np.where(front[:, None], put((np.hypot(x + .05, y + .005) < .011) | ((np.abs(x + .05) < .017) & (np.abs(y + .03) < .008)), "#d9b48c"), col)
            for i in range(3):
                col = np.where(front[:, None], put((np.abs(y - .005 + i * .012) < .002) & (x > -.015) & (x < .06 - i * .012), "#3b4a44"), col)
        punch = (np.abs((x / .016) % 1 - .5) < .2) & (np.abs(y + .043) < .005) & ((np.sin(np.floor(x / .016) * 7.7) * 99) % 1 > .35)
        col = put(punch, "#1b211f")
        return dict(color=col, rough=.35, glow=col * .12)

    m.paint(dict(card=card, steel=steel()))
    m.save()


def pistol():
    """Orlo P4, an invented service pistol: high bore, slotted shroud, slab timber grip. Grip centre is (0, 0.045, -0.055)."""
    m = Model("pistol")
    lean = rot("x", 14)
    m.box((0, .047, -.056), (.025, .1, .044), "frame", .005, r=lean)
    for s in (-1, 1):
        m.box((s * .0135, .05, -.0555), (.007, .072, .034), "grip", .0061, r=lean)
    m.box((0, .004, -.068), (.029, .01, .05), "steel", .004, r=lean)         # magazine floor
    m.box((0, .101, .005), (.026, .022, .145), "frame", .005)
    m.box((0, .124, -.005), (.03, .028, .17), "slide", .006)
    m.cyl((0, .126, .07), (0, .126, .122), .0135, "slide", n=12, bevel=.002)   # barrel shroud
    m.cyl((0, .126, .1221), (0, .126, .1225), .006, "bore", n=10, caps=(False, True))
    m.box((0, .14, .108), (.004, .01, .012), "steel", .001)
    m.box((0, .141, -.08), (.018, .008, .01), "steel", .001)
    m.tube([(0, .09, .03), (0, .068, .026), (0, .062, .0), (0, .07, -.026)], [(.005, .002)] * 4, "frame", 6, up=(1, 0, 0))
    m.tube([(0, .09, -.006), (0, .078, -.002), (0, .07, .004)], .003, "steel", 5)
    m.tube([(0, .125, -.088), (0, .138, -.1), (0, .146, -.101)], .004, "steel", 5)   # long spur hammer
    a = np.linspace(0, 2 * np.pi, 9)
    m.tube([(0, .004 + .008 * np.cos(t) - .004, -.096 + .008 * np.sin(t)) for t in a], .0016, "steel", 4, caps=False)
    for c in m.charts:                                                          # stand it on y = 0
        c["V"][:, 1] = np.maximum(c["V"][:, 1], 0)

    def slots(c, o):
        z, y = c["P"][:, 2], c["P"][:, 1]
        side = np.abs(c["N"][:, 0]) > .5
        serr = (z < -.045) & (np.abs((z / .006) % 1 - .5) < .22) & side
        port = (c["N"][:, 0] < -.5) & (np.abs(z - .01) < .018) & (np.abs(y - .131) < .006)
        slot = (z > .078) & (np.abs((z / .014) % 1 - .5) < .25) & (np.abs(y - .126) < .005)
        o["color"] = mix(o["color"], rgb("#0c0d0d"), np.maximum(np.maximum(serr * .6, port), slot))
        o["height"] = o["height"] - .0012 * (serr | port | slot)

    metal = steel("#42484b", .34, .15)
    m.paint(dict(frame=steel("#4d5350", .42, .15), slide=box_with(metal, slots), steel=steel("#7b7f7d", .3, .1),
                 grip=box_with(wood("#7a4a2a", 1), lambda c, o: o.update(rough=np.full(len(c["P"]), .4))), bore=plain("#050505")))
    m.save()


def ammo():
    """Small tin of pistol rounds, lid off."""
    m = Model("ammo", 256)
    m.box((0, .035, 0), (.16, .07, .11), "tin", .006, skip="Y")
    m.box((0, .066, 0), (.15, .002, .1), "card", .001)
    for i in range(5):
        for j in range(3):
            x, z = -.056 + i * .028, -.03 + j * .03
            m.cyl((x, .066, z), (x, .08, z), .009, "brass", n=7, caps=(False, False), share="case")
            m.tube([(x, .08, z), (x, .09, z), (x, .095, z)], [.0075, .005, .001], "lead", 6, caps=False, share="tip")

    def label(c, o):
        x, y = c["P"][:, 0], c["P"][:, 1] - .035
        band = (np.abs(y) < .016) & (np.abs(c["N"][:, 1]) < .5)
        bars = (np.abs(y) < .007) & (np.abs((x / .02) % 1 - .5) < .3) & (np.abs(x) < .05)
        o["color"] = mix(mix(o["color"], rgb(CREAM), band * .85), rgb("#26302f"), bars * .85)

    m.paint(dict(tin=box_with(painted(PETROL, .3), label), card=plain("#9b8a62", .9), brass=steel("#b98a3e", .3, .1), lead=steel("#8d6a52", .4, .1)))
    m.save()


# ---------------------------------------------------------------- camp and riverbank

def crate():
    """1 x 1.1 x 1 m timber crate."""
    m = Model("crate")
    m.box((0, .55, 0), (.92, 1.02, .92), "side", .001)
    for x in (-1, 1):
        for z in (-1, 1):
            m.box((x * .46, .55, z * .46), (.08, 1.1, .08), "post", .008)
    for i in range(4):
        r = rot("y", 90 * i)
        for y in (.08, 1.02):
            m.box(r @ (0, y, .475), (.84, .13, .04), "rail", .001, r=r, skip="z")
        m.box(r @ (0, .55, .47), (1.07, .11, .03), "rail", .001, r=r @ rot("z", 42), skip="z")
    for i in range(5):
        m.box((-.344 + i * .172, 1.075, 0), (.164, .045, .86), "lid", .001)
    for z in (-.4, .4):
        m.box((0, .012, z), (.84, .024, .1), "rail", .001)

    def boards(c, o):
        y = c["P"][:, 1]
        gap = smooth(.006, .002, np.abs((y + .085) % .17 - .085)) * (np.abs(c["N"][:, 1]) < .5)
        o["color"] = mix(o["color"], rgb("#14120c"), gap * .9)
        o["height"] = o["height"] - .01 * gap

    w = wood("#7a5f3e", 0)
    m.paint(dict(side=box_with(wood("#6b5236", 0), boards), post=wood("#5f4931", 1), rail=w, lid=wood("#75593a", 2)))
    m.save()


def canoe():
    """Ruy's river canoe, 4.6 m long, pointing along Z."""
    m = Model("canoe", 1024)
    z = np.linspace(-2.3, 2.3, 13)
    k = np.abs(z) / 2.3
    half, sheer, keel = .44 * (1 - k ** 2.6) + .012, .42 + .24 * k ** 3, .0 + .2 * k ** 5
    a = np.linspace(-np.pi / 2, np.pi / 2, 9)

    def hull(inset):
        return np.array([[(np.sin(t) * max(w - inset, .004) * (1 - .12 * np.cos(t) ** 2),
                           b + inset + (h - b - inset) * (1 - np.cos(t) ** .8 if abs(t) < 1.57 else 1), zz * (1 - inset * .4)) for t in a]
                         for w, h, b, zz in zip(half, sheer, keel, z)])
    outer, inner = hull(0), hull(.035)
    m.grid(outer, "hull", closed=False, flip=False)
    m.grid(inner, "inside", closed=False, flip=True)
    for s in (0, -1):
        m.tube(outer[:, s] + (0, .005, 0), [(.022, .018)] * 13, "gunwale", 4)
    for zz, w in ((-1.15, .68), (.95, .74)):
        m.box((0, .33, zz), (w, .03, .22), "seat", .006)
    m.box((0, .395, 0), (.86, .03, .05), "gunwale", .006)
    m.tube([(.2, .28, -.9), (.22, .36, .2), (.24, .4, .9)], .016, "gunwale", 6)
    m.tube([(.24, .4, .86), (.245, .41, 1.0), (.25, .43, 1.35)], [(.02, .014), (.085, .012), (.07, .008)], "seat", 8)
    m.box((-.05, .2, .35), (.42, .24, .5), "bag", .05)
    fl = lambda c, o: o.update(color=mix(o["color"], rgb("#3f6d68"), smooth(.3, .33, c["P"][:, 1] + .02 * fbm(c["P"], 6, 2, 5)) * .8))
    m.paint(dict(hull=box_with(wood("#7b5636", 2), fl), inside=wood("#6a4c31", 2), gunwale=wood("#8a6540", 2), seat=wood("#94714a", 0),
                 bag=plain("#5d6344", .8, bump=.004, freq=14)))
    up = sum(c["N"][:, 1].sum() for c in m.charts if c["mat"] == "inside")
    assert up > 0, "the inside of the hull faces down"
    m.save()


def gauge():
    """River gauge: a marked staff on a timber post with its recorder box. 1.9 m high."""
    m = Model("gauge")
    m.box((0, .9, -.05), (.12, 1.8, .1), "post", .008)
    m.box((0, .85, .006), (.16, 1.6, .012), "plate", .001)
    m.box((0, 1.72, .03), (.26, .3, .2), "case", .015)
    m.box((0, 1.89, .03), (.32, .025, .27), "hood", .006)
    m.cyl((.05, 1.74, .13), (.05, 1.74, .14), .045, "glass", n=12, caps=(False, True))
    m.tube([(-.08, 1.6, 0), (-.09, 1.3, .02), (-.085, .7, .03), (-.1, .2, .02)], .008, "rubber", 5)

    def plate(c):
        x, y = c["P"][:, 0], c["P"][:, 1]
        col = np.tile(rgb("#d9d6bf"), (len(x), 1))
        k = np.floor(y / .05).astype(int)
        half = np.floor(y / .5).astype(int) % 2 == 0
        e = (k % 2 == 0) & (x > np.where(k % 4 == 0, -.02, .02)) & (x < .072)
        big = (np.abs(y % .5 - .03) < .03) & (x < -.02) & (x > -.066)
        col = np.where((e | big)[:, None], np.where(half[:, None], rgb("#1f2a2c"), rgb("#a06a1c")), col)
        g = grime(c, 3, .9) + smooth(.9, .2, y) * .35
        return dict(color=mix(col, rgb("#4a4a2c"), np.clip(g, 0, .85)), rough=.4 + .3 * g)

    m.paint(dict(post=wood("#5f5138", 1), plate=plate, case=painted(MUSTARD, .3), hood=painted(PETROL, .4),
                 glass=plain("#1d2b2c", .1), rubber=RUBBER))
    m.save()


def rock():
    """River boulder, about 1.5 m across."""
    m = Model("rock")
    t, p = np.meshgrid(np.linspace(0, np.pi, 11), np.arange(18) / 18 * 2 * np.pi, indexing="ij")
    d = np.stack([np.sin(t) * np.cos(p), np.cos(t), np.sin(t) * np.sin(p)], -1)
    r = .62 + .45 * fbm(d, 1.5, 3, 4)
    for n in ((.6, .5, .3), (-.7, .3, .5), (.1, .9, -.2), (.2, .3, -.9), (-.5, .7, -.4)):
        r = np.minimum(r, .74 / np.maximum(d @ normalize(np.array(n)), .05))    # planed faces
    V = d * r[..., None] * (.92, .72, .8)
    V[..., 1] = np.maximum(V[..., 1] + .33, 0)
    m.grid(V, "rock")

    def stone(c):
        n, b = fbm(c["P"], 9, 5, 2), fbm(c["P"], 2.5, 3, 8)
        col = mix(rgb("#3f423b"), rgb("#7f8175"), n)
        moss = smooth(.15, .7, c["N"][:, 1] + .9 * (b - .5)) * smooth(.3, .6, b)
        return dict(color=mix(col, mix(rgb("#36451d"), rgb("#62762f"), fbm(c["P"], 50, 3, 3)), moss * .9),
                    rough=.5 + .35 * moss, height=.02 * n + .006 * moss * fbm(c["P"], 70, 2, 5))
    m.paint(dict(rock=stone))
    m.save()


# -------------------------------------------------------------------------- foliage

def blade(m, root, yaw, length, width, rise, droop, mat, share, rows=7, fold=.18, twist=0):
    """Leaf strip: leaves root at angle rise (degrees above level) and bends down by droop along its length."""
    a = np.radians(rise - droop * np.linspace(0, 1, rows) ** 1.3)
    step = length / (rows - 1)
    fwd = np.concatenate([[0], np.cumsum(np.cos(a[:-1]) * step)])
    up = np.concatenate([[0], np.cumsum(np.sin(a[:-1]) * step)])
    y = np.radians(yaw)
    f, s = np.array([np.sin(y), 0, np.cos(y)]), np.array([np.cos(y), 0, -np.sin(y)])
    P = []
    for i in range(rows):
        c = np.array(root) + f * fwd[i] + np.array([0, up[i], 0])
        nrm = np.array([0, np.cos(a[i]), 0]) - f * np.sin(a[i])
        tw = np.radians(twist) * i / rows
        sd = s * np.cos(tw) + nrm * np.sin(tw)
        P.append([c - sd * width / 2 + nrm * fold * width, c, c + sd * width / 2 + nrm * fold * width])
    m.grid(np.array(P), mat, closed=False, flip="up", share=share)


def leafuv(c):
    """-1..1 across and 0..1 along a blade."""
    return c["uv"][:, 0] / c["wh"][:, 0] * 2 - 1, c["uv"][:, 1] / c["wh"][:, 1]


def frond(dark, light, count, slope, tipw=.25, fill=.42, seed=0):
    def f(c):
        u, v = leafuv(c)
        au = np.abs(u)
        reach = np.clip(np.sin(np.pi * np.clip(v, 0, 1) ** .62) ** .7, 0, 1) * (1 - tipw * v)
        k = v * count - au * slope + (u > 0) * .5
        j = np.abs(k % 1 - .5)
        r = np.clip(au / np.maximum(reach, .01), 0, 1)
        leaflet = (j < fill * np.sqrt(np.clip(1 - r ** 2.2, 0, 1)) + .02) & (au < reach)
        rib = au < .035 * (1.2 - v)
        idt = (np.sin(np.floor(k) * 12.9 + (u > 0) * 4 + seed) * 43758.5) % 1
        col = mix(rgb(dark), rgb(light), .2 + .35 * r + .35 * idt + .15 * v)
        col = mix(col, rgb("#8f8a3c"), smooth(.85, 1, r) * .4)
        col = mix(col, rgb(light) * 1.15, rib * .6)
        col *= (1 - .3 * smooth(.1, .0, np.abs(j)))[:, None]
        return dict(color=col, rough=.42, alpha=(leaflet | rib) * 1.0, height=-.02 * j + .006 * rib)
    return f


def fern():
    """Waist-high fern clump for hiding in: about 1.9 m across and 0.9 m high."""
    m = Model("fern")
    rng = np.random.default_rng(3)
    for i in range(25):
        inner = i >= 12
        m_len = rng.uniform(.85, .98) if inner else rng.uniform(1.0, 1.15)
        blade(m, (.1 * np.sin(i * 2.1), 0, .1 * np.cos(i * 2.1)), i * 137.5 + rng.uniform(-9, 9), m_len, .36, rng.uniform(68, 82) if inner else rng.uniform(46, 62),
              rng.uniform(70, 95), "leaf", f"f{i % 2}", 8, .16, rng.uniform(-30, 30))
    m.paint(dict(leaf=frond("#1b3616", "#527a30", 26, 2.6)), ao_samples=0)
    shade(m)
    m.save(double=True)


def shade(m):
    """Foliage: point the normals up and outwards, for soft even light."""
    for c in m.charts:
        if c["mat"] in ("leaf", "leaf2"):
            out = c["V"] * (1, 0, 1)
            c["N"] = normalize(c["N"] * .6 + normalize(out + 1e-6) * .35 + (0, .6, 0))


def palm():
    """Tall river palm, about 6 m high."""
    m = Model("palm", 1024)
    t = np.linspace(0, 1, 9)
    path = np.stack([.55 * t ** 2, 4.7 * t, .15 * np.sin(t * 3)], 1)
    m.tube(path, .1 + .1 * (1 - t) ** 3 + .02, "bark", 9, caps=False)
    top = path[-1]
    rng = np.random.default_rng(8)
    for i in range(14):
        old = i < 6
        m.density = .8
        blade(m, top + (0, .05 - .1 * old, 0), i * 137.5, rng.uniform(2.3, 2.7), .95, rng.uniform(8, 25) if old else rng.uniform(35, 66),
              rng.uniform(75, 95) if old else rng.uniform(80, 110), "leaf", f"p{i % 2}", 8, .2, rng.uniform(-25, 25))
    m.density = 1
    for i in range(5):
        r = rot("y", i * 72)
        m.tube([top + r @ (.05, -.05, 0), top + r @ (.17, -.13, 0), top + r @ (.19, -.24, 0)], [.03, .075, .03], "fruit", 6, share="fruit")

    def bark(c):
        y = c["P"][:, 1]
        n = fbm(c["P"], 14, 4, 2, (1, .4, 1))
        ring = smooth(.35, .5, np.abs((y / .16 + .3 * (n - .5)) % 1 - .5))
        col = mix(mix(rgb("#4d4030"), rgb("#8b7a5e"), n), rgb("#2b241a"), ring * .7)
        col = mix(col, rgb("#4a5a2a"), smooth(1.8, 0, y) * smooth(.4, .6, fbm(c["P"], 4, 3, 5)) * .8)
        return dict(color=col, rough=.8, height=.012 * n - .012 * ring)

    m.paint(dict(bark=bark, leaf=frond("#1b3619", "#5f8038", 34, 5.5, .2, .4, 2), fruit=plain("#8a5f27", .5)), ao_samples=0)
    shade(m)
    m.save(double=True)


def broadleaf():
    """Big glossy understorey plant, about 1.5 m high."""
    m = Model("broadleaf")
    rng = np.random.default_rng(5)
    for i in range(11):
        yaw, rise = i * 137.5, rng.uniform(52, 82) - (i < 4) * 14
        L = rng.uniform(.5, .95)
        y, a = np.radians(yaw), np.radians(rise)
        f = np.array([np.sin(y) * np.cos(a), np.sin(a), np.cos(y) * np.cos(a)])
        tip = f * L
        m.tube([(0, 0, 0), tip * .5 + (0, .03, 0), tip], [.018, .013, .01], "stem", 5, caps=False, share=f"s")
        blade(m, tip, yaw, rng.uniform(.68, .82), .5, rng.uniform(8, 35), rng.uniform(60, 95), "leaf", f"b{i % 3}", 7, .12, rng.uniform(-20, 20))

    def leaf(c):
        u, v = leafuv(c)
        au = np.abs(u)
        reach = np.sin(np.pi * np.clip(v, 0, 1) ** .55) ** .75 * .96
        k = v * 9 - au * 2.6
        vein = smooth(.1, .02, np.abs(k % 1 - .5))
        notch = (np.abs(k % 1) < .12 * smooth(.45, 1, au / np.maximum(reach, .01))) & (v > .2)   # torn edge between veins
        rib = smooth(.05, .02, au)
        n = fbm(c["P"], 7, 3, 2)
        col = mix(rgb("#173a22"), rgb("#3f7340"), .25 + .5 * n + .2 * v)
        col = mix(col, rgb("#9fb76a"), np.maximum(vein * .35, rib * .75))
        return dict(color=col, rough=.28 + .2 * n, alpha=((au < reach) & ~notch) * 1.0, height=-.01 * np.abs(k % 1 - .5) - .003 * vein)

    m.paint(dict(leaf=leaf, stem=plain("#4d6a34", .5)), ao_samples=0)
    shade(m)
    m.save(double=True)


ALL = [door, camera, locker, phone, container, turbine, railing, pipe, dam_wall, keycard, pistol, ammo,
       crate, canoe, gauge, rock, fern, palm, broadleaf]

if __name__ == "__main__":
    for f in [globals()[n] for n in sys.argv[1:]] or ALL:
        f()
