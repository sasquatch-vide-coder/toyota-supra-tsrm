"""Engine bay of the MK3 Turbo and its 7M-GTE, laid out from photos of unrestored cars.

Seen from the driver's seat: turbo, airflow meter, intercooler pipe and ABS unit on the right;
intake chamber, alternator, battery and brakes on the left. Uses the builders in bay.py.
"""
import numpy as np
from lib import *
from surfaces import smoothstep
import bay
import interior as I
import mk3_exterior as X
from bay import bellows, bolt, clamp, curve, extrude, facing, hose, lead, loop_belt, pipe, plug, pulley, soft, spun, sticker, strip, turned, words

Z0, Z1 = -1.600, -0.930  # front and rear of the cylinder head
ZP = -1.130  # the pipe that crosses the engine to the throttle
FAN = (0.050, 0.470, -1.850)
FRONT = dict(across=(-1, 0, 0), up=(0, 0, 1))  # lettering read from the front of the car


def borrow(k, make, dx=0.0, dy=0.0, dz=0.0, keep=lambda m, p: True):
    """Parts from the MK2's bay, moved into place."""
    q = Kit("q")
    make(q)
    for m, ps in q.parts.items():
        for p in ps:
            if keep(m, p):
                k.add(m, p.move(dx, dy, dz))


def horn(path, radii, sides=18):
    """Tube that widens or narrows along its path."""
    return sweep(path, circle(1.0, sides), (0, 1, 0) if abs(path[-1][2] - path[0][2]) > 0.02 else (0, 0, 1), scale=radii)


# ------------------------------------------------------------------ body around the engine
def shell(k, F, hl):
    p = F.ev(hl)
    o = np.argsort(p[:, 2])
    top = lambda z: np.interp(z, p[o, 2], p[o, 1])
    out = lambda z: np.interp(z, p[o, 2], p[o, 0])
    z = np.linspace(-2.02, -0.700, 90)
    tower = smoothstep(-1.56, -1.40, z) * (1 - smoothstep(-1.17, -1.00, z))
    ledge = 0.590 + 0.110 * tower
    low = np.minimum(top(z) - 0.030, 9)
    rows = [
        [out(z) - 0.004, top(z) - 0.012, z], [out(z) - 0.010, low, z], [out(z) - 0.022, low - 0.003, z], [out(z) - 0.044, low - 0.003, z],
        [out(z) - 0.050, low - 0.010, z], [out(z) - 0.056, np.minimum(low - 0.040, ledge + 0.030), z], [out(z) - 0.072, np.minimum(ledge + 0.004, low - 0.044), z], [0.560 + 0 * z, ledge, z],
        [0.505 + 0 * z, ledge - 0.010, z], [0.486 + 0 * z, ledge - 0.030, z], [0.474 + 0 * z, 0.48 + 0.06 * tower, z], [0.468 + 0 * z, 0.27 + 0 * z, z],
    ]
    k.add("paint", strip(*[np.stack(r, -1) for r in rows]), mirror=True)
    for q in np.linspace(-1.76, -0.80, 7):
        for s in (1, -1):
            bolt(k, (s * (out(q) - 0.033), top(q) - 0.032, q))
    for q in (-1.72, -1.42, -1.02):  # rubber stops for the hood
        for s in (1, -1):
            k.add("rubber", turned([(0, 0.013), (0.009, 0.012), (0.011, 0.008), (0.011, 0.0)], (s * (out(q) - 0.030), top(q) - 0.033, q), "y", 18))
    # firewall with its pressed step, and the shelf from there back to the cowl
    skin_ = lambda x, z_: F.ev(F.find(np.stack([z_, x], -1), (2, 0), (5.8, F.b[-1] - 5.8)))[:, 1]
    x = np.linspace(-0.665, 0.665, 80)
    rear = X.hood_edge(x) - 0.024
    y1 = skin_(x, np.full(80, -0.875)) - 0.036
    y2 = skin_(x, rear) - 0.046
    line = lambda y, z_: np.column_stack([x, y + 0 * x, z_ + 0 * x])
    k.add("paint", strip(line(0.262, -0.868), line(0.700, -0.868), line(0.706, -0.878), line(0.722, -0.878), line(0.728, -0.868), line(y1 - 0.012, -0.868), line(y1 - 0.003, -0.873), line(y1, -0.880), line(y1 + 0.001, -0.860), np.column_stack([x, y2, rear])))
    # three mesh grilles over the air intake
    deck = lambda x_, z_: np.interp(z_, [-0.860, np.interp(x_, x, rear)], [np.interp(x_, x, y1), np.interp(x_, x, y2)])
    for x0, x1 in ((-0.520, -0.215), (-0.165, 0.165), (0.215, 0.520)):
        bar = lambda pts, w, h, up, mat="hard": k.add(mat, split(sweep(A([(a_, deck(a_, b_) + up, b_) for a_, b_ in pts]), rrect(w, h, 0.0008, 1), (0, 1, 0)), 40))
        front, back = (lambda q: -0.848), (lambda q: float(np.interp(q, x, rear)) - 0.012)
        at = lambda q, t: (q, front(q) + t * (back(q) - front(q)))
        xs = np.linspace(x0, x1, 41)
        k.add("void", strip(*[A([(q, deck(q, at(q, t)[1]) + 0.0012, at(q, t)[1]) for q in xs]) for t in (0, 0.5, 1)]))
        for t in (0, 1):
            bar([at(q, t) for q in xs], 0.008, 0.007, 0.003)
        for q in (x0, x1):
            bar([at(q, 0), at(q, 1)], 0.008, 0.007, 0.003)
        for t in np.linspace(0, 1, 5)[1:-1]:
            bar([at(q, t) for q in xs], 0.0025, 0.004, 0.003)
        for q in np.linspace(x0, x1, int((x1 - x0) / 0.012))[1:-1]:
            bar([at(q, 0), at(q, 1)], 0.0025, 0.004, 0.0035)
    k.add("rubber", split(sweep(np.column_stack([x, y1 + 0.004, np.full(80, -0.872)]), rrect(0.012, 0.016, 0.005, 3)), 60))
    k.add("pad", rbox(0.94, 0.26, 0.014, 0.006, 2).move(0.03, 0.560, -0.880))
    sticker(k, I.Frame((-0.170, 0.800, -0.8745), (0, 0, -1)), 0.085, 0.036, "alu", 4, 5)
    for a in (0.30, 0.17, 0.06):
        k.add("cad", rbox(0.034, 0.012, 0.010, 0.002, 1).move(a, 0.842, -0.876))
    k.add("under", strip([(-0.48, 0.262, -2.02), (0.48, 0.262, -2.02)], [(-0.48, 0.262, -0.86), (0.48, 0.262, -0.86)]))
    # strut towers under their black caps
    for s in (1, -1):
        at = (0.562 * s, 0.655, -1.285)
        dome = [(0, 0.074), (0.046, 0.074), (0.050, 0.080), (0.074, 0.080), (0.088, 0.074), (0.102, 0.056), (0.113, 0.030), (0.122, 0.0), (0.132, -0.060)]
        p = split(lathe(I.smoothline3([(a, b, 0) for a, b in dome[3:]], 16)[:, :2].tolist()[::-1] + dome[2::-1], 64, "y"), 24).move(*at)
        deep = np.abs(p.v[:, 0]) > 0.59  # under the apron, where the tire needs the room
        p.v[deep, 1] = np.maximum(p.v[deep, 1], 0.694)
        k.add("paint", p)
        y = 0.735
        k.add("rubber", turned([(0, 0.004), (0.078, 0.004), (0.083, 0.002), (0.084, 0.0)], (at[0], y, at[2]), "y", 44))
        cap = extrude(roundpoly([(-0.050, 0.0, 0.010), (0.050, 0.0, 0.010), (0.046, 0.041, 0.017), (-0.046, 0.041, 0.017)], step=0.006), *soft(-0.052, 0.052, 0.016), (0, 0.0))
        k.add("trim", cap.move(at[0], y + 0.002, at[2]))
        for a in (20, 140, 260):
            c = (at[0] + 0.066 * math.cos(math.radians(a)), y + 0.004, at[2] + 0.066 * math.sin(math.radians(a)))
            bolt(k, c, r=0.0075, mat="cad")
    # radiator support between the lamps, with its swages, stickers and the hood latch
    zs = [-1.968, -1.974, -1.988, -1.996, -2.040, -2.050, -2.076, -2.090, -2.093]
    ys = [0.590, 0.606, 0.610, 0.604, 0.600, 0.596, 0.594, 0.586, 0.520]
    x = np.linspace(-0.414, 0.414, 60)
    dent = 1 - smoothstep(0.37, 0.34, np.abs(x)) * smoothstep(0.075, 0.10, np.abs(x))
    k.add("paint", strip(*[np.stack([x, y + (0.007 * dent if 2 < i < 5 else 0) * np.ones(60), np.full(60, z_)], -1) for i, (z_, y) in enumerate(zip(zs, ys))]))
    k.add("paint", rbox(1.30, 0.040, 0.050, 0.008, 3).move(0, 0.280, -2.000))
    k.add("paint", rbox(0.050, 0.33, 0.045, 0.008, 3).move(0.385, 0.430, -2.005), mirror=True)
    up = lambda a, b, y: I.Frame((a, y, b), (0, 1, 0), (0, 0, 1))
    sticker(k, up(0.215, -2.018, 0.6035), 0.105, 0.030, "decalfill", 5, 31)
    sticker(k, up(-0.165, -2.018, 0.6035), 0.062, 0.026, "yellow", 4, 32)
    for a in (0.31, 0.105, -0.105, -0.31):
        bolt(k, (a, 0.605, -2.045), r=0.005, mat="cad")
    k.add("steel", rbox(0.088, 0.006, 0.040, 0.002, 2).move(0, 0.603, -2.058), rbox(0.034, 0.010, 0.008, 0.002, 1).move(0.056, 0.608, -2.052))
    k.add("void", rbox(0.052, 0.002, 0.012, 0.0, 1).move(0, 0.6066, -2.058))
    for s in (1, -1):  # black straps hold the radiator down
        a = 0.340 * s
        k.add("trim", split(sweep([(a, 0.612, -2.004), (a, 0.622, -1.990), (a, 0.646, -1.962), (a, 0.650, -1.930), (a, 0.643, -1.905), (a, 0.610, -1.898)], rrect(0.044, 0.004, 0.0015, 2)), 40))
        bolt(k, (a, 0.616, -2.008), r=0.0075, mat="cad")


def cooling(k, fan):
    k.add("under", rbox(0.68, 0.300, 0.030, 0.003, 1).move(0, 0.440, -1.945))
    for i in range(44):
        k.add("steel", rbox(0.0016, 0.290, 0.003, 0.0, 1).move(-0.322 + i * 0.015, 0.440, -1.9285))
    # header tank: brown-black plastic with moulded hoops towards the driver's right
    tank = roundpoly([(-1.968, 0.598, 0.004), (-1.966, 0.646, 0.016), (-1.910, 0.646, 0.016), (-1.908, 0.598, 0.004)], step=0.006)
    k.add("trim", I.body([(a, b, 0.0) for a, b in tank], -0.348, 0.348, 0.008))
    k.add("trim", rbox(0.72, 0.012, 0.072, 0.003, 2).move(0, 0.600, -1.940), rbox(0.69, 0.040, 0.056, 0.012, 4).move(0, 0.275, -1.938))
    for i in range(9):
        k.add("trim", rbox(0.008, 0.007, 0.060, 0.002, 2).move(0.310 - i * 0.037, 0.6465, -1.938))
    for i in range(46):
        k.add("alu", rbox(0.008, 0.004, 0.077, 0.001, 1).move(-0.345 + i * 0.0153, 0.596, -1.940))
    up = lambda a, b, y: I.Frame((a, y, b), (0, 1, 0), (0, 0, 1))
    sticker(k, up(0.158, -1.938, 0.6505), 0.050, 0.024, "hard", 3, 3, "decalfill")
    c = A([-0.105, 0.644, -1.938])
    k.add("cast", turned([(0.022, 0.0), (0.020, 0.004), (0.020, 0.010), (0.027, 0.012)], c, "y", 32))
    k.add("yellow", turned([(0, 0.0235), (0.026, 0.0235), (0.028, 0.0225)], c, "y", 40))
    k.add("chrome", turned([(0.026, 0.0232), (0.031, 0.0205), (0.0345, 0.0180), (0.0345, 0.0125), (0.030, 0.0115)], c, "y", 40))
    k.add("chrome", rbox(0.020, 0.0030, 0.014, 0.002, 1).move(c[0] + 0.037, c[1] + 0.0155, c[2]), rbox(0.020, 0.0030, 0.014, 0.002, 1).move(c[0] - 0.037, c[1] + 0.0155, c[2]))
    k.add("decal", words("CAUTION", 0.0062, c + A([0, 0.0236, -0.004]), depth=0.0004, **FRONT))
    # dome over the fan
    cx, cy, zc = FAN
    a = np.linspace(-0.06 * math.pi, 1.06 * math.pi, 48)
    hoop = lambda r, z: np.stack([cx + r * 1.10 * np.cos(a), cy + r * np.sin(a), np.full(48, z)], -1)
    k.add("trim", strip(hoop(0.196, -1.925), hoop(0.206, -1.918), hoop(0.222, -1.885), hoop(0.226, -1.850), hoop(0.222, -1.812), hoop(0.215, -1.796), hoop(0.209, -1.796), hoop(0.214, -1.850), hoop(0.200, -1.910)))
    for b in np.linspace(0.12, 0.88, 7) * math.pi:
        rib = [(cx + r * 1.10 * math.cos(b), cy + r * math.sin(b), z) for r, z in ((0.199, -1.924), (0.2075, -1.915), (0.2235, -1.885), (0.2275, -1.850), (0.2235, -1.812), (0.217, -1.797))]
        k.add("trim", split(sweep(rib, rrect(0.007, 0.006, 0.002, 2), np.tile([-math.sin(b), math.cos(b), 0], (6, 1))), 40))
    k.add("trim", strip(*[[(sx * 0.335, 0.450 + sy * 0.145, -1.926) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(cx + 0.206 * p, cy + 0.150 * q, -1.916) for p, q in ((-0.72, -1), (0.72, -1), (0.72, 1), (-0.72, 1))]], closed=True))
    b = 0.50 * math.pi
    sticker(k, I.Frame((cx + 0.028, cy + 0.2262, -1.850), (0, 1, 0), (0, 0, 1)), 0.044, 0.034, "decalfill", 4, 4, "green")
    for i in range(8):
        q = rot((0, 0, 1), i * 45 + 9)
        blade = [(0.050, -0.022, 0.010), (0.050, 0.022, -0.010), (0.120, 0.046, -0.020), (0.182, 0.050, -0.016), (0.189, 0.010, 0.002), (0.180, -0.040, 0.018), (0.110, -0.030, 0.014)]
        fan.add("plastic", split(plaque(blade, (0, 0, 0.004))).xf(q, FAN))
    fan.add("plastic", turned([(0.058, 0.014), (0.060, 0.012), (0.060, -0.012), (0.050, -0.014)], FAN))
    fan.add("cast", turned([(0.052, -0.030), (0.052, 0.020), (0.020, 0.030), (0.018, 0.120), (0, 0.120)], FAN), turned([(0, -0.036), (0.030, -0.036), (0.052, -0.030)], FAN))
    # the fat upper hose crosses in front of the timing cover
    k.add("cast", rbox(0.060, 0.070, 0.066, 0.014, 3).move(0.196, 0.650, -1.650), rbox(0.030, 0.040, 0.030, 0.006, 2).move(0.205, 0.690, -1.640))
    spun(k, "cast", [(0.022, 0.0), (0.022, 0.050)], (0.186, 0.664, -1.668), (-0.75, 0.25, -0.60))
    spun(k, "cast", [(0.022, 0.0), (0.022, 0.030)], (-0.206, 0.632, -1.930), (0, 0.45, 0.9))
    pts = [(0.160, 0.664, -1.686), (0.115, 0.664, -1.706), (0.020, 0.655, -1.716), (-0.080, 0.650, -1.724), (-0.150, 0.655, -1.750), (-0.192, 0.660, -1.800), (-0.206, 0.655, -1.860), (-0.206, 0.640, -1.910)]
    hose(k, pts, 0.0245, mat="hose", sides=22)
    hose(k, [(c[0] + 0.002, c[1] + 0.008, c[2] + 0.024), (-0.110, 0.672, -1.880), (-0.150, 0.690, -1.850), (-0.240, 0.682, -1.850), (-0.330, 0.655, -1.870), (-0.372, 0.610, -1.880)], 0.0068, (0, 0))
    hose(k, [(0.265, 0.290, -1.910), (0.255, 0.330, -1.85), (0.180, 0.398, -1.785), (0.133, 0.445, -1.750), (0.126, 0.450, -1.722)], 0.0185)
    k.add("alu", turned([(0.0165, -1.742), (0.0165, -1.690), (0.024, -1.680), (0.024, -1.640)], (0.126, 0.450, 0)))  # pump inlet
    # its neighbour, the control box with the yellow warning
    k.add("hard", rbox(0.096, 0.038, 0.050, 0.004, 2).move(-0.285, 0.642, -1.880))
    sticker(k, up(-0.285, -1.884, 0.6616), 0.074, 0.030, "yellow", 4, 9)


# ------------------------------------------------------------------ the engine
def covers(k):
    """Cam covers at the back, and the one-piece plastic cover over the front of them."""
    k.add("cast", rbox(0.272, 0.130, Z1 - Z0, 0.008, 3).move(0, 0.620, (Z0 + Z1) / 2))
    k.add("under", rbox(0.250, 0.280, Z1 - Z0, 0.010, 2).move(0, 0.430, (Z0 + Z1) / 2))
    base, top = 0.684, 0.752
    for s in (1, -1):
        sec = roundpoly([(-0.056, base, 0.001), (0.056, base, 0.001), (0.056, base + 0.007, 0.002), (0.050, base + 0.012, 0.003), (0.044, top, 0.012), (-0.044, top, 0.012), (-0.050, base + 0.012, 0.003), (-0.056, base + 0.007, 0.002)], step=0.005)
        z, c = soft(Z0 + 0.010, Z1 - 0.004, 0.012)
        k.add("valve", extrude(sec + A([0.078 * s, 0]), z, c, (0.078 * s, base)))
        for dx in (-0.018, 0.0, 0.018):
            k.add("wire", rbox(0.0045, 0.0030, 0.200, 0.001, 1).move(0.078 * s + dx, top + 0.0008, -1.045))
        for i in range(4):
            bolt(k, (0.078 * s + 0.053 * s, base + 0.009, -1.10 + 0.05 * i), r=0.0042, mat="cad")
    k.add("valve", rbox(0.052, 0.030, 0.62, 0.006, 2).move(0, 0.690, -1.270))
    # moulded cover: low over the vents, higher under the name plate
    zs = A([-1.592, -1.588, -1.580, -1.440, -1.412, -1.396, -1.386, -1.374, -1.215, -1.196, -1.186, -1.180])
    hs = A([0.735, 0.752, 0.757, 0.763, 0.764, 0.768, 0.786, 0.796, 0.810, 0.808, 0.798, 0.760])
    half = roundpoly([(-0.130, 0.0, 0.0), (-0.114, 1.0, 0.014), (0.114, 1.0, 0.014), (0.130, 0.0, 0.0)], closed=False, step=0.006)
    n = len(half)
    foot = 0.690
    bend = np.minimum(1, half[:, 1])
    hood = [np.column_stack([half[:, 0], foot + (h - foot) * bend + 0.003 * (1 - (half[:, 0] / 0.114) ** 2).clip(0) * (bend > 0.98), np.full(n, z)]) for z, h in zip(zs, hs)]
    p = strip(*hood)
    k.add("valve", p, Part(hood[0], [tuple(range(n))[::-1]]), Part(hood[-1], [tuple(range(n))]))
    lid = lambda z: float(np.interp(z, zs, hs)) + 0.003
    # louvres on the exhaust side, a shorter set behind the filler cap
    def louvres(x0, x1, z0, z1, m):
        y = lid(z0)
        k.add("void", strip([(x0, y + 0.0004, z0), (x1, y + 0.0004, z0)], [(x0, lid(z1) + 0.0004, z1), (x1, lid(z1) + 0.0004, z1)]))
        for i in range(m):
            z = z0 + (i + 0.5) * (z1 - z0) / m
            k.add("valve", rbox(x1 - x0, 0.0060, (z1 - z0) / m * 0.42, 0.0015, 2).move((x0 + x1) / 2, lid(z) + 0.0018, z))
        for x in (x0, x1):
            k.add("valve", rbox(0.005, 0.0070, z1 - z0 + 0.006, 0.0015, 2).move(x, (y + lid(z1)) / 2 + 0.0018, (z0 + z1) / 2))
        for z in (z0, z1):
            k.add("valve", rbox(x1 - x0 + 0.005, 0.0070, 0.005, 0.0015, 2).move((x0 + x1) / 2, lid(z) + 0.0018, z))
    louvres(0.004, 0.100, -1.572, -1.418, 10)
    louvres(-0.100, -0.012, -1.440, -1.418, 2)
    c = (-0.054, lid(-1.508) - 0.001, -1.508)
    k.add("valve", turned([(0.044, 0.0), (0.041, 0.005), (0.034, 0.006)], c, "y", 40))
    k.add("hard", turned([(0, 0.024), (0.026, 0.024), (0.0335, 0.021), (0.0345, 0.006), (0.030, 0.003)], c, "y", 40))
    for i in range(10):
        a = i * math.pi / 5
        k.add("hard", rbox(0.007, 0.016, 0.011, 0.002, 2).xf(rot((0, 1, 0), -math.degrees(a))).move(c[0] + 0.034 * math.cos(a), c[1] + 0.0135, c[2] + 0.034 * math.sin(a)))
    k.add("decalfill", words("ENGINE OIL", 0.0062, (c[0], c[1] + 0.0242, c[2] + 0.012), depth=0.0004, **FRONT), rbox(0.030, 0.0005, 0.007, 0, 1).move(c[0], c[1] + 0.0243, c[2] - 0.003))
    # name plate and lettering, on the slope of the cover
    slope = math.atan2(0.014, 0.159)
    tilt = I.Frame((0, lid(-1.303), -1.303), (0, math.cos(slope), -math.sin(slope)), (0, math.sin(slope), math.cos(slope)))
    k.add("chrome", tilt(I.slab(rrect(0.172, 0.062, 0.004, 3), 0.0012, 0.004, da=0.05), dz=0.0030))
    k.add("gloss", tilt(rbox(0.163, 0.053, 0.0006, 0, 1), dz=0.0031))
    put = lambda mat, t, size, y, x=0.0, wide=1.0: k.add(mat, tilt(words(t, size, (0, 0, 0), up=(0, 1, 0), depth=0.0004).xf(np.diag([wide, 1, 1])), x, y, 0.0034))
    put("decalfill", "TWIN CAM 24 VALVE", 0.0125, 0.0145)
    put("decalfill", "INTERCOOLER", 0.0075, 0.0005)
    k.add("red", tilt(rbox(0.094, 0.0165, 0.0005, 0, 1), 0, -0.0140, 0.0033))
    put("gloss", "TURBO", 0.0150, -0.0140, 0, 1.45)
    y = lid(-1.234)
    k.add("shield", words("TOYOTA", 0.0250, (0, y - 0.0005, -1.234), depth=0.0036, **FRONT))


def front(k):
    """Timing cover with the engine's name, belts, alternator, oil filter side."""
    fr = I.Frame((0, 0, Z0), (0, 0, -1))
    shape = lambda g, h=0.742: roundpoly([(-0.142 - g, 0.400, 0.004), (0.142 + g, 0.400, 0.004), (0.150 + g, 0.600, 0.03), (0.150 + g, h + g, 0.016), (-0.150 - g, h + g, 0.016), (-0.150 - g, 0.600, 0.03)], step=0.010)
    k.add("cast", fr(I.slab(shape(0.005), 0.002, 0.014, da=0.05), dz=0.012))
    k.add("rubber", fr(I.slab(shape(0.004), 0.001, 0.003, da=0.05), dz=0.015))
    # its upper edge leans back
    lean = lambda ab: -0.040 * smoothstep(0.690, 0.744, ab[:, 1]) ** 1.2
    k.add("valve", fr(I.slab(shape(0.002), 0.005, 0.050, da=0.012, offset=lean), dz=0.066))
    face = Z0 - 0.066
    for i in range(3):
        k.add("valve", rbox(0.262, 0.0060, 0.007, 0.002, 2).move(0, 0.612 - i * 0.022, face - 0.001))
    k.add("gloss", I.Frame((-0.066, 0.669, face), (0, 0, -1))(I.slab(rrect(0.108, 0.028, 0.004, 3), 0.001, 0.003, da=0.05), dz=0.0030))
    k.add("decalfill", words("7M-GTE", 0.0185, (-0.066, 0.669, face - 0.0030), across=(-1, 0, 0), up=(0, 1, 0), depth=0.0010))
    sticker(k, I.Frame((0.020, 0.7175, Z0 - 0.0500), (0, 0.72, -0.69)), 0.080, 0.012, "decalfill", 1, 14)
    for a, b in ((-0.140, 0.700), (0.140, 0.700), (-0.140, 0.560), (0.140, 0.560)):
        bolt(k, (a, b, face - 0.0005), "z", 0.0055, "cad")
        k.add("cad", turned([(0, 0.0), (0.0080, 0.0), (0.0080, -0.004), (0, -0.004)], (a, b, face + 0.001), "z", 12))
    zp = Z0 - 0.090
    wheels = [(0, 0.330, 0.075), (FAN[0], FAN[1], 0.058), (-0.232, 0.640, 0.036), (0.225, 0.440, 0.060)]
    for x, y, q in wheels:
        pulley(k, x, y, zp, q)
    loop_belt(k, wheels[:3], zp)
    loop_belt(k, [wheels[0], wheels[1], wheels[3]], zp - 0.014)
    k.add("cast", turned([(0, 0.0), (0.058, 0.0), (0.062, 0.010), (0.062, 0.160), (0, 0.160)], (0.225, 0.440, Z0 - 0.060)))
    # alternator: slotted end frames round a dark core, hung from a rusty bracket
    c = A([-0.232, 0.640, Z0 - 0.064])
    k.add("cast", turned([(0.012, -0.004), (0.050, -0.004), (0.064, 0.006), (0.067, 0.018), (0.067, 0.044)], c, n=48), turned([(0.067, 0.078), (0.067, 0.108), (0.060, 0.122), (0.030, 0.128), (0, 0.128)], c, n=48))
    k.add("under", turned([(0.0655, 0.044), (0.0655, 0.078)], c, n=48))
    for i in range(20):
        a = i * math.pi / 10
        k.add("cast", rbox(0.0055, 0.0045, 0.040, 0.001, 1).xf(rot((0, 0, 1), math.degrees(a))).move(c[0] - 0.0665 * math.sin(a), c[1] + 0.0665 * math.cos(a), c[2] + 0.060))
    for i in range(14):
        a = i * math.pi / 7
        k.add("void", rbox(0.008, 0.022, 0.002, 0.0, 1).xf(rot((0, 0, 1), math.degrees(a))).move(c[0] - 0.042 * math.sin(a), c[1] + 0.042 * math.cos(a), c[2] - 0.0045))
    for a in (0.6, 2.2, 3.9, 5.4):
        bolt(k, (c[0] + 0.058 * math.cos(a), c[1] + 0.058 * math.sin(a), c[2] + 0.002), "z", 0.004, "cad")
    k.add("iron", I.Frame((-0.168, 0.688, Z0 - 0.030), (0, 0, -1))(I.slab(roundpoly([(-0.022, -0.050, 0.008), (0.018, -0.050, 0.008), (0.030, 0.028, 0.012), (-0.022, 0.034, 0.012)], step=0.006), 0.003, 0.016)))
    bolt(k, (-0.150, 0.706, Z0 - 0.031), "z", 0.0075, "iron")
    sticker(k, I.Frame((c[0] - 0.010, c[1] + 0.0676, c[2] + 0.094), (-0.12, 0.99, 0), (0, 0, 1)), 0.030, 0.022, "decalfill", 3, 15)
    lead(k, [(-0.250, 0.700, Z0 + 0.052), (-0.270, 0.722, Z0 + 0.060), (-0.320, 0.700, Z0 + 0.030), (-0.360, 0.640, Z0 - 0.020)], 0.0062, "hose")
    # power steering can with its gold label
    c = A([0.268, 0.0, -1.618])
    k.add("trim", turned([(0.043, 0.570), (0.045, 0.578), (0.045, 0.655)], c, "y", 44))
    k.add("tan", turned([(0.0455, 0.655), (0.0470, 0.662), (0.0470, 0.690), (0.040, 0.700), (0.033, 0.703)], c, "y", 44))
    k.add("cad", turned([(0.033, 0.702), (0.034, 0.711), (0.031, 0.714), (0.012, 0.716), (0, 0.716)], c, "y", 36), rbox(0.050, 0.007, 0.010, 0.003, 2).move(c[0], 0.718, c[2]))
    k.add("cast", rbox(0.070, 0.070, 0.090, 0.016, 3).move(0.262, 0.530, -1.610))
    hose(k, [(0.300, 0.600, -1.640), (0.330, 0.590, -1.690), (0.340, 0.500, -1.740), (0.332, 0.380, -1.785), (0.332, 0.240, -1.790)], 0.0085)


def induction(k):
    """Air cleaner, airflow meter, intercooler pipes and the throttle."""
    d = A([-0.40, 0.16, 0.90])
    d /= np.linalg.norm(d)
    at = A([0.488, 0.572, -1.755])
    spun(k, "hard", [(0, -0.074), (0.072, -0.074), (0.092, -0.062), (0.098, -0.040), (0.098, -0.004), (0.104, -0.003), (0.104, 0.006), (0.098, 0.008), (0.094, 0.036), (0.070, 0.052), (0.052, 0.056)], at, d, 56)
    fr = facing(at, d)
    for i in range(10):
        a = i * math.pi / 5
        k.add("hard", fr(rbox(0.012, 0.010, 0.040, 0.002, 1), 0.100 * math.cos(a), 0.100 * math.sin(a), -0.022))
    for a in (0.7, 2.4, 4.0, 5.5):  # clips
        k.add("steel", fr(rbox(0.003, 0.018, 0.036, 0.001, 1).xf(rot((0, 0, 1), math.degrees(a))), 0.107 * math.cos(a), 0.107 * math.sin(a), 0.0))
    sticker(k, I.Frame(at + A([0.010, 0.0990, -0.022]), (0.05, 0.99, 0.12), (0, 0, 1)), 0.060, 0.040, "decalfill", 4, 21)
    # cast airflow meter with its black electronics lid
    m = at + d * 0.106
    fm = facing(m, d)
    k.add("cast", fm(rbox(0.096, 0.082, 0.092, 0.010, 4)), fm(rbox(0.108, 0.098, 0.010, 0.004, 2), 0, 0, -0.050), fm(rbox(0.106, 0.092, 0.008, 0.003, 2), 0, 0, 0.048))
    k.add("hard", fm(rbox(0.074, 0.018, 0.070, 0.004, 3), 0, 0.047, 0.002))
    k.add("trim", fm(rbox(0.060, 0.006, 0.054, 0.002, 2), 0, 0.058, 0.002))
    plug(k, fm.at(0.050, 0.046, -0.010), fm.M @ A([1, 0.1, 0]), "hard", (0.020, 0.016, 0.026))
    for a, b in ((0.046, 0.040), (-0.046, 0.040)):
        k.add("cad", fm(turned([(0, 0.004), (0.0045, 0.004), (0.005, 0.0)], (0, 0, 0)), a, b, 0.052))
    # ribbed inlet duct down to the compressor
    q = m + d * 0.052
    bellows(k, [tuple(q), tuple(q + d * 0.040), (0.372, 0.622, -1.490), (0.338, 0.592, -1.440), (0.318, 0.566, -1.400)], 0.041, 0.016, 0.05, (0.20, 0.75), 0.92)
    clamp(k, q + d * 0.010, d, 0.0415, "steel")
    # from the intercooler up over the wheelhouse: rubber, painted steel, rubber
    up_ = [(0.618, 0.360, -1.800), (0.620, 0.480, -1.765), (0.616, 0.580, -1.735), (0.603, 0.640, -1.690), (0.568, 0.675, -1.620), (0.510, 0.707, -1.520), (0.440, 0.738, -1.400), (0.375, 0.756, -1.290), (0.320, 0.777, -1.205), (0.270, 0.792, -1.150), (0.215, 0.800, ZP), (0.180, 0.800, ZP)]
    path = curve(up_, 120)
    k.add("trim", split(tube(path, 0.0335, 26), 50))
    for a, b in ((4, 52), (92, 113)):
        k.add("hose", split(tube(path[a:b], 0.0375, 26), 50))
        for i in (a + 3, b - 4):
            clamp(k, path[i], path[i + 1] - path[i - 1], 0.0378, "steel", 0.010)
    # polished pipe across the engine with its 3000 badge
    k.add("alu", turned([(0.034, -0.105), (0.0375, -0.103), (0.0375, -0.096), (0.0350, -0.092), (0.0350, 0.170), (0.0375, 0.174), (0.0375, 0.184), (0.034, 0.186)], (0.0, 0.800, ZP), "x", 44))
    k.add("alu", rbox(0.090, 0.016, 0.028, 0.003, 2).move(0.028, 0.828, ZP - 0.004))
    k.add("gloss", rbox(0.084, 0.0010, 0.023, 0.0, 1).move(0.028, 0.8362, ZP - 0.004))
    k.add("decalfill", words("3000", 0.0200, (0.028, 0.8366, ZP - 0.004), depth=0.0010, **FRONT))
    for x, r in ((-0.112, 0.041), (-0.124, 0.037), (-0.136, 0.041)):
        k.add("rubber", turned([(r - 0.008, -0.007), (r, -0.003), (r, 0.003), (r - 0.008, 0.007)], (x, 0.800, ZP), "x", 36))
    for x in (-0.100, -0.148):
        clamp(k, (x, 0.800, ZP), (1, 0, 0), 0.0375, "steel")
    # throttle body, its cable drum and sensor
    k.add("alu", turned([(0.036, 0.0), (0.038, 0.004), (0.036, 0.055), (0.044, 0.058), (0.044, 0.068)], (-0.222, 0.797, ZP), "x", 36))
    k.add("alu", rbox(0.052, 0.040, 0.062, 0.008, 3).move(-0.182, 0.778, ZP), rbox(0.026, 0.030, 0.030, 0.006, 2).move(-0.180, 0.822, ZP - 0.006))
    k.add("hard", turned([(0, -0.052), (0.020, -0.052), (0.023, -0.046), (0.023, -0.034), (0, -0.034)], (-0.186, 0.790, ZP), "z", 24))
    k.add("cad", turned([(0.010, 0.036), (0.026, 0.036), (0.028, 0.039), (0.026, 0.042), (0, 0.042)], (-0.186, 0.796, ZP), "z", 28))
    lead(k, [(-0.186, 0.822, ZP + 0.039), (-0.250, 0.846, -1.010), (-0.300, 0.840, -0.930), (-0.340, 0.800, -0.888)], 0.0034, "hose")
    # intake chamber: long casting, taller towards the firewall, six runners round the outside
    z = A([-1.462, -1.459, -1.448, -1.430, -1.400, -1.300, -1.200, -1.130, -1.040, -0.985, -0.966, -0.956, -0.953])
    hw = A([0.020, 0.032, 0.041, 0.046, 0.049, 0.052, 0.055, 0.057, 0.056, 0.053, 0.046, 0.036, 0.022])
    hh = hw * 0.90
    yc = np.interp(z, [-1.46, -1.13, -0.95], [0.733, 0.757, 0.764])
    xc = np.interp(z, [-1.46, -1.13, -0.95], [-0.282, -0.276, -0.270])
    t = np.linspace(0, 2 * math.pi, 40, endpoint=False)
    sq = lambda q: np.sign(q) * np.abs(q) ** 0.80
    k.add("cast", strip(*[np.column_stack([x + w * sq(np.cos(t)), y + h * sq(np.sin(t)), np.full(40, q)]) for q, w, h, x, y in zip(z, hw, hh, xc, yc)], closed=True))
    for i, j in ((0, -1), (-1, 1)):
        k.add("cast", turned([(0, 0.0005 * j), (hw[i], 0.0)], (xc[i], yc[i], z[i])))
    k.add("cast", split(sweep(curve([(-0.196, 0.796, ZP), (-0.232, 0.790, ZP + 0.002), (-0.268, 0.770, ZP + 0.006)], 12), rrect(0.074, 0.088, 0.030, 6), (0, 1, 0), scale=np.linspace(1, 1.25, 12)), 50))
    for i in range(6):
        q = -1.425 + i * 0.088
        y = np.interp(q, z, yc)
        k.add("cast", split(horn(curve([(-0.292, y - 0.010, q), (-0.330, y - 0.040, q), (-0.333, 0.665, q), (-0.300, 0.620, q - 0.012), (-0.215, 0.602, q - 0.030), (-0.130, 0.605, q - 0.040)], 30), np.linspace(0.031, 0.0225, 30), 18), 50))
        spun(k, "tan", [(0, -0.020), (0.008, -0.020), (0.009, 0.010), (0.006, 0.026), (0, 0.026)], (-0.172, 0.650, q - 0.040), (-0.45, 0.85, 0), 14)
    k.add("cast", rbox(0.022, 0.024, 0.520, 0.004, 2).move(-0.188, 0.676, -1.240))
    for q in (-1.44, -1.30, -1.05, -0.975):
        bolt(k, (np.interp(q, z, xc) - 0.040, np.interp(q, z, yc) + 0.030, q), r=0.0055, mat="cad")
    spun(k, "cad", [(0, 0.022), (0.008, 0.022), (0.009, 0.0)], (-0.262, 0.806, -1.000), (0, 1, 0), 14)
    hose(k, [(-0.262, 0.822, -1.000), (-0.280, 0.833, -0.965), (-0.330, 0.832, -0.925), (-0.420, 0.824, -0.915), (-0.452, 0.806, -0.905), (-0.450, 0.780, -0.905)], 0.0105, mat="lead")
    # idle valve ahead of the throttle
    k.add("cast", rbox(0.052, 0.050, 0.060, 0.010, 3).move(-0.190, 0.720, -1.330))
    spun(k, "hard", [(0, 0.030), (0.020, 0.030), (0.022, 0.024), (0.022, 0.0)], (-0.190, 0.720, -1.360), (0, 0.15, -1), 26)
    plug(k, (-0.206, 0.752, -1.352), (-0.2, 0.9, -0.3), "green", (0.020, 0.016, 0.026))
    spun(k, "cad", [(0, 0.020), (0.014, 0.018), (0.020, 0.010), (0.020, 0.0), (0.012, -0.006), (0.012, -0.030)], (-0.196, 0.730, -1.448), (0, 1, 0), 26)


def forced(k):
    """Turbocharger, heat shields, bypass valve and the steel air pipes beside the big one."""
    c = A([0.310, 0.545, -1.350])
    t = np.linspace(0.1, 1.95 * math.pi, 46)
    for dz, r0, r1, mat in ((-0.040, 0.046, 0.030, "cast"), (0.085, 0.044, 0.028, "iron")):
        path = np.column_stack([c[0] + (0.052 - 0.006 * t / 6) * np.cos(t), c[1] + (0.052 - 0.006 * t / 6) * np.sin(t), np.full(46, c[2] + dz)])
        k.add(mat, split(horn(path, np.linspace(r1, r0, 46) * 0.80, 18), 50))
        k.add(mat, turned([(0.036, -0.036), (0.050, -0.030), (0.052, 0.030), (0.020, 0.040)], c + A([0, 0, dz])))
    k.add("iron", turned([(0.030, 0.0), (0.030, 0.100)], c + A([0, 0, -0.010])))
    k.add("cast", turned([(0.038, -0.030), (0.040, 0.030)], c + A([0, 0, -0.095])))
    # pressed shield over the manifold
    z = np.linspace(-1.500, -0.985, 40)
    bump = 0.006 * np.cos((z + 1.5) / 0.515 * 2 * math.pi * 5)
    rows = [np.column_stack([np.full(40, x) + (bump if 0 < i < 5 else 0), np.full(40, y) + (bump if 0 < i < 5 else 0), z]) for i, (x, y) in enumerate(((0.140, 0.640), (0.152, 0.664), (0.185, 0.672), (0.224, 0.662), (0.246, 0.628), (0.252, 0.560)))]
    k.add("shield", strip(*rows))
    for q in (-1.45, -1.24, -1.03):
        bolt(k, (0.190, 0.678, q), r=0.0055, mat="iron")
    k.add("iron", rbox(0.090, 0.090, 0.490, 0.020, 3).move(0.190, 0.600, -1.240))
    k.add("shield", rbox(0.110, 0.070, 0.120, 0.024, 4).move(0.306, 0.610, -1.250))
    # bypass valve: a bright mushroom with a pipe either side
    v = A([0.318, 0.712, -1.410])
    k.add("cast", turned([(0, 0.030), (0.010, 0.029), (0.013, 0.021), (0.031, 0.015), (0.034, 0.010), (0.034, 0.004), (0.031, 0.0), (0.024, -0.010), (0.020, -0.034), (0, -0.034)], v, "y", 40))
    for a in range(6):
        bolt(k, (v[0] + 0.028 * math.cos(a * 1.047), v[1] + 0.014, v[2] + 0.028 * math.sin(a * 1.047)), r=0.003, mat="cad")
    hose(k, [tuple(v + A([0.010, -0.020, 0.024])), (0.350, 0.700, -1.340), (0.392, 0.708, -1.310), (0.418, 0.722, -1.330)], 0.0150)
    hose(k, [tuple(v + A([0.010, -0.028, -0.020])), (0.340, 0.676, -1.455), (0.360, 0.655, -1.490)], 0.0150)
    # auxiliary air pipes, bright steel, clipped to the alloy pipe fore and aft
    for dz, y in ((-0.056, 0.812), (0.058, 0.806)):
        pipe(k, "shield", [(0.185, y - 0.030, ZP + dz * 1.1), (0.160, y - 0.004, ZP + dz), (0.060, y, ZP + dz), (-0.060, y, ZP + dz), (-0.098, y - 0.006, ZP + dz), (-0.120, y - 0.030, ZP + dz * 1.2)], 0.0095, 40, 16)
    for x in (0.110, -0.055):
        k.add("cad", rbox(0.016, 0.003, 0.070, 0.001, 1).move(x, 0.826, ZP - 0.030))
        bolt(k, (x, 0.8275, ZP - 0.056), r=0.0055, mat="cad")
    hose(k, [(0.180, 0.786, ZP - 0.060), (0.198, 0.760, -1.225), (0.206, 0.735, -1.290), (0.236, 0.715, -1.350), (0.290, 0.672, -1.445), (0.345, 0.640, -1.505)], 0.0165, mat="lead", sides=18)
    hose(k, [(-0.120, 0.782, ZP - 0.066), (-0.142, 0.768, -1.225), (-0.158, 0.750, -1.275), (-0.182, 0.738, -1.312)], 0.0150, mat="lead", sides=18)
    # fuel pressure pulsation damper with the red cap, on its plated bracket
    c = A([-0.150, 0.778, -0.985])
    k.add("iron", turned([(0, -0.012), (0.016, -0.012), (0.026, -0.002), (0.028, 0.008), (0.026, 0.016), (0.018, 0.018)], c, "y", 32))
    k.add("red", turned([(0.019, 0.016), (0.020, 0.030), (0.017, 0.034), (0, 0.0345)], c, "y", 28))
    k.add("cad", rbox(0.040, 0.052, 0.004, 0.001, 1).move(c[0] - 0.006, 0.748, c[2] + 0.024), rbox(0.060, 0.004, 0.040, 0.001, 1).move(c[0], 0.768, c[2] + 0.006))
    for y, x1 in ((0.792, 0.090), (0.782, 0.120), (0.772, 0.140)):
        pipe(k, "cad", [(-0.120, y - 0.008, -1.000), (-0.060, y, -1.012), (x1 - 0.050, y, -1.010), (x1, y - 0.016, -0.990), (x1 + 0.020, y - 0.050, -0.950)], 0.0036, 40, 8)
    k.add("cad", rbox(0.050, 0.004, 0.026, 0.001, 1).move(0.010, 0.778, -1.008))
    # sensors and their looms at the front of the exhaust side
    spun(k, "cast", [(0, 0.0), (0.030, 0.0), (0.032, 0.012), (0.032, 0.044), (0.022, 0.050), (0, 0.050)], (0.190, 0.700, -1.530), (0.5, 0.85, 0), 30)
    for a, d, m in (((0.176, 0.716, -1.600), (0.1, 0.9, -0.3), "wire"), ((0.204, 0.700, -1.480), (0.3, 0.9, 0.1), "plastic"), ((0.222, 0.722, -1.560), (0.4, 0.8, 0.2), "yellow")):
        plug(k, a, d, m)
    for pts in ([(0.182, 0.744, -1.608), (0.206, 0.748, -1.575), (0.214, 0.735, -1.500), (0.192, 0.712, -1.420), (0.168, 0.704, -1.340), (0.162, 0.703, -1.200), (0.160, 0.703, -1.020), (0.152, 0.694, -0.935), (0.146, 0.665, -0.915)], [(0.215, 0.726, -1.476), (0.240, 0.726, -1.440), (0.236, 0.700, -1.340)], [(0.236, 0.748, -1.553), (0.250, 0.748, -1.500), (0.240, 0.710, -1.400)]):
        lead(k, pts, 0.0060, "hose")
    lead(k, [(0.268, 0.700, -1.575), (0.300, 0.716, -1.560), (0.350, 0.712, -1.580), (0.392, 0.700, -1.560)], 0.0052, "lead")


# ------------------------------------------------------------------ on the aprons and the firewall
def fittings(k):
    borrow(k, bay.underneath, keep=lambda m, p: p.v[:, 2].max() < -0.86 and not (p.v[:, 0].mean() > 0.35 and p.v[:, 1].max() > 0.55 and p.v[:, 2].max() < -1.55))
    borrow(k, bay.left_apron, dy=-0.055, dz=0.012)
    borrow(k, bay.brakes, dx=-0.006, dy=0.006, dz=0.004)
    k.add("wire", rbox(0.052, 0.026, 0.062, 0.010, 4).move(-0.490, 0.676, -1.700), rbox(0.024, 0.018, 0.044, 0.007, 3).move(-0.462, 0.668, -1.672))
    # diagonal hold-down strap over the battery
    k.add("trim", split(sweep([(-0.480, 0.664, -1.770), (-0.570, 0.669, -1.730), (-0.655, 0.664, -1.690)], rrect(0.030, 0.004, 0.0015, 2)), 40))
    # ABS actuator with its relay box
    a = A([0.610, 0.0, -1.045])
    k.add("cast", rbox(0.104, 0.058, 0.090, 0.006, 3).move(a[0], 0.722, a[2]))
    for dx in (-0.030, 0.004, 0.036):
        k.add("alu", turned([(0, 0.030), (0.012, 0.030), (0.0155, 0.026), (0.0160, 0.0)], (a[0] + dx, 0.748, a[2] + 0.004), "y", 26))
    for dx in (-0.036, -0.012, 0.012, 0.036):
        bolt(k, (a[0] + dx, 0.752, a[2] - 0.034), r=0.0045, mat="cad")
        pipe(k, "cad", [(a[0] + dx, 0.740, a[2] - 0.048), (a[0] + dx, 0.732, a[2] - 0.066), (a[0] + dx * 0.6 - 0.02, 0.712, a[2] - 0.076), (0.520, 0.700, a[2] - 0.05 - dx * 0.4), (0.470, 0.640, -1.02)], 0.0030, 30, 8)
    k.add("cast", turned([(0, -0.062), (0.026, -0.062), (0.029, -0.056), (0.029, 0.0)], (a[0] + 0.004, 0.690, a[2] - 0.040), "z", 28))
    k.add("hard", rbox(0.086, 0.056, 0.058, 0.007, 3).move(0.606, 0.778, -0.945))
    plug(k, (0.560, 0.744, -1.000), (-0.8, 0.5, -0.2), "plastic")
    lead(k, [(0.538, 0.758, -1.006), (0.520, 0.750, -1.030), (0.522, 0.700, -1.05)], 0.0050, "hose")
    # charcoal canister
    c = A([0.452, 0.0, -1.010])
    k.add("trim", turned([(0.048, 0.590), (0.052, 0.596), (0.052, 0.742), (0.055, 0.744), (0.055, 0.752), (0.050, 0.757), (0.030, 0.760), (0, 0.760)], c, "y", 44))
    k.add("plastic", turned([(0, 0.020), (0.017, 0.018), (0.020, 0.010), (0.020, 0.0)], (c[0] - 0.004, 0.758, c[2]), "y", 26))
    k.add("shield", rbox(0.020, 0.010, 0.060, 0.003, 2).move(c[0] + 0.018, 0.766, c[2]))
    hose(k, [(c[0] - 0.012, 0.774, c[2] - 0.016), (0.415, 0.790, -1.070), (0.350, 0.760, -1.090), (0.270, 0.740, -1.060), (0.230, 0.720, -1.030)], 0.0060, (0, 0), "lead")
    hose(k, [(c[0] + 0.020, 0.772, c[2] - 0.030), (0.480, 0.775, -1.100), (0.520, 0.760, -1.160), (0.470, 0.735, -1.200), (0.400, 0.718, -1.340)], 0.0055, (0, 0), "lead")
    # black accumulator across the corner, fat loom along the firewall
    k.add("trim", turned([(0, -0.058), (0.024, -0.058), (0.029, -0.052), (0.029, 0.052), (0.024, 0.058), (0, 0.058)], (0.500, 0.795, -0.915), "x", 32))
    k.add("cad", turned([(0.0300, -0.006), (0.0308, -0.006), (0.0308, 0.006), (0.0300, 0.006)], (0.500, 0.795, -0.915), "x", 32))
    ring = lambda pts, r: bellows(k, pts, r, 0.0055, 0.08, (0.0, 1.0), sides=16)
    ring([(0.386, 0.660, -0.980), (0.384, 0.770, -0.965), (0.370, 0.818, -0.925), (0.320, 0.832, -0.905), (0.200, 0.828, -0.900), (0.060, 0.836, -0.898), (-0.080, 0.838, -0.900), (-0.180, 0.826, -0.915), (-0.222, 0.790, -0.935)], 0.0135)
    lead(k, [(0.330, 0.700, -0.900), (0.300, 0.800, -0.902), (0.160, 0.806, -0.892), (-0.060, 0.804, -0.892), (-0.260, 0.812, -0.896), (-0.360, 0.830, -0.900)], 0.0070, "hose")
    k.add("tan", turned([(0, 0.044), (0.010, 0.044), (0.014, 0.036), (0.024, 0.032), (0.026, 0.006), (0.022, 0.0)], (0.330, 0.782, -0.930), "y", 28))
    # horn on the firewall, relays and connectors along the edges
    spun(k, "gloss", [(0, 0.020), (0.012, 0.020), (0.015, 0.012), (0.030, 0.010), (0.040, 0.016), (0.043, 0.014), (0.043, 0.0), (0.020, -0.012)], (-0.605, 0.770, -0.905), (0.1, 0.45, -0.88), 40)
    for x, y, z, m, size in ((0.640, 0.722, -1.160, "plastic", (0.036, 0.040, 0.034)), (0.638, 0.690, -1.480, "hard", (0.030, 0.034, 0.032)), (-0.632, 0.728, -1.150, "cast", (0.050, 0.018, 0.070)), (0.505, 0.742, -0.965, "tan", (0.022, 0.020, 0.030))):
        k.add(m, rbox(*size, 0.005, 3).move(x, y, z))
    for i in range(6):
        k.add("cast", rbox(0.046, 0.010, 0.0030, 0.0006, 1).move(-0.632, 0.741, -1.178 + i * 0.011))
    lead(k, [(0.628, 0.690, -1.500), (0.600, 0.690, -1.560), (0.620, 0.660, -1.640), (0.640, 0.600, -1.700)], 0.0065, "hose")
    lead(k, [(0.625, 0.720, -1.180), (0.655, 0.735, -1.250), (0.660, 0.738, -1.340), (0.642, 0.710, -1.460)], 0.0060, "hose")
    lead(k, [(-0.470, 0.680, -1.560), (-0.430, 0.690, -1.500), (-0.420, 0.680, -1.360), (-0.430, 0.690, -1.180), (-0.450, 0.740, -1.000)], 0.0090, "hose")


def engine(k):
    covers(k)
    front(k)
    induction(k)
    forced(k)
