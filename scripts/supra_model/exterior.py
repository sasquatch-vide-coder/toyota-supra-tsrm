"""Exterior of the white MK2: panels, flares, fascia, lamps, trim and glass."""
import numpy as np
from scipy.interpolate import CubicSpline, RectBivariateSpline
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter1d
from lib import *
from surfaces import *

SY, TOPV = (2, 1), (2, 0)  # projections: side view (z,y) and plan view (z,x)

DOOR_F = [(-0.645, 0.920), (-0.680, 0.860), (-0.700, 0.800), (-0.712, 0.700), (-0.716, 0.620), (-0.714, 0.540), (-0.705, 0.470), (-0.690, 0.380), (-0.660, 0.272)]
DOOR_R = [(0.612, 0.8845), (0.640, 0.862), (0.655, 0.800), (0.668, 0.700), (0.672, 0.620), (0.668, 0.520), (0.655, 0.470), (0.620, 0.370), (0.585, 0.290)]
DLO_TOP = [(-0.548, 0.924), (-0.300, 1.094), (-0.055, 1.262, 0.09), (0.050, 1.284, 0.3), (0.400, 1.288), (0.600, 1.283), (0.760, 1.264, 0.35), (0.950, 1.204), (1.200, 1.108), (1.400, 1.030), (1.497, 0.984, 0.016), (1.440, 0.899, 0.03)]
DLO_BOT = [(1.440, 0.899), (0.600, 0.8842), (0.000, 0.874), (-0.558, 0.866)]
FLARE = {
    "F": ([(-1.768, 0.204), (-1.756, 0.266), (-1.735, 0.36), (-1.705, 0.44), (-1.672, 0.53), (-1.62, 0.61), (-1.56, 0.67), (-1.48, 0.722), (-1.4, 0.745), (-1.3, 0.752), (-1.2, 0.738), (-1.1, 0.69), (-1.03, 0.625), (-0.975, 0.55), (-0.935, 0.46), (-0.91, 0.36), (-0.897, 0.27), (-0.892, 0.198)],
          [(-1.704, 0.204), (-1.692, 0.266), (-1.672, 0.36), (-1.642, 0.45), (-1.6, 0.53), (-1.54, 0.602), (-1.47, 0.655), (-1.38, 0.685), (-1.3, 0.689), (-1.2, 0.672), (-1.11, 0.62), (-1.04, 0.555), (-0.995, 0.47), (-0.965, 0.38), (-0.95, 0.29), (-0.945, 0.198)]),
    "R": ([(0.842, 0.222), (0.848, 0.285), (0.87, 0.36), (0.9, 0.44), (0.93, 0.505), (0.98, 0.585), (1.04, 0.66), (1.11, 0.712), (1.2, 0.743), (1.3, 0.752), (1.4, 0.744), (1.5, 0.702), (1.56, 0.645), (1.61, 0.567), (1.65, 0.505), (1.69, 0.42), (1.71, 0.34), (1.717, 0.302)],
          [(0.895, 0.205), (0.905, 0.27), (0.93, 0.36), (0.965, 0.45), (1.0, 0.525), (1.05, 0.585), (1.11, 0.635), (1.2, 0.675), (1.3, 0.689), (1.4, 0.678), (1.5, 0.64), (1.55, 0.595), (1.59, 0.53), (1.625, 0.45), (1.65, 0.36), (1.662, 0.288)]),
}
GLASS_X = smooth1([1.00, 1.10, 1.27, 1.36, 1.47, 1.60, 1.70, 1.80, 1.90, 2.05], [0.474, 0.492, 0.521, 0.537, 0.558, 0.578, 0.592, 0.607, 0.623, 0.640], 0.05)
RAIL = 10.32  # shut line of the hatch along the roof, in the cabin surface's b
FUEL = roundpoly([(1.655, 0.787, 0.022), (1.868, 0.787, 0.022), (1.852, 0.644, 0.022), (1.622, 0.644, 0.022)], step=0.008)  # outline of its flap
LID_SEAM = smoothline([(2.128, 0.0), (2.128, 0.40), (2.128, 0.590), (2.122, 0.650), (2.106, 0.690)], 0.010, 0.006)  # joins the two halves of the tailgate skin
RAIL_JOIN = 1.240  # where the spoiler takes over the hatch frame, under the visor
HOODLINE = [(-0.775, 0.720), (-1.1, 0.716), (-1.4, 0.712), (-1.65, 0.706), (-1.9, 0.702), (-2.102, 0.700)]

HOOD_LIP = [(-2.122 + 0.024 * (x / 0.434) ** 2, x) for x in (0.0, 0.08, 0.16, 0.24, 0.32, 0.38, 0.434)]  # leading edge of the hood


def arch(which, inner=0.0, step=0.012):
    """Arch line between the flare's outer (0) and inner (1) contour."""
    o, i = (smoothline(k, 0.028, 0.004) for k in FLARE[which])
    n = 150
    pick = lambda c: c[np.linspace(0, len(c) - 1, n).astype(int)]
    return pick(o) * (1 - inner) + pick(i) * inner


def clear_arches(p):
    """Drop the faces of a hidden sheet that would hang down into a wheelhouse."""
    hit = np.zeros(len(p.v), bool)
    for which in "FR":
        c = arch(which, 0.8)
        hole = Polygon(np.vstack([c, [(c[-1, 0], -1), (c[0, 0], -1)]])).buffer(0)
        hit |= shapely.contains_xy(hole, p.v[:, 2], p.v[:, 1]) & (abs(p.v[:, 0]) > 0.45)
    return Part(p.v, [f for f in p.f if not hit[list(f)].any()], p.n, p.uv)


CHIN = smooth1([0.195, 0.205, 0.225, 0.250, 0.280, 0.320, 0.360, 0.400, 0.500], [0.006, 0.006, 0.003, -0.002, -0.007, -0.007, -0.003, 0, 0], 0.010, 0.002)


def chin(F, y, z):
    """Half-width of the body ahead of the front wheel: the fender runs straight on down and kicks out at the bottom."""
    y, z = np.broadcast_arrays(A(y, float), A(z, float))
    q = F.find(np.stack([np.clip(z, -1.96, -1.6), np.maximum(y, 0.40)], -1).reshape(-1, 2), SY, (0, 6.6))
    return F.ev(q)[:, 0].reshape(y.shape) + CHIN(y)


CHIN_TOP = 0.480  # joint between fender and chin panel, behind the side moulding


def contour_y(S, y, bs, amax=-1.5):
    """Where S reaches the height y(z), for each b."""
    out = []
    aa = S.a[S.a <= amax]
    for b in bs:
        p = S.ev(np.stack([aa, np.full(len(aa), b)], -1))
        q = p[:, 1] - y(p[:, 2])
        k = np.argmax(q > 0)
        t = -q[k - 1] / (q[k] - q[k - 1]) if k else 0
        out.append((aa[k - 1] + t * (aa[k] - aa[k - 1]) if k else aa[0], b))
    return A(out)


def flip_b(ab, S):
    q = A(ab).copy()
    q[:, 1] = S.b[-1] - q[:, 1]
    return q


def line(S, pts, axes, br, sigma=0, step=0.01, ar=None):
    p = smoothline(pts, sigma, step) if sigma else roundpoly(pts, closed=False, step=step)
    return S.find(p, axes, br, ar)


def body_panels(k, F, C):
    Fb, Cb = F.b[-1], C.b[-1]
    sideF, topF, sideC = (0, 6.6), (5.6, Fb / 2), (0, 10.7)
    # ---- front: contour where the skin meets the black lamp surround
    nose = contour_y(F, trim_line, np.linspace(3.62, Fb - 3.62, 420))
    nx = F.ev(nose)[:, 0]
    g0 = F.find([(-2.104, 0.700)], TOPV, topF)[0]  # seam between fender and nose panel
    mid = nose[(nose[:, 1] > g0[1] + 0.03) & (nose[:, 1] < Fb - g0[1] - 0.03)]
    outer = nose[(nose[:, 1] < g0[1] - 0.03) & (F.ev(nose)[:, 2] < -1.923)]
    doorF = line(F, DOOR_F, SY, sideF, 0.025)
    hoodl = line(F, HOODLINE, TOPV, topF, 0.05, ar=(-2.2, -0.6))
    corner = F.find([(-0.700, 0.716)], TOPV, topF)
    low = lambda S, z0, z1, y0, y1, br: line(S, [(z0, y0), (z1, y1)], SY, br)
    af = F.find(arch("F", 0.25), SY, sideF)
    nose_gap = np.stack([np.linspace(g0[0], contour_y(F, trim_line, g0[1:])[0, 0], 14), np.full(14, g0[1])], -1)
    fender = np.vstack([
        outer[::-1],
        low(F, -1.919, -1.919, 0.6218, CHIN_TOP, sideF),
        low(F, -1.915, -1.700, CHIN_TOP, CHIN_TOP, sideF),
        af[(F.ev(af)[:, 1] > CHIN_TOP + 0.002) | (F.ev(af)[:, 2] > -1.3)],
        low(F, -0.900, -0.664, 0.268, 0.271, sideF),
        doorF[::-1],
        corner, hoodl, nose_gap,
    ])
    k.add("paint", panel(F, fender, db=0.010, da=0.02), mirror=True)
    # ---- hood, retractable lamp covers and nose panel
    lamp = [(-1.864, 0.7015), (-1.888, 0.434), (-2.116, 0.434), (-2.100, 0.700)]
    rear = [(-0.775, 0.720), (-0.800, 0.62), (-0.845, 0.40), (-0.862, 0.27), (-0.868, 0.0)]
    halfh = np.vstack([
        line(F, HOOD_LIP, TOPV, topF, 0.05),
        line(F, [(-2.094, 0.434), (-1.888, 0.434, 0.0), (-1.864, 0.700)], TOPV, topF),
        hoodl[::-1][F.ev(hoodl[::-1])[:, 2] > -1.858],
        line(F, rear, TOPV, topF, 0.06),
    ])
    hood = np.vstack([halfh, flip_b(halfh, F)[::-1][1:-1]])
    k.add("paint", panel(F, hood, da=0.024, db=0.012))
    cover = F.find(roundpoly([p + (0.007,) for p in lamp], step=0.008), TOPV, topF)
    k.add("paint", panel(F, cover, off=0.0008, r=0.0028, db=0.014), mirror=True)
    # rubber buffer around the leading corner of each cover
    seal = roundpoly([(-2.03, 0.4325), (-2.1175, 0.4325, 0.012), (-2.1055, 0.60)], closed=False, step=0.008)
    q = F.find(seal, TOPV, topF)
    k.add("rubber", sweep(F.ev(q) + F.normal(q) * 0.0005, circle(0.0026, 8), F.normal(q)), mirror=True)
    front = np.vstack([
        line(F, HOOD_LIP + [(-2.1165, 0.4341), (-2.1005, 0.698)], TOPV, topF),
        nose_gap,
        mid[(F.ev(mid)[:, 0] > 0)][::1],
    ])
    front = np.vstack([front, flip_b(front, F)[::-1][1:-1]])
    k.add("paint", panel(F, front, db=0.012, da=0.01, r=0.0018))
    # ---- door
    top = np.vstack([line(C, [(-0.644, 0.921), (-0.552, 0.926)], SY, sideC), line(C, [(-0.558, 0.866)] + DLO_BOT[::-1][1:3] + [(0.610, 0.8843)], SY, (0, 8))])
    doorR = line(C, DOOR_R, SY, (0, 8), 0.018)
    doorF2 = line(C, DOOR_F, SY, sideC, 0.025)
    k.add("paint", panel(C, np.vstack([top, doorR, low(C, 0.58, -0.655, 0.290, 0.272, (0, 8)), doorF2[::-1]]), db=0.01, da=0.025), mirror=True)
    # ---- roof, pillars and quarters in one piece
    edge = RAIL
    shut = shut_line(C)
    lead = C.find(roundpoly([(1.048, 0.0), (1.051, 0.43), (1.057, 0.475), (1.066, 0.513), (1.080, 0.540), (1.100, 0.5525)], closed=False, step=0.010), TOPV, (9.8, Cb / 2))
    glass_top = lambda x: -0.205 + 0.092 * np.clip(np.abs(x) / 0.55, 0, 1.2) ** 2.2
    bs = np.linspace(Cb / 2, edge + 0.12, 46)
    hdr = np.stack([glass_top(C.ev(np.stack([np.full(46, -0.16), bs], -1))[:, 0]), bs], -1)
    half = np.vstack([
        lead,
        shut,
        line(C, [(2.138, 0.794), (2.143, 0.660), (2.131, 0.586), (2.091, 0.352)], SY, (0, 6), 0.008),
        low(C, 2.08, 1.725, 0.350, 0.303, (0, 5)),
        C.find(arch("R", 0.25), SY, (0, 6))[::-1],
        low(C, 0.855, 0.592, 0.288, 0.290, (0, 5)),
        doorR[::-1],
        line(C, [(0.62, 0.8846), (1.440, 0.899, 0.03)] + DLO_TOP[::-1][1:], SY, (0, 11.0)),
        line(C, [(-0.552, 0.926), (-0.640, 0.921)], SY, (0, 11.0)),
        np.stack([np.linspace(-0.632, -0.135, 60), np.full(60, edge - 0.02)], -1),
        hdr[::-1],
    ])
    upper = np.vstack([half[:-1], flip_b(half, C)[::-1][:-1]])
    fd = C.find(FUEL, SY, (3, 7))  # fuel door, right side only
    k.add("paint", panel(C, upper, [fd], db=0.010, da=0.022))
    # ---- windshield: gasket and glass
    ws = np.vstack([hdr, np.stack([np.linspace(-0.135, -0.70, 70), np.full(70, edge + 0.0)], -1)])
    base = lambda b: -0.835 + 0.135 * np.clip((Cb / 2 - b) / (Cb / 2 - edge), 0, 1) ** 2
    bot = np.stack([base(np.linspace(edge, Cb / 2, 40)), np.linspace(edge, Cb / 2, 40)], -1)
    whole = np.vstack([ws, bot[:-1]])
    whole = np.vstack([whole, flip_b(whole, C)[::-1][1:-1]])
    inner, _ = _inset_loop(C, whole, 0.026)
    k.add("trim", panel(C, whole, [inner], off=-0.0015, gap=0.002, hole_gap=0, r=0.003, depth=0.006, db=0.02, da=0.03), )
    k.add("windshield", panel(C, _inset_loop(C, whole, 0.018)[0], off=-0.006, gap=0, r=0, depth=0, da=0.05, db=0.05))
    # ---- hatch: painted frame, glass. The spoiler carries the lower half of the frame.
    side = lambda lo, hi, n: np.stack([np.linspace(lo, hi, n), np.full(n, edge)], -1)
    gl = [(1.100, 0.0), (1.100, 0.492, 0.03), *[(z, GLASS_X(z)) for z in (1.27, 1.36, 1.47, 1.60, 1.70, 1.80)], (1.985, 0.632, 0.05), (2.008, 0.0)]
    g = C.find(roundpoly(gl, closed=False, step=0.012), TOPV, (9.8, Cb / 2))
    cut = lambda z: C.find([(z, GLASS_X(z))], TOPV, (9.8, Cb / 2))[0]
    k0 = np.argmin(np.abs(g[:, 0] - RAIL_JOIN) + 9 * (g[:, 1] > 12.5))
    g[k0] = cut(RAIL_JOIN)
    join = np.linspace([RAIL_JOIN, edge], g[k0], 8)
    butt = lambda z: (lambda ab: (np.abs(ab[:, 0] - z) > 0.003).astype(float))
    front = np.vstack([lead, side(1.112, RAIL_JOIN - 0.008, 46), join, g[:k0][::-1]])
    front = np.vstack([front[:-1], flip_b(front, C)[::-1][1:]])
    k.add("paint", panel(C, front, da=0.02, db=0.012, depth=0.020, seam=butt(RAIL_JOIN)))
    k1 = np.argmax(g[:, 0] > 1.955)
    lid, turn = lid_seam(C, shut)
    deck = np.vstack([g[k1:][::-1], np.linspace(g[k1], [1.985, edge], 9)[1:-1], [[1.985, edge]], shut[:turn][shut[:turn, 0] > 1.988], lid[::-1]])
    deck = np.vstack([deck[:-1], flip_b(deck, C)[::-1][:-1]])
    k.add("paint", panel(C, deck, gap=0.002, da=0.02, db=0.012, seam=apart(np.vstack([lid, flip_b(lid, C)]))))
    g = np.vstack([g[:-1], flip_b(g, C)[::-1][:-1]])
    gi, _ = _inset_loop(C, g, 0.026)
    k.add("trim", panel(C, _inset_loop(C, g, -0.002)[0], [gi], off=-0.013, gap=0, hole_gap=0, r=0, depth=0, db=0.02, da=0.03))
    bead = np.vstack([q := _inset_loop(C, g, 0.0075)[0], q[:1]])
    k.add("gloss", sweep(C.ev(bead) + C.normal(bead) * -0.0125, rrect(0.0085, 0.007, 0.0034, 4), C.normal(bead)))
    k.add("glass", panel(C, _inset_loop(C, g, 0.016)[0], off=-0.0145, gap=0, r=0, depth=0, da=0.05, db=0.05))
    # heater elements printed on the hatch glass
    for z in np.arange(1.19, 1.90, 0.032):
        w = GLASS_X(z) - 0.034
        x = np.linspace(-w, w, 40)
        ab = np.stack([np.full(40, z), np.interp(-x, -C.ev(np.stack([np.full(400, z), np.linspace(9.5, Cb - 9.5, 400)], -1))[:, 0], np.linspace(9.5, Cb - 9.5, 400))], -1)
        p = C.ev(ab) + C.normal(ab) * -0.0140
        k.add("heater", ribbon(p, C.normal(ab), 0.0011))
    # ---- side glass and black frames
    o = 0.0
    dlo = roundpoly(DLO_TOP[:-1] + [(1.440, 0.899, 0.03), (0.6, 0.8842), (0.0, 0.874), (-0.558, 0.866, 0.004)], step=0.010)
    seamline = [(0.6085, 0.86), (0.560, 1.30)]
    P = Polygon(dlo)
    cut = lambda poly: roundpoly([tuple(q) for q in np.array(poly.exterior.coords)[:-1]], step=0.012)
    left = P.intersection(Polygon([(-1, 0.5), (0.607, 0.5), seamline[0], seamline[1], (0.560, 1.5), (-1, 1.5)]))
    right = P.intersection(Polygon([(2, 0.5), (0.611, 0.5), (0.6125, 0.86), (0.564, 1.30), (0.564, 1.5), (2, 1.5)]))
    dg = roundpoly([(-0.523, 0.902, 0.006), (-0.285, 1.068), (-0.038, 1.236, 0.09), (0.060, 1.262, 0.14), (0.538, 1.265, 0.010), (0.577, 0.9075, 0.008)], step=0.010)
    qg = roundpoly([(0.664, 1.262, 0.012), (0.760, 1.240, 0.2), (0.950, 1.180), (1.200, 1.084), (1.408, 1.003, 0.018), (1.374, 0.9225, 0.018), (0.722, 0.9115, 0.010)], step=0.010)
    fs = lambda p: C.find(p, SY, (5.5, 11.2))
    k.add("trim", panel(C, fs(cut(left)), [fs(dg)], off=-0.0015, gap=0.003, hole_gap=0, r=0.0035, depth=0.012, da=0.03, db=0.02), mirror=True)
    k.add("trim", panel(C, fs(cut(right)), [fs(qg)], off=-0.0015, gap=0.003, hole_gap=0, r=0.0035, depth=0.012, da=0.03, db=0.02), mirror=True)
    wide = lambda loop: fs(np.array(Polygon(loop).buffer(0.012).exterior.coords)[:-1])
    k.add("glass", panel(C, wide(dg), off=-0.010, gap=0, r=0, depth=0, da=0.06, db=0.04), mirror=True)
    k.add("glass", panel(C, wide(qg), off=-0.008, gap=0, r=0, depth=0, da=0.06, db=0.04), mirror=True)
    # gloss B-pillar cover, chrome channel, belt moulding and drip rail
    bp = roundpoly([(0.5715, 1.272, 0.006), (0.640, 1.268, 0.006), (0.698, 0.898, 0.006), (0.614, 0.8965, 0.006)], step=0.012)
    k.add("gloss", panel(C, fs(bp), off=0.0035, gap=0, r=0.0025, depth=0.008, da=0.03, db=0.03), mirror=True)
    ch = line(C, [(-0.550, 0.8755), (0.0, 0.884), (0.603, 0.8942)], SY, (5.5, 9), step=0.02)
    k.add("rubber", sweep(C.ev(ch) + C.normal(ch) * 0.002, rrect(0.007, 0.013, 0.003, 3), C.normal(ch)), mirror=True)
    ch = line(C, [(0.618, 0.8945), (1.43, 0.9085)], SY, (5.5, 9), step=0.02)
    k.add("rubber", sweep(C.ev(ch) + C.normal(ch) * 0.002, rrect(0.007, 0.012, 0.003, 3), C.normal(ch)), mirror=True)
    # ---- fuel door on the right rear quarter only, as on the real car
    fuel_door(k, C, fd)
    return {"door": fs(dg), "quarter": fs(qg), "screen": inner, "hatch": gi}


def fuel_door(k, C, loop):
    """Flap in its opening, with a dark well showing through the gap."""
    k.add("paint", panel(C, loop, gap=0.0034, r=0.0016, depth=0.010, da=0.02, db=0.02))
    p = C.ev(loop)
    c = p.mean(0)
    big = C.find(np.stack([p[:, 2] + np.sign(p[:, 2] - c[2]) * 0.012, p[:, 1] + np.sign(p[:, 1] - c[1]) * 0.012], -1), (2, 1), (3, 7))
    k.add("rubber", panel(C, big, off=-0.011, gap=0, r=0, depth=0, da=0.03, db=0.03))


def apart(shared):
    """Panel seam weight: 0 where the boundary runs along a line shared with another panel."""
    return lambda ab: (np.abs(ab[:, None] - shared[None]).max(-1).min(1) > 1e-7).astype(float)


def _inset_loop(S, ab, d):
    from lib import _inset, _area, _dedupe

    ab = _dedupe(S, ab)
    if _area(ab) < 0:
        ab = ab[::-1]
    return _inset(S, ab, d)


def ribbon(p, n, half):
    t = np.gradient(p, axis=0)
    s = np.cross(n, t)
    s /= np.linalg.norm(s, axis=1, keepdims=True)
    m = len(p)
    v = np.vstack([p - s * half, p + s * half])
    f = [(i, i + 1, m + i + 1, m + i) for i in range(m - 1)]
    q = Part(v, f, np.vstack([n, n]))
    e = np.cross(v[f[0][1]] - v[f[0][0]], v[f[0][3]] - v[f[0][0]])
    if e @ n[0] < 0:
        q.f = [g[::-1] for g in f]
    return q


def flares(k, F, C):
    for which, S in (("F", F), ("R", C)):
        phi = np.r_[0, 0.03, 0.08, np.linspace(0.16, 0.92, 9), 0.965, 1.0]
        hgt = np.interp(phi, [0, 0.03, 0.08, 0.3, 0.6, 0.85, 0.965, 1.0], [-0.002, 0.0045, 0.0065, 0.013, 0.024, 0.0315, 0.0315, 0.027])
        rows = []
        for f_, h in zip(phi, hgt):
            line_ = arch(which, f_)
            ab = S.find(line_, SY, (0, 6.4))
            n = S.normal(ab)
            n[:, 1] *= 0.35  # flares stand out sideways, not along the tumblehome
            n[:, 2] *= 0.5
            n /= np.linalg.norm(n, axis=1, keepdims=True)
            p = S.ev(ab)
            if which == "F":  # the front leg follows the chin panel to the bottom edge
                leg = (p[:, 2] < -1.5) & (p[:, 1] < 0.45)
                p[leg, 2], p[leg, 1] = line_[leg].T  # the fender surface itself ends higher up
                p[leg, 0] = chin(S, p[leg, 1], p[leg, 2])
            rows.append(p + n * h)
        lip = rows[-1].copy()
        for d in (0.004, 0.03):
            q = lip.copy()
            q[:, 0] -= d
            rows.append(q)
        G = np.stack(rows, 1)
        g = Grid(G).orient((0.5, 0.5), (1, 0, 0))
        k.add("flare", split(skin(g, 110, 34)), mirror=True)
        # wheelhouse
        c = arch(which, 1.0)
        zc = -1.32 if which == "F" else 1.295
        n = len(c)
        rows = []
        for x, s in ((0.835, 1.0), (0.80, 1.03), (0.70, 1.03), (0.60, 1.03), (0.52, 0.9), (0.50, 0.1)):
            rows.append(np.stack([np.full(n, x), 0.33 + (c[:, 1] - 0.33) * s, zc + (c[:, 0] - zc) * s], -1))
        G = np.stack(rows, 1)
        g = Grid(G, b=np.arange(6.0)).orient((0.5, 1.5), (0, -1, 0))
        k.add("void", split(skin(g, 60, 17)), mirror=True)


def mouldings(k, F, C):
    m = lambda z: 0.5395 + 0.0165 * (z + 0.5)
    h = lambda z: 0.0565 - 0.001 * z
    def strip(S, z0, z1, end0=0.012, end1=0.012, hi=1.0):
        t, b = m, lambda z: m(z) - h(z)
        loop = roundpoly([(z0, t(z0) - 0.004, 0.002), (z0 + end0, t(z0), 0.003), (z1 - end1, t(z1), 0.003), (z1, t(z1) - 0.004, 0.002), (z1, b(z1), 0.002), (z0, b(z0), 0.002)], step=0.02)
        ab = S.find(loop, SY, (0, 5))
        prof = lambda q: 0.0095 - 0.0045 * smoothstep(0.012, 0.0, m(S.ev(q)[:, 2]) - S.ev(q)[:, 1])
        k.add("trim", panel(S, ab, gap=0, r=0.0022, depth=0.012, offset=prof, da=0.05, db=0.008), mirror=True)
    strip(F, -1.914, -1.660)
    strip(F, -0.985, -0.7205)
    strip(C, -0.7085, 0.6620)
    strip(C, 0.6760, 0.985)
    strip(C, 1.590, 2.124)
    # sill: white step below the doors with a tucked black underside
    zs = np.linspace(-0.905, 0.855, 60)
    ys = np.interp(zs, [-0.905, 0.855], [0.262, 0.283])
    w = W(zs)
    rows = [(w - 0.034, ys + 0.004), (w - 0.012, ys), (w - 0.006, ys - 0.006), (w - 0.006, ys - 0.030), (w - 0.012, ys - 0.036), (w - 0.022, ys - 0.062), (w - 0.040, ys - 0.066), (w - 0.09, ys - 0.066)]
    G = np.stack([np.stack([x, y, zs], -1) for x, y in rows], 1)
    g = Grid(G, b=np.arange(8.0))
    g = Loft(zs, [lambda z, i=i: (np.interp(z, zs, rows[i][0]), np.interp(z, zs, rows[i][1]), z) for i in range(8)], [0.001, 0.003, 0.003, 0.003, 0.003, 0.003, 0.004, 0.01], sub=8)
    g.orient((0, 3), (1, 0, 0))
    k.add("paint", skin(g, 40, 57), mirror=True)
    k.add("rubber", rbox(0.10, 0.05, 1.80, 0.01).move(0.755, 0.205, -0.02), mirror=True)
    # side markers: amber in the front moulding, red on the rear quarters
    am = roundpoly([(-1.857, 0.5215, 0.003), (-1.747, 0.5235, 0.003), (-1.745, 0.4935, 0.003), (-1.857, 0.4915, 0.003)], step=0.01)
    k.add("amber", panel(F, F.find(am, SY, (0, 6)), off=0.0112, gap=0, r=0.0015, depth=0.004, da=0.04, db=0.04), mirror=True)
    rm = roundpoly([(2.045, 0.770, 0.006), (2.104, 0.770, 0.006), (2.108, 0.640, 0.006), (2.052, 0.640, 0.006)], step=0.01)
    rmo = np.array(Polygon(rm).buffer(0.0055).exterior.coords)[:-1][::2]
    k.add("rubber", panel(C, C.find(rmo, SY, (2, 7)), off=0.004, gap=0, r=0.002, depth=0.008, da=0.05, db=0.05), mirror=True)
    k.add("redlens", panel(C, C.find(rm, SY, (2, 7)), off=0.016, gap=0, r=0.004, depth=0.014, da=0.02, db=0.02, offset=lambda q: 0 * q[:, 0]), mirror=True)


def handles(k, F, C):
    fr = roundpoly([(0.420, 0.806, 0.010), (0.592, 0.808, 0.010), (0.602, 0.733, 0.012), (0.428, 0.731, 0.012)], step=0.006)
    pocket = roundpoly([(0.434, 0.776, 0.004), (0.553, 0.777, 0.004), (0.553, 0.742, 0.006), (0.440, 0.741, 0.006)], step=0.006)
    f = lambda p: C.find(p, SY, (3, 7))
    k.add("trim", panel(C, f(fr), [f(pocket)], off=0.0045, gap=0, hole_gap=0, r=0.0028, depth=0.010, da=0.03, db=0.03), mirror=True)
    k.add("void", panel(C, f(np.array(Polygon(pocket).buffer(0.002).exterior.coords)[:-1]), off=0.0012, gap=0, r=0, depth=0, da=0.05, db=0.05), mirror=True)
    lever = roundpoly([(0.434, 0.799, 0.003), (0.556, 0.800, 0.003), (0.556, 0.773, 0.004), (0.434, 0.772, 0.004)], step=0.006)
    k.add("trim", panel(C, f(lever), off=0.0085, gap=0, r=0.0025, depth=0.006, da=0.03, db=0.03), mirror=True)
    q = f([(0.576, 0.7555)])
    p, n = C.ev(q)[0], C.normal(q)[0]
    lock = lathe([(0, 0.0062), (0.0085, 0.0062), (0.0100, 0.0050), (0.0100, -0.002)], 24, "x")
    k.add("chrome", lock.move(*(p + n * 0.003)), mirror=True)
    k.add("void", rbox(0.002, 0.009, 0.0018, 0).move(*(p + n * 0.0092)), mirror=True)


def swept_mirror(k, edge, keys, foot=None, tilt=0.075, lip="paint"):
    """Mirror shell in one piece with its arm. edge is the outline of the glass end, seen from behind, inside +-1.
    Each key is a section (s, centre, half width outwards, half height upwards), from the glass forwards and round
    to the door; the outline turns to an oval on the way. The glass leans in towards the driver by tilt more than the rim."""
    m = len(edge)
    s_, C_, U_, V_ = (A(q, float) for q in zip(*keys))
    q = np.linspace(0, 1, 44)
    c, u, v = (PchipInterpolator(s_, P)(q) for P in (C_, U_, V_))
    a = np.arctan2(edge[:, 1], edge[:, 0])
    oval = np.column_stack([np.cos(a), np.sin(a)])
    sec = []
    for i in range(len(q)):
        w = smoothstep(0.10, 0.60, q[i])
        p = edge * (1 - w) + oval * w
        sec.append(c[i] + p[:, :1] * u[i] + p[:, 1:] * v[i])
    if foot is not None:
        ground = foot(oval)
        for i, t in enumerate(np.linspace(0, 1, 9)):  # flare out on to the door
            j = len(sec) - 9 + i
            sec[j] = sec[j] * (1 - t**2) + ground * t**2
    rim, n = sec[0], np.cross(u[0], v[0])
    n /= np.linalg.norm(n) * np.sign(n[2])
    ring = lambda g, d: c[0] + (rim - c[0]) * g + n * d
    rows = [ring(0.915, -0.016), ring(0.925, 0.0010), ring(0.950, 0.0034), ring(0.980, 0.0028)] + sec
    f = [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for i in range(len(rows) - 1) for j in range(m)]
    body = Part(np.vstack(rows), f)
    k0 = 14 * m  # facing outwards
    t = body.v[[k0, k0 + 1, k0 + m]]
    if np.dot(np.cross(t[1] - t[0], t[2] - t[0]), t[0] - c[10]) < 0:
        body.f = [r[::-1] for r in f]
    k.add(lip, split(body, 50), mirror=True)
    turn = lambda r: r + A([[0, 0, 1.0]]) * (r[:, :1] - c[0, 0]) * tilt
    for mat, g, d in (("trim", 0.920, -0.0095), ("mirror", 0.888, -0.0075)):
        rings = [turn(ring(g * t, d)) for t in (1, 0.93, 0.8, 0.6, 0.35)]  # rings keep the baked light even across the glass
        if np.sum(np.cross(rings[0], np.roll(rings[0], -1, 0)), 0)[2] < 0:
            rings = [r[::-1] for r in rings]
        grid = [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for i in range(4) for j in range(m)]
        k.add(mat, Part(np.vstack(rings), grid + [tuple(range(4 * m, 5 * m))]), mirror=True)
    return sec


def mirrors(k):
    """Door mirrors: a tapered box on a thick plate at the front corner of the door. The front sweeps back to the tip."""
    TOP, BOTTOM, TIP = 0.956, 0.842, 0.992
    side_x = lambda y: np.interp(y, [0.840, 0.870, 0.900, 0.930, 0.970], [0.806, 0.799, 0.789, 0.776, 0.757])  # door skin and sail plate
    root = lambda y: side_x(y) + 0.013
    # slices from the front edge at the door to the glass; the outer end of each slice draws the front face
    zs = np.r_[-0.606, -0.602, np.linspace(-0.594, -0.506, 9), -0.498, -0.491, -0.484, -0.476, -0.467, -0.455, -0.446]
    ends = smooth1([-0.606, -0.602, -0.594, -0.506, -0.490, -0.474, -0.455, -0.446], [0.822, 0.832, 0.843, 0.957, 0.975, 0.986, TIP, TIP], 0.004, 0.001)
    sec = []
    for z in zs:
        t = (z - zs[0]) / (zs[-1] - zs[0])
        w = ends(z) - 0.800
        y0, y1 = BOTTOM + 0.004 * (1 - t), TOP - 0.010 * (1 - t) ** 2
        q = rrect(w, y1 - y0, min(0.013, 0.42 * w), 5)
        u, y = q[:, 0] / w + 0.5, q[:, 1] + (y0 + y1) / 2
        h = (y - y0) / (y1 - y0)
        out = 0.800 + w - 0.014 * h  # the tip leans in towards the top
        x = root(y) * (1 - u) + out * u
        y = y + 0.020 * (1 - h) * (1 - u) ** 1.5 - 0.004 * h * u  # the underside rises towards the door
        sec.append(np.stack([x, y, z + 0.09 * (x - 0.80) * t ** 2], -1))
    n, m = len(sec), len(sec[0])
    v = np.vstack(sec)
    f = [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for i in range(n - 1) for j in range(m)]
    f.append(tuple(range(m))[::-1])
    # recessed rim round the glass
    rim = sec[-1]
    c = (rim.max(0) + rim.min(0)) / 2
    size = np.ptp(rim, axis=0)
    ring = lambda d, back: c + (rim - c) * A([1 - 2 * d / size[0], 1 - 2 * d / size[1], 1 - 2 * d / size[0]]) - A([0, 0, back])
    loops = [ring(0.0015, -0.0012), ring(0.0055, -0.0012), ring(0.0075, 0.001), ring(0.0085, 0.012)]
    last = (n - 1) * m
    for r in loops:
        k0 = len(v)
        v = np.vstack([v, r])
        f += [(last + j, last + (j + 1) % m, k0 + (j + 1) % m, k0 + j) for j in range(m)]
        last = k0
    k.add("trim", split(Part(v, f), 40), mirror=True)
    k.add("mirror", Part(loops[-1] + A([0, 0, 0.001]), [tuple(range(m))]), mirror=True)
    # mounting plate, a little larger than the foot of the shell, and the sail plate in the corner of the glass
    foot = roundpoly([(-0.616, 0.846, 0.012), (-0.616, 0.950, 0.010), (-0.440, 0.965, 0.008), (-0.436, 0.846, 0.014)], step=0.008)
    lay = lambda d, g: np.stack([side_x(foot[:, 1]) + d, 0.905 + (foot[:, 1] - 0.905) * g, -0.526 + (foot[:, 0] + 0.526) * g], -1)
    rows = [lay(-0.065, 1.0), lay(0.010, 1.0), lay(0.0135, 0.985), lay(0.0145, 0.960)]
    m = len(foot)
    f = [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for i in range(3) for j in range(m)]
    f.append(tuple(range(3 * m, 4 * m)))
    a = np.roll(foot, -1, 0)
    if (foot[:, 0] * a[:, 1] - a[:, 0] * foot[:, 1]).sum() > 0:  # seen from outside, the loop has to run the other way
        f = [q[::-1] for q in f]
    k.add("rubber", split(Part(np.vstack(rows), f), 40), mirror=True)
    k.add("trim", split(plaque([(0.790, 0.878, -0.552), (0.786, 0.878, -0.415), (0.7600, 0.952, -0.455), (0.7665, 0.938, -0.520)], (-0.02, 0, 0))), mirror=True)


def plan(ts, xs, zs, sig=0.028):
    x, z = smooth1(ts, xs, sig), smooth1(ts, zs, sig)
    return lambda a: (np.sign(a) * x(np.abs(a)), z(np.abs(a)))


def path_row(P, y, inset=0.0, Q=None, w=0.0, out=1.0):
    """Loft row following plan path P at height y, set back from it by inset metres."""

    def f(a):
        x, z = P(a)
        e = 1e-3
        x0, z0 = P(a - e)
        x1, z1 = P(a + e)
        l = np.hypot(x1 - x0, z1 - z0)
        nx, nz = out * (z1 - z0) / l, -out * (x1 - x0) / l
        d = inset(a) if callable(inset) else inset
        return x - nx * d, (y(a) if callable(y) else y + 0 * a), z - nz * d

    return f


def fascia(k, F):
    T = [0, 0.28, 0.52, 0.65, 0.745, 0.83, 0.91, 1.0]
    def surround(d=0.0):
        """Plan of the lamp surround, set in by d; the corner keeps its radius instead of folding."""
        x, z = A([0, 0.30, 0.55, 0.699, 0.761, 0.773, 0.788, 0.797]), A([-2.205, -2.203, -2.190, -2.175, -2.163, -2.120, -2.005, -1.921])
        x[:4] *= (x[4] - d) / x[4]
        z[5:] = z[7] + (z[5:] - z[7]) * (z[7] - z[4] - d) / (z[7] - z[4])
        x[4:] -= d
        z[:5] += d
        return plan([0, 0.30, 0.55, 0.70, 0.765, 0.80, 0.91, 1.0], x, z, 0.015)
    Lp = surround()
    # face and backing keep the path parameter of the outer edge
    Li, Lb = surround(0.012), surround(0.055)
    Bp = plan(T, [0, 0.30, 0.55, 0.700, 0.783, 0.811, 0.818, 0.818], [-2.312, -2.309, -2.295, -2.272, -2.215, -2.140, -2.02, -1.921])
    Rp = plan(T, [0, 0.30, 0.55, 0.680, 0.755, 0.785, 0.797, 0.801], [-2.168, -2.166, -2.155, -2.140, -2.10, -2.05, -1.99, -1.924])
    Dp = plan(T, [0, 0.30, 0.55, 0.690, 0.775, 0.806, 0.817, 0.820], [-2.192, -2.190, -2.178, -2.160, -2.12, -2.065, -2.0, -1.924])

    row = path_row

    aa = np.linspace(-1, 1, 361)
    # black surround above the lamps
    # it slopes forward from under the paint; along the side the slope runs out to nothing
    back = lambda a: smoothstep(0.78, 0.97, np.abs(a))
    join = lambda a: trim_line(Lp(a)[1])
    brow = lambda a: 0.5900 + (join(a) - 0.0015 - 0.5900) * back(a)
    under, deep = surround(0.026), surround(0.050)
    def lean(a):  # the slope narrows to 8 mm along the side
        t = back(a)
        return tuple(u + (v - u) * t for u, v in zip(row(under, join)(a), row(Lp, join, 0.008)(a)))
    hd = Loft(aa, [row(deep, lambda a: join(a) + 0.001), lean, row(Lp, brow, lambda a: 0.003 - 0.002 * back(a)), row(Lp, 0.5640, -0.002), row(Lp, 0.5560, -0.002), row(surround(0.030), 0.5545)],
              [0.01, 0.004, 0.0045, 0.004, 0.0025, 0.004], sub=8).orient((0, 2.5), (0, 0, -1))
    # behind the indicator the same surface carries straight on down to the bumper
    end = 0.905
    side_ = Loft(aa[aa > 0.84], [row(deep, lambda a: join(a) + 0.001), lean, row(Lp, brow, lambda a: 0.003 - 0.002 * back(a)), row(Lp, 0.5640, -0.002), row(Lp, 0.4600, -0.002)],
                 [0.01, 0.004, 0.0045, 0.004, 0.004], sub=8).orient((0.95, 3), (1, 0, 0))
    top = skin(hd, 236, 41, (-end, end))
    k.add("gloss", top)
    n, m = 16, 33
    q = skin(side_, n, m, (end, 1.0), (0, 4))
    q.v[:25], q.n[:25] = top.v[-41:-16], top.n[-41:-16]  # shares its seam with the brow
    k.add("gloss", q, mirror=True)
    for e, d in ((q.v[24:m], 1), (q.v[-m:], -1)):  # returns at the lens and at the fender
        w = [e - A([0.004 * j, 0, 0]) for j in range(4)]
        g = Grid(np.stack(w, 1))
        g.orient((0.5, 0.5), (0, 0, -d))
        k.add("gloss", skin(g, len(e), 2), mirror=True)
    # lamp and grille plane, recessed behind the surround
    face = Loft(aa, [row(Li, 0.572), row(Li, 0.52), row(Li, 0.468)], [0, 0.02, 0], sub=6).orient((0, 1), (0, 0, -1))
    ax = lambda x: np.interp(x, Li(aa)[0], aa)  # path parameter at a given half-width
    def rect(a0, a1, y0, y1, r=0.004, step=0.01):
        # face coordinates: a along the path, b from y
        q = roundpoly([(a0, y1, r), (a1, y1, r), (a1, y0, r), (a0, y0, r)], step=step)
        return np.stack([q[:, 0], (0.572 - q[:, 1]) / 0.052], -1)
    k.add("void", skin(Loft(aa, [row(Lb, 0.575), row(Lb, 0.465)], [0, 0], sub=4).orient((0, 0.5), (0, 0, -1)), 160, 4))
    lit = 0.557, 0.482
    # amber indicator wraps the corner; clear lamp and grille sit inboard
    ambers = rect(ax(0.652), 0.905, lit[1], lit[0], step=0.006)
    k.add("gloss", panel(face, rect(ax(0.4385), 0.91, 0.476, 0.563), [ambers, rect(ax(0.4445), ax(0.6425), lit[1], lit[0], step=0.006)], gap=0, hole_gap=0, r=0.001, depth=0.03, da=0.02, db=0.02), mirror=True)
    k.add("amber", panel(face, ambers, off=0.0045, gap=0.0014, r=0.003, depth=0.012, da=0.012, db=0.012), mirror=True)
    clear = rect(ax(0.4445), ax(0.6425), lit[1], lit[0], step=0.006)
    k.add("clearlens", panel(face, clear, off=0.003, gap=0.0014, r=0.003, depth=0.012, da=0.012, db=0.012), mirror=True)
    cr, _ = _inset_loop(face, clear, 0.0045)
    k.add("chrome", panel(face, clear, [cr], off=0.0036, gap=0.001, hole_gap=0, r=0.001, depth=0.004, da=0.05, db=0.05), mirror=True)
    for (lens, mat, x0, x1) in (("amber", "amberback", 0.655, 0.74), ("clear", "reflector", 0.447, 0.640)):
        bowl(k, face, ax, x0, x1, lit, mat)
    grille(k, face, ax, lit)
    # ledge below the lamps, black impact strip and lower valance
    def meet(f, y, out):
        """Bring a row round to the fender: at the joint it runs at height y, out metres proud of the body side."""
        def g(a):
            q, w = f(a), smoothstep(0.66, 0.96, np.abs(a))
            z = q[2] + (-1.9212 - f(A([1.0]))[2][0]) * smoothstep(0.85, 1.0, np.abs(a))  # every row ends on one straight joint
            return q[0] * (1 - w) + np.sign(a) * (chin(F, y, z) + out) * w, q[1] * (1 - w) + y * w, q[2] * (1 - w) + z * w
        return g

    bp = Loft(aa, [row(Lp, 0.4775, 0.045), row(Lp, 0.4765, 0.004), meet(row(Bp, 0.4715, 0.012), 0.4715, 0.0040), meet(row(Bp, 0.4650, 0.001), 0.4650, 0.0095), meet(row(Bp, 0.4375, 0.0), 0.4375, 0.0095), meet(row(Bp, 0.4310, 0.0042), 0.4310, 0.0060),
               meet(row(Bp, 0.4245, 0.0005), 0.4245, 0.0095), meet(row(Bp, 0.3860, 0.003), 0.3860, 0.0085), meet(row(Bp, 0.3765, 0.011), 0.3765, 0.0030), meet(row(Bp, 0.3745, 0.040), 0.3745, -0.020)],
              [0.004, 0.012, 0.007, 0.006, 0.0026, 0.0024, 0.0026, 0.006, 0.004, 0.003], sub=8).orient((0, 5), (0, 0, -1))
    k.add("trim", skin(bp, 300, 73))
    for s in (0, -1):  # returns that close the ends towards the fender
        e = bp.ev(np.stack([np.full(80, aa[s]), np.linspace(bp.b[1], bp.b[-1], 80)], -1))
        turn = Grid(np.stack([e - A([np.sign(aa[s]) * 0.030, 0, 0]) * t for t in np.linspace(0, 1, 5)], 1)).orient((0.5, 0.5), (0, 0, 1))
        k.add("trim", split(skin(turn, 80, 3), 40))
    kk = lambda a: 1 - smoothstep(0.66, 0.99, np.abs(a))  # the scoop fades out along the sides
    def mix(P, y, inset, t, end):
        """The scoop in front; round the corner the section leans evenly from the bumper back to the chin."""
        f, g0, g1 = row(P, y, inset), row(Bp, y, 0.012), row(Dp, y, 0.0)
        def g(a):
            u, p, q, m = f(a), g0(a), g1(a), kk(a)
            return u[0] * m + (p[0] * (1 - t) + q[0] * t) * (1 - m), u[1], u[2] * m + (p[2] * (1 - t) + q[2] * t) * (1 - m)
        return meet(g, end, 0)
    def shrink(y, d):  # the turned-under edge; a plain inset would fold over itself in the corner
        return lambda a: (Dp(a)[0] * (1 - d / 0.82), y + 0 * a, Dp(a)[1] + d * (1 - smoothstep(0.70, 0.95, np.abs(a))))
    va = Loft(aa, [meet(row(Bp, 0.3770, 0.030), 0.3770, -0.020), meet(row(Bp, 0.3735, 0.014), 0.3735, -0.0015), meet(row(Bp, 0.3680, 0.0125), 0.3680, 0), mix(Bp, 0.3380, 0.036, 0.35, 0.3380), mix(Bp, 0.3250, 0.058, 0.50, 0.3250),
                   mix(Rp, 0.3080, 0.004, 0.65, 0.3080), mix(Rp, 0.2700, 0.0, 0.88, 0.2700), mix(Rp, 0.2520, -0.003, 0.96, 0.2520), meet(row(Dp, 0.2380, 0.001), 0.2390, 0), meet(row(Dp, 0.2150, 0.0), 0.2170, 0),
                   meet(shrink(0.2010, 0.012), 0.2045, -0.008), meet(shrink(0.1985, 0.040), 0.2025, -0.035)],
              [0.003, 0.003, 0.006, 0.010, 0.012, 0.010, 0.014, 0.012, 0.007, 0.007, 0.006, 0.006], sub=10).orient((0, 6), (0, 0, -1))
    B = 11.0
    f = lambda p, step=0.012: va.find(roundpoly(p, step=step), (0, 1), (4, 8.6))
    mid = f([(-0.372, 0.302, 0.008), (0.372, 0.302, 0.008), (0.388, 0.257, 0.010), (-0.388, 0.257, 0.010)])
    out = f([(0.455, 0.300, 0.008), (0.590, 0.299, 0.010), (0.603, 0.260, 0.010), (0.442, 0.258, 0.008)])
    ol = np.vstack([np.stack([np.linspace(-1, 1, 240), np.full(240, 0.0)], -1), np.stack([np.full(60, 1.0), np.linspace(0, B, 60)], -1)[1:], np.stack([np.linspace(1, -1, 240), np.full(240, B)], -1)[1:], np.stack([np.full(60, -1.0), np.linspace(B, 0, 60)], -1)[1:-1]])
    k.add("paint", panel(va, ol, [mid, out, flip_a(out)], gap=0.002, hole_gap=0, r=0.0025, depth=0.022, da=0.016, db=0.010))
    k.add("void", rbox(1.36, 0.085, 0.02, 0.0).move(0, 0.282, -2.085))
    for y in (0.268, 0.281, 0.294):
        k.add("trim", rbox(0.80, 0.0045, 0.030, 0.0012, 1).move(0, y, -2.128))
        k.add("trim", rbox(0.18, 0.0045, 0.030, 0.0012, 1).move(0.52, y, -2.105), mirror=True)
    for x in (-0.13, 0.13):
        k.add("paint", rbox(0.026, 0.07, 0.036, 0.004, 2).move(x, 0.281, -2.1455))
    # chin panel: the fender's lower part ahead of the wheel, down to the bottom edge
    leg = arch("F", 0.25)
    leg = leg[:np.argmax(leg[:, 1] > 0.56)]
    ys = np.r_[np.linspace(CHIN_TOP - 0.001, 0.2170, 40), 0.2120, 0.2080, 0.2045, 0.2028, 0.2025, 0.2025]
    dx = np.r_[np.zeros(40), 0.0010, 0.0035, 0.0080, 0.0140, 0.0400, 0.1000]
    t = np.linspace(0, 1, 16)
    rows = []
    for y, d in zip(ys, dx):
        z = -1.9190 + (np.interp(y, leg[:, 1], leg[:, 0]) + 1.9190) * t
        rows.append(np.stack([chin(F, y, z) - d, np.full(16, y), z], -1))
    e = Grid(np.stack(rows, 1)).orient((0.5, 0.3), (1, 0, 0))
    k.add("paint", split(skin(e, 16, 91), 60), mirror=True)
    edge = np.stack([r[0] for r in rows[:-1]])
    turn = Grid(np.stack([edge - A([0.022, 0, 0]) * u for u in np.linspace(0, 1, 5)], 1)).orient((0.5, 0.5), (0, 0, -1))
    k.add("paint", split(skin(turn, 60, 3), 40), mirror=True)
    return Lp


def flip_a(ab):
    q = A(ab).copy()
    q[:, 0] *= -1
    return q[::-1]


def bowl(k, face, ax, x0, x1, lit, mat):
    """Reflector with a bulb behind a lens."""
    a0, a1 = ax(x0), ax(x1) if x1 < 0.73 else 0.90
    n, m = 34, 18
    u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, m), indexing="ij")
    ab = np.stack([a0 + (u + 1) / 2 * (a1 - a0), (0.572 - (lit[1] + (v + 1) / 2 * (lit[0] - lit[1]))) / 0.052], -1).reshape(-1, 2)
    d = 0.034 * (1 - np.clip(0.75 * np.abs(u) ** 2.6 + 0.5 * np.abs(v) ** 2.4, 0, 1)) + 0.002
    p = face.ev(ab) - face.normal(ab) * d.reshape(-1, 1)
    g = Grid(p.reshape(n, m, 3)).orient((0.5, 0.5), (0, 0, -1))
    k.add(mat, skin(g, 40, 20), mirror=True)
    c = face.ev([[(a0 + a1) / 2, 1.0]])[0]
    nn = face.normal([[(a0 + a1) / 2, 1.0]])[0]
    k.add("bulb", lathe([(0, 0.012), (0.005, 0.010), (0.0065, 0.004), (0.005, -0.004), (0.003, -0.012)], 14).move(*(c - nn * 0.022)), mirror=True)


def grille(k, face, ax, lit):
    """Pressed hexagonal mesh between the lamps."""
    pitch, r = 0.0132, 0.0132 / math.sqrt(3)
    parts = []
    w = 0.432
    ymin, ymax = lit[1] - 0.002, lit[0] + 0.002
    j = 0
    y = ymin
    while y <= ymax:
        x = -w + (pitch / 2 if j % 2 else 0)
        while x <= w:
            t = (np.arange(6) + 0.5) * math.pi / 3
            o = np.stack([x + r * np.cos(t), y + r * np.sin(t)], -1)
            i_ = np.stack([x + (r - 0.0019) * np.cos(t), y + (r - 0.0019) * np.sin(t)], -1)
            def at(q, d):
                ab = np.stack([np.interp(q[:, 0], face.G[:, 6, 0], face.a), (0.572 - np.clip(q[:, 1], ymin, ymax)) / 0.052], -1)
                return face.ev(ab) - face.normal(ab) * d
            v = np.vstack([at(o, 0.004), at(i_, 0.0055), at(i_, 0.020)])
            f = []
            for a in range(6):
                b = (a + 1) % 6
                f += [(a, 6 + a, 6 + b, b), (6 + a, 12 + a, 12 + b, 6 + b)]
            parts.append(Part(v, f))
            x += pitch
        y += r * 1.5
        j += 1
    V, Fc, c = [], [], 0
    for p in parts:
        V.append(p.v)
        Fc += [tuple(i + c for i in q) for q in p.f]
        c += len(p.v)
    k.add("trim", split(Part(np.vstack(V), Fc), 30))
    k.add("gold", lettering("TOYOTA", 0.0135, 0.0012).xf(rot((0, 1, 0), 180)).move(-0.345, 0.512, -2.2045))


def lettering(text, size, depth, font="C:/Windows/Fonts/arialbd.ttf", spacing=1.0):
    c = bpy.data.curves.new("t", "FONT")
    c.body = text
    c.font = bpy.data.fonts.load(font, check_existing=True)
    c.size, c.align_x, c.space_character = size * 1.39, "CENTER", spacing
    c.extrude, c.resolution_u = depth / 2, 3
    o = bpy.data.objects.new("t", c)
    bpy.context.scene.collection.objects.link(o)
    me = o.to_mesh()
    p = Part([tuple(v.co) for v in me.vertices], [tuple(f.vertices) for f in me.polygons])
    o.to_mesh_clear()
    bpy.data.objects.remove(o)
    return p


# ------------------------------------------------------------------ rear
T8 = [0, 0.28, 0.52, 0.65, 0.745, 0.83, 0.91, 1.0]
LEAN = smooth1([0.50, 0.585, 0.65, 0.70, 0.75, 0.80, 0.83, 0.90, 0.95], [0.028, 0.021, 0.010, 0.0, -0.009, -0.018, -0.022, -0.026, -0.036], 0.015, 0.002)
SHUT = smooth1([0.35, 0.586, 0.66, 0.80, 0.84, 0.87, 0.895, 0.915, 0.95], [2.091, 2.131, 2.143, 2.137, 2.130, 2.122, 2.113, 2.103, 2.090], 0.008, 0.002)
SIDE_X = lambda y: 0.802 + D(y)
DECK = lambda x: 0.9335 - 0.0085 * (np.abs(x) / 0.735) ** 2.3


def rear_path(y):
    base = plan(T8, [0, 0.30, 0.55, 0.680, 0.752, 0.781, 0.793, 0.797], [2.232, 2.230, 2.221, 2.209, 2.189, 2.171, 2.156, 2.142])

    def f(a):
        x, z = base(a)
        s = smoothstep(0.78, 1.0, np.abs(a))
        x = x * (1 + (SIDE_X(y) / SIDE_X(0.70) - 1) * smoothstep(0.3, 0.8, np.abs(a)))
        return x, z + LEAN(y) * (1 - s) + (SHUT(y) - 2.142) * s

    return f


def outline_path(pts):
    """Stroke segments of the SUPRA script as closed polygons."""
    return [Polygon(p) for p in pts]


def supra_letters():
    """Outlines of the factory tailgate script in metres, centred, sitting on y = 0."""
    # millimetres from the left end and up from the base line; a third number rounds the corner
    glyphs = [
        [(245, 47), (245, 35.5), (57, 35, 3.4), (57, 27.5, 3.4), (247, 27, 12.5), (247, 0, 12.5), (3, 0), (3, 12), (187, 12, 3.4), (187, 20, 3.4), (0, 20.5, 12.5), (0, 46, 12.5)],
        [(270, 47), (330, 47), (330, 0), (270, 0, 12)],
        [(336, 11), (453, 11, 4.5), (453, 47), (514, 47), (514, 0, 13), (336, 0)],
        [(540, 47), (601, 47), (601, 0), (540, 0)],
        [(607, 47), (795, 47, 14.5), (795, 16.5, 14.5), (607, 16.5), (607, 26.5), (736, 26.5, 5.4), (736, 37.5, 5.4), (607, 37.5)],
        [(819, 47), (880, 47), (880, 0), (819, 0)],
        [(886, 47), (1074, 47, 14), (1074, 19.5, 11), (1059, 19.5), (1082, 0), (1018, 0), (1002, 16.5), (886, 16.5), (886, 27), (1014, 27, 5.4), (1014, 38, 5.4), (886, 38)],
        [(1098, 0), (1098, 47, 14), (1157, 47), (1157, 0)],
        [(1163, 47), (1346, 47, 17), (1346, 0), (1293, 0), (1293, 16), (1163, 16), (1163, 26), (1291, 26), (1291, 36.5, 7), (1163, 36.5)],
    ]
    return [Polygon(roundpoly([((q[0] - 673) / 1000, q[1] / 1000, *(r / 1000 for r in q[2:])) for q in g], step=0.003)) for g in glyphs]


def tail_surface(C):
    """Lid and lamp panel: the hatch surface rolled over into the upright tail."""
    aa = np.linspace(-1, 1, 361)
    row = path_row
    top_y = lambda x, z: C.ev(C.find(np.stack([np.minimum(z, 2.18), np.minimum(np.abs(x), 0.70)], -1), TOPV, (9.6, C.b[-1] / 2)))[:, 1]

    def deck(inset, dy=None):
        base = rear_path(0.93)
        def f(a):
            x, z = base(a)
            e = 1e-3
            x0, z0 = base(a - e); x1, z1 = base(a + e)
            l = np.hypot(x1 - x0, z1 - z0)
            nx, nz = -(z1 - z0) / l, (x1 - x0) / l
            x, z = x - nx * inset, z - nz * inset
            if dy is not None:
                return x, DECK(x) - dy, z
            return x, top_y(x, z) + DECK(x) - DECK(np.minimum(np.abs(x), 0.70)), z
        return f
    def at(y):
        P = rear_path(y)
        return lambda a: (P(a)[0], y + 0 * a, P(a)[1])
    ys = [0.900, 0.83, 0.80, 0.70, 0.60, 0.575]
    Q = Loft(aa, [deck(0.085), deck(0.030), deck(0.001, 0.0015)] + [at(y) for y in ys], [0.03, 0.02, 0.010, 0.012, 0.04, 0.03, 0.04, 0.03, 0.02], sub=12).orient((0, 6), (0, 0, 1))
    return Q


def shut_line(C):
    """Gap between tailgate and quarter panel on the cabin surface: down the roof rail, round
    the shoulder in one bend and down the side to the lamp panel."""
    b = np.linspace(3.6, RAIL, 700)
    p = C.ev(np.stack([np.full(700, 2.09), b], -1))
    down = np.r_[np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1)[::-1])[::-1], 0]  # metres below the rail
    at = lambda y: float(np.interp(y, p[:, 1], down))
    q = roundpoly([(1.112, 0.0), (2.090, 0.0, 0.034), (2.121, at(0.870), 0.10), (2.138, at(0.794))], closed=False, step=0.006)
    return np.stack([q[:, 0], np.interp(q[:, 1], down[::-1], b[::-1])], -1)


def lid_seam(C, shut):
    """The hidden joint in the tailgate skin, from the middle to the shut line, and where it meets that."""
    x = C.ev(shut)
    turn = int(np.argmax((shut[:, 0] > 2.05) & (x[:, 0] > 0.7200)))
    p = x[turn]
    lid = LID_SEAM[LID_SEAM[:, 1] < 0.680]
    lid = np.vstack([lid, np.linspace(lid[-1], [p[2], p[0]], 6)[1:]])
    ab = C.find(lid, TOPV, (9.0, C.b[-1] / 2))
    ab[-1] = shut[turn]
    return ab, turn


def lid_surface(C):
    """Tailgate skin behind the seam. It is the cabin surface itself, run on past the end of the
    quarter panel and rounded over into the upright face, so both sides of the gap agree."""
    X0, Y0 = 0.60, 0.77
    zs, th = np.linspace(2.0, 2.185, 60), np.linspace(-0.05, 1.70, 260)
    b = np.linspace(3.0, C.b[-1] / 2, 1500)
    R = []
    for z in zs:
        p = C.ev(np.stack([np.full(1500, z), b], -1))
        t = np.arctan2(p[:, 0] - X0, p[:, 1] - Y0)
        o = np.argsort(t)
        R.append(np.interp(th, t[o], np.hypot(p[:, 0] - X0, p[:, 1] - Y0)[o]))
    side = RectBivariateSpline(zs, th, A(R), kx=3, ky=3)
    xs = np.linspace(0, 0.66, 60)
    zz, xx = np.meshgrid(zs, xs, indexing="ij")
    crown = RectBivariateSpline(zs, xs, C.ev(C.find(np.stack([zz.ravel(), xx.ravel()], -1), TOPV, (9.6, C.b[-1] / 2)))[:, 1].reshape(60, 60))
    base = CubicSpline([0, 0.30, 0.55, 0.68, 0.74, 0.82], [2.2330, 2.2308, 2.2212, 2.2082, 2.1985, 2.1815], bc_type=((1, 0.0), "not-a-knot"))

    def on(f, z, q):  # carried on in a straight line behind the last section
        z0 = np.clip(z, zs[0], 2.175)
        return f.ev(z0, q) + (z - z0) * f.ev(np.full_like(z0, 2.170), q, dx=1)

    def outside(p):
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        t = np.arctan2(x - X0, y - Y0)
        hull = np.where(x > X0, np.hypot(x - X0, y - Y0) - on(side, z, np.clip(t, 0, 1.70)), y - on(crown, z, np.minimum(x, 0.66)))
        back = (z - base(np.minimum(x, 0.84)) - LEAN(y)) * 0.97
        r = 0.017 + 0.031 * smoothstep(0.45, 1.25, np.where(x > X0, t, 0))
        u, v = np.maximum(hull + r, 0), np.maximum(back + r, 0)
        return np.minimum(np.maximum(hull, back), -r) + np.where(np.maximum(hull, back) > -r, (u**2.2 + v**2.2) ** (1 / 2.2), 0)
    # rays from a core line inside the tail: up at first, then level and down the face
    core = roundpoly([(-0.030, 2.105), (0.0, 2.105), (0.676, 2.095, 0.030), (0.676, 2.030)], closed=False, step=0.0015)
    core = np.stack([gaussian_filter1d(core[:, i], 5, mode="nearest") for i in (0, 1)], -1)
    core = np.vstack([[(0.0, core[np.argmax(core[:, 0] > 0), 1])], core[core[:, 0] > 0.0007]])
    d = np.gradient(core, axis=0)
    out = np.stack([-d[:, 1], d[:, 0]], -1)
    out /= np.linalg.norm(out, axis=1, keepdims=True)
    out[0] = (0, 1)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(core, axis=0), axis=1))]
    lift = np.r_[np.linspace(0, np.pi / 2, 46), np.full(18, np.pi / 2)]
    y = np.r_[np.full(46, 0.855), np.linspace(0.855, 0.785, 19)[1:]]
    O = np.stack(np.broadcast_arrays(core[:, None, 0], y[None], core[:, None, 1]), -1)
    D = np.stack(np.broadcast_arrays(out[:, None, 0] * np.sin(lift), np.cos(lift)[None], out[:, None, 1] * np.sin(lift)), -1)
    lo, hi = np.zeros(O.shape[:2]), np.full(O.shape[:2], 0.25)
    for _ in range(34):
        m = (lo + hi) / 2
        o = outside(O + D * m[..., None]) > 0
        lo, hi = np.where(o, lo, m), np.where(o, m, hi)
    G = O + D * ((lo + hi) / 2)[..., None]
    G = np.concatenate([G[:0:-1] * A([-1, 1, 1]), G])
    return Grid(G, np.r_[-s[:0:-1], s], np.r_[np.linspace(0, 1, 46), np.linspace(1, 2, 19)[1:]]).orient((0, 1.5), (0, 0, 1))


def nearest(S, P, tol=0.0015):
    """Parameters of the points of S closest to P."""
    P = A(P, float)
    k = cKDTree(S.G.reshape(-1, 3)).query(P)[1]
    ab = np.stack([S.a[k // len(S.b)], S.b[k % len(S.b)]], -1)
    for _ in range(12):
        r, u, v = P - S.ev(ab), S.ev(ab, 1, 0), S.ev(ab, 0, 1)
        E, F, G = (u * u).sum(1), (u * v).sum(1), (v * v).sum(1)
        ru, rv = (r * u).sum(1), (r * v).sum(1)
        det = E * G - F * F + 1e-15
        ab = ab + np.clip(np.stack([(ru * G - rv * F) / det, (E * rv - F * ru) / det], -1), -0.05, 0.05)
        ab = np.clip(ab, [S.a[0], S.b[0]], [S.a[-1], S.b[-1]])
    far = np.linalg.norm(P - S.ev(ab), axis=1).max()
    assert far < tol, f"tailgate and quarter panel are {far * 1000:.1f} mm apart"
    return ab


LID_FOOT = 0.803


def lid_outline(C, L):
    """Right half of the rear skin: seam, shut line, and the bottom edge back to the middle. Also the row counts."""
    shut = shut_line(C)
    seam, turn = lid_seam(C, shut)
    p = C.ev(shut[turn:])
    p = p[p[:, 1] > LID_FOOT + 0.002]
    top, side = nearest(L, C.ev(seam)), nearest(L, p)
    top[0, 0] = 0
    b = 1 + (0.855 - LID_FOOT) / 0.070
    foot = np.stack([np.linspace(side[-1, 0], 0, 130), np.full(130, b)], -1)
    return top, side[1:], foot


def tail(k, C):
    Q = tail_surface(C)
    L = lid_surface(C)
    fnd = lambda p: L.find(p, (0, 1), (0.6, 2.0))
    # tailgate: the rounded edge and the upright face
    top, side, foot = lid_outline(C, L)
    half = np.vstack([top, side, foot])
    loop = np.vstack([half, (half * A([-1, 1]))[::-1][1:-1]])
    k.add("paint", panel(L, loop, da=0.014, db=0.008, seam=apart(np.vstack([top, top * A([-1, 1])]))))
    # script on the panel, stroked outline with a faint fill
    let = supra_letters()
    ox, oy = 0.0, 0.8315
    for p in let:
        p = shapely.affinity.translate(p, ox, oy) if hasattr(shapely, "affinity") else p
        ext = np.array(p.exterior.coords)[:-1]
        o = roundpoly([tuple(q) for q in ext], step=0.004)
        i = np.array(Polygon(o).buffer(-0.0027).exterior.coords)[:-1]
        k.add("decal", panel(L, fnd(o), [fnd(i)], off=0.0010, gap=0, hole_gap=0, r=0, depth=0, da=0.02, db=0.02))
        k.add("decalfill", panel(L, fnd(i), off=0.0008, gap=0, r=0, depth=0, da=0.02, db=0.02))
    txt = lettering("TOYOTA", 0.0135, 0.0004)
    txt.v[:, 0] *= 0.088 / np.ptp(txt.v[:, 0])
    txt = txt.move(0.555, 0.8215, 0)
    z = L.ev(fnd(txt.v[:, :2]))[:, 2]
    txt.v[:, 2] = z + 0.0010
    k.add("decal", txt)
    c = L.ev(fnd([(0.0, 0.862)]))[0]
    tilt = rot((1, 0, 0), 14)
    k.add("chrome", lathe([(0, 0.006), (0.0095, 0.006), (0.0135, 0.0045), (0.0145, 0.0), (0.0145, -0.004)], 32).xf(tilt).move(*c))
    k.add("void", rbox(0.0022, 0.011, 0.002, 0).xf(tilt).move(*(c + A([0, -0.0015, 0.0062]))))
    # ---- lamp panel
    y2a = lambda y: Q.find([(0.3, y)], (0, 1), (3, 8.0))[0, 1]
    ax = lambda x: Q.find([(x, 0.70)], (0, 1), (3, 8))[0, 0]
    b0, b1 = y2a(0.797), y2a(0.594)
    def rect(a0, a1, y0, y1, r=0.05, step=0.012):
        q = roundpoly([(a0, y2a(y1)), (a1, y2a(y1)), (a1, y2a(y0)), (a0, y2a(y0))], step=step)
        return q
    L0, L1 = 0.643, 0.783
    lampo = rect(ax(0.232), 0.955, L0, L1)
    plate = rect(-ax(0.165), ax(0.165), 0.606, 0.792)
    band = rect(-0.9995, 0.9995, 0.594, 0.797)
    k.add("gloss", panel(Q, band, [lampo, flip_a(lampo), plate], hole_gap=0, r=0.003, depth=0.028, da=0.02, db=0.12))
    # lens blocks, three moulded bands each
    edges = [("clearlens", 0.240, 0.3185), ("redlens", 0.3195, 0.6440), ("amber", 0.6450, None)]
    bands = [(0.6455, 0.6904), (0.6904, 0.7353), (0.7353, 0.7805)]
    for mat, x0, x1 in edges:
        for lo, hi in bands:
            q = rect(ax(x0), ax(x1) if x1 else 0.953, lo, hi)
            k.add(mat, panel(Q, q, off=0.0035, gap=0.0003, r=0.0011, depth=0.008, da=0.02, db=0.08), mirror=True)
    # reflectors behind the lenses
    for mat, x0, x1, dpt in (("reflector", 0.24, 0.319, 0.03), ("redback", 0.319, 0.6445, 0.032), ("amberback", 0.6445, 0.765, 0.03)):
        a0, a1 = ax(x0), min(0.95, ax(min(x1, 0.76)) if x1 < 0.76 else 0.95)
        g = rect(a0, a1, L0, L1)
        k.add(mat, panel(Q, g, off=-0.012, gap=0, r=0, depth=0, da=0.03, db=0.2), mirror=True)
    # raised inner housings and plate recess
    for s in (1,):
        g = rect(ax(0.170), ax(0.228), 0.606, 0.790)
        k.add("gloss", panel(Q, g, off=0.010, gap=0, r=0.004, depth=0.012, da=0.02, db=0.1), mirror=True)
    k.add("trim", panel(Q, rect(-ax(0.168), ax(0.168), 0.604, 0.794), off=-0.026, gap=0, r=0, depth=0, da=0.05, db=0.2))
    pz = 2.232
    pl = rbox(0.305, 0.152, 0.0016, 0.0006, 1)
    k.add("rubber", rbox(0.318, 0.165, 0.006, 0.002, 2).xf(rot((1, 0, 0), 4)).move(0, 0.700, pz - 0.0045))
    M = rot((1, 0, 0), 4)
    v = A([(-0.1525, -0.076, 0), (0.1525, -0.076, 0), (0.1525, 0.076, 0), (-0.1525, 0.076, 0)])
    k.add("plate", Part(v @ M.T + A([0, 0.700, pz + 0.0006]), [(0, 1, 2, 3)], np.tile(M @ A([0, 0, 1.0]), (4, 1)), [(0, 0), (1, 0), (1, 1), (0, 1)]))
    for x in (-0.105, 0.105):
        k.add("chrome", lathe([(0, 0.004), (0.004, 0.003), (0.0055, 0.0)], 12).move(x, 0.762, pz + 0.005))
        k.add("trim", rbox(0.05, 0.016, 0.03, 0.005, 2).move(x, 0.794, pz - 0.006))
    bumper_rear(k, C)
    spoiler(k, C)
    return Q


SKIRT = lambda z: np.interp(z, [1.725, 2.080], [0.303, 0.350])  # bottom edge of the quarter panel


def bumper_rear(k, C):
    aa = np.linspace(-1, 1, 361)
    P = plan(T8, [0, 0.30, 0.55, 0.690, 0.776, 0.806, 0.816, 0.817], [2.363, 2.361, 2.349, 2.331, 2.290, 2.235, 2.180, 2.131])
    base = rear_path(0.59)
    def end(y):
        return -(0.586 - y) * 0.17
    def tuck(P_, y, d):
        """Inner row that shrinks towards the middle of the car instead of offsetting."""
        g = path_row(P_, y, 0.030, out=-1.0)
        def f(a):
            x, yy, z = g(a)
            s = smoothstep(0.72, 1.0, np.abs(a))
            return x * (1 - d / 0.8), yy - 0.018 * s, z - d * (1 - s) + end(y) * s
        return f
    flank = lambda y, z: C.ev(C.find(np.stack([np.clip(z, 1.0, 2.17), np.broadcast_to(y, np.shape(z))], -1), SY, (0, 6)))[:, 0]

    def meet(f, y, out):
        """Bring a row round to the quarter panel: at the joint it runs at height y, out metres proud of it."""
        def g(a):
            q, w = f(a), smoothstep(0.62, 0.96, np.abs(a))
            z = P(a)[1] + end(y) * smoothstep(0.72, 1.0, np.abs(a))
            return q[0] * (1 - w) + np.sign(a) * (flank(y, z) + out) * w, q[1] * (1 - w) + y * w, q[2] * (1 - w) + z * w
        return g

    def shell(mat, loft, na, nb):
        """The skin, and a return at each end that closes it towards the body."""
        k.add(mat, skin(loft, na, nb))
        for s in (0, -1):
            e = loft.ev(np.stack([np.full(80, aa[s]), np.linspace(loft.b[0], loft.b[-1], 80)], -1))
            turn = Grid(np.stack([e - A([np.sign(aa[s]) * 0.030, 0, 0.002]) * t for t in np.linspace(0, 1, 5)], 1)).orient((0.5, 0.5), (0, 0, -1))
            k.add(mat, split(skin(turn, 80, 3), 40))
    def row(y, inset, own=None):
        g = path_row(own or P, y, inset, out=-1.0)
        def f(a):
            x, yy, z = g(a)
            return x, yy, z + end(y) * smoothstep(0.72, 1.0, np.abs(a))
        return f
    top = Loft(aa, [row(0.592, 0.030, base), row(0.5905, 0.000, base), meet(row(0.5790, 0.016), 0.5830, 0.0060), meet(row(0.5700, 0.001), 0.5760, 0.0095), meet(row(0.5285, 0.001), 0.5285, 0.0095),
                    meet(row(0.5220, 0.0042), 0.5220, 0.0063), meet(row(0.5155, 0.001), 0.5155, 0.0095), meet(row(0.4640, 0.006), 0.4640, 0.0085), meet(row(0.4540, 0.014), 0.4540, 0.0030), meet(row(0.4520, 0.040), 0.4520, -0.020)],
               [0.003, 0.005, 0.007, 0.007, 0.0026, 0.0024, 0.0026, 0.006, 0.004, 0.003], sub=8).orient((0, 4), (0, 0, 1))
    shell("trim", top, 300, 73)
    y1 = float(SKIRT(2.092))
    low = Loft(aa, [meet(row(0.4525, 0.030), 0.4525, -0.020), meet(row(0.4500, 0.0155), 0.4500, -0.0015), meet(row(0.4450, 0.0140), 0.4450, 0), meet(row(0.4080, 0.019), 0.4080, 0), meet(row(0.3720, 0.026), 0.3680, 0),
                    meet(row(0.3580, 0.029), y1 + 0.001, -0.0005), meet(row(0.3570, 0.060), y1, -0.030)],
               [0.003, 0.003, 0.004, 0.012, 0.012, 0.012, 0.01], sub=10).orient((0, 3), (0, 0, 1))
    shell("paint", low, 300, 61)
    lip = Loft(aa, [meet(row(0.3630, 0.040), y1 + 0.006, -0.010), meet(row(0.3530, 0.039), y1 - 0.004, -0.009), meet(row(0.3250, 0.043), y1 - 0.032, -0.012), meet(row(0.3200, 0.052), y1 - 0.037, -0.020), meet(tuck(P, 0.3200, 0.25), y1 - 0.037, -0.200)], [0.003, 0.004, 0.005, 0.005, 0.01], sub=6).orient((0, 2), (0, 0, 1))
    k.add("trim", skin(lip, 200, 25))
    # the black strip carries on below the quarter panel as far as the wheel
    z = np.linspace(1.700, 2.0905, 50)
    x, y = flank(SKIRT(z) + 0.002, z), SKIRT(z)
    under = Grid(np.stack([np.stack([x - dx, y - dy, z - 0.17 * dy], -1) for dx, dy in ((0.010, -0.006), (0.009, 0.004), (0.012, 0.030), (0.015, 0.035), (0.020, 0.037), (0.090, 0.037))], 1)).orient((0.5, 0.3), (1, 0, 0))
    k.add("trim", split(skin(under, 50, 26), 50), mirror=True)


def spoiler(k, C):
    """P-type hatch spoiler. One moulding: it leaves the glass frame, crosses the hatch as a
    nearly level blade and comes down on a foot at each shut line."""
    B = C.b[-1]
    # plan of the right half, centre to front: inner edge along the glass, outer edge along tail and shut line
    gz = np.linspace(1.985, RAIL_JOIN, 20)
    gap = C.ev(np.stack([gz, np.full(20, 10.32)], -1))
    xe = float(C.ev([(2.030, 10.32)])[0, 0])
    inner = [(0, 2.046), (0.20, 2.049), (0.37, 2.053), (0.480, 2.053), (0.545, 2.046), (0.588, 2.029), (0.613, 2.000), (0.6245, 1.965), (0.6265, 1.925), (0.6225, 1.890),
             *[(float(GLASS_X(z)), z) for z in (1.85, 1.80, 1.72, 1.64, 1.55, 1.45, 1.34, RAIL_JOIN)]]
    outer = [(0, 2.202), (0.25, 2.199), (0.45, 2.193), (0.600, 2.1885), (0.624, 2.1865), (0.641, 2.168), (0.656, 2.146), (0.671, 2.122), (0.6820, 2.098), (0.6915, 2.076), (xe - 0.0100, 2.054), (xe - 0.0025, 2.036), (xe, 2.022),
             *[(p[0], z) for p, z in zip(gap, gz)]]
    # matching stations keep the mesh lines fair round both corners
    mi = np.interp(np.arange(len(inner)), [0, 2, 3, 6, 9, len(inner) - 1], [0, 0.28, 0.36, 0.50, 0.62, 1])
    mo = np.interp(np.arange(len(outer)), [0, 3, 6, 13, 16, len(outer) - 1], [0, 0.31, 0.38, 0.53, 0.60, 1])
    s = np.unique(np.concatenate([np.linspace(0, 0.29, 30), np.linspace(0.29, 0.62, 78), np.linspace(0.62, 1, 46)]))
    n = len(s)
    fair = lambda m, P, sg: np.stack([smooth1(m, [p[i] for p in P], sg, 0.002)(s) for i in (0, 1)], -1)
    I, O = fair(mi, inner, 0.008), fair(mo, outer, 0.0028)
    I[0, 0] = O[0, 0] = 0
    for P in (I, O):
        P[-1, 1] = RAIL_JOIN
    hatch = lambda x, z: C.ev(C.find(np.stack([z, x], -1), TOPV, (9.6, B / 2)))[:, 1]
    end_h = smooth1([1.40, 1.50, 1.56, 1.60, 1.66, 1.72, 1.78, 1.838, 1.886, 1.957, 2.017, 2.077, 2.138, 2.186, 2.25], [0, 0.0003, 0.004, 0.0075, 0.0125, 0.0165, 0.019, 0.023, 0.032, 0, 0, 0, 0, 0, 0], 0.012)
    level = smooth1([1.80, 1.838, 1.886, 1.957, 2.017, 2.077, 2.138, 2.186, 2.25], [1.057, 1.045, 1.037, 1.030, 1.027, 1.026, 1.0262, 1.0255, 1.025], 0.015)
    mid_h = smooth1([1.80, 1.95, 2.04, 2.10, 2.202, 2.3], [1.030, 1.0265, 1.0250, 1.0240, 1.0225, 1.0225], 0.02)
    XC = 0.598

    def top(x, z):
        x = np.maximum(x, 0)
        zc = np.clip(z, 1.05, 2.17)
        xc = np.minimum(x, XC)
        base = hatch(xc, zc)
        w = smoothstep(1.80, 1.90, z)
        rail = base + end_h(z)
        ends = rail * (1 - w) + level(z) * w
        c = smoothstep(0.33, 0.61, xc)
        y = np.where(z > 1.80, mid_h(z) * (1 - c) + ends * c, ends)
        xg = np.interp(z, gap[::-1, 2], gap[::-1, 0], right=xe)
        t = np.clip((x - XC) / (xg - XC), 0, 1.0)
        own = hatch(np.minimum(x, xg), zc)
        return own + (y - base) * (1 - t**1.9)

    def out_normal(P, sign):
        d = np.gradient(P, axis=0)
        q = np.stack([d[:, 1], -d[:, 0]], -1) * sign
        return q / np.linalg.norm(q, axis=1)[:, None]
    no, ni = out_normal(O, -1), out_normal(I, 1)
    no[0], ni[0] = (0, 1), (0, -1)
    at = lambda *v: np.interp(s, [0, 0.31, 0.39, 0.53, 0.57, 1], v)
    ro, ho, rb = at(0.0050, 0.0050, 0.0045, 0.0035, 0.0022, 0.0022), at(0.0105, 0.0105, 0.0065, 0.0030, 0.012, 0.012), at(0.0045, 0.0045, 0.0035, 0.0030, 0.0010, 0.0010)
    O = O - no * np.interp(s, [0, 0.53, 0.56, 1], [0, 0, 0.002, 0.002])[:, None]
    ri, hi, rc = np.interp(s, [0, 0.5, 0.62, 1], [0.0045, 0.0045, 0.0022, 0.0022]), np.interp(s, [0, 0.42, 0.56, 1], [0.0015, 0.0015, 0.018, 0.018]), np.full(n, 0.003)
    I = I + ni * np.interp(s, [0, 0.6, 0.7, 1], [0, 0, -0.002, -0.002])[:, None]
    A0, B0 = I - ni * ri[:, None], O - no * ro[:, None]
    rows = []
    tt = np.linspace(0, 1, 27)
    tt = 0.5 * tt + 0.5 * (1 - np.cos(np.pi * tt)) / 2
    for t in tt:
        P = A0 + (B0 - A0) * t
        rows.append(np.stack([P[:, 0], top(*P.T), P[:, 1]], -1))
    arc = np.linspace(0, np.pi / 2, 5)[1:]

    def edge_rows(P0, nrm, r1, h, r2):
        y0, out = top(*P0.T), []
        for th in arc:
            P = P0 + nrm * (r1 * np.sin(th))[:, None]
            out.append(np.stack([P[:, 0], y0 - r1 * (1 - np.cos(th)), P[:, 1]], -1))
        rim = P0 + nrm * r1[:, None]
        for th in np.r_[0, arc]:
            P = rim - nrm * (r2 * (1 - np.cos(th)))[:, None]
            out.append(np.stack([P[:, 0], y0 - r1 - h - r2 * np.sin(th), P[:, 1]], -1))
        return out
    rear, lead = edge_rows(B0, no, ro, ho, rb), edge_rows(A0, ni, ri, hi, rc)
    under = lambda x, z: top(x, z) - 0.0100 - 0.0065 * smoothstep(2.05, 2.15, z)
    e0, e1 = rear[-1], lead[-1]
    d0, d1 = e0[:, 1] - under(e0[:, 0], e0[:, 2]), e1[:, 1] - under(e1[:, 0], e1[:, 2])
    belly = []
    for t in np.linspace(0, 1, 16)[1:-1]:
        P = e0 + (e1 - e0) * t
        belly.append(np.stack([P[:, 0], under(P[:, 0], P[:, 2]) + d0 * (1 - t) ** 4 + d1 * t**4, P[:, 2]], -1))
    G = np.stack(rows + rear + belly + lead[::-1], 1)
    G = np.concatenate([G[:0:-1] * A([-1, 1, 1]), G])
    N, m = G.shape[:2]
    f = [(i * m + j, (i + 1) * m + j, (i + 1) * m + (j + 1) % m, i * m + (j + 1) % m) for i in range(N - 1) for j in range(m)]
    blade = Part(G.reshape(-1, 3), f)
    q = blade.v[list(f[(N // 2) * m + 8])]
    if np.cross(q[1] - q[0], q[2] - q[0])[1] < 0:
        blade.f = [x[::-1] for x in f]
    k.add("paint", split(blade, 42))
    # feet: concave walls between the hatch and the underside
    foot = roundpoly([(0.6235, 1.930), (0.6245, 1.990), (0.6265, 2.0585, 0.012), (xe - 0.003, 2.0350)], closed=False, step=0.006)
    ft = np.linspace(0, 1, len(foot))
    ck = [0, 0.18, 0.30, 0.42, 0.54, 0.62, 0.70, 0.80, 0.90, 1.0]
    crown = smooth1(ck, [0.6240, 0.6150, 0.560, 0.515, 0.555, 0.610, 0.645, 0.668, 0.688, xe - 0.0065], 0.025)(ft), smooth1(ck, [1.930, 1.998, 2.056, 2.110, 2.140, 2.145, 2.135, 2.095, 2.062, 2.036], 0.025)(ft)
    crown = np.stack(crown, -1)
    yb, yt = hatch(*foot.T) - 0.001, under(*crown.T) + 0.0016
    yt = np.maximum(yt, yb + 0.004)
    W = []
    curl = lambda h: 1 - np.sqrt(1 - (0.955 * h) ** 2.2)  # meets the blade at an angle, so the joint stays a clean line
    for h in np.linspace(0, 1, 15):
        g = 0.12 * h + 0.88 * curl(h) / curl(1)
        P = foot + (crown - foot) * g
        W.append(np.stack([P[:, 0], yb + (yt - yb) * h, P[:, 1]], -1))
    k.add("paint", skin(Grid(np.stack(W)).orient((0.35, 0.15), (-1, 0, 0.3)), 15, len(foot)), mirror=True)
    seal = np.stack([foot[:, 0], hatch(*foot.T) + 0.0004, foot[:, 1]], -1)[:-1]
    k.add("rubber", tube(seal, 0.0016, 6), mirror=True)
    # centre post, set in from the trailing edge
    P = []
    for h in np.linspace(0, 1, 12):
        g = 0.75 * h + 0.25 * h**4
        w, z0, z1 = 0.0610 + 0.024 * g, 2.094 - 0.014 * g, 2.150 + 0.020 * g
        c = A(rrect(w, z1 - z0, 0.014, 5))
        zz = (z0 + z1) / 2 - c[:, 1]
        lo, hi_ = hatch(np.abs(c[:, 0]), np.minimum(zz, 2.17)) - 0.001, under(np.abs(c[:, 0]), zz) + 0.003
        P.append(np.stack([c[:, 0], lo + (hi_ - lo) * h, zz], -1))
    P = np.stack(P)
    N, m = P.shape[:2]
    f = [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for i in range(N - 1) for j in range(m)]
    mid = P.reshape(-1, 3)
    q = mid[list(f[0])]
    if np.dot(np.cross(q[1] - q[0], q[2] - q[0]), q.mean(0) - P[0].mean(0)) < 0:
        f = [x[::-1] for x in f]
    k.add("paint", split(Part(mid, f), 60))
    k.add("rubber", tube(np.vstack([P[0], P[0, :1]]) + A([0, 0.0014, 0]), 0.0016, 6))
    # rear wiper: spindle on the deck, blade parked on the glass under the wing
    def g_(x, z, l):
        ab = C.find([(z, x)], TOPV, (9.6, B - 9.6))
        return C.ev(ab)[0] + C.normal(ab)[0] * l, C.normal(ab)[0]
    piv = g_(-0.250, 2.062, 0.0)[0]
    k.add("trim", lathe([(0, 0.036), (0.009, 0.0355), (0.0125, 0.032), (0.0135, 0.016), (0.0165, 0.010), (0.0215, 0.004), (0.0230, -0.002)], 24, "y").move(*piv))
    bl = [g_(x, 1.972 + 0.012 * (abs(x - 0.32) / 0.22) ** 2, -0.013) for x in np.linspace(0.100, 0.545, 24)]
    bp, bn = A([q[0] for q in bl]), A([q[1] for q in bl])
    k.add("rubber", sweep(bp + bn * 0.004, rrect(0.005, 0.010, 0.002, 2), bn))
    k.add("trim", sweep(bp[1:-1] + bn[1:-1] * 0.0105, rrect(0.009, 0.0035, 0.0015, 2), bn[1:-1]))
    arm = CubicSpline([0, 0.18, 0.40, 1], [piv + A([0, 0.028, 0]), piv + A([0.075, 0.033, -0.038]), piv + A([0.200, 0.034, -0.066]), bp[12] + bn[12] * 0.0165])(np.linspace(0, 1, 20))
    k.add("trim", sweep(arm, rrect(0.012, 0.0055, 0.002, 2), (0, 1, 0), scale=np.linspace(1.2, 0.7, 20)))
    # sun visor above the hatch glass
    zs = np.linspace(1.066, 1.290, 12)
    rows, B = [], C.b[-1]
    for z in zs:
        w = np.interp(z, [1.066, 1.082, 1.17, 1.29], [0.470, 0.503, 0.529, 0.551])
        x = np.linspace(w, -w, 60)
        ab = C.find(np.stack([np.full(60, z), x], -1), TOPV, (9.6, B - 9.6))
        lift = 0.004 + 0.038 * (z - 1.066) / 0.224
        rows.append(C.ev(ab) + A([0, 1, 0]) * lift)
    G = np.stack(rows, 0)
    g = Grid(G).orient((0.5, 0.5), (0, 1, 0))
    k.add("gloss", skin(g, 12, 60))
    under = skin(g, 12, 60, off=-0.004)
    k.add("trim", Part(under.v, [q[::-1] for q in under.f], -under.n))
    te = G[-1]
    k.add("gloss", tube(te - A([0, 0.0015, 0]), 0.0040, 8))
    for j in (0, -1):
        e = G[:, j]
        base = e.copy()
        base[:, 1] -= 0.004 + 0.038 * (zs - 1.066) / 0.224 - 0.001
        v = np.vstack([e, base])
        m = len(e)
        f = [(i, i + 1, m + i + 1, m + i) for i in range(m - 1)]
        k.add("gloss", split(Part(v, f + [q[::-1] for q in f])))
        k.add("gloss", tube(e - A([0, 0.0015, 0]), 0.0040, 8))


def details(k, F, C):
    # cowl between bonnet and glass
    Fb, Cb = F.b[-1], C.b[-1]
    x = np.linspace(0.715, -0.715, 90)
    rear = np.interp(np.abs(x), [0, 0.27, 0.40, 0.62, 0.722], [-0.8700, -0.864, -0.847, -0.802, -0.772])
    rows = []
    for t in np.linspace(0, 1, 8):
        z = rear + t * 0.085
        ab = F.find(np.stack([np.clip(z, -2, -0.56), x], -1), TOPV, (5.0, Fb - 5.0))
        p = F.ev(ab)
        p[:, 1] -= 0.004 + 0.012 * min(1, t * 6)
        rows.append(p)
    g = Grid(np.stack(rows)).orient((0.5, 0.5), (0, 1, 0))
    k.add("trim", skin(g, 10, 90))
    for i in range(-24, 25):
        xx = i * 0.021
        if abs(xx) < 0.03:
            continue
        zc = np.interp(abs(xx), np.abs(x[:45])[::-1], rear[:45][::-1]) + 0.035
        yc = F.ev(F.find([(zc, xx)], TOPV, (5.0, Fb - 5.0)))[0, 1]
        k.add("void", rbox(0.010, 0.002, 0.030, 0.0).move(xx, yc - 0.0125, zc))
    # washer jets
    for s in (1, -1):
        q = F.ev(F.find([(-0.955, 0.292 * s)], TOPV, (5.0, Fb - 5.0)))[0]
        k.add("rubber", rbox(0.016, 0.009, 0.012, 0.003).move(*(q + A([0, 0.003, 0]))))
    # wipers, parked low on the glass
    def on_glass(x, z, lift):
        ab = C.find([(z, x)], TOPV, (9.6, Cb - 9.6))
        return C.ev(ab)[0] + C.normal(ab)[0] * lift, C.normal(ab)[0]
    base_z = lambda x: -0.800 + 0.115 * (abs(x) / 0.70) ** 2
    for x0, x1, piv in ((-0.60, -0.115, -0.075), (0.035, 0.520, 0.560)):
        pts, nn = [], []
        for x_ in np.linspace(x0, x1, 28):
            p, n = on_glass(x_, base_z(x_) + 0.004, 0.0065)
            pts.append(p); nn.append(n)
        pts, nn = A(pts), A(nn)
        k.add("rubber", sweep(pts, [(-0.0010, -0.0065), (0.0010, -0.0065), (0.0035, 0.002), (0.0035, 0.004), (-0.0035, 0.004), (-0.0035, 0.002)], nn))
        k.add("trim", sweep(pts[2:-2] + nn[2:-2] * 0.0075, rrect(0.009, 0.0035, 0.0012, 2), nn[2:-2]))
        mid = pts[14] + nn[14] * 0.012
        q = F.ev(F.find([(-0.865 + 0.05 * (abs(piv) / 0.6) ** 2, piv)], TOPV, (5.0, Fb - 5.0)))[0]
        piv_p = q + A([0, 0.010, 0.012])
        k.add("trim", sweep([piv_p, piv_p + (mid - piv_p) * 0.35 + A([0, 0.006, 0]), mid + A([0, 0.002, 0])], rrect(0.014, 0.006, 0.002, 2), (0, 1, 0), scale=[1.2, 1.0, 0.7]))
        k.add("trim", lathe([(0, 0.012), (0.009, 0.011), (0.012, 0.006), (0.012, -0.012)], 20, "y").move(*piv_p))
        k.add("trim", rbox(0.034, 0.010, 0.012, 0.003).move(*(mid - A([0, 0.002, 0]))))
    # bonnet badge
    ab = F.find([(-2.146, 0.0)], TOPV, (Fb / 2 - 2, Fb / 2 + 2))
    loop = F.find(roundpoly([(-2.158, 0.0165, 0.003), (-2.127, 0.0165, 0.003), (-2.127, -0.0165, 0.003), (-2.158, -0.0165, 0.003)], step=0.005), TOPV, (Fb / 2 - 2, Fb / 2 + 2))
    k.add("chrome", panel(F, loop, off=0.0022, gap=0, r=0.0008, depth=0.003, da=1, db=1))
    li = F.find(roundpoly([(-2.1562, 0.0147, 0.002), (-2.1288, 0.0147, 0.002), (-2.1288, -0.0147, 0.002), (-2.1562, -0.0147, 0.002)], step=0.005), TOPV, (Fb / 2 - 2, Fb / 2 + 2))
    b = panel(F, li, off=0.0024, gap=0, r=0, depth=0, da=1, db=1)
    lo, hi = b.v.min(0), b.v.max(0)
    b.uv = np.stack([(hi[0] - b.v[:, 0]) / (hi[0] - lo[0]), (b.v[:, 2] - lo[2]) / (hi[2] - lo[2])], -1)  # reads from the front
    k.add("badge", b)
    # B-pillar badge
    for s in (1, -1):
        loop = C.find(roundpoly([(0.634, 0.972, 0.002), (0.660, 0.972, 0.002), (0.664, 0.934, 0.002), (0.638, 0.934, 0.002)], step=0.006), SY, (5.5, 11))
        b = panel(C, loop, off=0.0052, gap=0, r=0, depth=0, da=1, db=1)
        lo, hi = b.v.min(0), b.v.max(0)
        uu = (b.v[:, 2] - lo[2]) / (hi[2] - lo[2])
        b.uv = np.stack([1 - uu if s > 0 else uu, (b.v[:, 1] - lo[1]) / (hi[1] - lo[1])], -1)
        k.add("badge", b if s > 0 else b.mirror())


def underbody(k):
    v = k.add
    v("void", rbox(1.30, 0.05, 1.70, 0.01).move(0, 0.215, -0.02))
    v("void", rbox(1.05, 0.30, 0.9, 0.02).move(0, 0.42, -1.42))
    v("void", rbox(1.36, 0.30, 0.03, 0.0).move(0, 0.44, -2.03))
    v("void", rbox(1.00, 0.30, 0.45, 0.02).move(0, 0.44, 1.365))  # behind the rear seat
    v("void", rbox(1.00, 0.14, 0.22, 0.02).move(0, 0.26, 1.06))  # and under it
    v("under", rbox(1.12, 0.20, 0.46, 0.05, 4).move(0.06, 0.375, 1.90))
    v("under", tube([(-0.66, 0.315, 1.295), (0.66, 0.315, 1.295)], 0.030, 14))
    v("under", rbox(0.20, 0.17, 0.26, 0.05, 4).move(0, 0.315, 1.29))
    for s in (1, -1):
        v("under", rbox(0.10, 0.045, 0.46, 0.015, 2).xf(rot((0, 1, 0), 14 * s)).move(0.42 * s, 0.285, 1.08))
    # exhaust: silencer and twin polished tips, left side
    v("under", rbox(0.21, 0.13, 0.40, 0.055, 5).move(-0.50, 0.268, 1.88))
    v("under", tube([(-0.30, 0.22, 0.4), (-0.32, 0.22, 1.0), (-0.46, 0.262, 1.55), (-0.50, 0.268, 1.70)], 0.024, 14))
    for x in (-0.545, -0.470):
        r = 0.029
        prof = [(r - 0.0025, 0.18), (r - 0.0018, 0.001), (r - 0.0008, 0.0), (r, 0.0015), (r, 0.25)]
        t = lathe([(a, -b) for a, b in prof], 36).move(x, 0.252, 2.315)
        v("chrome", t)
        v("void", lathe([(0, 0), (r - 0.002, 0)], 24).move(x, 0.252, 2.20))
        v("under", tube([(x, 0.252, 2.08), (x, 0.262, 1.98)], 0.024, 14))
    # mud flaps
    flap = lambda x, z, y0, y1: split(sweep([(x, y1, z), (x, (y0 + y1) / 2, z + 0.006), (x, y0, z + 0.022)], rrect(0.215, 0.006, 0.0025, 2), (0, 0, 1)), 50)
    v("rubber", flap(0.735, 1.664, 0.150, 0.36), mirror=True)
    v("rubber", flap(0.735, -0.945, 0.150, 0.30), mirror=True)


def assemble(k):
    F, C = front_surface(), cabin_surface()
    glass = body_panels(k, F, C)
    flares(k, F, C)
    mouldings(k, F, C)
    handles(k, F, C)
    mirrors(k)
    fascia(k, F)
    tail(k, C)
    details(k, F, C)
    underbody(k)
    # dark liner behind every shut line
    lin = clear_arches(skin(F, 60, 60, (-2.10, -0.665), (1.2, F.b[-1] - 1.2), off=-0.022))
    cabin = (np.abs(lin.v[:, 0]) < 0.70) & (lin.v[:, 2] > -0.815)  # it would show above the dashboard
    k.add("void", Part(lin.v, [f for f in lin.f if not cabin[list(f)].any()], lin.n))
    lin = clear_arches(skin(C, 90, 20, (-0.60, 2.08), (1.5, 5.9), off=-0.030))
    hangs = (lin.v[:, 2] > 1.68) & (lin.v[:, 1] < SKIRT(lin.v[:, 2]) - 0.030)
    lin = Part(lin.v, [f for f in lin.f if not hangs[list(f)].any()], lin.n)
    k.add("void", lin, mirror=True)
    return F, C, glass
