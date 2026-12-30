"""16x7 "sawblade" alloy of the 1989-on MK3 with a 225/50R16 radial. Built facing +z, axle through the origin."""
import numpy as np
from lib import *
import wheel
from wheel import lettering_flat

R = 0.3157
SIDE = [(0.2040, 0.0890), (0.2110, 0.0955), (0.2180, 0.1010), (0.2245, 0.1062), (0.2270, 0.1098), (0.2292, 0.1088), (0.2420, 0.1120), (0.2560, 0.1132), (0.2700, 0.1118), (0.2716, 0.1130), (0.2738, 0.1113), (0.2860, 0.1068), (0.2965, 0.1005), (0.3045, 0.0935)]


def rim(k):
    lip = [(0.2205, 0.0985), (0.2222, 0.1025), (0.2212, 0.1050), (0.2180, 0.1056), (0.2148, 0.1046), (0.2122, 0.1015), (0.2098, 0.0985), (0.2075, 0.0966), (0.2050, 0.0956)]
    k.add("machined", split(lathe(lip[::-1], 112), 40))
    k.add("alloy", split(lathe([(0.2000, -0.095), (0.1930, -0.080), (0.1860, -0.030), (0.1860, 0.020), (0.1945, 0.068), (0.2010, 0.0905)], 80), 40))
    # The face is one shallow dome, flat round the wheel nuts.
    z = lambda r: 0.0930 + 0.0030 * np.exp(-(((r - 0.115) / 0.050) ** 2)) - 0.0035 / (1 + np.exp((r - 0.072) / 0.006))
    dz = lambda r: (z(r + 1e-5) - z(r - 1e-5)) / 2e-5

    class Face(Plane):
        def ev(self, ab, da=0, db=0):
            ab = A(ab, float).reshape(-1, 2)
            r = np.hypot(ab[:, 0], ab[:, 1]) + 1e-9
            if da:
                return np.stack([np.ones(len(ab)), np.zeros(len(ab)), dz(r) * ab[:, 0] / r], -1)
            if db:
                return np.stack([np.zeros(len(ab)), np.ones(len(ab)), dz(r) * ab[:, 1] / r], -1)
            return np.stack([ab[:, 0], ab[:, 1], z(r)], -1)

        def normal(self, ab):
            n = np.cross(self.ev(ab, 1), self.ev(ab, 0, 1))
            return n / np.linalg.norm(n, axis=1, keepdims=True)

    S = Face((0, 0, 0), (1, 0, 0), (0, 1, 0))
    polar = lambda d, r: (r * math.sin(math.radians(d)), r * math.cos(math.radians(d)))
    # one tooth: blunt towards the hub on one side, drawn out to a point along the rim on the other
    pts = [(-13.5, 0.1840), (-8, 0.1862), (0, 0.1872), (8, 0.1872), (16.5, 0.1858), (18.2, 0.1828), (12.5, 0.1690), (6.5, 0.1555), (0.0, 0.1440), (-5.5, 0.1372), (-9.5, 0.1362), (-13.0, 0.1410), (-15.2, 0.1520), (-15.6, 0.1680)]
    from scipy.interpolate import CubicSpline

    p = A([polar(d, r) for d, r in pts])
    tip = 4
    p = np.vstack([p[tip:], p[:tip + 1]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    tooth = Polygon(CubicSpline(s, p)(np.linspace(0, s[-1], 90))[:-1]).buffer(-0.0006).buffer(0.0006, 6)
    spin = lambda q, d: q @ A([[math.cos(math.radians(d)), math.sin(math.radians(d))], [-math.sin(math.radians(d)), math.cos(math.radians(d))]])
    ring = lambda poly, st=0.004: roundpoly([tuple(q) for q in A(poly.exterior.coords)[:-1]], step=st)
    base = ring(tooth, 0.0035)
    teeth = [spin(base, 36 * i + 18) for i in range(10)]
    nut = [polar(72 * i, 0.05715) for i in range(5)]
    holes = [ring(Point(c).buffer(0.0180, 24), 0.004) for c in nut]
    k.add("machined", panel(S, ring(Point(0, 0).buffer(0.2052, 112), 0.006), teeth + holes, gap=0, r=0.0014, depth=0.0040, da=0.006, db=0.006, segs=3))

    def walls(o, depths, mat="alloy"):
        c, n, r0 = o.mean(0), len(o), np.hypot(*o.T)
        v = np.vstack([np.column_stack([c + (o - c) * q, z(r0) - d]) for d, q in depths])
        f = [(i + j * n, (i + 1) % n + j * n, (i + 1) % n + (j + 1) * n, i + (j + 1) * n) for j in range(len(depths) - 1) for i in range(n)]
        e = np.cross(v[f[0][1]] - v[f[0][0]], v[f[0][3]] - v[f[0][0]])
        k.add(mat, split(Part(v, f if e[:2] @ (c - v[0, :2]) > 0 else [q[::-1] for q in f]), 40))

    for i in range(10):
        walls(teeth[i], ((0.0036, 1.0), (0.014, 0.975), (0.030, 0.93)))
        # stiffening rib across each opening
        a = 36 * i + 18 - 1.0
        q0, q1 = polar(a - 4.0, 0.1395), polar(a + 3.5, 0.1880)
        k.add("alloy", split(sweep([(*q0, 0.0660), (*[(u + w) / 2 for u, w in zip(q0, q1)], 0.0690), (*q1, 0.0700)], rrect(0.0085, 0.022, 0.0030, 3), (0, 0, 1)), 40))
    for c, h in zip(nut, holes):
        walls(h, ((0.0036, 1.0), (0.020, 0.95), (0.026, 0.92)))
        k.add("alloy", split(lathe([(0.0, 0.0660), (0.0172, 0.0660)], 28), 35).move(*c))
        k.add("chrome", split(lathe([(0.0095, 0.0815), (0.0112, 0.0800), (0.0112, 0.0650)][::-1], 6).move(*c), 30))
        k.add("chrome", split(lathe([(0.0098, 0.0798), (0.0094, 0.0850), (0.0074, 0.0884), (0.0040, 0.0900), (0.0, 0.0904)], 24), 40).move(*c))
    # centre cap: a shallow disc with a parting line and the maker's name
    z0 = float(z(0.0))
    k.add("groove", split(lathe([(0.0300, z0 + 0.0003), (0.0318, z0 + 0.0003)], 56)))
    k.add("machined", split(lathe([(0.0, z0 + 0.0016), (0.0285, z0 + 0.0014), (0.0297, z0 + 0.0008), (0.0300, z0 - 0.001)][::-1], 56), 40))
    k.add("groove", lettering_flat("TOYOTA", 0.0088).move(0, -0.0044, z0 + 0.0019))
    k.add("rubber", tube([(0.0, 0.1855, 0.050), (0.0, 0.1800, 0.066), (0.0, 0.1765, 0.084)], 0.0040, 12).xf(rot((0, 0, 1), -8)))
    # vented disc behind the face
    k.add("steel", split(lathe([(0.0, 0.034), (0.076, 0.034), (0.078, 0.012), (0.150, 0.012), (0.151, 0.010), (0.151, -0.012)], 72), 35))


def caliper(k):
    """Fixed parts behind the wheel, shared by all four corners."""
    k.add("under", rbox(0.076, 0.150, 0.066, 0.012, 3).move(-0.124, 0.0, 0.002))
    k.add("under", split(lathe([(0.0, -0.022), (0.140, -0.022), (0.146, -0.032), (0.146, -0.062)], 40), 35))


def assemble(k, fixed):
    wheel.tire(k, R, SIDE, 0.3083, (("RADIAL  GT-R", 0.0140, 0.2475), ("P225/50VR16", 0.0085, 0.2445)), 72)
    rim(k)
    caliper(fixed)
