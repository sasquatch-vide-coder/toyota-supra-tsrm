"""Exterior of the red MK3: a 1989-on Turbo with the black grille and tall wing of the site's artwork."""
import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.ndimage import gaussian_filter1d

from lib import *
from surfaces import smoothstep
from mk3_surfaces import *
from exterior import swept_mirror as E_swept
from exterior import SY, TOPV, _inset_loop, apart, bowl, flip_a, flip_b, fuel_door, lettering, line, path_row

XY = (0, 1)
DOOR_F = [(-0.552, 0.862), (-0.600, 0.810), (-0.625, 0.765), (-0.645, 0.710), (-0.655, 0.640), (-0.660, 0.580), (-0.658, 0.500), (-0.645, 0.440), (-0.625, 0.370), (-0.600, 0.310), (-0.588, 0.285)]
DOOR_R = [(0.812, 0.8895), (0.820, 0.820), (0.8245, 0.750), (0.825, 0.650), (0.816, 0.580), (0.800, 0.520), (0.780, 0.460), (0.750, 0.390), (0.720, 0.330), (0.704, 0.302)]
# black surround of the door glass, and the glass itself
DLO = [(-0.545, 0.863), (-0.300, 1.014), (-0.100, 1.136), (0.000, 1.192, 0.2), (0.150, 1.237, 0.4), (0.450, 1.250), (0.668, 1.244, 0.022), (0.775, 1.050), (0.848, 0.906), (0.838, 0.8905)]
BELT_LINE = [(0.800, 0.8895), (0.500, 0.8845), (0.100, 0.8745), (-0.300, 0.8620), (-0.545, 0.8545)]
DOOR_GLASS = [(-0.487, 0.878, 0.006), (-0.285, 1.004), (-0.090, 1.122), (0.008, 1.175, 0.2), (0.152, 1.218, 0.4), (0.450, 1.231), (0.606, 1.227, 0.010), (0.745, 0.9035, 0.008)]
ARCH = {
    "F": [(-1.612, 0.480), (-1.585, 0.525), (-1.55, 0.565), (-1.50, 0.610), (-1.45, 0.640), (-1.40, 0.658), (-1.30, 0.668), (-1.20, 0.655), (-1.10, 0.610), (-1.05, 0.565), (-1.00, 0.500), (-0.965, 0.420), (-0.945, 0.320), (-0.935, 0.200)],
    "R": [(0.922, 0.200), (0.935, 0.320), (0.960, 0.420), (1.000, 0.500), (1.045, 0.555), (1.100, 0.605), (1.150, 0.640), (1.200, 0.665), (1.300, 0.678), (1.400, 0.665), (1.450, 0.645), (1.500, 0.610), (1.555, 0.552), (1.600, 0.495), (1.640, 0.430), (1.660, 0.360), (1.672, 0.215)],
}
BUMPER_EDGE = {"F": [(-1.607, 0.4985), (-1.632, 0.455), (-1.652, 0.415), (-1.680, 0.330), (-1.692, 0.190)], "R": [(1.560, 0.578), (1.603, 0.500), (1.640, 0.430), (1.662, 0.360), (1.673, 0.215)]}
SHUTX = [(-0.592, 0.714), (-0.69, 0.692), (-0.93, 0.682), (-1.16, 0.680), (-1.43, 0.686), (-1.66, 0.689), (-1.834, 0.684), (-2.041, 0.677)]
COVER = [(-2.086, 0.4165, 0.024), (-1.865, 0.4135, 0.006), (-1.833, 0.6805, 0.006), (-2.056, 0.6745, 0.028)]
CUT_X = 0.671  # hatch to quarter shut line
SILL_Z, SILL_Y = 1.9700, 0.8475  # the corner under the wing's end is its own piece: behind this z, above this y
LAMP_X = lambda y: np.interp(y, [0.56, 0.66, 0.845], [0.794, 0.788, 0.760])  # outer edge of the tail lamps
QUARTER = [(0.896, 1.2265), (0.940, 1.120), (1.062, 0.940), (1.108, 0.9045, 0.030), (1.500, 0.9105), (1.700, 0.9165), (1.822, 0.9290)]


def arch(which, out=0.0):
    """Wheel opening; out moves the line away from the axle."""
    c = smoothline(ARCH[which], 0.022, 0.006)
    c = c[np.linspace(0, len(c) - 1, 150).astype(int)]
    zc = -1.2975 if which == "F" else 1.2975
    d = c - A([zc, 0.33])
    return c + d / np.linalg.norm(d, axis=1, keepdims=True) * out


def clear_arches(p):
    """Drop the faces of a hidden sheet that would hang down into a wheelhouse."""
    hit = np.zeros(len(p.v), bool)
    for which in "FR":
        c = arch(which, 0.012)
        hole = Polygon(np.vstack([c, [(c[-1, 0], -1), (c[0, 0], -1)]])).buffer(0)
        hit |= shapely.contains_xy(hole, p.v[:, 2], p.v[:, 1]) & (abs(p.v[:, 0]) > 0.45)
    return Part(p.v, [f for f in p.f if not hit[list(f)].any()], p.n, p.uv)


def flare(S):
    """Pressed lip round each wheel opening: 9 mm proud at the edge, gone 80 mm out."""
    loops = [shapely.LineString(arch(w)) for w in "FR"]

    def f(ab):
        p = S.ev(ab)
        h = np.zeros(len(p))
        for ln, amp, reach in zip(loops, (0.0065, 0.0095), (0.075, 0.085)):
            d = shapely.distance(ln, shapely.points(p[:, 2], p[:, 1]))
            h += amp * smoothstep(reach, 0.012, d) * smoothstep(0.24, 0.44, p[:, 1]) * (np.abs(p[:, 0]) > 0.6)
        return h

    return f


def nose_line(F, bs):
    """Where the bonnet's leading edge turns under, just above the lamps."""
    out, aa = [], F.a[F.a <= -1.9]
    for b in bs:
        q = F.ev(np.stack([aa, np.full(len(aa), b)], -1))[:, 1]
        k = max(1, int(np.argmax(q > 0.5545)))
        out.append((aa[k - 1] + (0.5545 - q[k - 1]) / (q[k] - q[k - 1]) * (aa[k] - aa[k - 1]), b))
    return A(out)


def hood_edge(x):
    """z of the bonnet's rear edge, one even curve just ahead of the glass."""
    return PchipInterpolator([0, 0.22, 0.43, 0.60, 0.69, 0.72], [-0.758, -0.748, -0.716, -0.666, -0.622, -0.604])(np.minimum(np.abs(x), 0.72))


def screen_base(b, half, edge=10.30):
    """z of the windscreen gasket's lower edge along the cabin surface."""
    return -0.735 + 0.140 * np.clip((half - b) / (half - edge), 0, 1) ** 2.2


def body_panels(k, F, C):
    Fb, Cb = F.b[-1], C.b[-1]
    sideF, topF, sideC = (0, 6.6), (5.8, Fb / 2), (0, 10.7)
    ff, fc = flare(F), flare(C)
    # ---- wing
    hoodl = line(F, SHUTX, TOPV, topF, 0.05, ar=(-2.25, -0.52))
    nose = nose_line(F, np.linspace(4.7, Fb / 2, 200))
    nz = F.ev(nose)[:, 2]
    cutz = -2.033
    k0 = int(np.argmax(nz < cutz))
    doorF = line(F, DOOR_F, SY, sideF, 0.018)
    af = F.find(arch("F"), SY, sideF)
    af = af[(F.ev(af)[:, 1] > 0.287) & (F.ev(af)[:, 1] > 0.499) | (F.ev(af)[:, 2] > -1.3) & (F.ev(af)[:, 1] > 0.287)]
    low = lambda S, z0, z1, y0, y1, br: line(S, [(z0, y0), (z1, y1)], SY, br)
    p0, p1 = F.ev(hoodl[-1:])[0], F.ev(nose[k0 : k0 + 1])[0]
    t = np.linspace(0, 1, 14)[1:-1]
    cut = np.stack([hoodl[-1, 0] + (nose[k0, 0] - hoodl[-1, 0]) * smoothstep(0, 1, t) ** 0.8, hoodl[-1, 1] + (nose[k0, 1] - hoodl[-1, 1]) * t], -1)
    front_end = line(F, [(-1.996, 0.552), (-1.996, 0.4985)], SY, sideF)
    wing = np.vstack([
        hoodl, cut, nose[k0:k0 + 1], front_end,
        low(F, -1.990, -1.602, 0.4985, 0.4985, sideF), af,
        low(F, -0.938, -0.590, 0.2855, 0.2855, sideF), doorF[::-1],
        F.find([(-0.575, 0.735), (-0.585, 0.724)], TOPV, topF),
    ])
    k.add("paint", panel(F, wing, db=0.010, da=0.02, offset=ff), mirror=True)
    # ---- bonnet, lamp covers and nose panel
    lead = [(-2.1005, 0.0), (-2.098, 0.16), (-2.0935, 0.212, 0.012), (-2.0815, 0.236, 0.012), (-2.0795, 0.33), (-2.0755, 0.4125)]
    shut = hoodl[::-1]
    sz = F.ev(shut)[:, 2]
    rear = [(-0.606, 0.706, 0.008)] + [(float(hood_edge(q)), q) for q in np.linspace(0.680, 0, 30)]
    halfh = np.vstack([
        line(F, lead, TOPV, topF),
        line(F, [(-2.060, 0.4125), (-1.862, 0.4113, 0.0), (-1.8295, 0.6815)], TOPV, topF),
        shut[(sz > -1.82) & (sz < -0.63)],
        line(F, rear, TOPV, topF),
    ])
    hood = np.vstack([halfh, flip_b(halfh, F)[::-1][1:-1]])
    k.add("paint", panel(F, hood, da=0.022, db=0.012))
    cover = F.find(roundpoly(COVER, step=0.008), TOPV, topF)
    k.add("paint", panel(F, cover, off=0.0006, r=0.0028, db=0.014), mirror=True)
    front = np.vstack([
        line(F, lead, TOPV, topF)[:-1],
        line(F, [(-2.0765, 0.4160), (-2.0862, 0.4185, 0.010), (-2.0862, 0.430), (-2.056, 0.6745, 0.030), (-2.041, 0.677)], TOPV, topF),
        cut, nose[k0:],
    ])
    front = np.vstack([front[1:], flip_b(front[1:], F)[::-1][1:]])
    k.add("paint", panel(F, front, db=0.012, da=0.008, r=0.0028))
    # ---- door
    top = np.vstack([line(C, [(-0.550, 0.8620), (-0.546, 0.8545)], SY, (4, 8)), line(C, BELT_LINE[::-1], SY, (4, 7.4))])
    doorR = line(C, DOOR_R, SY, (0, 7.4), 0.016)
    doorF2 = line(C, DOOR_F, SY, (0, 7.6), 0.018)
    k.add("paint", panel(C, np.vstack([top, doorR, low(C, 0.700, -0.584, 0.3015, 0.2855, (0, 8)), doorF2[::-1]]), db=0.01, da=0.025, offset=fc), mirror=True)
    # ---- roof, pillars and quarters in one piece
    edge = 10.30
    glass_top = lambda x: -0.055 + 0.055 * np.clip(np.abs(x) / 0.52, 0, 1.2) ** 2.4
    bs = np.linspace(Cb / 2, edge + 0.06, 46)
    hdr = np.stack([glass_top(C.ev(np.stack([np.full(46, -0.03), bs], -1))[:, 0]), bs], -1)
    hatch_top = lambda x: 0.842 + 0.050 * np.clip(np.abs(x) / 0.53, 0, 1.2) ** 2.6
    bs = np.linspace(Cb / 2, edge - 0.10, 46)
    roof_rear = np.stack([hatch_top(C.ev(np.stack([np.full(46, 0.87), bs], -1))[:, 0]), bs], -1)
    tailC = (2.0, C.a[-1])
    at = lambda x, y: C.find([(x, y)], XY, (2.0, 6.6), tailC)
    XL = LAMP_X  # outer edge of the lamps
    y_ = np.linspace(0.8475, 0.560, 34)
    lamp_edge = np.vstack([at(XL(y), y) for y in y_])
    round_ = C.find([(1.845, 0.630), (1.875, 0.643), (1.92, 0.658), (1.955, CUT_X)], TOPV, (6.6, 11))
    shutq = np.vstack([
        line(C, QUARTER[-3:], SY, (6.0, 8.6))[1:],
        round_,
        C.find(roundpoly([(1.962, 0.690), (SILL_Z, 0.720), (SILL_Z, 0.765)], closed=False, step=0.012), TOPV, (5.0, 9)),
    ])
    corner = np.vstack([sill_rise(C)[::-1], sill_side(C)[1:]])
    outer, inner = along(POD_OUT, np.linspace(0, 1, 200)), along(POD_IN, np.linspace(0, 1, 200))

    def fq(ab):
        """The skin drops away a little beneath the wing's end."""
        q = C.ev(ab)
        x, z = np.abs(q[:, 0]), q[:, 2]
        xo, xi = np.interp(z, outer[:, 2], outer[:, 0]), np.interp(z, inner[:, 2], inner[:, 0])
        return fc(ab) - 0.0065 * smoothstep(0.004, 0.022, xo - x) * smoothstep(0.004, 0.016, x - xi) * smoothstep(1.62, 1.74, z) * smoothstep(SILL_Z, SILL_Z - 0.03, z) * (q[:, 1] > 0.80)

    quarter = line(C, QUARTER[:-2], SY, (5.6, 10.2), step=0.012)
    half = np.vstack([
        roof_rear,
        quarter, shutq, corner, lamp_edge[1:],
        low(C, 2.03, 1.572, 0.560, 0.560, (0, 5)),
        C.find(arch("R"), SY, (0, 6))[::-1][[i for i, q in enumerate(arch("R")[::-1]) if (q[1] > 0.562 or q[0] < 1.3) and q[1] > 0.3035]],
        low(C, 0.930, 0.708, 0.3025, 0.3018, (0, 5)),
        doorR[::-1],
        line(C, [(0.838, 0.8905)] + DLO[::-1][1:], SY, (0, 10.29)),
        line(C, [(-0.552, 0.866), (-0.592, 0.868)], SY, (0, 10.6)),
        np.stack([np.linspace(-0.585, -0.012, 60), np.full(60, edge + 0.02)], -1),
        hdr[::-1],
    ])
    upper = np.vstack([half[:-1], flip_b(half, C)[::-1][:-1]])
    fd = C.find(roundpoly([(1.572, 0.806, 0.022), (1.756, 0.806, 0.022), (1.732, 0.658, 0.022), (1.546, 0.658, 0.022)], step=0.008), SY, (3, 6.4))  # fuel door, right side only
    k.add("paint", panel(C, upper, [fd], db=0.010, da=0.022, offset=fq, seam=apart(np.vstack([corner, flip_b(corner, C)]))))
    # ---- windscreen: gasket and glass
    base = lambda b: screen_base(b, Cb / 2, edge)
    bb = np.linspace(edge + 0.04, Cb / 2, 40)
    whole = np.vstack([hdr, np.stack([np.linspace(-0.012, -0.590, 70), np.full(70, edge + 0.04)], -1), np.stack([base(bb), bb], -1)[:-1]])
    whole = np.vstack([whole, flip_b(whole, C)[::-1][1:-1]])
    screen, _ = _inset_loop(C, whole, 0.024)
    k.add("trim", panel(C, whole, [screen], off=-0.0012, gap=0.002, hole_gap=0, r=0.003, depth=0.006, db=0.02, da=0.03))
    k.add("windshield", panel(C, _inset_loop(C, whole, 0.016)[0], off=-0.006, gap=0, r=0, depth=0, da=0.05, db=0.05))
    # black band behind the edge of the glass, hiding the pressed flanges from the seats
    k.add("trim", panel(C, _inset_loop(C, whole, -0.006)[0], [_inset_loop(C, whole, 0.027)[0]], off=-0.0150, gap=0, hole_gap=0, r=0, depth=0, da=0.05, db=0.04))
    # ---- hatch: black frame shared with the quarter lights, then the painted deck
    z1 = 2.125
    foot = lambda x: 2.015 + 0.025 * (1 - (np.abs(x) / 0.6) ** 2)  # join in the black glass, under the wing
    gx = np.linspace(CUT_X - 0.0025, 0.0, 44)
    footl = C.find(np.stack([foot(gx), gx], -1), TOPV, (7.0, Cb / 2))
    # the hatch shuts along the rail; outside it the frame of the quarter light is part of the body
    seam = np.stack([np.r_[0.902, np.linspace(0.915, 1.822, 60)], np.r_[10.06, np.full(60, 9.965)]], -1)
    own = line(C, QUARTER[-3:], SY, (6.0, 8.6))[1:]
    frame = np.vstack([roof_rear[-1:], quarter, own, seam[::-1]])
    hole = np.vstack([roof_rear, seam, round_, footl])
    hole = np.vstack([hole[:-1], flip_b(hole, C)[::-1][:-1]])
    gl = [(0.866, 0.0), (0.872, 0.28), (0.910, 0.500, 0.030), (1.300, 0.5330), (1.600, 0.5590), (1.945, 0.5880, 0.050), (1.985, 0.30), (1.995, 0.0)]
    g = C.find(roundpoly(gl, closed=False, step=0.012), TOPV, (10.02, Cb / 2))
    g = np.vstack([g[:-1], flip_b(g, C)[::-1][:-1]])
    qg = roundpoly([(0.925, 1.182, 0.010), (0.962, 1.112), (1.076, 0.950), (1.118, 0.922, 0.026), (1.500, 0.9265), (1.722, 0.9320, 0.014), (1.300, 1.066), (0.985, 1.166)], step=0.010)
    q = C.find(qg, SY, (6.8, 9.95))
    k.add("gloss", panel(C, hole, [g], off=-0.0025, gap=0.004, hole_gap=0, r=0.003, depth=0.008, da=0.022, db=0.014))
    k.add("gloss", panel(C, frame, [q], off=-0.0025, gap=0.004, hole_gap=0, r=0.003, depth=0.008, da=0.022, db=0.014), mirror=True)
    wide = lambda S, lp, d: _inset_loop(S, lp, -d)[0]
    k.add("glass", panel(C, wide(C, g, 0.008), off=-0.0065, gap=0, r=0, depth=0, da=0.05, db=0.05))
    k.add("glass", panel(C, wide(C, q, 0.008), off=-0.0085, gap=0, r=0, depth=0, da=0.05, db=0.05), mirror=True)
    deck = np.vstack([footl[::-1], C.find(np.stack([np.linspace(2.02, z1, 12), np.full(12, CUT_X)], -1), TOPV, (6.9, 11)), C.find(np.stack([np.full(44, z1), gx], -1), TOPV, (7.0, Cb / 2))])
    deck = np.vstack([deck[1:], flip_b(deck, C)[::-1][1:-1]])
    k.add("gloss", panel(C, deck, da=0.016, db=0.012, seam=lambda ab: (C.ev(ab)[:, 2] < z1 - 0.003).astype(float)))
    # heater elements printed on the hatch glass
    for z in np.arange(1.00, 1.89, 0.034):
        w = np.interp(z, [0.91, 1.30, 1.90], [0.465, 0.505, 0.550])
        x = np.linspace(-w, w, 40)
        bbs = np.linspace(9.8, Cb - 9.8, 400)
        ab = np.stack([np.full(40, z), np.interp(-x, -C.ev(np.stack([np.full(400, z), bbs], -1))[:, 0], bbs)], -1)
        k.add("heater", ribbon_(C, ab, 0.0011, -0.0060))
    # ---- door glass in its black frame
    fs = lambda p, br=(5.6, 10.29): C.find(p, SY, br)
    dlo = roundpoly(DLO + [(0.500, 0.8850), (0.100, 0.8750), (-0.300, 0.8625), (-0.500, 0.8560, 0.004)], step=0.010)
    dg = roundpoly(DOOR_GLASS + [(0.500, 0.8985), (0.100, 0.8890), (-0.300, 0.8765)], step=0.010)
    # the glass has no frame of its own: the surround stays on the body, only its lower rail is the door's
    z_ = np.linspace(-0.487, 0.818, 40)
    low_ = np.interp(z_, [-0.487, -0.300, 0.100, 0.500, 0.745], [0.8790, 0.8775, 0.8900, 0.8995, 0.9045])
    sill_ = Polygon(np.vstack([np.column_stack([z_, low_]), [(0.818, 0.80), (-0.60, 0.80), (-0.60, 0.905), (-0.506, 0.905)]]))
    ring_ = Polygon(dlo).difference(Polygon(dg))
    for part_ in (ring_.difference(sill_), ring_.intersection(sill_)):
        part_ = max(getattr(part_, "geoms", [part_]), key=lambda q: q.area)
        lp = np.array(shapely.segmentize(part_.exterior, 0.010).coords)[:-1]
        k.add("trim", panel(C, fs(lp), off=-0.0018, gap=0.0016, r=0.0030, depth=0.012, da=0.03, db=0.02), mirror=True)
    k.add("glass", panel(C, fs(np.array(Polygon(dg).buffer(0.010).exterior.coords)[:-1]), off=-0.010, gap=0, r=0, depth=0, da=0.06, db=0.04), mirror=True)
    # weather strip along the belt and a raised edge down the B-pillar
    ch = line(C, [(-0.500, 0.8625), (-0.300, 0.8690), (0.100, 0.8815), (0.500, 0.8915), (0.822, 0.8975)], SY, (5.6, 8.6), step=0.02)
    k.add("rubber", sweep(C.ev(ch) + C.normal(ch) * 0.0015, rrect(0.007, 0.013, 0.003, 3), C.normal(ch)), mirror=True)
    ch = line(C, [(0.655, 1.236), (0.768, 1.030), (0.832, 0.905)], SY, (5.6, 10.29), step=0.02)
    k.add("rubber", sweep(C.ev(ch) + C.normal(ch) * 0.0010, rrect(0.010, 0.008, 0.0025, 3), C.normal(ch)), mirror=True)
    # ---- fuel door on the right rear quarter
    fuel_door(k, C, fd)
    cuts = dict(hood=hood, shut=hoodl, fuel=fd, header=roof_rear, rail=seam, round=round_)
    return {"door": fs(dg), "quarter": q, "screen": screen, "hatch": g, "cuts": cuts}


def ribbon_(S, ab, half, off):
    from exterior import ribbon

    n = S.normal(ab)
    return ribbon(S.ev(ab) + n * off, n, half)


def wheelhouses(k, F, C):
    for which, zc, x0, S in (("F", -1.2975, 0.835, F), ("R", 1.2975, 0.846, C)):
        c = arch(which, 0.004)
        if which == "F":  # the bumper finishes the front of the opening
            c = np.vstack([roundpoly(BUMPER_EDGE["F"][::-1], closed=False, step=0.012)[:-1], c[(c[:, 1] > 0.50) | (c[:, 0] > -1.3)]])
        c = c[np.linspace(0, len(c) - 1, 150).astype(int)]
        n = len(c)
        lip = np.minimum(x0, S.ev(S.find(c, SY, (0, 6.6)))[:, 0] - 0.006)  # starts behind the pressed edge of the wing
        rows = []
        for x, s in ((lip, 1.0), (lip - 0.035, 1.02), (0.70, 1.02), (0.60, 1.02), (0.52, 0.9), (0.50, 0.1)):
            rows.append(np.stack([np.broadcast_to(x, n), 0.33 + (c[:, 1] - 0.33) * s, zc + (c[:, 0] - zc) * s], -1))
        g = Grid(np.stack(rows, 1), b=np.arange(6.0)).orient((0.5, 1.5), (0, -1, 0))
        k.add("void", split(skin(g, 60, 17)), mirror=True)


# ------------------------------------------------------------------ side trim
STRIPE = 0.0150


def moulding_strip(k, S, loop, br, axes=SY, ar=None):
    ab = S.find(loop, axes, br, ar)
    k.add("paint", panel(S, ab, gap=0, r=0.0030, depth=0.012, off=0.0075, da=0.010, db=0.008, offset=flare(S)), mirror=True)


def side_trim(k, F, C):
    top = lambda z: np.interp(z, [-2.0, -1.58, -1.04, 0, 0.8, 1.03], [0.5480, 0.5505, 0.5650, 0.5880, 0.5980, 0.6020])
    bot = lambda z: np.interp(z, [-2.0, -1.58, -1.04, 0, 0.8, 1.03], [0.5020, 0.5025, 0.5030, 0.5200, 0.5350, 0.5400])

    def strip(S, z0, z1, cut0=0.0, cut1=0.0):
        zz = np.linspace(z0, z1, max(3, int((z1 - z0) / 0.06)))
        up = [(z0 + cut0, top(z0), 0.003)] + [(z, top(z)) for z in zz[1:-1] if z0 + cut0 < z < z1 - cut1] + [(z1 - cut1, top(z1), 0.003)]
        dn = [(z1, bot(z1), 0.003)] + [(z, bot(z)) for z in zz[1:-1][::-1]] + [(z0, bot(z0), 0.003)]
        moulding_strip(k, S, roundpoly(up + dn, step=0.02), (0, 5.4))
        a, b = z0 + 0.004, z1 - 0.004
        s0 = lambda z: bot(z) + 0.0125 + 0.0025 * smoothstep(-1.1, 0.0, z) - 0.0040 * smoothstep(-1.2, -1.9, z)
        for lo, hi, off, m in ((0.0, STRIPE, 0.0088, "alloy"), (0.0040, 0.0056, 0.0094, "groove"), (0.0094, 0.0110, 0.0094, "groove"), (-0.0012, 0.0, 0.0089, "groove"), (STRIPE, STRIPE + 0.0012, 0.0089, "groove")):
            q = np.linspace(a + 0.004, b - 0.004 - 0.5 * (cut1 if cut1 > 0 else 0), 40)
            lp = np.vstack([np.stack([q, s0(q) + hi], -1), np.stack([q, s0(q) + lo], -1)[::-1]])
            k.add(m, panel(S, S.find(lp, SY, (0, 5.4)), off=off, gap=0, r=0, depth=0, da=0.010, db=0.03, offset=flare(S)), mirror=True)

    strip(F, -1.990, -1.600, 0, -0.020)
    strip(F, -1.018, -0.6630, -0.030, 0)
    strip(C, -0.6540, 0.8130)
    strip(C, 0.8260, 1.030, 0, -0.040)
    # amber marker let into the front strip
    am = lambda d: roundpoly([(-1.803 - d, 0.5405 + d, 0.003), (-1.650 + d, 0.5410 + d, 0.003), (-1.650 + d, 0.5075 - d, 0.003), (-1.803 - d, 0.5070 - d, 0.003)], step=0.01)
    k.add("trim", panel(F, F.find(am(0.0030), SY, (0, 5.6)), off=0.0088, gap=0, r=0.001, depth=0.004, da=0.010, db=0.04, offset=flare(F)), mirror=True)
    k.add("amber", panel(F, F.find(am(0), SY, (0, 5.6)), off=0.0108, gap=0, r=0.0018, depth=0.004, da=0.010, db=0.04, offset=flare(F)), mirror=True)
    # moulded sill skirt with a tucked black underside
    zs = np.linspace(-0.9365, 0.926, 70)
    lift = lambda z: np.interp(z, [-0.9365, 0.926], [0.0, 0.012])
    rows = [(-0.040, 0.2930), (-0.0355, 0.2840), (-0.0285, 0.2795), (-0.0240, 0.2720), (-0.0245, 0.2400), (-0.0285, 0.2140), (-0.0370, 0.2040), (-0.095, 0.2025)]
    g = Loft(zs, [lambda z, r=r: (W(z) + r[0], r[1] + lift(z), z) for r in rows], [0.001, 0.003, 0.004, 0.005, 0.006, 0.005, 0.004, 0.01], sub=8).orient((0, 3), (1, 0, 0))
    k.add("paint", skin(g, 50, 57), mirror=True)
    k.add("rubber", rbox(0.11, 0.05, 1.82, 0.012).move(0.742, 0.194, 0.0), mirror=True)


def handles(k, C):
    f = lambda p: C.find(p, SY, (3, 6.4))
    fr = roundpoly([(0.553, 0.7905, 0.012), (0.742, 0.7935, 0.012), (0.742, 0.7010, 0.014), (0.556, 0.6985, 0.014)], step=0.006)
    pocket = roundpoly([(0.5655, 0.7440, 0.004), (0.6930, 0.7455, 0.004), (0.6930, 0.7130, 0.010), (0.5700, 0.7115, 0.010)], step=0.006)
    lever = roundpoly([(0.5625, 0.7820, 0.005), (0.7030, 0.7840, 0.005), (0.7030, 0.7500, 0.005), (0.5625, 0.7480, 0.005)], step=0.006)
    k.add("void", panel(C, f(np.array(Polygon(fr).buffer(0.0022).exterior.coords)[:-1]), [f(np.array(Polygon(pocket).buffer(0.004).exterior.coords)[:-1])], hole_gap=0, off=0.0007, gap=0, r=0, depth=0, da=0.03, db=0.03), mirror=True)
    k.add("paint", panel(C, f(fr), [f(pocket)], off=0.0022, gap=0, hole_gap=0, r=0.0022, depth=0.030, da=0.02, db=0.02), mirror=True)
    k.add("paint", panel(C, f(lever), off=0.0068, gap=0, r=0.0035, depth=0.008, da=0.03, db=0.03), mirror=True)
    # the hand well slopes back under the lever
    c = C.ev(f([(0.632, 0.7285)]))[0]
    k.add("paint", rbox(0.010, 0.066, 0.150, 0.0).xf(rot((0, 0, 1), -16)).move(*(c + A([-0.027, 0.008, 0]))), mirror=True)
    p, n = C.ev(f([(0.7185, 0.7275)]))[0], C.normal(f([(0.7185, 0.7275)]))[0]
    k.add("chrome", lathe([(0, 0.0062), (0.0082, 0.0062), (0.0098, 0.0050), (0.0098, -0.002)], 24, "x").move(*(p + n * 0.0018)), mirror=True)
    k.add("void", rbox(0.002, 0.009, 0.0018, 0).move(*(p + n * 0.0080)), mirror=True)


def mirrors(k, C):
    """Painted door mirrors: one swept shell that grows out of the triangle at the front corner of the glass."""
    edge = roundpoly([(-1.0, 0.94, 0.20), (0.93, 1.0, 0.26), (1.0, -0.90, 0.30), (-0.80, -1.0, 0.24)], step=0.05)
    keys = [
        (0.00, (0.880, 0.910, -0.292), (0.090, -0.002, 0.018), (-0.006, 0.050, -0.004)),
        (0.25, (0.875, 0.910, -0.340), (0.085, -0.002, 0.006), (-0.007, 0.050, -0.002)),
        (0.50, (0.852, 0.906, -0.392), (0.070, -0.002, -0.022), (-0.009, 0.043, 0)),
        (0.75, (0.816, 0.897, -0.436), (0.040, -0.004, -0.050), (-0.013, 0.031, 0)),
        (1.00, (0.768, 0.888, -0.462), (0.012, -0.004, -0.064), (-0.013, 0.024, 0)),
    ]
    part = Kit("mirror")
    E_swept(part, edge, keys)
    for mat, ps in part.parts.items():
        for p in ps:
            if mat == "paint":  # its root must not reach through the glass into the cabin
                out = np.abs(p.v[:, 0]) - C.ev(C.find(p.v[:, [2, 1]], SY, (5.0, 10.29)))[:, 0] > -0.007
                p.f = [f for f in p.f if out[list(f)].all()]
            if len(p.f):
                k.add(mat, p)
    sail = roundpoly([(-0.540, 0.8665, 0.003), (-0.376, 0.8715, 0.004), (-0.376, 0.9560, 0.008)], step=0.008)
    k.add("paint", panel(C, C.find(sail, SY, (5.6, 10.29)), off=0.0055, gap=0, r=0.0035, depth=0.008, da=0.03, db=0.03), mirror=True)


# ------------------------------------------------------------------ nose
def arcpath(points, sigma=0.022):
    """Half plan line, mirrored, by signed arc length."""
    p = smoothline(points, sigma, 0.004)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    f = lambda q: (np.sign(q) * np.interp(np.abs(q), s, p[:, 0]), np.interp(np.abs(q), s, p[:, 1]))
    f.len, f.x, f.z, f.s = s[-1], p[:, 0], p[:, 1], s
    return f


LP = arcpath([(0, -2.232), (0.223, -2.228), (0.40, -2.209), (0.55, -2.178), (0.645, -2.142), (0.710, -2.096), (0.750, -2.046), (0.775, -1.996)])
BF = arcpath([(0, -2.297), (0.30, -2.291), (0.50, -2.268), (0.645, -2.223), (0.728, -2.160), (0.760, -2.075), (0.786, -1.985)] + [(W(z) + 0.0015, z) for z in np.arange(-1.92, -1.54, 0.03)], 0.030)


def fascia(k):
    aa = np.linspace(-LP.len, LP.len, 361)
    T, Bt = 0.5490, 0.4985
    face = Loft(aa, [path_row(LP, T, 0), path_row(LP, 0.525, 0), path_row(LP, Bt, 0)], [0, 0.02, 0], sub=6).orient((0, 1), (0, 0, -1))
    ax = lambda x: float(np.interp(x, LP.x, LP.s))
    bof = lambda y: (T - A(y)) / (T - 0.525) if np.all(A(y) >= 0.525) else 1 + (0.525 - A(y)) / (0.525 - Bt)
    def rect(a0, a1, y0, y1, r=0.004, step=0.008):
        q = roundpoly([(a0, y1, r), (a1, y1, r), (a1, y0, r), (a0, y0, r)], step=step)
        return np.stack([q[:, 0], np.where(q[:, 1] >= 0.525, (T - q[:, 1]) / (T - 0.525), 1 + (0.525 - q[:, 1]) / (0.525 - Bt))], -1)
    # the dark slot everything sits in
    slot = Loft(aa, [path_row(LP, 0.5530, 0.010), path_row(LP, 0.5515, 0.011), path_row(LP, 0.5495, 0.034), path_row(LP, 0.4960, 0.034), path_row(LP, 0.4940, 0.000)], [0.001, 0.002, 0.002, 0.002, 0.001], sub=6).orient((0, 2.5), (0, 0, -1))
    k.add("void", skin(slot, 200, 25))
    y0, y1 = 0.5020, 0.5455
    end = LP.len - 0.004
    clear, amber = rect(ax(0.412), ax(0.560), y0, y1), rect(ax(0.560) + 0.0012, end, y0, y1)
    k.add("gloss", panel(face, rect(ax(0.4065), end + 0.003, y0 - 0.0030, y1 + 0.0030), [clear, amber], gap=0, hole_gap=0, r=0.001, depth=0.022, da=0.02, db=0.2), mirror=True)
    k.add("clearlens", panel(face, clear, off=0.0035, gap=0.0014, r=0.0035, depth=0.012, da=0.012, db=0.2), mirror=True)
    k.add("amber", panel(face, amber, off=0.0035, gap=0.0014, r=0.0035, depth=0.012, da=0.012, db=0.2), mirror=True)
    for lo, hi, mat in ((clear[:, 0].min() + 0.003, clear[:, 0].max() - 0.003, "reflector"), (amber[:, 0].min() + 0.003, ax(0.735), "amberback")):
        n, m = 36, 14
        u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, m), indexing="ij")
        ab = np.stack([lo + (u + 1) / 2 * (hi - lo), 1 + 0.88 * v], -1).reshape(-1, 2)
        d = 0.026 * (1 - np.clip(0.8 * np.abs(u) ** 2.6 + 0.5 * np.abs(v) ** 2.4, 0, 1)) + 0.002
        g = Grid((face.ev(ab) - face.normal(ab) * d.reshape(-1, 1)).reshape(n, m, 3)).orient((0.5, 0.5), (0, 0, -1))
        k.add(mat, skin(g, 40, 16), mirror=True)
        c = [[(lo + hi) / 2, 1.0]]
        k.add("bulb", lathe([(0, 0.010), (0.005, 0.008), (0.0065, 0.003), (0.005, -0.004), (0.003, -0.012)], 14).move(*(face.ev(c)[0] - face.normal(c)[0] * 0.018)), mirror=True)
    # vertical flutes moulded inside the clear lens
    for q in np.linspace(clear[:, 0].min() + 0.008, clear[:, 0].max() - 0.008, 17):
        p = face.ev([[q, 0.25], [q, 1.75]]) - face.normal([[q, 0.25], [q, 1.75]]) * 0.0015
        k.add("clearlens", tube(p, 0.0012, 5), mirror=True)
    grille(k, face, ax, y0, y1)
    bumper_front(k)


def grille(k, face, ax, y0, y1):
    """Black diamond lattice across the nose, in a thin frame."""
    w = ax(0.4045)
    b = lambda y: np.where(y >= 0.525, (0.5490 - y) / 0.024, 1 + (0.525 - y) / 0.0265)
    out = roundpoly([(-w, y1 + 0.002, 0.003), (w, y1 + 0.002, 0.003), (w, y0 - 0.002, 0.003), (-w, y0 - 0.002, 0.003)], step=0.02)
    inn = roundpoly([(-w + 0.004, y1 - 0.001, 0.002), (w - 0.004, y1 - 0.001, 0.002), (w - 0.004, y0 + 0.001, 0.002), (-w + 0.004, y0 + 0.001, 0.002)], step=0.02)
    on = lambda q: np.stack([q[:, 0], b(q[:, 1])], -1)
    k.add("trim", panel(face, on(out), [on(inn)], off=0.002, gap=0, hole_gap=0, r=0.0010, depth=0.010, da=0.05, db=0.2))
    pitch, h = 0.0262, y1 - y0
    slope = pitch / 0.0218
    for sgn in (1, -1):
        for i in range(-int(2 * w / pitch) - 3, int(2 * w / pitch) + 4):
            q0 = i * pitch * 0.5 * 2 * 0.5
            a0, a1 = q0 - sgn * slope * h / 2, q0 + sgn * slope * h / 2
            t = np.linspace(0, 1, 7)
            a, y = a0 + (a1 - a0) * t, y0 + h * t
            ok = np.abs(a) < w - 0.002
            if ok.sum() < 2:
                continue
            ab = np.stack([a[ok], b(y[ok])], -1)
            k.add("trim", sweep(face.ev(ab) - face.normal(ab) * (0.0045 if sgn > 0 else 0.0055), rrect(0.0021, 0.0080, 0.0006, 1), face.normal(ab)))


def bumper_front(k):
    aa = np.linspace(-BF.len, BF.len, 401)
    # the tuck under the nose fades out round the corners, where the sides drop almost straight
    row = lambda y, d: path_row(BF, y, (lambda a: d * (1 - 0.72 * smoothstep(0.55, 1.0, np.abs(a)))) if y < 0.37 and d < 0.04 else d)
    rows = [row(0.4970, 0.085), row(0.4968, 0.016), row(0.4860, 0.0025), row(0.4480, 0.0), row(0.3860, 0.0), row(0.3560, 0.0085), row(0.3000, 0.0260), row(0.2650, 0.0375), row(0.2430, 0.0365), row(0.2180, 0.0255), row(0.2020, 0.0270), row(0.1900, 0.0440), row(0.1880, 0.0900)]
    S = Loft(aa, rows, [0.003, 0.009, 0.008, 0.012, 0.014, 0.010, 0.020, 0.012, 0.012, 0.008, 0.008, 0.008, 0.01], sub=10).orient((0, 4), (0, 0, -1))
    f = lambda p, step=0.010: S.find(roundpoly(p, step=step), XY, (3.5, 9.3), (-0.85, 0.85))
    intake = f([(-0.500, 0.3445, 0.010), (0.500, 0.3445, 0.010), (0.478, 0.2400, 0.030), (-0.478, 0.2400, 0.030)])
    fog = f([(0.5320, 0.3215, 0.014), (0.6920, 0.3245, 0.014), (0.6880, 0.2200, 0.014), (0.5380, 0.2160, 0.014)], 0.006)
    n, B = 240, S.b[-1]
    e = roundpoly(BUMPER_EDGE["F"], closed=False, step=0.012)
    edge = S.find(e, SY, (0.9, 11.5), (0.9, BF.len))
    ends = [np.array([[edge[0, 0], 0.0]]), edge, np.array([[edge[-1, 0], B]])]
    right = np.vstack(ends)
    ol = np.vstack([np.stack([np.linspace(-right[0, 0], right[0, 0], n), np.zeros(n)], -1), right[1:-1], np.stack([np.linspace(right[-1, 0], -right[-1, 0], n), np.full(n, B)], -1), right[1:-1][::-1] * A([-1, 1])])
    skin_ = panel(S, ol, [intake, fog, flip_a(fog)], gap=0.002, hole_gap=0, r=0.0035, depth=0.026, da=0.016, db=0.010)
    # the return edge ends where the top turns in, or its corner would hang into the wheel opening
    c, nz = (A([q[list(f)].mean(0) for f in skin_.f]) for q in (skin_.v, skin_.n))
    hang = (np.abs(c[:, 0]) > 0.79) & (c[:, 1] > 0.43) & (c[:, 2] > -1.66) & (nz[:, 2] > 0.9)
    skin_.f = [f for f, h in zip(skin_.f, hang) if not h]
    k.add("paint", skin_)
    # lower intake: dark throat, three body-colour slats and their uprights
    k.add("void", rbox(1.10, 0.15, 0.02, 0.0).move(0, 0.290, -2.140))
    path = lambda y, d, w: (lambda q: np.stack([BF(q)[0], 0 * q + y, BF(q)[1] + d], -1))(np.linspace(-w, w, 60))
    for y, w, d in ((0.3130, 0.499, 0.036), (0.2830, 0.492, 0.046)):
        k.add("trim", split(sweep(path(y, d + 0.012, w), rrect(0.040, 0.0085, 0.0035, 3), (0, 1, 0)), 40))
    k.add("trim", split(sweep(path(0.2570, 0.066, 0.482), rrect(0.030, 0.0060, 0.0025, 3), (0, 1, 0)), 40))
    for x in np.linspace(-0.36, 0.36, 5):
        k.add("trim", rbox(0.0065, 0.108, 0.030, 0.002, 2).move(x, 0.292, float(np.interp(abs(x), BF.x, BF.z)) + 0.070))
    # fog lamps: housing, reflector, fluted lens
    c = f([(0.6125, 0.2705)])[0:1] if False else S.find([(0.6125, 0.2705)], XY, (3.5, 9.3), (0, 0.85))
    o, nn = S.ev(c)[0], S.normal(c)[0]
    nn = A([nn[0], nn[1] * 0.25, nn[2]])
    nn /= np.linalg.norm(nn)
    r = np.cross((0, 1, 0), nn)
    r /= np.linalg.norm(r)
    M = np.column_stack([r, np.cross(nn, r), nn])
    put = lambda p, dz=0.0: p.xf(M, o + nn * dz)
    lens = [(-0.0615, 0.0385, 0.012), (0.0615, 0.0385, 0.012), (0.0600, -0.0385, 0.012), (-0.0600, -0.0385, 0.012)]
    P = Plane((0, 0, 0), (1, 0, 0), (0, 1, 0))
    lo = roundpoly(lens, step=0.006)
    big = np.array(Polygon(lo).buffer(0.024).exterior.coords)[:-1]
    k.add("void", put(panel(P, big, gap=0, r=0, depth=0, da=0.05, db=0.05), -0.042), mirror=True)
    k.add("trim", put(panel(P, np.array(Polygon(lo).buffer(0.0035).exterior.coords)[:-1], [lo], gap=0, hole_gap=0, r=0.0015, depth=0.030, da=0.05, db=0.05), -0.013), mirror=True)
    k.add("clearlens", put(panel(P, lo, gap=0.0004, r=0.0045, depth=0.008, da=0.012, db=0.012, offset=lambda ab: 0.0025 * (1 - (ab[:, 0] / 0.0615) ** 2)), -0.013), mirror=True)
    for x in np.linspace(-0.050, 0.050, 21):
        k.add("clearlens", put(tube([(x, -0.032, 0), (x, 0.032, 0)], 0.0014, 5), -0.016), mirror=True)
    u, v = np.meshgrid(np.linspace(-1, 1, 26), np.linspace(-1, 1, 18), indexing="ij")
    d = -0.030 * (1 - np.clip(0.7 * np.abs(u) ** 2.4 + 0.6 * np.abs(v) ** 2.4, 0, 1)) - 0.018
    g = Grid(np.stack([u * 0.060, v * 0.0375, d], -1)).orient((0.5, 0.5), (0, 0, 1))
    k.add("reflector", put(skin(g, 26, 18)), mirror=True)
    k.add("bulb", put(lathe([(0, 0.010), (0.006, 0.008), (0.0075, 0.0), (0.004, -0.010)], 16), -0.032), mirror=True)
    # flexible black chin under the bumper
    chin = Loft(np.linspace(-BF.len + 0.13, BF.len - 0.13, 200), [row(0.1950, 0.055), row(0.1880, 0.036), row(0.1660, 0.030), row(0.1470, 0.036), row(0.1445, 0.050), row(0.1480, 0.12)], [0.002, 0.004, 0.006, 0.004, 0.003, 0.004], sub=6).orient((0, 2), (0, 0, -1))
    k.add("rubber", skin(chin, 160, 31))


# ------------------------------------------------------------------ tail
BR = arcpath([(0, 2.335), (0.30, 2.333), (0.55, 2.317), (0.695, 2.283), (0.786, 2.222), (0.832, 2.135), (0.8475, 2.03)] + [(W(z) + 0.0045, z) for z in np.arange(1.93, 1.47, -0.03)], 0.030)


def tail(k, C):
    aa = np.linspace(-S_END, S_END, 521)

    # above the lamps the panel leans out to an edge just behind the black glass
    P8 = rear_path(0.8475)
    out = lambda x: np.interp(np.abs(x), [0, 0.30, 0.50, 0.577, 0.612, 0.640, 0.671], [0.0233, 0.0240, 0.0235, 0.0165, 0.0090, 0.0065, 0.0060])
    edge_y = lambda x: 0.9262 - 0.0100 * np.clip(np.abs(x) / CUT_X, 0, 1.05) ** 2.2
    on_glass = lambda x, z: C.ev(C.find(np.stack([np.minimum(z, 2.12), np.minimum(np.abs(x), 0.68)], -1), TOPV, (6.9, C.b[-1] / 2)))[:, 1]

    def brim(a):
        x, z = P8(a)
        return x, z + out(x)

    def deck(inset, mix):
        def f(a):
            x, z = brim(a)
            x0, z0 = brim(a - 1e-3)
            x1, z1 = brim(a + 1e-3)
            l = np.hypot(x1 - x0, z1 - z0) + 1e-9
            x, z = x + (z1 - z0) / l * inset, z - (x1 - x0) / l * inset
            return x, on_glass(x, z) * (1 - mix) + edge_y(x) * mix, z

        return f

    rim = lambda dy, dz: (lambda a: (brim(a)[0], edge_y(brim(a)[0]) - dy, brim(a)[1] + dz))
    face = lambda y: (lambda a: (P8(a)[0], y + 0 * a, P8(a)[1] + out(P8(a)[0]) * (y - 0.8475) / 0.0787))

    def at(y):
        P = rear_path(y)
        return lambda a: (P(a)[0], y + 0 * a, P(a)[1])

    ys = [0.890, 0.8475, 0.800, 0.750, 0.700, 0.660, 0.620, 0.560]
    Q = Loft(aa, [deck(0.085, 0.0), deck(0.034, 0.5), rim(0.0, -0.002), rim(0.0125, 0.0025), face(ys[0])] + [at(y) for y in ys[1:]], [0.03, 0.02, 0.0025, 0.006, 0.012, 0.012, 0.02, 0.03, 0.03, 0.02, 0.02, 0.01], sub=12).orient((0, 6), (0, 0, 1))
    b2y = lambda b: np.interp(b, np.arange(4, 12), ys)
    y2b = lambda y: np.interp(-A(y), -A(ys), np.arange(4, 12))
    walk = np.linspace(0, S_SIDE, 900)

    def s_x(x, y=0.75):
        x, y = np.broadcast_arrays(A(x, float), A(y, float))
        s = np.array([np.sign(a) * np.interp(abs(a), rear_path(b)(walk)[0], walk) for a, b in zip(x.ravel(), y.ravel())]).reshape(x.shape)
        return s if s.ndim else float(s)

    s_z = lambda z: S_SIDE + (2.0 - z)
    grid = lambda pts: A([(s, y2b(y)) for s, y in pts])
    # ---- hatch: deck lip and the short face above the lamps
    n = 140
    ex = CUT_X - 0.0
    xs = np.linspace(ex, -ex, n)
    top = Q.find(np.stack([np.full(n, 2.125), xs], -1), TOPV, (0, 2.2), (-0.8, 0.8))
    yb = 0.8475
    bot = np.stack([s_x(np.linspace(-ex, ex, n), yb), np.full(n, y2b(yb))], -1)
    se = s_x(np.linspace(-ex, ex, n), yb)
    brink = lambda b: np.stack([se, np.full(n, b)], -1)
    k.add("gloss", panel(Q, np.vstack([top[::-1], brink(1.99)[::-1]]), gap=0.001, r=0.0008, depth=0.006, da=0.014, db=0.02, seam=lambda ab: (Q.ev(ab)[:, 2] > 2.1275).astype(float)))
    k.add("paint", panel(Q, np.vstack([brink(2.02), bot[::-1]]), da=0.014, db=0.012))
    # ---- lamp panel: one red sweep from corner to corner round the plate recess
    ylo, yhi = 0.6655, 0.8435
    XL = LAMP_X
    def quad(x0, x1, y0, y1, r=0.0, step=0.010, fx1=None):
        q = roundpoly([(x0, y1, r), (x1, y1, r), (x1, y0, r), (x0, y0, r)], step=step)
        if fx1:  # follow the slanted outer edge
            q[:, 0] = np.where(q[:, 0] > x1 - 0.03, q[:, 0] - x1 + fx1(q[:, 1]), q[:, 0])
        return np.stack([s_x(q[:, 0], q[:, 1]), y2b(q[:, 1])], -1)
    outer = quad(0.300, 0.768, ylo + 0.004, yhi - 0.004, 0.010, fx1=lambda y: XL(y) - 0.0085)
    inner = quad(0.206, 0.2965, ylo + 0.004, yhi - 0.004, 0.004)
    bar = quad(-0.2045, 0.2045, 0.8110, yhi - 0.004, 0.003)
    ed = np.linspace(ylo, yhi, 14)
    band = np.vstack([np.stack([s_x(XL(ed) - 0.001, ed), y2b(ed)], -1), np.stack([-s_x(XL(ed) - 0.001, ed), y2b(ed)], -1)[::-1]])
    slot = shapely.box(s_x(-0.2025), y2b(0.8095), s_x(0.2025), y2b(0.55))
    band = A(Polygon(Q_dense(band)).difference(slot).exterior.coords)[:-1]
    band = Q_dense(band)
    k.add("gloss", panel(Q, band, [outer, flip_a(outer), inner, flip_a(inner), bar], hole_gap=0, r=0.002, depth=0.028, da=0.02, db=0.12))
    strips = [quad(0.552, 0.742, y, y + 0.0265, 0.003) for y in (0.6885, 0.7300, 0.7715)]
    k.add("redlens", panel(Q, outer, strips, off=0.0045, gap=0.0006, hole_gap=0, r=0.0035, depth=0.010, da=0.02, db=0.10), mirror=True)
    for s_ in strips:
        k.add("clearlens", panel(Q, s_, off=0.0040, gap=0.0006, r=0.0010, depth=0.008, da=0.02, db=0.10), mirror=True)
    k.add("redpanel", panel(Q, inner, off=0.0045, gap=0.0006, r=0.0030, depth=0.010, da=0.02, db=0.10), mirror=True)
    k.add("redpanel", panel(Q, bar, off=0.0045, gap=0.0006, r=0.0030, depth=0.010, da=0.02, db=0.10))
    for x0, x1, dpt, m in ((0.304, 0.548, 0.014, "redback"), (0.549, 0.750, 0.014, "reflector")):
        k.add(m, panel(Q, quad(x0, x1, ylo + 0.006, yhi - 0.006), off=-dpt, gap=0, r=0, depth=0, da=0.03, db=0.2), mirror=True)
    # fine horizontal optics behind the red
    for y in np.arange(ylo + 0.012, yhi - 0.010, 0.0088):
        sx = np.linspace(s_x(0.306), s_x(0.545), 12)
        ab = np.stack([sx, np.full(12, y2b(y))], -1)
        k.add("redback", sweep(Q.ev(ab) - Q.normal(ab) * 0.0055, rrect(0.0030, 0.0022, 0.0008, 1), Q.normal(ab)), mirror=True)
    c = Q.ev([[s_x(0.255), y2b(0.7560)]])[0]
    k.add("chrome", lathe([(0, 0.0085), (0.0085, 0.0085), (0.0105, 0.0070), (0.0110, 0.0)], 28).move(*c))
    k.add("void", rbox(0.0020, 0.010, 0.002, 0).move(*(c + A([0, 0, 0.0085]))))
    # plate recess with its number plate and lamps
    k.add("trim", panel(Q, quad(-0.203, 0.203, 0.622, 0.812), off=-0.026, gap=0, r=0, depth=0, da=0.05, db=0.2))
    pz = float(Q.ev([[0, y2b(0.72)]])[0, 2]) - 0.014
    M = rot((1, 0, 0), 3)
    k.add("rubber", rbox(0.318, 0.165, 0.006, 0.002, 2).xf(M).move(0, 0.7245, pz - 0.0045))
    v = A([(-0.1525, -0.076, 0), (0.1525, -0.076, 0), (0.1525, 0.076, 0), (-0.1525, 0.076, 0)])
    k.add("plate", Part(v @ M.T + A([0, 0.7245, pz + 0.0006]), [(0, 1, 2, 3)], np.tile(M @ A([0, 0, 1.0]), (4, 1)), [(0, 0), (1, 0), (1, 1), (0, 1)]))
    for x in (-0.105, 0.105):
        k.add("chrome", lathe([(0, 0.004), (0.004, 0.003), (0.0055, 0.0)], 12).move(x, 0.7865, pz + 0.005))
        k.add("trim", rbox(0.05, 0.012, 0.026, 0.004, 2).move(x, 0.8035, pz - 0.001))
    # ---- body-colour band below the lamps, carried round to the wheel openings
    top_ = lambda s: np.interp(np.abs(s), [s_x(0.70), S_SIDE, s_z(1.55)], [0.6485, 0.6350, 0.6240])
    bot_ = lambda s: np.interp(np.abs(s), [s_x(0.70), S_SIDE, s_z(1.55)], [0.5820, 0.5800, 0.5745])
    low = Q_dense(A([(-s_x(0.80), y2b(0.6655)), (s_x(0.80), y2b(0.6655)), (s_x(0.80), y2b(0.570)), (-s_x(0.80), y2b(0.570))]))
    low = Q_dense(A(Polygon(low).difference(shapely.box(s_x(-0.2025), y2b(0.70), s_x(0.2025), y2b(0.630))).exterior.coords)[:-1])
    k.add("paint", panel(Q, low, gap=0.002, r=0.002, depth=0.012, da=0.03, db=0.12))
    def strip(s0, s1, lead=0.0):
        q, u = np.linspace(s0, s1, 60), np.linspace(s0, s1 + lead, 60)
        lp = np.vstack([np.stack([u, top_(u)], -1), np.stack([q, bot_(q)], -1)[::-1]])
        return np.stack([lp[:, 0], y2b(lp[:, 1])], -1)
    sc = s_x(0.412)
    end = s_z(1.553)
    add = lambda mat, lp, off, both, **kw: k.add(mat, panel(Q, lp, off=off, gap=0, da=0.010, db=0.08, offset=flare(Q), **kw), mirror=both)
    notch = quad(-0.200, 0.200, 0.630, 0.6700, 0.006)
    mid = strip(-sc + 0.0010, sc - 0.0010)
    mid[:, 1] = np.where((np.abs(mid[:, 0]) < s_x(0.206)) & (mid[:, 1] < y2b(0.628)), y2b(0.6265), mid[:, 1])
    add("paint", mid, 0.0070, False, r=0.003, depth=0.010)
    add("paint", strip(sc + 0.0010, end, 0.020), 0.0070, True, r=0.003, depth=0.010)
    for lo, hi, off, m in ((0.0, STRIPE, 0.0083, "alloy"), (0.0040, 0.0056, 0.0089, "groove"), (0.0094, 0.0110, 0.0089, "groove"), (-0.0012, 0.0, 0.0084, "groove"), (STRIPE, STRIPE + 0.0012, 0.0084, "groove")):
        for a0, a1, both in ((-sc + 0.004, sc - 0.004, False), (sc + 0.004, end - 0.022, True)):
            q = np.linspace(a0, a1, 70)
            lp = np.vstack([np.stack([q, y2b(bot_(q) + 0.0115 + hi)], -1), np.stack([q, y2b(bot_(q) + 0.0115 + lo)], -1)[::-1]])
            add(m, lp, off, both, r=0, depth=0)
    # red marker on each side
    rm = lambda d: Q_dense(np.stack([[s_z(2.025) - d, s_z(1.862) + d, s_z(1.862) + d, s_z(2.025) - d], y2b(A([0.6210 + d, 0.6210 + d, 0.5850 - d, 0.5850 - d]))], -1))
    add("trim", rm(0.003), 0.0086, True, r=0.001, depth=0.004)
    add("redpanel", rm(0.0), 0.0105, True, r=0.0018, depth=0.004)
    # badge on the right of the band
    for word, size, x, sp in (("TOYOTA", 0.0175, 0.4900, 1.05), ("SUPRA", 0.0235, 0.6330, 1.18)):
        p = lettering(word, size, 0.0010, spacing=sp)
        if word == "SUPRA":
            p = p.xf(np.diag([1.35, 1.0, 1.0]))
        ab = np.stack([s_x(x + p.v[:, 0]), y2b(0.6150 + p.v[:, 1])], -1)
        k.add("chrome", split(Part(Q.ev(ab) + Q.normal(ab) * (0.0072 + p.v[:, 2:3]), p.f), 30))
    bumper_rear(k)
    wing(k, C)
    sill(k, C, Q)
    return Q


def Q_dense(loop, step=0.02):
    """Resample a coarse (s,b) loop so panel edges follow the curve of the tail."""
    lp = np.vstack([loop, loop[:1]])
    out = []
    for a, b in zip(lp[:-1], lp[1:]):
        m = max(1, int(np.ceil(max(abs(b[0] - a[0]) / step, abs(b[1] - a[1]) / 0.25))))
        out += [a + (b - a) * i / m for i in range(m)]
    return A(out)


def bumper_rear(k):
    aa = np.linspace(-BR.len, BR.len, 421)
    t = lambda a: 1 - smoothstep(1.66, 2.30, BR(a)[1])  # 0 across the back, 1 at the wheel openings
    def row(y_back, y_side, d):
        P = lambda a: BR(a)
        y = lambda a: y_back + (y_side - y_back) * t(a)
        return path_row(P, y, d, out=-1.0)
    # the top ledge runs in until it is under the band on the body, which stands well inside the bumper across the back
    P, s = rear_path(0.585), np.linspace(0, BR.len, 400)
    bx, bz = BR(s)
    tx, tz = P(np.linspace(0, S_SIDE, 3000))
    reach = np.array([np.hypot(tx - x, tz - z).min() for x, z in zip(bx, bz)])
    ledge = lambda a: np.interp(np.abs(a), s, gaussian_filter1d(np.where(bz > 2.0, np.maximum(0.075, reach + 0.022), 0.075), 6))
    rows = [row(0.5890, 0.5760, ledge), row(0.5885, 0.5758, 0.018), row(0.5760, 0.5650, 0.0030), row(0.5350, 0.5250, 0.0), row(0.4750, 0.4550, 0.0020), row(0.4250, 0.3780, 0.0130), row(0.4080, 0.3600, 0.0220), row(0.3780, 0.2700, 0.0370), row(0.3620, 0.2260, 0.0480), row(0.3600, 0.2200, 0.110)]
    S = Loft(aa, rows, [0.003, 0.008, 0.010, 0.014, 0.016, 0.006, 0.010, 0.014, 0.008, 0.01], sub=10).orient((0, 3), (0, 0, 1))
    e = roundpoly(BUMPER_EDGE["R"], closed=False, step=0.012)
    edge = S.find(e, SY, (0.8, 8.6), (1.0, BR.len))
    n, B = 240, S.b[-1]
    right = np.vstack([[[edge[0, 0], 0.0]], edge, [[edge[-1, 0], B]]])
    ol = np.vstack([np.stack([np.linspace(-right[0, 0], right[0, 0], n), np.zeros(n)], -1), right[1:-1], np.stack([np.linspace(right[-1, 0], -right[-1, 0], n), np.full(n, B)], -1), right[1:-1][::-1] * A([-1, 1])])
    k.add("paint", panel(S, ol, gap=0.002, r=0.0035, depth=0.020, da=0.016, db=0.010))


def bent(P, back, n=5):
    """Closed 3D polyline with each corner rounded: P (m,3), back = setback of the rounding in metres."""
    out = []
    m = len(P)
    for i in range(m):
        a, p, b = P[i - 1], P[i], P[(i + 1) % m]
        la, lb = np.linalg.norm(a - p), np.linalg.norm(b - p)
        s, e = p + (a - p) / la * min(back[i], 0.45 * la), p + (b - p) / lb * min(back[i], 0.45 * lb)
        t = np.linspace(0, 1, n)[:, None]
        out.append((1 - t) ** 2 * s + 2 * t * (1 - t) * p + t * t * e)
    return out


# ---- wing, measured from four photographs of the original part (right half: x, y, z)
WING_TOP = [(0, 0.9990, 2.2240), (0.20, 0.9980, 2.2215), (0.30, 0.9955, 2.2170), (0.405, 0.9920, 2.2110), (0.505, 0.9880, 2.2035), (0.577, 0.9835, 2.1950), (0.607, 0.9800, 2.1893), (0.630, 0.9760, 2.1835), (0.650, 0.9710, 2.1775), (0.664, 0.9660, 2.1730)]
WING_LIP = [(0, 0.9740), (0.20, 0.9735), (0.30, 0.9712), (0.405, 0.9665), (0.505, 0.9600), (0.577, 0.9520)]
WING_FRONT = [(0, 0.9930, 2.0490), (0.20, 0.9922, 2.0480), (0.30, 0.9910, 2.0450), (0.405, 0.9885, 2.0370), (0.505, 0.9830, 2.0200), (0.577, 0.9785, 2.0010), (0.615, 0.9750, 1.9900), (0.651, 0.9715, 1.9820)]
SEAM_TOP = [(0.6510, 0.9720, 1.9820), (0.6780, 0.9590, 2.1700)]  # hatch to quarter shut line across the wing
POD_IN = [(0.8000, 0.8990, 1.5700), (0.7650, 0.9085, 1.6300), (0.7380, 0.9185, 1.6900), (0.7150, 0.9290, 1.7500), (0.6950, 0.9392, 1.8100), (0.6780, 0.9500, 1.8700), (0.6640, 0.9612, 1.9300), (0.6550, 0.9718, 1.9820)]
POD_OUT = [(0.8000, 0.8990, 1.5700), (0.8035, 0.8935, 1.7000), (0.8005, 0.8872, 1.8500), (0.7970, 0.8842, 1.9200), (0.7908, 0.8812, 1.9850), (0.7795, 0.8768, 2.0400), (0.7695, 0.8732, 2.0700), (0.7570, 0.8705, 2.0930)]
POD_CREASE = [(0.6820, 0.9590, 2.1700), (0.7000, 0.9415, 2.1570), (0.7175, 0.9235, 2.1370), (0.7355, 0.9030, 2.1160), (0.7480, 0.8855, 2.1020), (0.7570, 0.8705, 2.0930)]
POD_FOOT = [(0.6800, 0.8955, 2.1580), (0.7020, 0.8860, 2.1460), (0.7235, 0.8785, 2.1290), (0.7420, 0.8737, 2.1110), (0.7570, 0.8703, 2.0928)]


def along(P, t):
    """Point on a smooth curve through P at fraction t of its length."""
    P = A(P, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    return PchipInterpolator(s / s[-1], P)(t)


def wing(k, C):
    """Hatch wing: one moulding that bridges the glass and turns down into a foot at each shut line,
    with a matching pod on each quarter that carries its top surface on round the corner."""
    fx = lambda P, x: np.stack([x] + [smooth1([p[0] for p in P], [p[i] for p in P], 0.018, 0.002)(x) for i in range(1, len(P[0]))], -1)
    x = np.r_[np.linspace(0, 0.50, 34), np.linspace(0.51, 0.577, 9)]
    top, low = fx(WING_TOP, x), fx(WING_LIP, x)
    lean = np.interp(x, [0, 0.30, 0.505, 0.577], [0.005, 0.009, 0.015, 0.0205])
    front = fx(WING_FRONT, x)
    # round the corner: outer edge / inner edge of the rear face, then the same at the front of the end wall
    turn_o = [(0.577, 0.9835, 2.1950), (0.598, 0.9812, 2.1912), (0.622, 0.9775, 2.1857), (0.642, 0.9732, 2.1800), (0.657, 0.9687, 2.1753), (0.668, 0.9642, 2.1720), (0.6765, 0.9570, 2.1685), (0.6770, 0.9450, 2.1660), (0.6765, 0.9330, 2.1637), (0.6758, 0.9220, 2.1620), (0.6752, 0.9120, 2.1610), (0.6745, 0.9025, 2.1605)]
    turn_i = [(0.577, 0.9520, 2.1745), (0.596, 0.9492, 2.1695), (0.612, 0.9455, 2.1655), (0.6225, 0.9410, 2.1625), (0.6285, 0.9360, 2.1605), (0.6300, 0.9305, 2.1605), (0.6280, 0.9258, 2.1625), (0.6235, 0.9222, 2.1665), (0.6175, 0.9200, 2.1715), (0.6125, 0.9170, 2.1760), (0.6120, 0.9100, 2.1775), (0.6120, 0.9025, 2.1780)]
    m = len(turn_o)
    ti = np.linspace(0, m - 1, 52)
    spl = lambda P: gaussian_filter1d(PchipInterpolator(np.arange(m), A(P, float))(ti), 1.2, axis=0, mode="nearest")
    o, i_ = spl(turn_o), spl(turn_i)
    fo = PchipInterpolator(np.arange(m), A([(0.577, 0.9785, 2.0010), (0.592, 0.9775, 1.9965), (0.609, 0.9760, 1.9915), (0.625, 0.9745, 1.9875), (0.638, 0.9730, 1.9845), (0.646, 0.9722, 1.9828), (0.6505, 0.9690, 1.9820), (0.6510, 0.9550, 1.9820), (0.6510, 0.9400, 1.9820), (0.6510, 0.9250, 1.9820), (0.6510, 0.9100, 1.9820), (0.6510, 0.9000, 1.9820)]))(ti)
    fi = PchipInterpolator(np.arange(m), A([(0.577, 0.9672, 2.0070), (0.590, 0.9655, 2.0030), (0.600, 0.9620, 1.9990), (0.6070, 0.9560, 1.9960), (0.6105, 0.9500, 1.9945), (0.6120, 0.9440, 1.9940), (0.6120, 0.9370, 1.9940), (0.6120, 0.9300, 1.9940), (0.6120, 0.9220, 1.9940), (0.6120, 0.9140, 1.9940), (0.6120, 0.9070, 1.9940), (0.6120, 0.9000, 1.9940)]))(ti)
    q = np.linspace(0, 1, len(x))
    under = np.stack([x, low[:, 1], top[:, 2] - lean], -1)
    ledge = np.stack([x, front[:, 1] - 0.0113, front[:, 2] + 0.0060], -1)
    O, I = np.vstack([top, o[1:]]), np.vstack([under, i_[1:]])
    FO, FI = np.vstack([front, fo[1:]]), np.vstack([ledge, fi[1:]])
    n0, n = len(x), len(O)
    bend = np.r_[np.zeros(n0), np.linspace(0, 1, n - n0)]
    ri = np.interp(bend, [0, 0.35, 0.60, 0.80, 1], [0.0045, 0.0085, 0.0085, 0.0040, 0.0020])
    ro = np.interp(bend, [0, 0.35, 0.55, 1], [0.0060, 0.0050, 0.0030, 0.0020])
    rings = []
    ts = np.linspace(0, 1, 16)[1:-1, None]
    for j in range(n):
        c = bent(np.stack([FO[j], O[j], I[j], FI[j]]), [0.0050, ro[j], ri[j], 0.0045])
        arch_ = (1 - smoothstep(0.15, 0.5, bend[j]))
        a = c[0][-1] + (c[1][0] - c[0][-1]) * ts + A([0, 0.0022, 0]) * np.sin(np.pi * ts) * arch_
        b = c[1][-1] + (c[2][0] - c[1][-1]) * np.linspace(0, 1, 6)[1:-1, None]
        d = c[2][-1] + (c[3][0] - c[2][-1]) * ts + A([0, 0.0045, 0]) * np.sin(np.pi * ts) * arch_
        rings.append(np.vstack([c[0], a, c[1], b, c[2], d, c[3]]))
    G = np.stack(rings)
    G = np.concatenate([G[:0:-1] * A([-1, 1, 1]), G])
    N, w = G.shape[:2]
    f = [(i * w + j, (i + 1) * w + j, (i + 1) * w + (j + 1) % w, i * w + (j + 1) % w) for i in range(N - 1) for j in range(w)]
    f += [tuple(range(w)), tuple((N - 1) * w + j for j in range(w))[::-1]]
    body = Part(G.reshape(-1, 3), f)
    s = body.v[list(f[(N // 2) * w + 10])]
    if np.cross(s[1] - s[0], s[2] - s[0])[1] < 0:
        body.f = [r[::-1] for r in f]
    k.add("paint", split(body, 42))
    # centre pillar, wider where it meets the blade
    rows = []
    for h in np.linspace(0, 1, 12):
        g = 0.55 * h + 0.45 * h**3
        sec = A(rrect(0.112 + 0.062 * g, 0.066 + 0.026 * g, 0.013, 5))
        zz = 2.143 - 0.004 * g - sec[:, 1]
        y0 = C.ev(C.find(np.stack([np.minimum(zz, 2.12), np.abs(sec[:, 0])], -1), TOPV, (9.8, C.b[-1] / 2)))[:, 1] - 0.004
        rows.append(np.stack([sec[:, 0], y0 + (np.interp(zz, [2.05, 2.22], [0.9845, 0.9775]) - y0) * h, zz], -1))
    P = np.stack(rows)
    N, w = P.shape[:2]
    f = [(i * w + j, i * w + (j + 1) % w, (i + 1) * w + (j + 1) % w, (i + 1) * w + j) for i in range(N - 1) for j in range(w)]
    v = P.reshape(-1, 3)
    s = v[list(f[0])]
    if np.dot(np.cross(s[1] - s[0], s[2] - s[0]), s.mean(0) - P[0].mean(0)) < 0:
        f = [r[::-1] for r in f]
    k.add("paint", split(Part(v, f), 50))
    pod = quarter_pod(k)
    # stop lamp set into the lip
    xs = np.linspace(-0.200, 0.200, 40)
    mid = lambda x, d: np.stack([x, (fx(WING_TOP, np.abs(x))[:, 1] + fx(WING_LIP, np.abs(x))[:, 1]) / 2 + 0.0003, fx(WING_TOP, np.abs(x))[:, 2] - np.interp(np.abs(x), [0, 0.30], [0.005, 0.009]) / 2 + d], -1)
    face = lambda half, hgt, d: roundpoly([(-half, -hgt), (half, -hgt), (half, hgt), (-half, hgt)], step=0.006) if d is None else roundpoly([(-half, -hgt, d), (half, -hgt, d), (half, hgt, d), (-half, hgt, d)], step=0.006)
    lipG = Grid(np.stack([mid(xs * 1.06, 0.0) + A([0, h, 0.0006 + 0.16 * h]) for h in np.linspace(-0.012, 0.012, 5)], 1), a=xs * 1.06, b=np.linspace(-0.012, 0.012, 5)).orient((0, 0), (0, 0, 1))
    k.add("trim", panel(lipG, face(0.2020, 0.0086, 0.0070), off=0.0006, gap=0, r=0.0006, depth=0.004, da=0.02, db=0.006))
    k.add("redlens", panel(lipG, face(0.2000, 0.0070, 0.0058), off=0.0014, gap=0, r=0.0010, depth=0.003, da=0.02, db=0.005))
    # rear wiper parked up the left side of the glass, its arm coming out from under the wing
    Cb = C.b[-1]
    def g_(x, z, l):
        ab = C.find([(z, x)], TOPV, (9.8, Cb - 9.8))
        return C.ev(ab)[0] + C.normal(ab)[0] * l, C.normal(ab)[0]
    bl = [g_(-0.424 - 0.026 * t - 0.006 * math.sin(math.pi * t), 1.153 + 0.451 * t, -0.0045) for t in np.linspace(0, 1, 22)]
    bp, bn = A([q[0] for q in bl]), A([q[1] for q in bl])
    k.add("rubber", sweep(bp + bn * 0.004, rrect(0.006, 0.010, 0.002, 2), bn))
    k.add("trim", sweep(bp[1:-1] + bn[1:-1] * 0.0115, rrect(0.010, 0.004, 0.0015, 2), bn[1:-1]))
    arm = [g_(x_, z_, l) for x_, z_, l in ((-0.436, 1.375, 0.0135), (-0.421, 1.500, 0.018), (-0.412, 1.640, 0.018), (-0.402, 1.755, 0.016), (-0.360, 1.835, 0.016), (-0.270, 1.925, 0.016), (-0.170, 1.995, 0.017), (-0.095, 2.060, 0.020))]
    ap = CubicSpline(np.arange(8), A([q[0] for q in arm]))(np.linspace(0, 7, 50))
    k.add("trim", sweep(ap, rrect(0.0095, 0.0060, 0.002, 2), (0, 1, 0), scale=np.linspace(0.85, 1.25, 50)))
    k.add("trim", rbox(0.016, 0.010, 0.050, 0.003).move(*(arm[0][0] - A([0, 0.001, 0]))))
    piv = g_(-0.095, 2.060, 0.0)[0]
    k.add("trim", lathe([(0, 0.030), (0.009, 0.029), (0.013, 0.024), (0.015, 0.0), (0.019, -0.004)], 24, "y").move(*piv))
    # cable bellows between glass and wing
    b0 = g_(-0.357, 2.095, 0.0)[0]
    h = 0.9800 - b0[1]
    prof = [(0.0165, 0.0), (0.0165, 0.006)] + [(0.0125 if i % 2 else 0.0155, 0.010 + i * (h - 0.012) / 8) for i in range(9)]
    k.add("rubber", lathe(prof[::-1], 24, "y").move(*b0))
    # base of the power aerial on the right pod
    d = np.abs(pod[..., 0] - 0.722) + np.abs(pod[..., 2] - 1.792)
    i, j = np.unravel_index(np.argmin(d), d.shape)
    q = pod[i, j]
    n_ = np.cross(pod[i + 2, j] - pod[i - 2, j], pod[i, j + 2] - pod[i, j - 2])
    n_ = n_ / np.linalg.norm(n_) * np.sign(n_[1])
    tilt = math.degrees(math.asin(n_[0]))
    base = lathe([(0, 0.0165), (0.0040, 0.0160), (0.0052, 0.0110), (0.0100, 0.0065), (0.0135, 0.0030), (0.0142, -0.0010)], 24, "y")
    base.v[:, 2] *= 1.7
    k.add("rubber", split(base, 40).xf(rot((0, 0, 1), -tilt)).move(*q))
    k.add("chrome", lathe([(0, 0.0048), (0.0024, 0.0044), (0.0034, 0.0020), (0.0034, -0.002)], 16, "y").xf(rot((0, 0, 1), -tilt)).move(*(q + n_ * 0.0165)))


def quarter_pod(k):
    """End of the wing on the quarter panel: a flat wedge with a crisp rear crease and an undercut face."""
    nu, nv = 60, 40
    u, v = np.linspace(0, 1, nu), 1 - np.cos(np.linspace(0, np.pi / 2, nv))
    v = 0.5 * v + 0.5 * np.linspace(0, 1, nv)
    seam = lambda t: along([(0.6550, 0.9718, 1.9820), (0.6820, 0.9590, 2.1700)], t)
    outer, inner, crease, foot = (lambda t: along(POD_OUT, t)), (lambda t: along(POD_IN[::-1], t)), (lambda t: along(POD_CREASE, t)), (lambda t: along(POD_FOOT, t))
    U, V = u[:, None, None], v[None, :, None]
    c00, c01, c10, c11 = seam([0.0])[0], outer([0.0])[0], seam([1.0])[0], outer([1.0])[0]
    T = (1 - V) * seam(u)[:, None] + V * outer(u)[:, None] + (1 - U) * inner(v)[None] + U * crease(v)[None]
    T -= (1 - U) * (1 - V) * c00 + (1 - U) * V * c01 + U * (1 - V) * c10 + U * V * c11
    # rear face, slightly hollow, closed underneath
    F_ = np.stack([crease(v) + (foot(v) - crease(v)) * h - A([0, 0, 0.0035]) * math.sin(math.pi * h) * (1 - v[:, None]) for h in np.linspace(0, 1, 10)[1:]])
    under = F_[-1] - A([0, 0.0015, 0.028])
    front = inner(v)
    drop = lambda d, dz: front - np.stack([0 * v, d * np.interp(v, [0, 0.75, 1], [1, 0.6, 0.35]), dz + 0 * v], -1)
    rows = np.concatenate([drop(0.062, 0.0012)[None], drop(0.030, 0.0010)[None], drop(0.0028, 0.0006)[None], T, F_, under[None]])
    # soften the crease and the front crest
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(rows[:, 6], axis=0), axis=1))]
    g = np.sort(np.r_[np.linspace(s[2], s[nu + 2], 46), s[nu + 2] + np.linspace(-0.010, 0.010, 17), np.linspace(s[nu + 2], s[-2], 12), s[2] + np.linspace(-0.004, 0.004, 5), s[0], s[1], s[-1]])
    g = g[np.r_[True, np.diff(g) > 1e-5]]
    dense = np.linspace(0, s[-1], 1400)
    D_ = np.stack([np.interp(dense, s, rows[:, j, c]) for j in range(nv) for c in range(3)], -1)
    D_ = gaussian_filter1d(D_, 0.0030 / dense[1], axis=0, mode="nearest")
    L = np.stack([np.interp(g, dense, D_[:, i]) for i in range(D_.shape[1])], -1).reshape(len(g), nv, 3)
    # roll the shut-line side and the outer edge over
    a, b = L[:, 0], L[:, -1]
    back = smoothstep(s[nu + 2] - 0.012, s[nu + 2] + 0.004, g)[:, None]  # the flange runs down from the top, forward from the rear face
    into = A([0, -1.0, 0]) * (1 - back) + A([0, 0, -1.0]) * back
    side = [a + into * d + A([dx, 0, 0]) for dx, d in ((0.0, 0.050), (0.0, 0.0024), (0.0007, 0.0007))]
    run = np.gradient(gaussian_filter1d(b, 2, axis=0, mode="nearest"), axis=0)
    away = np.stack([run[:, 2], 0 * run[:, 0], -run[:, 0]], -1)
    away /= np.linalg.norm(away, axis=1)[:, None] + 1e-9
    away[g > s[nu + 2]] = away[np.argmax(g > s[nu + 2]) - 1]
    thin = np.interp(g, [s[nu + 2] - 0.050, s[nu + 2] - 0.012], [1, 0.0])[:, None]  # the lip runs out at the corner
    edge = [b + away * dx - A([0, 1.0, 0]) * (d0 + (d1 - d0) * thin) for dx, d0, d1 in ((0.0008, 0.0006, 0.0010), (0.0008, 0.0014, 0.0030), (-0.0060, 0.0024, 0.0180))]
    L = np.concatenate([np.stack(side, 1), (a + A([0.0022, 0, 0]))[:, None], L[:, 1:], np.stack(edge, 1)], 1)
    na, m = L.shape[:2]
    f = [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(na - 1) for j in range(m - 1)]
    p = Part(L.reshape(-1, 3), f)
    q = p.v[list(f[24 * (m - 1) + 14])]
    if np.cross(q[1] - q[0], q[2] - q[0])[1] < 0:
        p.f = [r[::-1] for r in p.f]
    k.add("paint", split(p, 48), mirror=True)
    return L


def sill_rise(C, m=16):
    """Front edge of the corner piece: up the quarter from the lower edge to beneath the wing's end."""
    a, b = C.find([(SILL_Z, SILL_Y)], SY, (4.6, 7.0))[0]
    bb = np.linspace(b, b + 2.4, 800)
    c = C.ev(np.stack([np.full(800, a), bb], -1))
    e = np.argmax(c[:, 0] < 0.7825) + 1
    t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c[:e], axis=0), axis=1))]
    return np.stack([np.full(m, a), np.interp(np.linspace(0, t[-1], m), t, bb[:e])], -1)


def sill_side(C, n=40):
    """Lower edge of the corner piece on the quarter: level, from the side round to the lamp."""
    end = C.ev(C.find([(LAMP_X(SILL_Y), SILL_Y)], XY, (2.0, 6.6), (2.0, C.a[-1])))[0]
    # step evenly round the bend
    zz = np.linspace(SILL_Z, end[2], 400)
    q = C.ev(C.find(np.stack([zz, np.full(400, SILL_Y)], -1), SY, (4.6, 7.0)))
    l = np.r_[0, np.cumsum(np.hypot(np.diff(q[:, 0]), np.diff(q[:, 2])))]
    z = np.interp(np.linspace(0, l[-1], n), l, zz)
    return C.find(np.stack([z, np.full(n, SILL_Y)], -1), SY, (4.6, 7.0))


def sill(k, C, Q):
    """Body corner below the wing's end: side, shoulder and the short face above the lamp in one skin."""
    n1, n2, m = 40, 34, 16
    ab = sill_side(C, n1)
    d = 1e-3
    B1 = C.ev(ab)
    T1 = C.ev(ab + [0, d]) - B1
    T1 *= np.sign(T1[:, 1:2])
    xs = np.linspace(B1[-1, 0], CUT_X + 0.0012, n2 + 1)
    walk = np.linspace(0, S_SIDE, 900)
    B2 = np.stack([xs, np.full(len(xs), SILL_Y), np.interp(xs, *rear_path(SILL_Y)(walk))], -1)
    fade = smoothstep(B1[-1, 0] - 0.040, B1[-1, 0], xs)[:, None]
    B2 = B2 + (B1[-1] - B2[0]) * fade
    T2 = np.tile(A([0, 1.0, 0.12]), (len(xs), 1)) * (1 - fade) + T1[-1] / np.linalg.norm(T1[-1]) * fade
    B, T = np.vstack([B1, B2[1:]]), np.vstack([T1 / np.linalg.norm(T1, axis=1)[:, None], T2[1:]])
    T /= np.linalg.norm(T, axis=1)[:, None]
    # upper edge: tucked just inside and below the outline of the wing's end
    o = np.vstack([along(POD_OUT, np.linspace(0.6, 1, 500)), along(POD_FOOT[::-1], np.linspace(0, 1, 400))[1:]])
    o = o[np.argmax(o[:, 2] >= SILL_Z):]
    sm = lambda q, w: gaussian_filter1d(q, w, axis=0, mode="nearest")
    lo = np.r_[0, np.cumsum(np.linalg.norm(np.diff(o, axis=0), axis=1))]
    o = np.stack([np.interp(np.linspace(0, lo[-1], 600), lo, o[:, i]) for i in range(3)], -1)
    tan = np.gradient(sm(o, 14), axis=0)
    inw = np.stack([-tan[:, 2], 0 * tan[:, 0], tan[:, 0]], -1)
    inw /= np.linalg.norm(inw, axis=1)[:, None]
    E_ = o + inw * 0.010 - A([0, 0.0026, 0])
    # pair the two edges: corner of the outline over the corner of the lamp, seam over seam
    i_t = np.argmin(np.linalg.norm(o - A(POD_OUT[-1]), axis=1)) / 599
    lb = np.r_[0, np.cumsum(np.linalg.norm(np.diff(B, axis=0), axis=1))]
    f = np.interp(lb, [0, lb[n1 - 1], lb[-1]], [0, i_t, 1])
    f = sm(f - np.linspace(0, 1, len(f)), 5) + np.linspace(0, 1, len(f))
    f = (f - f[0]) / (f[-1] - f[0])
    E = np.stack([np.interp(f, np.linspace(0, 1, 600), E_[:, i]) for i in range(3)], -1)
    E[-1, 0] = xs[-1]
    h = np.linspace(0, 1, m)[:, None, None]
    P = B + T * ((E[:, 1] - B[:, 1]) / np.maximum(T[:, 1], 0.3))[:, None]
    L = (1 - h) ** 2 * B + 2 * h * (1 - h) * (0.15 * B + 0.85 * P) + h * h * E
    # next to the quarter the piece simply is the quarter's own surface
    up = np.linspace(0, 1, m)
    for i in range(n1):
        w = float(smoothstep(0.115, 0.045, lb[i]))
        if w > 0:
            c = C.ev(np.stack([np.full(400, ab[i, 0]), np.linspace(ab[i, 1], ab[i, 1] + 2.4, 400)], -1))
            c = c[:np.argmax(c[:, 0] < E[i, 0]) + 1]
            t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
            own = np.stack([np.interp(up * t[-1], t, c[:, j]) for j in range(3)], -1)
            L[:, i] = L[:, i] * (1 - w) + (own + (E[i] - own[-1]) * smoothstep(0.55, 1.0, up)[:, None] * smoothstep(0.0, 0.020, lb[i])) * w
    L[:, 0] = C.ev(sill_rise(C, m))
    # flanges: down behind the lamp frame, forward along the shut line
    low = L[0] - A([0, 0.0012, 0]) + np.stack([inw[np.minimum((f * 599).astype(int), 599), 0], 0 * f, inw[np.minimum((f * 599).astype(int), 599), 2]], -1) * 0.0080
    L = np.concatenate([low[None], L])
    last = L[:, -1]
    L = np.concatenate([L, (last + A([-0.0006, 0, -0.0009]))[:, None], (last + A([-0.0006, 0, -0.022]))[:, None]], 1)
    a_, b_ = L.shape[:2]
    p = Part(L.reshape(-1, 3), [(i * b_ + j, i * b_ + j + 1, (i + 1) * b_ + j + 1, (i + 1) * b_ + j) for i in range(a_ - 1) for j in range(b_ - 1)])
    q = p.v[list(p.f[4 * (b_ - 1) + 6])]
    if np.cross(q[1] - q[0], q[2] - q[0])[0] < 0:
        p.f = [r[::-1] for r in p.f]
    k.add("paint", split(p, 40), mirror=True)


def details(k, F, C):
    Fb, Cb = F.b[-1], C.b[-1]
    # smooth black strip between the bonnet and the glass, its front edge tucked under the bonnet
    x = np.linspace(0.700, -0.700, 90)
    edge = hood_edge(x)
    bb = np.linspace(10.34, Cb / 2, 60)
    foot = C.ev(np.stack([screen_base(bb, Cb / 2) + 0.010, bb], -1))  # just inside the gasket's lower edge
    foot = foot[np.argsort(np.abs(foot[:, 0]))]
    fy, fz = (np.interp(np.abs(x), np.abs(foot[:, 0]), foot[:, i]) for i in (1, 2))
    under = lambda z, deep: F.ev(F.find(np.stack([z, x], -1), TOPV, (5.6, Fb - 5.6)))[:, 1] - deep
    rows = [np.column_stack([x, under(edge + t, deep), edge + t]) for t, deep in ((-0.030, 0.042), (-0.012, 0.034), (0.0, 0.028))]
    for t in (0.25, 0.5, 0.75, 1.0):
        rows.append(np.column_stack([x, rows[2][:, 1] + (fy - 0.0045 - rows[2][:, 1]) * t, edge + (fz - edge) * t]))
    g = Grid(np.stack(rows)).orient((0.5, 0.5), (0, 1, 0))
    k.add("trim", skin(g, 16, 90))
    # and on below the glass until the dash takes over
    x_, z_ = np.clip(x, -0.66, 0.66), np.maximum(fz + 0.012, np.interp(np.abs(x), [0, 0.2, 0.4, 0.55, 0.700], [-0.700, -0.690, -0.655, -0.605, -0.535]))
    in_ = C.ev(C.find(np.stack([z_, x_], -1), TOPV, (9.7, Cb - 9.7)))[:, 1] - 0.045
    in_ = np.column_stack([x_, in_, z_])
    g = Grid(np.stack([rows[-1] * (1 - t) + in_ * t - A([0, 0.040 * t * (1 - t), 0]) for t in np.linspace(0, 1, 5)])).orient((0.5, 0.5), (0, 1, 0))
    k.add("trim", skin(g, 6, 90))
    for s in (1, -1):  # washer jets on the bonnet
        q = F.ev(F.find([(-0.862, 0.232 * s)], TOPV, (5.6, Fb - 5.6)))[0]
        k.add("rubber", rbox(0.016, 0.008, 0.012, 0.003).move(*(q + A([0, 0.003, 0]))))
    # wipers, parked low on the glass
    def on_glass(x, z, lift):
        ab = C.find([(z, x)], TOPV, (9.7, Cb - 9.7))
        return C.ev(ab)[0] + C.normal(ab)[0] * lift, C.normal(ab)[0]
    base_z = lambda x: -0.688 + 0.108 * (abs(x) / 0.66) ** 2.2
    for x0, x1, piv in ((-0.590, -0.070, -0.020), (0.055, 0.560, 0.600)):
        pts, nn = [], []
        for x_ in np.linspace(x0, x1, 28):
            p, n = on_glass(x_, base_z(x_) + 0.004, 0.0065)
            pts.append(p); nn.append(n)
        pts, nn = A(pts), A(nn)
        k.add("rubber", sweep(pts, [(-0.0010, -0.0065), (0.0010, -0.0065), (0.0035, 0.002), (0.0035, 0.004), (-0.0035, 0.004), (-0.0035, 0.002)], nn))
        k.add("trim", sweep(pts[2:-2] + nn[2:-2] * 0.0075, rrect(0.009, 0.0035, 0.0012, 2), nn[2:-2]))
        mid = pts[14] + nn[14] * 0.012
        under = lambda x_, dz, deep: F.ev(F.find([(float(hood_edge(x_)) + dz, x_)], TOPV, (5.6, Fb - 5.6)))[0] - A([0, deep, 0])
        piv_p = under(piv, -0.036, 0.040)  # the spindle hides under the bonnet, the arm comes out past its edge
        way = mid[0] - piv
        k.add("trim", sweep(PchipInterpolator([0, 0.2, 0.45, 1], [piv_p, under(piv + way * 0.18, -0.004, 0.021), under(piv + way * 0.40, 0.022, 0.012), mid + A([0, 0.002, 0])])(np.linspace(0, 1, 20)), rrect(0.014, 0.006, 0.002, 2), (0, 1, 0), scale=np.linspace(1.2, 0.7, 20)))
        k.add("trim", lathe([(0, 0.010), (0.009, 0.009), (0.012, 0.005), (0.012, -0.022)], 20, "y").move(*piv_p))
        k.add("trim", rbox(0.034, 0.010, 0.012, 0.003).move(*(mid - A([0, 0.002, 0]))))
    # headlamp washers on the nose
    for s in (1, -1):
        ab = F.find([(-2.128, 0.546 * s)], TOPV, (5.6, Fb - 5.6))
        p, nrm = F.ev(ab)[0], F.normal(ab)[0]
        M = np.column_stack([np.cross(nrm, (0, 0, 1.0)), nrm, (0, 0, 1.0)])
        k.add("rubber", split(lathe([(0, 0.0085), (0.006, 0.0078), (0.0105, 0.0045), (0.0125, 0.0)], 20, "y")).move(*p))
        k.add("rubber", rbox(0.012, 0.006, 0.014, 0.002).move(*(p + A([0, 0.0065, -0.006]))))
    # emblem on the nose
    c = -2.147
    br = (Fb / 2 - 2, Fb / 2 + 2)
    def plate_(h, w, off, mat, r=0.0):
        lp = F.find(roundpoly([(c - h, w, 0.003), (c + h, w, 0.003), (c + h, -w, 0.003), (c - h, -w, 0.003)], step=0.005), TOPV, br)
        return panel(F, lp, off=off, gap=0, r=r, depth=0.003 if r else 0, da=1, db=1)
    k.add("chrome", plate_(0.0175, 0.0245, 0.0022, "chrome", 0.0008))
    b = plate_(0.0158, 0.0228, 0.0024, "badge")
    lo, hi = b.v.min(0), b.v.max(0)
    b.uv = np.stack([(hi[0] - b.v[:, 0]) / (hi[0] - lo[0]), (b.v[:, 2] - lo[2]) / (hi[2] - lo[2])], -1)
    k.add("badge", b)


def underbody(k):
    v = k.add
    v("void", rbox(1.30, 0.05, 1.70, 0.01).move(0, 0.200, 0.0))
    v("void", rbox(1.02, 0.30, 0.9, 0.02).move(0, 0.42, -1.42))
    v("void", rbox(1.30, 0.26, 0.03, 0.0).move(0, 0.36, -2.02))
    v("void", rbox(0.98, 0.30, 0.45, 0.02).move(0, 0.44, 1.365))  # behind the rear seat
    v("void", rbox(0.98, 0.14, 0.22, 0.02).move(0, 0.26, 1.06))  # and under it
    v("under", rbox(1.10, 0.20, 0.46, 0.05, 4).move(0.06, 0.390, 1.92))
    v("under", tube([(-0.66, 0.315, 1.2975), (0.66, 0.315, 1.2975)], 0.030, 14))
    v("under", rbox(0.20, 0.17, 0.26, 0.05, 4).move(0, 0.315, 1.29))
    for s in (1, -1):
        v("under", rbox(0.10, 0.045, 0.46, 0.015, 2).xf(rot((0, 1, 0), 14 * s)).move(0.42 * s, 0.275, 1.08))
    # exhaust: silencer and the twin tips, left side
    v("under", rbox(0.23, 0.14, 0.40, 0.055, 5).move(-0.52, 0.275, 1.87))
    v("under", tube([(-0.30, 0.20, 0.4), (-0.32, 0.20, 1.0), (-0.46, 0.255, 1.55), (-0.50, 0.268, 1.70)], 0.028, 14))
    for x in (-0.6000, -0.5200):
        r = 0.032
        prof = [(r - 0.0025, 0.18), (r - 0.0018, 0.001), (r - 0.0008, 0.0), (r, 0.0015), (r, 0.13)]
        v("chrome", lathe([(a, -b) for a, b in prof], 36).move(x, 0.258, 2.232))
        v("void", lathe([(0, 0), (r - 0.002, 0)], 24).move(x, 0.258, 2.13))
        v("under", tube([(x, 0.258, 2.115), (x, 0.268, 1.98)], 0.028, 14))
    flap = lambda x, z, y0, y1: split(sweep([(x, y1, z), (x, (y0 + y1) / 2, z + 0.006), (x, y0, z + 0.022)], rrect(0.215, 0.006, 0.0025, 2), (0, 0, 1)), 50)
    v("rubber", flap(0.742, 1.688, 0.150, 0.30), mirror=True)
    v("rubber", rbox(0.185, 0.100, 0.006, 0.002).move(0.722, 0.205, -0.918), mirror=True)


def assemble(k):
    F, C = front_surface(), cabin_surface()
    glass = body_panels(k, F, C)
    wheelhouses(k, F, C)
    side_trim(k, F, C)
    handles(k, C)
    mirrors(k, C)
    fascia(k)
    tail(k, C)
    details(k, F, C)
    underbody(k)
    # dark liner behind every shut line
    k.add("void", clear_arches(skin(F, 60, 60, (-2.11, -0.665), (2.4, F.b[-1] - 2.4), off=-0.024)))
    k.add("void", clear_arches(skin(C, 90, 20, (-0.60, 2.02), (1.5, 5.9), off=-0.030)), mirror=True)
    k.add("void", rbox(1.36, 0.20, 0.02, 0.0).move(0, 0.76, 2.090))
    return F, C, glass
