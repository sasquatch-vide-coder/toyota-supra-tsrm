"""Black leather cabin of the MK2, built around the driver's eye."""
import json
import os
import numpy as np
from shapely.geometry import box
from lib import *
from surfaces import *
from exterior import SY, arch, clear_arches, lettering

HERE = os.path.dirname(os.path.abspath(__file__))
ATLAS = json.load(open(os.path.join(HERE, "decals.json")))
XD = -0.355  # driver's centreline
WHEEL = A([XD, 0.845, -0.270])
AXIS = A([0.0, 0.400, 0.9165])
EYE = A([XD, 1.10, 0.28])


# ------------------------------------------------------------------ helpers
def faced(p):
    """Marks a sheet whose facing is certain, so the bake never turns it over."""
    p.sided = True
    return p


class Frame:
    """Local axes on a panel: x right, y up, z out towards the viewer."""

    def __init__(self, origin, normal=(0, 0, 1), up=(0, 1, 0)):
        self.o, n = A(origin, float), A(normal, float)
        n = n / np.linalg.norm(n)
        r = np.cross(A(up, float), n)
        r /= np.linalg.norm(r)
        self.M = np.column_stack([r, np.cross(n, r), n])

    def __call__(self, part, dx=0, dy=0, dz=0):
        return part.move(dx, dy, dz).xf(self.M, self.o)

    def at(self, x=0, y=0, z=0):
        return self.M @ A([x, y, z], float) + self.o

    def matrix(self):
        m = np.eye(4)
        m[:3, :3], m[:3, 3] = self.M, self.o
        return m


FLAT = Plane((0, 0, 0), (1, 0, 0), (0, 1, 0))


def rect(x0, y0, x1, y1, r=0.004, step=0.02):
    return roundpoly([(x0, y0, r), (x1, y0, r), (x1, y1, r), (x0, y1, r)], step=step)


def slab(loop, r=0.004, depth=0.012, holes=(), hole_r=None, da=0.04, segs=3, **kw):
    """Flat moulded panel in local axes with a rolled front edge."""
    return panel(FLAT, loop, holes, gap=0, hole_gap=0, r=r, depth=depth, da=da, db=da, segs=segs, **kw)


def art(name, x0, y0, x1, y1, z=0.0005, atlas=ATLAS):
    """Rectangle carrying one entry of the decal atlas."""
    x, y, w, h = atlas[name]
    s = atlas["size"]
    u0, u1, v0, v1 = x / s, (x + w) / s, 1 - (y + h) / s, 1 - y / s
    return Part([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [(0, 1, 2, 3)], [(0, 0, 1.0)] * 4, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])


def art_uv(name, p, w, h, x0=0.0, y0=0.0, atlas=ATLAS):
    """Map local x,y of a part onto an atlas entry that is w by h metres."""
    x, y, pw, ph = atlas[name]
    s = atlas["size"]
    u = (p.v[:, 0] - x0) / w
    v = (p.v[:, 1] - y0) / h
    p.uv = np.stack([(x + u * pw) / s, 1 - (y + (1 - v) * ph) / s], -1)
    return p


def body(profile, x0, x1, r=0.006, step=0.02, da=0.04):
    """Solid with a (z,y) side profile between x0 and x1, edges rounded."""
    loop = roundpoly(profile, step=step)
    hw = (x1 - x0) / 2
    out = panel(Plane((x1, 0, 0), (0, 0, -1), (0, 1, 0)), loop * A([-1, 1]), gap=0, r=r, depth=hw, da=da, db=da)
    return out + Part(out.v * A([-1, 1, 1]) + A([x0 + x1, 0, 0]), [q[::-1] for q in out.f], out.n * A([-1, 1, 1]))


def stitches(k, pts, n, pitch=0.0065, length=0.0042, w=0.0011, mat="stitch"):
    """Thread along a seam. pts and n are dense samples of the line and its normal."""
    p, n = A(pts, float), A(n, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    q = np.arange(pitch / 2, s[-1], pitch)
    c = np.stack([np.interp(q, s, p[:, i]) for i in range(3)], -1)
    e = np.stack([np.interp(q + 1e-3, s, p[:, i]) for i in range(3)], -1)
    b = np.stack([np.interp(q - 1e-3, s, p[:, i]) for i in range(3)], -1)
    m = np.stack([np.interp(q, s, n[:, i]) for i in range(3)], -1)
    m /= np.linalg.norm(m, axis=1, keepdims=True)
    t = e - b
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    side = np.cross(m, t)
    V, F, N = [], [], []
    for i in range(len(q)):
        j = len(V)
        a = c[i]
        V += [a - t[i] * length / 2, a + side[i] * w / 2, a + t[i] * length / 2, a - side[i] * w / 2, a + m[i] * w * 0.7]
        N += [-t[i] + m[i], side[i] + m[i], t[i] + m[i], -side[i] + m[i], m[i]]
        F += [(j + x, j + (x + 1) % 4, j + 4) for x in range(4)]
    P = Part(V, F, A(N) / np.linalg.norm(A(N), axis=1, keepdims=True))
    a, b_, c_ = (P.v[P.f[0][x]] for x in range(3))
    if np.cross(b_ - a, c_ - a) @ m[0] < 0:
        P.f = [f[::-1] for f in P.f]
    k.add(mat, P)


def vent(k, fr, w=0.090, h=0.080, turn=0.0, seed=1):
    """Dash outlet: bezel, dark throat, fixed blades and five turning vanes."""
    rng = np.random.default_rng(seed)
    x0, x1, y0, y1 = -w / 2 + 0.007, w / 2 - 0.017, -h / 2 + 0.007, h / 2 - 0.007
    hole = rect(x0, y0, x1, y1, 0.004, 0.01)
    k.add("hard", fr(slab(rect(-w / 2, -h / 2, w / 2, h / 2, 0.006), 0.0025, 0.010, [hole], da=0.02), dz=0.0045))
    n = len(hole)
    c = hole.mean(0)
    ring = lambda s, z: np.column_stack([c + (hole - c) * s, np.full(n, z)])
    v = np.vstack([ring(1.0, 0.003), ring(0.96, -0.034)])
    k.add("hard", fr(split(Part(v, [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]))))
    k.add("void", fr(Part([(x0, y0, -0.034), (x1, y0, -0.034), (x1, y1, -0.034), (x0, y1, -0.034)], [(0, 1, 2, 3)])))
    cx, cy, wi, hi = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
    for i in range(6):
        k.add("hard", fr(rbox(wi, 0.0014, 0.013, 0.0004, 1), cx, y0 + (i + 0.5) * hi / 6, -0.0235))
    for i in range(5):
        p = rbox(0.0021, hi - 0.001, 0.017, 0.0008, 2).xf(rot((0, 1, 0), turn + rng.uniform(-3, 3)))
        k.add("hard", fr(p, x0 + (i + 0.5) * wi / 5, cy, -0.0070))
    k.add("rubber", fr(rbox(0.0052, 0.024, 0.006, 0.0022, 3), w / 2 - 0.0085, 0.0, 0.0055))
    for i in range(8):
        k.add("hard", fr(rbox(0.0058, 0.0008, 0.0016, 0.0002, 1), w / 2 - 0.0085, -0.009 + i * 0.0026, 0.0086))


# ------------------------------------------------------------------ dashboard
def dash_z(x):
    return -0.016 * (np.abs(x) / 0.7) ** 2.4


def glass_foot(x):
    """Where the windscreen comes down to the top of the dashboard."""
    return np.interp(np.abs(x), [0, 0.2, 0.4, 0.5, 0.6, 0.65, 0.69, 0.71, 0.73], [-0.840, -0.827, -0.780, -0.743, -0.697, -0.670, -0.648, -0.634, -0.618])


def dash_loft():
    x = np.linspace(-0.722, 0.722, 160)
    # the leading edge stays inside the glass, which sweeps back towards the pillars
    lead = lambda y, z, gap: (lambda a: (a, y + 0 * a, np.maximum(z + dash_z(a), glass_foot(a) + gap)))
    pts = [(0.920, -0.850), (0.925, -0.66), (0.914, -0.475), (0.899, -0.408), (0.876, -0.393), (0.782, -0.400), (0.7705, -0.411), (0.767, -0.480)]
    f = lambda y, z: (lambda a: (a, y + 0 * a, z + dash_z(a)))
    rows = [lead(*pts[0], 0.016), lead(*pts[1], 0.070)] + [f(*p) for p in pts[2:]]
    return Loft(x, rows, [0.02, 0.08, 0.03, 0.016, 0.014, 0.006, 0.005, 0.01], sub=12).orient((0, 2), (0, 1, 0))


def hood_ring(wb, wt, y0, y1, r, z0, z1, arch=0.004):
    """Half-oval opening of the instrument hood as a function of 0..1 from lower left to lower right."""
    n1, nc, n2 = 26, 12, 40
    d = A([wb - wt, y1 - y0])
    L = np.linalg.norm(d)
    d = d / L
    th = math.acos(-d[0])  # angle between the side and the top
    t = r / math.tan(th / 2)
    top = A([-wt, y1])
    s, e = top - d * t, top + A([t, 0])
    c = s + A([d[1], -d[0]]) * r
    a0, a1 = math.atan2(*(s - c)[::-1]), math.atan2(*(e - c)[::-1])
    if a0 < 0:
        a0 += 2 * math.pi
    base = A([-wb, y0])
    left = [base + (s - base) * i / n1 for i in range(n1)]
    cor = [c + r * A([math.cos(a0 + (a1 - a0) * i / nc), math.sin(a0 + (a1 - a0) * i / nc)]) for i in range(nc)]
    mid = [e + (A([0, y1]) - e) * i / n2 for i in range(n2)]
    half = A(left + cor + mid)
    half[:, 1] += arch * np.clip(1 - (half[:, 0] / wt) ** 2, 0, 1) * (half[:, 1] > y0 + 0.6 * (y1 - y0))
    p = np.vstack([half, [[0, y1 + arch]], half[::-1] * A([-1, 1])])
    u = np.linspace(0, 1, len(p))
    z = z0 + (z1 - z0) * (p[:, 1] - y0) / (y1 - y0)
    return lambda q: (XD + np.interp(q, u, p[:, 0]), np.interp(q, u, p[:, 1]), np.interp(q, u, z))


FACE = Frame((XD, 0.790, -0.548), (0, 0.2345, 0.972))
FACE_W, FACE_H = 0.384, 0.1585


def under_glass(ring, gap=0.026, front=0.064):
    """Keep a ring of the instrument hood below the windscreen and behind the defroster outlet."""
    def f(q):
        x, y, z = ring(q)
        z = np.maximum(z, glass_foot(x) + front)
        top = 0.920 + 0.62 * (z - glass_foot(x)) - gap
        return x, np.minimum(y, top), z
    return f


def binnacle(k, D):
    u = np.linspace(0, 1, 157)
    rows = [
        hood_ring(0.1925, 0.1600, 0.788, 0.946, 0.018, -0.5475, -0.586, 0.002),
        hood_ring(0.2230, 0.1880, 0.776, 0.968, 0.026, -0.4180, -0.4480),
        hood_ring(0.2275, 0.1925, 0.772, 0.9730, 0.028, -0.4050, -0.4350),
        hood_ring(0.2410, 0.2060, 0.766, 0.9875, 0.032, -0.4020, -0.4320),
        hood_ring(0.2470, 0.2110, 0.764, 0.9925, 0.036, -0.4160, -0.4480),
        under_glass(hood_ring(0.2560, 0.2160, 0.764, 0.9880, 0.045, -0.5300, -0.5700)),
        under_glass(hood_ring(0.2480, 0.2060, 0.764, 0.9760, 0.045, -0.6050, -0.6350)),
        under_glass(hood_ring(0.2330, 0.1900, 0.764, 0.9120, 0.040, -0.7000, -0.7120)),
    ]
    H = Loft(u, rows, [0.001, 0.020, 0.005, 0.0055, 0.006, 0.04, 0.03, 0.01], sub=12).orient((0.5, 5), (0, 1, 0))
    k.add("dash", skin(H, 150, 70))
    a = np.linspace(0.02, 0.98, 500)
    ab = np.stack([a, np.full(500, 4.55)], -1)
    stitches(k, H.ev(ab) + H.normal(ab) * 0.0004, H.normal(ab))
    # floor of the hood, stepped down behind the column
    fl = Loft(np.linspace(-1, 1, 30), [lambda a: (XD + 0.196 * a, 0.7915 + 0 * a, -0.549 + 0 * a), lambda a: (XD + 0.200 * a, 0.7850 + 0 * a, -0.520 + 0 * a), lambda a: (XD + 0.234 * a, 0.7800 + 0 * a, -0.415 + 0 * a), lambda a: (XD + 0.236 * a, 0.7760 + 0 * a, -0.4020 + 0 * a), lambda a: (XD + 0.238 * a, 0.7600 + 0 * a, -0.4010 + 0 * a)], [0.001, 0.008, 0.006, 0.005, 0.001], sub=8).orient((0, 1.5), (0, 1, 0))
    k.add("dash", skin(fl, 24, 24))
    # gauge face
    c = rows[0](u)
    loc = (np.stack(c, -1) - FACE.o) @ FACE.M
    loop = loc[:, :2]
    face = panel(FLAT, loop[::2], gap=0, r=0, depth=0, da=0.03, db=0.03)
    face = art_uv("cluster", face, FACE_W, FACE_H, -FACE_W / 2, -0.001)
    k.add("decal2", FACE(face, dz=0.002))
    k.add("lens", FACE(panel(FLAT, loop[::4] * A([1.055, 1.0]), gap=0, r=0, depth=0, da=0.2, db=0.2), dz=0.026))
    # switch pods on the sloping cheeks
    for s in (-1, 1):
        fr = Frame((XD + s * 0.2185, 0.848, -0.4075), (0, 0.15, 0.99), (-s * 0.165, 0.986, 0))
        k.add("hard", fr(slab(rect(-0.0165, -0.036, 0.0165, 0.036, 0.006), 0.0035, 0.020, da=0.02), dz=0.010))
        k.add("gloss", fr(slab(rect(-0.0120, -0.004, 0.0120, 0.030, 0.003), 0.0020, 0.006, da=0.02), dz=0.0135))
        k.add("gloss", fr(slab(rect(-0.0120, -0.031, 0.0120, -0.008, 0.003), 0.0020, 0.006, da=0.02), dz=0.0125))
        x, y, w, h = ATLAS["switches"]
        p = art("switches", -0.008, -0.026, 0.008, -0.013, 0.0129)
        q = 0 if s < 0 else 2
        S = ATLAS["size"]
        p.uv[:, 0] = [(x + 20 + q * 125) / S, (x + 130 + q * 125) / S, (x + 130 + q * 125) / S, (x + 20 + q * 125) / S]
        k.add("decal2", fr(p))
    return H


def needle(length, tail):
    """Pointer in gauge axes: pivot at the origin, tip towards +x."""
    v = [(-tail, -0.0011, 0.0016), (length, -0.0009, 0.0016), (length, 0.0009, 0.0016), (-tail, 0.0011, 0.0016)]
    k = Kit("needle")
    k.add("needle", split(Part(v, [(0, 1, 2, 3)])))
    return k


def dashboard(k):
    D = dash_loft()
    # trimmed around the instrument hood, which has its own floor and cheeks
    a0, a1, b1 = D.a[0], D.a[-1], D.b[-1]
    cut = [(a0, 0), (a1, 0), (a1, b1), (XD + 0.218, b1), (XD + 0.218, 1.45), (XD - 0.218, 1.45), (XD - 0.218, b1), (a0, b1)]
    edge = shapely.segmentize(shapely.LineString(A(cut + cut[:1]) * A([1, 0.06])), 0.012)
    k.add("dash", panel(D, (A(edge.coords)[:-1] / A([1, 0.06]))[::-1], gap=0, r=0, depth=0, da=0.022, db=0.010))
    # apron that closes the corners between the dash, the foot of the windscreen and the cowl
    x = np.linspace(0.40, 0.720, 40)
    z = np.maximum(-0.850 + dash_z(x), glass_foot(x) + 0.016) + 0.004
    apron = Grid(np.stack([np.stack([x, np.full(40, y), z - d], -1) for y, d in ((0.9165, 0.0), (0.9070, 0.012), (0.8960, 0.030), (0.8780, 0.060), (0.8550, 0.095))], 1)).orient((0.5, 0.5), (0, 1, 0))
    k.add("hard", split(skin(apron, 40, 12), 60), mirror=True)
    # stitched seam below the top roll, broken by the instrument hood
    for x0, x1 in ((-0.708, -0.606), (-0.102, 0.708)):
        a = np.linspace(x0, x1, 300)
        ab = np.stack([a, np.full(300, 3.62)], -1)
        stitches(k, D.ev(ab) + D.normal(ab) * 0.0003, D.normal(ab))
    H = binnacle(k, D)
    on = lambda x, y: D.find([(x, y)], (0, 1), (4, 5.2))
    for i, x in enumerate((-0.6545, -0.046, 0.0915, 0.6545)):
        w = 0.082 if abs(x) > 0.5 else 0.094
        ab = on(x, 0.829)
        vent(k, Frame(D.ev(ab)[0] - D.normal(ab)[0] * 0.001, D.normal(ab)[0]), w, 0.078, 0 if abs(x) > 0.5 else (6 if x < 0 else -4), i + 3)
    # side window demisters and windscreen outlet
    for s in (-1, 1):
        ab = D.find([(0.657 * s, -0.470 + dash_z(0.657))], (0, 2), (1.2, 2.9))
        fr = Frame(D.ev(ab)[0], D.normal(ab)[0], (0, 0, -1))
        k.add("hard", fr(slab(rect(-0.040, -0.011, 0.040, 0.011, 0.003), 0.0012, 0.006, [rect(-0.036, -0.0075, 0.036, 0.0075, 0.002)], da=0.03), dz=0.0022))
        k.add("void", fr(slab(rect(-0.037, -0.0085, 0.037, 0.0085, 0.002), 0, 0, da=0.05), dz=0.0006))
        for i in range(5):
            k.add("hard", fr(rbox(0.0016, 0.015, 0.004, 0.0004, 1).xf(rot((0, 0, 1), -18 * s)), -0.024 + i * 0.012, 0, 0.0016))
    for i in range(-32, 33):
        x = i * 0.0165
        if abs(x) < 0.012:
            continue
        ab = D.find([(x, max(-0.742 + dash_z(x), glass_foot(x) + 0.038))], (0, 2), (0.2, 2.0))
        k.add("void", Frame(D.ev(ab)[0] + D.normal(ab)[0] * 0.0004, D.normal(ab)[0], (0, 0, -1))(slab(rect(-0.0062, -0.0125, 0.0062, 0.0125, 0.002), 0, 0, da=0.05)))
    lower_dash(k, D)
    stack(k)
    return D


def lower_dash(k, D):
    lo = lambda y, z: (lambda a: (a, y + 0 * a, z + dash_z(a)))
    # driver's knee panel
    x = np.linspace(-0.722, -0.092, 70)
    K = Loft(x, [lo(0.7665, -0.440), lo(0.7655, -0.405), lo(0.758, -0.3965), lo(0.690, -0.3965), lo(0.632, -0.4100), lo(0.594, -0.4450), lo(0.588, -0.55)], [0.002, 0.004, 0.006, 0.03, 0.02, 0.012, 0.01], sub=10).orient((-0.4, 3), (0, 0, 1))
    k.add("hard", skin(K, 60, 60))
    f = lambda pts, step=0.012: K.find(roundpoly(pts, step=step), (0, 1), (2, 4.6))
    k.add("carpet", panel(K, f([(-0.700, 0.738, 0.006), (-0.608, 0.738, 0.006), (-0.612, 0.650, 0.006), (-0.694, 0.640, 0.006)]), off=0.0012, gap=0, r=0.002, depth=0.004, da=0.02, db=0.2))
    k.add("hard", panel(K, f([(-0.590, 0.747, 0.006), (-0.520, 0.747, 0.006), (-0.520, 0.700, 0.006), (-0.590, 0.700, 0.006)]), off=0.0050, gap=0, r=0.0025, depth=0.008, da=0.02, db=0.2))
    fr = on_surface(K, -0.555, 0.7235, (2, 4.6))
    k.add("gloss", fr(split(lathe([(0, 0.013), (0.0085, 0.013), (0.0098, 0.0118), (0.0100, 0.004), (0.0135, 0.0035), (0.0135, 0.0)], 28))))
    # passenger side: lower panel and glovebox
    x = np.linspace(0.160, 0.722, 60)
    P = Loft(x, [lo(0.7665, -0.450), lo(0.7650, -0.412), lo(0.756, -0.405), lo(0.660, -0.405), lo(0.612, -0.425), lo(0.590, -0.4600), lo(0.586, -0.56)], [0.002, 0.004, 0.005, 0.02, 0.02, 0.012, 0.01], sub=10).orient((0.4, 3), (0, 0, 1))
    k.add("hard", skin(P, 56, 60))
    g = lambda pts, step=0.012: P.find(roundpoly(pts, step=step), (0, 1), (1.6, 4.4))
    box_ = g([(0.182, 0.7585, 0.006), (0.592, 0.7585, 0.006), (0.592, 0.664, 0.008), (0.566, 0.634, 0.010), (0.222, 0.634, 0.010), (0.190, 0.664, 0.008)])
    crown = lambda ab: 0.014 + 0.004 * np.exp(-((P.ev(ab)[:, 1] - 0.706) / 0.010) ** 2)
    latch = g(rect_t(0.340, 0.7225, 0.434, 0.7505, 0.005), 0.008)
    k.add("dash", panel(P, box_, [latch], hole_gap=0, off=0.0, offset=crown, gap=0.004, r=0.006, depth=0.020, da=0.03, db=0.08))
    c = on_surface(P, 0.387, 0.7365, (1.6, 4.4)).o
    fr = Frame(c, (0, 0.03, 1))
    k.add("hard", fr(slab(rect(-0.048, -0.0145, 0.048, 0.0145, 0.005), 0.0015, 0.012, [rect(-0.039, -0.0095, 0.039, 0.0095, 0.003)], da=0.03), dz=0.0158))
    k.add("void", fr(slab(rect(-0.040, -0.0105, 0.040, 0.0105, 0.003), 0, 0, da=0.05), dz=0.004))
    k.add("hard", fr(rbox(0.030, 0.017, 0.009, 0.002), 0, 0, 0.010))
    k.add("chrome", fr(split(lathe([(0, 0.0012), (0.0042, 0.0012), (0.0052, 0.0)], 18)), 0, 0, 0.0146))
    k.add("carpet", panel(P, g([(0.612, 0.742, 0.006), (0.702, 0.742, 0.006), (0.694, 0.640, 0.006), (0.604, 0.652, 0.006)]), off=0.0012, gap=0, r=0.002, depth=0.004, da=0.02, db=0.2))
    fr = on_surface(P, 0.330, 0.6175, (1.6, 4.4))
    k.add("void", fr(slab(rect(-0.05, -0.006, 0.05, 0.006, 0.003), 0, 0, da=0.05), dz=0.0008))
    for i in range(7):
        k.add("hard", fr(rbox(0.0018, 0.012, 0.004, 0.0004, 1), -0.042 + 0.014 * i, 0, 0.001))


def on_surface(S, x, y, br):
    ab = S.find([(x, y)], (0, 1), br)
    return Frame(S.ev(ab)[0], S.normal(ab)[0])


def rect_t(x0, y0, x1, y1, r):
    return [(x0, y0, r), (x1, y0, r), (x1, y1, r), (x0, y1, r)]


def stack(k):
    """Heater panel, stereo and the tray that runs into the tunnel console."""
    x0, x1 = -0.092, 0.140
    k.add("hard", body([(-0.47, 0.768, 0.0), (-0.392, 0.768, 0.004), (-0.378, 0.700, 0.004), (-0.336, 0.580, 0.006), (-0.262, 0.550, 0.010), (-0.258, 0.524, 0.010), (-0.292, 0.440, 0.04), (-0.350, 0.300, 0.03), (-0.352, 0.250, 0.0), (-0.60, 0.250, 0.0), (-0.60, 0.768, 0.0)], x0, x1, 0.007))
    cx = (x0 + x1) / 2
    up = A([0, 0.068, -0.014])
    fr = Frame((cx, 0.734, -0.3848), np.cross((1, 0, 0), up), up)
    w = 0.108
    k.add("hard", fr(slab(rect(-w - 0.005, -0.0325, w + 0.005, 0.0325, 0.004), 0.0018, 0.006, [rect(-w, -0.0285, w, 0.0285, 0.002)], da=0.05), dz=0.0045))
    k.add("decal2", fr(art("climate", -w, -0.0285, w, 0.0285, 0.0028)))
    for px, py in ((196, 60), (742, 60), (60, 252), (560, 252), (846, 252)):
        x, y = -w + px / 1120 * 2 * w, 0.0285 - py / 308 * 0.057
        k.add("chrome", fr(rbox(0.0055, 0.0120, 0.009, 0.0012, 2), x, y, 0.0068))
        k.add("gloss", fr(rbox(0.0010, 0.0100, 0.001, 0.0, 1), x, y, 0.0113))
    # stereo fascia
    up = A([0, 0.120, -0.042])
    fr = Frame((cx, 0.640, -0.357), np.cross((1, 0, 0), up), up)
    h, wd = 0.0575, 0.112
    rx0, rx1, ry0, ry1 = -0.048, 0.103, -0.0525, 0.0530
    k.add("hard", fr(slab(rect(-wd, -h, wd, h, 0.006), 0.004, 0.022, [rect(rx0, ry0, rx1, ry1, 0.003)], da=0.03), dz=0.013))
    k.add("decal2", fr(art("radio", rx0, ry0, rx1, ry1, 0.0085)))
    kx = lambda px: rx0 + px / 1000 * (rx1 - rx0)
    ky = lambda py: ry1 - py / 700 * (ry1 - ry0)
    knob = lambda r, d: split(lathe([(0, d), (r * 0.80, d), (r * 0.92, d - 0.0008), (r, d - 0.002), (r, 0.001), (r * 1.15, 0.0)], 36))
    k.add("chrome", fr(knob(0.0078, 0.013), kx(116), ky(548), 0.0085))
    k.add("chrome", fr(knob(0.0042, 0.010), kx(246), ky(618), 0.0085))
    k.add("chrome", fr(knob(0.0042, 0.010), kx(340), ky(618), 0.0085))
    k.add("gloss", fr(rbox(0.0008, 0.0055, 0.0006, 0, 1), kx(116), ky(548) + 0.0045, 0.0217))
    for i in range(3):
        k.add("hard", fr(rbox(0.0125, 0.0078, 0.004, 0.001, 2), kx(710 + i * 106), ky(172), 0.0098))
    # cigar lighter and air-conditioning button
    for y, mat, r in ((0.026, "chrome", 0.0118), (-0.022, "hard", 0.0112)):
        k.add("gloss", fr(split(lathe([(0.0125, 0.012), (0.0150, 0.0145), (0.0185, 0.0150), (0.0200, 0.0130)], 40)), -0.080, y))
        k.add("void", fr(split(lathe([(0, 0.0125), (0.0128, 0.0125)], 32)), -0.080, y))
        k.add(mat, fr(split(lathe([(0, 0.0245), (r - 0.0026, 0.0245), (r - 0.0008, 0.0236), (r, 0.0215), (r, 0.012)], 36)), -0.080, y))
    # tray lid
    up = A([0, 0.030, -0.074])
    fr = Frame((cx, 0.567, -0.299), np.cross((1, 0, 0), up), up)
    k.add("dash", fr(slab(rect(-0.108, -0.034, 0.108, 0.034, 0.006), 0.004, 0.010, da=0.03), dz=0.0055))


# ------------------------------------------------------------------ steering
def steering_wheel():
    k = Kit("steering")
    n = 128
    t = np.arange(n) * 2 * math.pi / n
    R = 0.1865
    ring = np.stack([R * np.cos(t), R * np.sin(t), 0 * t], -1)
    # finger grips swell where the spokes meet the rim
    grip = np.zeros(n)
    for a in (-38, -142):
        d = np.abs((np.degrees(t) - a + 180) % 360 - 180)
        grip += np.exp(-((d / 17) ** 4)) * 0.14
    k.add("rimleather", split(sweep(ring, circle(0.0142, 18, 0.0156), np.tile([0, 0, 1.0], (n, 1)), closed=True, scale=1 + grip), 60))
    a = np.linspace(0, 2 * math.pi, 900)
    d = np.stack([np.cos(a), np.sin(a), 0 * a], -1)
    stitches(k, d * (R - 0.0128) + A([0, 0, 0.0078]), -d * 0.82 + A([0, 0, 0.55]), 0.0072, 0.0052, 0.0012)
    # spokes sweep from the hub out to the rim with a broad root
    for s in (1, -1):
        p = [(0.050 * s, -0.046, 0.006), (0.086 * s, -0.070, 0.004), (0.118 * s, -0.093, 0.001), (0.147 * s, -0.115, -0.001)]
        q = smoothline3(p, 24)
        k.add("hard", split(sweep(q, rrect(0.050, 0.015, 0.006, 5)[::-1], np.tile([0, 0, 1.0], (24, 1)), scale=np.interp(np.linspace(0, 1, 24), [0, 0.35, 1], [1.25, 0.94, 0.80])), 40))
    # hub shell and horn pad
    out = lambda g: roundpoly([(-0.070 - g, 0.052 + g, 0.016), (0.070 + g, 0.052 + g, 0.016), (0.096 + g, -0.050, 0.018), (0.074 + g, -0.074 - g, 0.018), (-0.074 - g, -0.074 - g, 0.018), (-0.096 - g, -0.050, 0.018)], step=0.006)
    crown = lambda ab: 0.0050 * (1 - (ab[:, 0] / 0.1) ** 2) - 0.10 * np.clip(-0.045 - ab[:, 1], 0, 1)
    S = Plane((0, 0, 0.050), (1, 0, 0), (0, 1, 0))
    k.add("dash", panel(S, out(0.0), gap=0, r=0.013, depth=0.058, da=0.012, db=0.012, segs=7, offset=crown))
    inn = roundpoly([(-0.058, 0.044, 0.006), (0.058, 0.044, 0.006), (0.076, -0.044, 0.007), (-0.076, -0.044, 0.007)], step=0.006)
    k.add("dash", panel(S, inn, gap=0, r=0.0035, depth=0.007, da=0.012, db=0.012, segs=4, offset=lambda ab: crown(ab) + 0.0040))
    for i in range(6):
        y = -0.0195 - i * 0.0030
        w = 0.058 + (0.044 - y) * 0.2045 - 0.005
        xx = np.linspace(-w, w, 24)
        z = 0.050 + 0.0040 + 0.0050 * (1 - (xx / 0.1) ** 2)
        k.add("hard", split(sweep(np.stack([xx, np.full(24, y), z], -1), rrect(0.0014, 0.0022, 0.0004, 1), (0, 0, 1)), 40))
    b = art("wheelbadge", 0.010, -0.0355, 0.066, -0.0185)
    b.v[:, 2] = 0.050 + 0.0040 + 0.0050 * (1 - (b.v[:, 0] / 0.1) ** 2) + 0.0016
    k.add("decal2", b)
    k.add("gloss", split(prism(rect(0.009, -0.0365, 0.067, -0.0175, 0.001), 0.004, 0.0004, 1).move(0, 0, 0.0505), 40))
    k.add("hard", split(lathe([(0.050, 0.002), (0.056, -0.004), (0.056, -0.040), (0.0, -0.040)], 40)))
    return k


def smoothline3(p, n):
    p = A(p, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    from scipy.interpolate import CubicSpline

    f = CubicSpline(s, p)
    return f(np.linspace(0, s[-1], n))


def column(k):
    fr = Frame(WHEEL, AXIS)
    path = [(0, 0.000, -0.040), (0, 0.000, -0.10), (0, 0.002, -0.17), (0, 0.004, -0.25)]
    k.add("hard", fr(split(sweep(path, rrect(0.118, 0.100, 0.022, 6), (0, 1, 0), scale=[0.86, 1.0, 1.06, 1.08]), 40)))
    k.add("void", fr(rbox(0.122, 0.0012, 0.18, 0, 1), 0, 0.0, -0.15))
    # stalks: lighting on the left, wipers on the right
    for s in (-1, 1):
        a, b = A([0.050 * s, 0.006, -0.068]), A([0.176 * s, 0.028, -0.052])
        st = Frame(a, b - a, (0, 0, 1))
        L = np.linalg.norm(b - a)
        prof = [(0, L), (0.0085, L), (0.0104, L - 0.0015), (0.0108, L - 0.006), (0.0108, L - 0.030), (0.0088, L - 0.032), (0.0088, L - 0.035), (0.0100, L - 0.036), (0.0098, L - 0.056), (0.0070, L - 0.062), (0.0052, L - 0.085), (0.0062, 0.0), (0.0110, -0.004)]
        p = st(split(lathe(prof, 28), 30))
        k.add("gloss", fr(p))
        for i in range(14):
            q = rot((0, 0, 1), i * 360 / 14)
            k.add("hard", fr(st(rbox(0.0010, 0.0010, 0.020, 0, 1).move(0.0108, 0, L - 0.018).xf(q))))
        for z0, z1 in ((L - 0.0505, L - 0.0495), (L - 0.0425, L - 0.0415)):
            k.add("piping", fr(st(split(lathe([(0.0101, z1), (0.0101, z0)], 28)))))
        k.add("rubber", fr(rbox(0.012, 0.030, 0.030, 0.004), 0.058 * s, 0.005, -0.070))
    # ignition lock and key
    c = Frame(WHEEL + A([0.082, -0.062, -0.085]), (0.42, 0.10, 0.90))
    k.add("hard", c(split(lathe([(0.0, 0.0), (0.0150, 0.0), (0.0185, -0.004), (0.0195, -0.06)], 32))))
    k.add("chrome", c(split(lathe([(0, 0.0022), (0.0105, 0.0022), (0.0122, 0.0004)], 32))))
    k.add("chrome", c(rbox(0.0024, 0.0085, 0.020, 0.0006, 1), 0, 0, 0.012))
    k.add("rubber", c(rbox(0.0062, 0.024, 0.024, 0.0025, 3), 0, 0, 0.032))
    return fr


# ------------------------------------------------------------------ console
def console(k):
    w = 0.094
    k.add("hard", body([(-0.300, 0.440, 0.02), (-0.262, 0.492, 0.012), (0.108, 0.498, 0.02), (0.132, 0.560, 0.012), (0.150, 0.576, 0.010), (0.500, 0.576, 0.012), (0.515, 0.540, 0.010), (0.515, 0.250, 0), (-0.31, 0.250, 0)], -w, w, 0.009))
    k.add("leather", rbox(0.178, 0.036, 0.352, 0.014, 5).move(0, 0.590, 0.330))
    zz = np.linspace(0.166, 0.494, 160)
    for s in (-1, 1):
        stitches(k, np.stack([np.full(160, 0.0785 * s), np.full(160, 0.6083), zz], -1), np.tile([0, 1.0, 0], (160, 1)))
    shifter(k, Frame((0, 0.4965, -0.115), (0, 1, 0.014), (0, 0, -1)), ATLAS)
    # switch plate, ashtray and handbrake between lever and armrest
    fr = Frame((0.032, 0.4985, 0.050), (0, 1, 0.014), (0, 0, -1))
    k.add("gloss", fr(slab(rect(-0.046, -0.040, 0.046, 0.034, 0.006), 0.002, 0.005, da=0.05), dz=0.0030))
    for i in range(2):
        k.add("hard", fr(rbox(0.030, 0.050, 0.010, 0.003), -0.022 + i * 0.044, -0.004, 0.0045))
    hb = smoothline3([(-0.052, 0.500, -0.010), (-0.052, 0.520, 0.045), (-0.052, 0.534, 0.110), (-0.052, 0.548, 0.150)], 16)
    k.add("hard", split(sweep(hb, rrect(0.026, 0.030, 0.010, 5), (0, 1, 0), scale=np.linspace(0.80, 1.0, 16)), 40))
    k.add("chrome", split(lathe([(0, 0.010), (0.0045, 0.009), (0.0050, 0.0), (0.0050, -0.01)], 18)).move(-0.052, 0.552, 0.154))


def shifter(k, top, atlas):
    """Gear lever with its gathered leather boot, standing on the frame top."""
    ring = rect(-0.066, -0.108, 0.066, 0.108, 0.014)
    hole = rect(-0.052, -0.094, 0.052, 0.094, 0.012)
    k.add("gloss", top(slab(ring, 0.003, 0.008, [hole], da=0.05), dz=0.0050))
    # gathered leather boot
    n = 72
    rows = []
    hs = np.linspace(0, 1, 34)
    for h in hs:
        e = (1 - h) ** 1.5
        w_, d_ = 0.013 + 0.0405 * e, 0.013 + 0.082 * e
        q = rrect(2 * w_, 2 * d_, min(w_, d_) * (0.35 + 0.63 * h), 17)
        fold = 1 + 0.085 * np.sin(h * 5.0 * 2 * math.pi) * np.sin(math.pi * min(1, h * 1.35)) ** 0.8
        crease = 1 + 0.03 * np.sin(np.linspace(0, 2 * math.pi, len(q), endpoint=False) * 9 + h * 4) * np.sin(math.pi * h)
        rows.append(np.column_stack([q[:, 0] * fold * crease, q[:, 1] * fold * crease - 0.004 * h, np.full(len(q), 0.001 + 0.082 * h)]))
    m = len(rows[0])
    f = [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for i in range(len(rows) - 1) for j in range(m)]
    k.add("leather", top(split(Part(np.vstack(rows), f), 80)))
    k.add("chrome", top(split(lathe([(0.0056, 0.078), (0.0056, 0.118)], 20)), 0, -0.004))
    k.add("gloss", top(split(lathe([(0.0145, 0.080), (0.0135, 0.090), (0.0065, 0.092)], 28)), 0, -0.004))
    kn = [(0.0, 0.1780), (0.0135, 0.1775), (0.0185, 0.1755), (0.0222, 0.1710), (0.0240, 0.1630), (0.0236, 0.1530), (0.0212, 0.1400), (0.0172, 0.1270), (0.0140, 0.1180), (0.0128, 0.1140), (0.0060, 0.1130)]
    k.add("rimleather", top(split(lathe(kn, 48), 50), 0, -0.004))
    disc = panel(FLAT, circle(0.0128, 36), gap=0, r=0, depth=0, da=1, db=1)
    k.add("decal2", top(art_uv("shift", disc, 0.0265, 0.0265, -0.01325, -0.01325, atlas), 0, -0.004, 0.1784))
    a = np.linspace(0, 1, 40)
    for s in (1, -1):
        r_ = np.interp(a, [0, 0.2, 0.45, 1], [0.0140, 0.0214, 0.0242, 0.0190])
        p = np.stack([s * r_, 0 * a, 0.118 + 0.0565 * a], -1)
        q = Part(p, [], np.tile([s, 0, 0.0], (40, 1)))
        q = top(q, 0, -0.004)
        stitches(k, q.v, q.n, 0.0055, 0.0036, 0.0010)


# ------------------------------------------------------------------ seats
def pleat(s, n, depth):
    """Upholstery channels: rounded pads between tight stitched valleys."""
    return depth * (np.abs(np.sin(math.pi * n * s)) ** 0.42 - 1)


def wrapped(G, back):
    """Carries a padded face round both its sides to the line back (z,y) and in behind it, so no edge is left open."""
    t = A([0.10, 0.28, 0.50, 0.72, 0.88, 0.965, 1.0, 1.01, 1.01, 1.0])
    r = A([0.0, -0.002, -0.003, -0.002, 0.0, 0.003, 0.010, 0.024, 0.048, 0.080])
    sides = []
    for E in (G[:, 0], G[:, -1]):
        w = np.abs(E[:, :1])
        x = np.sign(E[:, :1]) * (w - np.minimum(r, w * 0.6))
        sides.append(np.dstack([x, E[:, None, 1:] + (back[:, None, ::-1] - E[:, None, 1:]) * t[None, :, None]]))
    return np.concatenate([sides[0][:, ::-1], G, sides[1]], 1)


def cushion(path, widths, section, pleats, s0, s1, back, seam=0.0055, ns=150, tuck=None):
    """Upholstered surface. path (z,y) runs up the middle; section lists (u, height); back (s,z,y) is where the sides end."""
    p = smoothline(path, 0.016, 0.004)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    s /= s[-1]
    q = np.linspace(0, 1, ns)
    P = np.stack([np.interp(q, s, p[:, i]) for i in (0, 1)], -1)
    t = np.gradient(P, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    nrm = np.stack([t[:, 1], -t[:, 0]], -1)
    if nrm[ns // 3] @ A([-1, 1]) < 0:
        nrm = -nrm
    W_ = smooth1(*zip(*widths), 0.055, 0.005)(q)
    U = np.r_[np.linspace(-0.92, -0.62, 16), np.linspace(-0.60, -0.50, 9), np.linspace(-0.46, 0.46, 19), np.linspace(0.50, 0.60, 9), np.linspace(0.62, 0.92, 16)]
    hs = PchipInterpolator(*zip(*section))
    G = np.empty((ns, len(U), 3))
    inside = 1 / (1 + np.exp((np.abs(U) - 0.555) / 0.006))
    side = np.exp(-(((np.abs(U) - 0.575) / 0.020) ** 2))
    for i in range(ns):
        act = float(s0 < q[i] < s1)
        amp = tuck(q[i]) if tuck else 1.0
        h = hs(np.abs(U)) * amp - seam * side
        if act:
            h = h + inside * pleat((q[i] - s0) / (s1 - s0), pleats, 0.0075)
        elif abs(q[i] - s0) < 0.012 or abs(q[i] - s1) < 0.012:
            h = h - inside * 0.004
        G[i, :, 0] = W_[i] * np.sign(U) * np.minimum(np.abs(U) * 1.10, 1)
        G[i, :, 1] = P[i, 1] + nrm[i, 1] * h
        G[i, :, 2] = P[i, 0] + nrm[i, 0] * h
    b = A(back)
    return Grid(wrapped(G, np.stack([PchipInterpolator(b[:, 0], b[:, i])(q) for i in (1, 2)], -1)), a=q)


def grid_part(g, na=None, nb=None):
    n, m = g.G.shape[:2]
    ab = np.stack(np.meshgrid(g.a, g.b, indexing="ij"), -1).reshape(-1, 2)
    f = [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for i in range(n - 1) for j in range(m - 1)]
    return Part(g.G.reshape(-1, 3), f if g.flip > 0 else [q[::-1] for q in f], g.normal(ab))


BASE = [(0.165, 0.436), (0.060, 0.448), (-0.120, 0.468), (-0.265, 0.488), (-0.322, 0.474), (-0.340, 0.430), (-0.335, 0.360)]
BACK = [(0.105, 0.452), (0.150, 0.500), (0.210, 0.630), (0.275, 0.770), (0.335, 0.900), (0.352, 0.938), (0.385, 0.950), (0.415, 0.935)]
# where the upholstery meets the seat pan and the back shell
BASE_REAR = [(0, 0.165, 0.365), (0.174, 0.060, 0.365), (0.47, -0.120, 0.365), (0.71, -0.250, 0.365), (0.807, -0.285, 0.362), (0.884, -0.300, 0.360), (1, -0.310, 0.355)]
BACK_REAR = [(0, 0.185, 0.415), (0.107, 0.215, 0.455), (0.339, 0.275, 0.595), (0.588, 0.340, 0.735), (0.82, 0.392, 0.865), (0.90, 0.402, 0.893), (1, 0.412, 0.905)]


def seat():
    """Front sport seat, centred on x=0."""
    k = Kit("seat")
    base = cushion(BASE, [(0, 0.236), (0.5, 0.262), (0.82, 0.262), (1, 0.250)], [(0, 0.0), (0.42, 0.0015), (0.55, 0.008), (0.60, 0.014), (0.70, 0.040), (0.79, 0.052), (0.88, 0.038), (0.95, -0.010)], 9, 0.07, 0.83, BASE_REAR,
                   tuck=lambda s: 1 - 0.35 * smoothstep(0.80, 0.95, s)).orient((0.4, 0.5), (0, 1, 0))
    k.add("leather", grid_part(base))
    back = cushion(BACK, [(0, 0.225), (0.25, 0.262), (0.62, 0.262), (0.80, 0.215), (1, 0.200)], [(0, 0.0), (0.40, 0.002), (0.55, 0.012), (0.60, 0.020), (0.70, 0.058), (0.79, 0.074), (0.88, 0.052), (0.95, -0.005)], 13, 0.10, 0.84, BACK_REAR,
                   tuck=lambda s: 0.55 + 0.45 * smoothstep(0.0, 0.25, s) - 0.45 * smoothstep(0.62, 0.82, s)).orient((0.4, 0.5), (0, 0.4, -1))
    k.add("leather", grid_part(back))
    # shoulder wings either side of the headrest
    d = A([0, 0.905, 0.425])
    for s in (1, -1):
        c = A([0.158 * s, 0.835, 0.322])
        t = np.linspace(0, 1, 15)
        path = c + np.outer(t * 0.250, d) + np.outer(-0.022 * s * t**2, [1.0, 0, 0])
        size = np.interp(t, [0, 0.12, 0.35, 0.65, 0.85, 0.95, 1], [0.70, 0.94, 1.03, 0.93, 0.76, 0.56, 0.30])
        k.add("leather", split(sweep(path, rrect(0.100, 0.118, 0.038, 7), np.cross((1, 0, 0), d), scale=size), 80))
    # headrest on two posts
    M = rot((1, 0, 0), 22)
    h = rbox(0.232, 0.158, 0.098, 0.042, 7).xf(M).move(0, 1.052, 0.3825)
    k.add("leather", h)
    k.add("chrome", tube([(0.045, 0.91, 0.345), (0.045, 1.02, 0.385)], 0.005, 12), tube([(-0.045, 0.91, 0.345), (-0.045, 1.02, 0.385)], 0.005, 12))
    # moulded back shell, pocket and side hardware
    sh = [(0.150, 0.360, 0.03), (0.215, 0.370, 0.03), (0.300, 0.540, 0.05), (0.420, 0.840, 0.06), (0.440, 0.930, 0.03), (0.405, 0.948, 0.03), (0.352, 0.905, 0.03), (0.245, 0.660, 0.05), (0.130, 0.440, 0.03)]
    k.add("hard", body(sh, -0.215, 0.215, 0.014))
    k.add("hard", body([(-0.300, 0.385, 0.02), (0.170, 0.360, 0.03), (0.170, 0.318, 0.01), (-0.300, 0.330, 0.01)], -0.225, 0.225, 0.012))
    for s in (1, -1):
        k.add("hard", body([(0.060, 0.345, 0.02), (0.205, 0.345, 0.03), (0.215, 0.430, 0.04), (0.165, 0.475, 0.03), (0.105, 0.440, 0.03)], 0.232 * s - 0.011, 0.232 * s + 0.011, 0.006))
        k.add("steel", rbox(0.028, 0.022, 0.60, 0.004, 2).move(0.190 * s, 0.285, -0.06))
        kn = lathe([(0, 0.017), (0.020, 0.017), (0.0235, 0.0145), (0.0240, 0.0)], 12, "x")
        k.add("hard", split(kn if s > 0 else kn.mirror(), 30).move(0.243 * s, 0.392, 0.135))
    return k


def rear_seat(k, base_pleats=13, back_pleats=13, rests=True):
    under = [(0, 1.080, 0.340), (0.198, 0.980, 0.340), (0.48, 0.840, 0.340), (0.669, 0.760, 0.340), (0.76, 0.740, 0.335), (0.861, 0.735, 0.330), (1, 0.730, 0.310)]
    behind = [(0, 1.130, 0.420), (0.101, 1.155, 0.470), (0.364, 1.200, 0.630), (0.595, 1.235, 0.770), (0.726, 1.250, 0.840), (0.793, 1.255, 0.860), (0.859, 1.260, 0.860), (1, 1.265, 0.800)]
    for s in (1, -1):
        b = cushion([(1.080, 0.425), (0.980, 0.432), (0.840, 0.452), (0.745, 0.462), (0.705, 0.440), (0.695, 0.390), (0.700, 0.320)], [(0, 0.270), (1, 0.285)], [(0, 0.0), (0.55, 0.004), (0.62, 0.006), (0.80, 0.022), (0.92, 0.010)], base_pleats, 0.06, 0.80, under, ns=130).orient((0.4, 0.5), (0, 1, 0))
        p = grid_part(b)
        p.v[:, 0] += 0.3 * s
        k.add("leather", p)
        c = cushion([(1.045, 0.440), (1.070, 0.500), (1.125, 0.660), (1.175, 0.800), (1.200, 0.880), (1.235, 0.905), (1.275, 0.890), (1.285, 0.80)], [(0, 0.262), (0.5, 0.268), (0.85, 0.248), (1, 0.225)], [(0, 0.0), (0.55, 0.005), (0.62, 0.010), (0.78, 0.030), (0.92, 0.012)], back_pleats, 0.06, 0.72, behind, ns=130).orient((0.4, 0.5), (0, 0.4, -1))
        p = grid_part(c)
        p.v[:, 0] += 0.272 * s
        k.add("leather", p)
        if rests:
            k.add("leather", rbox(0.235, 0.062, 0.085, 0.028, 5).xf(rot((1, 0, 0), 12)).move(0.272 * s, 0.908, 1.232))


# ------------------------------------------------------------------ doors
def door_surface():
    z = np.linspace(-0.690, 0.655, 140)
    arm = lambda q: 0.30 + 0.70 * smoothstep(-0.56, -0.20, q)
    drop = lambda q: -0.020 * smoothstep(-0.20, -0.60, q)
    lift = lambda q: 0.0105 * (q + 0.02)
    f = lambda y, x, push=0.0, tilt=0.0: (lambda q: (x - push * arm(q), y + lift(q) + tilt * drop(q), q))
    rows = [
        f(0.876, 0.790), f(0.878, 0.744), f(0.870, 0.722), f(0.846, 0.7135), f(0.802, 0.7135), f(0.7945, 0.7245), f(0.7900, 0.7290), f(0.7300, 0.7325), f(0.6600, 0.7325, 0, 1.0),
        f(0.6550, 0.7285, 0.012, 1.0), f(0.6520, 0.7225, 0.044, 1.0), f(0.6410, 0.7200, 0.058, 1.0), f(0.6100, 0.7200, 0.058, 1.4), f(0.5850, 0.7220, 0.050, 1.8), f(0.5710, 0.7270, 0.030, 2.0), f(0.5640, 0.7300, 0.004, 2.0), f(0.5550, 0.7310, 0.0, 2.0), f(0.3600, 0.7400), f(0.3000, 0.7500), f(0.2920, 0.775),
    ]
    sg = [0.004, 0.010, 0.014, 0.018, 0.010, 0.004, 0.004, 0.03, 0.010, 0.006, 0.010, 0.012, 0.02, 0.012, 0.006, 0.004, 0.004, 0.03, 0.012, 0.004]
    return Loft(z, rows, sg, sub=10).orient((0, 3.5), (-1, 0, 0))


def doors(k):
    D = door_surface()
    part = lambda mat, b0, b1, n: k.add(mat, skin(D, 100, n, br=(b0, b1)), mirror=True)
    part("dash", 0, 5.3, 42)
    part("dash", 5.3, 15.6, 80)
    part("carpet", 15.6, 19, 26)
    f = lambda pts, br=(5.6, 9.5), step=0.012: D.find(roundpoly(pts, step=step), SY, br)
    # grey insert with a rounded nose
    ins = [(0.640, 0.7985, 0.006), (-0.470, 0.7865, 0.012), (-0.505, 0.742, 0.030), (-0.440, 0.672, 0.040), (-0.20, 0.6655), (0.640, 0.6735, 0.006)]
    lat = rect_t(-0.312, 0.716, -0.222, 0.770, 0.006)
    k.add("insert", panel(D, f(ins), [f(lat, step=0.008)], off=0.0030, gap=0, hole_gap=0, r=0.0030, depth=0.006, da=0.03, db=0.25), mirror=True)
    # padded elbow panel
    pad = [(0.560, 0.7300, 0.012), (0.100, 0.7255, 0.03), (0.020, 0.6825, 0.02), (0.030, 0.6745, 0.004), (0.560, 0.6795, 0.010)]
    k.add("insert", panel(D, f(pad), off=0.0085, gap=0, r=0.0055, depth=0.010, da=0.03, db=0.25), mirror=True)
    # release lever
    c = D.find([(-0.267, 0.743)], SY, (5.6, 9.5))
    for s in (1, -1):
        o = D.ev(c)[0] * A([s, 1, 1])
        fr = Frame(o, (-s, 0.04, 0))
        k.add("gloss", fr(slab(rect(-0.043, -0.026, 0.043, 0.026, 0.006), 0.003, 0.012, [rect(-0.034, -0.018, 0.034, 0.018, 0.004)], da=0.04), dz=0.0075))
        k.add("void", fr(slab(rect(-0.035, -0.019, 0.035, 0.019, 0.004), 0, 0, da=0.05), dz=0.0035))
        k.add("hard", fr(slab(rect(-0.026, -0.0125, 0.020, 0.0125, 0.003), 0.002, 0.006, [rect(-0.016, -0.007, 0.012, 0.007, 0.002)], da=0.04), dz=0.0095))
        # pull strap recess, courtesy lamp and reflector on the armrest face
        a = D.ev(D.find([(0.190, 0.6120)], SY, (11, 13)))[0] * A([s, 1, 1])
        fa = Frame(a, (-s, 0.03, 0))
        k.add("hard", fa(slab(rect(-0.205, -0.0135, 0.205, 0.0135, 0.003), 0.002, 0.006, [rect(-0.040, 0.000, 0.040, 0.0095, 0.003)], da=0.06), dz=0.0045))
        k.add("void", fa(slab(rect(-0.041, -0.001, 0.041, 0.0105, 0.003), 0, 0, da=0.05), dz=0.0014))
        q = s
        k.add("redlens", fa(rbox(0.030, 0.024, 0.006, 0.0015, 2), -0.246 * q, 0, 0.0020))
        k.add("clearlens", fa(rbox(0.030, 0.024, 0.006, 0.0015, 2), -0.2155 * q, 0, 0.0020))
        for z in (-0.045, 0.265):
            b = D.ev(D.find([(z, 0.6345)], SY, (10.5, 12.5)))[0] * A([s, 1, 1])
            k.add("rubber", Frame(b, (-s, 0.25, 0))(split(lathe([(0, 0.0014), (0.0062, 0.0014), (0.0072, 0.0)], 20))))
        # window switches on top of the driver's armrest
        t = D.ev(D.find([(-0.120, 0.690)], (2, 0), (9.6, 10.6)))[0] * A([s, 1, 1])
        ft = Frame(t, (0, 1, 0), (0, 0, -1))
        k.add("gloss", ft(slab(rect(-0.014, -0.062, 0.014, 0.062, 0.004), 0.0015, 0.004, da=0.05), dz=0.0030))
        for i in range(2 if s < 0 else 1):
            k.add("hard", ft(rbox(0.017, 0.030, 0.006, 0.002, 2), 0, -0.025 + 0.044 * i, 0.0045))
    # map pocket and carpet binding
    z = np.linspace(-0.640, 0.640, 200)
    ab = D.find(np.stack([z, np.full(200, 0.5450) - 0.03 * smoothstep(-0.2, -0.62, z)], -1), SY, (15.6, 17))
    k.add("hard", sweep(D.ev(ab) + D.normal(ab) * 0.002, rrect(0.006, 0.007, 0.0025, 3), D.normal(ab)), mirror=True)
    pk = [(-0.620, 0.505, 0.008), (-0.080, 0.525, 0.008), (-0.080, 0.330, 0.010), (-0.580, 0.330, 0.020)]
    k.add("carpet", panel(D, f(pk, (15.7, 17.6)), off=0.011, gap=0, r=0.004, depth=0.010, da=0.04, db=0.12), mirror=True)
    rim = f(pk[:2], (15.7, 17.6)) if False else D.find(np.stack([np.linspace(-0.612, -0.088, 60), np.linspace(0.5055, 0.5245, 60)], -1), SY, (15.7, 17.6))
    k.add("rimleather", sweep(D.ev(rim) + D.normal(rim) * 0.0135, rrect(0.010, 0.006, 0.0025, 3), D.normal(rim)), mirror=True)
    # mirror sail and grab handle root at the front of the glass
    k.add("hard", split(plaque([(0.760, 0.880, -0.585), (0.752, 0.880, -0.408), (0.716, 0.972, -0.470), (0.724, 0.958, -0.520)], (0.018, 0, 0))), mirror=True)
    return D


def wheel_boxes(k, line, zc, yc=0.33, x=0.487):
    """Trim over the rear wheelhouses, where they bulge into the cabin beside the seat.
    line (z,y) is the wheel opening, x how close to the middle the trim comes."""
    d = line[(line[:, 1] > 0.29) & (line[:, 0] < zc + 0.03)] - A([zc, yc])
    d = d[np.argsort(d[:, 0])]
    rows = [(0.765, 1.09), (0.680, 1.09), (x + 0.113, 1.085), (x + 0.058, 1.06), (x + 0.021, 0.995), (x + 0.004, 0.90), (x, 0.70), (x, 0.10)]
    G = np.stack([np.column_stack([np.full(len(d), a), yc + d[:, 1] * s, zc + d[:, 0] * s]) for a, s in rows], 1)
    p = skin(Grid(G).orient((0.3, 0.85), (-1, 0, 0)), 90, 80)
    k.add("insert", faced(p), faced(p.mirror()))


def tail_wall(k, x, foot, top, z0, z1):
    """Trim that closes the load bay under the hatch, from its floor up to top(x)."""
    u, v = np.meshgrid(np.linspace(-x, x, 90), np.linspace(0, 1, 16), indexing="ij")
    g = Grid(np.stack([u, foot + (top(u) - foot) * v, z0 + (z1 - z0) * v], -1)).orient((0.5, 0.5), (0, 0, -1))
    k.add("hard", faced(skin(g, 90, 16)))


def quarters(k, C):
    """Rear side trims, wheel boxes, load floor and tail trim."""
    z = np.linspace(0.655, 2.085, 90)
    bx = lambda q: 0.744 - 0.012 * smoothstep(1.2, 2.0, q)
    lid = lambda q: 0.888 + 0.010 * smoothstep(0.7, 1.4, q)
    rows = [lambda q: (bx(q) + 0.004, lid(q), q), lambda q: (bx(q), lid(q), q), lambda q: (bx(q) - 0.022, lid(q) - 0.010, q), lambda q: (bx(q) - 0.030, lid(q) - 0.060, q), lambda q: (bx(q) - 0.020, lid(q) - 0.085, q), lambda q: (bx(q) - 0.016, 0.62 + 0 * q, q), lambda q: (bx(q) - 0.010, 0.30 + 0 * q, q)]
    Q = Loft(z, rows, [0.004, 0.010, 0.016, 0.015, 0.006, 0.03, 0.01], sub=10).orient((1, 3), (-1, 0, 0))
    k.add("dash", skin(Q, 70, 30, br=(0, 4.0)), mirror=True)
    k.add("insert", clear_arches(skin(Q, 140, 44, br=(4.0, 6))), mirror=True)
    wheel_boxes(k, arch("R", 1.0), 1.295)
    k.add("dash", rbox(0.085, 0.045, 0.40, 0.014, 4).move(0.690, 0.640, 0.90), mirror=True)
    # load bay
    f = Grid(np.stack(np.meshgrid(np.linspace(1.24, 2.09, 30), np.linspace(-0.735, 0.735, 44), indexing="ij"), -1)[..., [1, 1, 0]] * A([1, 0, 1]) + A([0, 0.715, 0]), b=np.linspace(0, 1, 44)).orient((0.5, 0.5), (0, 1, 0))
    k.add("carpet", faced(skin(f, 30, 44)))
    k.add("carpet", split(Part([(-0.52, 0.720, 1.262), (0.52, 0.720, 1.262), (0.52, 0.885, 1.292), (-0.52, 0.885, 1.292)], [(0, 1, 2, 3)])))
    k.add("hard", rbox(1.46, 0.20, 0.02, 0.006).move(0, 0.80, 2.098))
    tail_wall(k, 0.73, 0.700, lambda x: 0.900 + 0 * x, 2.0865, 2.0865)
    # carpeted wheel boxes
    k.add("carpet", rbox(0.21, 0.11, 0.60, 0.05, 5).move(0.655, 0.755, 1.46), mirror=True)


def floor(k, half=0.745, clear=clear_arches, wall=0.90):
    zs, xs = np.linspace(-0.80, 1.05, 110), np.linspace(-half, half, 90)
    Z, X = np.meshgrid(zs, xs, indexing="ij")
    y = 0.262 + 0.34 * smoothstep(-0.56, -0.80, Z) + 0.150 * (1 - smoothstep(0.095, 0.150, np.abs(X))) * (1 - 0.3 * smoothstep(-0.56, -0.8, Z)) + 0.11 * smoothstep(0.62, 0.72, Z) + 0.05 * smoothstep(0.66, 0.74, np.abs(X))
    g = Grid(np.stack([X, y, Z], -1)).orient((0.4, 0.3), (0, 1, 0))
    k.add("carpet", faced(clear(skin(g, 110, 90))))
    k.add("carpet", split(Part([(-half, 0.58, -0.80), (half, 0.58, -0.80), (half, wall, -0.70), (-half, wall, -0.70)], [(0, 1, 2, 3)])))
    for s in (1, -1):
        c = 0.385 * s
        q = rect(c - 0.215, -0.36, c + 0.215, 0.30, 0.05)
        S = Plane((0, 0.272, 0), (1, 0, 0), (0, 0, -1))
        k.add("carpet", panel(S, q * A([1, -1]) , gap=0, r=0.004, depth=0.012, da=0.05, db=0.05))
        k.add("rubber", rbox(0.055, 0.020, 1.28, 0.006, 2).move((half + 0.007) * s, 0.318, -0.02))
    # pedals
    for x, w, y, z in ((-0.500, 0.052, 0.400, -0.600), (-0.395, 0.056, 0.400, -0.600), (-0.275, 0.044, 0.365, -0.635)):
        h = 0.060 if w > 0.05 else 0.135
        fr = Frame((x, y, z), (0, 0.42, 0.90))
        k.add("rubber", fr(rbox(w, h, 0.012, 0.004, 2)))
        for i in range(5):
            k.add("rubber", fr(rbox(w - 0.010, 0.003, 0.003, 0.001, 1), 0, (i - 2) * h / 6, 0.0065))
        k.add("under", tube([(x, y, z - 0.006), (x, y + 0.13, z - 0.055), (x, y + 0.28, z - 0.05)], 0.007, 10))


# ------------------------------------------------------------------ roof
def inner(S, poly, off, da=0.035, db=0.12):
    """Lining on the inside of the shell, facing the occupants."""
    out = []
    for g in getattr(poly, "geoms", [poly]):
        if g.geom_type != "Polygon" or g.area < 1e-3:
            continue
        sc = lambda c: shapely.segmentize(shapely.LineString(A(c) * A([1, 0.12])), 0.018)
        lp = lambda c: A(sc(c).coords)[:-1] / A([1, 0.12])
        p = panel(S, lp(g.exterior.coords), [lp(h.coords) for h in g.interiors], gap=0, r=0, depth=0, off=off, da=da, db=db)
        out.append(Part(p.v, [q[::-1] for q in p.f], -p.n))
        out[-1].sided = True
    return out


def lining(k, C, glass):
    B = C.b[-1]
    flip = lambda ab: np.column_stack([ab[:, 0], B - ab[:, 1]])[::-1]
    cut = [glass["door"], glass["quarter"], flip(glass["door"]), flip(glass["quarter"]), glass["screen"], glass["hatch"]]
    shell = box(-0.70, 6.25, 2.045, B - 6.25)
    scr = Polygon(glass["screen"]).buffer(0)
    shell = shell.difference(box(-0.95, 9.9, -0.60, B - 9.9))
    for c in cut:
        shell = shell.difference(Polygon(c).buffer(0))
    roof = Polygon([(-0.02, 9.6), (1.075, 9.6), (1.075, B - 9.6), (-0.02, B - 9.6), (-0.10, B - 10.6), (-0.30, B - 11.2), (-0.30, 11.2), (-0.10, 10.6)])
    for p in inner(C, shell.intersection(roof), -0.020, 0.04, 0.25):
        k.add("headliner", p)
    for p in inner(C, shell.difference(roof), -0.014, 0.025, 0.10):
        k.add("pillar", p)
    # closes the corner between pillar foot, screen and dash
    k.add("pillar", rbox(0.10, 0.03, 0.16, 0.012, 3).move(0.668, 0.914, -0.590), mirror=True)
    on = lambda x, z, d=0.0: C.ev(C.find([(z, x)], TOPV_, (10.0, B - 10.0)))[0] + C.normal(C.find([(z, x)], TOPV_, (10.0, B - 10.0)))[0] * d
    # sun visors, map lamp console and mirror
    for s in (1, -1):
        a, b = on(0.33 * s, -0.150, -0.032), on(0.33 * s, 0.010, -0.036)
        n = np.cross(b - a, (1.0, 0, 0))
        n = n if n[1] < 0 else -n
        fr = Frame((a + b) / 2, n, a - b)
        k.add("headliner", fr(rbox(0.375, 0.152, 0.017, 0.0075, 4)))
        k.add("piping", tube([(0.145 * s, *((a + (b - a) * 0.08)[1:])), (0.520 * s, *((a + (b - a) * 0.08)[1:]))], 0.0045, 10))
    c = on(0, -0.045, -0.034)
    fr = Frame(c, (0, -1, 0.10), (0, 0, -1))
    k.add("headliner", fr(rbox(0.135, 0.130, 0.036, 0.010, 4)))
    k.add("gloss", fr(slab(rect(-0.050, -0.046, 0.050, 0.030, 0.006), 0.0015, 0.004, da=0.05), dz=0.0198))
    k.add("clearlens", fr(rbox(0.036, 0.026, 0.004, 0.0015, 2), -0.024, 0.008, 0.021), fr(rbox(0.036, 0.026, 0.004, 0.0015, 2), 0.024, 0.008, 0.021))
    for x in (-0.030, 0.0, 0.030):
        k.add("hard", fr(rbox(0.016, 0.011, 0.007, 0.002, 2), x, -0.032, 0.021))
    m = REAR_MIRROR
    top = on(0, -0.148, -0.012)
    k.add("headliner", rbox(0.050, 0.020, 0.050, 0.006, 3).move(*top))
    k.add("gloss", tube(smoothline3([top, top + A([0, -0.030, -0.018]), m.at(0, 0.010, -0.040), m.at(0, 0, -0.022)], 14), 0.0055, 12))
    rear_mirror(k, m)
    # belts hang from the B-pillars
    for s in (1, -1):
        pts = smoothline3([(0.655 * s, 1.085, 0.640), (0.690 * s, 0.93, 0.635), (0.700 * s, 0.70, 0.615), (0.702 * s, 0.36, 0.600)], 30)
        k.add("belt", split(sweep(pts, rrect(0.0018, 0.046, 0.0006, 1), np.tile([0, 0.05, 1.0], (30, 1))), 60))
        k.add("hard", rbox(0.022, 0.060, 0.062, 0.008, 3).move(0.652 * s, 1.092, 0.640))
        k.add("hard", rbox(0.024, 0.062, 0.030, 0.006, 3).move(0.112 * s, 0.500, 0.170))
        k.add("redlens", rbox(0.014, 0.004, 0.020, 0.001, 1).move(0.112 * s, 0.532, 0.170))


def rear_mirror(k, m, wide=1.0):
    """Housing and glass of the inside mirror on frame m. The game draws the reflection."""
    w = 0.118 * wide
    q = lambda g: roundpoly([(-w - g, -0.024 - g, 0.020), (w + g, -0.024 - g, 0.020), (w - 0.012 + g, 0.034 + g, 0.022), (0.012 - w - g, 0.034 + g, 0.022)], step=0.010)
    k.add("gloss", m(panel(FLAT, q(0.004), [q(-0.0025)], gap=0, hole_gap=0, r=0.0028, depth=0.022, da=0.03, db=0.03), dz=0.003))
    bk = q(0.004)
    v = np.vstack([np.column_stack([bk * s, np.full(len(bk), z)]) for s, z in ((1.0, -0.018), (0.93, -0.027), (0.70, -0.033))])
    n = len(bk)
    k.add("gloss", m(split(Part(v, [(i + j * n, i + (j + 1) * n, (i + 1) % n + (j + 1) * n, (i + 1) % n + j * n) for j in range(2) for i in range(n)] + [tuple(range(2 * n, 3 * n))[::-1]]), 50)))
    k.add("hard", m(rbox(0.026, 0.014, 0.010, 0.003, 2), 0, -0.034, -0.004))
    p = panel(FLAT, q(-0.002), gap=0, r=0, depth=0, da=1, db=1)
    lo, hi = p.v.min(0), p.v.max(0)
    p.uv = np.stack([1 - (p.v[:, 0] - lo[0]) / (hi[0] - lo[0]), (p.v[:, 1] - lo[1]) / (hi[1] - lo[1])], -1)
    k.add("rearview", m(p, dz=0.0012))


TOPV_ = (2, 0)
REAR_MIRROR = Frame((0.0, 1.178, -0.165), (-0.323, -0.092, 0.942))


def assemble(k, C, glass):
    """Fixed cabin parts go into k; returns the moving kits with their frames."""
    dashboard(k)
    column(k)
    console(k)
    doors(k)
    quarters(k, C)
    floor(k)
    rear_seat(k)
    lining(k, C, glass)
    s = seat()
    for x in (XD, -XD):
        for m, ps in s.parts.items():
            for p in ps:
                k.add(m, p.move(x))
    hub = lambda px, py: Frame(FACE.at((px / 2048 - 0.5) * FACE_W, (1 - py / 846) * FACE_H - 0.001, 0.003), FACE.M[:, 2], FACE.M[:, 1])
    return {
        "steering": (steering_wheel(), Frame(WHEEL, AXIS).matrix()),
        "tach": (needle(0.0600, 0.009), hub(615, 418).matrix()),
        "speedo": (needle(0.0600, 0.012), hub(1418, 418).matrix()),
    }
