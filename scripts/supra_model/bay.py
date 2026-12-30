"""Engine bay of the MK2 and its 5M-GE, laid out from photos of unrestored cars.

Seen from the driver's seat: exhaust, air cleaner and washer tank on the right; intake chamber,
distributor, battery and brakes on the left. x runs to the right, y up, z towards the tail.
"""
import numpy as np
import shapely
from lib import *
from surfaces import *
import exterior as E
import interior as I
from materials import material

Z0, Z1 = -1.700, -1.030  # front and rear of the cylinder head
ZC, LEN = (Z0 + Z1) / 2, Z1 - Z0
CAM = 0.100  # each cam cover from the centreline
PLUGS = [Z0 + 0.085 + i * (LEN - 0.17) / 5 for i in range(6)]


def finishes():
    m = material
    m("cast", (0.46, 0.46, 0.45), 0.5, 0.6)
    m("alu", (0.66, 0.66, 0.65), 0.32, 0.9)
    m("valve", (0.020, 0.020, 0.021), 0.5)
    m("cad", (0.52, 0.42, 0.22), 0.34, 0.8)
    m("iron", (0.10, 0.075, 0.060), 0.75, 0.4)
    m("shield", (0.42, 0.41, 0.39), 0.42, 0.85)
    m("hose", (0.024, 0.024, 0.025), 0.6)
    m("lead", (0.075, 0.077, 0.085), 0.5)
    m("tank", (0.56, 0.62, 0.42), 0.4)
    m("plastic", (0.62, 0.61, 0.54), 0.45)
    m("tan", (0.40, 0.31, 0.15), 0.5)
    m("green", (0.03, 0.30, 0.14), 0.5)
    m("wire", (0.35, 0.02, 0.015), 0.5)
    m("red", (0.50, 0.018, 0.014), 0.45)
    m("yellow", (0.75, 0.42, 0.02), 0.45)


# ------------------------------------------------------------------ builders
def strip(*rows, closed=False):
    """Sheet between rows of points."""
    R = A(rows, float)
    m, n = R.shape[:2]
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(m - 1) for j in range(n if closed else n - 1)]
    return split(Part(R.reshape(-1, 3), f), 40)


def curve(pts, n=40):
    return I.smoothline3(pts, n)


def pipe(k, mat, pts, r, n=40, sides=14):
    k.add(mat, split(tube(curve(pts, n), r, sides), 50))


def turned(profile, at, axis="z", n=40):
    return split(lathe(profile, n, axis)).move(*at)


def bolt(k, at, axis="y", r=0.006, mat="steel"):
    k.add(mat, turned([(0, r * 0.9), (r * 0.86, r * 0.9), (r, r * 0.6), (r, 0), (r * 1.5, 0), (r * 1.5, -r * 0.4)], at, axis, 6 if r > 0.004 else 8))


def words(text, size, at, across=(1, 0, 0), up=(0, 0, -1), depth=0.0022):
    x, y = A(across, float), A(up, float)
    p = E.lettering(text, size, depth)
    c = (p.v.min(0) + p.v.max(0)) / 2
    return p.move(-c[0], -c[1], -p.v[:, 2].min()).xf(np.column_stack([x, y, np.cross(x, y)]), at)


def length(p):
    p = A(p, float)
    return np.linalg.norm(np.diff(p, axis=0), axis=1).sum()


def facing(at, d):
    """Frame whose z axis points along d."""
    d = A(d, float) / np.linalg.norm(d)
    return I.Frame(at, d, (0, 1, 0) if abs(d[1]) < 0.9 else (0, 0, -1))


def spun(k, mat, profile, at, d, n=28):
    k.add(mat, facing(at, d)(split(lathe(profile, n))))


def clamp(k, at, d, r, mat="shield", w=0.008):
    fr = facing(at, d)
    k.add(mat, fr(split(lathe([(r - 0.001, -w / 2), (r + 0.0014, -w / 2), (r + 0.0014, w / 2), (r - 0.001, w / 2)], 24))))
    k.add(mat, fr(rbox(0.014, 0.008, w * 0.9, 0.001, 1), 0, r + 0.0045, 0))


def hose(k, pts, r, clamps=(1, 1), mat="hose", sides=14):
    p = curve(pts, max(10, int(length(pts) / 0.014)))
    k.add(mat, split(tube(p, r, sides), 50))
    if clamps[0]:
        clamp(k, p[1], p[2] - p[0], r)
    if clamps[1]:
        clamp(k, p[-2], p[-1] - p[-3], r)


def lead(k, pts, r=0.0044, mat="lead", sides=8):
    k.add(mat, split(tube(curve(pts, max(12, int(length(pts) / 0.012))), r, sides), 60))


def bellows(k, pts, r, pitch=0.0125, depth=0.065, share=(0.0, 1.0), taper=1.0, sides=26):
    """Ribbed intake hose; share gives the ribbed part of its length."""
    n = max(16, int(length(curve(pts, 60)) / pitch * 6))
    p = curve(pts, n)
    t = np.linspace(0, 1, n)
    on = smoothstep(share[0] - 0.01, share[0] + 0.02, t) * (1 - smoothstep(share[1] - 0.02, share[1] + 0.01, t))
    s = (1 + (taper - 1) * t) * (1 + depth * on * np.sign(np.cos(t * n / 6 * 2 * math.pi)) * np.abs(np.cos(t * n / 6 * 2 * math.pi)) ** 0.6)
    k.add("hose", split(sweep(p, circle(r, sides), (0, 1, 0), scale=s), 50))
    return p


def extrude(profile, zs, scales=None, centre=None):
    """Solid along z from an (x, y) outline; scales shrink it towards centre for rounded ends."""
    q = A(profile, float)
    if _area(q) < 0:
        q = q[::-1]
    c = q.mean(0) if centre is None else A(centre, float)
    zs = A(zs, float)
    s = np.ones(len(zs)) if scales is None else A(scales, float)
    n = len(q)
    v = np.vstack([np.column_stack([c + (q - c) * b, np.full(n, z)]) for z, b in zip(zs, s)])
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(zs) - 1) for j in range(n)]
    f += [tuple(range(n))[::-1], tuple((len(zs) - 1) * n + j for j in range(n))]
    return split(Part(v, f), 32)


def _area(q):
    x, y = q[:, 0], q[:, 1]
    return (x * np.roll(y, -1) - np.roll(x, -1) * y).sum()


def soft(z0, z1, r, m=4):
    """Stations and scales for extrude with ends rounded by r on a body about 0.1 wide."""
    t = np.linspace(0, math.pi / 2, m + 1)
    a = z0 + r * (1 - np.sin(t))
    b = 1 - r * (1 - np.cos(t)) / 0.055
    z = np.r_[a[::-1], z1 - (a - z0)]
    s = np.r_[b[::-1], b]
    return z, s


def sticker(k, fr, w, h, mat="decalfill", rows=3, seed=1, ink="decal"):
    """Printed label: a plate with lines of small print."""
    rng = np.random.default_rng(seed)
    k.add(mat, fr(rbox(w, h, 0.0006, 0.0, 1)))
    for i in range(rows):
        y = h * (0.5 - (i + 0.8) / (rows + 0.6))
        x = -w * 0.44
        while x < w * 0.36:
            l = min(rng.uniform(0.10, 0.30) * w, w * 0.44 - x)
            k.add(ink, fr(rbox(l * 0.9, h / rows * 0.36, 0.0003, 0.0, 1), x + l / 2, y, 0.0004))
            x += l + 0.02 * w


def plug(k, at, d, mat="yellow", size=(0.018, 0.014, 0.026)):
    """Wiring connector with the start of its loom."""
    fr = facing(at, d)
    k.add(mat, fr(rbox(*size, 0.002, 2)), fr(rbox(size[0] * 1.14, size[1] * 1.14, 0.004, 0.001, 1), 0, 0, -size[2] * 0.2))
    k.add("hose", fr(split(lathe([(0.0060, size[2] / 2), (0.0050, size[2] / 2 + 0.012), (0, size[2] / 2 + 0.013)], 10))))


# ------------------------------------------------------------------ body around the engine
def shell(k, F, hl):
    p = F.ev(hl)
    o = np.argsort(p[:, 2])
    top = lambda z: np.interp(z, p[o, 2], p[o, 1])
    out = lambda z: np.interp(z, p[o, 2], p[o, 0])
    z = np.linspace(-2.03, -0.80, 90)
    tower = smoothstep(-1.60, -1.42, z) * (1 - smoothstep(-1.21, -1.03, z))
    ledge = 0.612 + 0.108 * tower
    # gutter for the hood seal, then the apron down to the frame rail
    rows = [
        [out(z) - 0.004, top(z) - 0.012, z], [out(z) - 0.010, top(z) - 0.030, z], [out(z) - 0.022, top(z) - 0.033, z], [out(z) - 0.046, top(z) - 0.033, z],
        [out(z) - 0.052, top(z) - 0.040, z], [out(z) - 0.058, np.minimum(top(z) - 0.075, ledge + 0.030), z], [out(z) - 0.074, ledge + 0.004, z], [0.560 + 0 * z, ledge, z],
        [0.505 + 0 * z, ledge - 0.010, z], [0.486 + 0 * z, ledge - 0.030, z], [0.474 + 0 * z, 0.50 + 0.06 * tower, z], [0.468 + 0 * z, 0.27 + 0 * z, z],
    ]
    k.add("paint", strip(*[np.stack(r, -1) for r in rows]), mirror=True)
    for q in np.linspace(-1.80, -0.92, 7):
        for s in (1, -1):
            bolt(k, (s * (out(q) - 0.033), top(q) - 0.032, q))
    # rubber seal along both gutters and across the cowl
    q = np.linspace(-1.83, -0.88, 50)
    k.add("rubber", split(sweep(np.stack([out(q) - 0.0485, top(q) - 0.030, q], -1), circle(0.0045, 8)), 60), mirror=True)
    k.add("rubber", split(sweep([(x, 0.892 - 0.012 * (x / 0.66) ** 2, -0.872) for x in np.linspace(-0.66, 0.66, 40)], circle(0.0095, 10)), 60))
    # firewall, pressed in two steps
    k.add("paint", rbox(1.40, 0.62, 0.012, 0.004, 2).move(0, 0.575, -0.868), rbox(1.02, 0.018, 0.012, 0.005, 3).move(0, 0.772, -0.877), rbox(1.02, 0.018, 0.012, 0.005, 3).move(0, 0.846, -0.877))
    k.add("pad", rbox(0.92, 0.26, 0.014, 0.006, 2).move(0.03, 0.610, -0.881))
    k.add("rubber", I.Frame((0.02, 0.809, -0.875), (0, 0, -1))(I.slab(rrect(0.115, 0.036, 0.017, 6), 0.004, 0.008), dz=0.008))
    plate = I.Frame((-0.245, 0.809, -0.8755), (0, 0, -1))
    sticker(k, plate, 0.085, 0.046, "alu", 4, 5)
    for x, y in ((-0.038, 0.019), (0.038, 0.019), (-0.038, -0.019), (0.038, -0.019)):
        k.add("steel", plate(split(lathe([(0, 0.0016), (0.0018, 0.0012), (0.0024, 0.0)], 8)), x, y, 0.0002))
    k.add("under", strip([(-0.48, 0.262, -2.02), (0.48, 0.262, -2.02)], [(-0.48, 0.262, -0.86), (0.48, 0.262, -0.86)]))
    # strut towers: broad domes that grow out of the aprons
    for s in (1, -1):
        at = (0.562 * s, 0.706, -1.315)
        dome = [(0, 0.074), (0.046, 0.074), (0.050, 0.080), (0.074, 0.080), (0.088, 0.074), (0.102, 0.056), (0.113, 0.026), (0.122, -0.010), (0.132, -0.080)]
        p = split(lathe(I.smoothline3([(a, b, 0) for a, b in dome[3:]], 16)[:, :2].tolist()[::-1] + dome[2::-1], 64, "y"), 24).move(*at)
        low = np.abs(p.v[:, 0]) > 0.59  # under the apron, where the tire needs the room
        p.v[low, 1] = np.maximum(p.v[low, 1], 0.694)
        k.add("paint", p)
        k.add("rubber", turned([(0, 0.094), (0.016, 0.094), (0.020, 0.090), (0.026, 0.0895), (0.036, 0.084), (0.045, 0.074)], at, "y", 36))
        k.add("steel", turned([(0, 0.106), (0.006, 0.106), (0.0075, 0.103), (0.0075, 0.092)], at, "y", 6))
        for a in (20, 140, 260):
            c = (at[0] + 0.062 * math.cos(math.radians(a)), 0.787, at[2] + 0.062 * math.sin(math.radians(a)))
            bolt(k, c, r=0.0075, mat="cad")
            k.add("cad", turned([(0, 0.016), (0.0036, 0.016), (0.0040, 0.014), (0.0040, 0.0)], c, "y", 10))
    # radiator support: a wide pressed panel with two bracket tabs, and the hood latch in front
    zs = [-1.978, -1.984, -1.996, -2.002, -2.040, -2.048, -2.060, -2.068, -2.070]
    ys = [0.640, 0.660, 0.664, 0.658, 0.652, 0.656, 0.652, 0.642, 0.560]
    x = np.linspace(-0.436, 0.436, 60)
    swage = smoothstep(0.40, 0.36, np.abs(x))
    k.add("paint", strip(*[np.stack([x, y + (0.006 * (1 - swage) if 2 < i < 5 else 0) * np.ones(60), np.full(60, z_)], -1) for i, (z_, y) in enumerate(zip(zs, ys))]))
    k.add("paint", rbox(1.36, 0.040, 0.050, 0.008, 3).move(0, 0.300, -2.010))
    k.add("paint", rbox(0.050, 0.36, 0.045, 0.008, 3).move(0.415, 0.470, -2.015), mirror=True)
    for s in (0.255, -0.305):  # the left one clears the filler cap
        k.add("paint", split(sweep([(s, 0.6665, -2.000), (s, 0.672, -1.984), (s, 0.6815, -1.968), (s, 0.6825, -1.946)], rrect(0.040, 0.0035, 0.0015, 2)), 40))
        bolt(k, (s, 0.6855, -1.954), r=0.006, mat="cad")
    for s in (0.33, 0.12, -0.12, -0.33):
        bolt(k, (s, 0.6585, -2.054), r=0.005, mat="cad")
    k.add("hard", rbox(0.130, 0.006, 0.030, 0.002, 2).move(0, 0.6605, -2.034))
    k.add("steel", rbox(0.075, 0.006, 0.022, 0.002, 2).move(0, 0.6655, -2.038), rbox(0.030, 0.008, 0.008, 0.002, 1).move(0.052, 0.669, -2.030))
    k.add("void", rbox(0.050, 0.002, 0.010, 0.0, 1).move(0, 0.6692, -2.044))


def cooling(k, fan):
    """Radiator, shroud, fan and the big hoses."""
    k.add("under", rbox(0.68, 0.330, 0.030, 0.003, 1).move(0, 0.462, -1.942))
    for i in range(44):
        k.add("steel", rbox(0.0016, 0.320, 0.003, 0.0, 1).move(-0.322 + i * 0.015, 0.462, -1.9255))
    # ribbed black header tank
    tank = roundpoly([(-1.968, 0.622, 0.004), (-1.968, 0.660, 0.012), (-1.912, 0.660, 0.012), (-1.912, 0.622, 0.004)], step=0.006)
    k.add("trim", I.body([(a, b, 0.0) for a, b in tank], -0.352, 0.352, 0.006))
    k.add("trim", rbox(0.72, 0.012, 0.070, 0.003, 2).move(0, 0.626, -1.940), rbox(0.69, 0.040, 0.056, 0.012, 4).move(0, 0.290, -1.938))
    for i in range(15):
        x = -0.150 + i * 0.034
        k.add("trim", rbox(0.007, 0.006, 0.058, 0.002, 2).move(x, 0.6605, -1.940))
    for i in range(24):
        k.add("alu", rbox(0.010, 0.004, 0.074, 0.001, 1).move(-0.345 + i * 0.030, 0.620, -1.940))
    sticker(k, I.Frame((0.125, 0.6644, -1.940), (0, 1, 0), (0, 0, -1)), 0.030, 0.018, "yellow", 3, 3)
    # filler neck and its yellow cap
    c = A([-0.212, 0.660, -1.938])
    k.add("cast", turned([(0.022, 0.0), (0.020, 0.004), (0.020, 0.012), (0.027, 0.014)], c, "y", 32))
    k.add("yellow", turned([(0, 0.0245), (0.020, 0.0245), (0.029, 0.0215), (0.0335, 0.0190), (0.0335, 0.0135), (0.030, 0.0125)], c, "y", 40))
    k.add("yellow", rbox(0.018, 0.0030, 0.012, 0.001, 1).move(c[0] + 0.036, c[1] + 0.0165, c[2]), rbox(0.018, 0.0030, 0.012, 0.001, 1).move(c[0] - 0.036, c[1] + 0.0165, c[2]))
    k.add("decal", turned([(0.0165, 0.0246), (0.0165, 0.0249), (0.0180, 0.0249), (0.0180, 0.0246)], c, "y", 32))
    k.add("decal", words("CAUTION", 0.0062, c + A([0, 0.0246, 0]), across=(-1, 0, 0), up=(0, 0, 1), depth=0.0004))
    # shroud: a dome over the fan with raised hoops, open towards the engine
    a = np.linspace(-0.08 * math.pi, 1.08 * math.pi, 44)
    hoop = lambda r, z, y=0.462: np.stack([r * 1.06 * np.cos(a), y + r * np.sin(a), np.full(44, z)], -1)
    k.add("trim", strip(hoop(0.236, -1.925), hoop(0.246, -1.918), hoop(0.247, -1.880), hoop(0.243, -1.842), hoop(0.238, -1.834), hoop(0.232, -1.834), hoop(0.236, -1.880), hoop(0.236, -1.925)))
    for b in np.linspace(0.16, 0.84, 7) * math.pi:
        k.add("trim", I.Frame((0.2475 * 1.06 * math.cos(b), 0.462 + 0.2475 * math.sin(b), -1.879), (math.cos(b), math.sin(b), 0), (0, 0, 1))(rbox(0.007, 0.072, 0.007, 0.002, 2)))
    k.add("trim", strip(*[[(sx * 0.335, 0.462 + sy * 0.160, -1.924) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0.238 * p, 0.462 + 0.160 * q, -1.916) for p, q in ((-0.72, -1), (0.72, -1), (0.72, 1), (-0.72, 1))]], closed=True))
    b = 0.60 * math.pi
    sticker(k, I.Frame((0.247 * 1.06 * math.cos(b - 0.2), 0.462 + 0.2486 * math.sin(b - 0.2), -1.880), (math.cos(b - 0.2), math.sin(b - 0.2), 0), (0, 0, 1)), 0.046, 0.030, "yellow", 4, 4)
    for i in range(7):
        q = rot((0, 0, 1), i * 360 / 7 + 9)
        blade = [(0.050, -0.022, 0.010), (0.050, 0.022, -0.010), (0.130, 0.046, -0.020), (0.200, 0.050, -0.016), (0.206, 0.010, 0.002), (0.196, -0.040, 0.018), (0.120, -0.030, 0.014)]
        fan.add("plastic", split(plaque(blade, (0, 0, 0.004))).xf(q, (0, 0.470, -1.890)))
    fan.add("plastic", turned([(0.058, 0.014), (0.060, 0.012), (0.060, -0.012), (0.050, -0.014)], (0, 0.470, -1.890)))
    fan.add("cast", turned([(0.052, -0.030), (0.052, 0.020), (0.020, 0.030), (0.018, 0.070), (0, 0.070)], (0, 0.470, -1.890)), turned([(0, -0.036), (0.030, -0.036), (0.052, -0.030)], (0, 0.470, -1.890)))
    # upper hose to the thermostat housing on the left of the head, lower hose to the pump
    hose(k, [(-0.292, 0.640, -1.920), (-0.294, 0.655, -1.880), (-0.276, 0.678, -1.830), (-0.232, 0.676, -1.785), (-0.192, 0.655, -1.752)], 0.0205, sides=20)
    k.add("cast", rbox(0.052, 0.060, 0.050, 0.012, 3).move(-0.176, 0.645, -1.722))
    spun(k, "cast", [(0.019, 0.0), (0.019, 0.030)], (-0.180, 0.650, -1.735), (-0.45, 0.10, -0.70))
    hose(k, [(0.265, 0.300, -1.910), (0.255, 0.330, -1.85), (0.180, 0.390, -1.805), (0.136, 0.432, -1.788), (0.126, 0.437, -1.762)], 0.0185)
    k.add("alu", turned([(0.0165, -1.782), (0.0165, -1.690), (0.024, -1.680), (0.024, -1.645)], (0.126, 0.437, 0)))  # pump inlet, long enough for every engine


def pulley(k, x, y, z, r, mat="under"):
    k.add(mat, turned([(0, 0.004), (r * 0.35, 0.006), (r * 0.42, -0.002), (r * 0.82, -0.002), (r, 0.008), (r, 0.006), (r * 0.90, 0.0), (r, -0.006), (r, -0.010), (0, -0.010)], (x, y, z)))


def loop_belt(k, centres, z):
    """Belt round the outside of some pulleys [(x, y, r)]."""
    hull = shapely.unary_union([shapely.Point(x, y).buffer(r, 24) for x, y, r in centres]).convex_hull
    q = A(shapely.segmentize(hull.exterior, 0.02).coords)[:-1]
    n = len(q)
    k.add("rubber", strip(np.column_stack([q, np.full(n, z - 0.006)]), np.column_stack([q, np.full(n, z + 0.006)]), closed=True))


# ------------------------------------------------------------------ the engine
def cam_covers(k):
    base, top = 0.704, 0.7485
    for s in (1, -1):
        x = CAM * s
        k.add("cast", rbox(0.124, 0.046, LEN - 0.006, 0.006, 3).move(x, 0.681, ZC))
        k.add("rubber", rbox(0.122, 0.003, LEN - 0.004, 0.001, 1).move(x, base, ZC))
        sec = roundpoly([(-0.058, base, 0.001), (0.058, base, 0.001), (0.058, base + 0.007, 0.002), (0.0535, base + 0.010, 0.003), (0.047, top, 0.009), (-0.047, top, 0.009), (-0.0535, base + 0.010, 0.003), (-0.058, base + 0.007, 0.002)], step=0.005)
        z, c = soft(Z0 + 0.004, Z1 - 0.004, 0.012)
        k.add("valve", extrude(sec + A([x, 0]), z, c, (x, base)))
        # machined flats on raised ribs, the way the paint is cut back at the factory
        rib = lambda dx, z0, z1, w=0.0032: k.add("alu", rbox(w, 0.0034, z1 - z0, 0.0008, 1).move(x + dx, top + 0.0012, (z0 + z1) / 2))
        for i in range(8):
            for e in (-0.0555, 0.0555):
                bolt(k, (x + e, base + 0.008, Z0 + 0.040 + i * (LEN - 0.08) / 7), r=0.0042, mat="cad")
    # exhaust side: TOYOTA between two pairs of ribs in front, DOHC behind the intake pipe
    for dx in (-0.038, -0.031, 0.031, 0.038):
        for z0, z1 in ((Z0 + 0.030, -1.330), (-1.180, Z1 - 0.030)):
            k.add("alu", rbox(0.0034, 0.0034, z1 - z0, 0.0008, 1).move(CAM + dx, top + 0.0012, (z0 + z1) / 2))
    for dx in (-0.024, 0.024):
        k.add("alu", rbox(0.0020, 0.0030, 0.318, 0.0006, 1).move(CAM + dx, top + 0.0010, -1.500))
    down = dict(across=(0, 0, -1), up=(-1, 0, 0), depth=0.0030)
    k.add("alu", words("TOYOTA", 0.036, (CAM, top - 0.0002, -1.500), **down), words("DOHC", 0.030, (CAM, top - 0.0002, -1.115), **down))
    for z in (-1.644, -1.356):
        k.add("alu", turned([(0.0100, 0.0), (0.0100, 0.0030), (0.0075, 0.0030), (0.0075, 0.0)], (CAM, top - 0.0004, z), "y", 20))
    # intake side: plain ribs, stopped by the filler cap
    for i in range(7):
        dx = -0.036 + i * 0.012
        for z0, z1 in ((Z0 + 0.030, -1.545), (-1.425, -1.330), (-1.180, Z1 - 0.030)):
            k.add("alu", rbox(0.0034, 0.0034, z1 - z0, 0.0008, 1).move(-CAM + dx, top + 0.0012, (z0 + z1) / 2))
    c = (-CAM, top, -1.485)
    k.add("valve", turned([(0.036, 0.0), (0.033, 0.006), (0.025, 0.008)], c, "y", 36))
    k.add("hard", turned([(0, 0.030), (0.023, 0.030), (0.027, 0.027), (0.028, 0.010), (0.024, 0.006)], c, "y", 36))
    for i in range(14):
        a = i * 2 * math.pi / 14
        k.add("hard", rbox(0.0045, 0.016, 0.0045, 0.001, 1).xf(rot((0, 1, 0), -math.degrees(a))).move(c[0] + 0.0275 * math.cos(a), top + 0.0185, c[2] + 0.0275 * math.sin(a)))
    k.add("hard", rbox(0.040, 0.007, 0.009, 0.002, 2).move(c[0], top + 0.032, c[2]))


def front(k):
    """Timing cover, pulleys, belts, alternator and the power steering pump."""
    fr = I.Frame((0, 0, Z0 - 0.002), (0, 0, -1))
    shape = lambda g: roundpoly([(-0.150 - g, 0.400, 0.004), (0.150 + g, 0.400, 0.004), (0.156 + g, 0.640, 0.03), (0.150 + g, 0.7520 + g, 0.034), (-0.150 - g, 0.7520 + g, 0.034), (-0.156 - g, 0.640, 0.03)], step=0.010)
    k.add("cast", fr(I.slab(shape(0.007), 0.002, 0.016, da=0.05), dz=0.014))
    k.add("rubber", fr(I.slab(shape(0.0055), 0.001, 0.004, da=0.05), dz=0.018))
    k.add("valve", fr(I.slab(shape(0.004), 0.005, 0.034, da=0.03), dz=0.052))
    face = lambda y: (0, y, Z0 - 0.054)
    for s in (1, -1):
        k.add("valve", fr(split(lathe([(0, 0.0045), (0.020, 0.0045), (0.024, 0.0030), (0.0265, 0.0070), (0.0315, 0.0070), (0.0345, 0.0)], 40)), 0.088 * s, 0.697, 0.052))
        k.add("valve", rbox(0.004, 0.050, 0.006, 0.0015, 2).move(0.143 * s, 0.690, Z0 - 0.055))
    k.add("valve", words("DOHC", 0.030, face(0.707), across=(-1, 0, 0), up=(0, 1, 0), depth=0.0040))
    k.add("valve", rbox(0.086, 0.0035, 0.005, 0.001, 1).move(0, 0.686, Z0 - 0.055))
    for i in range(9):
        k.add("valve", rbox(0.270, 0.0050, 0.006, 0.0018, 2).move(0, 0.656 - i * 0.0155, Z0 - 0.055))
    for x, y in ((-0.151, 0.744), (0.151, 0.744), (-0.158, 0.600), (0.158, 0.600), (0, 0.7565)):
        bolt(k, (x, y, Z0 - 0.022), "z", 0.0050, "cad")
        k.add("cad", turned([(0, 0.0), (0.0085, 0.0), (0.0085, -0.014), (0, -0.014)], (x, y, Z0 - 0.010), "z", 12))
    sticker(k, I.Frame((-0.122, 0.560, Z0 - 0.0592), (0, 0, -1)), 0.040, 0.050, "tan", 6, 8)
    zp = Z0 - 0.085
    wheels = [(0, 0.345, 0.075), (0, 0.470, 0.060), (-0.232, 0.450, 0.036), (0.235, 0.590, 0.066)]
    for x, y, q in wheels:
        pulley(k, x, y, zp, q)
    loop_belt(k, wheels[:3], zp)
    loop_belt(k, [wheels[0], wheels[1], wheels[3]], zp - 0.016)
    k.add("cast", turned([(0, 0.0), (0.052, 0.0), (0.066, 0.012), (0.066, 0.110), (0.050, 0.128), (0, 0.128)], (-0.232, 0.450, Z0 - 0.055)))
    for i in range(12):
        a = i * math.pi / 6
        k.add("void", rbox(0.007, 0.018, 0.002, 0.0, 1).xf(rot((0, 0, 1), math.degrees(a))).move(-0.232 - 0.045 * math.sin(a), 0.450 + 0.045 * math.cos(a), Z0 - 0.0555))
    # compressor low on the right
    k.add("cast", turned([(0, 0.0), (0.058, 0.0), (0.062, 0.010), (0.062, 0.160), (0, 0.160)], (0.225, 0.420, Z0 - 0.050)))
    # power steering: pump body with its tall gold reservoir
    c = A([0.236, 0.0, -1.628])
    k.add("cast", turned([(0.0, -0.140), (0.030, -0.135), (0.044, -0.110), (0.046, -0.030), (0.036, 0.0), (0, 0.004)], (c[0], 0.590, c[2])))
    k.add("cast", rbox(0.062, 0.050, 0.060, 0.010, 3).move(c[0], 0.625, c[2] - 0.010))
    k.add("cad", turned([(0.040, 0.640), (0.0465, 0.644), (0.0465, 0.668), (0.0485, 0.670), (0.0485, 0.676), (0.0465, 0.678), (0.0465, 0.700), (0.0500, 0.703), (0.0500, 0.709), (0.0450, 0.714), (0.038, 0.717), (0.030, 0.718)], (c[0], 0, c[2]), "y", 48))
    k.add("cad", turned([(0, 0.7285), (0.018, 0.7285), (0.030, 0.7265), (0.0335, 0.722), (0.0335, 0.717)], (c[0], 0, c[2]), "y", 40))
    q = rot((0, 1, 0), 25)
    k.add("cad", rbox(0.046, 0.0075, 0.0095, 0.002, 2).xf(q).move(c[0], 0.7305, c[2]), rbox(0.0095, 0.0075, 0.026, 0.002, 2).xf(q).move(c[0], 0.7305, c[2]))
    k.add("steel", rbox(0.040, 0.050, 0.004, 0.001, 1).move(c[0] - 0.046, 0.655, c[2] + 0.030))
    hose(k, [(0.270, 0.655, -1.612), (0.315, 0.650, -1.605), (0.345, 0.600, -1.580), (0.340, 0.480, -1.50)], 0.0095)
    pipe(k, "steel", [(0.250, 0.600, -1.575), (0.300, 0.585, -1.540), (0.330, 0.52, -1.42), (0.330, 0.40, -1.30)], 0.0055, 26, 10)


def ignition(k):
    """Distributor driven off the intake cam: it goes sideways into the head, cap towards the fender.
    The leads run up the valley between the covers and round the front corner into its cover."""
    k.add("cast", rbox(0.086, 0.016, LEN - 0.03, 0.004, 2).move(0, 0.686, ZC))
    o, out = A([-0.148, 0.680, -1.612]), A([-0.95, 0.26, -0.10])
    fr = I.Frame(o, out)  # x to the rear, y up, z out to the fender
    spun(k, "cast", [(0, -0.006), (0.034, -0.006), (0.034, 0.008), (0.026, 0.012), (0.024, 0.026), (0.040, 0.036), (0.042, 0.054), (0.051, 0.058), (0.053, 0.062), (0.053, 0.070), (0, 0.070)], o, out, 40)
    k.add("cast", fr(rbox(0.062, 0.022, 0.010, 0.004, 2), 0.040, 0.006, 0.014))
    spun(k, "cad", [(0, 0.012), (0.007, 0.012), (0.008, 0.009), (0.008, 0.0), (0.012, 0.0), (0.012, -0.003)], fr.at(0.060, 0.006, 0.022), out, 6)
    spun(k, "hard", [(0.0515, 0.070), (0.0515, 0.092), (0, 0.092)], o, out, 40)
    for t in (55, 175, 295):
        c, n = math.cos(math.radians(t)), math.sin(math.radians(t))
        k.add("cad", fr(rbox(0.004, 0.012, 0.030, 0.0015, 1).xf(rot((0, 0, 1), t)), 0.054 * c, 0.054 * n, 0.070))
    # the cover: an eight-sided cup with a snout at the front where the leads go in
    shape = roundpoly([(-0.030, 0.060, 0.008), (0.030, 0.060, 0.008), (0.061, 0.029, 0.008), (0.061, -0.029, 0.008), (0.032, -0.060, 0.008), (-0.034, -0.068, 0.010), (-0.098, -0.056, 0.006), (-0.098, -0.010, 0.006), (-0.060, 0.026, 0.010)], step=0.007)
    k.add("trim", fr(I.slab(shape, 0.009, 0.048, da=0.02), dz=0.124))
    crown = roundpoly([(-0.022, 0.044, 0.006), (0.022, 0.044, 0.006), (0.044, 0.021, 0.006), (0.044, -0.021, 0.006), (0.022, -0.044, 0.006), (-0.022, -0.044, 0.006), (-0.044, -0.021, 0.006), (-0.044, 0.021, 0.006)], step=0.006)
    k.add("trim", fr(I.slab(crown, 0.006, 0.012, da=0.02), dz=0.133))
    for x in (-0.014, 0.0, 0.014):
        k.add("trim", fr(rbox(0.003, 0.062, 0.004, 0.0012, 1), x, 0, 0.1335))
    k.add("rubber", fr(rbox(0.008, 0.040, 0.046, 0.003, 2), -0.098, -0.033, 0.099))
    for x, y in ((0.045, 0.045), (0.046, -0.045), (-0.050, 0.036)):
        k.add("cad", fr(split(lathe([(0, 0.004), (0.004, 0.004), (0.005, 0.0)], 8)), x * 0.93, y * 0.93, 0.1235))
    # six leads side by side; the rear plugs take the inside of each bend, so none cross
    for i, z in enumerate(PLUGS):
        j = 5 - i
        k.add("rubber", turned([(0, 0.044), (0.0065, 0.044), (0.0095, 0.034), (0.0105, 0.0)], (0, 0.694, z), "y", 14))
        x = -0.030 + 0.0115 * j
        y, d = -0.024 - 0.018 * (j % 2), 0.082 + 0.0072 * j
        over = [(-0.062 + 0.010 * j, 0.772 + 0.002 * j, min(-1.478 - 0.013 * j, z - 0.004)), (-0.120 + 0.004 * j, 0.779 - 0.001 * j, -1.566 - 0.0125 * j),
                (-0.180 - 0.002 * j, 0.762 - 0.002 * j, -1.640 - 0.012 * j), (-0.222 - 0.006 * j, 0.727 - 0.002 * j, -1.700 - 0.0095 * j)]
        if z > -1.44:
            path = [(0, 0.735, z), (x * 0.6, 0.752, z - 0.022), (x, 0.756, max(z - 0.07, -1.425)), (x, 0.762, -1.432)]
            path = [p for n, p in enumerate(path) if n < 2 or path[n - 1][2] - p[2] > 0.006]
        else:
            path = [(0, 0.735, z), (-0.004, 0.757, z)]
        lead(k, [*path, *over, tuple(fr.at(-0.114, y, d)), tuple(fr.at(-0.096, y, d))], 0.0044)
    k.add("hard", rbox(0.082, 0.016, 0.007, 0.002, 1).move(-0.002, 0.758, -1.430), rbox(0.008, 0.060, 0.008, 0.001, 1).move(0.045, 0.730, -1.430))
    # coil lead, and the pickup's wire back to its yellow connector
    lead(k, [tuple(fr.at(-0.094, -0.030, 0.116)), tuple(fr.at(-0.116, -0.026, 0.120)), (-0.345, 0.712, -1.722), (-0.410, 0.728, -1.670), (-0.480, 0.738, -1.570), (-0.560, 0.752, -1.520)], 0.0048)
    lead(k, [tuple(fr.at(0.040, 0.012, 0.046)), tuple(fr.at(0.060, 0.020, 0.052)), (-0.216, 0.735, -1.530), (-0.232, 0.752, -1.516)], 0.0045, "hose")


def intake(k):
    """Air cleaner, airflow meter, the ribbed pipe across the engine, throttle and chamber."""
    # cleaner in the right front corner with its snorkel over the radiator
    c = A([0.560, 0.0, -1.745])
    k.add("trim", rbox(0.200, 0.120, 0.215, 0.020, 4).move(c[0], 0.632, c[2]), rbox(0.212, 0.036, 0.226, 0.012, 3, taper=(0.93, 0.93)).move(c[0], 0.703, c[2]))
    k.add("trim", rbox(0.205, 0.010, 0.220, 0.003, 2).move(c[0], 0.683, c[2]))
    for x, z in ((-0.104, -0.05), (-0.104, 0.06), (0.03, 0.114), (-0.05, 0.114)):
        k.add("cad", rbox(0.006 if abs(x) > 0.1 else 0.013, 0.036, 0.013 if abs(x) > 0.1 else 0.006, 0.002, 1).move(c[0] + x, 0.690, c[2] + z))
    sn = roundpoly([(-0.034, -0.022, 0.010), (0.034, -0.022, 0.010), (0.034, 0.020, 0.014), (-0.034, 0.020, 0.014)], step=0.006)
    k.add("trim", split(sweep(curve([(0.480, 0.700, -1.780), (0.440, 0.701, -1.812), (0.405, 0.690, -1.860), (0.394, 0.674, -1.920), (0.394, 0.656, -1.975)], 26), sn), 40))
    sticker(k, I.Frame((c[0] - 0.010, 0.7215, c[2] - 0.035), (0, 1, 0), (0, 0, 1)), 0.130, 0.034, "decalfill", 4, 6)
    # airflow meter: ribbed alloy box with a black lid, turned towards the pipe
    d = A([-0.62, 0.0, 0.785])
    a = A([0.462, 0.676, -1.565])
    fr = I.Frame(a, d)
    k.add("cast", fr(rbox(0.112, 0.094, 0.110, 0.008, 3)), fr(rbox(0.122, 0.104, 0.012, 0.004, 2), 0, 0, -0.052), fr(rbox(0.100, 0.100, 0.010, 0.004, 2), 0, 0, 0.052))
    k.add("hard", fr(rbox(0.088, 0.020, 0.086, 0.007, 3), 0.004, 0.055, 0))
    for i in range(5):
        k.add("cast", fr(rbox(0.004, 0.070, 0.090, 0.001, 1), 0.057, -0.004, 0) if i == 0 else fr(rbox(0.004, 0.080, 0.003, 0.001, 1), 0.057, 0, -0.036 + i * 0.016))
    k.add("cast", fr(split(lathe([(0.046, 0.052), (0.046, 0.078)], 32))))
    plug(k, tuple(a + A([0.052, 0.040, 0.050])), (0.8, 0.1, 0.6), "tan", (0.030, 0.014, 0.024))
    k.add("rubber", fr(rbox(0.100, 0.086, 0.040, 0.010, 3), 0, -0.002, -0.074))
    # first bellows, resonator can, second bellows
    p0 = a + d * 0.070
    p = bellows(k, [tuple(p0), (0.398, 0.695, -1.484), (0.374, 0.712, -1.450)], 0.046, 0.0140, 0.075)
    clamp(k, p[3], p[6] - p[0], 0.0485)
    r0, r1 = A([0.376, 0.710, -1.453]), A([0.310, 0.749, -1.372])
    e = (r1 - r0) / np.linalg.norm(r1 - r0)
    clamp(k, r0 - e * 0.004, e, 0.0485)
    l = np.linalg.norm(r1 - r0)
    spun(k, "hard", [(0.044, -0.006), (0.052, 0.0), (0.061, 0.005), (0.064, 0.010), (0.064, l - 0.012), (0.061, l - 0.006), (0.050, l), (0.044, l + 0.006)], r0, e, 48)
    spun(k, "hard", [(0.0640, 0.030), (0.0655, 0.031), (0.0655, 0.036), (0.0640, 0.037)], r0, e, 48)
    p = bellows(k, [tuple(r1 - e * 0.002), (0.282, 0.767, -1.338), (0.254, 0.783, -1.306), (0.222, 0.795, -1.279)], 0.042, 0.0140, 0.075, (0.10, 0.92))
    clamp(k, p[4], p[7] - p[1], 0.0445)
    clamp(k, p[-5], p[-2] - p[-8], 0.0445)
    # moulded elbow and the finely ribbed run over the cam covers
    p = bellows(k, [(0.228, 0.793, -1.284), (0.186, 0.803, -1.263), (0.130, 0.806, -1.255), (0.060, 0.806, -1.255), (0.0, 0.806, -1.255), (-0.060, 0.804, -1.255), (-0.118, 0.798, -1.255), (-0.160, 0.785, -1.255)], 0.0415, 0.0098, 0.028, (0.24, 0.82))
    p = bellows(k, [(-0.150, 0.789, -1.255), (-0.176, 0.778, -1.255), (-0.204, 0.763, -1.255)], 0.0405, 0.0115, 0.07)
    clamp(k, p[4], p[8] - p[0], 0.0425)
    clamp(k, p[-4], p[-1] - p[-8], 0.0425)
    # throttle body
    t = A([-0.206, 0.762, -1.255])
    n = A([-0.86, -0.42, 0.0])
    fr = I.Frame(t, n / np.linalg.norm(n), (0.0, 0.0, 1.0))
    k.add("cast", fr(split(lathe([(0.038, -0.006), (0.038, 0.014), (0.044, 0.018), (0.044, 0.054), (0.040, 0.058)], 40))), fr(rbox(0.096, 0.096, 0.012, 0.006, 3), 0, 0, 0.062))
    k.add("cast", fr(rbox(0.026, 0.060, 0.036, 0.006, 3), 0.044, 0.0, 0.036))
    k.add("cad", fr(split(lathe([(0, 0.010), (0.024, 0.010), (0.026, 0.007), (0.022, 0.004), (0.026, 0.001), (0.024, -0.002), (0, -0.002)], 28, "y")), 0, 0.056, 0.036), fr(rbox(0.040, 0.0035, 0.010, 0.001, 1), 0.012, 0.070, 0.036))
    k.add("steel", fr(split(lathe([(0, 0.082), (0.0045, 0.082), (0.0045, 0.040), (0, 0.040)], 12, "y")), 0, 0, 0.036))
    k.add("hard", fr(rbox(0.044, 0.022, 0.034, 0.006, 3), 0, -0.056, 0.036))
    # chamber: a tall casting with a slanting outer face, the EFI plate on its crown
    sec = roundpoly([(-0.292, 0.640, 0.014), (-0.268, 0.700, 0.016), (-0.272, 0.782, 0.016), (-0.312, 0.8060, 0.014), (-0.356, 0.8000, 0.018), (-0.396, 0.716, 0.026), (-0.374, 0.642, 0.020)], step=0.007)
    z, s = soft(-1.478, -1.088, 0.026, 6)
    k.add("cast", extrude(sec, z, s, (-0.330, 0.725)))
    for zz in (-1.40, -1.30, -1.20):
        k.add("cast", split(sweep(curve([(-0.352, 0.8010, zz), (-0.374, 0.764, zz), (-0.3960, 0.718, zz), (-0.386, 0.676, zz)], 14), rrect(0.005, 0.005, 0.0015, 2), (0, 0, 1)), 40))
    slope = A([-0.0440, -0.0060, 0.0])
    up = -slope / np.linalg.norm(slope)
    crown = I.Frame((-0.3335, 0.8036, -1.375), np.cross((0, 0, 1), up), up)
    k.add("cast", crown(I.slab(rrect(0.108, 0.046, 0.005, 3), 0.0015, 0.006, [rrect(0.100, 0.038, 0.004, 3)], da=0.05), dz=0.0045))
    k.add("valve", crown(rbox(0.100, 0.038, 0.003, 0.0, 1), 0, 0, 0.0006))
    k.add("alu", E.lettering("EFI", 0.026, 0.0030).xf(crown.M, crown.o + crown.M @ A([0, -0.0128, 0.0030])))
    for i in range(3):
        k.add("cast", crown(rbox(0.150, 0.003, 0.003, 0.001, 1), 0.150, -0.012 + i * 0.012, 0.0012))
    # runners dip under the chamber into the head
    for i, z in enumerate(PLUGS):
        zc = -1.43 + i * 0.059
        pipe(k, "cast", [(-0.300, 0.668, zc), (-0.268, 0.640, zc + (z - zc) * 0.2), (-0.225, 0.628, zc + (z - zc) * 0.7), (-0.150, 0.632, z)], 0.0205, 18, 16)
        k.add("cast", rbox(0.012, 0.052, 0.070, 0.005, 2).move(-0.166, 0.634, z))
        for y in (0.613, 0.655):
            bolt(k, (-0.173, y, z + 0.026), "x", 0.0045, "cad")
        inj = I.Frame((-0.196, 0.646, z + 0.028), (-0.45, 0.88, 0), (0, 0, 1))
        k.add("steel", inj(split(lathe([(0, 0.040), (0.0065, 0.040), (0.0075, 0.018), (0.010, 0.016), (0.010, 0.0)], 14))))
        k.add("tan", inj(rbox(0.014, 0.022, 0.016, 0.003, 2), 0, 0.012, 0.024))
    pipe(k, "cad", [(-0.216, 0.688, Z0 + 0.05), (-0.216, 0.688, ZC), (-0.216, 0.688, Z1 - 0.03)], 0.0085, 8)
    # idle valve in front of the throttle and the hose that feeds it from the pipe
    k.add("cast", rbox(0.050, 0.044, 0.070, 0.010, 3).move(-0.238, 0.722, -1.425))
    k.add("hard", turned([(0, 0.0), (0.019, 0.0), (0.021, 0.003), (0.021, 0.034), (0, 0.036)], (-0.238, 0.722, -1.496)))
    spun(k, "hose", [(0.017, 0.0), (0.017, 0.030)], (-0.040, 0.775, -1.274), (0, -0.35, -0.94), 18)
    hose(k, [(-0.040, 0.768, -1.292), (-0.046, 0.775, -1.330), (-0.085, 0.788, -1.372), (-0.150, 0.784, -1.398), (-0.205, 0.762, -1.412), (-0.236, 0.742, -1.420)], 0.0135, sides=16)
    # the breather on the other side, a steel elbow down to the exhaust cover
    pipe(k, "steel", [(0.052, 0.775, -1.270), (0.048, 0.768, -1.306), (0.050, 0.765, -1.40), (0.050, 0.763, -1.51), (0.056, 0.762, -1.540), (0.070, 0.757, -1.553), (0.077, 0.744, -1.556)], 0.0062, 44, 12)
    hose(k, [(0.052, 0.778, -1.262), (0.052, 0.771, -1.290), (0.049, 0.767, -1.312)], 0.0088)
    # yellow connectors that every one of these engines shows off
    plug(k, (-0.206, 0.768, -1.500), (-0.25, 0.75, 0.60), "yellow", (0.022, 0.018, 0.032))
    plug(k, (-0.236, 0.766, -1.512), (-0.45, 0.70, 0.55), "yellow", (0.022, 0.018, 0.032))
    lead(k, [(-0.212, 0.785, -1.486), (-0.222, 0.800, -1.462), (-0.245, 0.790, -1.440), (-0.252, 0.765, -1.41), (-0.250, 0.735, -1.36)], 0.0055, "hose")
    lead(k, [(-0.250, 0.782, -1.500), (-0.262, 0.794, -1.485), (-0.268, 0.780, -1.505), (-0.268, 0.720, -1.545), (-0.300, 0.62, -1.54)], 0.0055, "hose")


def exhaust(k):
    """Cast manifold under its pressed shield."""
    for i, z in enumerate(PLUGS):
        pipe(k, "iron", [(0.150, 0.632, z), (0.196, 0.636, z), (0.232, 0.610, z + (ZC - z) * 0.18), (0.248, 0.560, z + (ZC - z) * 0.40)], 0.0185, 16)
        k.add("iron", rbox(0.012, 0.050, 0.066, 0.005, 2).move(0.166, 0.632, z))
        for y in (0.612, 0.656):
            bolt(k, (0.173, y, z - 0.024), "x", 0.005, "iron")
    pipe(k, "iron", [(0.250, 0.555, Z0 + 0.16), (0.255, 0.540, ZC), (0.250, 0.555, Z1 - 0.16)], 0.030)
    pipe(k, "iron", [(0.255, 0.540, ZC), (0.262, 0.44, ZC + 0.06), (0.240, 0.32, ZC + 0.20), (0.200, 0.280, -0.95)], 0.028)
    prof = [(0.184, 0.676), (0.228, 0.678), (0.268, 0.656), (0.288, 0.606), (0.294, 0.545)]
    zz = np.linspace(-1.565, Z1 - 0.06, 80)
    wave = 0.0020 * np.cos(zz * 2 * math.pi / 0.058)
    k.add("shield", strip(*[np.column_stack([x + wave, y + wave, zz]) for x, y in I.smoothline3([(x, y, 0) for x, y in prof], 14)[:, :2]]))
    for z in (-1.52, ZC, Z1 - 0.10):
        bolt(k, (0.250, 0.673, z), r=0.007, mat="iron")
    spun(k, "steel", [(0, 0.050), (0.006, 0.048), (0.009, 0.030), (0.011, 0.028), (0.011, 0.0)], (0.262, 0.655, -1.18), (0.7, 0.7, 0), 6)
    lead(k, [(0.297, 0.690, -1.18), (0.320, 0.715, -1.15), (0.315, 0.720, -1.05), (0.280, 0.700, -0.96), (0.240, 0.680, -0.895)], 0.0040, "hose")


def engine(k):
    k.add("under", rbox(0.260, 0.280, LEN, 0.012, 3).move(0, 0.445, ZC), rbox(0.230, 0.10, LEN - 0.04, 0.02, 3).move(0, 0.300, ZC))
    k.add("cast", rbox(0.316, 0.085, LEN, 0.008, 3).move(0, 0.625, ZC))
    k.add("cast", rbox(0.300, 0.30, 0.17, 0.05, 4, taper=(0.9, 1)).move(0, 0.46, -0.965))
    cam_covers(k)
    front(k)
    ignition(k)
    intake(k)
    exhaust(k)
    # throttle cable bracket across the back of the covers, as busy as the real one
    k.add("cad", rbox(0.150, 0.003, 0.030, 0.001, 1).move(-0.010, 0.772, -1.118), rbox(0.003, 0.040, 0.026, 0.001, 1).move(-0.084, 0.788, -1.118), rbox(0.003, 0.034, 0.026, 0.001, 1).move(0.064, 0.785, -1.118))
    for x in (-0.055, 0.045):
        k.add("cad", turned([(0, 0.0), (0.006, 0.0), (0.006, 0.028), (0, 0.028)], (x, 0.746, -1.118), "y", 12))
        bolt(k, (x, 0.7755, -1.118), r=0.005, mat="cad")
    pipe(k, "steel", [(-0.225, 0.800, -1.200), (-0.150, 0.796, -1.165), (-0.084, 0.794, -1.120)], 0.0016, 14, 6)
    pipe(k, "hose", [(-0.084, 0.794, -1.118), (0.000, 0.796, -1.100), (0.090, 0.800, -1.045), (0.060, 0.812, -0.960), (-0.140, 0.800, -0.920), (-0.290, 0.770, -0.878)], 0.0045, 50, 8)
    k.add("cad", facing((-0.084, 0.794, -1.118), (1, 0, 0.1))(split(lathe([(0, 0.014), (0.0065, 0.014), (0.0065, -0.010), (0, -0.010)], 6))))
    # dipstick beside the pump
    pipe(k, "cad", [(0.150, 0.46, -1.500), (0.186, 0.60, -1.500), (0.186, 0.715, -1.496)], 0.0040, 20, 8)
    k.add("yellow", split(sweep(A([(0.186, 0.735, -1.496)]) + A([(0.013 * math.cos(t), 0.016 * math.sin(t), 0) for t in np.linspace(0, 2 * math.pi, 24, endpoint=False)]), circle(0.0028, 8), (0, 0, 1), closed=True), 60))


# ------------------------------------------------------------------ what hangs round it
def emissions(k):
    """EGR and vacuum plumbing behind the intake chamber."""
    c = A([-0.300, 0.0, -1.018])
    k.add("cast", rbox(0.056, 0.050, 0.060, 0.010, 3).move(c[0], 0.715, c[2]))
    k.add("cad", turned([(0.012, 0.735), (0.016, 0.752), (0.034, 0.758), (0.0385, 0.762), (0.0385, 0.767), (0.034, 0.772), (0.016, 0.780), (0.014, 0.786), (0, 0.787)], (c[0], 0, c[2]), "y", 40))
    k.add("hard", turned([(0.020, 0.752), (0.020, 0.778), (0.017, 0.782), (0, 0.783)], (-0.232, 0, -1.030), "y", 28))
    k.add("hard", turned([(0, 0.0), (0.005, 0.0), (0.004, 0.012), (0, 0.012)], (-0.232, 0.783, -1.030), "y", 10))
    pipe(k, "cad", [(-0.300, 0.700, -1.010), (-0.270, 0.690, -0.965), (-0.120, 0.690, -0.945), (0.120, 0.680, -0.950), (0.225, 0.630, -1.020)], 0.0105, 40, 14)
    # vacuum hoses fan out from the chamber
    runs = [
        [(-0.300, 0.7775, -1.018), (-0.290, 0.812, -1.055), (-0.262, 0.815, -1.110), (-0.252, 0.790, -1.170), (-0.248, 0.768, -1.200)],
        [(-0.232, 0.790, -1.030), (-0.226, 0.806, -1.070), (-0.230, 0.806, -1.130), (-0.242, 0.780, -1.190)],
        [(-0.282, 0.784, -1.130), (-0.258, 0.806, -1.145), (-0.200, 0.806, -1.120), (-0.150, 0.790, -1.030), (-0.100, 0.770, -0.950), (0.060, 0.760, -0.915)],
        [(-0.262, 0.758, -1.330), (-0.240, 0.782, -1.345), (-0.236, 0.780, -1.390), (-0.262, 0.752, -1.440), (-0.300, 0.690, -1.500), (-0.340, 0.655, -1.560)],
        [(-0.262, 0.748, -1.300), (-0.232, 0.790, -1.318), (-0.206, 0.796, -1.360), (-0.202, 0.780, -1.450), (-0.222, 0.735, -1.545)],
        [(-0.276, 0.786, -1.430), (-0.250, 0.806, -1.405), (-0.226, 0.804, -1.350), (-0.224, 0.792, -1.312)],
    ]
    for i, r in enumerate(runs):
        lead(k, r, 0.0046 if i % 2 else 0.0052, "hose")
    # vacuum switches on the right of the firewall with coloured caps
    for i, m in enumerate(("tan", "green", "tan", "plastic")):
        at = A([0.262 + 0.030 * i, 0.780, -0.915])
        k.add("cad", rbox(0.022, 0.030, 0.020, 0.003, 2).move(at[0], at[1], at[2]))
        k.add(m, rbox(0.016, 0.022, 0.018, 0.003, 2).move(at[0], at[1] - 0.026, at[2] - 0.002))
        lead(k, [tuple(at + A([0, 0.014, -0.004])), tuple(at + A([-0.006, 0.040, -0.020])), tuple(at + A([-0.060, 0.045, -0.040])), (0.150 - 0.012 * i, 0.790 - 0.008 * i, -0.985), (0.060, 0.735 - 0.008 * i, -1.000)], 0.0038, "hose")
    k.add("cad", rbox(0.130, 0.004, 0.026, 0.001, 1).move(0.307, 0.798, -0.905))


def heater(k):
    """Hoses along the firewall."""
    hose(k, [(0.330, 0.690, -0.890), (0.335, 0.735, -0.945), (0.270, 0.815, -0.960), (0.140, 0.836, -0.950), (0.020, 0.830, -0.950), (-0.055, 0.790, -0.965), (-0.062, 0.720, -0.985)], 0.0125, sides=16)
    hose(k, [(0.380, 0.680, -0.890), (0.392, 0.705, -0.960), (0.340, 0.700, -1.020), (0.240, 0.690, -1.010), (0.140, 0.660, -0.995)], 0.0125, sides=16)
    spun(k, "plastic", [(0.0165, -0.020), (0.0185, -0.016), (0.0185, 0.016), (0.0165, 0.020)], (0.075, 0.834, -0.950), (1, 0.03, 0), 20)
    k.add("cad", rbox(0.010, 0.030, 0.012, 0.002, 1).move(0.075, 0.850, -0.945))
    hose(k, [(-0.130, 0.700, -0.970), (-0.150, 0.800, -0.955), (-0.205, 0.836, -0.965), (-0.240, 0.800, -0.985), (-0.248, 0.765, -1.000)], 0.0115, sides=14)
    # main loom, held by clips
    loom = [(-0.640, 0.690, -1.60), (-0.652, 0.735, -1.45), (-0.664, 0.790, -1.315), (-0.648, 0.780, -1.10), (-0.600, 0.800, -0.94), (-0.45, 0.846, -0.900), (-0.20, 0.856, -0.898), (0.10, 0.858, -0.898), (0.36, 0.852, -0.900), (0.55, 0.830, -0.905), (0.635, 0.775, -0.97), (0.655, 0.780, -1.15), (0.666, 0.795, -1.315), (0.655, 0.735, -1.47), (0.640, 0.690, -1.60)]
    pipe(k, "hose", loom, 0.0100, 150, 12)
    p = curve(loom, 150)
    for i in range(12, 145, 14):
        clamp(k, p[i], p[i + 1] - p[i - 1], 0.0102, "hard", 0.012)
    for s in (0, 1):
        lead(k, [(-0.30 + 0.02 * s, 0.862, -0.900), (-0.330, 0.850 - 0.01 * s, -0.930), (-0.330, 0.790, -0.960), (-0.300, 0.745, -1.000)], 0.0050, "hose")


def brakes(k):
    c = A([-0.420, 0.690, -0.885])
    k.add("gloss", turned([(0.050, 0.0), (0.108, -0.010), (0.114, -0.020), (0.118, -0.044), (0.118, -0.050), (0.110, -0.056), (0.096, -0.082), (0.045, -0.096), (0, -0.098)], c, "z", 56))
    k.add("cad", turned([(0.1185, -0.043), (0.1205, -0.045), (0.1205, -0.050), (0.1185, -0.052)], c, "z", 56))
    k.add("cast", turned([(0.028, -0.094), (0.028, -0.110), (0.021, -0.114), (0.021, -0.225), (0.014, -0.232), (0, -0.232)], c))
    # tall round reservoir with a black float cap
    q = (c[0] - 0.006, 0, c[2] - 0.165)
    k.add("plastic", turned([(0.024, 0.712), (0.034, 0.722), (0.036, 0.730), (0.036, 0.775), (0.034, 0.779)], q, "y", 32))
    k.add("tan", turned([(0.0364, 0.738), (0.0364, 0.758)], q, "y", 32))
    k.add("hard", turned([(0.037, 0.776), (0.0385, 0.779), (0.0385, 0.795), (0.034, 0.799), (0.014, 0.801), (0.012, 0.812), (0, 0.813)], q, "y", 36))
    lead(k, [(q[0], 0.812, q[2]), (q[0] - 0.030, 0.824, q[2] + 0.030), (-0.520, 0.800, -0.985), (-0.600, 0.796, -0.955)], 0.0036, "hose")
    for i, (z, y) in enumerate(((-0.130, 0.62), (-0.150, 0.58), (-0.205, 0.55))):
        pipe(k, "cad", [(c[0] + 0.020, c[1], c[2] + z), (c[0] - 0.034, c[1] - 0.02, c[2] + z - 0.012), (-0.492, y + 0.05, -1.05 - 0.03 * i), (-0.482, y - 0.04, -1.12 - 0.04 * i)], 0.0030, 30, 8)
    hose(k, [(c[0] + 0.050, c[1] + 0.062, c[2] - 0.078), (-0.352, 0.800, -0.995), (-0.340, 0.812, -1.035), (-0.335, 0.795, -1.075), (-0.330, 0.770, -1.100)], 0.0100)
    # clutch master beside it, cruise actuator on the apron
    k.add("cast", turned([(0, 0.0), (0.018, 0.0), (0.018, -0.070), (0, -0.074)], (-0.585, 0.720, -0.885)))
    k.add("plastic", turned([(0.014, 0.0), (0.018, 0.006), (0.019, 0.036), (0.018, 0.040)], (-0.585, 0.742, -0.930), "y", 24))
    k.add("hard", turned([(0.0195, 0.038), (0.0205, 0.041), (0.0205, 0.050), (0.017, 0.053), (0, 0.054)], (-0.585, 0.742, -0.930), "y", 24))
    a = A([-0.560, 0.712, -1.075])
    d = A([0.55, 0.25, -0.35])
    spun(k, "cad", [(0, -0.034), (0.026, -0.034), (0.034, -0.026), (0.036, -0.010), (0.039, -0.008), (0.039, -0.002), (0.034, 0.002)], a, d, 36)
    spun(k, "rubber", [(0.034, 0.002), (0.026, 0.012), (0.028, 0.018), (0.018, 0.026), (0, 0.028)], a, d, 32)
    k.add("cad", rbox(0.050, 0.070, 0.004, 0.001, 1).move(-0.585, 0.675, -1.085))


def left_apron(k):
    """Battery, fuse box, igniter with its coil, relays."""
    b = A([-0.572, 0.0, -1.752])
    k.add("hard", rbox(0.186, 0.128, 0.158, 0.006, 3).move(b[0], 0.632, b[2]), rbox(0.190, 0.024, 0.162, 0.005, 3).move(b[0], 0.700, b[2]))
    k.add("hard", rbox(0.070, 0.008, 0.060, 0.003, 2).move(b[0] + 0.045, 0.7145, b[2] - 0.030), rbox(0.070, 0.008, 0.060, 0.003, 2).move(b[0] - 0.045, 0.7145, b[2] - 0.030))
    up = lambda x, z, y=0.7126: I.Frame((x, y, z), (0, 1, 0), (0, 0, 1))  # reads from the front of the car
    sticker(k, up(b[0], b[2] + 0.022), 0.090, 0.030, "decalfill", 2, 11, "wire")
    sticker(k, up(b[0] + 0.045, b[2] - 0.030, 0.7190), 0.056, 0.044, "hard", 5, 12, "decalfill")
    sticker(k, up(b[0] - 0.045, b[2] - 0.030, 0.7190), 0.056, 0.044, "hard", 5, 13, "decalfill")
    k.add("cad", rbox(0.200, 0.005, 0.014, 0.002, 1).move(b[0], 0.7155, b[2] + 0.052))
    for s in (1, -1):
        k.add("cad", turned([(0, 0.0), (0.003, 0.0), (0.003, 0.130), (0, 0.130)], (b[0] + 0.098 * s, 0.600, b[2] + 0.052), "y", 8))
        bolt(k, (b[0] + 0.098 * s, 0.722, b[2] + 0.052), r=0.005, mat="cad")
    for s, m in ((1, "wire"), (-1, "hard")):
        at = A([b[0] + 0.074 * s, 0.712, b[2] + 0.024])
        k.add("shield", turned([(0, 0.018), (0.0075, 0.018), (0.0085, 0.0)], at, "y", 16))
        k.add("shield", rbox(0.024, 0.012, 0.036, 0.004, 2).move(at[0], at[1] + 0.008, at[2] + 0.006))
        k.add(m, rbox(0.030, 0.016, 0.026, 0.006, 3).move(at[0], at[1] + 0.012, at[2] + 0.030))
    pipe(k, "hose", [(-0.498, 0.724, -1.696), (-0.480, 0.720, -1.665), (-0.462, 0.660, -1.640), (-0.440, 0.54, -1.62)], 0.0078, 22, 10)
    pipe(k, "hose", [(-0.646, 0.724, -1.696), (-0.654, 0.712, -1.670), (-0.655, 0.660, -1.650), (-0.640, 0.620, -1.640)], 0.0078, 22, 10)
    # fuse box: sloping lid with its diagram printed in white
    f = A([-0.572, 0.690, -1.604])
    k.add("hard", rbox(0.170, 0.090, 0.082, 0.006, 3).move(f[0], 0.660, f[2]))
    lid = I.Frame((f[0], 0.7115, f[2]), (0, 0.985, -0.17), (0, 0.17, 0.985))
    k.add("hard", lid(rbox(0.178, 0.090, 0.022, 0.006, 3)))
    k.add("hard", lid(rbox(0.024, 0.012, 0.030, 0.003, 2), 0.094, 0, -0.008), lid(rbox(0.024, 0.012, 0.030, 0.003, 2), -0.094, 0, -0.008))
    line_ = lambda x, y, w, h: k.add("decalfill", lid(rbox(w, h, 0.0004, 0.0, 1), x, y, 0.0113))
    for i in range(4):
        spot = lid(split(lathe([(0.0062, 0.0), (0.0062, 0.0003), (0.0074, 0.0003), (0.0074, 0.0)], 20)), -0.056 + 0.021 * i, -0.020, 0.0112)
        k.add("decalfill", spot)
    for i in range(3):
        for j in range(4):
            line_(-0.056 + 0.026 * j, 0.004 + 0.011 * i, 0.021, 0.0016)
            line_(-0.056 + 0.026 * j, 0.0085 + 0.011 * i, 0.012, 0.0014)
    for i in range(3):
        for a, c_, w, h in ((0, 0.009, 0.020, 0.0008), (0, -0.009, 0.020, 0.0008), (0.010, 0, 0.0008, 0.018), (-0.010, 0, 0.0008, 0.018)):
            line_(0.058 + a, -0.024 + 0.022 * i + c_, w, h)
    # igniter: finned heat sink under the coil
    g = A([-0.556, 0.0, -1.500])
    k.add("cast", rbox(0.096, 0.020, 0.076, 0.003, 2).move(g[0], 0.690, g[2]))
    for i in range(9):
        k.add("cast", rbox(0.0032, 0.044, 0.074, 0.0008, 1).move(g[0] - 0.044 + i * 0.011, 0.668, g[2]))
    k.add("hard", rbox(0.070, 0.034, 0.062, 0.008, 3).move(g[0], 0.716, g[2]), rbox(0.044, 0.020, 0.050, 0.007, 3).move(g[0], 0.738, g[2]))
    k.add("alu", rbox(0.078, 0.012, 0.030, 0.002, 1).move(g[0], 0.712, g[2] + 0.004))
    k.add("hard", turned([(0.013, 0.0), (0.012, 0.010), (0.008, 0.016), (0, 0.016)], (g[0], 0.746, g[2] - 0.012), "y", 20))
    plug(k, (g[0] + 0.046, 0.724, g[2] - 0.012), (1, 0.1, -0.3), "green", (0.022, 0.016, 0.026))
    lead(k, [(g[0] + 0.066, 0.727, g[2] - 0.020), (-0.455, 0.735, -1.545), (-0.440, 0.700, -1.60), (-0.450, 0.640, -1.62)], 0.0052, "hose")
    # finned resistor and a relay behind, on the slope of the tower
    r = I.Frame((-0.650, 0.752, -1.462), (0.30, 0.90, -0.30), (0, 0.3, 0.95))
    k.add("cast", r(rbox(0.064, 0.030, 0.010, 0.002, 1)))
    for i in range(8):
        k.add("cast", r(rbox(0.0028, 0.030, 0.014, 0.0006, 1), -0.028 + i * 0.008, 0, 0.010))
    k.add("tan", rbox(0.034, 0.036, 0.030, 0.005, 3).move(-0.648, 0.735, -1.540))
    k.add("cad", rbox(0.030, 0.004, 0.044, 0.001, 1).move(-0.648, 0.715, -1.536))
    lead(k, [(-0.632, 0.735, -1.545), (-0.612, 0.745, -1.56), (-0.606, 0.720, -1.558), (-0.612, 0.680, -1.555)], 0.0045, "hose")
    plug(k, (-0.505, 0.742, -1.462), (0.5, 0.6, -0.4), "yellow", (0.018, 0.014, 0.026))
    lead(k, [(-0.492, 0.757, -1.472), (-0.470, 0.760, -1.490), (-0.452, 0.720, -1.500), (-0.470, 0.650, -1.500)], 0.0045, "hose")


def right_apron(k):
    """Washer tank, wiper motor, vacuum parts, air conditioning lines."""
    t = A([0.462, 0.0, -1.085])
    k.add("tank", rbox(0.190, 0.085, 0.165, 0.026, 6, taper=(0.96, 0.95)).move(t[0], 0.772, t[2]), rbox(0.176, 0.090, 0.150, 0.022, 5).move(t[0] - 0.002, 0.700, t[2]))
    k.add("tank", turned([(0.036, 0.812), (0.034, 0.819), (0.026, 0.821)], (t[0] - 0.020, 0, t[2] - 0.010), "y", 36), rbox(0.110, 0.008, 0.012, 0.004, 3).move(t[0] + 0.010, 0.8135, t[2] + 0.045))
    k.add("plastic", turned([(0.027, 0.818), (0.0275, 0.828), (0.024, 0.832), (0.008, 0.833), (0, 0.833)], (t[0] - 0.020, 0, t[2] - 0.010), "y", 32))
    k.add("hard", rbox(0.182, 0.012, 0.156, 0.003, 2).move(t[0], 0.652, t[2]), rbox(0.012, 0.115, 0.004, 0.001, 1).move(t[0] - 0.060, 0.705, t[2] - 0.0800), rbox(0.024, 0.030, 0.026, 0.005, 3).move(t[0] - 0.078, 0.672, t[2] - 0.078))
    lead(k, [(t[0] - 0.020, 0.832, t[2] - 0.010), (t[0] - 0.022, 0.842, t[2] + 0.010), (0.500, 0.845, -1.020), (0.590, 0.834, -0.965), (0.632, 0.818, -0.945), (0.646, 0.780, -0.945), (0.644, 0.690, -0.950)], 0.0040, "hose")
    # wiper motor on the firewall
    k.add("gloss", turned([(0, -0.058), (0.026, -0.058), (0.033, -0.050), (0.033, 0.046), (0.028, 0.054), (0, 0.054)], (0.415, 0.812, -0.918), "x", 36))
    k.add("cad", turned([(0.0335, -0.004), (0.0350, -0.002), (0.0350, 0.004), (0.0335, 0.006)], (0.415, 0.812, -0.918), "x", 36))
    k.add("cast", turned([(0, 0.020), (0.030, 0.018), (0.036, 0.010), (0.036, 0.0)], (0.505, 0.805, -0.885), "z", 28).xf(np.diag([1.0, 1.0, 1.0])), rbox(0.070, 0.060, 0.026, 0.008, 3).move(0.498, 0.806, -0.898))
    # relay cluster, solenoid and vacuum switch on the front half of the apron
    k.add("tan", rbox(0.060, 0.040, 0.044, 0.006, 3).move(0.632, 0.752, -1.480), rbox(0.030, 0.028, 0.026, 0.004, 2).move(0.606, 0.748, -1.512))
    k.add("cad", rbox(0.078, 0.004, 0.050, 0.001, 1).move(0.630, 0.730, -1.482))
    k.add("tan", turned([(0, 0.030), (0.010, 0.030), (0.013, 0.024), (0.013, -0.020), (0, -0.022)], (0.604, 0.715, -1.552), "y", 18))
    k.add("plastic", turned([(0, 0.044), (0.012, 0.043), (0.019, 0.034), (0.021, 0.020), (0.021, 0.0), (0.017, -0.004), (0.017, -0.030), (0, -0.030)], (0.648, 0.700, -1.572), "y", 28))
    k.add("hard", rbox(0.036, 0.050, 0.036, 0.004, 3).move(0.655, 0.690, -1.622))
    for i, q in enumerate(((0.632, 0.732, -1.500), (0.604, 0.692, -1.552), (0.648, 0.668, -1.572), (0.655, 0.665, -1.622))):
        lead(k, [q, (q[0] - 0.020, q[1] - 0.020, q[2] - 0.010), (0.575, 0.645, -1.590 + 0.012 * i), (0.560, 0.630, -1.620)], 0.0042, ("hose", "wire", "hose", "tan")[i])
    # air conditioning: two alloy lines, a sight glass and the service ports
    pipe(k, "shield", [(0.225, 0.480, -1.620), (0.300, 0.560, -1.480), (0.400, 0.640, -1.360), (0.425, 0.655, -1.200), (0.340, 0.650, -1.020), (0.300, 0.640, -0.885)], 0.0085, 60, 12)
    pipe(k, "shield", [(0.225, 0.480, -1.590), (0.320, 0.520, -1.440), (0.415, 0.590, -1.340), (0.445, 0.605, -1.200), (0.370, 0.610, -1.020), (0.340, 0.610, -0.885)], 0.0060, 60, 12)
    k.add("hard", turned([(0, 0.022), (0.008, 0.021), (0.010, 0.018), (0.010, 0.0)], (0.412, 0.655, -1.300), "y", 14))
    # hoses from the tank side to the engine
    hose(k, [(0.400, 0.660, -0.990), (0.350, 0.735, -1.010), (0.250, 0.755, -1.020), (0.180, 0.738, -1.010), (0.130, 0.700, -0.985)], 0.0085)


def underneath(k):
    """What shows in the gaps beside the engine: steering, filter, drier, starter wiring, crossmember."""
    k.add("under", rbox(0.94, 0.070, 0.100, 0.015, 3).move(0, 0.300, -1.330))
    for s in (1, -1):
        k.add("under", rbox(0.075, 0.105, 1.12, 0.010, 3).move(0.440 * s, 0.330, -1.440))
        k.add("cast", rbox(0.110, 0.040, 0.075, 0.010, 3).move(0.195 * s, 0.430, -1.330))
        spun(k, "rubber", [(0, 0.0), (0.034, 0.0), (0.038, 0.012), (0.034, 0.040), (0, 0.040)], (0.262 * s, 0.375, -1.330), (-0.35 * s, 0.94, 0), 24)
        pipe(k, "iron", [(0.30 * s, 0.315, -1.93), (0.40 * s, 0.350, -1.86), (0.425 * s, 0.395, -1.70), (0.430 * s, 0.400, -1.52)], 0.0115, 26, 12)
    # steering shaft and its joint down to the box
    spun(k, "steel", [(0.011, 0.0), (0.011, 0.330)], (-0.350, 0.600, -0.885), (-0.10, -0.52, -0.85), 14)
    spun(k, "cast", [(0, -0.020), (0.021, -0.020), (0.023, -0.010), (0.023, 0.018), (0, 0.020)], (-0.372, 0.490, -1.065), (-0.10, -0.52, -0.85), 14)
    k.add("cast", rbox(0.080, 0.110, 0.100, 0.018, 3).move(-0.392, 0.405, -1.230), turned([(0, 0.075), (0.026, 0.073), (0.032, 0.060), (0.034, 0.0)], (-0.392, 0.430, -1.230), "y", 20))
    # oil filter and starter under the runners
    spun(k, "decalfill", [(0, 0.098), (0.030, 0.098), (0.040, 0.090), (0.041, 0.0), (0.036, -0.004)], (-0.150, 0.500, -1.440), (-0.93, -0.30, -0.15), 32)
    spun(k, "under", [(0, 0.0), (0.040, 0.0), (0.042, 0.010), (0.042, 0.150), (0.030, 0.165), (0, 0.165)], (-0.215, 0.400, -1.010), (0, 0, -1), 24)
    # receiver-drier in the right front corner
    k.add("trim", turned([(0, 0.200), (0.026, 0.200), (0.032, 0.192), (0.032, 0.0), (0, 0.0)], (0.405, 0.400, -1.660), "y", 28))
    k.add("cast", rbox(0.050, 0.022, 0.044, 0.005, 2).move(0.405, 0.608, -1.660))
    k.add("chrome", turned([(0, 0.004), (0.007, 0.003), (0.008, 0.0)], (0.405, 0.619, -1.660), "y", 14))
    # engine loom and battery cables that drop between battery and engine
    for r, pts in ((0.0095, [(-0.480, 0.665, -1.560), (-0.430, 0.640, -1.600), (-0.380, 0.600, -1.590), (-0.350, 0.560, -1.480), (-0.320, 0.540, -1.300), (-0.310, 0.560, -1.100), (-0.320, 0.640, -0.960), (-0.330, 0.720, -0.890)]),
                   (0.0070, [(-0.470, 0.560, -1.700), (-0.400, 0.520, -1.690), (-0.330, 0.505, -1.640), (-0.290, 0.480, -1.560), (-0.260, 0.430, -1.200)]),
                   (0.0060, [(-0.380, 0.600, -1.590), (-0.330, 0.590, -1.640), (-0.285, 0.545, -1.640), (-0.262, 0.500, -1.600)]),
                   (0.0085, [(-0.460, 0.480, -1.780), (-0.360, 0.420, -1.760), (-0.300, 0.400, -1.600), (-0.290, 0.390, -1.300)]),
                   (0.0080, [(0.450, 0.560, -1.700), (0.380, 0.500, -1.700), (0.320, 0.480, -1.620), (0.310, 0.440, -1.450)]),
                   (0.0060, [(0.555, 0.630, -1.620), (0.480, 0.600, -1.600), (0.440, 0.560, -1.520), (0.440, 0.520, -1.300), (0.420, 0.560, -1.020), (0.380, 0.640, -0.895)])):
        pipe(k, "hose", pts, r, 60, 10)


def fittings(k):
    underneath(k)
    emissions(k)
    heater(k)
    brakes(k)
    left_apron(k)
    right_apron(k)
