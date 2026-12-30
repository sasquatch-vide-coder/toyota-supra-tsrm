"""17x8 five-spoke alloy of the MK4 Turbo with a 45-series radial. Built facing +z, axle through the origin."""
import numpy as np
from scipy.interpolate import CubicSpline

from lib import *
import wheel
from exterior import _inset_loop
from mk4_exterior import emblem

R = 0.3215
SIDE = [(0.2270, 0.0960), (0.2310, 0.1010), (0.2338, 0.1062), (0.2356, 0.1098), (0.2374, 0.1112), (0.2392, 0.1108), (0.2480, 0.1168), (0.2580, 0.1198), (0.2690, 0.1208), (0.2706, 0.1219), (0.2726, 0.1204), (0.2850, 0.1176), (0.2960, 0.1130), (0.3060, 0.1068), (0.3120, 0.1020)]
CAP = 0.0845
EDGE = 0.2115
# half of one opening, x across and y out from the axle, seen square on
OPENING = [(0.0, 0.1060), (0.0170, 0.1080), (0.0330, 0.1145), (0.0475, 0.1255), (0.0585, 0.1395), (0.0650, 0.1550), (0.0655, 0.1665), (0.0600, 0.1750), (0.0480, 0.1810), (0.0325, 0.1848), (0.0160, 0.1868), (0.0, 0.1874)]
FACE = [(0.060, 0.1040), (0.080, 0.1036), (0.100, 0.1028), (0.125, 0.1008), (0.150, 0.0982), (0.172, 0.0960), (0.190, 0.0950), (0.2115, 0.0956)]
LIP = [(0.2115, 0.0956), (0.2121, 0.0966), (0.2150, 0.0971), (0.2192, 0.0977), (0.2205, 0.0988), (0.2213, 0.1012), (0.2236, 0.1024), (0.2246, 0.1056), (0.2264, 0.1080), (0.2290, 0.1092), (0.2314, 0.1092), (0.2334, 0.1078), (0.2340, 0.1050), (0.2325, 0.1000)]


def spin(q, d):
    c, s = math.cos(math.radians(d)), math.sin(math.radians(d))
    return q @ A([[c, s], [-s, c]])


def rim(k):
    half = A(OPENING)
    loop = np.vstack([half, (half * [-1, 1])[-2:0:-1]])
    n = len(loop)
    closed = np.vstack([loop, loop[:1]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))]
    hole = CubicSpline(s, closed, bc_type="periodic")(np.linspace(0, s[-1], 97))[:-1]
    # the first spoke points straight up
    holes = [spin(hole, 72 * i + 36) for i in range(5)]
    area = shapely.union_all([Polygon(h) for h in holes])
    r_, z_ = A(FACE).T
    base = CubicSpline(r_, z_, bc_type=((1, 0.0), (1, 0.04)))

    def height(q):
        """Spokes are domed: the face rolls down towards the openings."""
        r = np.hypot(q[:, 0], q[:, 1])
        d = np.clip(shapely.distance(area, shapely.points(q)), 0, None)
        w = np.interp(r, [0.095, 0.120, 0.165, 0.185, 0.195], [0.0175, 0.0270, 0.0280, 0.0250, 0.0235])
        u = np.clip(1 - d / w, 0, 0.985)
        return base(r) - np.interp(r, [0.095, 0.125, 0.170, 0.190], [0.018, 0.028, 0.030, 0.0300]) * (1 - np.sqrt(1 - u * u))

    class Face(Plane):
        def ev(self, ab, da=0, db=0):
            ab = A(ab, float).reshape(-1, 2)
            if da or db:
                h = A([2e-4 if da else 0, 2e-4 if db else 0])
                return np.column_stack([np.full(len(ab), float(bool(da))), np.full(len(ab), float(bool(db))), (height(ab + h) - height(ab - h)) / 4e-4])
            return np.column_stack([ab, height(ab)])

        def normal(self, ab):
            m = np.cross(self.ev(ab, 1), self.ev(ab, 0, 1))
            return m / np.linalg.norm(m, axis=1, keepdims=True)

    S = Face((0, 0, 0), (1, 0, 0), (0, 1, 0))
    rails = []
    for h in holes:
        for d, st in ((0.0010, 0.0030), (0.0024, 0.0032), (0.0045, 0.0036), (0.0075, 0.0042), (0.0115, 0.0050), (0.0165, 0.0058)):
            q = roundpoly([tuple(p) for p in A(Polygon(h).buffer(d, 16).exterior.coords)[:-1]], step=st)
            rails.append(q[np.hypot(*q.T) < EDGE - 0.002])
    outer = A(Point(0, 0).buffer(EDGE, 40).exterior.coords)[:-1]
    inner = A(Point(0, 0).buffer(CAP - 0.004, 24).exterior.coords)[:-1]
    k.add("alloy", panel(S, outer, holes + [inner], gap=0, r=0, depth=0, da=0.0065, db=0.0065, rails=rails))
    for h in holes:  # walls of the openings
        c, m = h.mean(0), len(h)
        v = np.vstack([np.column_stack([c + (h - c) * q, height(h) - d]) for d, q in ((0.0, 1.0), (0.010, 0.993), (0.020, 0.975))])
        f = [(i + j * m, (i + 1) % m + j * m, (i + 1) % m + (j + 1) * m, i + (j + 1) * m) for j in range(2) for i in range(m)]
        e = np.cross(v[f[0][1]] - v[f[0][0]], v[f[0][3]] - v[f[0][0]])
        k.add("alloy", split(Part(v, f if e[:2] @ (c - v[0, :2]) > 0 else [q[::-1] for q in f]), 60))
    k.add("alloy", split(lathe(LIP[::-1], 128), 40))
    k.add("alloy", split(lathe([(0.2060, -0.100), (0.1980, -0.085), (0.1930, -0.040), (0.1930, 0.030), (0.1960, 0.060)], 80), 40))
    # centre cap: a shallow dome in its own groove, with the maker's emblem
    dome = lambda r: 0.1118 - 0.0036 * (r / CAP) ** 2.2
    q = np.linspace(0, 1, 12)
    k.add("void", split(lathe([(CAP - 0.0008, 0.0955), (CAP + 0.0010, 0.0955)], 72), 40))
    k.add("alloy", split(lathe([(CAP + 0.0004, 0.0960), (CAP + 0.0006, 0.1034)], 72), 40))
    k.add("alloy", split(lathe([(a, dome(a)) for a in q * (CAP - 0.0022)] + [(CAP - 0.0014, dome(CAP) - 0.0002), (CAP - 0.0010, dome(CAP) - 0.0012), (CAP - 0.0010, 0.0955)][:3], 72), 40))

    class Cap(Face):
        def ev(self, ab, da=0, db=0):
            ab = A(ab, float).reshape(-1, 2)
            r = np.hypot(*ab.T) + 1e-9
            g = -0.0036 * 2.2 * (r / CAP) ** 1.2 / CAP / r
            if da or db:
                return np.column_stack([np.full(len(ab), float(bool(da))), np.full(len(ab), float(bool(db))), g * ab[:, 0 if da else 1]])
            return np.column_stack([ab, dome(r)])

    C = Cap((0, 0, 0), (1, 0, 0), (0, 1, 0))
    for o, hs in emblem(0.0560, 0.0381):
        k.add("machined", panel(C, o, hs, off=0.0011, gap=0, hole_gap=0, r=0.0004, depth=0.0011, da=0.05, db=0.05, segs=2))
    k.add("rubber", tube([(0.0, -0.1985, 0.066), (0.0, -0.1945, 0.082), (0.0, -0.1905, 0.0965)], 0.0040, 12))
    k.add("rubber", lathe([(0.0, 0.0), (0.0048, -0.0005), (0.0052, -0.0070)], 12).xf(rot((1, 0, 0), -14), (0.0, -0.1900, 0.0985)))
    # vented disc
    k.add("steel", split(lathe([(0.0, 0.042), (0.082, 0.042), (0.086, 0.016), (0.1160, 0.016), (0.1162, 0.0157), (0.1175, 0.0157), (0.1177, 0.016), (0.161, 0.016), (0.1625, 0.014), (0.1625, 0.006)], 80), 35))
    k.add("void", split(lathe([(0.1585, 0.0065), (0.1585, -0.0065)], 48), 35))
    k.add("steel", split(lathe([(0.1625, -0.006), (0.1625, -0.014)], 80), 35))


def caliper(k):
    """Fixed parts behind the wheel, shared by all four corners: a wide four-piston caliper."""
    a = np.radians(np.linspace(152, 208, 15))
    ring = np.vstack([np.column_stack([r * np.cos(b), r * np.sin(b)]) for r, b in ((0.170, a), (0.104, a[::-1]))])
    k.add("gloss", prism(roundpoly([(*p, 0.006) for p in ring], step=0.006), 0.071, 0.006, 3, lift=-0.030))
    for y in (-0.036, 0.036):
        k.add("steel", lathe([(0.0, 0.0430), (0.0048, 0.0428), (0.0062, 0.0410)], 16).move(-0.131, y, 0))
    k.add("under", split(lathe([(0.0, -0.024), (0.150, -0.024), (0.184, -0.040), (0.186, -0.070)], 40), 35))


def assemble(k, fixed):
    wheel.tire(k, R, SIDE, 0.3148, (("RADIAL  GT-R", 0.0140, 0.2555), ("P235/45ZR17", 0.0085, 0.2525)), 76, wide=1.16)
    rim(k)
    caliper(fixed)
