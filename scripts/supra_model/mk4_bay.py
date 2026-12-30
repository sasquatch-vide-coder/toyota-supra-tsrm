"""Engine bay of the MK4 Turbo and its 2JZ-GTE, laid out from photos of unmodified cars.

Seen from the driver's seat: air box, the two turbochargers and their pipes on the right; intake
chamber with the throttle and traction control valves, battery, fuse box and brakes on the left.
Uses the builders in bay.py.
"""
import numpy as np
from lib import *
from surfaces import smoothstep
import bay
import interior as I
import mk4_exterior as X
from bay import bellows, bolt, clamp, curve, extrude, facing, hose, lead, loop_belt, pipe, plug, pulley, soft, spun, sticker, strip, turned, words
from exterior import TOPV
from mk3_bay import borrow, horn

Z0, Z1 = -1.560, -0.930  # front and rear of the cylinder head
FAN = (0.040, 0.455, -1.800)
UP = lambda a, b, y: I.Frame((a, y, b), (0, 1, 0), (0, 0, 1))  # a label read from the front of the car
ALONG = dict(across=(0, 0, 1), up=(1, 0, 0))  # lettering that runs down the engine, read from the driver's side


def loft_x(xs, sections):
    """Closed body through (z, y) outlines at stations along x."""
    R = [np.column_stack([np.full(len(q), x), A(q)[:, 1], A(q)[:, 0]]) for x, q in zip(xs, sections)]
    n = len(R[0])
    return strip(*R, closed=True), Part(R[0], [tuple(range(n))[::-1]]), Part(R[-1], [tuple(range(n))])


# ------------------------------------------------------------------ body around the engine
def shell(k, F):
    skin_ = lambda x, z: F.ev(F.find(np.stack([z, np.maximum(np.abs(x), 1e-4)], -1), TOPV, (0, F.mid)))[:, 1]
    edge = X.HOOD[np.argsort(X.HOOD[:, 2])]
    top = lambda z: np.interp(z, edge[:, 2], edge[:, 1])
    out = lambda z: np.interp(z, edge[:, 2], edge[:, 0])
    arch = X.ARCH["F"]
    over = lambda z: np.array([arch[np.abs(arch[:, 2] - q) < 0.02][:, 1].max() if (np.abs(arch[:, 2] - q) < 0.02).any() else 0 for q in z])
    # gutter for the hood seal, then the apron down to the frame rail
    z = np.linspace(-1.865, -0.640, 110)
    tower = smoothstep(-1.53, -1.38, z) * (1 - smoothstep(-1.15, -0.98, z))
    ledge = np.maximum(0.590 + 0.125 * tower, 0.318 + (over(z) - 0.318) * 1.02 + 0.018)
    ledge = X.gaussian_filter1d(ledge, 3)
    low = top(z) - 0.032
    hip = np.minimum(low - 0.034, ledge + 0.030)
    rows = [
        [out(z) - 0.004, top(z) - 0.012, z], [out(z) - 0.010, low, z], [out(z) - 0.022, low - 0.003, z], [out(z) - 0.052, low - 0.004, z],
        [out(z) - 0.060, low - 0.012, z], [out(z) - 0.068, hip, z], [out(z) - 0.090, np.minimum(ledge + 0.004, hip - 0.004), z], [0.600 + 0 * z, ledge - 0.002, z],
        [0.515 + 0 * z, ledge - 0.010, z], [0.494 + 0 * z, ledge - 0.030, z], [0.480 + 0 * z, 0.48 + 0.06 * tower, z], [0.472 + 0 * z, 0.27 + 0 * z, z],
    ]
    k.add("paint", strip(*[np.stack(r, -1) for r in rows]), mirror=True)
    for q in np.linspace(-1.74, -0.76, 8):
        for s in (1, -1):
            bolt(k, (s * (out(q) - 0.037), top(q) - 0.0345, q))
    for q in (-1.66, -1.30, -0.92):
        for s in (1, -1):
            k.add("rubber", turned([(0, 0.013), (0.009, 0.012), (0.011, 0.008), (0.011, 0.0)], (s * (out(q) - 0.034), top(q) - 0.0355, q), "y", 18))
    # behind the lamps: gutter along the hood's front edge and the back of each lamp
    q = X.even(X.part(X.LAMP, X.NOSE[0], X.HOOD[-1], (0.45, 0.715, -1.90)), 0.006)
    d = np.gradient(q, axis=0)
    H = np.column_stack([d[:, 2], 0 * d[:, 0], -d[:, 0]])
    H /= np.linalg.norm(H, axis=1, keepdims=True)
    H *= np.sign(H[:, 2:].mean())
    row = lambda a, b: q + H * a - A([0, b, 0])
    wall = row(0.052, 0) * [1, 0, 1]
    k.add("paint", strip(row(-0.002, 0.012), row(0.002, 0.022), row(0.006, 0.034), row(0.030, 0.038), row(0.036, 0.046), row(0.040, 0.085)), mirror=True)
    k.add("hard", strip(row(0.034, 0.060), row(0.052, 0.070), wall + [0, 0.560, 0], wall + [0, 0.420, 0]), mirror=True)
    for x, r in ((0.440, 0.040), (0.560, 0.033)):
        c = A([x, 0.632, float(np.interp(x, q[:, 0], q[:, 2])) + 0.048])
        spun(k, "hard", [(r, 0.0), (r, 0.012), (r - 0.005, 0.017), (0.012, 0.018), (0.011, 0.030), (0, 0.031)], c, (0, 0.05, 1), 30)
        spun(k, "hard", [(r, 0.0), (r, 0.012), (r - 0.005, 0.017), (0.012, 0.018), (0.011, 0.030), (0, 0.031)], c * [-1, 1, 1], (0, 0.05, 1), 30)
    # firewall and the shelf from there back to the cowl
    x = np.linspace(-0.700, 0.700, 90)
    base = X.curve("wsBase", 200)
    rear = np.interp(np.abs(x), base[::-1, 0], base[::-1, 2])
    y1 = skin_(x, np.full(90, -0.880)) - 0.036
    y2 = skin_(x, np.maximum(rear - 0.004, -0.880)) - 0.024
    line = lambda y, z_: np.column_stack([x, y + 0 * x, z_ + 0 * x])
    k.add("paint", strip(line(0.262, -0.868), line(0.700, -0.868), line(0.706, -0.878), line(0.722, -0.878), line(0.728, -0.868), line(y1 - 0.012, -0.868), line(y1 - 0.003, -0.873), line(y1, -0.880), line(y1 + 0.001, -0.860), np.column_stack([x, y2, np.maximum(rear, -0.859) + 0.004])))
    k.add("rubber", split(sweep(np.column_stack([x, y1 + 0.004, np.full(90, -0.874)]), rrect(0.013, 0.017, 0.005, 3)), 60))
    k.add("pad", rbox(1.02, 0.30, 0.014, 0.006, 2).move(0.02, 0.560, -0.880))
    k.add("under", strip([(-0.48, 0.262, -2.02), (0.48, 0.262, -2.02)], [(-0.48, 0.262, -0.86), (0.48, 0.262, -0.86)]))
    # strut towers: flat painted tops round an open bearing
    for s in (1, -1):
        at = (0.580 * s, 0.700, -1.255)
        dome = [(0.052, 0.056), (0.054, 0.062), (0.090, 0.062), (0.100, 0.057), (0.112, 0.036), (0.122, 0.010), (0.130, -0.060)]
        p = split(lathe(I.smoothline3([(a, b, 0) for a, b in dome[2:]], 16)[:, :2].tolist()[::-1] + dome[1::-1], 64, "y"), 24).move(*at)
        deep = np.abs(p.v[:, 0]) > 0.60  # under the apron, where the tire needs the room
        p.v[deep, 1] = np.maximum(p.v[deep, 1], 0.716)
        k.add("paint", p)
        k.add("hard", turned([(0.050, 0.0645), (0.078, 0.0645), (0.081, 0.0625)], at, "y", 48))
        k.add("rubber", turned([(0, 0.052), (0.020, 0.052), (0.024, 0.046), (0.034, 0.045), (0.040, 0.057), (0.049, 0.059), (0.0525, 0.054)], at, "y", 44))
        k.add("alu", turned([(0.0495, 0.063), (0.0510, 0.0665), (0.0560, 0.0665), (0.0575, 0.0640)], at, "y", 48))
        k.add("steel", turned([(0, 0.070), (0.007, 0.070), (0.0085, 0.066), (0.0085, 0.050)], at, "y", 6))
        for a in (30, 150, 270):
            c = (at[0] + 0.068 * math.cos(math.radians(a)), at[1] + 0.066, at[2] + 0.068 * math.sin(math.radians(a)))
            bolt(k, c, r=0.0078, mat="cad")
    # radiator support between the lamps, with the hood latch
    x = np.linspace(-0.352, 0.352, 60)
    front = np.interp(np.abs(x), X.NOSE[::-1, 0], X.NOSE[::-1, 2]) + 0.012
    ys = [0.600, 0.624, 0.630, 0.626, 0.622, 0.626, 0.640, 0.646]
    zs = [None, None, None, None, 0.034, 0.018, 0.004, -0.006]
    back = [-1.958, -1.964, -1.976, -1.986]
    k.add("paint", strip(*[np.column_stack([x, np.full(60, y), np.full(60, back[i]) if i < 4 else front + zs[i]]) for i, y in enumerate(ys)]))
    k.add("paint", rbox(1.20, 0.040, 0.050, 0.008, 3).move(0, 0.280, -1.990))
    k.add("paint", rbox(0.050, 0.33, 0.045, 0.008, 3).move(0.385, 0.430, -1.985), mirror=True)
    k.add("steel", rbox(0.090, 0.006, 0.040, 0.002, 2).move(0, 0.630, -2.030), rbox(0.034, 0.010, 0.008, 0.002, 1).move(0.058, 0.635, -2.022))
    k.add("void", rbox(0.052, 0.002, 0.012, 0.0, 1).move(0, 0.6336, -2.030))
    for a in (0.29, 0.11, -0.11, -0.29):
        bolt(k, (a, 0.6295, -1.980), r=0.0065, mat="cad")
    sticker(k, UP(-0.215, -1.998, 0.6262), 0.100, 0.022, "decalfill", 3, 31)


def cooling(k, fan):
    k.add("under", rbox(0.68, 0.300, 0.030, 0.003, 1).move(0, 0.430, -1.915))
    for i in range(44):
        k.add("steel", rbox(0.0016, 0.290, 0.003, 0.0, 1).move(-0.322 + i * 0.015, 0.430, -1.8985))
    tank = roundpoly([(-1.944, 0.582, 0.004), (-1.942, 0.634, 0.016), (-1.888, 0.634, 0.016), (-1.886, 0.582, 0.004)], step=0.006)
    k.add("trim", I.body([(a, b, 0.0) for a, b in tank], -0.345, 0.345, 0.008))
    for i in range(12):
        k.add("trim", rbox(0.007, 0.006, 0.052, 0.002, 2).move(-0.330 + i * 0.030, 0.6345, -1.914))
    for i in range(46):
        k.add("alu", rbox(0.008, 0.004, 0.070, 0.001, 1).move(-0.345 + i * 0.0153, 0.580, -1.915))
    k.add("trim", rbox(0.69, 0.040, 0.056, 0.012, 4).move(0, 0.265, -1.912))
    # filler cap with its warning, and the overflow hose
    c = A([-0.150, 0.632, -1.915])
    k.add("cast", turned([(0.022, 0.0), (0.020, 0.004), (0.020, 0.010), (0.027, 0.012)], c, "y", 32))
    k.add("yellow", turned([(0, 0.0235), (0.026, 0.0235), (0.028, 0.0225)], c, "y", 40))
    k.add("chrome", turned([(0.026, 0.0232), (0.031, 0.0205), (0.0345, 0.0180), (0.0345, 0.0125), (0.030, 0.0115)], c, "y", 40))
    k.add("chrome", rbox(0.020, 0.0030, 0.014, 0.002, 1).move(c[0] + 0.037, c[1] + 0.0155, c[2]), rbox(0.020, 0.0030, 0.014, 0.002, 1).move(c[0] - 0.037, c[1] + 0.0155, c[2]))
    k.add("decal", words("CAUTION", 0.0062, c + A([0, 0.0236, 0.010]), across=(-1, 0, 0), up=(0, 0, 1), depth=0.0004))
    for y in (-0.001, -0.009):
        k.add("decal", rbox(0.032, 0.0004, 0.0026, 0, 1).move(c[0], c[1] + 0.0237, c[2] + y))
    hose(k, [(c[0] - 0.020, c[1] + 0.008, c[2] + 0.006), (-0.210, 0.646, -1.900), (-0.290, 0.648, -1.896), (-0.370, 0.640, -1.880), (-0.420, 0.600, -1.850)], 0.0062, (1, 0))
    sticker(k, UP(-0.262, -1.925, 0.6358), 0.075, 0.030, "hard", 3, 3, "decalfill")
    # moulded shroud that arches over the fan
    cx, cy, zc = FAN
    a = np.linspace(-0.04 * math.pi, 1.04 * math.pi, 56)
    hoop = lambda r, z: np.stack([cx + r * 1.16 * np.cos(a), cy + r * np.sin(a), np.full(56, z)], -1)
    k.add("trim", strip(hoop(0.176, -1.893), hoop(0.188, -1.888), hoop(0.206, -1.868), hoop(0.214, -1.835), hoop(0.212, -1.792), hoop(0.204, -1.764), hoop(0.196, -1.758), hoop(0.191, -1.764), hoop(0.196, -1.835), hoop(0.170, -1.885)))
    k.add("trim", strip(*[[(sx * 0.335, 0.440 + sy * 0.140, -1.896) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(cx + 0.200 * p, cy + 0.140 * q, -1.886) for p, q in ((-0.72, -1), (0.72, -1), (0.72, 1), (-0.72, 1))]], closed=True))
    for i in range(8):
        q = rot((0, 0, 1), i * 45 + 9)
        blade = [(0.050, -0.022, 0.010), (0.050, 0.022, -0.010), (0.120, 0.046, -0.020), (0.176, 0.050, -0.016), (0.183, 0.010, 0.002), (0.174, -0.040, 0.018), (0.110, -0.030, 0.014)]
        fan.add("hard", split(plaque(blade, (0, 0, 0.004))).xf(q, FAN))
    fan.add("hard", turned([(0.058, 0.014), (0.060, 0.012), (0.060, -0.012), (0.050, -0.014)], FAN))
    fan.add("cast", turned([(0.052, -0.030), (0.052, 0.020), (0.020, 0.030), (0.018, 0.110), (0, 0.110)], FAN), turned([(0, -0.036), (0.030, -0.036), (0.052, -0.030)], FAN))
    # upper hose: from the water outlet across the front of the timing cover, then forward to the tank
    p = curve([(0.140, 0.668, -1.530), (0.176, 0.668, -1.538), (0.199, 0.666, -1.578), (0.200, 0.664, -1.618), (0.184, 0.666, -1.647), (0.160, 0.670, -1.657), (0.130, 0.674, -1.668)], 48)
    s = np.linspace(0, 1, 48)
    k.add("cast", split(sweep(p, circle(1.0, 26), (0, 1, 0), scale=np.interp(s, [0, 0.25, 0.42, 0.58, 0.72, 1], [0.021, 0.021, 0.026, 0.026, 0.022, 0.022])), 50))
    k.add("cast", rbox(0.009, 0.066, 0.052, 0.006, 3).move(0.1495, 0.668, -1.530))  # bolted to the side of the head
    for y, z in ((0.026, -0.018), (-0.026, 0.018)):
        bolt(k, (0.1545, 0.668 + y, -1.530 + z), "x", 0.0055, "cad")
    c, way = p[24], p[25] - p[23]  # the thermostat sits in the joint halfway
    fr = facing(c, way)
    for z in (-0.0062, 0.0002):
        k.add("cast", fr(rbox(0.082, 0.052, 0.0060, 0.0028, 2), 0, 0, z + 0.003))
    for a in (0.033, -0.033):
        spun(k, "cad", [(0, 0.0125), (0.0052, 0.0125), (0.0052, 0.0062), (0.0075, 0.0060)], fr.at(a, 0, 0), way, 6)
    spun(k, "gold", [(0, 0.040), (0.0050, 0.040), (0.0050, 0.030), (0.0085, 0.030), (0.0085, 0.022), (0.006, 0.022), (0.006, 0.0)], p[17], (0.75, 0.66, 0), 6)
    spun(k, "cast", [(0.022, 0.0), (0.022, 0.030)], (-0.085, 0.618, -1.892), (0, 0.45, 0.9), 26)
    hose(k, [(0.150, 0.671, -1.660), (0.085, 0.682, -1.690), (0.000, 0.688, -1.702), (-0.070, 0.690, -1.712), (-0.108, 0.692, -1.745), (-0.108, 0.684, -1.800), (-0.092, 0.660, -1.850), (-0.085, 0.632, -1.880)], 0.0240, sides=22)


# ------------------------------------------------------------------ the engine
def covers(k):
    """Cam covers, the raised centre cover with its lettering, and the wide cover over the belts."""
    k.add("cast", rbox(0.290, 0.130, Z1 - Z0, 0.008, 3).move(0, 0.640, (Z0 + Z1) / 2))
    k.add("under", rbox(0.260, 0.300, Z1 - Z0, 0.010, 2).move(0, 0.440, (Z0 + Z1) / 2))
    base = 0.704
    for s in (1, -1):
        sec = roundpoly([(-0.052, base, 0.001), (0.062, base, 0.001), (0.062, base + 0.007, 0.002), (0.056, base + 0.012, 0.003), (0.046, 0.770, 0.018), (-0.046, 0.780, 0.010)], step=0.005)
        sec = sec * [s, 1] + A([0.094 * s, 0])
        z, c = soft(Z0 + 0.020, Z1 - 0.002, 0.012)
        k.add("cast", extrude(sec, z, c, (0.094 * s, base)))
        for i in range(6):
            bolt(k, (0.151 * s, base + 0.009, -1.46 + 0.1 * i), r=0.0048, mat="cad")
        for i in range(5):  # cast ribs across the cover
            k.add("cast", rbox(0.050, 0.004, 0.006, 0.0015, 2).xf(rot((0, 0, 1), -17 * s)).move(0.116 * s, 0.7735, -1.40 + 0.09 * i))
    # centre cover: rises between the cam covers and runs into the front one
    half = roundpoly([(-1.0, 0.0, 0.0), (-0.86, 1.0, 0.16), (0.86, 1.0, 0.16), (1.0, 0.0, 0.0)], closed=False, step=0.045)
    n = len(half)
    zs = A([-1.470, -1.440, -1.400, -1.200, -1.000, -0.958, -0.946, -0.940])
    hs = A([0.797, 0.801, 0.804, 0.815, 0.823, 0.824, 0.818, 0.790])
    ws = A([0.070, 0.066, 0.064, 0.064, 0.064, 0.064, 0.063, 0.061])
    rows = [np.column_stack([half[:, 0] * w, 0.752 + (h - 0.752) * half[:, 1], np.full(n, z)]) for z, h, w in zip(zs, hs, ws)]
    k.add("camgreen", strip(*rows), Part(rows[-1], [tuple(range(n))]))
    lid = lambda z: float(np.interp(z, zs, hs))
    lift = math.atan2(0.011, 0.200)
    line = dict(across=(0, math.sin(lift), math.cos(lift)), up=(1, 0, 0))
    k.add("shield", words("3000", 0.0260, (0.002, lid(-1.268), -1.268), depth=0.0022, **line), words("TWIN TURBO", 0.0165, (0.002, lid(-1.100), -1.100), depth=0.0022, **line))
    top = Plane((0.002, lid(-1.365), -1.365), line["across"], line["up"])
    for o, hs in X.emblem(0.0440, 0.0300):
        k.add("shield", panel(top, o, hs, off=0.0022, gap=0, hole_gap=0, r=0.0006, depth=0.0030, da=0.05, db=0.05, segs=2))
    for z in (-1.42, -1.215, -1.005):
        for s in (1, -1):
            k.add("camgreen", rbox(0.020, 0.012, 0.022, 0.004, 3).move(0.064 * s, 0.784, z))
            bolt(k, (0.066 * s, 0.7905, z), r=0.0055, mat="steel")
    # front cover: a broad smooth cap over ribbed sides
    cap = roundpoly([(-0.158, 0.0, 0.0), (-0.152, 0.72, 0.016), (-0.118, 1.0, 0.030), (0.118, 1.0, 0.030), (0.152, 0.72, 0.016), (0.158, 0.0, 0.0)], closed=False, step=0.006)
    cap = np.column_stack([np.interp(np.linspace(0, 1, 60), np.linspace(0, 1, len(cap)), cap[:, i]) for i in (0, 1)])
    m = len(cap)
    zf = A([-1.634, -1.632, -1.625, -1.612, -1.590, -1.540, -1.500, -1.478, -1.466, -1.458])
    hf = A([0.716, 0.732, 0.747, 0.757, 0.765, 0.778, 0.788, 0.790, 0.786, 0.756])
    wf = A([0.950, 0.968, 0.985, 0.996, 1.000, 1.000, 1.000, 0.995, 0.985, 0.960])
    rows = [np.column_stack([cap[:, 0] * w, 0.704 + (h - 0.704) * cap[:, 1] + 0.004 * (1 - (cap[:, 0] / 0.158) ** 2) * cap[:, 1], np.full(m, z)]) for z, h, w in zip(zf, hf, wf)]
    k.add("camgreen", strip(*rows), Part(rows[0], [tuple(range(m))[::-1]]), Part(rows[-1], [tuple(range(m))]))
    for i in range(6):
        y = 0.698 - 0.0135 * i
        g = 0.004 if i % 2 else 0.0
        prof = roundpoly([(-0.150 + g, -1.628 + g, 0.022), (0.150 - g, -1.628 + g, 0.022), (0.150 - g, -1.470, 0.004), (-0.150 + g, -1.470, 0.004)], step=0.008)
        k.add("camgreen", strip(*[np.column_stack([prof[:, 0], np.full(len(prof), y_), prof[:, 1]]) for y_ in (y + 0.0062, y + 0.0045, y - 0.0045, y - 0.0062)], closed=True))
    # oil filler on the intake side
    c = A([-0.092, 0.776, -1.405])
    k.add("cast", turned([(0.034, -0.012), (0.032, 0.004), (0.026, 0.006)], c, "y", 36))
    k.add("hard", turned([(0, 0.026), (0.028, 0.026), (0.0345, 0.023), (0.0355, 0.009), (0.031, 0.005)], c, "y", 44))
    for i in range(14):
        a = i * math.pi / 7
        k.add("hard", rbox(0.004, 0.015, 0.007, 0.0015, 1).xf(rot((0, 1, 0), -math.degrees(a))).move(c[0] + 0.0350 * math.cos(a), c[1] + 0.0155, c[2] + 0.0350 * math.sin(a)))
    k.add("hard", rbox(0.052, 0.010, 0.011, 0.003, 3).xf(rot((0, 1, 0), 28)).move(c[0], c[1] + 0.029, c[2]))
    k.add("decalfill", rbox(0.026, 0.0005, 0.0040, 0, 1).xf(rot((0, 1, 0), 28)).move(c[0], c[1] + 0.0343, c[2]))


def front(k):
    """Timing cover, belts and what they drive."""
    fr = I.Frame((0, 0, Z0), (0, 0, -1))
    shape = roundpoly([(-0.142, 0.380, 0.004), (0.142, 0.380, 0.004), (0.146, 0.600, 0.03), (0.146, 0.622, 0.010), (-0.146, 0.622, 0.010), (-0.146, 0.600, 0.03)], step=0.010)
    k.add("hard", fr(I.slab(shape, 0.005, 0.060, da=0.05), dz=0.060))
    zp = Z0 - 0.082
    wheels = [(0, 0.320, 0.075), (FAN[0], FAN[1], 0.060), (-0.205, 0.560, 0.034), (0.215, 0.520, 0.056), (0.150, 0.380, 0.034), (-0.215, 0.400, 0.055)]
    for x, y, q in wheels:
        pulley(k, x, y, zp, q)
    loop_belt(k, wheels, zp)
    # alternator, pump and compressor behind their pulleys
    c = A([-0.205, 0.560, Z0 - 0.064])
    k.add("cast", turned([(0.012, -0.004), (0.050, -0.004), (0.062, 0.006), (0.065, 0.018), (0.065, 0.044)], c, n=44), turned([(0.065, 0.078), (0.065, 0.108), (0.058, 0.122), (0.030, 0.128), (0, 0.128)], c, n=44))
    k.add("under", turned([(0.0635, 0.044), (0.0635, 0.078)], c, n=44))
    for i in range(16):
        a = i * math.pi / 8
        k.add("cast", rbox(0.0055, 0.0045, 0.040, 0.001, 1).xf(rot((0, 0, 1), math.degrees(a))).move(c[0] - 0.0645 * math.sin(a), c[1] + 0.0645 * math.cos(a), c[2] + 0.060))
    k.add("cast", turned([(0, 0.0), (0.050, 0.0), (0.054, 0.010), (0.054, 0.110), (0, 0.110)], (0.215, 0.520, Z0 - 0.060)))
    k.add("cast", turned([(0, 0.0), (0.056, 0.0), (0.060, 0.010), (0.060, 0.170), (0, 0.170)], (-0.215, 0.400, Z0 - 0.060)))
    # crank sensor plug and loom beside the cover
    plug(k, (-0.170, 0.690, -1.600), (-0.2, 0.9, -0.2), "hard")
    lead(k, [(-0.172, 0.712, -1.604), (-0.180, 0.735, -1.560), (-0.172, 0.740, -1.480), (-0.168, 0.735, -1.380)], 0.0050, "hose")


def air_box(k):
    """Air cleaner in the right front corner and the snorkel that draws from above the radiator."""
    sec = lambda z0, z1, y0, y1, r=0.014: roundpoly([(z0, y0, 0.008), (z1, y0, 0.008), (z1, y1, r), (z0, y1 - 0.030, r)], step=0.011)
    same = lambda q, m=54: np.column_stack([np.interp(np.linspace(0, 1, m, endpoint=False), np.linspace(0, 1, len(q) + 1), np.r_[q[:, i], q[0, i]]) for i in (0, 1)])
    # lower tray, then the lid with two raised bands and its clips
    X_ = (0.668, 0.660, 0.420, 0.412)
    k.add("hard", *loft_x(X_, [same(sec(-1.832, -1.664, 0.440, 0.640)), same(sec(-1.838, -1.660, 0.434, 0.648)), same(sec(-1.852, -1.660, 0.434, 0.652)), same(sec(-1.848, -1.664, 0.440, 0.646))]))
    k.add("trim", *loft_x((0.674, 0.408), [same(sec(-1.846, -1.654, 0.640, 0.668, 0.004)), same(sec(-1.860, -1.654, 0.640, 0.672, 0.004))]))
    xs = [0.664, 0.655, 0.640, 0.520, 0.512, 0.496, 0.488, 0.476, 0.460, 0.452, 0.420, 0.412]
    up = [0.0, 0.014, 0.020, 0.024, 0.029, 0.029, 0.024, 0.024, 0.029, 0.029, 0.024, 0.008]
    k.add("trim", *loft_x(xs, [same(sec(-1.834, -1.668, 0.655, 0.690 + u + 0.012 * (0.664 - x) / 0.25)) for x, u in zip(xs, up)]))
    for x in (0.600, 0.480):
        for z, s in ((-1.655, 1), (-1.852, -1)):
            k.add("steel", rbox(0.014, 0.036, 0.003, 0.001, 1).move(x, 0.662, z + 0.002 * s), rbox(0.020, 0.006, 0.006, 0.002, 1).move(x, 0.680, z + 0.003 * s))
    # snorkel: narrows and falls towards the middle of the car
    xs = [0.416, 0.400, 0.360, 0.310, 0.250, 0.180, 0.110, 0.070, 0.056]
    z0 = [-1.846, -1.866, -1.905, -1.945, -1.962, -1.964, -1.962, -1.956, -1.944]
    z1 = [-1.690, -1.700, -1.735, -1.785, -1.830, -1.856, -1.872, -1.886, -1.900]
    y0 = [0.655, 0.650, 0.648, 0.644, 0.641, 0.640, 0.640, 0.640, 0.641]
    y1 = [0.722, 0.724, 0.722, 0.716, 0.702, 0.688, 0.678, 0.668, 0.650]
    k.add("trim", *loft_x(xs, [same(roundpoly([(a, c, 0.004), (b, c, 0.004), (b, d, 0.018), (a, max(d - 0.028, c + 0.006), 0.012)], step=0.009)) for a, b, c, d in zip(z0, z1, y0, y1)]))
    at = I.Frame((0.232, 0.6890, -1.902), (0.12, 0.955, -0.26), (0, 0.26, 0.955))
    k.add("decalfill", at(rbox(0.076, 0.094, 0.0006, 0, 1)))
    k.add("lead", *[at(rbox(0.050, 0.0022, 0.0004, 0, 1), -0.008, y, 0.0006) for y in np.linspace(0.040, 0.004, 7)], *[at(rbox(0.066, 0.0018, 0.0004, 0, 1), 0, y, 0.0006) for y in (-0.030, -0.036, -0.042)])
    k.add("gloss", at(rbox(0.013, 0.026, 0.0004, 0, 1), 0.030, 0.010, 0.0006))
    k.add("wire", at(rbox(0.030, 0.0022, 0.0004, 0, 1), 0.012, -0.022, 0.0006))
    for x, z in ((0.330, -1.900), (0.090, -1.940)):
        bolt(k, (x, 0.690 if x > 0.2 else 0.6605, z), r=0.0075, mat="steel")
    # airflow meter on the back of the box, low enough to pass under the boost hose
    k.add("hard", rbox(0.092, 0.084, 0.010, 0.008, 3).move(0.454, 0.608, -1.655))
    spun(k, "hard", [(0.036, 0.0), (0.041, 0.002), (0.041, 0.034), (0.037, 0.038), (0.037, 0.056)], (0.452, 0.606, -1.656), (0, 0, 1), 34)
    k.add("trim", rbox(0.034, 0.018, 0.034, 0.004, 3).move(0.452, 0.653, -1.632))
    plug(k, (0.470, 0.660, -1.612), (0.35, 0.1, 1), "hard", (0.022, 0.014, 0.022))
    # boost pipe: from the turbos' hose out to the corner and down through the apron to the intercooler
    path = curve([(0.632, 0.520, -1.606), (0.632, 0.600, -1.606), (0.627, 0.664, -1.600), (0.602, 0.708, -1.575), (0.558, 0.726, -1.553), (0.500, 0.728, -1.548), (0.450, 0.728, -1.556)], 60)
    k.add("trim", split(sweep(path, circle(0.0400, 28), (0, 0, 1)), 50))
    k.add("rubber", turned([(0.039, 0.012), (0.046, 0.010), (0.056, 0.002), (0.058, -0.006)], (0.632, 0.592, -1.606), "y", 40))
    ribs = curve([(0.462, 0.728, -1.554), (0.425, 0.730, -1.560), (0.392, 0.734, -1.560)], 50)
    s = np.linspace(0, 1, 50)
    k.add("hose", split(sweep(ribs, circle(0.0405, 28), (0, 1, 0), scale=1 + 0.045 * np.abs(np.sin(s * math.pi * 5)) ** 0.7), 50))
    clamp(k, ribs[4], ribs[5] - ribs[3], 0.0425, "steel", 0.010)
    clamp(k, ribs[-4], ribs[-3] - ribs[-5], 0.0425, "steel", 0.011)


def turbos(k):
    """The two turbochargers with their pipes.

    Air comes from the meter behind the air box through the ribbed duct into the cast connector, which feeds both
    compressors at their outer ends. Their outlets join in the cast pipe at the front, and the hose from there goes
    down through the apron to the intercooler. The turbines face each other and share one outlet.
    """
    def cast(pts, r, sides=22, mat="cast", n=44):
        p = curve(pts, n)
        s = np.linspace(0, 1, n)
        r = X.gaussian_filter1d(r(p), 2) if callable(r) else r
        k.add(mat, split(horn(p, np.interp(s, np.linspace(0, 1, len(r)), r) if np.ndim(r) else np.full(n, r), sides), 48))
        return p

    def sleeve(p, i, j, r):
        """Rubber coupler over a pipe, with a clamp at each end."""
        q = p[i:j + 1]
        k.add("hose", split(sweep(curve(q[::max(1, len(q) // 5)], 14), circle(r + 0.0035, 22), (0, 1, 0) if abs(q[-1][2] - q[0][2]) > 0.02 else (0, 0, 1)), 50))
        for a, b in ((i + 1, 1), (j - 1, -1)):
            clamp(k, p[a], p[a + 1] - p[a - 1], r + 0.0040, "steel", 0.008)

    # boost: from the rear compressor forward along the cam cover, the front one joining it before the hose
    main = cast([(0.254, 0.610, -1.045), (0.247, 0.665, -1.050), (0.241, 0.715, -1.080), (0.238, 0.738, -1.140), (0.237, 0.744, -1.250), (0.240, 0.748, -1.360),
                 (0.250, 0.751, -1.420), (0.268, 0.754, -1.470), (0.305, 0.748, -1.518), (0.350, 0.740, -1.548), (0.398, 0.734, -1.560)],
                lambda p: np.where(p[:, 2] > -1.40, 0.025, np.interp(p[:, 0], [0.248, 0.272, 0.300, 0.340, 0.398], [0.0255, 0.0345, 0.0395, 0.0360, 0.0345])), 26, n=90)
    a, b = (int(np.argmin(np.abs(main[:, 2] - q))) for q in (-1.338, -1.388))
    sleeve(main, a, b, 0.0255)
    side = cast([(0.302, 0.655, -1.425), (0.310, 0.690, -1.425), (0.322, 0.724, -1.436), (0.326, 0.744, -1.468), (0.308, 0.749, -1.512)], [0.0235, 0.0235, 0.0245, 0.0270], 22)
    sleeve(side, 13, 24, 0.0245)
    k.add("cast", rbox(0.040, 0.020, 0.030, 0.006, 3).move(0.292, 0.786, -1.492))
    for x, z in ((0.281, -1.490), (0.303, -1.494)):
        bolt(k, (x, 0.7975, z), r=0.0050, mat="cad")
    # compressor at the outer end of each, turbine at the inner one
    t = np.linspace(0.1, 1.95 * math.pi, 46)
    for zc, zt, s in ((-1.425, -1.318, 1), (-1.045, -1.152, -1)):  # s: which way the turbine lies
        for z, r0, r1, mat, d in ((zc, 0.040, 0.026, "cast", -s), (zt, 0.040, 0.026, "iron", s)):
            path = np.column_stack([0.300 + (0.050 - 0.001 * t) * np.cos(t), 0.600 + (0.050 - 0.001 * t) * np.sin(t), np.full(46, z)])
            k.add(mat, split(horn(path, np.linspace(r1, r0, 46) * 0.80, 18), 50))
            spun(k, mat, [(0.020, -0.040), (0.050, -0.030), (0.050, 0.026), (0.044, 0.032), (0.036, 0.034), (0.036, 0.046)], (0.300, 0.600, z), (0, 0, d), 36)
        k.add("iron", turned([(0.028, -0.045), (0.028, 0.045)], (0.300, 0.600, (zc + zt) / 2)))
        for i in range(6):
            q = i * math.pi / 3 + 0.3
            bolt(k, (0.300 + 0.044 * math.cos(q), 0.600 + 0.044 * math.sin(q), (zc + zt) / 2 + 0.018 * s), "z", 0.0042, "steel")
    # shared turbine outlet and the pipe down from it; exhaust manifold and its shields
    k.add("iron", turned([(0.040, -0.052), (0.043, -0.040), (0.043, 0.040), (0.040, 0.052)], (0.300, 0.600, -1.235)))
    cast([(0.305, 0.600, -1.235), (0.342, 0.578, -1.235), (0.358, 0.510, -1.225), (0.350, 0.410, -1.170), (0.320, 0.320, -1.060)], [0.036, 0.035, 0.033, 0.033], 20, "iron")
    k.add("iron", rbox(0.070, 0.090, 0.520, 0.020, 3).move(0.182, 0.600, -1.235))
    z = np.linspace(-1.470, -1.000, 40)
    wave = 0.005 * np.cos((z + 1.47) / 0.47 * 2 * math.pi * 4)
    k.add("shield", strip(*[np.column_stack([np.full(40, x) + (wave * 0.5 if 0 < i < 3 else 0), np.full(40, y), z]) for i, (x, y) in enumerate(((0.160, 0.668), (0.174, 0.690), (0.204, 0.692), (0.215, 0.674), (0.217, 0.625)))]))
    z = np.linspace(-1.372, -1.098, 30)
    dent = 0.004 * np.cos((z + 1.372) / 0.274 * 2 * math.pi * 3)
    k.add("shield", strip(*[np.column_stack([np.full(30, x) + (dent if 1 < i < 4 else 0), np.full(30, y), z]) for i, (x, y) in enumerate(((0.346, 0.646), (0.374, 0.642), (0.394, 0.618), (0.398, 0.560), (0.394, 0.510), (0.380, 0.480)))][::-1]))
    # intake connector: a round mouth on top, one arm forward and one back, each turning into a compressor
    fore = cast([(0.318, 0.694, -1.115), (0.320, 0.696, -1.190), (0.338, 0.694, -1.270), (0.362, 0.684, -1.360), (0.374, 0.668, -1.430), (0.372, 0.642, -1.490), (0.346, 0.614, -1.522), (0.315, 0.602, -1.512), (0.300, 0.600, -1.478)],
                [0.0370, 0.0365, 0.0330, 0.0280, 0.0275, 0.0280, 0.0300, 0.0330, 0.0350], 24, n=80)
    a, b = (int(np.argmin(np.abs(fore[:50, 2] - q))) for q in (-1.375, -1.435))
    sleeve(fore, a, b, 0.0285)
    cast([(0.318, 0.694, -1.135), (0.317, 0.693, -1.060), (0.316, 0.684, -0.995), (0.310, 0.655, -0.952), (0.303, 0.620, -0.950), (0.300, 0.600, -0.992)], [0.0370, 0.0355, 0.0330, 0.0330, 0.0340, 0.0350], 24, n=56)
    for q in (-1.476, -0.994):
        clamp(k, (0.300, 0.600, q), (0, 0, 1), 0.0365, "steel", 0.009)
    cast([(0.318, 0.690, -1.120), (0.321, 0.714, -1.123), (0.327, 0.738, -1.129)], [0.0380, 0.0365, 0.0365], 28, n=14)
    # ribbed duct from the airflow meter, below the boost hose, past the strut tower and over into the connector
    duct = curve([(0.452, 0.606, -1.612), (0.453, 0.610, -1.560), (0.455, 0.630, -1.500), (0.454, 0.668, -1.435), (0.446, 0.712, -1.365), (0.432, 0.748, -1.300), (0.420, 0.762, -1.262)], 54)
    k.add("trim", split(sweep(duct, circle(0.0385, 30), (0, 1, 0)), 50))
    clamp(k, duct[2], duct[3] - duct[1], 0.0400, "steel", 0.010)
    p = bellows(k, [(0.424, 0.758, -1.274), (0.408, 0.772, -1.232), (0.380, 0.782, -1.186), (0.350, 0.772, -1.148), (0.332, 0.750, -1.131), (0.325, 0.728, -1.126)], 0.0390, 0.0145, 0.07, (0.10, 0.80), 0.98)
    clamp(k, p[3], p[4] - p[2], 0.0410, "steel", 0.010)
    clamp(k, p[-8], p[-7] - p[-9], 0.0400, "steel", 0.010)
    # valve bodies on the boost pipe, each under its actuator, and the waste gate's with its rod
    k.add("cast", rbox(0.054, 0.050, 0.048, 0.008, 3).move(0.238, 0.746, -1.300), rbox(0.044, 0.044, 0.036, 0.008, 3).move(0.239, 0.742, -1.128))
    pipe(k, "steel", [(0.300, 0.722, -1.366), (0.301, 0.690, -1.364), (0.304, 0.655, -1.350)], 0.0032, 10, 8)
    for at, d in (((0.300, 0.752, -1.366), (0.05, 1, 0)), ((0.246, 0.788, -1.300), (0, 1, 0)), ((0.241, 0.786, -1.128), (0.05, 1, 0))):
        spun(k, "cad", [(0.010, -0.034), (0.012, -0.012), (0.024, -0.008), (0.0275, -0.003), (0.0275, 0.003)], at, d, 30)
        spun(k, "hard", [(0.0270, 0.003), (0.0240, 0.013), (0.0100, 0.017), (0.0060, 0.018), (0.0050, 0.028), (0, 0.028)], at, d, 30)
    # steel vacuum lines along the exhaust cam cover, their hoses held by white clips
    for i in range(4):
        x, y = 0.176 + 0.0105 * i, 0.792 - 0.002 * i
        pipe(k, "gloss", [(x - 0.006, 0.735, -1.418), (x - 0.004, 0.768, -1.417), (x - 0.002, y - 0.006, -1.406), (x, y, -1.380), (x, y + 0.010, -1.200), (x, y + 0.012, -1.020), (x + 0.010, y, -0.965), (x + 0.040, y - 0.020, -0.945)], 0.0033, 70, 8)
    for z in (-1.360, -1.190, -1.030):
        k.add("cad", rbox(0.052, 0.003, 0.012, 0.001, 1).move(0.192, float(np.interp(z, [-1.38, -1.2], [0.7955, 0.8060])), z))
    runs = [
        [(0.246, 0.814, -1.300), (0.254, 0.828, -1.330), (0.268, 0.822, -1.400), (0.276, 0.806, -1.455), (0.283, 0.792, -1.482)],
        [(0.301, 0.778, -1.366), (0.316, 0.796, -1.385), (0.338, 0.800, -1.430), (0.326, 0.796, -1.475), (0.308, 0.789, -1.492)],
        [(0.214, 0.806, -1.250), (0.250, 0.822, -1.230), (0.296, 0.830, -1.214), (0.350, 0.826, -1.186)],
        [(0.241, 0.812, -1.128), (0.254, 0.830, -1.105), (0.300, 0.828, -1.075), (0.352, 0.806, -1.060), (0.394, 0.776, -1.030)],
        [(0.206, 0.808, -1.060), (0.232, 0.832, -1.050), (0.276, 0.836, -1.010), (0.330, 0.826, -0.970), (0.400, 0.800, -0.955)],
        [(0.262, 0.790, -1.480), (0.236, 0.800, -1.470), (0.222, 0.792, -1.420)],
    ]
    for i, r in enumerate(runs):
        big = i in (0, 3)
        hose(k, r, 0.0095 if big else 0.0064, (0, 0), sides=12)
        p = curve(r, 40)
        for j in (3, 35):
            clamp(k, p[j], p[j + 1] - p[j - 1], 0.0102 if big else 0.0070, "decalfill" if i % 2 == 0 else "steel", 0.007)


def induction(k):
    """Intake chamber along the driver's side, the two throttle bodies and the braided elbow."""
    z = A([-1.392, -1.388, -1.376, -1.340, -1.250, -1.100, -0.985, -0.960, -0.948, -0.944])
    w = A([0.030, 0.037, 0.0395, 0.0400, 0.0405, 0.0415, 0.0415, 0.0385, 0.030, 0.012])
    t = np.linspace(0, 2 * math.pi, 44, endpoint=False)
    sq = lambda q, e: np.sign(q) * np.abs(q) ** e
    xc = np.interp(z, [-1.39, -0.94], [-0.282, -0.268])
    yc = np.interp(z, [-1.39, -0.94], [0.756, 0.790])
    k.add("cast", strip(*[np.column_stack([x + a * 1.06 * sq(np.cos(t), 0.72), y + a * 0.92 * sq(np.sin(t), 0.72), np.full(44, q)]) for q, a, x, y in zip(z, w, xc, yc)], closed=True))
    at = lambda q: (float(np.interp(q, z, xc)), float(np.interp(q, z, yc)))
    for i in range(6):  # runners go down and under to the head
        q = -1.345 + i * 0.075
        x, y = at(q)
        k.add("cast", split(horn(curve([(x - 0.010, y - 0.010, q), (x - 0.050, y - 0.030, q), (x - 0.060, y - 0.090, q - 0.010), (x - 0.018, 0.630, q - 0.022), (-0.200, 0.618, q - 0.030), (-0.135, 0.626, q - 0.035)], 28), np.linspace(0.027, 0.0205, 28), 18), 50))
        spun(k, "hard", [(0, -0.020), (0.008, -0.020), (0.009, 0.010), (0.006, 0.024), (0, 0.024)], (-0.178, 0.668, q - 0.034), (-0.45, 0.85, 0), 14)
        plug(k, (-0.194, 0.698, q - 0.034), (-0.45, 0.85, 0), "hard", (0.014, 0.012, 0.018))
    k.add("cast", rbox(0.022, 0.022, 0.470, 0.004, 2).move(-0.196, 0.688, -1.190))
    # raised casting seams and bolts on the chamber
    for q in (-1.32, -1.18, -1.04):
        x, y = at(q)
        bolt(k, (x + 0.046, y + 0.010, q), "x", 0.0055, "cad")
    # traction control plate where the bodies bolt on
    x, y = at(-1.40)
    k.add("cast", rbox(0.106, 0.100, 0.014, 0.008, 3).move(x, y - 0.004, -1.398), rbox(0.100, 0.096, 0.012, 0.008, 3).move(x, y - 0.006, -1.412))
    plate = I.Frame((x + 0.002, y + 0.0455, -1.372), (0, 1, 0), (0, 0, 1))
    k.add("cast", rbox(0.090, 0.016, 0.036, 0.003, 2).move(x + 0.002, y + 0.0365, -1.372))
    k.add("gloss", plate(rbox(0.078, 0.021, 0.0010, 0, 1)))
    k.add("decalfill", words("TRACTION CONTROL", 0.0066, plate.at(0, 0, 0.0006), across=(-1, 0, 0), up=(0, 0, 1), depth=0.0004))
    # two valves in a row, each with its spindle, motor and sensor
    for q, n in ((-1.446, 0), (-1.500, 1)):
        c = A([x - 0.002 * n, y - 0.008 - 0.003 * n, q])
        k.add("cast", turned([(0.036, -0.027), (0.0415, -0.025), (0.0415, -0.015), (0.0385, -0.012), (0.0385, 0.014), (0.0425, 0.017), (0.0425, 0.026)], c, n=44))
        k.add("cast", rbox(0.100, 0.030, 0.034, 0.006, 3).move(*c), rbox(0.030, 0.090, 0.026, 0.006, 3).move(c[0] + 0.020, c[1], c[2]))
        spun(k, "cast" if n else "hard", [(0, 0.044), (0.022, 0.044), (0.027, 0.038), (0.027, 0.0)], c + A([-0.046, 0.002, 0]), (-1, 0.05, 0), 30)
        spun(k, "hard", [(0, 0.026), (0.017, 0.026), (0.020, 0.022), (0.020, 0.0)], c + A([0.050, 0.0, 0]), (1, 0.05, 0), 26)
        for s in (1, -1):
            for g in (1, -1):
                bolt(k, tuple(c + A([0.030 * s, 0.030 * g, -0.028])), "z", 0.0048, "cad")
        plug(k, tuple(c + A([-0.070, 0.028, 0.004])), (-0.3, 0.9, 0.2), "hard", (0.022, 0.014, 0.024))
    k.add("decalfill", rbox(0.0004, 0.016, 0.022, 0, 1).move(x - 0.0915, y - 0.004, -1.500))
    # rubber elbow with its woven pattern, down to the intercooler
    path = curve([(x - 0.002, y - 0.011, -1.520), (x - 0.004, y - 0.013, -1.570), (x - 0.012, y - 0.032, -1.640), (x - 0.022, y - 0.085, -1.705), (x - 0.028, 0.590, -1.742), (x - 0.030, 0.480, -1.760), (x - 0.030, 0.370, -1.768), (x - 0.030, 0.290, -1.770)], 100)
    ph = np.linspace(0, 2 * math.pi, 48, endpoint=False)
    _, s_, u_ = frames(path, (1, 0, 0))
    i = np.arange(100)[:, None]
    r = 0.0425 * (1 + 0.013 * (np.cos(12 * ph + i * 0.80) * np.cos(12 * ph - i * 0.80)))
    pts = path[:, None] + s_[:, None] * (r * np.cos(ph))[..., None] + u_[:, None] * (r * np.sin(ph))[..., None]
    k.add("hose", split(strip(*pts, closed=True), 60))
    clamp(k, path[3], path[4] - path[2], 0.0435, "steel", 0.011)
    # linkage and hoses between chamber and cam cover
    k.add("cad", turned([(0.010, 0.0), (0.026, 0.0), (0.028, 0.003), (0.026, 0.006), (0, 0.006)], (x + 0.072, y + 0.004, -1.446), "x", 28))
    lead(k, [(x + 0.074, y + 0.030, -1.446), (-0.170, 0.812, -1.380), (-0.110, 0.838, -1.180), (0.000, 0.852, -1.030), (0.130, 0.852, -0.960), (0.300, 0.836, -0.915)], 0.0042, "hose")
    for i, r in enumerate(([(-0.236, 0.772, -1.300), (-0.210, 0.800, -1.310), (-0.186, 0.786, -1.350), (-0.180, 0.750, -1.400)], [(-0.232, 0.786, -1.090), (-0.206, 0.812, -1.090), (-0.178, 0.800, -1.060), (-0.170, 0.765, -1.020)], [(-0.236, 0.780, -1.200), (-0.200, 0.806, -1.190), (-0.178, 0.790, -1.170), (-0.174, 0.750, -1.150)])):
        lead(k, r, 0.0055, "hose")
    for q in (-1.28, -1.12, -0.99):
        plug(k, (-0.196, 0.768, q), (0.1, 0.95, 0.1), "green" if q > -1.2 else "hard", (0.018, 0.014, 0.022))
    # brake booster hose from the back of the chamber
    x, y = at(-0.98)
    spun(k, "decalfill", [(0.0130, 0.0), (0.0130, 0.012)], (x - 0.040, y + 0.012, -0.985), (-1, 0.2, 0), 20)
    hose(k, [(x - 0.030, y + 0.010, -0.985), (-0.350, 0.812, -0.985), (-0.376, 0.826, -0.965), (-0.372, 0.838, -0.935), (-0.340, 0.838, -0.912), (-0.345, 0.800, -0.900)], 0.0115, (1, 0), sides=16)
    spun(k, "hard", [(0, 0.030), (0.017, 0.028), (0.024, 0.020), (0.025, 0.0), (0.018, -0.006)], (-0.232, 0.812, -0.955), (0, 1, 0), 26)
    k.add("green", turned([(0, 0.0315), (0.009, 0.0312), (0.010, 0.029)], (-0.232, 0.812, -0.955), "y", 20))


# ------------------------------------------------------------------ on the aprons and the firewall
def left_side(k):
    """Battery, fuse box, power steering reservoir, igniter and brakes."""
    b = A([-0.512, 0.0, -1.742])
    k.add("hard", rbox(0.232, 0.190, 0.168, 0.006, 3).move(b[0], 0.590, b[2]))
    k.add("hard", rbox(0.236, 0.022, 0.172, 0.005, 3).move(b[0], 0.692, b[2]))
    top = 0.7035
    sticker(k, UP(b[0] + 0.012, b[2] + 0.020, top), 0.140, 0.034, "decalfill", 2, 11, "wire")
    for s in (1, -1):
        k.add("hard", rbox(0.090, 0.008, 0.044, 0.003, 2).move(b[0] + 0.052 * s, top + 0.003, b[2] - 0.032))
        sticker(k, UP(b[0] + 0.052 * s, b[2] - 0.032, top + 0.0074), 0.078, 0.034, "hard", 4, 12 + s, "decalfill")
    k.add("wire", I.Frame((b[0], 0.625, b[2] - 0.0845), (0, 0, -1))(rbox(0.200, 0.034, 0.0008, 0, 1)))
    k.add("decalfill", words("TOYOTA", 0.0200, (b[0], 0.625, b[2] - 0.0850), across=(-1, 0, 0), up=(0, 1, 0), depth=0.0006))
    # hold-down strap from front to back, terminals and cables
    k.add("trim", split(sweep([(b[0] - 0.008, 0.560, b[2] - 0.098), (b[0] - 0.008, 0.680, b[2] - 0.096), (b[0] - 0.006, 0.712, b[2] - 0.084), (b[0] + 0.004, 0.7140, b[2] - 0.020), (b[0] + 0.016, 0.7140, b[2] + 0.050), (b[0] + 0.020, 0.712, b[2] + 0.090)], rrect(0.026, 0.0045, 0.0018, 2), A([(0, 0, -1), (0, 0.1, -1), (0, 0.8, -0.6), (0, 1, 0), (0, 1, 0), (0, 1, 0)])), 40))
    bolt(k, (b[0] + 0.019, 0.7165, b[2] + 0.080), r=0.0075, mat="cad")
    for s, m in ((1, "wire"), (-1, "cast")):
        q = A([b[0] + 0.094 * s, top, b[2] + 0.046])
        k.add("shield", turned([(0, 0.018), (0.0075, 0.018), (0.0085, 0.0)], q, "y", 16))
        k.add("shield", rbox(0.024, 0.012, 0.036, 0.004, 2).move(q[0], q[1] + 0.008, q[2] + 0.006))
        k.add(m if s < 0 else "hard", rbox(0.032, 0.018, 0.044, 0.006, 3).move(q[0], q[1] + 0.014, q[2] + 0.018))
        if s > 0:
            k.add("wire", rbox(0.012, 0.0008, 0.003, 0, 1).move(q[0], q[1] + 0.0235, q[2] + 0.018), rbox(0.003, 0.0008, 0.012, 0, 1).move(q[0], q[1] + 0.0235, q[2] + 0.018))
    pipe(k, "hose", [(-0.418, 0.716, -1.680), (-0.400, 0.712, -1.650), (-0.392, 0.660, -1.620), (-0.384, 0.540, -1.600)], 0.0085, 22, 10)
    pipe(k, "hose", [(-0.606, 0.716, -1.680), (-0.630, 0.700, -1.655), (-0.640, 0.650, -1.640)], 0.0085, 22, 10)
    # fuse box under its broad domed lid
    f = A([-0.545, 0.0, -1.535])
    k.add("hard", rbox(0.220, 0.090, 0.150, 0.008, 3).move(f[0], 0.682, f[2]))
    out = roundpoly([(-0.122, -0.084, 0.024), (0.122, -0.084, 0.024), (0.122, 0.084, 0.024), (-0.122, 0.084, 0.024)], step=0.008)
    ring = lambda s, y, tilt=0.0: np.column_stack([f[0] + out[:, 0] * s, y + tilt * out[:, 1] - 0.05 * np.maximum(-out[:, 0] - 0.05, 0), f[2] + out[:, 1] * s])
    rows = [ring(1.00, 0.718), ring(1.012, 0.722), ring(1.006, 0.742, 0.05), ring(0.985, 0.756, 0.08), ring(0.950, 0.763, 0.09), ring(0.880, 0.7665, 0.09)]
    n = len(out)
    k.add("trim", strip(*rows, closed=True), Part(rows[-1], [tuple(range(n))[::-1]]))
    k.add("hard", rbox(0.022, 0.030, 0.026, 0.003, 2).move(f[0] + 0.128, 0.722, f[2] + 0.030), rbox(0.050, 0.020, 0.016, 0.003, 2).move(f[0], 0.720, f[2] - 0.088))
    # power steering reservoir with a ribbed cap
    c = (-0.400, 0.0, -1.420)
    k.add("cast", turned([(0.030, 0.640), (0.040, 0.660), (0.042, 0.672), (0.042, 0.752), (0.038, 0.758)], c, "y", 44))
    k.add("shield", turned([(0.0425, 0.700), (0.0440, 0.702), (0.0440, 0.712), (0.0425, 0.714)], c, "y", 44))
    k.add("hard", turned([(0, 0.788), (0.022, 0.788), (0.030, 0.785), (0.0315, 0.768), (0.038, 0.766), (0.040, 0.762), (0.040, 0.756)], c, "y", 44))
    for i in range(20):
        a = i * math.pi / 10
        k.add("hard", rbox(0.004, 0.017, 0.005, 0.001, 1).xf(rot((0, 1, 0), -math.degrees(a))).move(c[0] + 0.0312 * math.cos(a), 0.776, c[2] + 0.0312 * math.sin(a)))
    hose(k, [(c[0], 0.650, c[2] - 0.034), (-0.392, 0.640, -1.500), (-0.350, 0.600, -1.560), (-0.300, 0.540, -1.590)], 0.0105)
    # igniter: a low casting bolted to the engine side of the strut tower
    g = I.Frame((-0.4550, 0.700, -1.255), (0.96, 0.28, 0.0), (-0.28, 0.96, 0.0))
    k.add("shield", g(rbox(0.142, 0.030, 0.0030, 0.0012, 2), 0, 0, 0.0050))
    for s in (1, -1):
        k.add("shield", g(turned([(0.0085, -0.022), (0.0085, 0.004)], (0, 0, 0)), 0.062 * s, 0, 0))
        bolt(k, tuple(g.at(0.062 * s, 0, 0.0068)), "x", 0.0058, "cad")
    k.add("cast", g(rbox(0.104, 0.066, 0.0140, 0.004, 3), 0, 0, 0.0130), g(rbox(0.092, 0.056, 0.0050, 0.002, 2), 0, 0, 0.0215))
    for a in range(5):  # shallow ribs along it
        k.add("cast", g(rbox(0.086, 0.0040, 0.0040, 0.0014, 2), 0, -0.022 + a * 0.011, 0.0245))
    a, up = g.at(0.030, -0.041, 0.0130), g.at(0, 1, 0) - g.o
    plug(k, tuple(a), tuple(-up), "hard", (0.034, 0.013, 0.022))
    a = a - up * 0.022
    lead(k, [tuple(a), tuple(a + A([0.0, -0.014, -0.006])), (-0.428, 0.610, -1.330), (-0.440, 0.600, -1.390), (-0.470, 0.615, -1.470)], 0.0062, "hose")
    # relay box beside the strut tower
    r = A([-0.640, 0.776, -1.392])
    k.add("hard", rbox(0.090, 0.050, 0.110, 0.006, 3).move(*r))
    k.add("trim", rbox(0.096, 0.012, 0.116, 0.004, 3).move(r[0], 0.803, r[2]), rbox(0.070, 0.004, 0.086, 0.002, 2).move(r[0], 0.810, r[2]))
    plug(k, (-0.586, 0.788, -1.372), (1, 0.2, 0.1), "decalfill", (0.022, 0.018, 0.028))
    plug(k, (-0.586, 0.776, -1.412), (1, 0.1, 0), "hard", (0.020, 0.016, 0.026))
    lead(k, [(-0.560, 0.790, -1.370), (-0.528, 0.794, -1.375), (-0.505, 0.770, -1.400), (-0.500, 0.720, -1.430)], 0.0055, "hose")
    # booster, master cylinder and the white reservoir with its warning cap
    borrow(k, bay.brakes, dx=0.0, dy=0.020, dz=0.0, keep=lambda m, p: m in ("gloss", "cad", "cast") and p.v[:, 0].min() > -0.545 and p.v[:, 0].max() < -0.29 and not (m == "cad" and p.v[:, 1].min() < 0.62 and p.v[:, 2].min() < -1.10))
    q = A([-0.424, 0.0, -1.052])
    z, s = soft(q[2] - 0.044, q[2] + 0.044, 0.010)
    k.add("tank", extrude(roundpoly([(q[0] - 0.046, 0.756, 0.006), (q[0] + 0.046, 0.756, 0.006), (q[0] + 0.050, 0.800, 0.008), (q[0] + 0.044, 0.818, 0.010), (q[0] - 0.044, 0.818, 0.010), (q[0] - 0.050, 0.800, 0.008)], step=0.006), z, s, (q[0], 0.787)))
    k.add("tank", turned([(0.029, 0.812), (0.029, 0.826)], q, "y", 36))
    k.add("hard", turned([(0, 0.847), (0.026, 0.847), (0.032, 0.844), (0.033, 0.824), (0.029, 0.822)], q, "y", 44))
    for i in range(18):
        a = i * math.pi / 9
        k.add("hard", rbox(0.004, 0.016, 0.005, 0.001, 1).xf(rot((0, 1, 0), -math.degrees(a))).move(q[0] + 0.0325 * math.cos(a), 0.834, q[2] + 0.0325 * math.sin(a)))
    k.add("yellow", turned([(0.012, 0.8474), (0.0195, 0.8474)], q, "y", 36), rbox(0.010, 0.0004, 0.010, 0, 1).move(q[0], 0.8474, q[2]))
    # anti-lock actuator behind the tower
    a = A([-0.585, 0.0, -1.040])
    k.add("cast", rbox(0.110, 0.070, 0.084, 0.006, 3).move(a[0], 0.752, a[2]))
    for dx in (-0.034, 0.0, 0.034):
        k.add("alu", turned([(0, 0.032), (0.012, 0.032), (0.0155, 0.028), (0.0160, 0.0)], (a[0] + dx, 0.785, a[2] + 0.010), "y", 26))
    for dx in (-0.040, -0.014, 0.014, 0.040):
        bolt(k, (a[0] + dx, 0.788, a[2] - 0.030), r=0.0045, mat="cad")
        pipe(k, "cad", [(a[0] + dx, 0.778, a[2] - 0.042), (a[0] + dx, 0.772, a[2] - 0.058), (a[0] + dx * 0.6 + 0.03, 0.752, a[2] - 0.066), (-0.500, 0.735, a[2] - 0.03 + dx * 0.4), (-0.452, 0.700, -1.00)], 0.0030, 30, 8)
    k.add("cad", rbox(0.004, 0.060, 0.046, 0.001, 1).move(-0.655, 0.780, -1.060))


def right_side(k):
    # relay box on a stalk ahead of the tower
    k.add("hard", rbox(0.086, 0.044, 0.070, 0.006, 3).move(0.628, 0.752, -1.432))
    k.add("trim", rbox(0.094, 0.026, 0.078, 0.006, 3).move(0.628, 0.782, -1.432))
    k.add("cad", rbox(0.004, 0.060, 0.030, 0.001, 1).move(0.650, 0.712, -1.420))
    lead(k, [(0.600, 0.735, -1.410), (0.560, 0.714, -1.445), (0.522, 0.682, -1.510), (0.500, 0.666, -1.565), (0.476, 0.662, -1.596)], 0.0070, "hose")
    # computer-sized black box and its white plug behind the tower
    k.add("trim", rbox(0.104, 0.058, 0.088, 0.008, 4).xf(rot((0, 0, 1), -8)).move(0.612, 0.800, -1.052))
    plug(k, (0.640, 0.774, -1.125), (0.3, 0.1, -1), "decalfill", (0.040, 0.026, 0.040))
    plug(k, (0.590, 0.758, -1.130), (0.1, 0.1, -1), "yellow", (0.022, 0.018, 0.026))
    lead(k, [(0.640, 0.776, -1.150), (0.624, 0.780, -1.168), (0.560, 0.775, -1.150), (0.520, 0.760, -1.080), (0.500, 0.740, -0.980)], 0.0062, "hose")
    # charcoal canister and vacuum tank, low against the firewall
    c = A([0.478, 0.0, -1.040])
    k.add("trim", turned([(0.044, 0.590), (0.048, 0.596), (0.048, 0.738), (0.040, 0.746), (0, 0.747)], c, "y", 40))
    k.add("cast", rbox(0.070, 0.040, 0.060, 0.008, 3).move(0.420, 0.750, -0.990), rbox(0.050, 0.030, 0.044, 0.006, 3).move(0.480, 0.770, -0.975))
    for i, (x, y, z) in enumerate(((0.396, 0.782, -0.990), (0.432, 0.786, -0.986), (0.478, 0.796, -0.975))):
        k.add("cad" if i % 2 else "steel", turned([(0, 0.014), (0.007, 0.013), (0.009, 0.0)], (x, y - 0.010, z), "y", 14))
    for i, r in enumerate((
        [(0.396, 0.800, -0.990), (0.420, 0.822, -0.970), (0.500, 0.826, -0.950), (0.600, 0.826, -0.950), (0.660, 0.812, -0.985)],
        [(0.432, 0.800, -0.986), (0.410, 0.822, -0.950), (0.330, 0.836, -0.930), (0.200, 0.838, -0.925), (0.110, 0.826, -0.935)],
        [(0.478, 0.806, -0.975), (0.520, 0.816, -0.985), (0.550, 0.800, -1.010), (0.540, 0.770, -1.030)],
        [(0.460, 0.752, -1.050), (0.420, 0.790, -1.060), (0.380, 0.808, -1.020), (0.340, 0.800, -0.980)],
    )):
        hose(k, r, 0.0078, (1, 1), sides=12)
    lead(k, [(0.650, 0.700, -1.620), (0.664, 0.730, -1.520), (0.690, 0.756, -1.400), (0.700, 0.770, -1.250), (0.690, 0.782, -1.080), (0.660, 0.796, -0.950), (0.560, 0.830, -0.905)], 0.0070, "hose")


def fittings(k):
    borrow(k, bay.underneath, keep=lambda m, p: p.v[:, 2].max() < -0.86 and not (p.v[:, 0].mean() > 0.35 and p.v[:, 1].max() > 0.50) and not (m == "decalfill"))
    # heater hoses and the loom along the firewall
    hose(k, [(0.160, 0.700, -0.890), (0.160, 0.780, -0.935), (0.110, 0.812, -0.930), (0.020, 0.820, -0.918), (-0.060, 0.812, -0.920), (-0.110, 0.770, -0.930)], 0.0125, sides=16)
    hose(k, [(0.090, 0.690, -0.890), (0.095, 0.755, -0.930), (0.040, 0.782, -0.925), (-0.040, 0.770, -0.925)], 0.0125, sides=16)
    bellows(k, [(0.640, 0.800, -0.925), (0.520, 0.836, -0.898), (0.300, 0.850, -0.898), (0.050, 0.856, -0.898), (-0.200, 0.852, -0.898), (-0.420, 0.846, -0.898), (-0.560, 0.830, -0.900), (-0.660, 0.800, -0.935)], 0.0120, 0.0055, 0.08, (0.0, 1.0), sides=16)
    lead(k, [(-0.670, 0.790, -0.960), (-0.700, 0.778, -1.120), (-0.704, 0.770, -1.280), (-0.690, 0.752, -1.440), (-0.664, 0.720, -1.600)], 0.0085, "hose")
    left_side(k)
    right_side(k)


def engine(k):
    covers(k)
    front(k)
    air_box(k)
    turbos(k)
    induction(k)
