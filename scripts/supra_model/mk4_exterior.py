"""Exterior of the silver MK4: a 1993-96 US Turbo with the hoop wing of the site's artwork."""
import re

import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

from lib import *
from shapely.geometry import LineString
from shapely.validation import explain_validity
from surfaces import smoothstep
from mk4_surfaces import *
import shapely.affinity
from scipy import sparse
from scipy.sparse.linalg import spsolve
from exterior import swept_mirror, SY, TOPV, _inset_loop, ribbon
from interior import smoothline3

AXLE = 1.275


# ------------------------------------------------------------------ lines
def even(P, step=0.008, closed=False):
    """Resample a polyline to an even step."""
    P = A(P, float)
    if closed:
        P = np.vstack([P, P[:1]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    keep = np.r_[True, np.diff(s) > 1e-9]
    P, s = P[keep], s[keep]
    q = np.linspace(0, s[-1], max(3, int(round(s[-1] / step)) + 1))
    out = np.stack([np.interp(q, s, P[:, i]) for i in range(P.shape[1])], -1)
    return out[:-1] if closed else out


def ring(name, n=400):
    """A closed measured line as n even points, smooth where its ends meet."""
    P = CURVE[name] if isinstance(name, str) else A(name, float)
    if np.linalg.norm(P[0] - P[-1]) > 1e-6:
        P = np.vstack([P, P[:1]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    Q = CubicSpline(s, np.vstack([P[:-1], P[:1]]), bc_type="periodic")(np.linspace(0, s[-1], 1500))
    return even(Q[:-1], s[-1] / n, closed=True)


def near(P, q):
    return int(np.argmin(np.linalg.norm(P - A(q, float), axis=1)))


def part(L, p, q, via):
    """Stretch of the closed line L from the point nearest p to the one nearest q, the way that passes via."""
    i, j, n = near(L, p), near(L, q), len(L)
    up = L[np.arange(i, i + (j - i) % n + 1) % n]
    down = L[np.arange(i, i - (i - j) % n - 1, -1) % n]
    d = [np.linalg.norm(w - A(via, float), axis=1).min() for w in (up, down)]
    return up if d[0] <= d[1] else down


def clip(P, keep):
    return P[keep(P)]


def fillet(P, r):
    """Round every corner of an open 3D polyline whose points carry radius r (scalar or per point)."""
    P = A(P, float)
    r = np.broadcast_to(r, len(P))
    out = [P[:1]]
    for i in range(1, len(P) - 1):
        a, p, b = P[i - 1], P[i], P[i + 1]
        la, lb = np.linalg.norm(a - p), np.linalg.norm(b - p)
        d = min(r[i], 0.45 * la, 0.45 * lb)
        t = np.linspace(0, 1, 7)[:, None]
        out.append((1 - t) ** 2 * (p + (a - p) / la * d) + 2 * t * (1 - t) * p + t * t * (p + (b - p) / lb * d))
    return np.vstack(out + [P[-1:]])


LAMP = ring("lamp")
# edge of the tail lamp cover, fitted to its outline in three photographs
TAIL = ring(A([(0.1786, 0.8285, 2.1675), (0.1925, 0.8462, 2.1596), (0.2092, 0.8615, 2.1528), (0.2306, 0.8702, 2.1480), (0.2540, 0.8736, 2.1446), (0.2778, 0.8751, 2.1412), (0.3017, 0.8753, 2.1378), (0.3257, 0.8751, 2.1341), (0.3496, 0.8746, 2.1303), (0.3734, 0.8740, 2.1263), (0.3972, 0.8735, 2.1221), (0.4210, 0.8729, 2.1178), (0.4448, 0.8719, 2.1134), (0.4686, 0.8709, 2.1087), (0.4925, 0.8700, 2.1037), (0.5165, 0.8687, 2.0983), (0.5404, 0.8673, 2.0923), (0.5642, 0.8658, 2.0853), (0.5871, 0.8640, 2.0767), (0.6079, 0.8598, 2.0661), (0.6269, 0.8501, 2.0576), (0.6436, 0.8358, 2.0544), (0.6559, 0.8168, 2.0567), (0.6630, 0.7952, 2.0632), (0.6614, 0.7751, 2.0762), (0.6491, 0.7643, 2.0913), (0.6291, 0.7588, 2.0989), (0.6067, 0.7542, 2.1005), (0.5839, 0.7516, 2.1041), (0.5615, 0.7530, 2.1127), (0.5388, 0.7544, 2.1209), (0.5157, 0.7553, 2.1285), (0.4924, 0.7558, 2.1354), (0.4690, 0.7563, 2.1415), (0.4454, 0.7567, 2.1471), (0.4217, 0.7570, 2.1520), (0.3978, 0.7575, 2.1564), (0.3739, 0.7579, 2.1602), (0.3499, 0.7581, 2.1636), (0.3259, 0.7584, 2.1663), (0.3017, 0.7590, 2.1686), (0.2776, 0.7593, 2.1704), (0.2535, 0.7588, 2.1718), (0.2294, 0.7580, 2.1730), (0.2055, 0.7588, 2.1740), (0.1832, 0.7647, 2.1754), (0.1708, 0.7830, 2.1758), (0.1725, 0.8061, 2.1725)]))


def _tail_rim():
    """Edge of the paint round the lamp, and how far the cover sits below it (its inner end is sunk)."""
    T = cabin_surface()
    ab = T.on(TAIL)
    n = T.normal(ab)
    h = np.sum((T.ev(ab) - TAIL) * n, 1)
    h = np.tile(np.clip(h, 0, 0.010), 3)
    h = gaussian_filter1d(h, 8)[len(TAIL):2 * len(TAIL), None]
    return TAIL + n * h, -h


TAIL_RIM, TAIL_SINK = _tail_rim()


def round_arch(w, z0, table, n=300):
    """A measured wheel arch with its radius round the hub (by angle, 0 to the rear) made even, so it runs true to the tyre."""
    P = curve("arch" + w, 600)
    ang = lambda q: np.degrees(np.unwrap(np.arctan2(q[:, 1] - 0.318, q[:, 2] - z0)))
    a = ang(P)
    t = np.linspace(a[0], a[-1], n)
    o = np.argsort(a)
    x = gaussian_filter1d(np.interp(t, a[o], P[o, 0]), 14, mode="nearest")
    k = A(table, float)
    r = CubicSpline(k[:, 0], k[:, 1])(t)
    return np.stack([x, 0.318 + r * np.sin(np.radians(t)), z0 + r * np.cos(np.radians(t))], -1)


ARCH = {"F": round_arch("F", -AXLE, [(-10, 0.447), (2, 0.4000), (18, 0.3845), (36, 0.3785), (55, 0.3755), (85, 0.3735), (110, 0.3735), (138, 0.3755), (168, 0.3770), (192, 0.3930)]),
        "R": round_arch("R", AXLE, [(-4, 0.4170), (10, 0.3900), (28, 0.3745), (47, 0.3690), (70, 0.3675), (95, 0.3680), (120, 0.3685), (150, 0.3670), (180, 0.3660)])}
ARCH["F"] = np.vstack([ARCH["F"][:near(ARCH["F"], (0.874, 0.3450, -1.6500))], [[0.880, 0.330, -1.655], [0.880, 0.262, -1.668]]])
ARCH["R"] = np.vstack([[[0.866, 0.236, 0.880]], ARCH["R"], [[0.832, 0.283, 1.694]]])
HOOD = curve("hood", 300)
NOSE = curve("nose", 120)
SEAM_F = np.vstack([curve("bumpF", 120), [[0.8850, 0.5872, -1.6050], [0.8915, 0.5890, -1.5350]]])  # runs on into the wheel arch
HATCH = curve("hatchgap", 400)
BELT = A([[0.789, 0.8845, -0.4850], [0.7830, 0.8880, -0.4000], [0.7750, 0.8890, -0.3000], [0.7580, 0.8900, -0.0700], [0.7490, 0.8960, 0.3000], [0.7460, 0.9070, 0.6500], [0.7450, 0.9150, 0.8000], [0.7440, 0.9240, 0.9000]])
# the invisible join of quarter and roof, from the rear corner of the side glass to the hatch
PILLAR = A([[0.7490, 0.9265, 0.9170], [0.7400, 0.9470, 0.9620], [0.7360, 0.9580, 1.0300], [0.7185, 0.9820, 1.1500], [0.6900, 0.9940, 1.2800], [0.6720, 0.9900, 1.3450], [0.6570, 0.9850, 1.3850]])
# where the two panels end: held back from the shut line by the width of its gap
PILLAR_END = PILLAR[-1] + (PILLAR[-2] - PILLAR[-1]) * 0.0075 / np.linalg.norm(PILLAR[-2] - PILLAR[-1])
JOIN = np.vstack([PILLAR[:-1], PILLAR_END])
# the short edge between wing and roof pillar, from the top of the door's shut line to the windscreen
FOOT_F = A([[0.8020, 0.8705, -0.5180], [0.7840, 0.8820, -0.5190], [0.7600, 0.8910, -0.5340], [0.7470, 0.8960, -0.5460]])
SCREEN_SIDE = np.vstack([curve("wsA", 60), [[0.7440, 0.9120, -0.4850], [0.7500, 0.9000, -0.5350], [0.7500, 0.8890, -0.5980]]])


# ------------------------------------------------------------------ pressings
def lips(S):
    """Rolled wheel arch edges: the skin eases in to the measured line of the opening."""
    out = []
    for w in "FR":
        P = ARCH[w]
        ab = S.on(P)
        e = np.sum((S.ev(ab) - P) * S.normal(ab), 1)
        if np.median(np.abs(e)) < 0.030:
            # the height runs on between the points, or it would step from one to the next
            q = even(np.column_stack([P, gaussian_filter1d(np.clip(e, 0, 0.008), 12)]), 0.0005)
            out.append((cKDTree(q[:, :3]), gaussian_filter1d(q[:, 3], 20)))

    def f(p):
        q = np.abs(p) * [1, 0, 0] + p * [0, 1, 1]
        h = np.zeros(len(p))
        for tree, e in out:
            d, i = tree.query(q)
            h -= e[i] * smoothstep(0.060, 0.0, d)
        return h

    return f


def arch_rows(S, w):
    """Lines that follow a wheel arch a little way in from its edge, for the mesh to run along."""
    q = S.on(even(ARCH[w], 0.006))
    q = q[np.r_[True, np.linalg.norm(np.diff(q, axis=0), axis=1) > 1e-5]]
    g, out = LineString(q), []
    for d in (0.007, 0.012, 0.018, 0.025, 0.033, 0.042, 0.051, 0.060, 0.069, 0.078):
        for side in (d, -d):
            r = g.offset_curve(side)
            for l in getattr(r, "geoms", [r]):
                if l.length > 0.05:
                    out.append(A([l.interpolate(t).coords[0] for t in np.arange(0, l.length, 0.007)]))
    return out


def scoop_rows(S):
    """Lines along the edge of the channel at the foot of the door."""
    g, out = Polygon(CHANNEL), []
    for d in (-0.006, -0.002, 0.002, 0.006, 0.011, 0.017):
        q = even(tidy(g.buffer(-d)), 0.004, closed=True)
        q = q[(q[:, 0] > 0.36) & (q[:, 0] < 0.86)]
        out.append(S.find(q, SY, (0, S.lb), (0, S.mid)))
    return out


def bulge(p):
    """Raised centre of the bonnet between two soft shoulders."""
    x, z = np.abs(p[:, 0]), p[:, 2]
    u = (np.interp(z, [-2.05, -1.75, -1.35, -1.0, -0.8], [0.235, 0.300, 0.375, 0.420, 0.440]) - x) / 0.095
    return 0.0040 * u * np.exp(-0.5 * u * u) * smoothstep(-2.02, -1.70, z) * smoothstep(-0.70, -0.95, z) * (p[:, 1] > 0.6)


def loop2(pts, sigma=0.005, step=0.003):
    """Smooth closed outline through measured points in a plane."""
    return smoothline(pts, sigma, step, closed=True)


def spline(pts, step):
    """Even points along a curve through measured points in a plane."""
    p = A(pts, float)
    t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    return CubicSpline(t, p)(np.linspace(0, t[-1], int(t[-1] / step) + 1))


# openings of the nose in (x, y): the rim on the skin, and the hole at the bottom of the funnel behind it
DUCT_RIM = loop2([(0.7415, 0.458), (0.7370, 0.484), (0.7190, 0.5020), (0.6500, 0.5060), (0.5950, 0.5030), (0.5430, 0.4960), (0.5050, 0.4860), (0.4780, 0.4600), (0.4720, 0.4200), (0.4800, 0.3600), (0.5000, 0.3120), (0.5250, 0.3000), (0.5800, 0.3000), (0.6370, 0.3080), (0.6760, 0.3230), (0.7020, 0.3470), (0.7220, 0.3840), (0.7360, 0.4170)])
DUCT = loop2([(0.7225, 0.4600), (0.7215, 0.4860), (0.7100, 0.4960), (0.6500, 0.4985), (0.6040, 0.4950), (0.5945, 0.4720), (0.5870, 0.4470), (0.5820, 0.4090), (0.5790, 0.3720), (0.5820, 0.3530), (0.5920, 0.3360), (0.6030, 0.3310), (0.6340, 0.3340), (0.6600, 0.3430), (0.6790, 0.3570), (0.6910, 0.3720), (0.7030, 0.3970), (0.7140, 0.4280)], 0.004)
_both = lambda P: [(x, y) for x, y in P] + [(-x, y) for x, y in P[::-1]]
MOUTH_RIM = smoothline(_both([(0.300, 0.4545), (0.4300, 0.4530), (0.4530, 0.4430), (0.4590, 0.4200), (0.4570, 0.3850), (0.4500, 0.3550), (0.4390, 0.3340), (0.4230, 0.3170), (0.4000, 0.3090), (0.300, 0.3050), (0.0, 0.3035)][::-1]), 0.006, 0.004, closed=True)
MOUTH = smoothline(_both([(0.300, 0.4490), (0.4150, 0.4475), (0.4340, 0.4400), (0.4370, 0.4200), (0.4340, 0.3900), (0.4270, 0.3600), (0.4220, 0.3430), (0.4100, 0.3290), (0.3880, 0.3210), (0.3200, 0.3190), (0.0, 0.3190)][::-1]), 0.004, 0.004, closed=True)


def funnel(rim, hole, q, roll, least=None):
    """How far a point lies on the way from the rim (0) to the hole (1), easing in over the edge by roll.

    least: the slope fades out where the way from rim to hole gets shorter than least[1], and is gone at least[0].
    """
    a, b = Polygon(rim), Polygon(hole)
    pt = shapely.points(q)
    dr = np.where(shapely.contains(a, pt), shapely.distance(a.exterior, pt), 0)
    db = shapely.distance(b, pt)
    t = dr / (dr + db + 1e-6) * smoothstep(0, 0.010, dr)
    if least:
        t = t * smoothstep(*least, dr + db)
    return (np.sqrt(t * t + roll * roll) - roll) / (np.sqrt(1 + roll * roll) - roll)


def _bowl(rim, hole, step=0.0015):
    """Way from the rim (0) to the hole (1) as a stretched skin would take it, without folds: grid and its corner."""
    lo = rim.min(0) - 0.012
    n, m = np.ceil((rim.max(0) + 0.012 - lo) / step).astype(int)
    x, y = np.meshgrid(lo[0] + np.arange(n) * step, lo[1] + np.arange(m) * step, indexing="ij")
    deep = shapely.contains_xy(Polygon(hole).buffer(0.0055), x, y) & shapely.contains_xy(Polygon(rim).buffer(-0.004), x, y)  # level before the edge
    free = shapely.contains_xy(Polygon(rim), x, y) & ~deep
    t, idx = deep.astype(float), np.full((n, m), -1)
    idx[free] = np.arange(free.sum())
    i, j = np.where(free)
    me, rhs, rows, cols = idx[i, j], np.zeros(len(i)), [], []
    for u, v in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        k = idx[i + u, j + v]
        rows.append(me[k >= 0])
        cols.append(k[k >= 0])
        rhs += np.where(k < 0, t[i + u, j + v], 0)
    rows, cols = np.concatenate(rows), np.concatenate(cols)
    N = len(i)
    t[free] = spsolve((sparse.identity(N) * 4 - sparse.coo_matrix((np.ones(len(rows)), (rows, cols)), (N, N))).tocsc(), rhs)
    return gaussian_filter(t, 1.2), lo, step


BOWL = _bowl(DUCT_RIM, DUCT)


def bowl(q, roll):
    g, lo, step = BOWL
    t = np.clip(map_coordinates(g, ((q - lo) / step).T, order=3, mode="constant"), 0, 1)
    return (np.sqrt(t * t + roll * roll) - roll) / (np.sqrt(1 + roll * roll) - roll)


def sunk(p):
    """Depth of the turn signal pockets and of the grille mouth, straight back into the nose."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    h = np.zeros(len(p))
    i = (z < -1.80) & (x > 0.465) & (x < 0.745) & (y > 0.29) & (y < 0.51)
    q = np.stack([x, y], -1)[i]
    t = bowl(q, 0.12 + 0.90 * smoothstep(0.570, 0.500, q[:, 0]) * smoothstep(0.305, 0.345, q[:, 1]))
    h[i] = np.maximum(-1.950 - z[i], 0.024) * t
    i = (z < -1.95) & (x < 0.465) & (y > 0.30) & (y < 0.452)
    q = np.stack([x, y], -1)[i]
    h[i] = np.maximum(np.interp(q[:, 0], [0, 0.3, 0.44], [-2.105, -2.100, -2.060]) - z[i], 0.02) * funnel(MOUTH_RIM, MOUTH, q, 0.16, (0.006, 0.013))
    return h


def around(rim, hole):
    """Lines along the slope between rim and hole, for a mesh that follows it. Seen from ahead, right half."""
    out, keep = [], Polygon(hole).buffer(0.0055)
    for d in (-0.0012, 0.0008, 0.0026, 0.0046, 0.0068, 0.0092, 0.0120):
        g = Polygon(rim).buffer(-d)
        q = even(tidy(g), 0.0022, closed=True)
        out.append(q[~shapely.contains_xy(keep, q[:, 0], q[:, 1])])
    return out


# the channel along the foot of the door in (z, y), and the intake at its end, traced from a photograph
CHANNEL = np.vstack([[[-0.40, 0.470], [-0.10, 0.4720]], spline([(0.220, 0.4840), (0.418, 0.4965), (0.563, 0.5032), (0.640, 0.5042), (0.690, 0.5020), (0.730, 0.4957), (0.7666, 0.4790), (0.7852, 0.4570), (0.7899, 0.4300), (0.7850, 0.4030), (0.7706, 0.3765), (0.7454, 0.3500), (0.7093, 0.3270), (0.6658, 0.3150), (0.600, 0.3110), (0.480, 0.3120), (0.200, 0.3140)], 0.003), [[-0.40, 0.3180]]])
INTAKE = np.vstack([spline([(0.7110, 0.4740), (0.7360, 0.4765), (0.7620, 0.4675), (0.7790, 0.4505), (0.7848, 0.4300), (0.7800, 0.4075), (0.7680, 0.3905), (0.7530, 0.3785), (0.7370, 0.3722), (0.7200, 0.3725)], 0.0015), spline([(0.7165, 0.3760), (0.7190, 0.4000), (0.7197, 0.4250), (0.7170, 0.4480), (0.7095, 0.4690)], 0.0015)])
INTAKE = gauss(np.tile(INTAKE, (3, 1)), 0.0012)[len(INTAKE):2 * len(INTAKE)]


def _channel():
    """Depth of the channel on a 1 mm grid in (z, y)."""
    z, y = np.meshgrid(np.arange(-0.200, 0.860, 0.001), np.arange(0.250, 0.560, 0.001), indexing="ij")
    P, pt = Polygon(CHANNEL), shapely.points(z, y)
    d = np.where(shapely.contains(P, pt), shapely.distance(P.exterior, pt), 0)
    deep = 0.0125 * smoothstep(0.26, 0.68, z) + 0.042 * smoothstep(0.56, 0.740, z) + 1e-6  # only the tail of the door takes part
    up = smoothstep(0.330, 0.470, y)
    steep = up * np.interp(z, [0.0, 0.55, 0.72, 0.78], [0.22, 0.62, 1.5, 2.2]) + (1 - up) * np.interp(z, [0.0, 0.55, 0.72, 0.78], [0.25, 0.50, 1.1, 2.0])
    h = deep * (1 - np.exp(-d * gaussian_filter(steep, 12) / deep))
    near_, far = smoothstep(0.62, 0.73, z), smoothstep(0.62, 0.45, z)  # a firm edge at the intake that melts into the door
    return gaussian_filter(h, 2.5) * near_ + gaussian_filter(h, 7.0) * (1 - near_) * (1 - far) + gaussian_filter(h, 14.0) * far


DEPTH = _channel()


def scallop(p):
    """Channel along the foot of the door that ends in the intake ahead of the rear wheel."""
    at = np.stack([(p[:, 2] + 0.200) / 0.001, (p[:, 1] - 0.250) / 0.001])
    return map_coordinates(DEPTH, at, order=3, mode="constant") * (np.abs(p[:, 0]) > 0.7)


def ease(t, roll):
    """0 to 1 along a straight ramp whose start is rounded."""
    t = np.clip(t, 0, 1)
    return (np.sqrt(t * t + roll * roll) - roll) / (np.sqrt(1 + roll * roll) - roll)


def plate_well(p):
    """Recess for the number plate in the rear bumper."""
    x, y = np.abs(p[:, 0]), p[:, 1]
    d = ease((0.6905 - y) / 0.0050, 0.3) * ease((y - 0.4970) / 0.0150, 0.25) * smoothstep(0.425, 0.285, x)
    return 0.034 * d * (p[:, 2] > 2.0)


def pressed(F, S, T):
    lf, ls = lips(F), lips(S)
    q = part(TAIL_RIM, HATCH[int(np.argmin(np.linalg.norm(HATCH[:, None] - TAIL_RIM[None], axis=2).min(1)))], CURVE["hatchB"][0], (0.45, 0.757, 2.14))
    d = TAIL_SINK[[near(TAIL_RIM, p) for p in q]]
    lamp = pulled(S, (np.vstack([q, curve("hatchB", 60)[1:]]), 0.130), (np.hstack([q, d]), 0.016))
    tail = lambda p, n: np.where(p[:, 2:] > 1.85, lamp(p, n), 0.0)
    z = A([0, 0, 1.0])
    front = Warp(F, lambda p, n: n * (lf(p) + bulge(p))[:, None] + sunk(p)[:, None] * z)
    side = Warp(S, lambda p, n: n * (ls(p) - scallop(p))[:, None] - plate_well(p)[:, None] * z + tail(p, n))
    return front, side


# ------------------------------------------------------------------ body
def _run_on(P, reach):
    """Open parameter line P carried on straight past its end."""
    i = max(0, len(P) - 4)
    d = P[-1] - P[i]
    return np.vstack([P, P[-1] + d / (np.linalg.norm(d) + 1e-12) * reach])


def _corner(P, Q, reach=0.045):
    """Two lines that follow each other, both cut (or carried on) to where they cross."""
    for r in (0.0, reach):
        p, q = (P, Q) if not r else (_run_on(P, r), _run_on(Q[::-1], r)[::-1])
        lp, lq = LineString(p), LineString(q)
        x = lp.intersection(lq)
        hits = [g for g in getattr(x, "geoms", [x]) if g.geom_type == "Point"]
        if hits:
            c = min(hits, key=lambda g: lp.length - lp.project(g) + lq.project(g))
            sp, sq = (np.r_[0, np.cumsum(np.linalg.norm(np.diff(w, axis=0), axis=1))] for w in (p, q))
            u, v, c_ = lp.project(c), lq.project(c), A(c.coords)
            return np.vstack([p[sp < u - 5e-4], c_]), np.vstack([c_, q[sq > v + 5e-4]])
    return P, Q


def stitch(X, *lines, whole=False, step=0.007, over=0.03, edge=0.0045):
    """Panel outline on surface X from lines in space, each trimmed at its crossing with the next.

    whole: the lines run from the middle of the car out and back to it; the left half is added.
    edge: half the panel's gap and its rolled edge. Each corner is rounded until that much can be taken off it cleanly.
    """
    L = [X.on(even(l, step), over=over) for l in lines]
    i = 0 if getattr(X, "along", X.base.along if hasattr(X, "base") else "") == "a" else 1
    if whole:
        L[0][0, i] = L[-1][-1, i] = X.mid
    for j in range(len(L) if not whole else len(L) - 1):
        n = (j + 1) % len(L)
        L[j], L[n] = _corner(L[j], L[n])
    ab = np.vstack([l[:-1] if j < len(L) - 1 or not whole else l for j, l in enumerate(L)])
    corners = [[l[-1]] for l in (L[:-1] if whole else L)]
    if whole:
        ab, corners = X.whole(ab), [[c[0], X.other(A(c))[0]] for c in corners]
    r = np.full(len(corners), 0.0045)
    while True:
        q = dense(eased(X, ab, corners, r), step)
        cut = Polygon(_inset_loop(X, q, edge)[0])
        if cut.is_valid:
            break
        x = A(re.findall(r"[-+\d.e]+", explain_validity(cut).split("[")[1])[:2], float)
        d = [np.linalg.norm(X.ev(A(c)) - X.ev(x[None]), axis=1).min() for c in corners]
        j = int(np.argmin(d))
        if d[j] > 0.03 or r[j] > 0.016:
            break
        r[j] *= 1.2
    return level(X, q) if whole else q


def tidy(g):
    """Outline of the largest piece of a polygon."""
    g = max(getattr(g, "geoms", [g]), key=lambda q: q.area)
    return A(g.exterior.coords)[:-1]


def dense(ab, step):
    """Closed outline with no edge much longer than step."""
    out = []
    for p, q in zip(ab, np.roll(ab, -1, 0)):
        m = max(1, int(np.linalg.norm(q - p) / step / 1.4))
        out.append(p + (q - p) * np.arange(m)[:, None] / m)
    return np.vstack(out)


def rounded(ab, r=0.0045):
    """Ease the corners of an outline by r."""
    return tidy(Polygon(ab).buffer(0).buffer(-r).buffer(2 * r).buffer(-r))


def eased(X, ab, corners, radii):
    """Ease the corners of an outline on X, each group of corners by its own radius in metres."""
    ab = rounded(ab)
    for group, r in zip(corners, radii):
        for c in group:
            _, m = np.linalg.qr(np.stack([X.ev(c[None], 1, 0)[0], X.ev(c[None], 0, 1)[0]], -1))  # parameters to metres round c
            g, spot = Polygon((ab - c) @ m.T).buffer(0), shapely.Point(0, 0).buffer(0.030)
            g = g.difference(spot).union(g.buffer(-r).buffer(2 * r).buffer(-r).intersection(spot).buffer(1e-7))
            ab = tidy(g) @ np.linalg.inv(m).T + c
    return ab


def shrink(S, ab, d):
    """The outline moved in by d, without the knots a tight corner leaves."""
    return tidy(Polygon(_inset_loop(S, ab, d)[0]).buffer(0))


def seam_at(S, *lines, reach=0.0025):
    """Panel seam weight: 0 where the boundary runs along one of these lines in space."""
    trees = [cKDTree(even(l, 0.002)) for l in lines]
    return lambda ab: (np.min([t.query(S.ev(ab) * [0, 1, 1] + np.abs(S.ev(ab)) * [1, 0, 0])[0] for t in trees], 0) > reach).astype(float)


def level(X, ab):
    """Take the kink out of a symmetric loop where it crosses the middle of the car."""
    n, x = len(ab), np.abs(X.ev(ab)[:, 0])
    sig = 0.050 * smoothstep(0.17, 0.0, x)
    if not (x < 1e-4).any():
        return ab
    return gauss(np.vstack([ab, ab, ab]), np.tile(sig, 3))[n:2 * n]


def weld(part, line, S, reach=0.08):
    """Bend a panel's edge halfway to the neighbour surface S along a shared line, so the join disappears."""
    q = A([-1, 1, 1.0])
    side = np.where(part.v[:, :1] < 0, q, 1.0)
    v, n = part.v * side, part.n * side
    d = cKDTree(even(line, 0.003)).query(v)[0]
    i = np.where(d < reach)[0]
    w = (0.5 * smoothstep(reach, 0.0, d[i]) * smoothstep(0.915, 0.965, v[i, 2]))[:, None]  # not below the side glass
    ab = S.on(v[i])
    p, m = S.ev(ab), S.normal(ab)
    m = np.where(np.sum(m * n[i], 1, keepdims=True) < 0, -m, m)
    near_ = smoothstep(0.011, 0.005, np.linalg.norm(p - v[i], axis=1))[:, None]  # not the flanges
    v[i] += (p - v[i]) * w * near_
    r = n[i] * (1 - w * near_) + m * w * near_
    n[i] = r / np.linalg.norm(r, axis=1, keepdims=True)
    return Part(v * side, part.f, n * side, part.uv)


def pulled(X, *pulls):
    """Shift field that brings surface X onto lines in space, fading out over each line's reach.

    pulls: (line, reach), or lines with a fourth column for a shift of that height instead.
    """
    J = []
    for line, reach in pulls:
        q = even(line, 0.003)
        ab = X.on(q[:, :3], over=0.06)
        foot, n = X.ev(ab), X.normal(ab)
        J.append((foot, cKDTree(foot), np.sum((q - foot) * n, 1) if q.shape[1] == 3 else q[:, 3], reach))

    def move(p, n):
        out = np.zeros(len(p))
        w = p * [0, 1, 1] + np.abs(p) * [1, 0, 0]
        for foot, tree, h, reach in J:
            d = tree.query(w)[0]
            m = np.where(d < reach)[0]
            for m in np.array_split(m, len(m) // 4000 + 1):  # averaged along the line, wider with distance
                e = ((w[m, None] - foot[None]) ** 2).sum(-1) - d[m, None] ** 2
                c = np.exp(-e / (2 * (0.004 + 0.40 * d[m, None]) ** 2))
                out[m] += (c @ h) / c.sum(1) * smoothstep(1.0, 0.0, d[m] / reach)
        return n * out[:, None]

    return move


def shut(S, outline, holes=(), gap=0.0022, r=0.0013, **kw):
    """A painted panel with the narrow gap and tight edge of the real car: 4.8 mm across from skin to skin."""
    return panel(S, outline, holes, gap=gap, r=r, **kw)


def body_panels(k, F, S, T, Fw, Sw):
    paint = lambda *p, **q: k.add("paint", *p, **q)
    # ---- bonnet
    hood = stitch(F, NOSE[::-1], part(LAMP, NOSE[0], HOOD[-1], (0.45, 0.715, -1.90)), HOOD[::-1], curve("wsBase", 200), whole=True)
    paint(shut(Fw, hood, da=0.020, db=0.020))
    # ---- wings
    cut = near(ARCH["F"], SEAM_F[-1])
    foot = A([[0.8610, 0.2640, -0.8440], [0.8560, 0.2610, -0.6800], [0.8510, 0.2590, -0.5000]])
    wing = stitch(F, HOOD, part(LAMP, HOOD[-1], SEAM_F[0], (0.72, 0.64, -1.86)), SEAM_F, ARCH["F"][:cut + 12][::-1], foot, curve("doorF", 300)[::-1], FOOT_F, SCREEN_SIDE[-14:])
    paint(shut(Fw, wing, da=0.018, db=0.012, rails=arch_rows(F, "F")), mirror=True)
    # ---- front bumper
    lip = curve("lipF", 200)
    bump = stitch(F, NOSE[::-1], part(LAMP, NOSE[0], SEAM_F[0], (0.45, 0.565, -2.12)), SEAM_F, ARCH["F"][max(0, cut - 12):], lip, whole=True, edge=0.0052)
    ducts = F.on(at_xy(F, even(DUCT, 0.003, closed=True)))
    mouth = F.whole(F.on(at_xy(F, half_of(MOUTH))))
    grow = lambda P, d=0.008: A(Polygon(P).buffer(d).exterior.coords)[:-1]
    pocket = F.on(at_xy(F, even(grow(DUCT_RIM), 0.006, closed=True)))
    cheek = F.on(at_xy(F, even(A([(0.4000, 0.3000), (0.4650, 0.3000), (0.4650, 0.4550), (0.4000, 0.4550)]), 0.006, closed=True)))
    paint(shut(Fw, bump, [mouth, ducts, Fw.other(ducts)], da=0.012, db=0.012, hole_gap=0, hole_r=0.0045, hole_depth=0.022,
                rails=[F.on(at_xy(F, q)) for q in around(DUCT_RIM, DUCT)] + [F.other(F.on(at_xy(F, q))) for q in around(DUCT_RIM, DUCT)]
                + [X(F.on(at_xy(F, q[q[:, 0] >= 0]))) for q in around(MOUTH_RIM, MOUTH) for X in (lambda ab: ab, F.other)],
                fine=[(pocket, 0.0035), (F.other(pocket), 0.0035), (F.whole(F.on(at_xy(F, half_of(grow(MOUTH_RIM))))), (0.0030, 0.0080)), (cheek, (0.0035, 0.0018)), (F.other(cheek), (0.0035, 0.0018))]))
    # ---- doors
    channel = even(A([(0.480, 0.300), (0.735, 0.300), (0.735, 0.515), (0.480, 0.515)]), 0.01, closed=True)
    # its rear edge runs round into the sill
    doorR = curve("doorR", 300)
    doorR = doorR[doorR[:, 2] > 0.5930]
    run = A([doorR[-1], [0.8840, 0.3290, 0.5600], [0.8840, 0.3218, 0.5250], [0.8800, 0.3187, 0.4900], [0.8700, 0.3165, 0.4400], [0.8640, 0.3155, 0.3600], [0.860, 0.3150, 0.2000], [0.860, 0.3120, -0.2000], [0.8590, 0.3090, -0.5600]])
    run = even(np.vstack([doorR, run[1:]]), 0.002)
    run = gauss(run, np.where(run[:, 1] < 0.45, 0.016, 0.002))
    turn = near(run, (0.8840, 0.3300, 0.5650))
    doorR, sill = run[:turn + 1], run[turn:]
    paint(shut(Sw, stitch(S, curve("doorF", 300)[::-1], BELT[:-1], doorR, sill), da=0.016, db=0.010, fine=[(S.find(channel, SY, (0, S.lb), (0, S.mid)), 0.0045)], rails=scoop_rows(S)), mirror=True)
    # ---- quarters up to the hatch, with the filler flap on the right
    qseam, gapR = curve("qseam", 80), curve("bumpR", 200)
    tip = TAIL[near(TAIL, (0.658, 0.788, 2.066))]
    hatch = HATCH[(HATCH[:, 2] > 1.3795) & (HATCH[:, 1] < 1.0)]
    hatch = np.vstack([PILLAR_END, hatch[np.argsort(hatch[:, 2])]])
    corner = hatch[int(np.argmin(np.linalg.norm(hatch[:, None] - TAIL[None], axis=2).min(1)))]
    arch = ARCH["R"]
    low = np.linspace(arch[-1], gapR[-1], 40)[::-1]
    quarter = stitch(S, doorR[doorR[:, 1] > 0.50][::-1], np.vstack([BELT[-4:], JOIN]), hatch, part(TAIL, corner, tip, (0.645, 0.82, 2.052)), gapR, low, arch[(arch[:, 2] > 1.1) | (arch[:, 1] > 0.50)][::-1], qseam[::-1])
    fuel = S.find(roundpoly([(1.8180, 0.7990, 0.030), (1.6320, 0.8010, 0.030), (1.6180, 0.6680, 0.030), (1.8020, 0.6650, 0.030)], step=0.006), SY, (0, S.lb), (0, S.mid))
    share = S.ev(S.on(even(JOIN, 0.004)))
    kw = dict(da=0.016, db=0.010, seam=seam_at(S, share, reach=0.0036), lap=True, rails=arch_rows(S, "R"))
    paint(weld(shut(Sw, quarter, [fuel], **kw), share, T), weld(shut(Sw, quarter, **kw), share, T).mirror())
    paint(shut(Sw, fuel, depth=0.010, da=0.02, db=0.02))
    k.add("rubber", panel(S, shrink(S, fuel, -0.010), off=-0.011, gap=0, r=0, depth=0, da=0.03, db=0.03))
    # ---- sill: the piece ahead of the rear wheel and the long strip under the door
    base = A([[0.878, 0.2380, 0.9200], [0.860, 0.2385, 0.7000], [0.857, 0.2390, 0.5110]])
    rise = A([[0.857, 0.2300, 0.5110], [0.8840, 0.3260, 0.5110]])
    rocker = stitch(S, arch[(arch[:, 2] < 1.1) & (arch[:, 1] < 0.60)][::-1], base, rise, np.vstack([sill[sill[:, 2] > 0.490][:0:-1], doorR[doorR[:, 1] < 0.60][::-1]]), qseam)
    intake = intake_side(S)
    paint(shut(Sw, rocker, [intake], da=0.005, db=0.005, fine=[(tidy(Polygon(intake).buffer(0.016)), 0.0022)], hole_gap=0, hole_r=0.0045, hole_depth=0.020), mirror=True)
    low = sill[(sill[:, 2] < 0.5400) & (sill[:, 2] > -0.5500)] - [0, 0.0006, 0]
    front = clip(curve("doorF", 300), lambda p: p[:, 1] < 0.325)  # its front end follows the edge of the wing
    strip = stitch(S, low, front, A([[0.850, 0.2560, -0.5150], [0.853, 0.2460, 0.0], [0.857, 0.2390, 0.5110]]), rise)
    paint(shut(S, strip, off=0.0030, r=0.0030, da=0.03, db=0.010), mirror=True)
    # ---- rear bumper
    edge = A([gapR[-1], [0.700, 0.2900, 2.070], [0.650, 0.2930, 2.125], [0.580, 0.2960, 2.170], [0.500, 0.2980, 2.196], [0.400, 0.3000, 2.210], [0.200, 0.3010, 2.220], [0, 0.3015, 2.222]])
    rearb = stitch(S, curve("hatchB", 60)[::-1], part(TAIL, CURVE["hatchB"][0], tip, (0.45, 0.757, 2.14)), gapR, edge, whole=True, over=0.06, edge=0.0052)
    rim = S.on(at_ring(TAIL_RIM, 0.020), over=0.06)

    def box(x, y0, y1):
        ab = S.find(half_of(A([(-x, y0), (x, y0), (x, y1), (-x, y1)])), (0, 1), (0, S.lb), (S.la * 0.40, S.mid))
        return S.whole(ab)

    def level_line(y):
        q = np.linspace(-0.43, 0.43, 345)
        ab = S.find(np.stack([np.abs(q), 0 * q + y], -1), (0, 1), (0, S.lb), (S.la * 0.40, S.mid))
        return np.where((q < 0)[:, None], S.other(ab), ab)

    paint(shut(Sw, rearb, da=0.012, db=0.010, fine=[(rim, 0.0045), (S.other(rim), 0.0045), (box(0.430, 0.490, 0.700), 0.0100)],
                rails=[level_line(y) for y in np.r_[np.linspace(0.6960, 0.6800, 21), np.linspace(0.5140, 0.4940, 21)]]))
    glass = roof_and_glass(k, F, S, Sw, T, hatch, corner, share)
    glass["cuts"].update(hood=hood, fuel=fuel)
    return glass


def hatch_skin(T, Sw):
    """The hatch, brought flush with the quarter, the lamp and the bumper along its edge."""
    H = HATCH[(HATCH[:, 2] > 1.40) & (HATCH[:, 1] < 1.0)]
    H = H[np.argsort(H[:, 2])]
    i = int(np.argmin(np.linalg.norm(H[:, None] - TAIL_RIM[None], axis=2).min(1)))
    H = even(H[:i + 1], 0.004)
    foot = curve("hatchB", 60)
    skin_ = lambda P: Sw.ev(Sw.on(P))
    lamp = part(TAIL_RIM, H[-1], foot[0], (0.40, 0.866, 2.10))
    return Warp(T, pulled(T, (np.vstack([skin_(H)[:-3], lamp, skin_(foot)[1:]]), 0.070)))


def roof_and_glass(k, F, S, Sw, T, hatch, corner, share):
    paint = lambda *p, **q: k.add("paint", *p, **q)
    # ---- outline of the side glass, and of the windscreen
    top = clip(curve("dlo", 400), lambda p: p[:, 1] > 0.945)
    top = np.vstack([[[0.7870, 0.8870, -0.4720]], top])
    dlo = np.vstack([top[(top[:, 1] > 1.0) | (top[:, 2] < 0.5)], fillet(A([[0.7205, 0.9730, 0.9820], [0.7390, 0.9460, 0.9500], [0.7500, 0.9245, 0.9130], BELT[-2]]), [0, 0.034, 0.024, 0]), BELT[::-1][2:-1]])
    dlo = even(dlo, 0.004)
    dlo = gauss(dlo, np.r_[0.0, np.full(len(dlo) - 2, 0.006), 0.0])
    head = clip(curve("wsTop", 200)[::-1], lambda p: p[:, 0] < 0.470)
    side = clip(SCREEN_SIDE, lambda p: p[:, 1] < 1.150)
    crown = np.vstack([head, fillet(A([head[-1], [0.5720, 1.1830, -0.0060], side[0]]), [0, 0.050, 0])[1:-1], side])
    crown = gauss(even(crown, 0.004), 0.006)
    # ---- roof with both pillars
    past = near(dlo, PILLAR[0])
    lid = clip(HATCH, lambda p: (p[:, 1] >= 0.980) & (p[:, 2] < 1.3790))
    foot = A([FOOT_F[0], [0.7930, 0.8790, -0.4950], dlo[0]])
    roof = stitch(T, crown, FOOT_F[::-1], foot, dlo[:past + 1], np.vstack([JOIN[:-1], JOIN[-1] * 0.3 + PILLAR[-1] * 0.7]) - A([0, 0.0014, 0]), lid, whole=True)  # laps over the quarter by a hair
    paint(weld(shut(T, roof, da=0.022, db=0.014, seam=seam_at(T, share, reach=0.0046), lap=True), share, S))
    # ---- windscreen
    base = even(A([[0.7500, 0.8890, -0.5980], [0.700, 0.8930, -0.6180], [0.600, 0.8960, -0.6450], [0.400, 0.8980, -0.6700], [0.200, 0.8990, -0.6820], [0, 0.8995, -0.6860]]), 0.012)
    whole = stitch(T, crown, base, whole=True)
    screen = shrink(T, whole, 0.030)
    k.add("trim", panel(T, whole, [screen], off=-0.0014, gap=0.003, hole_gap=0, r=0.0025, depth=0.006, db=0.02, da=0.03))
    k.add("windshield", panel(T, shrink(T, whole, 0.018), off=-0.006, gap=0, r=0, depth=0, da=0.05, db=0.05))
    k.add("trim", panel(T, shrink(T, whole, -0.006), [shrink(T, whole, 0.033)], off=-0.0150, gap=0, hole_gap=0, r=0, depth=0, da=0.05, db=0.04))
    # ---- side glass: black frame round both panes, with the shut line of the door between them
    rail = T.on(dlo)
    q = T.ev(rail)
    bar = lambda y, d: np.interp(y, [0.905, 1.190], [0.6480, 0.6030]) + d  # shut line of the door glass
    grid2 = lambda P: T.find(P, SY, (0, T.mid))
    line2 = even(q[:, [2, 1]], 0.004, closed=True)
    poly = Polygon(line2).buffer(0)
    inner = poly.buffer(-0.0140, join_style=1).intersection(shapely.affinity.translate(poly, 0, -0.0095).buffer(-0.0140, join_style=1))
    cutb = lambda d0, d1: Polygon([(bar(0.80, d0), 0.80), (bar(1.30, d0), 1.30), (bar(1.30, d1), 1.30), (bar(0.80, d1), 0.80)])
    soft = lambda g, r: g.buffer(-r).buffer(r)
    panes = inner.difference(cutb(-0.0170, 0.0290))
    panes = sorted((g for g in getattr(panes, "geoms", [panes]) if g.area > 1e-3), key=lambda g: g.centroid.x)
    door, quarter = (even(A(soft(g, r).exterior.coords)[:-1], 0.008, closed=True) for g, r in zip(panes, (0.006, 0.010)))
    dg, qg = grid2(door), grid2(quarter)
    # two frames, door and body
    halves = poly.difference(cutb(-0.0016, 0.0016))
    halves = sorted((g for g in getattr(halves, "geoms", [halves]) if g.area > 1e-3), key=lambda g: g.centroid.x)
    k.add("trim", panel(T, grid2(even(A(halves[1].exterior.coords)[:-1], 0.008, closed=True)), [qg], off=-0.0016, gap=0.002, hole_gap=0, r=0.0030, depth=0.012, da=0.03, db=0.02), mirror=True)
    # the door's glass has no frame of its own: the surround stays on the body, only its lower rail is the door's
    z_ = np.linspace(-0.470, 0.80, 50)
    sill_ = Polygon(np.vstack([np.column_stack([z_, np.interp(z_, BELT[:, 2], BELT[:, 1]) + 0.0215]), [(0.80, 0.80), (-0.60, 0.80), (-0.60, 0.906), (-0.4705, 0.906)]]))
    ring_ = halves[0].difference(Polygon(door))
    for g in (ring_.difference(sill_), ring_.intersection(sill_)):
        g = max(getattr(g, "geoms", [g]), key=lambda q: q.area)
        k.add("trim", panel(T, grid2(even(A(g.exterior.coords)[:-1], 0.007, closed=True)), off=-0.0016, gap=0.0012, r=0.0026, depth=0.012, da=0.03, db=0.02), mirror=True)
    for hole, off in ((dg, -0.0095), (qg, -0.0065)):
        k.add("glass", panel(T, shrink(T, hole, -0.009), off=off, gap=0, r=0, depth=0, da=0.05, db=0.04), mirror=True)
    # weather strip along the belt
    belt = even(BELT + A([0, 0.0015, 0]), 0.004)
    for w in (belt[belt[:, 2] < 0.6560], np.vstack([belt[belt[:, 2] > 0.6600], [[0.7488, 0.9310, 0.9190], [0.7440, 0.9400, 0.9370]]])):  # the door's, and the quarter's up round its corner
        w = S.on(even(w, 0.02))
        k.add("rubber", sweep(S.ev(w) + S.normal(w) * 0.0012, rrect(0.010, 0.010, 0.003, 3), S.normal(w)), mirror=True)
    # ---- hatch: painted round its glass, down to the lamps
    Tw = hatch_skin(T, Sw)
    lampu = part(TAIL, corner, CURVE["hatchB"][0], (0.40, 0.866, 2.10))
    hl = stitch(T, lid[::-1], hatch, lampu, curve("hatchB", 60), whole=True)
    gl = curve("hglass", 300)
    gl = level(T, T.whole(np.vstack([[[T.on(gl[:1])[0, 0], T.mid]], T.on(even(gl[gl[:, 0] > 0.01], 0.007)), [[T.on(gl[-1:])[0, 0], T.mid]]])))
    brow = T.whole(T.find(A([(0.0, 0.9300), (0.1750, 0.9300), (0.1750, 0.9800), (0.0, 0.9800)]), (0, 1), (0, T.mid), (T.la * 0.80, T.la)))  # round the high stop lamp
    paint(shut(Tw, hl, [gl], da=0.016, db=0.014, fine=[(brow, 0.0060)], hole_gap=0.004, hole_r=0.0022, hole_depth=0.010))
    band = shrink(T, gl, 0.024)
    k.add("trim", panel(T, gl, [band], off=-0.0022, gap=0.003, hole_gap=0, r=0.0012, depth=0.004, da=0.03, db=0.02))
    k.add("glass", panel(T, shrink(T, gl, 0.016), off=-0.0055, gap=0, r=0, depth=0, da=0.05, db=0.05))
    k.add("trim", panel(T, shrink(T, gl, -0.004), [shrink(T, gl, 0.026)], off=-0.0120, gap=0, hole_gap=0, r=0, depth=0, da=0.05, db=0.04))
    return {"door": dg, "quarter": qg, "screen": screen, "hatch": band, "cuts": dict(lid=hl)}


# ------------------------------------------------------------------ openings
def at_ring(L, d):
    """Closed line L of the tail grown by d in the plane seen from behind."""
    q = tidy(Polygon(L[:, :2]).buffer(d))
    return np.column_stack([q, L[[int(np.argmin(np.linalg.norm(L[:, :2] - p, axis=1))) for p in q], 2]])


def half_of(P):
    """Right half of a symmetric outline (x, y), as an open line from the middle round to the middle."""
    P = even(P, 0.003, closed=True)
    i = int(np.argmin(np.abs(P[:, 0]) + 10 * (P[:, 1] > P[:, 1].mean())))
    P = np.roll(P, -i, 0)
    if P[5, 0] < 0:
        P = np.roll(P[::-1], 1, 0)
    P = P[P[:, 0] > 1e-4]
    return np.vstack([[0, P[0, 1]], P, [0, P[-1, 1]]])


def at_xy(F, q):
    """Points of the nose at given (x, y)."""
    ab = F.find(q, (0, 1), (0, F.mid), (F.la * 0.60, F.la))
    return F.ev(ab)


def intake_side(S):
    return S.find(even(INTAKE, 0.0025, closed=True), SY, (0, S.lb), (0, S.mid))


# ------------------------------------------------------------------ lamps
def cased(k, X, loop, deep, gasket=0.0060, inside="gloss", holes=()):
    """Clear cover flush in a rubber surround, and the housing behind it."""
    k.add("rubber", panel(X, shrink(X, loop, 0.0010), [shrink(X, loop, gasket + 0.0010)], off=-0.0016, gap=0, hole_gap=0, r=0.0014, depth=0.014, da=0.05, db=0.05), mirror=True)
    k.add("cover", panel(X, shrink(X, loop, gasket + 0.0004), off=-0.0030, gap=0, r=0.0016, depth=0.0, da=0.016, db=0.016), mirror=True)
    B = Warp(X, deep)
    a = shrink(X, loop, gasket * 0.6)
    k.add(inside, panel(B, a, holes, gap=0, r=0, depth=0, da=0.012, db=0.012), mirror=True)
    top, low = X.ev(a) - X.normal(a) * 0.006, B.ev(a)
    n = len(a)
    k.add(inside, split(Part(np.vstack([top, low]), [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])), mirror=True)


def facing(axis):
    """Turn a part built round +z to look along axis."""
    n = A(axis, float) / np.linalg.norm(axis)
    r = np.cross((0, 1, 0), n)
    r /= np.linalg.norm(r)
    return np.column_stack([r, np.cross(n, r), n])


HEAD = [(0.4330, 0.6330, 0.0600, "bowl"), (0.5650, 0.6310, 0.0500, 0.0400), (0.6580, 0.6290, 0.0400, 0.0320)]  # x, y, radius, lens
HEAD_AXIS = (0.10, 0.20, -1.0)


def headlamps(k, F):
    loop = F.on(even(LAMP, 0.006, closed=True))
    M = facing(HEAD_AXIS)
    ax = M[:, 2]
    t = np.linspace(0, 2 * math.pi, 40, endpoint=False)
    at = []
    for x, y, r, lens in HEAD:  # as far forward as the cover allows
        o = at_xy(F, A([(x, y)]))[0]
        e = np.stack([r * np.cos(t), r * np.sin(t), 0 * t], -1) @ M.T
        for _ in range(12):
            q = F.on(o + e)
            o = o - ax * max(-0.05, (np.sum((o + e - F.ev(q)) * F.normal(q), 1).max() + 0.0060))
        at.append(o)
    at = A(at)

    def deep(p, n):
        w = np.exp(-((np.abs(p[:, :1]) - at[None, :, 0]) / 0.035) ** 2) + 1e-9
        z = at[None, :, 2] - ax[2] * 0.012 - ((np.abs(p[:, :1]) - at[None, :, 0]) * ax[0] + (p[:, 1:2] - at[None, :, 1]) * ax[1]) / ax[2]
        d = np.sum(z * w, 1) / w.sum(1) - p[:, 2]
        return A([0, 0, 1.0]) * (0.012 + 0.012 * np.logaddexp(0, (d - 0.012) / 0.012))[:, None]

    hole = lambda o, r: F.on(at_xy(F, np.stack([o[0] + r * np.cos(t), o[1] + r * np.sin(t)], -1)))
    cased(k, F, loop, deep, holes=[hole(o, h[2] - 0.0010) for o, h in zip(at, HEAD)])
    for o, (x, y, r, lens) in zip(at, HEAD):
        put = lambda mat, prof, n=64: k.add(mat, lathe(prof, n).xf(M, o), mirror=True)  # (radius, forward)
        rim = lambda a, b: [(b - 0.0010, -0.012), (b, -0.0020), (b + 0.0012, 0.0), (a - 0.0012, 0.0), (a, -0.0016), (a, -0.014)]
        if lens == "bowl":
            put("chrome", rim(r, r - 0.0040))
            q = np.linspace(0, 1, 18)
            put("reflector", [(0.011 + (r - 0.0045 - 0.011) * u, -0.054 + 0.052 * u**2) for u in q], 72)
            put("chrome", [(0.0, -0.014), (0.0060, -0.016), (0.0095, -0.022), (0.0100, -0.034), (0.0110, -0.054)][::-1], 28)
        else:
            put("chrome", rim(r, lens + 0.0035))
            put("trim", [(lens + 0.0005, -0.024), (lens + 0.0030, -0.004)], 48)
            q = np.linspace(0, 1.25, 14)
            put("gloss", [(lens * math.sin(u) / math.sin(1.25), -0.020 + lens * 0.55 * (math.cos(u) - math.cos(1.25)) / (1 - math.cos(1.25))) for u in q], 56)


TAIL_UNITS = [(0.2557, 0.8142, 0.0468, "clearlens"), (0.3597, 0.8157, 0.0508, "redlens"), (0.4684, 0.8155, 0.0522, "redlens"), (0.5754, 0.8090, 0.0482, "amber")]


def tail_lamps(k, T):
    T = Warp(T, pulled(T, (np.vstack([TAIL, TAIL[:1]]), 0.070)))
    a, b = (w - T.normal(T.on(w)) * 0.0022 for w in (TAIL_RIM, TAIL))  # rubber wall down to the sunk end of the cover
    n = len(a)
    k.add("rubber", split(Part(np.vstack([a, b]), [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])), mirror=True)
    cased(k, T, T.on(even(TAIL, 0.006, closed=True)), lambda p, n: n * -0.022, inside="housing")
    for i, (x, y, r, mat) in enumerate(TAIL_UNITS):
        c = T.find([(x, y)], (0, 1), (0, T.mid), (T.a[-1] * 0.85, T.a[-1]))
        n = T.normal(c)[0]
        o, M = T.ev(c)[0] - n * 0.022, facing(n)
        put = lambda m, prof, d=56: k.add(m, lathe(prof, d).xf(M, o), mirror=True)
        put("cover", [(r - 0.0012, 0.0100), (r + 0.0002, 0.0106), (r + 0.0010, 0.0090), (r + 0.0014, -0.002)])
        q = np.linspace(0, 1, 9)
        ri = 0.0405 if i == 2 else r - 0.0012
        put(mat, [(ri * u, 0.0088 + 0.0050 * (1 - u * u)) for u in q] + [(ri, 0.002)])
        if i == 2:
            put("redpanel", [(ri + 0.0006, 0.002), (ri + 0.0006, 0.0098), (r - 0.0030, 0.0088), (r - 0.0014, 0.0070), (r - 0.0014, 0.0)])
        put("reflector" if mat == "clearlens" else "amberback" if mat == "amber" else "redback", [(0, 0.0010), (r - 0.0015, 0.0018)])
    c = T.find([(0.1950, 0.7897)], (0, 1), (0, T.mid), (T.a[-1] * 0.85, T.a[-1]))
    n = T.normal(c)[0]
    o, M = T.ev(c)[0] - n * 0.0190, facing(n)
    k.add("under", lathe([(0, 0.012), (0.0045, 0.012), (0.0055, 0.010), (0.0055, 0.0)], 20).xf(M, o), mirror=True)
    k.add("housing", lathe([(0.0068, 0.0), (0.0068, 0.0155), (0.0088, 0.0155), (0.0094, 0.0)], 28).xf(M, o), mirror=True)


def signals(k, F):
    """Turn signal and louvred brake duct in each pocket of the nose."""
    x, y = np.linspace(0.560, 0.732, 30), np.linspace(0.425, 0.512, 12)
    X, Y = np.meshgrid(x, y, indexing="ij")
    Z = np.interp(X, [0.560, 0.583, 0.640, 0.690, 0.717, 0.732], [-2.004, -2.012, -2.015, -2.006, -1.993, -1.980]) + 0.18 * (Y - 0.468) + 6.0 * (Y - 0.468) ** 2
    L = Grid(np.stack([X, Y, Z], -1), x, y).orient((0.65, 0.468), (0, 0, -1))
    out = [(0.5735, 0.4430, 0.014), (0.6550, 0.4400), (0.7190, 0.4470, 0.018), (0.7250, 0.4700), (0.7200, 0.4945, 0.012), (0.6500, 0.4975), (0.5790, 0.4930, 0.014), (0.5700, 0.4680)]
    loop = roundpoly(out, step=0.005)
    P = Polygon(loop)
    cut = lambda a, b: tidy(P.buffer(-0.0016).intersection(shapely.box(a, 0.40, b, 0.52)))
    k.add("trim", panel(L, loop, [tidy(P.buffer(-0.0014))], off=-0.0006, gap=0, hole_gap=0, r=0.0008, depth=0.040, da=0.05, db=0.05), mirror=True)
    for a, b, m, back in ((0.50, 0.6190, "clearlens", "reflector"), (0.6194, 0.6670, "amber", "amberback"), (0.6674, 0.75, "clearlens", "reflector")):
        k.add(m, panel(L, cut(a, b), gap=0.0002, r=0.0012, depth=0.010, da=0.012, db=0.008), mirror=True)
        k.add(back, panel(L, cut(a, b), off=-0.026, gap=0.0002, r=0, depth=0, da=0.03, db=0.03), mirror=True)
    c = A([0.643, 0.4685, -1.993])
    k.add("bulb", lathe([(0, -0.010), (0.006, -0.008), (0.008, 0.0), (0.005, 0.010)], 16).move(*c), mirror=True)
    # the duct: dark sleeve and black louvres
    d = even(DUCT, 0.006, closed=True)
    n = len(d)
    rows = [np.column_stack([d * s + (1 - s) * d.mean(0), np.full(n, z)]) for s, z in ((1.035, -1.948), (1.02, -1.915), (0.96, -1.80))]
    k.add("void", split(Part(np.vstack(rows), [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(2) for i in range(n)])), mirror=True)
    k.add("void", Part(rows[2], [tuple(range(n))[::-1]]), mirror=True)
    duct = Polygon(d)
    for h in np.arange(0.3440, 0.450, 0.0135):
        cut_ = duct.intersection(LineString([(0.4, h), (0.8, h)]))
        if cut_.is_empty:
            continue
        x0, _, x1, _ = cut_.bounds
        k.add("trim", rbox(x1 - x0 + 0.004, 0.0040, 0.030, 0.0015, 2).xf(rot((1, 0, 0), 24)).move((x0 + x1) / 2, h, -1.918), mirror=True)


def _outward(P):
    """Unit normals of a closed plane outline, pointing out."""
    t = np.roll(P, -1, 0) - np.roll(P, 1, 0)
    n = np.stack([t[:, 1], -t[:, 0]], -1) / np.linalg.norm(t, axis=1, keepdims=True)
    return n if Polygon(P).exterior.is_ccw else -n


def grille(k, F):
    """Dark throat of the mouth with cooling fins and the single bright bar."""
    P = even(MOUTH, 0.012, closed=True)
    n = len(P)
    dz = lambda x: np.interp(np.abs(x), [0, 0.3, 0.44], [-2.105, -2.100, -2.060])
    wide = P + _outward(P) * 0.0035
    rows = [np.column_stack([q, dz(P[:, 0]) + w]) for q, w in ((wide, 0.003), (wide, 0.040), (P * [0.99, 1], 0.17))]
    k.add("void", split(Part(np.vstack(rows), [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(2) for i in range(n)])))
    k.add("void", rbox(0.96, 0.17, 0.01, 0).move(0, 0.385, -1.925))
    k.add("void", rbox(0.90, 0.012, 0.13, 0).move(0, 0.4565, -2.040))  # roof of the throat
    q = np.linspace(-0.4335, 0.4335, 60)
    bar = np.stack([q, np.full(60, 0.3900), dz(q) - 0.0085], -1)
    k.add("alloy", split(sweep(bar, rrect(0.0100, 0.0075, 0.0025, 3), (0, 1, 0)), 40))
    for y in np.arange(0.330, 0.446, 0.0125):  # condenser
        k.add("under", rbox(0.78, 0.0022, 0.010, 0).move(0, y, -1.960))
    for x in (-0.395, 0.395):
        k.add("under", rbox(0.016, 0.125, 0.030, 0.003).move(x, 0.387, -1.965))
    k.add("trim", tube([(-0.40, 0.425, -2.000), (0.40, 0.425, -2.000)], 0.0085, 10))


# ------------------------------------------------------------------ wing
# rear and front edge of the hoop, traced through five photographs (right half, middle to foot)
WING_TE = [(0.0000, 1.2033, 2.1611), (0.0439, 1.2032, 2.1609), (0.0878, 1.2029, 2.1601), (0.1316, 1.2022, 2.1586), (0.1754, 1.2009, 2.1565), (0.2192, 1.1988, 2.1538), (0.2628, 1.1960, 2.1504), (0.3063, 1.1923, 2.1459), (0.3495, 1.1876, 2.1399), (0.3921, 1.1809, 2.1318), (0.4329, 1.1697, 2.1203), (0.4684, 1.1509, 2.1030), (0.4953, 1.1251, 2.0801), (0.5173, 1.0953, 2.0565), (0.5370, 1.0625, 2.0352), (0.5536, 1.0264, 2.0167), (0.5632, 0.9860, 2.0031)]
WING_LE = [(0.0000, 1.1746, 1.9509), (0.0496, 1.1744, 1.9508), (0.0993, 1.1736, 1.9504), (0.1489, 1.1721, 1.9495), (0.1984, 1.1700, 1.9478), (0.2479, 1.1682, 1.9449), (0.2974, 1.1667, 1.9407), (0.3467, 1.1640, 1.9356), (0.3956, 1.1580, 1.9296), (0.4432, 1.1466, 1.9216), (0.4868, 1.1288, 1.9067), (0.5227, 1.1056, 1.8816), (0.5504, 1.0794, 1.8499), (0.5721, 1.0519, 1.8149), (0.5906, 1.0240, 1.7782), (0.6081, 0.9965, 1.7408), (0.6257, 0.9696, 1.7029)]
FOOT_OUT = [(0.6560, 1.6240), (0.6540, 1.6890), (0.6490, 1.7450), (0.6430, 1.8000), (0.6320, 1.8800), (0.6210, 1.9450), (0.6080, 1.9880), (0.5940, 2.0100)]
FOOT_END = [(0.5940, 2.0100), (0.5760, 2.0220), (0.5570, 2.0215), (0.5420, 2.0100)]
FOOT_IN = [(0.5420, 2.0100), (0.5350, 1.9850), (0.5420, 1.9300), (0.5630, 1.8600), (0.5910, 1.7800), (0.6220, 1.7000), (0.6470, 1.6440), (0.6560, 1.6240)]


def wing_section(chord, thick, tail):
    """Closed (distance back, height) outline: along the outside from the tail to the nose, and back inside."""
    c = np.linspace(0, 1, 17) ** 1.9
    half = 5 * thick * (0.2969 * np.sqrt(c) - 0.126 * c - 0.3516 * c**2 + 0.2843 * c**3 - 0.1036 * c**4)
    r = 0.0022
    outer = np.stack([c * chord, half], -1)[::-1]
    inner = np.stack([c * chord, -half - tail * c], -1)[1:]
    outer[0] = (chord - r, 0.0)
    inner[-1] = (chord - r, -tail)
    edge = [(chord - 0.29 * r, -tail + 0.29 * r), (chord, -tail + r), (chord, -r), (chord - 0.29 * r, -0.29 * r)]
    return np.vstack([outer, inner, edge])


def wing(k, T):
    n = 76
    E, L = curve(WING_TE, n), curve(WING_LE, n)
    mid = (E + L) / 2
    t = np.gradient(mid, axis=0)
    ch = E - L
    size = np.linalg.norm(ch, axis=1)
    u = ch / size[:, None]
    N = np.cross(u, t)
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    N[0] = [0, N[0, 1], N[0, 2]]
    N = gauss(N, 0.03, spacing=0.012)
    s = np.linspace(0, 1, n)
    th = np.interp(s, [0, 0.45, 0.62, 0.80, 1.0], [0.0185, 0.0190, 0.0230, 0.0260, 0.0300])
    rows = []
    for i in range(n):
        q = wing_section(size[i], th[i], 0.0085 + 0.006 * s[i] ** 3)
        rows.append(L[i] + u[i] * q[:, :1] + N[i] * q[:, 1:])
    m = len(rows[0])
    # the foot spreads onto the hatch
    deck = lambda xz: T.ev(T.find(A(xz)[:, ::-1], TOPV, (0, T.mid)))
    c = np.linspace(0, 1, 17) ** 1.5
    along_ = lambda P, f: np.stack([np.interp(f, np.r_[0, np.cumsum(np.linalg.norm(np.diff(A(P), axis=0), axis=1))] / np.linalg.norm(np.diff(A(P), axis=0), axis=1).sum(), A(P)[:, j]) for j in (0, 1)], -1)
    foot = np.vstack([along_(FOOT_OUT, c)[::-1], along_(FOOT_IN[::-1], c)[1:], along_(FOOT_END[::-1], [0.2, 0.4, 0.6, 0.8])])
    fl = np.vstack([foot, foot, foot])
    foot = gauss(fl, 0.008)[m:2 * m]
    C = deck(foot)
    P0 = rows[-1]
    d = P0 - rows[-3]
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    P1 = P0 + d * np.clip(np.sum((C - P0) * d, 1), 0.004, None)[:, None] * 0.72
    for f in np.linspace(0, 1, 13)[1:]:
        rows.append((1 - f) ** 2 * P0 + 2 * f * (1 - f) * P1 + f * f * C)
    rows.append(C - [0, 0.006, 0])
    R = A(rows)
    full = np.vstack([(R * [-1, 1, 1])[:0:-1], R])
    a = len(full)
    f = [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for i in range(a - 1) for j in range(m)]
    k.add("paint", split(Part(full.reshape(-1, 3), f), 42))
    ab = T.find(foot[:, ::-1], TOPV, (0, T.mid))
    k.add("rubber", panel(T, shrink(T, ab, -0.0016), [shrink(T, ab, 0.0030)], off=0.0009, gap=0, hole_gap=0, r=0, depth=0.0, da=0.01, db=0.01), mirror=True)


# ------------------------------------------------------------------ side
def flat(S, pts, step=0.006):
    """Outline on the side of the car from (z, y) corners."""
    return S.find(roundpoly(pts, step=step), SY, (0, S.lb), (0, S.mid))


def handles(k, S):
    pod = [(0.6660, 0.7660, 0.012), (0.6440, 0.7850, 0.030), (0.5860, 0.7925), (0.5300, 0.7915), (0.4720, 0.7875), (0.4210, 0.7755, 0.020), (0.4060, 0.7590, 0.012), (0.4330, 0.7465, 0.030), (0.5220, 0.7385), (0.6230, 0.7455, 0.040)]
    lever = [(0.5850, 0.7862, 0.009), (0.5300, 0.7858), (0.4700, 0.7812), (0.4310, 0.7720, 0.010), (0.4240, 0.7655, 0.009), (0.4360, 0.7580, 0.009), (0.4600, 0.7612, 0.020), (0.5050, 0.7642, 0.050), (0.5500, 0.7622, 0.030), (0.5850, 0.7577, 0.009)]
    well = [(0.5862, 0.7874, 0.003), (0.5300, 0.7870), (0.4696, 0.7824), (0.4300, 0.7732, 0.010), (0.4226, 0.7655, 0.006), (0.4320, 0.7588, 0.006), (0.4640, 0.7575), (0.4900, 0.7445, 0.012), (0.5550, 0.7440, 0.012), (0.5700, 0.7560, 0.006), (0.5862, 0.7570, 0.003)]
    side = lambda q: S.find(q, SY, (0, S.lb), (0, S.mid))
    pod = smoothline(pod, 0.007, 0.003, closed=True)
    rim = Polygon(pod)
    grow = lambda ab: 0.0105 * np.sqrt(smoothstep(-0.0015, 0.017, shapely.distance(rim.exterior, shapely.points(S.ev(ab)[:, [2, 1]])))) * shapely.contains(rim.buffer(1e-4), shapely.points(S.ev(ab)[:, [2, 1]]))
    k.add("rubber", panel(S, S.find(tidy(rim.buffer(0.0009)), SY, (0, S.lb), (0, S.mid)), [flat(S, well)], off=0.0006, gap=0, hole_gap=0, r=0, depth=0, da=0.03, db=0.03), mirror=True)
    k.add("paint", panel(S, side(pod), [flat(S, well)], off=0.0014, gap=0, hole_gap=0, r=0.0016, depth=0.026, da=0.004, db=0.004, offset=grow, hole_r=0.0014, hole_depth=0.026), mirror=True)
    k.add("paint", panel(S, flat(S, lever, 0.004), off=0.0160, gap=0, r=0.0060, depth=0.016, da=0.012, db=0.006), mirror=True)
    k.add("paint", panel(S, shrink(S, flat(S, well), -0.004), off=-0.018, gap=0, r=0, depth=0, da=0.03, db=0.03), mirror=True)
    ab = S.find([(0.6290, 0.7690)], SY, (0, S.lb), (0, S.mid))
    p, n = S.ev(ab)[0], S.normal(ab)[0]
    M = facing(n)
    k.add("chrome", lathe([(0, 0.0092), (0.0070, 0.0092), (0.0084, 0.0080), (0.0088, 0.0088), (0.0108, 0.0084), (0.0112, 0.0040)], 28).xf(M, p + n * 0.0040), mirror=True)
    k.add("void", rbox(0.0018, 0.0085, 0.0016, 0).xf(M, p + n * 0.0132), mirror=True)


MIRROR_Z = -0.2170


def mirrors(k, S):
    """Rounded door mirrors: the head runs forward and round into an arm that curves down on to the door."""
    edge = roundpoly([(-1.0, 0.92, 0.34), (0.86, 1.0, 0.40), (1.0, 0.30, 0.60), (0.72, -1.0, 0.46), (-0.84, -0.98, 0.34)], step=0.05)
    R = MIRROR_Z
    keys = [
        (0.00, (0.938, 0.940, R), (0.098, -0.001, 0.019), (-0.006, 0.060, -0.004)),
        (0.22, (0.935, 0.940, R - 0.040), (0.092, -0.001, 0.007), (-0.006, 0.059, -0.002)),
        (0.46, (0.908, 0.934, R - 0.086), (0.062, -0.002, -0.032), (-0.012, 0.049, 0)),
        (0.68, (0.873, 0.912, R - 0.098), (0.030, -0.006, -0.046), (-0.024, 0.028, 0)),
        (0.86, (0.856, 0.882, R - 0.094), (0.008, -0.002, -0.044), (-0.026, 0.014, 0)),
        (1.00, (0.852, 0.850, R - 0.086), (0.0, 0.0, -0.050), (-0.026, 0.010, 0)),
    ]
    on = lambda q, w, h: S.find(np.column_stack([R - 0.086 - w * q[:, 0], 0.8460 + h * q[:, 1]]), SY, (0, S.lb), (0, S.mid))
    swept_mirror(k, edge, keys, foot=lambda q: S.ev(on(q, 0.060, 0.0235)) - S.normal(on(q, 0.060, 0.0235)) * 0.003)
    t = np.linspace(0, 2 * math.pi, 48, endpoint=False)
    ab = on(np.column_stack([np.cos(t), np.sin(t)]), 0.0615, 0.0250)
    ring = S.ev(ab) + S.normal(ab) * 0.0004
    k.add("rubber", tube(np.vstack([ring, ring[:1]]), 0.0022, 6, cap=False), mirror=True)


def markers(k, F, S):
    for X, mat, pts in ((F, "amber", [(-1.7750, 0.4640, 0.016), (-1.6420, 0.4640, 0.010), (-1.6360, 0.5000, 0.008), (-1.7620, 0.5010, 0.016)]), (S, "redpanel", [(1.8060, 0.5220, 0.018), (1.9800, 0.5220, 0.018), (1.9800, 0.5600, 0.018), (1.8060, 0.5600, 0.018)])):
        q = roundpoly(pts, step=0.005)
        find = lambda P: X.find(P, SY, *(((0, X.mid), (X.la * 0.35, X.la)) if X is F else ((0, X.lb), (0, X.mid))))
        k.add("trim", panel(X, find(tidy(Polygon(q).buffer(0.0022))), off=0.0026, gap=0, r=0.0010, depth=0.006, da=0.03, db=0.03), mirror=True)
        k.add(mat, panel(X, find(q), off=0.0058, gap=0, r=0.0030, depth=0.005, da=0.012, db=0.012), mirror=True)


# ------------------------------------------------------------------ badges
SCRIPT = [(110, 1418), (122, 1408), (140, 1420), (200, 1433), (300, 1437), (385, 1437), (396, 1430), (360, 1405), (310, 1375), (275, 1355), (252, 1343), (246, 1330), (255, 1316), (285, 1305), (330, 1302), (390, 1303), (396, 1290), (406, 1283), (425, 1290), (455, 1300), (485, 1318), (499, 1340), (492, 1355), (470, 1362), (440, 1360), (405, 1347), (360, 1335), (315, 1332), (305, 1340), (330, 1355), (375, 1380), (420, 1405), (455, 1425), (487, 1432), (492, 1425), (487, 1412), (500, 1397), (515, 1392), (530, 1400), (533, 1420), (545, 1437), (560, 1443), (580, 1425), (600, 1400), (615, 1388), (632, 1392), (640, 1410), (650, 1418), (668, 1405), (676, 1390), (676, 1375), (690, 1362), (712, 1358), (745, 1365), (780, 1380), (800, 1395), (808, 1385), (822, 1383), (835, 1395), (845, 1410), (870, 1395), (900, 1380), (925, 1378), (950, 1385), (968, 1395), (990, 1380), (1030, 1368), (1075, 1366), (1105, 1368), (1118, 1380), (1130, 1405), (1148, 1422), (1153, 1445), (1168, 1462), (1200, 1467), (1245, 1465), (1262, 1457), (1285, 1457), (1310, 1465), (1328, 1480), (1338, 1500), (1325, 1512), (1290, 1512), (1250, 1502), (1200, 1497), (1150, 1498), (1115, 1500), (1108, 1480), (1095, 1475), (1060, 1487), (1010, 1495), (965, 1495), (935, 1485), (918, 1465), (922, 1445), (932, 1420), (915, 1416), (890, 1428), (872, 1445), (858, 1470), (857, 1498), (848, 1507), (830, 1495), (815, 1470), (800, 1440), (775, 1448), (750, 1465), (722, 1490), (705, 1490), (690, 1482), (692, 1520), (700, 1555), (690, 1575), (680, 1580), (672, 1565), (662, 1520), (652, 1480), (640, 1455), (622, 1437), (600, 1455), (585, 1475), (560, 1485), (535, 1482), (515, 1468), (500, 1465), (480, 1475), (420, 1478), (330, 1478), (260, 1482), (220, 1485), (185, 1475), (150, 1450), (125, 1432)]
SCRIPT_IN = [[(697, 1405), (715, 1395), (740, 1405), (758, 1420), (752, 1437), (725, 1455), (697, 1467), (692, 1440)], [(985, 1432), (1005, 1415), (1040, 1400), (1075, 1398), (1095, 1415), (1108, 1445), (1098, 1460), (1060, 1462), (1015, 1462), (992, 1450)]]


def badge(k, mat, S, shapes, find, lift=0.0024, r=0.0006, segs=2):
    """Raised letters or emblem: each shape an outline with holes, in the plane that find projects from."""
    for o, holes in shapes:
        k.add(mat, panel(S, find(o), [find(h) for h in holes], off=lift, gap=0, hole_gap=0, r=r, depth=lift, da=0.05, db=0.05, segs=segs))


def emblem(w, h):
    """The three ellipses of the maker's emblem, centred, as outlines with holes."""
    t = np.linspace(0, 2 * math.pi, 72, endpoint=False)
    e = lambda cx, cy, a, b: np.stack([cx + a * np.cos(t), cy + b * np.sin(t)], -1)
    # in shares of half the width and height: centre, width and height of each oval and of the hole in it
    oval = lambda y, p, q: Polygon(e(0, y * h / 2, p * w / 2, q * h / 2))
    whole = oval(0, 1, 1)
    g = shapely.unary_union([
        whole.difference(oval(0, 0.830, 0.858)),
        whole.intersection(oval(0.528, 0.745, 0.540)).difference(oval(0.545, 0.611, 0.307)),  # runs into the ring at both shoulders
        oval(0, 0.246, 0.885).difference(oval(0.043, 0.151, 0.584)),
    ])
    fit = lambda c: even(A(c.coords)[:-1], 0.0012, closed=True)
    return [(fit(p.exterior), [fit(r) for r in p.interiors if Polygon(r).area > 4e-6]) for p in getattr(g, "geoms", [g]) if p.area > 4e-6]


def badges(k, F, T):
    low = (T.la * 0.80, T.la)
    tail = lambda P: T.find(P, (0, 1), (0, T.lb), low)
    px = lambda P: np.stack([0.2680 + (175 / 8.108 * 0 + (A(P, float)[:, 0] - 110) / 8.108) * 0.182 / 151.4, 0.9350 - ((A(P, float)[:, 1] - 1283) / 8.108) * 0.0420 / 36.6], -1)
    soft = lambda P: smoothline(px(P), 0.0008, 0.0009, closed=True)
    badge(k, "steel", T, [(soft(SCRIPT), [soft(h) for h in SCRIPT_IN])], tail)
    badge(k, "emblem", T, [(o + [0, 0.8790], [h + [0, 0.8790] for h in hs]) for o, hs in emblem(0.0800, 0.0544)], tail, 0.0030, 0.0014, 4)
    nose = lambda P: F.find(P, (0, 1), (0, F.lb), (F.la * 0.55, F.la * 0.9))
    badge(k, "emblem", F, [(o + [0, 0.6420], [h + [0, 0.6420] for h in hs]) for o, hs in emblem(0.0780, 0.0530)], nose, 0.0030, 0.0014, 4)
    # high stop lamp in its grey frame
    lens = roundpoly([(-0.1500, 0.9470, 0.0084), (0.1500, 0.9470, 0.0084), (0.1500, 0.9642, 0.0084), (-0.1500, 0.9642, 0.0084)], step=0.004)
    frame = tidy(Polygon(lens).buffer(0.0042))
    k.add("trim", panel(T, tail(frame), [tail(lens)], off=0.0026, gap=0, hole_gap=0, r=0.0010, depth=0.010, da=0.04, db=0.04))
    k.add("redpanel", panel(T, tail(lens), off=0.0024, gap=0.0004, r=0.0016, depth=0.008, da=0.02, db=0.02))


# ------------------------------------------------------------------ small parts
def on_top(X, x, z, lift=0.0):
    ab = X.find([(z, abs(x))], TOPV, (0, X.mid) if X.along == "b" else (0, X.lb))
    m = A([math.copysign(1, x), 1, 1])
    return (X.ev(ab)[0] + X.normal(ab)[0] * lift) * m, X.normal(ab)[0] * m


def details(k, F, S, T):
    # ---- cowl: a black trough between bonnet and glass
    x = np.linspace(0.735, -0.735, 91)
    hood = curve("wsBase", 200)
    h = np.interp(np.abs(x), hood[::-1, 0], np.arange(200)[::-1])
    edge = np.stack([np.interp(h, np.arange(200), hood[:, i]) for i in range(3)], -1)
    glass_z = np.interp(np.abs(x), [0, 0.2, 0.4, 0.6, 0.7, 0.75], [-0.686, -0.682, -0.670, -0.645, -0.618, -0.598])
    foot = A([on_top(T, a, z + 0.012)[0] for a, z in zip(np.where(x == 0, 1e-6, x), glass_z)])
    rows = [np.column_stack([x, edge[:, 1] - d - 0.012 * smoothstep(0.680, 0.725, np.abs(x)), edge[:, 2] + e]) for d, e in ((0.006, -0.012), (0.022, 0.002))]
    rows += [rows[1] * (1 - f) + (foot - [0, 0.008, 0]) * f - [0, 0.006 * math.sin(math.pi * f), 0] for f in (0.25, 0.5, 0.75, 1.0)]
    g = Grid(A(rows)).orient((0.5, 0.5), (0, 1, 0))
    k.add("trim", skin(g, 14, 91))
    for i in range(-26, 27):
        b = 0.5 - i * 0.0175
        p = g.ev([[0.52, b]])[0]
        k.add("void", rbox(0.008, 0.002, 0.030, 0.0).move(p[0], p[1] + 0.0004, p[2]))
    for s in (1, -1):  # washer jets
        p, n = on_top(F, 0.274 * s, -0.873)
        k.add("rubber", rbox(0.018, 0.008, 0.012, 0.003).move(*(p + n * 0.002)))
    # ---- wipers
    base_z = lambda a: -0.640 + 0.075 * (abs(a) / 0.66) ** 2.2
    for x0, x1, piv in ((-0.560, 0.030, 0.060), (0.110, 0.600, 0.640)):
        q = np.linspace(x0, x1, 28)
        P = [on_top(T, a if abs(a) > 1e-6 else 1e-6, base_z(a), 0.0040) for a in q]
        pts, nn = A([p for p, _ in P]), A([n for _, n in P])
        k.add("rubber", sweep(pts, [(-0.0010, -0.0065), (0.0010, -0.0065), (0.0035, 0.002), (0.0035, 0.004), (-0.0035, 0.004), (-0.0035, 0.002)], nn))
        k.add("trim", sweep(pts[2:-2] + nn[2:-2] * 0.0075, rrect(0.009, 0.0035, 0.0012, 2), nn[2:-2]))
        mid = pts[14] + nn[14] * 0.012
        pv = g.ev(g.find([(float(np.interp(abs(piv), [0, 0.3, 0.7], [-0.745, -0.730, -0.650])), piv)], TOPV))[0] + [0, 0.004, 0]
        k.add("trim", sweep([pv + [0, 0.010, 0], pv + (mid - pv) * 0.35 + [0, 0.016, 0], mid + [0, 0.002, 0]], rrect(0.014, 0.006, 0.002, 2), (0, 1, 0), scale=[1.2, 1.0, 0.7]))
        k.add("trim", lathe([(0, 0.016), (0.009, 0.015), (0.012, 0.010), (0.012, -0.018)], 20, "y").move(*pv))
        k.add("trim", rbox(0.034, 0.010, 0.012, 0.003).move(*(mid - [0, 0.002, 0])))
    # rear wiper: post on the hatch, arm up the glass, blade along it
    p, n = on_top(T, 0.286, 1.851)
    k.add("trim", lathe([(0, 0.034), (0.010, 0.033), (0.0135, 0.027), (0.0145, 0.008), (0.0185, 0.005), (0.0190, -0.002)], 26, "y").move(*p))
    q = np.linspace(0, 1, 26)
    bl = [on_top(T, 0.462 - 0.014 * f, 1.523 - 0.500 * f, 0.0050) for f in q]
    pts, nn = A([a for a, _ in bl]), A([b for _, b in bl])
    k.add("rubber", sweep(pts, [(-0.0010, -0.0075), (0.0010, -0.0075), (0.0035, 0.002), (0.0035, 0.004), (-0.0035, 0.004), (-0.0035, 0.002)], nn))
    k.add("trim", sweep(pts[2:-2] + nn[2:-2] * 0.0075, rrect(0.008, 0.0045, 0.0015, 2), nn[2:-2]))
    a = p + [0, 0.024, 0]
    e, en = on_top(T, 0.4600, 1.470, 0.0190)
    b = on_top(T, 0.420, 1.600, 0.0240)[0]
    k.add("trim", split(sweep(smoothline3(A([a, a * 0.45 + b * 0.55 + [0, 0.004, 0], b, e]), 20), rrect(0.017, 0.0085, 0.003, 3), (0, 1, 0), scale=np.linspace(1.25, 0.65, 20)), 40))
    j, jn = on_top(T, 0.4560, 1.300, 0.0160)
    k.add("trim", sweep(A([e, (e + j) / 2 + [0, 0.002, 0], j]), rrect(0.010, 0.006, 0.002, 2), en))
    # hatch glass washer and radio aerial
    p, n = on_top(T, 1e-6, 0.8800)
    k.add("rubber", rbox(0.020, 0.010, 0.016, 0.004).move(*(p + [0, 0.003, 0])))
    q = S.ev(S.find([(1.8750, 0.8680)], SY, (0, S.lb), (0, S.mid)))[0]
    k.add("rubber", lathe([(0, 0.0150), (0.0090, 0.0145), (0.0120, 0.0100), (0.0140, 0.0), (0.0140, -0.012)], 24, "y").xf(rot((0, 0, 1), -24), q))
    k.add("chrome", lathe([(0, 0.0215), (0.0050, 0.0210), (0.0062, 0.0180), (0.0062, 0.0120)], 20, "y").xf(rot((0, 0, 1), -24), q))


def number_plate(k, S, Sw):
    c = S.find([(0.0, 0.5900)], (0, 1), (0, S.lb), (S.la * 0.4, S.la * 0.6))
    n = S.normal(c)[0]
    p = Sw.ev(c)[0] + n * 0.0110
    M = facing(n)
    k.add("rubber", rbox(0.316, 0.163, 0.006, 0.002, 2).xf(M, p - n * 0.0042))
    v = A([(-0.1525, -0.076, 0), (0.1525, -0.076, 0), (0.1525, 0.076, 0), (-0.1525, 0.076, 0)])
    k.add("plate", Part(v @ M.T + p, [(0, 1, 2, 3)], np.tile(n, (4, 1)), [(0, 0), (1, 0), (1, 1), (0, 1)]))
    for x in (-0.105, 0.105):
        k.add("chrome", lathe([(0, 0.004), (0.004, 0.003), (0.0055, 0.0)], 12).xf(M, p + M @ A([x, 0.0650, 0.0004])))
    z = float(p[2])
    k.add("trim", rbox(0.262, 0.018, 0.030, 0.003, 2).move(0, 0.6805, z - 0.004))
    for x in (-0.060, 0.060):
        k.add("clearlens", rbox(0.070, 0.006, 0.018, 0.002, 2).move(x, 0.6712, z + 0.002))


def chin(k, F):
    """Black lip under the front bumper, and the black edge below each sill."""
    P = curve("lipF", 160)
    t = np.gradient(P, axis=0)
    out = np.cross(t, (0, 1, 0))
    out /= np.linalg.norm(out, axis=1, keepdims=True)
    out *= np.sign(out[:, :1] * 0 - out[80, 2] * 1)
    f = np.linspace(0, 1, 160)  # from the wheel to the middle
    bottom = np.interp(f, [0, 0.25, 0.5, 0.75, 1], [0.1650, 0.1690, 0.1780, 0.1890, 0.1930])
    row = lambda y, o: np.column_stack([P[:, 0] + out[:, 0] * o, np.broadcast_to(y, 160), P[:, 2] + out[:, 2] * o])
    rows = [row(P[:, 1] + 0.004, -0.030), row(P[:, 1] + 0.001, -0.004), row(P[:, 1] - 0.004, 0.0015), row(P[:, 1] * 0.6 + bottom * 0.4, 0.0020), row(bottom + 0.012, 0.0060), row(bottom + 0.003, 0.0085), row(bottom, 0.0040), row(bottom + 0.004, -0.060), row(bottom + 0.030, -0.140)]
    R = A(rows)
    full = np.concatenate([R, (R * [-1, 1, 1])[:, ::-1][:, 1:]], 1)
    g = Grid(full, b=np.linspace(0, 1, full.shape[1])).orient((0.4, 0.5), (0, 0, -1))
    k.add("flare", split(skin(g, 40, 200), 40))
    z = np.linspace(-0.846, 0.900, 60)
    x = np.interp(z, [-0.85, -0.50, 0.0, 0.50, 0.90], [0.8530, 0.8480, 0.8500, 0.8550, 0.8640])
    y = np.interp(z, [-0.85, -0.50, 0.0, 0.50, 0.90], [0.2640, 0.2570, 0.2480, 0.2410, 0.2400])
    e = 0.25 + 0.75 * smoothstep(0.900, 0.820, z)  # tapers off ahead of the rear wheel
    rows = [np.column_stack([x - a, y + b * (e if b < 0 else 1), z]) for a, b in ((0.004, 0.012), (0.008, -0.006), (0.016, -0.030), (0.030, -0.045), (0.120, -0.045), (0.300, -0.030))]
    k.add("flare", split(skin(Grid(A(rows)).orient((0.3, 0.5), (1, 0, 0)), 24, 60), 40), mirror=True)
    # closed at both ends and on top, or its lit inside shows through the wheel arches
    lid = np.vstack([rows[0] - [0.003, 0.002, 0], rows[-1] * [1, 0, 1] + np.column_stack([0 * z, y + 0.010, 0 * z])])
    k.add("void", split(Part(lid, [(i, i + 1, i + 61, i + 60) for i in range(59)])), mirror=True)
    for i, s in ((0, 0.001), (-1, -0.001)):
        k.add("void", split(Part(np.vstack([[r[i] for r in rows], [lid[60:][i]]]) + [0, 0, s], [tuple(range(7))])), mirror=True)


def wheelhouses(k, F, S):
    for w, zc, X in (("F", -AXLE, F), ("R", AXLE, S)):
        c = even(ARCH[w], 0.012)
        n = len(c)
        rows = []
        for d, s in ((0.003, 1.004), (0.040, 1.02), (0.130, 1.02), (0.280, 1.02), (0.34, 0.92), (0.36, 0.10)):
            rows.append(np.stack([c[:, 0] - d, 0.318 + (c[:, 1] - 0.318) * s, zc + (c[:, 2] - zc) * s], -1))
        g = Grid(np.stack(rows, 1), b=np.arange(6.0)).orient((0.5, 1.5), (0, -1, 0))
        k.add("void", split(skin(g, 70, 17)), mirror=True)


def shut_lines(k, F, S, T):
    """Dark strip behind every gap between panels."""
    for X, l in ((F, HOOD), (F, NOSE), (F, SEAM_F[SEAM_F[:, 2] < -1.57]), (F, curve("doorF", 120)), (S, curve("doorR", 120)), (S, curve("bumpR", 120)), (S, curve("qseam", 30)), (T, HATCH), (S, curve("hatchB", 30)), (F, FOOT_F), (S, A([[0.857, 0.2390, 0.5110], [0.868, 0.3170, 0.5110]])), (S, A([[0.880, 0.3200, 0.5600], [0.8680, 0.3160, 0.4500], [0.860, 0.3150, 0.2000], [0.860, 0.3120, -0.2000], [0.8590, 0.3090, -0.5200]]))):
        ab = X.on(even(l, 0.015))
        n = X.normal(ab)
        k.add("void", ribbon(X.ev(ab) - n * 0.0125, n, 0.016), mirror=True)


def underbody(k):
    v = k.add
    v("void", rbox(1.40, 0.05, 1.66, 0.01).move(0, 0.205, 0.0))
    v("void", rbox(1.02, 0.30, 0.86, 0.02).move(0, 0.42, -1.44))
    v("void", rbox(0.98, 0.30, 0.45, 0.02).move(0, 0.44, 1.365))  # behind the rear seat
    v("void", rbox(0.98, 0.14, 0.22, 0.02).move(0, 0.26, 1.06))  # and under it
    for z, h in ((-0.925, 0.26), (0.900, 0.16)):  # no daylight between them and the floor
        v("void", rbox(1.16, h, 0.17, 0.01).move(0, 0.190 + h / 2, z))
    v("void", rbox(1.20, 0.05, 0.60, 0.02).move(0, 0.340, 1.84))
    v("void", rbox(1.24, 0.24, 0.02, 0.0).move(0, 0.440, 2.070))
    v("under", rbox(0.84, 0.13, 0.40, 0.05, 4).move(0.10, 0.330, 1.86))
    v("under", tube([(-0.64, 0.318, 1.275), (0.64, 0.318, 1.275)], 0.030, 14))
    v("under", rbox(0.20, 0.17, 0.26, 0.05, 4).move(0, 0.315, 1.27))
    for s in (1, -1):
        v("under", rbox(0.10, 0.045, 0.46, 0.015, 2).xf(rot((0, 1, 0), 14 * s)).move(0.42 * s, 0.275, 1.06))
    # exhaust: silencer and one large tip on the left
    v("under", rbox(0.24, 0.15, 0.36, 0.060, 5).move(-0.520, 0.285, 1.86))
    v("under", tube([(-0.28, 0.20, 0.4), (-0.30, 0.20, 1.0), (-0.44, 0.255, 1.55), (-0.50, 0.275, 1.70)], 0.032, 14))
    r, o = 0.046, A([-0.5440, 0.2690, 2.1900])
    v("chrome", lathe([(r - 0.0030, -0.18), (r - 0.0020, -0.001), (r - 0.0008, 0.0), (r, -0.0015), (r, -0.150)], 44).move(*o))
    v("void", lathe([(0, 0), (r - 0.002, 0)], 28).move(*(o - [0, 0, 0.11])))
    v("under", tube([o - [0, 0, 0.13], o - [0, -0.010, 0.26]], 0.034, 14))
    # black panel under the rear bumper
    x = np.linspace(-0.62, 0.62, 41)
    z = np.interp(np.abs(x), [0, 0.2, 0.4, 0.5, 0.58, 0.65], [2.205, 2.203, 2.193, 2.178, 2.150, 2.105])
    rows = [np.column_stack([x, np.full(41, a), z - b]) for a, b in ((0.312, 0.006), (0.296, 0.016), (0.286, 0.050), (0.290, 0.180))]
    v("flare", split(skin(Grid(A(rows)).orient((0.4, 0.5), (0, -1, 0)), 14, 41), 40))


def assemble(k):
    F, S, T = front_surface(), side_surface(), cabin_surface()
    Fw, Sw = pressed(F, S, T)
    glass = body_panels(k, F, S, T, Fw, Sw)
    headlamps(k, F)
    signals(k, F)
    grille(k, F)
    tail_lamps(k, T)
    wing(k, T)
    handles(k, S)
    mirrors(k, S)
    markers(k, F, S)
    badges(k, F, T)
    details(k, F, S, T)
    number_plate(k, S, Sw)
    chin(k, F)
    wheelhouses(k, F, S)
    shut_lines(k, Fw, Sw, T)
    underbody(k)
    return F, T, glass
