"""Aftermarket parts for the three engine bays, and the factory parts they replace.

Every part that can be swapped lives in a node named after the levels it goes with, such as
"turbo=1,2,3;ic=0": it shows when each named slot is at one of those levels. 0 is stock.

A whole engine can come from another car too: "swap" is 1 for the MK3's 7M and 2 for the MK4's 2JZ. Each
layout is therefore in two halves, what belongs to the engine and what stays with the car.
"""
import importlib
from itertools import product
import numpy as np
from lib import *
from surfaces import smoothstep
import garage_parts
import interior as I
from bay import bolt, clamp, curve, facing, hose, lead, length, loop_belt, pipe, plug, soft, spun, sticker, strip, turned, words, extrude, bellows
from materials import material

LEVELS = dict(turbo=3, air=2, ic=2, exhaust=2, manifold=1, intake=1, fuel=2, ecu=2, cams=2, engine=2, cooling=1, suspension=1, weight=2, swap=2)
ANY = "1,2,3"


def finishes():
    m = material
    m("camcover", (0.30, 0.30, 0.30), 0.5, 0.3)
    m("polish", (0.80, 0.80, 0.80), 0.16, 1.0)
    m("silicone", (0.02, 0.07, 0.30), 0.42)
    m("anod", (0.35, 0.02, 0.03), 0.3, 0.8)
    m("filter", (0.42, 0.03, 0.03), 0.85)
    m("titan", (0.36, 0.30, 0.34), 0.3, 0.9)
    m("wrap", (0.30, 0.25, 0.17), 0.95)
    m("carbon", (0.02, 0.02, 0.022), 0.3, coat=0.6)
    m("camgreen", (0.016, 0.026, 0.021), 0.34, 0.3)


# ------------------------------------------------------------------ which parts go with which
def rules(when):
    return {s: [int(i) for i in v.split(",")] for s, v in (q.split("=") for q in when.split(";"))} if "=" in when else {}


def fits(when, levels):
    return all(levels.get(s, 0) in ok for s, ok in rules(when).items())


def builds(names):
    """Few sets of levels that between them show every named node at least once."""
    todo, out = [n for n in names if not fits(n, {})], []
    while todo:
        pick = {}
        for n in todo:
            r = rules(n)
            if all(s not in pick or pick[s] in ok for s, ok in r.items()):
                pick.update({s: pick.get(s, ok[0]) for s, ok in r.items()})
        out.append((pick, [n for n in todo if fits(n, pick)]))
        todo = [n for n in todo if not fits(n, pick)]
    return out


class Bay:
    """Hands out the kit for a condition."""

    def __init__(self, nodes, engine=None):
        self.nodes, self.engine = nodes, engine

    def __call__(self, when="body"):
        if self.engine is not None:  # one of several engines
            when = f"swap={self.engine}" + ("" if when == "body" else ";" + when)
        return self.nodes.setdefault(when, Kit(when))

    def sort(self, make, *tests):
        """Builds with make(kit) and gives each part to the first test (condition(s), test) it passes."""
        q = Kit("q")
        make(q)
        for m, ps in q.parts.items():
            for p in ps:
                lo, hi = p.v.min(0), p.v.max(0)
                for when, test in tests:
                    if test(m, (lo + hi) / 2, lo, hi):
                        break
                else:
                    when = "body"
                for w in [when] if isinstance(when, str) else when:
                    name = "camcover" if w == "camcover" else m
                    self("body" if w == "camcover" else w).add(name, p)


# ------------------------------------------------------------------ parts
def fold(path, r, mat, k, sides=26):
    k.add(mat, split(sweep(path, circle(r, sides), (0, 1, 0) if abs(path[-1][2] - path[0][2]) > 0.02 else (0, 0, 1)), 50))


def plumbing(k, pts, r=0.032, mat="polish", rubber="silicone", couplers=((0.0, 0.09), (0.91, 1.0)), n=90):
    """Metal pipe with rubber couplers over these shares of its length, a T-bolt clamp at each end of them."""
    p = curve(pts, n)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    s /= s[-1]
    fold(p, r, mat, k)
    for a, b in couplers:
        i, j = max(0, np.searchsorted(s, a) - 1), min(n - 1, np.searchsorted(s, b) + 1)
        j = max(j, i + 6) if i + 6 < n else j
        i = min(i, j - 6)
        fold(p[i:j + 1], r + 0.0036, rubber, k)
        for c in (i + 1, j - 1):
            clamp(k, p[c], p[min(c + 1, n - 1)] - p[c - 1], r + 0.0042, "steel", 0.010)
    if mat == "polish":  # weld beads where the bends join
        for c in (0.36, 0.62):
            i = np.searchsorted(s, c)
            fr = facing(p[i], p[i + 1] - p[i - 1])
            k.add("shield", fr(split(lathe([(r - 0.001, -0.0025), (r + 0.0012, 0.0), (r - 0.001, 0.0025)], 28))))
    return p


def cone(k, at, d, r, l, neck=0.036):
    """Open cotton filter: pleats between a rubber foot and a metal cap."""
    fr = facing(at, d)
    ph = np.linspace(0, 2 * math.pi, 44 * 6, endpoint=False)
    z = np.linspace(0.026, l - 0.014, 9)
    rows = []
    for q in z:
        a = r * (1 - 0.30 * (q / l))
        g = a - 0.0085 * (0.5 - 0.5 * np.cos(44 * ph)) ** 0.8
        rows.append(np.column_stack([g * np.cos(ph), g * np.sin(ph), np.full(len(ph), q)]))
    k.add("filter", fr(strip(*rows, closed=True)))
    k.add("rubber", fr(split(lathe([(neck, -0.030), (neck + 0.006, -0.030), (neck + 0.006, -0.002), (r * 0.98, 0.006), (r + 0.003, 0.012), (r + 0.003, 0.024), (r - 0.004, 0.029)], 44))))
    clamp(k, fr.at(0, 0, -0.016), d, neck + 0.0064, "steel", 0.010)
    e = r * 0.71
    k.add("polish", fr(split(lathe([(e + 0.003, l - 0.020), (e + 0.0035, l - 0.010), (e - 0.004, l - 0.003), (e * 0.55, l), (0, l + 0.001)], 44))))
    k.add("rubber", fr(split(lathe([(e - 0.006, l - 0.0018), (e - 0.010, l + 0.001), (e * 0.62, l + 0.0015)], 44))))


def fence(k, pts, y0, y1):
    """Carbon heat shield standing round a filter; its top edge has a rubber trim."""
    p = curve([(x, y0, z) for x, z in pts], 40)
    top = p + A([0, y1 - y0, 0])
    k.add("carbon", split(sweep((p + top) / 2, rrect(0.003, y1 - y0, 0.001, 1), (0, 1, 0)), 50))
    k.add("rubber", split(tube(top, 0.0042, 10), 60))


def blowoff(k, at, d, r=0.020):
    """Blow-off valve on a weld flange."""
    spun(k, "polish", [(0.013, -0.030), (0.013, 0.0), (r + 0.004, 0.002), (r + 0.004, 0.007), (r, 0.008), (r, 0.012)], at, d, 30)
    spun(k, "anod", [(r, 0.012), (r + 0.0035, 0.013), (r + 0.0035, 0.034), (r, 0.040), (r * 0.7, 0.043), (0.006, 0.0435)], at, d, 36)
    fr = facing(at, d)
    for i in range(3):
        k.add("polish", fr(split(lathe([(r + 0.0036, 0.017 + 0.006 * i), (r + 0.0044, 0.0185 + 0.006 * i), (r + 0.0036, 0.020 + 0.006 * i)], 36))))
    spun(k, "steel", [(0, 0.052), (0.0045, 0.052), (0.0055, 0.0435)], at, d, 12)
    k.add("polish", fr(split(lathe([(0.011, r), (0.0125, r), (0.015, r + 0.020), (0.0125, r + 0.020), (0.0105, r + 0.004)], 24, "x")), 0, 0, 0.022))


FOOT = 0.098  # from the middle of the turbo down to its flange
MOUTH = 0.166  # and forward to the end of the coupler on its inlet
SIZE = {1: (0.062, 0.057, "cast"), 2: (0.079, 0.069, "alu"), 3: (0.095, 0.081, "polish")}  # outer radius of the compressor and turbine housings, finish of the first


def turbo(k, c, size, end, elbow):
    """A single turbo, its compressor to the front. end: angle where the outlet leaves the housing, in degrees;
    elbow: where the hose on it leads, the same for every size."""
    c = A(c)
    R, Q, finish = SIZE[size]
    zc, zt = c[2] - 0.052 - 0.10 * (R - 0.074), c[2] + 0.056
    e = math.radians(end)
    t = np.linspace(e + 1.86 * math.pi, e, 60)

    def scroll(rad, z, mat, small, run):
        big = rad * 0.40
        a = rad - np.linspace(small, big, 60)
        q = np.column_stack([c[0] + a * np.cos(t), c[1] + a * np.sin(t), np.full(60, z)])
        d = A([math.sin(e), -math.cos(e), 0])
        q = np.vstack([q, q[-1] + d * run * 0.5, q[-1] + d * run])
        w = np.r_[np.linspace(small, big, 60), big * 0.98, big * 0.94]
        k.add(mat, split(sweep(q, circle(1.0, 22), (0, 0, 1), scale=w), 50))
        return q[-1], d, big * 0.94

    out, way, w = scroll(R, zc, finish, R * 0.17, R * 0.75)
    fr = facing(out, way)
    k.add(finish, fr(split(lathe([(w - 0.004, -0.004), (w + 0.005, -0.004), (w + 0.005, 0.004), (w - 0.004, 0.004)], 28))))
    face = I.Frame((c[0], c[1], zc), (0, 0, -1))
    k.add(finish, face(split(lathe([(R * 0.80, -0.022), (R * 0.90, -0.016), (R * 0.90, -0.004), (R * 0.74, 0.012), (R * 0.60, 0.022), (R * 0.545, 0.030), (R * 0.545, 0.062), (R * 0.575, 0.064), (R * 0.575, 0.071), (R * 0.50, 0.071), (R * 0.47, 0.030)], 56))))
    # wheel deep in the mouth
    k.add("polish", face(split(lathe([(0, 0.046), (0.006, 0.045), (0.010, 0.032), (0.016, 0.026)], 16))))
    for i in range(9):
        a = i * 40
        k.add("polish", face(rbox(R * 0.40, 0.0016, 0.020, 0.0004, 1).xf(rot((1, 0, 0), 32)).move(R * 0.25, 0, 0.030).xf(rot((0, 0, 1), a))))
    # clamp plate with bolts, water-cooled centre section
    k.add("alu", turned([(0, 0.022), (R * 0.90, 0.022), (R * 0.90, 0.030), (0.040, 0.034), (0, 0.034)], (c[0], c[1], zc)))
    for i in range(8):
        a = i * math.pi / 4 + 0.2
        k.add("steel", turned([(0, 0.0), (0.0060, 0.0), (0.0060, 0.004), (0, 0.004)], (c[0] + R * 0.84 * math.cos(a), c[1] + R * 0.84 * math.sin(a), zc + 0.030), "z", 6))
    k.add("cast", turned([(0.030, zc + 0.030), (0.036, zc + 0.036), (0.034, (zc + zt) / 2), (0.038, zt - 0.030)], (c[0], c[1], 0)))
    spun(k, "polish", [(0, 0.030), (0.008, 0.030), (0.009, 0.022), (0.011, 0.020), (0.011, 0.0)], (c[0], c[1] + 0.024, (zc + zt) / 2), (0, 1, 0), 6)
    # turbine housing: rough iron, its outlet to the rear with a band clamp
    scroll(Q, zt, "iron", Q * 0.22, 0.010)
    k.add("iron", turned([(0.036, -0.030), (Q * 0.80, -0.026), (Q * 0.84, -0.010), (Q * 0.80, 0.014), (0.044, 0.030), (0.042, 0.046)], (c[0], c[1], zt), n=44))
    k.add("steel", turned([(0.042, 0.040), (0.0500, 0.042), (0.0515, 0.048), (0.0500, 0.055), (0.042, 0.057)], (c[0], c[1], zt), n=44), rbox(0.010, 0.024, 0.014, 0.003, 2).move(c[0] + 0.050, c[1] + 0.012, zt + 0.048))
    top = Q * 0.80
    k.add("iron", rbox(0.054, FOOT - top, 0.042, 0.004, 2).move(c[0], c[1] - (FOOT + top) / 2, zt), rbox(0.074, 0.012, 0.058, 0.003, 2).move(c[0], c[1] - FOOT + 0.006, zt))
    # rubber coupler from the mouth to where every intake pipe ends
    m = c[2] - MOUTH
    k.add("silicone", turned([(R * 0.575 + 0.003, zc - 0.060), (R * 0.575 + 0.003, zc - 0.074), (0.0505, zc - 0.088), (0.0505, m), (0.046, m)], (c[0], c[1], 0), n=40))
    clamp(k, (c[0], c[1], zc - 0.066), (0, 0, 1), R * 0.575 + 0.0036, "steel", 0.010)
    p = curve([tuple(out - way * 0.012), tuple(out + way * 0.020), *elbow], 40)
    k.add("silicone", split(sweep(p, circle(1.0, 24), (0, 0, 1), scale=np.linspace(w + 0.004, 0.0365, 40)), 50))
    clamp(k, p[1], p[2] - p[0], w + 0.0046, "steel", 0.010)
    clamp(k, p[-3], p[-1] - p[-4], 0.0372, "steel", 0.010)


def header(k, ports, foot, scroll, mat="shield", r=0.0185):
    """Six equal-ish tubes from the head to one flange, with the waste gate beside it.
    scroll: where the compressor housing is; the tube beside it hugs the head."""
    f = A(foot)
    k.add("iron", rbox(0.078, 0.014, 0.062, 0.003, 2).move(*f))
    for i, (x, y, z) in enumerate(ports):
        k.add("iron", rbox(0.010, 0.052, 0.066, 0.004, 2).move(x, y, z))
        for dy in (-0.020, 0.020):
            bolt(k, (x + 0.006, y + dy, z + 0.026), "x", 0.0048, "steel")
        a, b = (i % 3 - 1) * 0.017, (0.011 if i < 3 else -0.011)
        side = (z - f[2]) * 0.42
        out = 0.032 if abs(z - scroll) < 0.050 else 0.052
        pts = [(x, y, z), (x + out * 0.7, y + 0.002, z), (x + out + 0.006 * (i % 2), y - 0.026 - 0.014 * (i % 2), f[2] + side * 1.7), (f[0] - 0.030 + a, f[1] - 0.052 - 0.006 * (i % 3), f[2] + side * 0.35), (f[0] + a, f[1] - 0.030, f[2] + b), (f[0] + a, f[1] - 0.004, f[2] + b)]
        k.add(mat, split(tube(curve(pts, 40), r, 16), 50))
    g = f + A([0.066, -0.040, -0.010])
    pipe(k, mat, [tuple(f + A([0.010, -0.034, -0.010])), tuple(f + A([0.044, -0.044, -0.010])), tuple(g)], 0.0165, 14, 14)
    spun(k, "steel", [(0.020, -0.004), (0.026, 0.0), (0.026, 0.020), (0.021, 0.024), (0.021, 0.034)], g, (0.35, 0.94, 0), 28)
    spun(k, "anod", [(0.021, 0.034), (0.029, 0.036), (0.029, 0.046), (0.027, 0.058), (0.018, 0.068), (0.008, 0.070), (0, 0.070)], g, (0.35, 0.94, 0), 34)


def downpipe(k, pts, r, mat):
    p = curve(pts, 50)
    fold(p, r, mat, k)
    if mat == "titan":  # heat wrap from the first bend down, held by steel ties
        q = curve(p[16:], 90)
        k.add("wrap", split(sweep(q, circle(r + 0.0030, 26), (0, 1, 0), scale=1 + 0.016 * (np.arange(90) * 0.31 % 1)), 60))
        for i in (2, 40):
            clamp(k, q[i], q[i + 1] - q[i - 1], r + 0.0042, "steel", 0.008)


def plenum(k, z0, z1, x, y, feet, r=0.050, throttle=True, cast=None, booster=True):
    """Intake with a big tapered chamber, straight runners and one large throttle at the front: welded sheet metal,
    or a casting with this lettering on it.

    feet: where the runners meet the head. booster: with its own vacuum hose to the brakes."""
    skin, seam = ("cast", "cast") if cast else ("polish", "shield")
    t = np.linspace(0, 2 * math.pi, 48, endpoint=False)
    z = A([z0, z0 + 0.004, z0 + 0.010, z1 - 0.010, z1 - 0.004, z1])
    w = A([0.90, 0.985, 1.0, 0.84, 0.82, 0.74]) * r
    sq = lambda q: np.sign(q) * np.abs(q) ** (0.86 if cast else 0.72)
    rows = [np.column_stack([x + a * sq(np.cos(t)), y + a * sq(np.sin(t)), np.full(48, q)]) for q, a in zip(z, w)]
    k.add(skin, strip(*rows, closed=True), Part(rows[0], [tuple(range(48))[::-1]]), Part(rows[-1], [tuple(range(48))]))
    for q, a in ((z0 + 0.012, r), (z1 - 0.012, r * 0.84)):  # welds at the end plates
        ring = np.column_stack([x + a * sq(np.cos(t)), y + a * sq(np.sin(t)), np.full(48, q)])
        k.add(seam, split(sweep(ring, circle(0.0040 if cast else 0.0022, 6), (0, 0, 1), closed=True), 70))
    for i, (fx, fy, fz) in enumerate(feet):
        q = z0 + 0.045 + i * (z1 - z0 - 0.085) / 5
        pts = [(x + 0.010, y - 0.022, q), (x + 0.040, y - 0.062, q * 0.7 + fz * 0.3), (fx - 0.050, fy + 0.012, fz * 0.8 + q * 0.2), (fx, fy, fz)]
        k.add(skin, split(tube(curve(pts, 24), 0.0240 if cast else 0.0225, 18), 50))
        k.add("cast" if cast else "alu", rbox(0.012, 0.056, 0.066, 0.004, 2).move(fx, fy, fz))
        if cast:
            continue
        k.add("shield", facing(pts[0], A(pts[1]) - A(pts[0]))(split(lathe([(0.022, 0.012), (0.0255, 0.016), (0.022, 0.020)], 20))))
    mid = (z0 + z1) / 2
    top = lambda q: y + float(np.interp(q, z, w))
    if cast:  # ribs round the crown either side of raised lettering
        k.add("alu", words(cast, 0.030, (x, top(mid) - 0.0006, mid), across=(0, 0, 1), up=(1, 0, 0), depth=0.0022))
        for q in (*np.arange(z0 + 0.034, mid - 0.056, 0.024), *np.arange(mid + 0.062, z1 - 0.026, 0.024)):
            a, b = float(np.interp(q, z, w)), np.linspace(0.12 * math.pi, 0.88 * math.pi, 16)
            k.add("cast", split(sweep(np.column_stack([x + a * sq(np.cos(b)), y + a * sq(np.sin(b)), np.full(16, q)]), rrect(0.0060, 0.0060, 0.002, 2), (0, 0, 1)), 50))
    else:
        k.add("anod", rbox(0.034, 0.0030, 0.130, 0.001, 1).move(x, y + r * 0.985, mid))
        k.add("decalfill", words("TSRM", 0.026, (x, y + r * 0.985 + 0.0016, mid), across=(0, 0, 1), up=(1, 0, 0), depth=0.0008))
    if not throttle:
        return
    # throttle body with its cable wheel and sensor
    at = (x, y - 0.004, z0)
    k.add("alu" if cast else "polish", turned([(0.047, 0.0), (0.047, -0.010), (0.0425, -0.012), (0.0425, -0.046), (0.046, -0.048), (0.046, -0.056), (0.038, -0.058)], at, n=44))
    k.add(skin, rbox(0.094, 0.092, 0.010, 0.006, 3).move(at[0], at[1], z0 - 0.004), rbox(0.120, 0.026, 0.026, 0.006, 3).move(at[0], at[1], z0 - 0.029))
    for a, b in product((1, -1), (1, -1)):
        bolt(k, (at[0] + 0.039 * a, at[1] + 0.038 * b, z0 - 0.0100), "z", 0.005, "steel")
    k.add("cad" if cast else "anod", turned([(0, 0.062), (0.024, 0.062), (0.026, 0.066), (0.023, 0.070), (0.026, 0.074), (0, 0.075)], (at[0], at[1], z0 - 0.029), "x", 30))
    k.add("hard", turned([(0, -0.080), (0.016, -0.080), (0.018, -0.076), (0.018, -0.058), (0, -0.058)], (at[0], at[1], z0 - 0.029), "x", 24))
    lead(k, [(x + 0.070, y + 0.020, z0 - 0.028), (x + 0.110, y + 0.052, z0 + 0.080), (x + 0.130, y + 0.060, z0 + 0.260), (x + 0.060, y + 0.062, z1 + 0.030), (x + (-0.020 if booster else 0.036), y + 0.030, -0.900)], 0.0040, "hose")
    if booster:
        hose(k, [(x - 0.020, y + 0.030, z1 - 0.060), (x - 0.052, y + 0.050, z1 - 0.040), (x - 0.090, y + 0.050, z1), (-0.370, y + 0.040, -0.930), (-0.385, y + 0.005, -0.905)], 0.0105, (1, 0), sides=16)


def braided(k, pts, r=0.0058):
    """Steel-braided line with an anodised fitting at both ends."""
    p = curve(pts, max(16, int(length(pts) / 0.012)))
    k.add("shield", split(tube(p, r, 12), 60))
    for i, j in ((0, 1), (-1, -2)):
        d = p[j] - p[i]
        spun(k, "anod", [(0, -0.002), (r + 0.0030, -0.002), (r + 0.0030, 0.010), (r + 0.0018, 0.012), (r + 0.0018, 0.022), (r, 0.023)], p[i], d, 6)


def rail(k, zs, x, y, foot, twin=False, back=(-0.30, 0.80, -0.92), nose=None):
    """Machined fuel rail over its injectors, with a pressure regulator and gauge at the rear.
    nose: where the rail starts if something stands in front of it."""
    z0, z1 = nose or min(zs) - 0.030, max(zs) + 0.030
    w = 0.027 if twin else 0.022
    k.add("anod", rbox(w, w, z1 - z0, 0.003, 2).move(x, y, (z0 + z1) / 2))
    for i in range(5):  # milled grooves
        k.add("polish", rbox(w * 0.5, 0.0008, 0.040, 0.0002, 1).move(x, y + w / 2 + 0.0002, z0 + 0.03 + (i + 0.5) * (z1 - z0 - 0.06) / 5))
    for z in (z0, z1):
        k.add("polish", turned([(0, -0.008), (0.009, -0.008), (0.009, 0.008), (0, 0.008)], (x, y, z), "z", 6))
    d = A(foot) - A([x, y])
    for z in (q for q in zs if q > z0):
        a = I.Frame((x, y, z), (d[0], d[1], 0), (0, 0, 1))
        l = np.linalg.norm(d)
        k.add("steel", a(split(lathe([(0.0062, 0.0), (0.0062, l), (0, l)], 12))))
        k.add("yellow" if twin else "green", a(split(lathe([(0.0095, 0.016), (0.0105, 0.018), (0.0105, l * 0.72), (0.0080, l * 0.76)], 18))))
        plug(k, a.at(0, 0, l * 0.42) + A([0.014, 0.010, 0]), (0.8, 0.6, 0), "hard", (0.013, 0.011, 0.016))
    g = A([x - 0.004, y + 0.018, z1 + 0.036])
    k.add("polish", turned([(0, -0.024), (0.015, -0.024), (0.017, -0.020), (0.017, 0.006), (0.021, 0.008), (0.021, 0.012)], g, "y", 28))
    k.add("anod", turned([(0.021, 0.012), (0.021, 0.018), (0.015, 0.026), (0.006, 0.028), (0.005, 0.036), (0, 0.036)], g, "y", 28))
    dial = facing(g + A([0.0, -0.006, -0.026]) + A([0.020, 0.018, 0]), (0.35, 0.85, -0.45))
    k.add("polish", dial(split(lathe([(0, -0.006), (0.0155, -0.006), (0.0165, 0.004), (0.0145, 0.005)], 28))))
    k.add("decalfill", dial(split(lathe([(0, 0.0030), (0.0146, 0.0030)], 28))))
    k.add("wire", dial(rbox(0.0011, 0.011, 0.0005, 0, 1).xf(rot((0, 0, 1), -40)), 0.002, 0.003, 0.0036))
    braided(k, [(x, y, z1 + 0.006), (x + 0.004, y + 0.004, z1 + 0.016), tuple(g + A([0.0, -0.018, -0.012]))], 0.0052)
    braided(k, [tuple(g + A([-0.004, -0.022, 0.006])), tuple(g + A([-0.020, -0.030, 0.030])), (back[0] + 0.04, back[1] - 0.05, back[2] + 0.02), (back[0], back[1] - 0.10, back[2] + 0.03)])
    braided(k, [(x, y, z0 - 0.006), (x - 0.004, y - 0.004, z0 - 0.022), (x - 0.036, y - 0.050, z0 - 0.026), (x - 0.080, y - 0.130, z0 - 0.010), (x - 0.110, y - 0.24, z0 + 0.04)])
    if twin:
        braided(k, [(x + 0.012, y + 0.004, z0 + 0.012), (x + 0.028, y + 0.018, z0 + 0.02), (x + 0.030, y + 0.020, z0 + 0.10), (x + 0.028, y + 0.020, z1 - 0.10), (x + 0.028, y + 0.016, z1 - 0.02), (x + 0.012, y + 0.004, z1 - 0.012)], 0.0050)


def coils(k, zs, y, w=0.052):
    """A coil over every plug on a billet plate."""
    z0, z1 = min(zs) - 0.036, max(zs) + 0.036
    k.add("anod", rbox(w + 0.012, 0.005, z1 - z0, 0.0015, 2).move(0, y, (z0 + z1) / 2))
    for z in (z0 + 0.010, (zs[2] + zs[3]) / 2, z1 - 0.010):
        for s in (1, -1):
            bolt(k, (s * (w / 2 - 0.002), y + 0.0035, z), r=0.0045)
    for z in zs:
        k.add("hard", rbox(0.034, 0.030, 0.040, 0.005, 3).move(0.004, y + 0.017, z), rbox(0.022, 0.016, 0.022, 0.004, 2).move(-0.022, y + 0.015, z))
        k.add("wire", rbox(0.026, 0.0012, 0.028, 0.0004, 1).move(0.004, y + 0.0324, z))
        k.add("decalfill", rbox(0.018, 0.0006, 0.004, 0, 1).move(0.004, y + 0.0332, z - 0.006), rbox(0.018, 0.0006, 0.003, 0, 1).move(0.004, y + 0.0332, z + 0.004))
        bolt(k, (0.024, y + 0.006, z + 0.015), r=0.0036)
        lead(k, [(-0.034, y + 0.015, z), (-0.042, y + 0.016, z + 0.006), (-0.043, y + 0.013, z + 0.024)], 0.0032, "hose")
    pipe(k, "hose", [(-0.043, y + 0.012, z0 + 0.02), (-0.043, y + 0.012, (z0 + z1) / 2), (-0.043, y + 0.012, z1), (-0.060, y + 0.006, z1 + 0.05), (-0.120, y - 0.004, -0.900)], 0.0058, 40, 10)


def gears(k, x, y, z, r=0.056, low=0.40):
    """The timing belt in the open, round two adjustable cam gears."""
    for s in (1, -1):
        c = (x * s, y, z)
        n = 40
        a = np.linspace(0, 2 * math.pi, n * 4, endpoint=False)
        g = r - 0.0016 + 0.0016 * np.sign(np.cos(a * n))
        k.add("steel", extrude(np.column_stack([g * np.cos(a), g * np.sin(a)]) + A([c[0], c[1]]), [z - 0.012, z + 0.012]))
        hub = I.Frame(c, (0, 0, -1))
        k.add("anod", hub(split(lathe([(0, 0.017), (r * 0.66, 0.017), (r * 0.70, 0.015), (r * 0.70, 0.010)], 44))), hub(split(lathe([(r * 0.86, 0.0125), (r * 0.98, 0.0150), (r * 1.05, 0.0150), (r * 1.05, 0.0115)], 48))))
        k.add("polish", hub(split(lathe([(r * 0.70, 0.0125), (r * 0.86, 0.0125)], 44))), hub(split(lathe([(0, 0.026), (0.010, 0.026), (0.012, 0.024), (0.012, 0.017)], 6))))
        for i in range(5):  # slotted adjusters
            q = i * 2 * math.pi / 5 + 0.3
            k.add("gloss", hub(rbox(0.020, 0.0085, 0.0010, 0.003, 2).xf(rot((0, 0, 1), math.degrees(q) + 90)), r * 0.50 * math.cos(q), r * 0.50 * math.sin(q), 0.0172))
            k.add("steel", hub(split(lathe([(0, 0.0042), (0.0042, 0.0042), (0.0050, 0.0)], 8)), r * 0.50 * math.cos(q), r * 0.50 * math.sin(q), 0.0175))
        for i in range(21):
            q = (i - 10) * math.radians(9)
            if i % 2 == 0:
                k.add("decalfill", hub(rbox(0.0008, 0.0045, 0.0003, 0, 1).xf(rot((0, 0, 1), math.degrees(q))), -r * 0.78 * math.sin(q), r * 0.78 * math.cos(q), 0.0126))
    q = Kit("belt")
    loop_belt(q, [(x, y, r + 0.0035), (-x, y, r + 0.0035), (0, low, 0.040)], 0.0)
    for p in q.parts["rubber"]:
        p.v[:, 2] = z + np.sign(p.v[:, 2]) * 0.010
        k.add("rubber", p)
    k.add("polish", turned([(0, -0.012), (0.024, -0.012), (0.026, -0.010), (0.026, 0.010), (0, 0.010)], (0.0, y - r * 1.05, z), "z", 32))
    bolt(k, (0.0, y - r * 1.05, z - 0.013), "z", 0.007)


def lower_cover(T, make, test, cut):
    """The timing cover cut off below the cams."""
    q = Kit("q")
    make(q)
    k = T("cams=1,2")
    for m, ps in q.parts.items():
        for p in ps:
            lo, hi = p.v.min(0), p.v.max(0)
            if test(m, (lo + hi) / 2, lo, hi):
                if hi[1] > cut:
                    p = garage_parts.clip(p, lambda c: cut - c[:, 1])
                if len(p.f):
                    k.add(m, p)


def radiator(k, y0, y1, z, cap):
    """All-aluminium radiator, two electric fans on a sheet-metal shroud."""
    h = y1 - y0
    k.add("under", rbox(0.60, h - 0.02, 0.034, 0.003, 1).move(0, (y0 + y1) / 2, z))
    k.add("polish", rbox(0.70, 0.046, 0.060, 0.008, 3).move(0, y1 + 0.008, z), rbox(0.70, 0.046, 0.060, 0.008, 3).move(0, y0 - 0.008, z), rbox(0.016, h, 0.056, 0.003, 2).move(0.318, (y0 + y1) / 2, z), rbox(0.016, h, 0.056, 0.003, 2).move(-0.318, (y0 + y1) / 2, z))
    for x in np.linspace(-0.335, 0.335, 2):
        k.add("shield", rbox(0.003, 0.050, 0.064, 0.001, 1).move(x, y1 + 0.008, z))
    k.add("anod", rbox(0.110, 0.0016, 0.026, 0.0005, 1).move(0.090, y1 + 0.0316, z))
    k.add("decalfill", words("TSRM RACING", 0.0125, (0.090, y1 + 0.0326, z), across=(-1, 0, 0), up=(0, 0, 1), depth=0.0005))
    c = A([cap, y1 + 0.030, z])
    k.add("polish", turned([(0.022, 0.0), (0.020, 0.004), (0.020, 0.010), (0.027, 0.012)], c, "y", 32))
    k.add("anod", turned([(0, 0.024), (0.026, 0.024), (0.032, 0.021), (0.033, 0.013), (0.030, 0.0115)], c, "y", 40))
    # shroud and fans
    zs = z + 0.030
    k.add("polish", rbox(0.60, h - 0.03, 0.004, 0.001, 1).move(0, (y0 + y1) / 2, zs))
    for s in (1, -1):
        o = (0.150 * s, (y0 + y1) / 2 + 0.004, zs)
        r = min(0.138, h / 2 - 0.012)
        k.add("hard", turned([(r + 0.008, 0.002), (r + 0.008, 0.028), (r + 0.004, 0.040), (r, 0.040), (r - 0.002, 0.004)], o, n=64))
        k.add("void", turned([(0, 0.0035), (r, 0.0035)], o, n=48))
        k.add("hard", turned([(0.046, 0.010), (0.046, 0.038), (0.040, 0.046), (0, 0.047)], o, n=40))
        for i in range(10):
            blade = [(0.044, -0.014, 0.012), (0.044, 0.012, 0.026), (r * 0.70, 0.030, 0.030), (r - 0.006, 0.050, 0.030), (r - 0.004, 0.014, 0.014), (r * 0.70, -0.010, 0.012)]
            k.add("hard", split(plaque(blade, (0, 0, 0.0025))).xf(rot((0, 0, 1), i * 36 + 7 * s), o))
        for i in range(4):
            k.add("hard", rbox(r + 0.004, 0.009, 0.004, 0.001, 1).move((r + 0.004) / 2, 0, 0.040).xf(rot((0, 0, 1), i * 90 + 45), o))
        lead(k, [(o[0] + 0.030, o[1] + 0.02, zs + 0.046), (o[0] + 0.050, o[1] + 0.07, zs + 0.050), (o[0] + 0.040, y1 - 0.010, zs + 0.030), (o[0] + 0.020, y1 + 0.004, zs + 0.012)], 0.0042, "hose")


def coolant(k, pts, r):
    """Coloured hose from the engine to that radiator."""
    p = curve(pts, 50)
    fold(p, r, "silicone", k, 22)
    for i in (2, 47):
        clamp(k, p[i], p[i + 1] - p[i - 1], r + 0.0006, "steel", 0.011)


def strut_bar(k, x, y, z, half):
    """Billet brace between the strut towers. (x, y, z): top of the right tower; half: its course from the middle out."""
    for s in (1, -1):
        o = I.Frame((x * s, y, z), (0, 1, 0), (0, 0, 1))
        k.add("anod", o(split(lathe([(0.052, 0.0), (0.078, 0.0), (0.080, 0.002), (0.080, 0.0065), (0.078, 0.008), (0.054, 0.008), (0.052, 0.0065), (0.052, 0.0)], 48))))
    right = curve(half, 40)
    p = np.vstack([right[::-1] * [-1, 1, 1], right[1:]])
    k.add("polish", split(sweep(p, rrect(0.034, 0.010, 0.0035, 3), (0, 1, 0)), 50))
    for s in (1, -1):
        e = A(half[-1]) * [s, 1, 1]
        k.add("anod", rbox(0.050, 0.010, 0.044, 0.003, 2).move(e[0] + 0.004 * s, e[1] - 0.004, e[2]))
        for dz in (-0.012, 0.012):
            bolt(k, (e[0] + 0.010 * s, e[1] + 0.001, e[2] + dz), r=0.0052)
    k.add("decalfill", words("TSRM", 0.0150, tuple(A(half[0]) + A([0, 0.0052, 0])), across=(-1, 0, 0), up=(0, 0, 1), depth=0.0006))


def upper_hose(m, c, lo, hi):
    return c[1] > 0.56 and c[2] > -1.912 and (m == "hose" or m in ("steel", "cad") and hi[0] - lo[0] < 0.08)


def pump_hose(m, c, lo, hi):
    """The lower hose and what it ends on stay with either radiator."""
    return m in ("hose", "steel", "alu") and 0.09 < lo[0] and hi[0] < 0.30 and hi[1] < 0.48


def solenoid(k, at, d=(0, 1, 0)):
    """Boost control valve that comes with the reprogrammed computer."""
    c = A(at)
    k.add("polish", rbox(0.034, 0.022, 0.024, 0.003, 2).move(*c))
    k.add("hard", rbox(0.026, 0.026, 0.022, 0.003, 2).move(c[0], c[1] + 0.024, c[2]))
    k.add("wire", rbox(0.022, 0.0008, 0.014, 0, 1).move(c[0], c[1] + 0.0374, c[2]))
    for s in (1, -1):
        spun(k, "anod", [(0, 0.014), (0.004, 0.014), (0.0055, 0.010), (0.004, 0.006), (0.006, 0.0)], c + A([0.017 * s, 0, 0]), (s, 0, 0), 12)


def battery_box(k, at):
    """The battery, moved to the trunk."""
    x, y, z = at
    k.add("polish", rbox(0.250, 0.012, 0.200, 0.003, 2).move(x, y + 0.006, z))
    k.add("hard", rbox(0.220, 0.165, 0.172, 0.010, 3).move(x, y + 0.092, z))
    k.add("anod", rbox(0.234, 0.014, 0.030, 0.003, 2).move(x, y + 0.181, z))
    for s in (1, -1):
        k.add("steel", turned([(0, 0.0), (0.004, 0.0), (0.004, 0.176), (0, 0.176)], (x + 0.114 * s, y + 0.010, z), "y", 10))
        bolt(k, (x + 0.108 * s, y + 0.190, z), r=0.007)
        k.add("wire" if s > 0 else "gloss", rbox(0.030, 0.018, 0.034, 0.005, 3).move(x + 0.070 * s, y + 0.183, z + 0.058))
    pipe(k, "wire", [(x + 0.070, y + 0.183, z + 0.050), (x + 0.110, y + 0.180, z + 0.020), (x + 0.142, y + 0.120, z - 0.01), (x + 0.150, y + 0.012, z - 0.03), (x + 0.150, y + 0.010, z - 0.14)], 0.0075, 40, 12)


def shows(name, levels):
    """The belt-driven fan has a node of its own because it turns."""
    return not levels.get("cooling", 0) if name == "fan" else fits(name, levels)


def catch_can(k, at, h):
    """Oil catch can: bright cylinder, coloured lid."""
    x, y, z = at
    k.add("polish", turned([(0, 0.0), (0.028, 0.0), (0.031, 0.003), (0.031, h - 0.004)], at, "y", 40))
    k.add("anod", turned([(0.032, h - 0.006), (0.034, h - 0.004), (0.034, h + 0.006), (0.031, h + 0.010), (0, h + 0.010)], at, "y", 40))
    for i in range(12):
        a = i * math.pi / 6
        k.add("polish", rbox(0.0040, 0.0090, 0.0040, 0.001, 1).xf(rot((0, 1, 0), -math.degrees(a))).move(x + 0.0340 * math.cos(a), y + h + 0.001, z + 0.0340 * math.sin(a)))
    k.add("cad", turned([(0.0315, h * 0.30), (0.0330, h * 0.30), (0.0330, h * 0.44), (0.0315, h * 0.44)], at, "y", 40))
    e = A([x, y + h + 0.010, z])
    spun(k, "anod", [(0, 0.012), (0.009, 0.012), (0.009, 0.0)], e, (0, 1, 0), 6)


def breather(k, at, h, line):
    """Hose from that can to the cam cover."""
    braided(k, [(at[0], at[1] + h + 0.022, at[2]), *line], 0.0062)


def tips(nodes):
    """Bigger tail pipes to go with the exhausts; the factory ones move to a node of their own."""
    T, b = Bay(nodes), nodes["body"]
    old = []
    for m in ("chrome", "void"):
        keep = []
        for p in b.parts[m]:
            c = p.v.mean(0)
            (old if p.v[:, 2].min() > 1.95 and p.v[:, 1].max() < 0.34 and -0.66 < c[0] < -0.40 and np.ptp(p.v[:, 0]) < 0.12 else keep).append(p)
            if old and old[-1] is p:
                T("exhaust=0").add(m, p)
        b.parts[m] = keep
    v = np.vstack([p.v for p in old])
    x, top, end = (v[:, 0].min() + v[:, 0].max()) / 2, v[:, 1].max(), v[:, 2].max()
    for when, r, mat in (("exhaust=1", 0.047, "polish"), ("exhaust=2", 0.058, "titan")):
        k, y = T(when), top - r - 0.001
        k.add(mat, turned([(r - 0.004, -0.20), (r - 0.003, 0.004), (r - 0.001, 0.006), (r + 0.001, 0.004), (r, 0.0), (r, -0.17)], (x, y, end + 0.012), n=56))
        k.add("under", turned([(r * 0.72, -0.20), (r * 0.72, -0.045), (r * 0.76, -0.045), (r * 0.76, -0.20)], (x, y, end + 0.012), n=40))
        k.add("void", turned([(0, -0.10), (r * 0.72, -0.10)], (x, y, end + 0.012), n=40))
        for i in range(24):  # perforated core inside the lip
            a = i * math.pi / 12
            k.add("void", rbox(0.004, 0.0008, 0.010, 0, 1).xf(rot((0, 0, 1), math.degrees(a) + 90)).move(x + (r * 0.72 - 0.0003) * math.cos(a), y + (r * 0.72 - 0.0003) * math.sin(a), end - 0.045))


def trunk(nodes, x, z):
    """The battery box on the floor of the load bay."""
    v = np.vstack([p.v for ps in nodes["cabin"].parts.values() for p in ps])
    near = (np.abs(v[:, 0] - x) < 0.13) & (np.abs(v[:, 2] - z) < 0.11) & (v[:, 1] < 0.86)
    battery_box(Bay(nodes)("weight=1,2"), (x, float(v[near, 1].max()) + 0.001, z))


def front_end(T, z, x, y, r, cut, make, cover, *others):
    """Timing cover: whole with stock cams, cut away round adjustable gears with others."""
    T.sort(make, ("cams=0", cover), *others)
    if cut:
        lower_cover(T, make, cover, cut)
    gears(T("cams=1,2"), x, y, z, r)


# Boost runs low from the turbo, then down through the floor behind the radiator to the intercooler.
LOW_RUN = [(0.345, 0.437, -1.560), (0.330, 0.434, -1.638), (0.328, 0.400, -1.694), (0.328, 0.330, -1.712), (0.328, 0.235, -1.714)]


def charge(k, start, r, mat, rubber):
    plumbing(k, [tuple(start), *LOW_RUN], r, mat, rubber, couplers=((0.0, 0.12),), n=90)


def single(T, c, end, elbow, log):
    """The three turbo sizes on one spot, with the iron log manifold they stand on unless there is a header."""
    for size in SIZE:
        turbo(T(f"turbo={size}"), c, size, end, elbow)
    foot = A(c) + A([0, -FOOT, 0.056])
    k = T(f"turbo={ANY};manifold=0")
    k.add("iron", rbox(0.078, 0.014, 0.062, 0.003, 2).move(foot[0], foot[1] - 0.007, foot[2]))
    k.add("iron", split(tube(curve([log, (log[0] + 0.050, log[1] - 0.030, foot[2]), (foot[0] - 0.012, foot[1] - 0.050, foot[2]), (foot[0], foot[1] - 0.008, foot[2])], 24), 0.026, 20), 50))
    return tuple(foot - A([0, 0.007, 0]))


def outlets(T, c, course):
    """Downpipe behind the turbo for each exhaust."""
    start = [(c[0], c[1], c[2] + 0.106), (c[0], c[1] - 0.002, c[2] + 0.135)]
    for level, r, mat in ((0, 0.029, "iron"), (1, 0.034, "shield"), (2, 0.0365, "titan")):
        downpipe(T(f"turbo={ANY};exhaust={level}"), start + course, r, mat)


# ------------------------------------------------------------------ MK2
def mk2_car(T, bay, fan):
    T.sort(lambda k: bay.cooling(k, fan), ("swap=0", lambda m, c, lo, hi: m == "cast" and c[2] > -1.80), ("swap=0;cooling=0", upper_hose), ("body", lambda m, c, lo, hi: hi[1] < 0.45 or pump_hose(m, c, lo, hi)), ("cooling=0", lambda *a: True))
    radiator(T("cooling=1"), 0.32, 0.618, -1.940, -0.212)
    solenoid(T("ecu=1,2"), (-0.610, 0.738, -1.165))
    catch_can(T("engine=1,2"), *CAN["mk2"])
    strut_bar(T("suspension=1"), 0.562, 0.7865, -1.315, [(0, 0.840, -1.352), (0.160, 0.839, -1.350), (0.300, 0.832, -1.338), (0.410, 0.816, -1.322), (0.490, 0.797, -1.315)])
    hung = bay.emissions
    T.sort(hung, ("body", lambda m, c, lo, hi: c[0] > 0.20 and c[1] > 0.73 and c[2] > -0.96), ("swap=0;intake=0", lambda m, c, lo, hi: m == "hose" and lo[0] > -0.36 and hi[0] < -0.19 and c[2] < -1.05), ("swap=0", lambda *a: True))
    bay.emissions = lambda k: None
    T.sort(bay.fittings, ("weight=0", battery))
    bay.emissions = hung


def mk2(T, bay, fan):
    Z0, Z1 = bay.Z0, bay.Z1
    b = T()
    breather(T("intake=1;engine=1,2"), *CAN["mk2"], [(-0.422, 0.764, -1.700), (-0.385, 0.782, -1.640), (-0.335, 0.784, -1.600), (-0.250, 0.782, -1.565), (-0.170, 0.776, -1.556), (-0.120, 0.752, -1.560)])
    breather(T("intake=0;engine=1,2"), *CAN["mk2"], [(-0.420, 0.745, -1.700), (-0.340, 0.735, -1.600), (-0.200, 0.765, -1.560), (-0.120, 0.752, -1.560)])
    coolant(T("cooling=1"), [(-0.292, 0.640, -1.920), (-0.294, 0.655, -1.880), (-0.276, 0.678, -1.830), (-0.232, 0.676, -1.785), (-0.192, 0.655, -1.752)], 0.0215)
    whole = {n: getattr(bay, n) for n in ("cam_covers", "front", "ignition", "intake", "exhaust")}
    for n in whole:
        setattr(bay, n, lambda k: None)
    bay.engine(b)
    for n, f in whole.items():
        setattr(bay, n, f)
    T.sort(bay.cam_covers, ("camcover", lambda m, c, lo, hi: m == "valve" and hi[2] - lo[2] > 0.5))
    front_end(T, Z0 - 0.030, bay.CAM, 0.690, 0.058, 0.585, bay.front, lambda m, c, lo, hi: c[2] < Z0 - 0.020 and lo[1] > 0.38 and (m in ("valve", "tan") or m == "rubber" and hi[0] - lo[0] > 0.28 and hi[1] - lo[1] > 0.3 and lo[2] > -1.73))
    coil = lambda m, c, lo, hi: m == "lead" and lo[0] < -0.50
    T.sort(bay.ignition, ("intake=0;ecu=0,1", coil), ("ecu=0,1", lambda m, c, lo, hi: not (m == "cast" and hi[2] - lo[2] > 0.5)))
    q = Kit("q")
    bay.ignition(q)
    old, = (p.v for p in q.parts["lead"] if coil("lead", None, p.v.min(0), None))
    start = old[old[:, 0] > old[:, 0].max() - 0.004].mean(0)
    lead(T("intake=1;ecu=0,1"), [tuple(start), (-0.292, 0.712, -1.742), (-0.345, 0.738, -1.738), (-0.408, 0.742, -1.670), (-0.480, 0.741, -1.570), (-0.560, 0.752, -1.520)], 0.0048)
    coils(T("ecu=2"), bay.PLUGS, 0.7125)
    throttle = lambda c: -0.295 < c[0] < -0.150 and -1.325 < c[2] < -1.185 and c[1] > 0.715
    T.sort(bay.intake,
           ("air=0", lambda m, c, lo, hi: lo[2] < -1.60 and c[0] > 0.34 and c[2] < -1.64),
           ("air=0,1", lambda m, c, lo, hi: c[0] > 0.38 and c[2] < -1.485),
           ("intake=0;engine=0,1", lambda m, c, lo, hi: m in ("cast", "valve", "alu") and c[0] < -0.262 and not throttle(c) or m == "cast" and hi[0] - lo[0] > 0.1 and c[1] < 0.68),
           ("fuel=0", lambda m, c, lo, hi: m == "cad" and hi[2] - lo[2] > 0.4 or m in ("tan", "steel") and -0.23 < c[0] < -0.17 and c[1] < 0.70),
           # the side throttle, its idle valve and the hoses to the pipe over the engine
           ("intake=0", lambda m, c, lo, hi: hi[0] < 0.09 and c[1] > 0.69 and m != "yellow" and not (m in ("hose", "shield") and throttle(c))),
           ("body", lambda m, c, lo, hi: lo[0] < -0.17 and hi[0] < -0.14 and m not in ("hose", "shield")),
           ("turbo=0;air=0,1", lambda m, c, lo, hi: m in ("hose", "hard", "shield") and hi[1] > 0.735 and (hi[0] > 0.02 or throttle(c)) and hi[2] - lo[2] > 0.0 and not (m == "hose" and hi[0] - lo[0] < 0.03 and c[0] < 0.1 and c[2] < -1.26)))
    T.sort(bay.exhaust, ("turbo=0;manifold=0", lambda *a: True))
    # filters
    a, d = A([0.462, 0.676, -1.565]), A([-0.62, 0.0, 0.785])
    cone(T("air=1"), a - d * 0.122, (0.42, 0.14, -0.90), 0.068, 0.135, 0.044)
    k = T("air=2")
    q = a + d * 0.074
    cone(k, q - d * 0.016, -d + A([0, 0.12, 0]), 0.071, 0.170, 0.041)
    fence(T("air=2;turbo=0"), [(0.352, -1.560), (0.392, -1.640), (0.440, -1.700), (0.490, -1.742)], 0.630, 0.748)
    cross = [(0.186, 0.803, -1.263), (0.130, 0.806, -1.255), (0.0, 0.806, -1.255), (-0.100, 0.801, -1.255), (-0.160, 0.785, -1.255), (-0.204, 0.763, -1.255)]
    plumbing(T("turbo=0;air=2"), [tuple(q + d * 0.012), (0.398, 0.695, -1.484), (0.343, 0.730, -1.410), (0.254, 0.783, -1.306), *cross], 0.0380, couplers=((0.0, 0.10), (0.86, 1.0)))
    # the turbo kit
    c = (0.310, 0.620, -1.240)
    foot = single(T, c, 0, [(0.372, 0.480, -1.335), (0.362, 0.440, -1.400)], (0.200, 0.590, -1.184))
    log = T(f"turbo={ANY};manifold=0")
    log.add("iron", rbox(0.052, 0.058, 0.560, 0.016, 3).move(0.200, 0.612, bay.ZC))
    for z in bay.PLUGS:
        log.add("iron", rbox(0.014, 0.052, 0.066, 0.005, 2).move(0.166, 0.625, z), rbox(0.030, 0.040, 0.050, 0.010, 3).move(0.180, 0.620, z))
        bolt(log, (0.173, 0.656, z + 0.027), "x", 0.005, "steel")
    ports = [(0.168, 0.630, z) for z in bay.PLUGS]
    header(T(f"turbo={ANY};manifold=1"), ports, foot, c[2] - 0.054)
    collector(T("turbo=0;manifold=1"), ports, (0.262, 0.440, -1.290), [(0.262, 0.400, -1.240), (0.250, 0.330, -1.120), (0.215, 0.290, -0.960)])
    outlets(T, c, [(0.312, 0.600, -1.070), (0.310, 0.545, -1.030), (0.295, 0.440, -1.010), (0.250, 0.320, -0.960)])
    inlet = [tuple(q), (0.392, 0.672, -1.478), (0.342, 0.648, -1.442), (0.314, 0.625, -1.422), (c[0], c[1], c[2] - MOUTH + 0.006)]
    fold(curve(inlet, 40), 0.046, "hose", T(f"turbo={ANY};air=0,1"))
    fold(curve(inlet, 40), 0.046, "polish", T(f"turbo={ANY};air=2"))
    clamp(T(f"turbo={ANY};air=0,1"), A(inlet[0]) + d * 0.010, d, 0.0466, "steel", 0.010)
    back = [(0.355, 0.235, -1.800), (0.356, 0.350, -1.800), (0.368, 0.470, -1.812), (0.383, 0.580, -1.815), (0.376, 0.665, -1.735), (0.365, 0.722, -1.640), (0.345, 0.750, -1.520), (0.310, 0.771, -1.405), (0.283, 0.785, -1.337), (0.246, 0.798, -1.287), *cross]
    # with the throttle at the front: up between the battery and the distributor
    front_ = [(-0.338, 0.746, -1.496), (-0.341, 0.740, -1.550), (-0.345, 0.716, -1.640), (-0.347, 0.665, -1.725), (-0.346, 0.585, -1.795), (-0.345, 0.450, -1.835), (-0.345, 0.235, -1.838)]
    for when, mat, r, rubber in ((f"turbo={ANY};ic=0", "trim", 0.0310, "hose"), (f"turbo={ANY};ic=1", "polish", 0.0320, "silicone"), (f"turbo={ANY};ic=2", "titan", 0.0350, "hose")):
        k = T(when)
        charge(k, (0.362, 0.440, -1.400), r, mat, rubber)
        k = T(when + ";intake=1")
        plumbing(k, front_, r + 0.002, mat, rubber, couplers=((0.0, 0.17),), n=70)
        if mat != "trim":
            w = A([-0.90, 0.42, 0.10])
            w /= np.linalg.norm(w)
            blowoff(k, A([-0.345, 0.722, -1.625]) + w * (r + 0.028), w)
        k = T(when + ";intake=0")
        plumbing(k, back, r, mat, rubber, couplers=((0.40, 0.50), (0.885, 1.0)), n=140)
        if mat != "trim":
            w = A([-0.90, 0.16, 0.10])
            blowoff(k, A([0.345, 0.750, -1.520]) + w / np.linalg.norm(w) * (r + 0.026), w)
    rails(T, bay.PLUGS, -0.205, 0.694, (-0.180, 0.650), (-0.270, 0.80, -0.91), -1.553)
    ports = [(-0.166, 0.634, z) for z in bay.PLUGS]
    k = T("intake=1")  # vacuum hoses that went to the side throttle
    for i, r in enumerate((
        [(-0.300, 0.7775, -1.018), (-0.290, 0.802, -1.050), (-0.284, 0.804, -1.100), (-0.294, 0.790, -1.150), (-0.306, 0.778, -1.170)],
        [(-0.232, 0.790, -1.030), (-0.226, 0.806, -1.070), (-0.236, 0.804, -1.140), (-0.268, 0.788, -1.200), (-0.300, 0.770, -1.215)],
        [(-0.300, 0.768, -1.330), (-0.262, 0.784, -1.345), (-0.246, 0.768, -1.390), (-0.262, 0.720, -1.440), (-0.300, 0.672, -1.500), (-0.340, 0.655, -1.560)],
        [(-0.300, 0.772, -1.300), (-0.250, 0.793, -1.318), (-0.206, 0.796, -1.360), (-0.202, 0.780, -1.450), (-0.222, 0.735, -1.545)])):
        lead(k, r, 0.0046 if i % 2 else 0.0052, "hose")
    # the two connectors' wires, to the throttle and an injector
    lead(k, [(-0.212, 0.785, -1.486), (-0.226, 0.798, -1.468), (-0.254, 0.792, -1.462), (-0.284, 0.768, -1.468), (-0.312, 0.758, -1.474)], 0.0055, "hose")
    lead(k, [(-0.250, 0.782, -1.500), (-0.262, 0.790, -1.484), (-0.262, 0.762, -1.462), (-0.236, 0.716, -1.468), (-0.206, 0.674, -1.476)], 0.0055, "hose")
    plenum(T("intake=1;engine=0,1"), -1.445, -1.125, -0.338, 0.750, ports, 0.046, cast="2800", booster=False)
    plenum(T("intake=1;engine=2"), -1.445, -1.125, -0.338, 0.750, ports, 0.050, booster=False)
    k = T("intake=0;engine=2")
    plenum(k, -1.470, -1.085, -0.336, 0.757, [(-0.166, 0.634, z) for z in bay.PLUGS], 0.049, throttle=False)
    spun(k, "polish", [(0.040, -0.030), (0.040, 0.034), (0.050, 0.034), (0.050, 0.042), (0.036, 0.042)], (-0.302, 0.742, -1.255), (0.92, -0.22, 0), 36)


def battery(m, c, lo, hi):
    return c[2] < -1.638 and c[0] < -0.36 and lo[1] > 0.5 and hi[2] < -1.59


def collector(k, ports, foot, course):
    """Header of an engine without a turbo: six tubes down into one."""
    f = A(foot)
    for i, (x, y, z) in enumerate(ports):
        k.add("iron", rbox(0.010, 0.052, 0.066, 0.004, 2).move(x, y, z))
        for dy in (-0.020, 0.020):
            bolt(k, (x + 0.006, y + dy, z + 0.026), "x", 0.0048, "steel")
        a, b = (i % 3 - 1) * 0.022, (-0.013 if i < 3 else 0.013)
        side = z - f[2]
        pts = [(x, y, z), (x + 0.040, y + 0.006, z), (x + 0.080 + 0.010 * (i % 2), y - 0.016, z - side * 0.10), (f[0] + 0.012 + 0.012 * (i % 2), y - 0.085, f[2] + side * 0.55), (f[0] + b, f[1] + 0.050, f[2] + a + side * 0.10), (f[0] + b, f[1], f[2] + a)]
        k.add("shield", split(tube(curve(pts, 40), 0.0190, 16), 50))
    k.add("shield", split(sweep(curve([tuple(f + A([0, 0.012, 0])), tuple(f + A([0, -0.030, 0.012])), *course], 40), circle(1.0, 24), (0, 0, 1), scale=np.interp(np.linspace(0, 1, 40), [0, 0.16, 1], [0.050, 0.032, 0.032])), 50))


def rails(T, zs, x, y, foot, back, nose=None):
    rail(T("fuel=1"), zs, x, y, foot, False, back, nose)
    rail(T("fuel=2"), zs, x, y + 0.002, foot, True, back, nose)


# ------------------------------------------------------------------ MK3
CAN = {"mk2": ((-0.432, 0.560, -1.735), 0.150), "mk3": ((0.430, 0.590, -1.140), 0.160), "mk4": ((-0.490, 0.690, -1.150), 0.112)}  # where, and how tall
LOW = -0.013  # the MK3's radiator was set lower than drawn


def housing3(k, bay):
    """The parts the 7M's own hoses end at."""
    q = Kit("q")
    bay.borrow(q, lambda j: bay.cooling(j, Kit("fan")), dy=LOW)
    k.add("cast", *[p for p in q.parts["cast"] if p.v[:, 2].min() + p.v[:, 2].max() > -3.60])


def mk3_car(T, bay, fan):
    T.sort(lambda k: bay.borrow(k, lambda q: bay.cooling(q, fan), dy=LOW), ("swap=0", lambda m, c, lo, hi: m == "cast" and c[2] > -1.80), ("swap=0;cooling=0", upper_hose), ("body", lambda m, c, lo, hi: hi[1] < 0.42 or pump_hose(m, c, lo, hi) or c[0] < -0.22 and c[2] > -1.915 and m in ("hard", "yellow", "decal") and hi[0] - lo[0] < 0.12), ("cooling=0", lambda *a: True))
    radiator(T("cooling=1"), 0.29, 0.580, -1.938, -0.105)
    solenoid(T("ecu=1,2"), (0.588, 0.712, -1.445))
    catch_can(T("engine=1,2"), *CAN["mk3"])
    strut_bar(T("suspension=1"), 0.562, 0.7395, -1.285, [(0, 0.8265, -1.280), (0.130, 0.8265, -1.280), (0.230, 0.820, -1.280), (0.300, 0.808, -1.281), (0.390, 0.797, -1.283), (0.450, 0.780, -1.285), (0.492, 0.7560, -1.285)])
    # two hoses from the canister end at factory parts
    loose = lambda m, c, lo, hi: m == "lead" and lo[0] > 0.20 and hi[0] < 0.54 and hi[1] > 0.76 and hi[2] < -0.99
    T.sort(bay.fittings, ("weight=0", battery), ("swap=0;turbo=0;manifold=0", loose))


def mk3(T, bay, fan):
    Z0, Z1, ZP = bay.Z0, bay.Z1, bay.ZP
    b = T()
    breather(T("engine=1,2"), *CAN["mk3"], [(0.415, 0.800, -1.125), (0.330, 0.800, -1.045), (0.200, 0.780, -1.020), (0.120, 0.756, -1.010)])
    upper = [(0.160, 0.664, -1.686), (0.115, 0.664, -1.706), (0.020, 0.655, -1.716), (-0.080, 0.650, -1.724), (-0.150, 0.655, -1.750), (-0.192, 0.660, -1.800), (-0.206, 0.655, -1.860), (-0.206, 0.628, -1.905)]
    coolant(T("cooling=1"), [(x, y + LOW, z) for x, y, z in upper], 0.0250)
    moulded = lambda m, c, lo, hi: hi[2] < -1.17 and abs(c[0]) < 0.14 and hi[1] > 0.70
    T.sort(bay.covers, ("cams=0;ecu=0,1", moulded), ("camcover", lambda m, c, lo, hi: m == "valve" and hi[2] - lo[2] > 0.5 and abs(c[0]) > 0.05))
    for when in ("cams=1,2", "cams=0;ecu=2"):  # what the moulded cover hides
        k = T(when)
        for s in (1, -1):
            for dx in (-0.018, 0.0, 0.018):
                k.add("wire", rbox(0.0045, 0.0030, 0.300, 0.001, 1).move(0.078 * s + dx, 0.7528, -1.350 if s > 0 else -1.300))
            for i in range(4):
                bolt(k, (0.131 * s, 0.693, -1.54 + 0.09 * i), r=0.0042, mat="cad")
        o = (-0.078, 0.751, -1.520)
        k.add("polish", turned([(0.034, 0.0), (0.031, 0.006), (0.026, 0.008)], o, "y", 36))
        k.add("anod", turned([(0, 0.026), (0.025, 0.026), (0.030, 0.023), (0.031, 0.008), (0.027, 0.006)], o, "y", 40))
        k.add("polish", turned([(0.012, 0.0262), (0.021, 0.0262)], o, "y", 36))
    front_end(T, Z0 - 0.036, 0.078, 0.686, 0.056, 0.575, bay.front, lambda m, c, lo, hi: lo[2] < Z0 - 0.005 and abs(c[0]) < 0.17 and lo[1] > 0.38 and (m in ("valve", "gloss", "decalfill", "decal") or m == "rubber" and hi[0] - lo[0] > 0.28 and hi[1] - lo[1] > 0.3 and lo[2] > Z0 - 0.03 or m in ("cad", "steel") and lo[2] < Z0 - 0.060 and c[1] > 0.55 and abs(abs(c[0]) - 0.14) < 0.012),
              ("intake=0", lambda m, c, lo, hi: m == "hose" and lo[0] < -0.33 and lo[1] > 0.60))
    # the alternator's wire, clear of the pipe to a throttle at the front
    lead(T("intake=1"), [(-0.250, 0.700, Z0 + 0.052), (-0.257, 0.706, Z0 + 0.062), (-0.263, 0.688, Z0 + 0.066), (-0.280, 0.640, Z0 + 0.062), (-0.300, 0.570, Z0 + 0.050)], 0.0062, "hose")
    zs = [-1.465 + 0.088 * i for i in range(6)]
    coils(T("ecu=2"), zs, 0.7275, 0.040)
    # what sits where in the intake
    d = A([-0.40, 0.16, 0.90])
    d /= np.linalg.norm(d)
    box = A([0.488, 0.572, -1.755])
    q = box + d * 0.158
    ahead = lambda c: float((c - box) @ d)
    side = lambda c: float(np.linalg.norm((c - box) - d * ahead(c)))
    pipes = lambda m, c, lo, hi: m in ("trim", "hose", "alu", "gloss", "decalfill", "rubber", "steel") and (c[0] > 0.17 or abs(c[2] - ZP) < 0.05 and hi[0] > -0.155 and c[1] > 0.77 and c[0] > -0.16)
    T.sort(bay.induction,
           ("air=0", lambda m, c, lo, hi: side(c) < 0.13 and ahead(c) < 0.050 and hi[0] - lo[0] < 0.25 and m in ("hard", "steel", "decalfill", "decal")),
           ("air=0,1", lambda m, c, lo, hi: side(c) < 0.09 and ahead(c) < 0.161 and hi[0] - lo[0] < 0.16),
           ("turbo=0;air=0,1", lambda m, c, lo, hi: side(c) < 0.09 and ahead(c) < 0.40 and lo[0] > 0.24 and hi[1] < 0.69 and c[0] < 0.46),
           ("ic=0;intake=0", pipes),
           ("fuel=0", lambda m, c, lo, hi: m == "tan" and c[1] < 0.69 or m == "cast" and hi[2] - lo[2] > 0.5 and hi[0] - lo[0] < 0.03),
           ("intake=0", lambda *a: True))
    shield = lambda m, c, lo, hi: 0.13 < c[0] < 0.24 and c[1] < 0.69 and (hi[2] - lo[2] > 0.45 or m == "iron" and hi[2] - lo[2] < 0.03 and c[1] > 0.67)
    keep = lambda m, c, lo, hi: m in ("iron", "red", "cad") and c[2] > -1.06 and c[0] < 0.10 or m in ("wire", "plastic", "yellow") or m in ("cast", "hose", "lead", "shield", "steel") and c[2] < -1.44 and hi[1] < 0.76 and c[0] < 0.23 and lo[2] < -1.50 or m == "hose" and hi[0] < 0.252 and lo[0] > 0.13
    T.sort(bay.forced, ("manifold=0", shield), ("body", keep),
           ("turbo=0", lambda m, c, lo, hi: hi[1] < 0.680 and m != "lead" and lo[0] > 0.23 and c[2] > -1.45),
           ("turbo=0;ic=0;intake=0", lambda *a: True))
    # filters
    cone(T("air=1"), box + d * 0.040, -d, 0.085, 0.112, 0.043)
    cone(T("air=2"), q - d * 0.006, -d + A([0, 0.10, 0]), 0.074, 0.195, 0.042)
    fence(T("air=2"), [(0.338, -1.655), (0.362, -1.735), (0.408, -1.800), (0.470, -1.835)], 0.500, 0.672)
    end = [(0.372, 0.622, -1.490), (0.338, 0.592, -1.440), (0.318, 0.566, -1.400)]
    fold(curve([tuple(q - d * 0.010), tuple(q + d * 0.040), *end], 50), 0.0380, "polish", T("turbo=0;air=2"))
    c = (0.335, 0.595, -1.320)
    foot = single(T, c, 0, [(0.396, 0.460, -1.420), (0.394, 0.430, -1.480)], (0.215, 0.570, -1.264))
    header(T(f"turbo={ANY};manifold=1"), [(0.146, 0.612, z) for z in zs], foot, c[2] - 0.054)
    b.add("iron", rbox(0.030, 0.070, 0.560, 0.008, 2).move(0.140, 0.600, -1.245))
    outlets(T, c, [(0.337, 0.575, -1.150), (0.336, 0.510, -1.115), (0.325, 0.410, -1.085), (0.290, 0.320, -1.020)])
    inlet = [tuple(q - d * 0.010), tuple(q + d * 0.022), (0.372, 0.602, -1.545), (0.341, 0.597, -1.510), (c[0], c[1], c[2] - MOUTH + 0.006)]
    fold(curve(inlet, 40), 0.046, "hose", T(f"turbo={ANY};air=0,1"))
    fold(curve(inlet, 40), 0.046, "polish", T(f"turbo={ANY};air=2"))
    for w in (f"turbo={ANY};air=0,1", f"turbo={ANY};air=2"):
        clamp(T(w), A(inlet[0]) + d * 0.014, d, 0.0466, "steel", 0.010)
    charge(T(f"turbo={ANY}"), (0.394, 0.430, -1.480), 0.0310, "polish", "silicone")
    # intercooler pipes over the engine, or up beside the battery to a throttle at the front
    up_ = [(0.618, 0.360, -1.800), (0.620, 0.480, -1.765), (0.616, 0.580, -1.735), (0.603, 0.640, -1.690), (0.568, 0.675, -1.620), (0.510, 0.707, -1.520), (0.440, 0.738, -1.400), (0.375, 0.756, -1.290), (0.320, 0.777, -1.205), (0.270, 0.792, -1.150), (0.215, 0.800, ZP), (0.100, 0.800, ZP), (0, 0.800, ZP), (-0.146, 0.800, ZP)]
    front_ = [(-0.285, 0.724, -1.502), (-0.293, 0.7235, -1.530), (-0.331, 0.712, -1.585), (-0.351, 0.683, -1.655), (-0.356, 0.620, -1.735), (-0.353, 0.520, -1.805), (-0.350, 0.400, -1.835), (-0.350, 0.235, -1.838)]
    for level, mat, r, rubber in ((1, "polish", 0.0325, "silicone"), (2, "titan", 0.0355, "hose")):
        k = T(f"ic={level};intake=0")
        plumbing(k, up_, r, mat, rubber, couplers=((0.28, 0.36), (0.60, 0.67), (0.93, 1.0)), n=150)
        w = A([-0.80, 0.22, -0.42])
        blowoff(k, A([0.478, 0.722, -1.465]) + w / np.linalg.norm(w) * (r + 0.026), w)
    for when, mat, r, rubber in (("ic=0,1;intake=1", "polish", 0.0350, "silicone"), ("ic=2;intake=1", "titan", 0.0365, "hose")):
        k = T(when)
        plumbing(k, front_, r, mat, rubber, couplers=((0.0, 0.17),), n=70)
        w = A([-0.80, 0.40, 0.45])
        blowoff(k, A([-0.354, 0.652, -1.698]) + w / np.linalg.norm(w) * (r + 0.026), w)
    rails(T, zs, -0.190, 0.681, (-0.172, 0.640), (-0.30, 0.80, -0.90))
    ports = [(-0.146, 0.605, z) for z in zs]
    plenum(T("intake=1;engine=0,1"), -1.455, -0.965, -0.285, 0.728, ports, 0.045, cast="3000")
    plenum(T("intake=1;engine=2"), -1.455, -0.965, -0.285, 0.728, ports, 0.046)


# ------------------------------------------------------------------ MK4
HOT = A([0.374, 0.458, -1.445])  # end of the hose under the 2JZ's single turbo


def relief(k, move, r):
    """The 2JZ's blow-off valve, on the cooled pipe just ahead of the throttle."""
    w = A([0.92, 0.38, 0.0])
    w /= np.linalg.norm(w)
    blowoff(k, A([-0.294, 0.719, -1.640]) + A(move) + w * (r + 0.029), w)


def neck(m, c, *_):
    """The 2JZ's water outlet, which stays when the radiator changes."""
    return m in ("cast", "cad", "gold") and c[0] > 0.10 and c[2] > -1.72


def housing4(k, bay):
    q = Kit("q")
    bay.cooling(q, Kit("fan"))
    for m, ps in q.parts.items():
        k.add(m, *[p for p in ps if neck(m, (p.v.min(0) + p.v.max(0)) / 2)])


def mk4_car(T, bay, fan):
    T.sort(lambda k: bay.cooling(k, fan), ("body", lambda m, c, lo, hi: neck(m, c) or hi[1] < 0.41), ("cooling=0", lambda *a: True))
    radiator(T("cooling=1"), 0.29, 0.574, -1.913, -0.150)
    solenoid(T("ecu=1,2"), (0.548, 0.744, -1.452))
    catch_can(T("engine=1,2"), *CAN["mk4"])
    strut_bar(T("suspension=1"), 0.580, 0.7670, -1.255, [(0, 0.8358, -1.262), (0.200, 0.8356, -1.262), (0.330, 0.833, -1.260), (0.430, 0.822, -1.257), (0.500, 0.7850, -1.255)])
    T.sort(bay.fittings, ("weight=0", battery))


def mk4(T, bay, fan):
    Z0, Z1 = bay.Z0, bay.Z1
    breather(T("engine=1,2"), *CAN["mk4"], [(-0.482, 0.826, -1.150), (-0.400, 0.834, -1.120), (-0.250, 0.827, -1.080), (-0.140, 0.798, -1.060), (-0.110, 0.779, -1.060)])
    coolant(T("cooling=1"), [(0.150, 0.671, -1.660), (0.085, 0.682, -1.690), (0.000, 0.688, -1.702), (-0.070, 0.690, -1.712), (-0.108, 0.692, -1.745), (-0.108, 0.684, -1.800), (-0.092, 0.660, -1.850), (-0.085, 0.622, -1.885)], 0.0245)
    centre = lambda m, c, lo, hi: abs(c[0]) < 0.075 and lo[2] > -1.475 and hi[1] > 0.783 and hi[0] < 0.076
    T.sort(bay.covers, ("cams=0", lambda m, c, lo, hi: m == "camgreen" and hi[2] < -1.45), ("ecu=0,1", centre),
           ("camcover", lambda m, c, lo, hi: m == "cast" and abs(c[0]) > 0.05 and lo[1] > 0.70 and (hi[2] - lo[2] > 0.5 or hi[1] < 0.79 and c[0] ** 2 > 0.01 and hi[2] - lo[2] < 0.02)))
    bay.front(T())
    # the head behind the front cover, and the open end of the centre one
    k = T("cams=1,2")
    k.add("under", rbox(0.300, 0.100, 0.006, 0.002, 1).move(0, 0.690, Z0 + 0.004))
    T("cams=1,2;ecu=0,1").add("camgreen", rbox(0.134, 0.044, 0.006, 0.010, 3).move(0, 0.774, -1.470))
    gears(k, 0.094, 0.698, Z0 - 0.036, 0.058, 0.50)
    zs = [-1.460 + 0.087 * i for i in range(6)]
    k = T("ecu=2")
    k.add("cast", rbox(0.090, 0.030, 0.560, 0.004, 2).move(0, 0.722, -1.242))
    coils(k, zs, 0.7450)
    T.sort(bay.air_box,
           ("air=0,1", lambda m, c, lo, hi: 0.39 < c[0] < 0.52 and 0.55 < c[1] < 0.67 and c[2] > -1.657 and m != "steel"),
           ("air=0", lambda m, c, lo, hi: c[2] < -1.645),
           ("turbo=0", lambda *a: True))
    T.sort(bay.turbos, ("manifold=0", lambda m, c, lo, hi: c[0] < 0.215 and hi[2] - lo[2] > 0.44 and hi[1] < 0.70), ("turbo=0", lambda *a: True))
    elbow = lambda m, c, lo, hi: lo[2] < -1.60 or m == "steel" and c[2] < -1.525
    T.sort(bay.induction, ("ic=0", elbow),
           ("fuel=0", lambda m, c, lo, hi: -0.21 < c[0] < -0.165 and hi[1] < 0.735 and lo[1] > 0.63),
           ("engine=0,1", lambda *a: True))
    m = A([0.452, 0.606, -1.655])
    way = A([0.12, 0.06, -0.99])
    cone(T("air=1"), m + way * 0.034, (0.12, 0.08, -0.99), 0.072, 0.122, 0.042)
    q = A([0.452, 0.606, -1.606])
    cone(T("air=2"), q, way, 0.080, 0.190, 0.042)
    fence(T("air=2"), [(0.360, -1.640), (0.370, -1.725), (0.402, -1.790), (0.455, -1.815)], 0.500, 0.694)
    duct = [(0.452, 0.606, -1.612), (0.453, 0.610, -1.560), (0.455, 0.630, -1.500), (0.454, 0.668, -1.435), (0.446, 0.712, -1.365), (0.432, 0.748, -1.300)]
    # the ribbed end of the factory duct belongs to the turbos; the first half turns to metal with the big filter
    c = (0.325, 0.600, -1.270)
    foot = single(T, c, 0, [(0.388, 0.466, -1.385), tuple(HOT)], (0.205, 0.575, -1.214))
    T().add("iron", rbox(0.030, 0.070, 0.560, 0.008, 2).move(0.146, 0.600, -1.242))
    header(T(f"turbo={ANY};manifold=1"), [(0.156, 0.608, z) for z in zs], foot, c[2] - 0.054)
    outlets(T, c, [(0.327, 0.580, -1.100), (0.330, 0.515, -1.062), (0.325, 0.410, -1.035), (0.290, 0.320, -0.980)])
    inlet = [tuple(q - way * 0.0), (0.450, 0.606, -1.570), (0.405, 0.604, -1.520), (0.345, 0.601, -1.465), (c[0], c[1], c[2] - MOUTH + 0.006)]
    fold(curve(inlet, 44), 0.046, "hose", T(f"turbo={ANY};air=0,1"))
    fold(curve(inlet, 44), 0.046, "polish", T(f"turbo={ANY};air=2"))
    fold(curve(duct[:3], 30), 0.0392, "polish", T("turbo=0;air=2"))
    for w in (f"turbo={ANY};air=0,1", f"turbo={ANY};air=2"):
        clamp(T(w), (0.4515, 0.606, -1.590), (0, 0, 1), 0.0466, "steel", 0.010)
    x, y = -0.284, 0.745
    for level, mat, r, rubber in ((0, "trim", 0.0320, "hose"), (1, "polish", 0.0325, "silicone"), (2, "titan", 0.0355, "hose")):
        k = T(f"turbo={ANY};ic={level}")
        charge(k, HOT, r, mat, rubber)
        if level:
            relief(k, (0, 0, 0), r)
            path = [(x, y, -1.518), (x - 0.002, y - 0.004, -1.570), (x - 0.010, y - 0.026, -1.640), (x - 0.020, y - 0.080, -1.700), (x - 0.026, 0.590, -1.738), (x - 0.028, 0.480, -1.758), (x - 0.028, 0.235, -1.770)]
            plumbing(T(f"ic={level}"), path, r + 0.003, mat, rubber, couplers=((0.0, 0.16), (0.52, 0.62)), n=90)
    rails(T, [-1.379 + 0.075 * i for i in range(6)], -0.198, 0.694, (-0.178, 0.650), (-0.30, 0.82, -0.90))
    plenum(T("engine=2"), -1.462, -0.955, x, y + 0.004, [(-0.150, 0.622, z) for z in zs], 0.050)


# ------------------------------------------------------------------ engine swaps
# For each car and engine: how far it moves from its place in its own car, its hose to the radiator, and the
# end of the catch can's hose.
SWAPS = {
    "mk2": {
        1: ((0.0, 0.0, 0.0),
            [(0.160, 0.651, -1.686), (0.115, 0.651, -1.706), (0.020, 0.650, -1.720), (-0.100, 0.652, -1.735), (-0.200, 0.660, -1.765), (-0.268, 0.672, -1.815), (-0.292, 0.662, -1.870), (-0.292, 0.640, -1.915)],
            [(-0.410, 0.740, -1.650), (-0.385, 0.745, -1.450), (-0.365, 0.800, -1.290), (-0.290, 0.832, -1.255), (-0.180, 0.810, -1.235), (-0.105, 0.756, -1.215)]),
        2: ((0.0, -0.015, -0.040),
            [(0.150, 0.659, -1.700), (0.085, 0.670, -1.728), (0.000, 0.676, -1.745), (-0.100, 0.677, -1.757), (-0.190, 0.680, -1.775), (-0.262, 0.680, -1.820), (-0.292, 0.664, -1.870), (-0.292, 0.640, -1.915)],
            [(-0.410, 0.740, -1.650), (-0.385, 0.745, -1.450), (-0.365, 0.806, -1.290), (-0.285, 0.838, -1.255), (-0.180, 0.815, -1.235), (-0.112, 0.766, -1.215)]),
    },
    "mk3": {
        2: ((0.0, -0.034, -0.030),
            [(0.150, 0.641, -1.690), (0.085, 0.652, -1.718), (0.000, 0.655, -1.735), (-0.080, 0.655, -1.747), (-0.150, 0.656, -1.770), (-0.192, 0.653, -1.812), (-0.206, 0.640, -1.862), (-0.206, 0.615, -1.905)],
            [(0.410, 0.796, -1.070), (0.310, 0.818, -0.995), (0.210, 0.806, -0.975), (0.125, 0.748, -0.985)]),
    },
}


def intake_2jz(T, move):
    """The 2JZ breathes through the 7M's air cleaner in the older cars: its own is wider than their corner."""
    import mk3_bay
    s = A(move)
    own = {}
    mk3(Bay(own), mk3_bay, None)
    for when in ("air=0", "air=0,1", "air=1", "air=2"):
        for m, ps in own[when].parts.items():
            T(when).add(m, *ps)
    d = A([-0.40, 0.16, 0.90])
    d /= np.linalg.norm(d)
    q = A([0.488, 0.572, -1.755]) + d * 0.158
    # factory turbos: past the strut tower into their ribbed hose
    duct = curve([tuple(q - d * 0.010), tuple(q + d * 0.025), (0.440, 0.612, -1.548), (0.446, 0.645, -1.495), (0.438, 0.695, -1.430), tuple(A([0.424, 0.752, -1.292]) + s)], 60)
    for when, mat in (("turbo=0;air=0,1", "trim"), ("turbo=0;air=2", "polish")):
        fold(duct, 0.0350, mat, T(when))
        clamp(T(when), duct[3], d, 0.0358, "steel", 0.010)
        clamp(T(when), duct[-4], duct[-3] - duct[-5], 0.0420, "steel", 0.010)
    c = A([0.325, 0.600, -1.270]) + s
    inlet = curve([tuple(q - d * 0.010), tuple(q + d * 0.022), (0.375, c[1] + 0.006, -1.555), (0.336, c[1] + 0.001, c[2] - MOUTH - 0.035), (c[0], c[1], c[2] - MOUTH + 0.006)], 44)
    for when, mat in ((f"turbo={ANY};air=0,1", "hose"), (f"turbo={ANY};air=2", "polish")):
        fold(inlet, 0.046, mat, T(when))
        clamp(T(when), q, d, 0.0466, "steel", 0.010)
    # boost pipe out to the corner, where the 7M's goes down
    down = [(0.528, 0.688, -1.640), (0.586, 0.654, -1.690), (0.612, 0.600, -1.732), (0.620, 0.480, -1.765), (0.618, 0.360, -1.800)]
    e = A([0.392, 0.734, -1.560]) + s
    path = curve([tuple(e), tuple(e + [0.060, -0.002, -0.006]), *down], 80)
    k = T("turbo=0")
    fold(path, 0.0360, "trim", k)
    fold(path[:12], 0.0385, "hose", k)
    for i in (1, 10):
        clamp(k, path[i], path[i + 1] - path[i - 1], 0.0392, "steel", 0.011)
    for level, mat, r, rubber in ((0, "trim", 0.0320, "hose"), (1, "polish", 0.0325, "silicone"), (2, "titan", 0.0350, "hose")):
        k = T(f"turbo={ANY};ic={level}")
        charge(k, HOT + s, r, mat, rubber)
        if level:
            relief(k, s, r)


def dress(name, nodes, bay, fan):
    """Everything under the hood of a car, with each engine that fits it."""
    swaps = SWAPS.get(name, {})
    globals()[name + "_car"](Bay(nodes), bay, fan)
    globals()[name](Bay(nodes, 0 if swaps else None), bay, fan)
    for level, (move, course, end) in swaps.items():
        donor = {1: "mk3", 2: "mk4"}[level]
        theirs = importlib.import_module(donor + "_bay")
        own = {}
        globals()[donor](Bay(own), theirs, None)
        {1: housing3, 2: housing4}[level](own.setdefault("body", Kit("body")), theirs)
        T = Bay(nodes, level)
        for when, kit in own.items():
            if when in ("cooling=1", "engine=1,2") or level == 2 and "air=" in when:
                continue
            for m, ps in kit.parts.items():
                for p in ps:
                    lo, hi = p.v.min(0), p.v.max(0)
                    if level == 2 and when == "turbo=0" and lo[2] < -1.50 and hi[0] > 0.410:
                        continue  # its own boost pipe
                    if level == 2 and when.startswith("turbo") and "ic=" in when:
                        continue
                    if level == 2 and when == "turbo=0" and m == "trim" and hi[0] > 0.48 and lo[2] < -1.40:
                        continue  # its own duct
                    T(when).add(m, p.move(*move))
        if level == 2:
            intake_2jz(T, move)
        coolant(T("cooling=1"), course, 0.0235)
        p = curve(course, 50)
        k = T("cooling=0")
        fold(p, 0.0235, "hose", k)
        for i in (2, 47):
            clamp(k, p[i], p[i + 1] - p[i - 1], 0.0242, "steel", 0.011)
        breather(T("engine=1,2"), *CAN[name], end)
