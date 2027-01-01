"""Small modelling, painting and glTF toolkit behind the Monsoon Ops art.

Everything is authored in glTF space: metres, Y up, front towards +Z, so a
character's left hand is on +X. A Model is a list of charts. A chart is a piece of
surface with its own flat UV rectangle in metres; charts are packed into one square
texture, and each texel is then painted from its 3D position by a painter function.
"""
import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"


# ------------------------------------------------------------------ noise and maths

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.asarray(t, float)
    return a + (b - a) * (t[..., None] if (a.ndim > t.ndim or b.ndim > t.ndim or a.shape[-1:] == (3,)) else t)


def rgb(h):
    return np.array([int(h[i: i + 2], 16) / 255 for i in (1, 3, 5)])


def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 16)) * 2246822519) & 0xFFFFFFFF
    return ((h ^ (h >> 15)) & 0xFFFFFF) / 0xFFFFFF


def noise3(p, seed=0):
    """Smooth value noise, 0 to 1, at points p (..., 3)."""
    i = np.floor(p).astype(np.int64)
    f = p - i
    f = f * f * (3 - 2 * f)
    out = 0
    for c in range(8):
        d = [(c >> k) & 1 for k in range(3)]
        w = np.prod([f[..., k] if d[k] else 1 - f[..., k] for k in range(3)], axis=0)
        out = out + w * _hash(i[..., 0] + d[0], i[..., 1] + d[1], i[..., 2] + d[2], seed)
    return out


def fbm(p, freq=1.0, octaves=4, seed=0, stretch=(1, 1, 1)):
    q = np.asarray(p) * freq * np.array(stretch, float)
    total, amp, norm = 0, 1.0, 0
    for o in range(octaves):
        total = total + amp * noise3(q + 17.3 * o, seed + o)
        norm += amp
        amp *= 0.5
        q = q * 2.03
    return total / norm


def normalize(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def rot(axis, deg):
    """Rotation matrix about x, y, z or a vector."""
    a = {"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)}[axis] if isinstance(axis, str) else normalize(np.array(axis, float))
    x, y, z = a
    t = np.radians(deg)
    c, s, C = np.cos(t), np.sin(t), 1 - np.cos(t)
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                     [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                     [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def quat(m):
    """Rotation matrix to x, y, z, w."""
    k = np.array([[m[0, 0] - m[1, 1] - m[2, 2], 0, 0, 0],
                  [m[0, 1] + m[1, 0], m[1, 1] - m[0, 0] - m[2, 2], 0, 0],
                  [m[0, 2] + m[2, 0], m[1, 2] + m[2, 1], m[2, 2] - m[0, 0] - m[1, 1], 0],
                  [m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1], m[0, 0] + m[1, 1] + m[2, 2]]]) / 3
    w, v = np.linalg.eigh(k)
    q = v[:, -1]
    return q if q[3] >= 0 else -q


# ------------------------------------------------------------------------- modelling

class Model:
    def __init__(self, name, size=512):
        self.name, self.size = name, size
        self.charts = []
        self.pivots = {}          # node name: pivot position
        self.node = None          # node that new charts belong to
        self.weight = None        # function(V) -> {bone: weights}
        self.density = 1.0
        self.R, self.T = np.eye(3), np.zeros(3)

    def at(self, t=(0, 0, 0), r=None):
        """Place the shapes that follow."""
        self.T, self.R = np.array(t, float), np.eye(3) if r is None else r
        return self

    def begin(self, node, pivot=(0, 0, 0)):
        self.node = node
        if node:
            self.pivots[node] = np.array(pivot, float)
        return self

    def chart(self, V, F, UV, mat, N=None, edge=False, share=None):
        V = np.asarray(V, float)
        F = np.asarray(F, int)
        a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
        cr = np.cross(b - a, c - a)
        F, cr = F[np.linalg.norm(cr, axis=1) > 1e-10], cr[np.linalg.norm(cr, axis=1) > 1e-10]
        if N is None:
            N = np.zeros_like(V)
            for k in range(3):
                np.add.at(N, F[:, k], cr)
        UV = np.asarray(UV, float)
        UV = UV - UV.min(0)
        self.charts.append(dict(V=V @ self.R.T + self.T, N=normalize(np.asarray(N, float)) @ self.R.T, F=F, UV=UV,
                                wh=np.maximum(UV.max(0), 1e-4), mat=mat, node=self.node, weight=self.weight,
                                density=self.density, edge=edge, share=share))

    def grid(self, P, mat, closed=True, flip=None, share=None):
        """Surface through a (rows, columns, 3) array of points. closed joins the last column to the first."""
        P = np.asarray(P, float)
        if closed:
            P = np.concatenate([P, P[:, :1]], 1)
        r, c = P.shape[:2]
        du = np.linalg.norm(np.diff(P, axis=1), axis=2).mean(0)
        dv = np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1)
        u, v = np.concatenate([[0], np.cumsum(du)]), np.concatenate([[0], np.cumsum(dv)])
        UV = np.stack(np.meshgrid(u, v), -1).reshape(-1, 2)
        i = np.arange(r * c).reshape(r, c)
        q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
        F = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
        V = P.reshape(-1, 3)
        cr = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        if flip == "up":                                # an open sheet, such as a leaf
            flip = cr[:, 1].sum() < 0
        if flip is None:                                # a tube: face away from its middle
            mid = np.repeat(P[:, :-1].mean(1), c, 0)
            flip = np.sum(cr * (V[F[:, 0]] - mid[F[:, 0]])) < 0
        if flip:
            F, cr = F[:, ::-1], -cr
        N = np.zeros_like(V)
        for k in range(3):
            np.add.at(N, F[:, k], cr)
        N = N.reshape(r, c, 3)
        if closed:
            N[:, 0] = N[:, -1] = N[:, 0] + N[:, -1]
        for row in (0, -1):                             # a row pinched to a point shares one normal
            if np.ptp(P[row], axis=0).max() < 1e-6:
                N[row] = N[row].sum(0)
        self.chart(V, F, UV, mat, N.reshape(-1, 3), share=share)

    def tube(self, path, radii, mat, n=8, squash=1.0, caps=True, up=(0, 1, 0), power=2.0, share=None):
        """Loft round a path. radii is one number, a list, or (across, updown) pairs."""
        path = np.asarray(path, float)
        k = len(path)
        rad = np.array([(r if np.ndim(r) else (r, r * squash)) for r in (radii if np.ndim(radii) else [radii] * k)], float)
        tan = normalize(np.gradient(path, axis=0))
        side = np.cross(np.asarray(up, float), tan[0])
        if np.linalg.norm(side) < 1e-3:
            side = np.cross((0, 0, 1.0), tan[0])
        side = normalize(side)
        a = np.arange(n) / n * 2 * np.pi
        ca, sa = np.cos(a), np.sin(a)
        e = 2 / power
        ca, sa = np.sign(ca) * abs(ca) ** e, np.sign(sa) * abs(sa) ** e
        rings = []
        for i in range(k):
            side = normalize(side - tan[i] * np.dot(side, tan[i]))
            top = np.cross(tan[i], side)
            rings.append(path[i] + rad[i, 0] * ca[:, None] * side + rad[i, 1] * sa[:, None] * top)
        if caps:
            rings = [np.repeat(path[:1], n, 0), *rings, np.repeat(path[-1:], n, 0)]
        self.grid(np.array(rings), mat, share=share)

    def disc(self, c, r, n, axis, mat, share=None):
        """Flat disc facing along axis."""
        z = normalize(np.array(axis, float))
        x = normalize(np.cross(z, (0, 1, 0) if abs(z[1]) < .9 else (0, 0, 1)))
        y = np.cross(z, x)
        a = np.arange(n) / n * 2 * np.pi
        xy = np.concatenate([[[0, 0]], np.stack([np.cos(a), np.sin(a)], 1) * r])
        V = np.array(c, float) + xy[:, :1] * x + xy[:, 1:] * y
        F = [(0, i + 1, (i + 1) % n + 1) for i in range(n)]
        self.chart(V, F, xy, mat, np.repeat(z[None], n + 1, 0), share=share)

    def cyl(self, p0, p1, r0, mat, r1=None, n=12, bevel=0.0, caps=(True, True), share=None):
        """Cylinder or cone with crisp ends."""
        p0, p1 = np.array(p0, float), np.array(p1, float)
        r1 = r0 if r1 is None else r1
        z = normalize(p1 - p0)
        x = normalize(np.cross(z, (0, 1, 0) if abs(z[1]) < .9 else (0, 0, 1)))
        y = np.cross(z, x)
        a = np.arange(n) / n * 2 * np.pi
        ring = np.cos(a)[:, None] * x + np.sin(a)[:, None] * y
        b = bevel
        rows = [p0 + z * b + ring * r0, p1 - z * b + ring * r1]
        if b:
            rows = [p0 + ring * (r0 - b), *rows, p1 + ring * (r1 - b)]
        k = (lambda s: None if share is None else f"{share}:{s}")
        self.grid(rows, mat, share=k("s"))
        if caps[0]:
            self.disc(p0, r0 - b, n, -z, mat, share=k("a"))
        if caps[1]:
            self.disc(p1, r1 - b, n, z, mat, share=k("b"))

    def lathe(self, prof, mat, n=16, c=(0, 0, 0), squash=1.0, share=None):
        """Turn (radius, height) pairs round the Y axis."""
        a = np.arange(n) / n * 2 * np.pi
        P = [[(c[0] + r * np.cos(t), c[1] + y, c[2] + r * squash * np.sin(t)) for t in a] for r, y in prof]
        mid = np.mean([p[1] for p in prof])
        P = np.array(P)
        self.grid(P, mat, share=share)

    def box(self, c, s, mat, b=0.01, skip="", share=None, r=None):
        """Box with bevelled edges and flat faces. skip names faces to leave out: x X y Y z Z (capital: positive)."""
        c, h = np.array(c, float), np.array(s, float) / 2
        b = min(b, *(h * 0.9))
        for ax in range(3):
            for sg in (-1, 1):
                if ("xyz" if sg < 0 else "XYZ")[ax] in skip:
                    continue
                n = np.zeros(3)
                n[ax] = sg
                # u and v axes of this face, with u x v = n
                ua, va = [(2, 1), (0, 2), (0, 1)][ax]
                u, v = np.zeros(3), np.zeros(3)
                u[ua], v[va] = 1, 1
                if np.dot(np.cross(u, v), n) < 0:
                    u = -u
                hu, hv = h[ua], h[va]
                # a face owns the near half of each bevel, so that neighbours meet on its middle
                pts, nrm, uv = [], [], []
                for iv in range(4):
                    for iu in range(4):
                        su, sv = (-1 if iu < 2 else 1), (-1 if iv < 2 else 1)
                        ou, ov = iu in (0, 3), iv in (0, 3)
                        k = 0.3
                        x = su * (hu - (b * k if ou else b))
                        y = sv * (hv - (b * k if ov else b))
                        depth = h[ax] - b * (k if (ou or ov) else 0) * (1 if not (ou and ov) else 1.25)
                        pts.append(u * x + v * y + n * depth)
                        nrm.append(n + (u * su * 1.0 if ou else 0) + (v * sv * 1.0 if ov else 0))
                        uv.append((x, -y))
                F = []
                for iv in range(3):
                    for iu in range(3):
                        a = iv * 4 + iu
                        F += [(a, a + 1, a + 5), (a, a + 5, a + 4)]
                P, M = np.array(pts), np.array(nrm)
                if b < 0.006:                            # too small to see: plain face
                    P = np.array([u * su * hu + v * sv * hv + n * h[ax] for sv in (-1, 1) for su in (-1, 1)])
                    M, uv = np.repeat(n[None], 4, 0), [(su * hu, -sv * hv) for sv in (-1, 1) for su in (-1, 1)]
                    F = [(0, 1, 3), (0, 3, 2)]
                if r is not None:
                    P, M = P @ r.T, M @ r.T
                self.chart(P + c, F, uv, mat, M, edge=True, share=None if share is None else f"{share}:{ax}{sg}")

    def prism(self, outline, depth, mat, share=None):
        """Extrude a convex-ish (x, y) outline, listed anticlockwise, along z: centred on z = 0."""
        o = np.array(outline, float)
        n = len(o)
        import bpy  # noqa: F401  (makes mathutils importable)
        import mathutils.geometry as mg
        tri = mg.tessellate_polygon([[(*p, 0) for p in o]])
        for s in (-1, 1):
            V = np.column_stack([o, np.full(n, s * depth / 2)])
            F = np.array(tri)
            a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
            sign = np.cross(b - a, c - a)[:, 2] * s
            F[sign < 0] = F[sign < 0][:, ::-1]
            self.chart(V, F, np.column_stack([o[:, 0] * s, -o[:, 1]]), mat, np.tile((0, 0, float(s)), (n, 1)),
                       share=share and f"{share}:{s}")
        q = np.concatenate([o, o[:1]])
        u = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
        V, UV, F, N = [], [], [], []
        for i in range(n):
            d = normalize(q[i + 1] - q[i])
            k = len(V)
            for j, z in ((i, -1), (i + 1, -1), (i + 1, 1), (i, 1)):
                V.append((*q[j], z * depth / 2))
                UV.append((u[j], z * depth / 2))
                N.append((d[1], -d[0], 0))
            F += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
        self.chart(V, F, UV, mat, N, share=share and f"{share}:e")

    def triangles(self):
        return sum(len(c["F"]) for c in self.charts)

    # ------------------------------------------------------------------------ packing

    def pack(self, pad_px=3):
        seen, rects = {}, []
        for c in self.charts:
            if c["share"] is not None and c["share"] in seen:
                continue
            seen[c["share"] if c["share"] is not None else id(c)] = c
            rects.append(c)
        pad = pad_px / self.size

        def attempt(scale):
            items = []
            for c in rects:
                w, h = c["wh"] * c["density"] * scale
                turn = h > w
                items.append((min(w, h) + pad * 2, max(w, h) + pad * 2, turn, c))
            items.sort(key=lambda i: (-i[0], -i[1]))
            sky = [(0.0, 0.0, 1.0)]                      # x, y, width
            for h, w, turn, c in items:
                best = None
                for i in range(len(sky)):
                    x = sky[i][0]
                    if x + w > 1:
                        break
                    y, j, left = 0, i, w
                    while left > 1e-9:
                        y = max(y, sky[j][1])
                        left -= sky[j][2]
                        j += 1
                        if j == len(sky) and left > 1e-9:
                            y = 9
                            break
                    if y + h <= 1 and (best is None or y + h < best[0]):
                        best = (y + h, x, y)
                if best is None:
                    return False
                top, x, y = best
                c["slot"] = (x + pad, y + pad, turn, scale * c["density"])
                new = []
                for sx, sy, sw in sky:
                    if sx < x:
                        new.append((sx, sy, min(sw, x - sx)))
                    if sx + sw > x + w + 1e-9:
                        s0 = max(sx, x + w)
                        new.append((s0, sy, sx + sw - s0))
                new.append((x, top, w))
                sky = sorted(s for s in new if s[2] > 1e-9)
            return True

        area = sum(np.prod(c["wh"]) * c["density"] ** 2 for c in rects)
        hi = 1 / np.sqrt(area)
        lo = hi * 0.1
        while not attempt(lo):
            lo *= 0.6
        for _ in range(14):
            m = (lo + hi) / 2
            lo, hi = (m, hi) if attempt(m) else (lo, m)
        assert attempt(lo)
        for c in self.charts:
            ref = seen[c["share"]] if c["share"] is not None else c
            x, y, turn, s = ref["slot"]
            uv = c["UV"] * s * ref["wh"] / c["wh"]           # copies may differ a little in size
            c["st"] = (np.column_stack([uv[:, 1], uv[:, 0]]) if turn else uv) + (x, y)
            c["ppm"] = s * self.size

    # ------------------------------------------------------------------------ painting

    def paint(self, painters, ao_samples=48, ao_distance=0.5, ao_floor=0.0, ao_flat=()):
        self.pack()
        n = self.size
        self.mats = list(dict.fromkeys(c["mat"] for c in self.charts))
        P, N, UV, WH = np.zeros((n, n, 3)), np.zeros((n, n, 3)), np.zeros((n, n, 2)), np.ones((n, n, 2))
        edge, ppm, pid = np.full((n, n), 9.0), np.ones((n, n)), np.full((n, n), -1)
        for c in self.charts:
            st = c["st"] * n - 0.5
            attr = np.column_stack([c["V"], c["N"], c["UV"]])
            for f in c["F"]:
                a, b, d = st[f]
                x0, y0 = np.maximum(np.floor(st[f].min(0)).astype(int) - 1, 0)
                x1, y1 = np.minimum(np.ceil(st[f].max(0)).astype(int) + 2, n)
                den = (b[1] - d[1]) * (a[0] - d[0]) + (d[0] - b[0]) * (a[1] - d[1])
                if abs(den) < 1e-9:
                    continue
                X, Y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
                w0 = ((b[1] - d[1]) * (X - d[0]) + (d[0] - b[0]) * (Y - d[1])) / den
                w1 = ((d[1] - a[1]) * (X - d[0]) + (a[0] - d[0]) * (Y - d[1])) / den
                w = np.stack([w0, w1, 1 - w0 - w1], -1)
                hit = w.min(-1) > -0.002
                v = w[hit] @ attr[f]
                yy, xx = Y[hit], X[hit]
                P[yy, xx], N[yy, xx], UV[yy, xx] = v[:, :3], v[:, 3:6], v[:, 6:]
                pid[yy, xx], ppm[yy, xx] = self.mats.index(c["mat"]), c["ppm"]
                WH[yy, xx] = c["wh"]
                if c["edge"]:
                    uv, wh = v[:, 6:], c["wh"]
                    edge[yy, xx] = np.minimum(uv, wh - uv).min(1)
        ao = self._bake_ao(ao_samples, ao_distance) if ao_samples else np.ones((n, n))
        ao = np.maximum(ao, ao_floor)
        for m in ao_flat:                                # cloth that moves too much for baked contact shade
            if m in self.mats:
                ao[pid == self.mats.index(m)] = .97
        col, orm = np.zeros((n, n, 3)), np.ones((n, n, 3))
        high, emi, alpha = np.zeros((n, n)), np.zeros((n, n, 3)), np.ones((n, n))
        N = normalize(N)
        for i, m in enumerate(self.mats):
            k = pid == i
            ctx = dict(P=P[k], N=N[k], uv=UV[k], wh=WH[k], edge=edge[k], ao=ao[k], ppm=ppm[k])
            out = painters[m](ctx)
            col[k] = np.clip(out["color"], 0, 1)
            orm[k, 1], orm[k, 2] = np.clip(out.get("rough", 0.7), 0.05, 1), np.clip(out.get("metal", 0), 0, 1)
            high[k] = out.get("height", 0)
            emi[k] = out.get("glow", 0)
            alpha[k] = out.get("alpha", 1)
        orm[..., 0] = ao
        col *= (0.55 + 0.45 * ao)[..., None]             # a little shade in the colour too, for flat light
        gap = pid < 0
        near = ndimage.distance_transform_edt(gap, return_distances=False, return_indices=True)
        fill = lambda x: x[near[0], near[1]]
        col, orm, high, emi, ppm = map(fill, (col, orm, high, emi, ppm))
        self.maps = dict(color=col, orm=orm, normal=normal_map(high, ppm), emissive=emi)
        if alpha.min() < 0.99:
            self.maps["alpha"] = np.where(gap, 0, alpha)
        return self

    def _bake_ao(self, samples, distance):
        import bpy
        bpy.ops.wm.read_factory_settings(use_empty=True)
        V, F, S, k = [], [], [], 0
        for c in self.charts:
            V.append(c["V"])
            F.append(c["F"] + k)
            S.append(c["st"][c["F"]].reshape(-1, 2))
            k += len(c["V"])
        V, F, S = np.concatenate(V), np.concatenate(F), np.concatenate(S)
        me = bpy.data.meshes.new("m")
        me.from_pydata(V.tolist(), [], F.tolist())
        me.uv_layers.new(name="UV").data.foreach_set("uv", np.column_stack([S[:, 0], 1 - S[:, 1]]).ravel())
        me.polygons.foreach_set("use_smooth", [True] * len(F))
        me.normals_split_custom_set_from_vertices(np.concatenate([c["N"] for c in self.charts]).tolist())
        ob = bpy.data.objects.new("m", me)
        sc = bpy.context.scene
        sc.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        size = self.size // 2
        im = bpy.data.images.new("ao", size, size, float_buffer=True)
        mat = bpy.data.materials.new("m")
        mat.use_nodes = True
        me.materials.append(mat)
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = im
        mat.node_tree.nodes.active = node
        sc.world = bpy.data.worlds.new("w")
        sc.world.light_settings.distance = distance
        sc.render.engine = "CYCLES"
        sc.cycles.samples = samples
        sc.render.bake.margin = 4
        bpy.ops.object.bake(type="AO")
        px = np.array(im.pixels[:], np.float32).reshape(size, size, 4)[::-1, :, 0]
        px = ndimage.zoom(ndimage.median_filter(px, 3), 2, order=1)
        return np.clip(px, 0, 1)

    # ------------------------------------------------------------------------- export

    def save(self, folder="models", bones=None, clips=None, sockets=None, glow=1.0, double=False):
        """bones: {name: (parent, rest position)}. clips: {name: (times, {bone: (T or None, Q)})}."""
        g = Gltf()
        mat = {"name": self.name, "pbrMetallicRoughness": {
            "baseColorTexture": {"index": g.image(self.maps["color"], self.maps.get("alpha"), 88)},
            "metallicRoughnessTexture": {"index": g.image(self.maps["orm"], None, 80)}},
            "occlusionTexture": {"index": None}, "normalTexture": {"index": g.image(self.maps["normal"], None, 90)}}
        mat["occlusionTexture"]["index"] = mat["pbrMetallicRoughness"]["metallicRoughnessTexture"]["index"]
        if self.maps["emissive"].max() > 0:
            mat["emissiveTexture"] = {"index": g.image(self.maps["emissive"], None, 85)}
            mat["emissiveFactor"] = [1, 1, 1]
            mat["extensions"] = {"KHR_materials_emissive_strength": {"emissiveStrength": glow}}
            g.ext.add("KHR_materials_emissive_strength")
        if "alpha" in self.maps:
            mat |= {"alphaMode": "MASK", "alphaCutoff": 0.45}
        if double:
            mat["doubleSided"] = True
        g.j["materials"] = [mat]
        nodes = g.j["nodes"] = []
        top = {"name": self.name, "children": []}
        names = list(bones or {})
        if bones:
            base = 0
            for b in names:
                par, pos = bones[b]
                nodes.append({"name": b, "translation": [float(x) for x in pos - (bones[par][1] if par else 0)]})
            for i, b in enumerate(names):
                par = bones[b][0]
                if par:
                    nodes[names.index(par)].setdefault("children", []).append(i)
                else:
                    top["children"].append(i)
            for s, (bone, t, r) in (sockets or {}).items():
                nodes[names.index(bone)].setdefault("children", []).append(len(nodes))
                nodes.append({"name": s, "translation": [float(x) for x in t], "rotation": [float(x) for x in quat(r)]})
            ibm = np.tile(np.eye(4), (len(names), 1, 1))
            for i, b in enumerate(names):
                ibm[i, 3, :3] = -bones[b][1]             # column-major
            g.j["skins"] = [{"joints": list(range(len(names))), "skeleton": names.index(top and names[0]),
                             "inverseBindMatrices": g.accessor(ibm.reshape(-1, 16), "MAT4", 5126, None)}]
        groups = list(dict.fromkeys(c["node"] for c in self.charts))
        for nd in groups:
            cs = [c for c in self.charts if c["node"] == nd]
            V, N = np.concatenate([c["V"] for c in cs]), np.concatenate([c["N"] for c in cs])
            S, F, k = np.concatenate([c["st"] for c in cs]), [], 0
            for c in cs:
                F.append(c["F"] + k)
                k += len(c["V"])
            F = np.concatenate(F)
            V = V - self.pivots.get(nd, 0)
            at = {"POSITION": g.accessor(V, "VEC3", 5126, 34962, True), "NORMAL": g.accessor(N, "VEC3", 5126, 34962),
                  "TEXCOORD_0": g.accessor(S, "VEC2", 5126, 34962)}
            if bones:
                W = np.zeros((len(V), len(names)))
                k = 0
                for c in cs:
                    for b, w in c["weight"](c["V"]).items():
                        W[k: k + len(c["V"]), names.index(b)] += w
                    k += len(c["V"])
                J = np.argsort(-W, 1)[:, :4]
                w = np.take_along_axis(W, J, 1)
                w /= w.sum(1, keepdims=True)
                J = np.where(w > 0, J, 0)
                at["JOINTS_0"] = g.accessor(J, "VEC4", 5121, 34962)
                at["WEIGHTS_0"] = g.accessor(w, "VEC4", 5126, 34962)
            g.j.setdefault("meshes", []).append({"name": nd or self.name, "primitives": [
                {"attributes": at, "indices": g.accessor(F.ravel(), "SCALAR", 5123, 34963), "material": 0}]})
            node = {"name": nd or f"{self.name}_mesh", "mesh": len(g.j["meshes"]) - 1}
            if nd:
                node["translation"] = [float(x) for x in self.pivots[nd]]
            if bones:
                node["skin"] = 0
            top["children"].append(len(nodes))
            nodes.append(node)
        nodes.append(top)
        g.j["scenes"] = [{"nodes": [len(nodes) - 1]}]
        for name, (times, tracks) in (clips or {}).items():
            an = {"name": name, "samplers": [], "channels": []}
            ti = g.accessor(np.array(times)[:, None], "SCALAR", 5126, None, True)
            for b, (T, Q) in tracks.items():
                for path, data in (("translation", T), ("rotation", Q)):
                    if data is None:
                        continue
                    an["channels"].append({"sampler": len(an["samplers"]), "target": {"node": names.index(b), "path": path}})
                    an["samplers"].append({"input": ti, "output": g.accessor(data, f"VEC{data.shape[1]}", 5126, None)})
            g.j.setdefault("animations", []).append(an)
        out = ASSETS / folder / f"{self.name}.glb"
        g.write(out)
        allv = np.concatenate([c["V"] for c in self.charts])
        size = np.ptp(allv, axis=0)
        print(f"{self.name:12} {self.triangles():5} tris  {size[0]:.2f} x {size[1]:.2f} x {size[2]:.2f} m  "
              f"base {allv[:, 1].min():+.3f}  {out.stat().st_size / 1024:6.0f} KB", flush=True)


def normal_map(height, ppm):
    """Tangent-space normals, glTF style (green up), from heights in metres."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / 2 * ppm
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / 2 * ppm
    return normalize(np.stack([-dx, dy, np.ones_like(dx)], -1)) * 0.5 + 0.5


def to_image(a, alpha=None):
    a = np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8)
    if alpha is not None:
        a = np.dstack([a, np.clip(alpha * 255, 0, 255).astype(np.uint8)])
    return Image.fromarray(a)


class Gltf:
    def __init__(self):
        self.bin = bytearray()
        self.ext = {"EXT_texture_webp"}
        self.j = {"asset": {"version": "2.0", "generator": "Monsoon Ops artkit"}, "scene": 0,
                  "bufferViews": [], "accessors": [], "images": [], "textures": [], "samplers": [{"wrapS": 10497, "wrapT": 10497}]}

    def view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target:
            v["target"] = target
        self.bin += data
        self.j["bufferViews"].append(v)
        return len(self.j["bufferViews"]) - 1

    def accessor(self, a, kind, comp, target, bounds=False):
        a = np.asarray(a).astype({5126: "<f4", 5123: "<u2", 5121: "u1"}[comp])
        d = {"bufferView": self.view(a.tobytes(), target), "componentType": comp, "count": len(a), "type": kind}
        if bounds:
            d["min"], d["max"] = a.min(0).tolist(), a.max(0).tolist()
        self.j["accessors"].append(d)
        return len(self.j["accessors"]) - 1

    def image(self, a, alpha, quality):
        b = io.BytesIO()
        to_image(a, alpha).save(b, "WEBP", quality=quality, method=6)
        self.j["images"].append({"bufferView": self.view(b.getvalue()), "mimeType": "image/webp"})
        self.j["textures"].append({"sampler": 0, "extensions": {"EXT_texture_webp": {"source": len(self.j["images"]) - 1}}})
        return len(self.j["textures"]) - 1

    def write(self, path):
        while len(self.bin) % 4:
            self.bin.append(0)
        self.j["buffers"] = [{"byteLength": len(self.bin)}]
        self.j["extensionsUsed"] = sorted(self.ext)
        self.j["extensionsRequired"] = ["EXT_texture_webp"]
        js = json.dumps(self.j, separators=(",", ":")).encode()
        js += b" " * (-len(js) % 4)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(self.bin))
                         + struct.pack("<II", len(js), 0x4E4F534A) + js
                         + struct.pack("<II", len(self.bin), 0x004E4942) + bytes(self.bin))


# --------------------------------------------------------------------------- painters
# Each returns a function(ctx) -> color, rough, metal, height (metres), glow.

def grime(c, seed=0, amount=0.5):
    """0 to 1: dirt that gathers in corners, near the ground and in patches."""
    low = smooth(0.5, 0.0, c["P"][:, 1]) * 0.5
    return np.clip((fbm(c["P"], 5, 4, seed) - 0.45) * 2 + (1 - c["ao"]) * 0.9 + low, 0, 1) * amount


def painted(color, rust=0.35, rough=0.45, dirt=0.4, seed=1, dark="#4a2a18"):
    """Painted steel, chipped at the edges, with rust and water streaks."""
    color = rgb(color) if isinstance(color, str) else color

    def f(c):
        P = c["P"]
        n = fbm(P, 9, 5, seed)
        streak = fbm(P, 22, 3, seed + 5, (1, 0.07, 1))
        chip = smooth(0.0, 0.012, 0.011 * n * 1.6 - c["edge"]) * smooth(.35, .6, n)
        patch = smooth(0.74 - rust * 0.3, 0.80 - rust * 0.3, n * 0.75 + streak * 0.25)
        bare = np.clip(np.maximum(chip, patch), 0, 1)
        col = color * (0.82 + 0.36 * fbm(P, 2.2, 3, seed + 9))[:, None]
        col = mix(col, rgb("#6b4029") * (0.4 + 0.9 * fbm(P, 60, 3, seed + 3))[:, None], bare)
        run = smooth(.55, .8, streak) * rust * 0.9
        col = mix(col, rgb(dark), np.clip(run, 0, .7))
        g = grime(c, seed + 20, dirt)
        col = mix(col, rgb("#2b2a20"), g)
        return dict(color=col, rough=rough + 0.35 * bare + 0.25 * g + 0.1 * (n - .5), metal=0.15 * (1 - bare),
                    height=-0.0012 * bare + 0.0006 * bare * fbm(P, 90, 2, seed + 4) + 0.0004 * n)
    return f


def steel(color="#6c7072", rough=0.38, dirt=0.4, seed=2, metal=0.9):
    color = rgb(color)

    def f(c):
        n = fbm(c["P"], 30, 4, seed)
        g = grime(c, seed + 7, dirt)
        worn = smooth(0.008, 0.0, c["edge"])
        col = color * (0.8 + 0.4 * n)[:, None]
        col = mix(mix(col, rgb("#2e2921"), g), color * 1.35, worn * 0.6)
        return dict(color=col, rough=rough + 0.25 * (n - .5) + 0.35 * g, metal=metal * (1 - 0.6 * g), height=0.0003 * n)
    return f


def plain(color, rough=0.6, metal=0.0, dirt=0.3, bump=0.0006, freq=60, seed=3):
    """Rubber, plastic, leather and the like."""
    color = rgb(color)

    def f(c):
        n = fbm(c["P"], freq, 3, seed)
        g = grime(c, seed + 11, dirt)
        worn = smooth(0.006, 0.0, c["edge"])
        col = color * (0.85 + 0.3 * n)[:, None]
        return dict(color=mix(mix(col, rgb("#2b271d"), g), np.minimum(color * 1.5 + .05, 1), worn * .35),
                    rough=rough + 0.2 * (n - .5), metal=metal, height=bump * n)
    return f


def wood(color="#6b5236", along=0, seed=4, plank=None):
    """Sawn timber. along: grain axis. plank: board width, measured across the face."""
    color = rgb(color)

    def f(c):
        s = [1.0, 1.0, 1.0]
        s[along] = 0.06
        g = fbm(c["P"], 38, 4, seed, s)
        n = fbm(c["P"], 3, 3, seed + 3)
        col = color * (0.55 + 0.6 * g + 0.3 * n)[:, None]
        h = 0.0018 * g
        d = grime(c, seed + 5, 0.55)
        col = mix(col, rgb("#25271a"), d)
        worn = smooth(0.01, 0, c["edge"])
        return dict(color=mix(col, color * 1.5, worn * .35), rough=0.62 + .2 * g + .1 * d, height=h)
    return f


def lamp(color="#ffcf87"):
    color = rgb(color)
    return lambda c: dict(color=np.tile(color, (len(c["P"]), 1)), rough=0.25, glow=np.tile(color, (len(c["P"]), 1)))
