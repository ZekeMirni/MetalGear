"""Tamsin, the guard and Brandt: original low-poly people with a skeleton and clips.

    python3 tools/make_characters.py [tamsin guard brandt]

Rest pose: arms 45 degrees down, every bone unrotated. Clips are built here from foot
paths and inverse kinematics, so that planted feet move at exactly the walking speed.
"""
import sys

import numpy as np

from artkit import (Model, fbm, grime, lamp, mix, normalize, painted, plain, quat, rgb, rot, smooth, steel)

D = np.sqrt(.5)
FPS = 30


# ------------------------------------------------------------------------- skeleton

def skeleton(S, cape=False):
    b = {"hips": (None, (0, .93, 0)), "spine": ("hips", (0, 1.05, -.005)), "chest": ("spine", (0, 1.22, -.01)),
         "neck": ("chest", (0, 1.44, -.015)), "head": ("neck", (0, 1.52, 0))}
    for s, k in ((1, "l"), (-1, "r")):
        b |= {f"shoulder_{k}": ("chest", (s * .04, 1.38, -.01)), f"arm_{k}": (f"shoulder_{k}", (s * .17, 1.385, -.01)),
              f"forearm_{k}": (f"arm_{k}", (s * (.17 + .27 * D), 1.385 - .27 * D, -.01)),
              f"hand_{k}": (f"forearm_{k}", (s * (.17 + .51 * D), 1.385 - .51 * D, -.01))}
    for s, k in ((1, "l"), (-1, "r")):
        b |= {f"thigh_{k}": ("hips", (s * .092, .90, 0)), f"shin_{k}": (f"thigh_{k}", (s * .096, .49, .008)),
              f"foot_{k}": (f"shin_{k}", (s * .1, .09, -.02)), f"toe_{k}": (f"foot_{k}", (s * .1, .03, .09))}
    if cape:
        b |= {"cape_f": ("chest", (0, 1.24, .1)), "cape_b": ("chest", (0, 1.24, -.12)),
              "cape_l": ("chest", (.15, 1.4, -.01)), "cape_r": ("chest", (-.15, 1.4, -.01))}
    return {n: (p, np.array(v, float) * S) for n, (p, v) in b.items()}


def chain(bones, names, blend):
    """Weights along a limb: each joint blends over +-blend metres, measured along the limb."""
    J = [bones[n][1] for n in names]

    def f(V):
        out, rest = {}, np.ones(len(V))
        for i in range(len(names) - 1, 0, -1):
            ax = normalize(normalize(J[i] - J[i - 1]) + (normalize(J[i + 1] - J[i]) if i + 1 < len(J) else 0))
            t = smooth(-blend, blend, (V - J[i]) @ ax)
            out[names[i]], rest = rest * t, rest * (1 - t)
        out[names[0]] = rest
        return out
    return f


def only(bone):
    return lambda V: {bone: np.ones(len(V))}


# ------------------------------------------------------------------------------ body

class Person:
    def __init__(self, name, height, cape=False, size=1024):
        self.S = height / 1.73
        self.bones = skeleton(self.S, cape)
        self.m = Model(name, size)
        self.P = {}

    def s(self, *a):
        return np.array(a, float) * self.S

    def ring(self, y, rx, rz, z=0.0, n=14, power=2.3):
        a = -np.pi / 2 + np.arange(n) / n * 2 * np.pi       # the seam runs down the back
        e = 2 / power
        c, s = np.cos(a), np.sin(a)
        return np.stack([np.sign(c) * abs(c) ** e * rx, np.full(n, y), np.sign(s) * abs(s) ** e * rz + z], 1) * self.S

    def body(self, rows, mat, weight, n=14, cap=False):
        R = [self.ring(*r, n=n) if len(r) == 4 else self.ring(r[0], r[1], r[2], n=n) for r in rows]
        if cap:
            R = [np.repeat(R[0].mean(0)[None], n, 0), *R, np.repeat(R[-1].mean(0)[None], n, 0)]
        self.m.weight = weight
        self.m.grid(np.array(R), mat)

    def torso_w(self):
        return chain(self.bones, ["hips", "spine", "chest", "neck", "head"], .055 * self.S)

    def shoulders_w(self):
        """Torso weights that hand over to the arms beyond the shoulder."""
        base, S = self.torso_w(), self.S

        def f(V):
            w = base(V)
            for s, k in ((1, "l"), (-1, "r")):
                t = smooth(.11, .21, V[:, 0] * s / S) * smooth(1.2, 1.3, V[:, 1] / S)
                w = {b: x * (1 - t) for b, x in w.items()}
                w[f"arm_{k}"] = t
            return w
        return f

    def legs(self, mat, rows, boots="boot", boot_top=.36, n=10, fat=1.0):
        m, S = self.m, self.S
        for s, k in ((1, "l"), (-1, "r")):
            w = chain(self.bones, [f"thigh_{k}", f"shin_{k}", f"foot_{k}"], .05 * S)
            hips = lambda V, w=w: (lambda t, d: {**{b: x * (1 - t) for b, x in d.items()}, "hips": t})(smooth(.84, .95, V[:, 1] / S), w(V))
            m.weight = hips
            J = [self.bones[f"{b}_{k}"][1] / S for b in ("thigh", "shin", "foot")]
            path, rad = [], []
            for y, rx, rz in rows:
                c = np.array([np.interp(y, [J[2][1], J[1][1], J[0][1]], [J[2][i], J[1][i], J[0][i]]) for i in range(3)])
                c[1] = y
                path.append(c * S)
                rad.append((rx * S, rz * S))
            m.tube(path, rad, mat, n, caps=False, up=(0, 0, 1))
            m.weight = w
            x = s * .1
            m.tube([self.s(x * .97, boot_top, -.008), self.s(x * .97, boot_top - .02, -.01),
                   self.s(x, .22, -.014), self.s(x, .1, -.016), self.s(x, .05, -.01)],
                   [(.07 * S * fat, .073 * S * fat), (.072 * S * fat, .075 * S * fat), (.058 * S, .064 * S), (.047 * S, .056 * S), (.046 * S, .06 * S)], boots, n, caps=False, up=(0, 0, 1))
            t = self.bones[f"toe_{k}"][1][2] / S
            m.weight = lambda V, k=k, t=t: (lambda a: {f"toe_{k}": a, f"foot_{k}": 1 - a})(smooth(t - .02, t + .02, V[:, 2] / S))
            foot = []
            for z, w_, top in ((-.082, .018, .05), (-.078, .034, .085), (-.04, .041, .1), (.02, .041, .105), (.07, .046, .083),
                               (.11, .048, .064), (.15, .045, .056), (.17, .036, .047), (.18, .018, .036)):
                a = np.arange(10) / 10 * 2 * np.pi
                c, q = np.cos(a), np.sin(a)
                foot.append(np.stack([x + s * .004 * (z > 0) + np.sign(c) * abs(c) ** .75 * w_,
                                      np.where(q > 0, .03 + (top - .03) * abs(q) ** .9, .03 - .03 * abs(q) ** .35), np.full(10, z)], 1) * S)
            foot = [np.repeat(foot[0].mean(0)[None], 10, 0), *foot, np.repeat(foot[-1].mean(0)[None], 10, 0)]
            m.grid(np.array(foot), boots)

    def arms(self, mat, rows, glove="glove", cuff=None, n=9):
        """rows: (distance along the arm, radius)."""
        m, S = self.m, self.S
        for s, k in ((1, "l"), (-1, "r")):
            d, o = np.array((s * D, -D, 0)), np.array((s * .17, 1.385, -.01))
            palm = np.array((-s * D, -D, 0))
            w0 = chain(self.bones, [f"arm_{k}", f"forearm_{k}", f"hand_{k}"], .035 * S)

            m.weight = w0
            m.tube([(o + d * t) * S for t, r in rows], [r * S for t, r in rows], mat, n, caps=False, up=(0, 0, 1))
            if cuff:
                m.tube([(o + d * t) * S for t in (.452, .5)], [.049 * S, .047 * S], cuff, n, up=(0, 0, 1))
            m.weight = only(f"hand_{k}")
            z = np.array((0, 0, 1.0))
            at = lambda a, b, c: (o + d * (.51 + a) + palm * b + z * c) * S
            m.tube([at(-.035, 0, 0), at(.0, 0, 0), at(.03, .002, 0), at(.075, .004, .0), at(.092, .006, 0)],
                   [(.026 * S, .024 * S), (.029 * S, .021 * S), (.038 * S, .019 * S), (.041 * S, .017 * S), (.036 * S, .012 * S)], glove, 8, up=palm)
            for i, zz in enumerate((.03, .01, -.01, -.029)):
                L = (.95, 1.05, 1.0, .82)[i]
                m.tube([at(.08, .004, zz), at(.08 + .034 * L, .012, zz), at(.08 + .055 * L, .034, zz * .95), at(.08 + .05 * L, .055, zz * .9)],
                       [.0105 * S, .0105 * S, .0098 * S, .007 * S], glove, 5, up=z, share=f"finger{i}{k}")
            m.tube([at(.01, .006, .028), at(.035, .018, .048), at(.06, .03, .052), at(.075, .038, .05)],
                   [.013 * S, .0125 * S, .011 * S, .007 * S], glove, 5, up=palm)

    # ---- head. Local coordinates put the eyes near y = 0.008 and the chin at y = -0.115.

    def skull(self, grow=0.0, rows=21, cols=24, jaw=1.0, nose=1.0, hair=None):
        a = np.arange(cols) / cols * 2 * np.pi - np.pi
        a = a - .38 * np.sin(a)                              # crowd the columns towards the face
        t = np.linspace(0, np.pi, rows)
        T, A = np.meshgrid(t, a, indexing="ij")
        d = np.stack([np.sin(T) * np.sin(A), np.cos(T), np.sin(T) * np.cos(A)], -1)
        x, y, z = d[..., 0] * .078, d[..., 1] * .118, d[..., 2] * .098
        low = np.clip(-y / .118, 0, 1)
        front = smooth(-.01, .05, z)
        x = x * (1 - (.34 / jaw) * low ** 1.7)
        z = np.where(z < 0, z * (1 - .42 * low), z * (1 - .05 * low) + .006 * low)
        x = x * (1 + .05 * smooth(-.05, -.09, z))
        if hair is None:
            g = lambda cx, cy, sx, sy: np.exp(-((np.abs(x) - cx) / sx) ** 2 - ((y - cy) / sy) ** 2) * front
            z = z + nose * (.016 * g(0, -.012, .0105, .022) + .012 * g(0, -.03, .012, .010)) + .005 * g(.02, .027, .03, .009)
            z = z - .0085 * g(.031, .008, .016, .011) + .005 * g(.045, -.02, .018, .016)
            z = z + .005 * g(0, -.06, .02, .008) - .002 * g(0, -.075, .02, .006) + .006 * g(0, -.1, .02, .014)
            r = 1 + grow
        else:
            r = hair(x, y, z)
        return np.stack([x * r, y * r, z * r], -1)

    def head(self, mat="skin", **kw):
        m, S = self.m, self.S
        self.C = np.array((0, 1.617, .012))
        m.weight = only("head")
        m.density = 2.1
        m.grid((self.skull(**kw) + self.C) * S, mat)
        m.density = 1.2
        for s in (-1, 1):
            m.tube([(self.C + p) * S for p in ((s * .07, .002, -.004), (s * .083, .004, -.01), (s * .086, .002, -.013))],
                   [(.012 * S, .022 * S), (.015 * S, .027 * S), (.008 * S, .018 * S)], mat, 7, up=(0, 0, 1))
        m.density = 1
        m.weight = chain(self.bones, ["chest", "neck", "head"], .03 * S)
        m.tube([self.s(0, 1.41, -.02), self.s(0, 1.47, -.014), self.s(0, 1.53, -.002), self.s(0, 1.56, .0)],
               [(.062 * S, .06 * S), (.051 * S, .052 * S), (.05 * S, .053 * S), (.05 * S, .055 * S)], mat, 10, caps=False, up=(0, 0, 1))

    def hair(self, f, mat="hair"):
        self.m.weight = only("head")
        self.m.grid((self.skull(hair=f, rows=13, cols=18) + self.C) * self.S, mat)

    def face(self, skin, lips, brow, iris="#4a3522", age=.3, stubble=0.0):
        S, C = self.S, self.C
        skin = rgb(skin)

        def f(c):
            p = c["P"] / S - C
            x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
            fr = (z > .03) & (c["N"][:, 2] > .05)
            n, pore = fbm(c["P"], 22, 3, 2), fbm(c["P"], 260, 2, 3)
            col = skin * (.88 + .18 * n + .08 * pore)[:, None]
            soft = lambda cx, cy, sx, sy: np.exp(-((x - cx) / sx) ** 2 - ((y - cy) / sy) ** 2) * fr
            col = mix(col, skin * (1.0, .72, .62), .5 * (soft(.042, -.025, .02, .016) + soft(0, -.03, .014, .012)))
            col = mix(col, skin * .55, .6 * soft(.031, .01, .019, .013) + .5 * soft(0, -.044, .012, .004))
            h = .0002 * pore
            for cy, cx, w in ((.05, 0, .045), (.062, 0, .04), (-.034, .034, .004)):         # lines of age
                line = np.exp(-((y - cy - .004 * np.cos(x * 60)) / .0016) ** 2 - ((x - cx) / w) ** 2) * fr * age if cx == 0 else \
                    np.exp(-((x - .022 - (-.026 - y) * .42) / .0022) ** 2 - ((y + .045) / .018) ** 2) * fr * age
                col, h = mix(col, skin * .55, .55 * line), h - .0012 * line
            if stubble:
                k = smooth(-.02, -.05, y) * fr * stubble * (.6 + .4 * pore)
                col = mix(col, rgb("#39332d"), k)
            col = mix(col, rgb(lips), .75 * smooth(1.05, .8, (x / .021) ** 2 + ((y + .06 - .002 * np.cos(x * 200)) / .0068) ** 2) * fr)
            mouth = np.exp(-((y + .0605) / .0014) ** 2) * (x < .022) * fr
            col = mix(col, rgb("#3a1d18"), mouth * .8)
            b = smooth(1, .5, ((x - .032) / .018) ** 2 + ((y - .0285 - .15 * (x - .03) * (x < .035) + .25 * np.maximum(x - .035, 0)) / .0036) ** 2) * fr
            col = mix(col, rgb(brow), b * .9)
            e = ((x - .031) / .0135) ** 2 + ((y - .0085) / (.0062 - .0015 * np.clip((x - .031) / .013, -1, 1))) ** 2
            white = smooth(1.02, .9, e) * fr
            col = mix(col, rgb("#cfc8b8"), white)
            i = np.hypot(x - .031, y - .0092)
            col = mix(col, rgb(iris), smooth(.0062, .0054, i) * white)
            col = mix(col, rgb("#0c0908"), smooth(.0031, .0025, i) * white)
            col = mix(col, rgb("#ffffff"), smooth(.0016, .001, np.hypot(x - .0325, y - .0115)) * white)
            lid = smooth(.35, .12, np.abs(e - 1.1)) * (y > .0085) * fr
            col = mix(col, rgb("#231814"), lid * .85)
            return dict(color=col, rough=.52 - .2 * white - .1 * n, height=h)
        return f

    def belt(self, y, rx, rz, mat, z=0.0):
        S = self.S
        self.m.weight = self.torso_w()
        R = [self.ring(y + dy, rx + o, rz + o, z) for dy, o in ((-.024, 0), (-.022, .007), (.022, .007), (.024, 0))]
        self.m.grid(np.array(R), mat)

    def attach(self, bone):
        self.m.weight = only(bone)
        return self.m


# ------------------------------------------------------------------------- materials

def cloth(color, rough=.75, fold=.006, weave=1.0, seed=1, dirt=.4, trim=None, knit=False):
    color = rgb(color)

    def f(c):
        P = c["P"]
        a = fbm(P, 7, 3, seed, (1, .55, 1))
        ridge = 1 - np.abs(2 * a - 1) ** .8
        fine = fbm(P, 30, 3, seed + 3)
        u, v = c["uv"][:, 0], c["uv"][:, 1]
        w = (.5 + .5 * np.sin(u * 2 * np.pi / .007)) * (.5 + .5 * np.sin(v * 2 * np.pi / .01 + 2 * np.sin(u * np.pi / .0035))) if knit \
            else .5 + .25 * np.sin(u * 2200) + .25 * np.sin(v * 2200)
        col = color * (.72 + .3 * ridge + .22 * fine + (.25 if knit else .05) * (w - .5))[:, None]
        edge = np.minimum(v, c["wh"][:, 1] - v)
        hem = np.exp(-((edge - .014) / .0016) ** 2)
        col = mix(col, color * .5, hem * .7)
        if trim:
            col = mix(col, rgb(trim), smooth(.03, .027, edge) * .85)
        g = grime(c, seed + 9, dirt)
        mud = smooth(.55, .1, P[:, 1]) * smooth(.35, .6, fine + .2)
        col = mix(mix(col, rgb("#3a3123"), g), rgb("#54452f"), mud * .55)
        return dict(color=col, rough=rough + .12 * (fine - .5) + .1 * mud,
                    height=fold * ridge + (.0018 if knit else .0002) * weave * w - .0012 * hem)
    return f


def leather(color, rough=.45, seed=4):
    base = plain(color, rough, 0, .45, .0006, 120, seed)

    def f(c):
        o = base(c)
        mud = smooth(.16, .02, c["P"][:, 1]) * smooth(.3, .55, fbm(c["P"], 16, 3, 7))
        o["color"] = mix(o["color"], rgb("#54452f"), mud * .7)
        o["rough"] = o["rough"] + .3 * mud
        return o
    return f


def strands(color, grey, amount, seed=3):
    def f(c):
        n = fbm(c["P"], 90, 3, seed, (1, .12, .35))
        streak = smooth(.62 - amount * .4, .8 - amount * .4, fbm(c["P"], 24, 3, seed + 4, (1, .2, .4)))
        return dict(color=mix(rgb(color) * (.6 + .8 * n)[:, None], rgb(grey) * (.7 + .5 * n)[:, None], streak), rough=.6, height=.0025 * n)
    return f


# ---------------------------------------------------------------------------- people

def tamsin():
    """River surveyor: mustard rain cape with a dark lining, waxed hat, chart tube on her back."""
    p = Person("tamsin", 1.73, cape=True)
    m, S = p.m, p.S
    p.legs("trousers", [(.93, .096, .108), (.86, .096, .105), (.76, .086, .092), (.64, .073, .079), (.53, .064, .068), (.48, .062, .066), (.4, .06, .064), (.33, .057, .06)])
    p.body([(.83, .15, .105), (.9, .172, .118), (.98, .165, .112), (1.06, .148, .1)], "trousers", p.torso_w())
    p.body([(.94, .172, .118), (1.06, .15, .105), (1.2, .165, .118), (1.32, .175, .112, -.01), (1.4, .13, .085, -.015), (1.45, .068, .066, -.016), (1.475, .062, .06, -.014)],
           "jacket", p.shoulders_w())
    p.belt(1.0, .168, .116, "leather")
    p.attach("hips").box(p.s(-.15, .96, .07), p.s(.05, .09, .09), "leather", .012)
    m.box(p.s(.12, .965, .095), p.s(.075, .075, .05), "leather", .012)
    p.arms("jacket", [(-.066, .012), (-.055, .036), (-.03, .049), (0, .06), (.08, .052), (.2, .048), (.27, .048), (.34, .047), (.46, .037), (.49, .035)], cuff="leather")
    p.head()

    def locks(x, y, z):                                         # pulled back, leaving the face clear
        keep = smooth(.052, .03, z - .05 * smooth(.03, .07, y)) * smooth(-.085, -.05, y + .25 * np.maximum(-z, 0))
        return .93 + .15 * keep
    p.hair(locks)
    p.attach("head").tube([p.C * S + p.s(*q) for q in ((0, -.03, -.09), (0, -.04, -.118), (0, -.055, -.14), (0, -.075, -.137))],
                          [.022 * S, .036 * S, .034 * S, .012 * S], "hair", 9, up=(1, 0, 0))

    # hat: a soft crown over a dipping brim
    lift = .016
    hat = [(.0, .139), (.05, .137), (.077, .118), (.088, .075), (.091, .045), (.1, .04), (.135, .03), (.158, .017), (.16, .012), (.155, .011), (.1, .031), (.08, .036)]
    a = np.arange(22) / 22 * 2 * np.pi - np.pi / 2
    H = np.array([[(r * np.cos(t) * .98, y + (-.012 * np.cos(2 * t) + .008 * np.sin(t)) * smooth(.095, .16, r) - .012 * np.exp(-(np.cos(t) * r / .02) ** 2) * (y > .11),
                    r * np.sin(t) * 1.1 - .004) for t in a] for r, y in hat])
    R = rot("x", -4)
    m.grid((H @ R.T + p.C + (0, lift, 0)) * S, "hat")
    band = np.array([[(r * np.cos(t) * .98, y, r * np.sin(t) * 1.1 - .004) for t in a] for r, y in ((.093, .045), (.0945, .048), (.0915, .07), (.089, .071))])
    m.grid((band @ R.T + p.C + (0, lift, 0)) * S, "leather")

    # cape: each column runs collar, shoulder, hem. Open at the sides below the elbow.
    n, k = 36, 12

    def cape(th, s, inset=0.0):
        c, q = np.cos(th), np.sin(th)                           # c: left, q: front
        side = np.abs(c) ** 2.2
        neck = np.array((.066 * c, 1.468, .068 * q - .014))
        brow = np.array((.24 * c + .075 * c * side, 1.44 + .035 * side, .165 * q - .012))
        hem = np.array((.27 * c + .17 * c * side, 1.0 + .07 * side - .16 * (1 - side) - .03 * (q < 0) * (1 - side), .235 * q - .01))
        w0, w1, w2 = (1 - s) ** 2, 2 * s * (1 - s) * 1.5, s * s
        v = (w0 * neck + w1 * brow + w2 * hem) / (w0 + w1 + w2)
        ripple = (np.sin(th * 7 + .6) * .6 + np.sin(th * 11 + 2)) * .5
        out = np.array((c, 0, q))
        return v + out * (.02 * ripple * s ** 1.6 - inset)
    th = np.arange(n) / n * 2 * np.pi - np.pi / 2
    sv = np.linspace(0, 1, k) ** .9
    outer = np.array([[cape(t, s) for t in th] for s in sv]) * S
    inner = np.array([[cape(t, s, .009) for t in th] for s in sv]) * S

    def cape_w(V):
        q = V / S
        r = np.hypot(q[:, 0] / .44, q[:, 2] / .24)
        side = smooth(.2, .9, np.abs(q[:, 0] / .44) / np.maximum(r, .05)) * smooth(.1, .24, np.abs(q[:, 0]))
        low = smooth(1.34, .9, q[:, 1]) * (1 - side)
        f = smooth(-.06, .06, q[:, 2])
        arm = side
        w = {"cape_l": arm * (q[:, 0] > 0), "cape_r": arm * (q[:, 0] < 0)}
        rest = 1 - arm
        w |= {"cape_f": rest * low * f, "cape_b": rest * low * (1 - f), "chest": rest * (1 - low)}
        return w
    m.weight = cape_w
    m.density = 1.15
    m.grid(outer, "cape", flip=None)
    m.density = .6
    m.grid(inner[1:], "lining")
    F = m.charts[-1]
    F["F"], F["N"] = F["F"][:, ::-1], -F["N"]                    # the lining faces inwards
    m.density = 1
    lip = np.array([outer[-1], inner[-1]])
    m.grid(lip, "lining", flip=False)
    hood = [p.ring(1.452, .088, .085, -.016), p.ring(1.475, .088, .088, -.018), p.ring(1.5, .078, .082, -.022), p.ring(1.497, .066, .068, -.018), p.ring(1.47, .06, .06, -.014)]
    m.grid(np.array(hood), "cape")
    strap = [np.array([cape(t, s, -.006) for t, s in zip(np.linspace(a0, a1, 9), np.linspace(.2, .8, 9))]) * S
             for a0, a1 in ((np.radians(122), np.radians(48)), (np.radians(-122), np.radians(-48)))]
    for i, st in enumerate(strap):
        m.tube(st, [(.017 * S, .004 * S)] * 9, "leather", 6, up=(0, 0, 1))
    p.attach("chest").cyl(p.s(-.17, 1.4, -.2), p.s(.15, 1.0, -.235), .036 * S, "tube", n=12, bevel=.004)
    for a_, b_ in ((0, .09), (.91, 1)):
        q0, q1 = p.s(-.17, 1.4, -.2), p.s(.15, 1.0, -.235)
        m.cyl(q0 + (q1 - q0) * (a_ - .012), q0 + (q1 - q0) * (b_ + .012), .041 * S, "brass", n=12, bevel=.005)

    p.paint = dict(trousers=cloth("#4a4d3e", seed=2), jacket=cloth("#3d5257", seed=5), leather=leather("#5d3f26"), boot=leather("#3b2c20", .4),
                   glove=leather("#6a5036", .6), skin=p.face("#b98260", "#8d4a3e", "#2a1f1a", age=.55), hair=strands("#2c201a", "#8f8a82", .35),
                   hat=cloth("#3a4632", .5, .003, seed=7, dirt=.3), cape=cloth("#ad7c20", .42, .007, .5, seed=11, dirt=.22, trim="#7a5416"),
                   lining=cloth("#27322f", .6, .004, seed=12, dirt=.2), tube=leather("#74502f", .4), brass=steel("#b08a45", .35, .3))
    return p


def coat_w(p, top=1.02, hold=.93):
    """Coat skirts: below the belt they follow the thighs."""
    base, S = p.shoulders_w(), p.S

    def f(V):
        w, q = base(V), V / S
        t = smooth(top - .05, .72, q[:, 1]) * hold
        left = smooth(-.07, .07, q[:, 0])
        w = {b: x * (1 - t) for b, x in w.items()}
        w["thigh_l"], w["thigh_r"] = t * left, t * (1 - left)
        return w
    return f


def guard():
    """Meridian garrison: long petrol rain coat, cream site helmet, warm chest lamp, line-phone pack."""
    p = Person("guard", 1.84)
    m, S = p.m, p.S
    p.legs("trousers", [(.93, .08, .085), (.86, .08, .085), (.76, .078, .082), (.64, .074, .078), (.53, .066, .07), (.48, .064, .068), (.4, .062, .066), (.33, .058, .062)], boot_top=.38)
    p.body([(.83, .14, .09), (.92, .155, .1), (1.02, .15, .1)], "trousers", p.torso_w(), cap=True)
    p.body([(.56, .225, .2), (.62, .222, .196), (.74, .212, .175), (.86, .2, .15), (.97, .186, .132), (1.03, .18, .126), (1.1, .185, .13), (1.22, .2, .138, -.004),
            (1.33, .2, .13, -.01), (1.405, .155, .1, -.014), (1.445, .09, .08, -.014), (1.46, .086, .078, -.012)], "coat", coat_w(p), n=18)
    p.body([(.565, .218, .193), (.7, .208, .17), (.86, .19, .14)], "lining", coat_w(p), n=18)
    f = m.charts[-1]
    f["F"], f["N"] = f["F"][:, ::-1], -f["N"]
    p.belt(1.03, .183, .129, "leather")
    p.attach("hips").box(p.s(0, 1.03, .138), p.s(.05, .05, .014), "steel", .004)
    for x in (-.14, .13):
        m.box(p.s(x, .985, .105), p.s(.07, .09, .05), "leather", .012)
    p.arms("coat", [(-.072, .012), (-.06, .04), (-.032, .063), (0, .071), (.08, .065), (.2, .057), (.27, .055), (.34, .054), (.46, .047), (.49, .046)], cuff="cuff")
    m.weight = chain(p.bones, ["arm_l", "forearm_l"], .03)
    o, d = np.array((.17, 1.385, -.01)), np.array((D, -D, 0))
    m.tube([(o + d * t) * S for t in (.1, .102, .15, .152)], [.06 * S, .067 * S, .064 * S, .057 * S], "band", 10, caps=False, up=(0, 0, 1))
    p.head(jaw=1.25, nose=1.15)
    m.weight = chain(p.bones, ["chest", "neck"], .03)
    m.grid(np.array([p.ring(1.43, .098, .09, -.014), p.ring(1.47, .1, .098, -.016), p.ring(1.535, .09, .1, -.018), p.ring(1.54, .082, .092, -.016), p.ring(1.47, .078, .078, -.014)]), "coat")
    p.hair(lambda x, y, z: .94 + .1 * smooth(.045, .02, z - .04 * smooth(.03, .07, y)) * smooth(-.07, -.03, y))

    a = np.arange(22) / 22 * 2 * np.pi - np.pi / 2
    prof = [(.0, .156), (.045, .15), (.078, .127), (.098, .088), (.105, .045), (.107, .034), (.13, .026), (.133, .02), (.128, .017), (.1, .026), (.09, .03)]
    H = np.array([[(r * np.cos(t) * .95, y + .006 * np.exp(-(np.cos(t) * r / .016) ** 2) * (y > .06) - .01 * max(np.sin(t), 0) * smooth(.107, .133, r),
                    r * np.sin(t) * 1.12 * (1 + .16 * max(np.sin(t), 0) ** 3 * smooth(.107, .13, r)) - .004) for t in a] for r, y in prof])
    p.attach("head")
    H = H @ rot("x", -3).T + (0, .014, 0)
    m.density = 1.7
    m.grid((H + p.C) * S, "helmet")
    m.density = 1
    m.weight = chain(p.bones, ["chest", "neck", "head"], .04)
    u = np.linspace(-1, 1, 11) * 1.75
    flap = np.array([[(np.sin(q) * (.104 + .03 * v), .034 - .15 * v, -np.cos(q) * (.112 + .035 * v) - .004) for q in u] for v in np.linspace(0, 1, 5)])
    m.grid((flap + p.C) * S, "flap", closed=False, flip=False)
    c = m.charts[-1]
    if np.sum(c["N"] * (c["V"] - p.C * S) * (1, 0, 1)) < 0:
        c["F"], c["N"] = c["F"][:, ::-1], -c["N"]
    m.chart(c["V"] - c["N"] * .003, c["F"][:, ::-1], c["UV"], "flap", -c["N"])

    p.attach("chest").box(p.s(.085, 1.275, .15), p.s(.075, .1, .04), "lampbox", .01)
    m.cyl(p.s(.085, 1.285, .165), p.s(.085, 1.285, .192), .031 * S, "steel", n=14, caps=(False, False))
    m.cyl(p.s(.085, 1.285, .165), p.s(.085, 1.285, .186), .027 * S, "lamp", n=14, caps=(False, True))
    m.box(p.s(0, 1.24, -.195), p.s(.25, .3, .11), "pack", .02)                                  # line-phone pack
    m.cyl(p.s(-.085, 1.13, -.29), p.s(.085, 1.13, -.29), .05 * S, "wire", n=12)
    for x in (-.09, .09):
        m.cyl(p.s(x - .006, 1.13, -.29), p.s(x + .006, 1.13, -.29), .068 * S, "steel", n=12, share=f"reel")
    m.tube([p.s(-.08, 1.345, -.262), p.s(-.045, 1.35, -.278), p.s(.045, 1.35, -.278), p.s(.08, 1.345, -.262)], [.02 * S, .014 * S, .014 * S, .02 * S], "rubber", 7)
    for s in (-1, 1):
        m.weight = p.shoulders_w()
        m.tube([p.s(s * .1, 1.37, -.155), p.s(s * .108, 1.432, -.07), p.s(s * .108, 1.425, .03), p.s(s * .108, 1.35, .118), p.s(s * .11, 1.2, .142), p.s(s * .12, 1.06, .135)],
               [(.019 * S, .005 * S)] * 6, "leather", 6, up=(s * .2, 0, 1))

    def helmet(c):
        q = (c["P"] / S - p.C - (0, .014, 0)) @ rot("x", -3)
        out = painted("#b9b498", .22, .35, .3, 6)(c)
        band = (np.abs(q[:, 1] - .056) < .011)
        out["color"] = mix(out["color"], rgb("#2c4b55"), band * .9)
        x, y = q[:, 0], q[:, 1] - .09
        r = np.hypot(x, y)
        mark = (q[:, 2] > .03) & (((r < .02) & (y > .001)) | ((np.abs(y + .007 - .002 * np.sin(x * 260)) < .002) & (np.abs(x) < .025)))
        out["color"] = mix(out["color"], rgb("#2c4b55"), mark * .9)
        return out

    p.paint = dict(trousers=cloth("#3b3f3c", seed=2), coat=cloth("#2f4b56", .5, .008, seed=6, dirt=.3, trim="#223a43"), lining=cloth("#26302f", seed=8),
                   leather=leather("#3a2c20"), boot=leather("#26221e", .4), glove=leather("#2e2a25", .55), cuff=cloth("#2c444d", .6, seed=9), band=cloth("#c8962e", .6, .002, seed=3, dirt=.15),
                   skin=p.face("#a9775a", "#84503f", "#241c17", "#3b3a2a", age=.35, stubble=.45), hair=strands("#211a16", "#555555", .1),
                   helmet=helmet, flap=cloth("#2f4b56", .5, .003, seed=10), lampbox=painted("#c8962e", .2), lamp=lamp("#ffc878"), steel=steel(),
                   pack=cloth("#5c5f45", .7, .003, seed=13), wire=lambda c: dict(color=np.tile(rgb("#4a2f22"), (len(c["P"]), 1)), rough=.5, height=.002 * np.sin(c["uv"][:, 0] * 900) * np.sin(c["uv"][:, 1] * 900)),
                   rubber=plain("#1b1c1c", .4))
    return p


def brandt():
    """Odile Brandt, 67: knitted rust cardigan over work trousers, white hair, round glasses, tool belt."""
    p = Person("brandt", 1.62)
    m, S = p.m, p.S
    p.legs("trousers", [(.93, .1, .112), (.86, .1, .11), (.76, .09, .098), (.64, .078, .084), (.53, .069, .074), (.48, .067, .072), (.4, .066, .07), (.25, .07, .074), (.15, .072, .08)], boot_top=.24, fat=.84)
    p.body([(.83, .155, .11), (.92, .18, .125), (1.02, .168, .12)], "trousers", p.torso_w(), cap=True)
    p.body([(.74, .205, .158), (.8, .204, .155), (.92, .194, .146), (1.03, .175, .134), (1.12, .174, .134), (1.24, .184, .136, -.004), (1.33, .185, .125, -.012),
            (1.405, .155, .1, -.02), (1.45, .088, .082, -.02), (1.495, .068, .072, -.014), (1.5, .06, .064, -.014)], "knit", coat_w(p, 1.0, .8), n=16)
    p.body([(.745, .198, .151), (.86, .186, .14)], "dark", coat_w(p, 1.0, .8), n=16)
    f = m.charts[-1]
    f["F"], f["N"] = f["F"][:, ::-1], -f["N"]
    p.belt(.985, .186, .14, "leather")
    for x, h in ((-.165, .14), (-.12, .1), (.15, .13)):
        p.attach("hips").box(p.s(x, .95, .09 if abs(x) < .14 else .05), p.s(.06, h, .05), "leather", .01)
    m.cyl(p.s(-.165, .99, .06), p.s(-.165, 1.07, .065), .012 * S, "wood", n=7, bevel=.002)
    m.cyl(p.s(.15, .99, .055), p.s(.15, 1.06, .06), .008 * S, "steel", n=6)
    p.arms("knit", [(-.066, .012), (-.055, .036), (-.03, .049), (0, .065), (.08, .06), (.2, .053), (.27, .052), (.34, .052), (.44, .046), (.462, .046)], glove="skin2", cuff="knitcuff")
    p.head(jaw=1.05, nose=1.1)
    p.hair(lambda x, y, z: .93 + (.15 + .025 * np.sin(x * 170) * np.cos(y * 120)) * smooth(.045, .0, z - .1 * smooth(.01, .1, y)) * smooth(-.09, -.05, y))
    p.attach("head").tube([p.C * S + p.s(*q) for q in ((0, .075, -.075), (0, .1, -.095), (0, .12, -.1), (0, .135, -.09))], [.025 * S, .036 * S, .032 * S, .01 * S], "hair", 9, up=(1, 0, 0))
    m.cyl(p.C * S + p.s(-.07, .125, -.095), p.C * S + p.s(.075, .085, -.1), .004 * S, "pencil", n=6)
    for s in (-1, 1):
        t = np.arange(13) / 12 * 2 * np.pi
        m.tube([p.C * S + p.s(s * .031 + .0195 * np.cos(q), .006 + .0185 * np.sin(q), .102 - .25 * abs(.0195 * np.cos(q) * s + .01) * (1 if np.cos(q) * s > 0 else .2)) for q in t], .0022 * S, "steel", 5, caps=False)
        m.tube([p.C * S + p.s(s * .05, .01, .092), p.C * S + p.s(s * .078, .012, .05), p.C * S + p.s(s * .083, .006, -.01)], .0018 * S, "steel", 4, caps=False)
    m.tube([p.C * S + p.s(x, .01, .104) for x in (-.012, 0, .012)], .002 * S, "steel", 4, caps=False)
    p.paint = dict(trousers=cloth("#515a5c", seed=2, dirt=.5), knit=cloth("#8b4f2e", .9, .005, seed=6, knit=True), knitcuff=cloth("#74401f", .9, .002, seed=7, knit=True),
                   dark=cloth("#3a2419", seed=5), leather=leather("#6b4a2c"), boot=leather("#33291f", .45), skin2=plain("#b88d72", .55, 0, .15, .0004, 200),
                   skin=p.face("#bf957b", "#99635a", "#9a958c", "#4c5c60", age=1.0), hair=strands("#c9c5ba", "#f0ede4", .5), steel=steel("#8d8a80", .3, .1),
                   wood=plain("#8a5f34", .5), pencil=plain("#d0a038", .5))
    return p


# ------------------------------------------------------------------------ animation

class Rig:
    def __init__(self, p):
        self.b, self.S = p.bones, p.S
        self.names = list(p.bones)
        J = {n: v[1] for n, v in p.bones.items()}
        self.J = J

    def limb(self, root, target, a, b, pole0, pole):
        """Two-bone reach. Returns global rotations for both bones, given rest vectors a and b."""
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        v = target - root
        d = np.clip(np.linalg.norm(v), abs(la - lb) + .01, (la + lb) * .9985)
        v = normalize(v)
        q = normalize(pole - v * np.dot(pole, v))
        ca = np.clip((la ** 2 + d ** 2 - lb ** 2) / (2 * la * d), -1, 1)
        knee = v * ca * la + q * np.sqrt(1 - ca ** 2) * la
        frame = lambda x, n: np.stack([normalize(x), n, np.cross(normalize(x), n)], 1)
        n1 = normalize(np.cross(v, q))
        out = []
        for rest, now in ((a, knee), (b, v * d - knee)):
            n0 = normalize(np.cross(rest, pole0))
            out.append(frame(now, n1) @ frame(rest, n0).T)
        return out

    def solve(self, ps):
        """Pose dictionary to {bone: (translation, rotation)}, both local."""
        J, S = self.J, self.S
        I = np.eye(3)
        G, L = {}, {}
        get = lambda k: ps.get(k, I)
        hips = J["hips"] + np.array(ps.get("at", (0, 0, 0))) * S
        G["hips"] = get("hips")
        pos = {"hips": hips}

        def fk(n, R):
            par = self.b[n][0]
            pos[n] = pos[par] + G[par] @ (J[n] - J[par])
            G[n] = G[par] @ R
        for n in ("spine", "chest", "neck", "head"):
            fk(n, get(n))
        for n in ("cape_f", "cape_b", "cape_l", "cape_r"):
            if n in self.b:
                fk(n, get(n))
        for s, k in ((1, "l"), (-1, "r")):
            fk(f"shoulder_{k}", get(f"shoulder_{k}"))
            fk(f"arm_{k}", I)
            A = ps[f"arm_{k}"]
            if "to" in A:                                        # reach for a point with the wrist
                a, b = J[f"forearm_{k}"] - J[f"arm_{k}"], J[f"hand_{k}"] - J[f"forearm_{k}"]
                u, f = self.limb(pos[f"arm_{k}"], np.array(A["to"]) * S, a, b, np.array((0, 0, -1.0)), np.array(A.get("elbow", (s * .5, -1, -.3)), float))
            else:                                                # swing, spread and elbow bend in degrees
                Z = rot("z", -s * (45 - A.get("spread", 10)))
                B = G[f"shoulder_{k}"]
                u = B @ rot("x", -A.get("swing", 0)) @ rot("y", s * A.get("turn", 0)) @ Z
                f = u @ Z.T @ rot("x", -A.get("bend", 12)) @ rot("y", -s * A.get("in", 12)) @ Z
            G[f"arm_{k}"], G[f"forearm_{k}"] = u, f
            pos[f"forearm_{k}"] = pos[f"arm_{k}"] + u @ (J[f"forearm_{k}"] - J[f"arm_{k}"])
            pos[f"hand_{k}"] = pos[f"forearm_{k}"] + f @ (J[f"hand_{k}"] - J[f"forearm_{k}"])
            if "dir" in A:                                       # fingers along dir, palm facing palm
                d1 = normalize(np.array(A["dir"], float))
                n1 = np.array(A["palm"], float)
                n1 = normalize(n1 - d1 * np.dot(d1, n1))
                d0, n0 = np.array((s * D, -D, 0)), np.array((-s * D, -D, 0))
                fr = lambda d, n: np.stack([d, n, np.cross(d, n)], 1)
                G[f"hand_{k}"] = fr(d1, n1) @ fr(d0, n0).T
            else:
                G[f"hand_{k}"] = f @ rot("x", -A.get("wrist", 0))
            F = ps[f"foot_{k}"]                                  # ankle point, pitch (heel up +), yaw
            pos[f"thigh_{k}"] = hips + G["hips"] @ (J[f"thigh_{k}"] - J["hips"])
            a, b = J[f"shin_{k}"] - J[f"thigh_{k}"], J[f"foot_{k}"] - J[f"shin_{k}"]
            yaw = rot("y", s * F.get("yaw", 4))
            R = F["R"] if "R" in F else yaw @ rot("x", F.get("pitch", 0))
            G[f"thigh_{k}"], G[f"shin_{k}"] = self.limb(pos[f"thigh_{k}"], np.array(F["to"]) * S, a, b, np.array((0, 0, 1.0)),
                                                        np.array(F.get("knee", yaw @ (s * .05, 0, 1)), float))
            pos[f"shin_{k}"] = pos[f"thigh_{k}"] + G[f"thigh_{k}"] @ a
            pos[f"foot_{k}"] = pos[f"shin_{k}"] + G[f"shin_{k}"] @ b
            G[f"foot_{k}"] = R
            fk(f"toe_{k}", rot("x", -max(F.get("pitch", 0), 0) * F.get("roll", 1)))
        for n in self.names:
            par = self.b[n][0]
            L[n] = (pos["hips"] if par is None else None, G[n] if par is None else G[par].T @ G[n])
        self.G, self.pos = G, pos
        return L

    def skin(self, V, W):
        """Deform vertices by the last solved pose."""
        return sum(W[:, [i]] * ((V - self.J[n]) @ self.G[n].T + self.pos[n]) for i, n in enumerate(self.names))


def planted(x, z, pitch=0.0, y=0.0):
    """Foot data for a sole standing at (x, z): heel-up pitch turns about the ball, toe-up about the heel."""
    ank, piv = np.array((0, .09, -.02)), np.array((0, 0, .09)) if pitch > 0 else np.array((0, 0, -.075))
    p = piv + rot("x", pitch) @ (ank - piv)
    return dict(to=p + (x, y, z), pitch=pitch)


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def keys(t, *pts):
    """Smoothly eased track through (time, value) points."""
    for (t0, a), (t1, b) in zip(pts, pts[1:]):
        if t <= t1:
            return np.asarray(a, float) + (np.asarray(b, float) - np.asarray(a, float)) * ease((t - t0) / (t1 - t0))
    return np.asarray(pts[-1][1], float)


def stride(ph, L, st, lift, strike, off, width, centre=0.0):
    """One foot through a cycle. L: ground covered while planted. st: planted share."""
    ph = ph % 1
    if ph < st:
        u = ph / st
        pitch = -strike * (1 - ease(u / .22)) + off * ease((u - .55) / .45)
        return planted(width, centre + L / 2 - L * u, pitch)
    u = (ph - st) / (1 - st)
    # leave and land at ground speed, so the foot never jerks
    v = L / st * (1 - st)
    h = np.array([2 * u ** 3 - 3 * u ** 2 + 1, u ** 3 - 2 * u ** 2 + u, -2 * u ** 3 + 3 * u ** 2, u ** 3 - u ** 2])
    z = h @ np.array([-L / 2, -v, L / 2, -v])
    pitch = off * (1 - ease(u / .75)) * (1 + .5 * np.sin(np.pi * min(u / .6, 1))) - strike * ease((u - .6) / .4)
    return planted(width, centre + z, pitch, lift * np.sin(np.pi * u) ** 1.3 * (1 - .35 * u))


def gait(t, T, speed, st, *, crouch=0.0, lift=.08, strike=14, off=42, width=.085, bob=.016, lean=3, sway=.018, twist=7, arm=24, bend=18, run=False, elbows=None, head=0):
    """In-place walk or run. t in seconds, T the cycle length."""
    ph = t / T
    w = 2 * np.pi * ph
    L = speed * T * st
    P = {"foot_l": stride(ph, L, st, lift, strike, off, width, .02), "foot_r": stride(ph + .5, L, st, lift, strike, off, -width, .02)}
    up = np.cos(2 * (w - np.pi * st)) * (-1 if run else 1)          # a walk is highest over the planted leg, a run lowest
    P["at"] = (sway * np.sin(w), -crouch + bob * up, 0)
    P["hips"] = rot("y", -twist * np.cos(w)) @ rot("z", -2.2 * np.sin(w)) @ rot("x", lean * .5)
    P["spine"] = rot("x", lean * .5)
    P["chest"] = rot("y", twist * 1.7 * np.cos(w)) @ rot("x", lean * .4)
    P["neck"] = rot("x", -lean * .5 - head)
    P["head"] = rot("y", -twist * .7 * np.cos(w)) @ rot("x", -lean * .6 - head + 1.2 * np.sin(2 * w))
    for s, k in ((1, "l"), (-1, "r")):
        c = -s * np.cos(w)                                           # opposite arm to leg
        P[f"arm_{k}"] = dict(swing=arm * c + (6 if run else 2), spread=11, bend=bend + (.35 * arm) * (c + 1), **{"in": 16})
    return P


def capes(P, rig, flutter=0.0, t=0.0):
    """Swing the cape clear of the thighs, and let it flutter. t is an angle."""
    if "cape_f" not in rig.b:
        return P
    H = P.get("hips", np.eye(3))
    lean = np.degrees(np.arcsin(np.clip((P.get("hips", np.eye(3)) @ P.get("spine", np.eye(3)) @ P.get("chest", np.eye(3)))[2, 1], -1, 1)))
    rig.solve(P)
    fwd = max(np.degrees(np.arctan2(v[2], -v[1])) for v in (H.T @ (rig.pos[f"shin_{k}"] - rig.pos[f"thigh_{k}"]) for k in "lr"))
    back = max(np.degrees(np.arctan2(-v[2], -v[1])) for v in (H.T @ (rig.pos[f"shin_{k}"] - rig.pos[f"thigh_{k}"]) for k in "lr"))
    if lean < -25:                                               # falling: the cape just follows the body
        lean = fwd = back = 0
    f = np.clip(fwd - 24, 0, 70) * .5
    P["cape_f"] = rot("x", -f - max(-lean, 0) + np.clip(lean, 0, 40) * -.55 + flutter * np.sin(t))
    P["cape_b"] = rot("x", -np.clip(lean, 0, 50) * .35 + np.clip(back - 15, 0, 40) * .35 + flutter * (2.2 + np.sin(t + 1)))
    for s, k in ((1, "l"), (-1, "r")):                            # the sides drape over the upper arms, without their twist
        d = normalize(rig.G["chest"].T @ (rig.pos[f"forearm_{k}"] - rig.pos[f"arm_{k}"]))
        d = normalize(d + (s * max(.42 - s * d[0], 0) * (d[2] > .3), 0, 0))
        d0 = np.array((s * D, -D, 0))
        ang = np.degrees(np.arccos(np.clip(d @ d0, -1, 1)))
        down = s * d[0] < D and d[2] < .3
        P[f"cape_{k}"] = rot(np.cross(d0, d) + (0, 0, 1e-9), ang * (.62 if down else .92))
    return P


def stand(t, T, breath=1.0):
    w = 2 * np.pi * t / T
    b = np.sin(2 * w) * breath
    return {"at": (.012 * np.sin(w), -.018 + .003 * b, 0), "hips": rot("z", 1.0 * np.sin(w)),
            "spine": rot("x", 1 - .5 * b) @ rot("z", -.7 * np.sin(w)), "chest": rot("x", -1.2 * b), "neck": rot("x", 2 + .6 * b), "head": rot("x", -2 + .5 * b) @ rot("y", 5 * np.sin(w + .6)),
            "foot_l": {**planted(.1, .03), "yaw": 9}, "foot_r": {**planted(-.1, -.03), "yaw": 11},
            "arm_l": dict(swing=3 + b, spread=12 + .5 * b, bend=18), "arm_r": dict(swing=1 + b, spread=12 + .5 * b, bend=20)}


def sneak(t, T):
    """Crouched and still, one knee low."""
    w = 2 * np.pi * t / T
    b = np.sin(2 * w)
    return {"at": (0, -.42 + .004 * b, -.03), "hips": rot("x", 16), "spine": rot("x", 10 - .5 * b), "chest": rot("x", 8 - b), "neck": rot("x", -12), "head": rot("x", -16) @ rot("y", 10 * np.sin(w)),
            "foot_l": {**planted(.12, .17), "yaw": 10}, "foot_r": {**planted(-.12, -.22, 38), "yaw": 8},
            "arm_l": dict(swing=38 + b, spread=18, bend=62, **{"in": 25}), "arm_r": dict(swing=22 + b, spread=16, bend=58, **{"in": 25})}


GUN = np.array((.012, 1.40, .50))                                  # where the pistol's grip is held, for S = 1


def aiming(t, kick=0.0, sway=1.0):
    w = 2 * np.pi * t / 2.0
    g = GUN + (.002 * np.sin(w) * sway, .003 * np.sin(2 * w) * sway + .035 * kick, -.05 * kick)
    d = rot("x", -14 * kick)
    return {"at": (0, -.05, -.01), "hips": rot("y", -14) @ rot("x", 3), "spine": rot("y", 5) @ rot("x", 2 - 2 * kick), "chest": rot("y", 5) @ rot("x", 3 - 3 * kick), "neck": rot("x", 2), "head": rot("y", 3) @ rot("x", -6) @ rot("z", -4),
            "foot_l": {**planted(.13, .15), "yaw": 6}, "foot_r": {**planted(-.13, -.14), "yaw": 26},
            "arm_r": dict(to=g + d @ (-.026, .0, -.075), elbow=(-.75, -1, -.1), dir=d @ (.1, .03, 1), palm=(1, 0, -.05)),
            "arm_l": dict(to=g + d @ (.045, -.03, -.068), elbow=(.75, -1, -.1), dir=d @ (-.28, .12, 1), palm=(-1, -.1, -.1))}


def clips(p, rig, which):
    S, out, g = p.S, {}, p.m.name == "guard"

    def add(name, T, f, flutter=0.0):
        if name in which:
            n = max(int(round(T * FPS)), 1)
            out[name] = [rig.solve(capes(f(i * T / n), rig, flutter, 4 * np.pi * i / n)) for i in range(n + 1)], T

    add("idle", 4.0, lambda t: stand(t, 4.0))
    if g:
        add("walk", .96, lambda t: gait(t, .96, 1.9 / S, .6, crouch=.045, lift=.07, strike=12, off=40, bob=.014, lean=3, arm=17, bend=20))
        add("run", .64, lambda t: gait(t, .64, 3.7 / S, .4, crouch=.07, lift=.16, strike=5, off=52, bob=.028, lean=11, twist=10, arm=40, bend=70, run=True), 2)
    elif p.m.name == "brandt":
        add("walk", 1.0, lambda t: gait(t, 1.0, 1.1 / S, .62, crouch=.03, lift=.045, strike=8, off=28, bob=.009, lean=7, arm=12, bend=26, width=.095))
    else:
        add("walk", .62, lambda t: gait(t, .62, 4.2 / S, .36, crouch=.07, lift=.17, strike=5, off=54, bob=.028, lean=12, twist=10, arm=38, bend=66, run=True), 3)
    add("crouch_idle", 3.2, lambda t: sneak(t, 3.2))
    add("crouch_walk", .78, lambda t: gait(t, .78, 2.1 / S, .54, crouch=.34, lift=.09, strike=6, off=40, bob=.012, lean=34, sway=.022, twist=8, arm=20, bend=64, width=.1, head=7), 1)

    def wall(t):
        w = 2 * np.pi * t / 3.6
        b, look = np.sin(2 * w), 46 * np.tanh(2.2 * np.sin(w)) / .976
        return {"at": (0, -.055 + .003 * b, -.03), "hips": rot("x", -2), "spine": rot("x", -1), "chest": rot("x", -2 - .8 * b), "neck": rot("y", look * .35), "head": rot("y", look * .65) @ rot("x", 2),
                "foot_l": {**planted(.13, .06), "yaw": 16}, "foot_r": {**planted(-.13, .04), "yaw": 16},
                "arm_l": dict(to=(.36, .98 + .003 * b, -.085), elbow=(1, -.2, .1), dir=(.35, -1, 0), palm=(0, 0, -1)),
                "arm_r": dict(to=(-.36, .98 + .003 * b, -.085), elbow=(-1, -.2, .1), dir=(-.35, -1, 0), palm=(0, 0, -1))}
    add("wall", 3.6, wall)
    add("aim", 2.0, lambda t: aiming(t))
    add("shoot", .4, lambda t: aiming(0, kick=float(keys(t, (0, 0), (.05, 1), (.4, 0)))))

    def hit(t):
        k = float(keys(t, (0, 0), (.1, 1), (.5, 0)))
        P = stand(0, 4)
        P |= {"at": (-.03 * k, -.018 - .07 * k, -.06 * k), "spine": rot("x", 1 - 10 * k) @ rot("y", 12 * k), "chest": rot("x", -14 * k) @ rot("y", 14 * k), "head": rot("x", -2 + 22 * k) @ rot("y", 5 * np.sin(.6) * (1 - k)),
              "foot_r": {**planted(-.1, -.03 - .1 * ease(t / .15) * (1 - ease((t - .25) / .25)), 8 * k), "yaw": 11},
              "arm_l": dict(swing=3 + 38 * k, spread=12 + 14 * k, bend=18 + 60 * k, **{"in": 12 + 30 * k}), "arm_r": dict(swing=1 + 14 * k, spread=12 + 26 * k, bend=20 + 40 * k)}
        return P
    add("hit", .5, hit)

    def down(t):
        """Knees go, then a fall on to the back."""
        sit, lie = float(keys(t, (0, 0), (.5, 1), (1.3, 1))), float(keys(t, (0, 0), (.3, .06), (.95, 1), (1.3, 1)))
        y = float(keys(t, (0, -.018), (.5, -.52), (.95, -.8), (1.3, -.8)))
        P = stand(0, 4)
        z = float(keys(t, (0, 0), (.5, -.12), (.95, -.3), (1.3, -.3)))
        loll = float(keys(t, (0, 0), (.8, 0), (1.15, 1), (1.3, 1)))
        fl, fr = planted(.13, .03 + .4 * lie, 0), planted(-.15, -.03, 0)
        fl["to"] = fl["to"] + (.06 * lie, 0, 0)
        fr["R"] = rot("y", -11 - 30 * loll) @ rot("x", -62 * loll)
        fr["to"] = np.array((-.17, .09 - .01 * loll, -.05 + .05 * sit + .44 * lie + .02 * loll))
        P |= {"at": (0, y, z), "hips": rot("x", 10 * sit * (1 - lie) - 86 * lie), "spine": rot("x", 14 * sit * (1 - lie) + 2 * lie), "chest": rot("x", 10 * sit * (1 - lie) + 1 * lie),
              "neck": rot("x", 14 * sit * (1 - loll) + 2), "head": rot("x", 12 * sit * (1 - loll) - 2) @ rot("y", 5 * np.sin(.6) * (1 - sit) + 34 * loll),
              "foot_l": {**fl, "yaw": 9 + 10 * lie, "knee": (.1 + .25 * loll, .6 * lie, 1 - .6 * lie)}, "foot_r": {**fr, "yaw": 11, "knee": (-.1 - .7 * loll, .6 * lie, 1 - .6 * lie)},
              "arm_l": dict(swing=3 + 20 * sit * (1 - lie) - 2 * lie, spread=12 + 40 * lie, bend=18 + 22 * sit, **{"in": 12}),
              "arm_r": dict(swing=1 + 10 * sit * (1 - lie) - 2 * lie, spread=12 + 62 * lie, bend=20 + 40 * sit, **{"in": 12 - 50 * loll})}
        return P
    add("down", 1.3, down)
    return out


def finish(p, which):
    m = p.m
    rig = Rig(p)
    names = rig.names
    V, W = [], []
    for c in m.charts:
        w = np.zeros((len(c["V"]), len(names)))
        for b, x in c["weight"](c["V"]).items():
            w[:, names.index(b)] += x
        # keep four influences, as the file does
        cut = np.sort(w, 1)[:, [-4]]
        w = np.where(w >= cut, w, 0)
        V.append(c["V"])
        W.append(w / w.sum(1, keepdims=True))
    V, W = np.concatenate(V), np.concatenate(W)
    out = {}
    for name, (frames, T) in clips(p, rig, which).items():
        n = len(frames) - 1
        tr = {b: (None, np.zeros((n + 1, 4))) for b in names}
        tr["hips"] = (np.zeros((n + 1, 3)), tr["hips"][1])
        floor = []
        for i, L in enumerate(frames):
            Gp, pos = {}, {}
            for b in names:
                par = p.bones[b][0]
                Gp[b] = L[b][1] if par is None else Gp[par] @ L[b][1]
                pos[b] = L[b][0] if par is None else pos[par] + Gp[par] @ (p.bones[b][1] - p.bones[par][1])
            rig.G, rig.pos = Gp, pos
            low = rig.skin(V, W)[:, 1].min()
            shift = 0.0
            if name == "down":                                 # rest the body on the floor
                shift = -low
            floor.append(low + shift)
            tr["hips"][0][i] = L["hips"][0] + (0, shift, 0)
            for b in names:
                q = quat(L[b][1])
                if i and q @ tr[b][1][i - 1] < 0:
                    q = -q
                tr[b][1][i] = q
        out[name] = (np.arange(n + 1) * T / n, tr)
        seam = max(np.abs(tr[b][1][0] - tr[b][1][-1]).max() for b in names)
        print(f"  {name:12} {T:.2f} s  lowest point {min(floor) * 100:+.1f} to {max(floor) * 100:+.1f} cm  first/last frame differ {seam:.4f}")
    # a socket in the right hand, so that the pistol model fits it with no offset while aiming
    rig.solve(aiming(0))
    grip = GUN * p.S - np.array((0, .045, -.055))
    R = rig.G["hand_r"]
    sockets = {"grip": ("hand_r", R.T @ (grip - rig.pos["hand_r"]), R.T)}
    m.paint(p.paint, ao_distance=.25, ao_floor=.5, ao_flat=("cape",))
    m.save(bones=p.bones, clips=out, sockets=sockets, glow=4)


FULL = ["idle", "walk", "run", "crouch_idle", "crouch_walk", "wall", "aim", "shoot", "hit", "down"]

if __name__ == "__main__":
    for n in sys.argv[1:] or ("tamsin", "guard", "brandt"):
        finish(globals()[n](), ["idle", "walk"] if n == "brandt" else FULL)
