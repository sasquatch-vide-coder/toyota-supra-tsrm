"""Cabin of the MK3 Turbo: one driver-facing pod that sweeps from the door over the gauges,
down the centre stack and into the console, laid out from the workshop manual's drawings."""
from functools import partial
import interior
from interior import *
from mk3_exterior import arch, clear_arches
from mk3_surfaces import BELT, GLASS_X, GLASS_Y

ATLAS = json.load(open(os.path.join(HERE, "mk3_decals.json")))
art = partial(interior.art, atlas=ATLAS)
art_uv = partial(interior.art_uv, atlas=ATLAS)


# ------------------------------------------------------------------ pod
LIP = [(-.700, .575, -.425), (-.702, .70, -.405), (-.700, .845, -.398), (-.655, .925, -.396), (-.56, .961, -.392), (-.43, .983, -.390), (-.30, .986, -.390),
       (-.15, .981, -.392), (.00, .972, -.395), (.090, .960, -.397), (.146, .920, -.396), (.152, .82, -.392), (.152, .74, -.378), (.150, .66, -.345),
       (.146, .585, -.290), (.138, .535, -.215), (.128, .512, -.12), (.118, .505, -.02), (.112, .503, .085)]
FACE = Frame((XD, 0.790, -0.525), (0, 0.2345, 0.972))
BIG, SMALL = 0.369 / 2048, 0.000165  # metres per pixel of the gauge prints
PRINT = {"cluster": (-0.4965, 0.0, BIG), "gaugeL": (-0.6363, 0.0730, SMALL), "gaugeR": (-0.0780, 0.0730, SMALL)}


def dial(name, px, py, r=0):
    """Place of a dial on the face from its pixels in the print."""
    x0, y0, m = PRINT[name]
    return x0 + px * m - XD, y0 + (ATLAS[name][3] - py) * m, r * m


def path3(pts, sigma, step=0.006):
    p = A(pts, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    q = np.linspace(0, s[-1], int(s[-1] / step) + 1)
    return gauss(np.stack([np.interp(q, s, p[:, i]) for i in range(3)], -1), sigma)


def opening():
    """Clear outline inside the padded rim, in the plane of the gauges."""
    P = path3(LIP, 0.026)
    q = np.vstack([P[:, :2][P[:, 1] > 0.80], [(0.152, 0.70), (-0.700, 0.70)]])
    return Polygon(q).buffer(-0.038)


def pod(k):
    """Padded rim. Every row is the lip line moved inwards (i) and towards the viewer (f)."""
    P = path3(LIP, 0.026)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    low = smoothstep(-0.385, -0.12, P[:, 2]) * (P[:, 0] > 0)
    hint = np.stack([0 * low, low, 1 - low], -1)
    F = hint - np.sum(hint * T, 1, keepdims=True) * T
    F /= np.linalg.norm(F, axis=1, keepdims=True)
    I = np.cross(T, F)
    top = np.clip(-I[:, 1], 0, 1) ** 0.7 * (1 - low)
    deep = 0.168 * (1 - smoothstep(-0.392, -0.33, P[:, 2]) * (P[:, 0] > 0) * 0.84)
    mix = lambda a, b: a * (1 - top) + b * top
    u = np.linspace(0, 1, len(P))
    rows = [(mix(0.030, 0.043), -deep), (mix(0.021, 0.017), -0.03 * np.minimum(1, deep / 0.06)), (mix(0.016, 0.013), -0.005 + 0 * u), (0.005 + 0 * u, 0 * u), (-0.007 + 0 * u, -0.0015 + 0 * u),
            (mix(-0.020, -0.017), -0.012 + 0 * u), (mix(-0.026, -0.017), mix(-0.040, -0.042)), (mix(-0.028, 0.012), mix(-0.09, -0.105)), (mix(-0.029, 0.041), mix(-0.13, -0.170)), (mix(-0.030, 0.118), mix(-0.16, -0.230))]
    G = [P + I * i[:, None] + F * f[:, None] for i, f in rows]
    S = Loft(u, [lambda q, g=g: tuple(np.interp(q, u, g[:, c]) for c in range(3)) for g in G], [0.001, 0.010, 0.005, 0.005, 0.006, 0.010, 0.018, 0.02, 0.016, 0.01], sub=10).orient((0.4, 3), (0, 0, 1))
    k.add("dash", skin(S, 230, 60))


def louver(k, fr, w, h):
    """Dash outlet of the later cars: broad tilting slats behind a slim frame."""
    x, y = w / 2 - 0.005, h / 2 - 0.005
    hole = rect(-x, -y, x, y, 0.004, 0.01)
    k.add("hard", fr(slab(rect(-w / 2, -h / 2, w / 2, h / 2, 0.006), 0.002, 0.008, [hole], da=0.03), dz=0.0030))
    n = len(hole)
    ring = lambda s, z: np.column_stack([hole * s, np.full(n, z)])
    k.add("hard", fr(split(Part(np.vstack([ring(1, 0.0015), ring(0.97, -0.038)]), [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]))))
    k.add("void", fr(Part([(-x, -y, -0.038), (x, -y, -0.038), (x, y, -0.038), (-x, y, -0.038)], [(0, 1, 2, 3)])))
    for i in range(7):
        k.add("hard", fr(rbox(0.0014, 2 * y, 0.013, 0.0004, 1), -x + (i + 0.5) * 2 * x / 7, 0, -0.027))
    m = 4
    for i in range(m):
        k.add("hard", fr(rbox(2 * x - 0.001, 0.0030, 0.019, 0.0012, 2).xf(rot((1, 0, 0), 12)), 0, -y + (i + 0.5) * 2 * y / m, -0.0085))
    k.add("gloss", fr(rbox(0.016, 0.0070, 0.010, 0.002, 2), 0, -y + 2.5 * 2 * y / m - y / m, 0.0005))


def rocker(k, fr, w, h, icon=None):
    k.add("void", fr(slab(rect(-w / 2 - 0.0016, -h / 2 - 0.0016, w / 2 + 0.0016, h / 2 + 0.0016, 0.003), 0, 0, da=0.05), dz=0.0006))
    k.add("hard", fr(rbox(w, h, 0.012, 0.0022, 3).xf(rot((1, 0, 0), 5)), dz=0.0010))
    if icon is not None:
        x, y, pw, ph = ATLAS["switches"]
        s = ATLAS["size"]
        p = art("switches", -w * 0.36, h * 0.08, w * 0.36, h * 0.08 + w * 0.72, 0)
        u0, u1 = (x + icon * 160 + 4) / s, (x + icon * 160 + 156) / s
        p.uv[:, 0] = [u0, u1, u1, u0]
        k.add("decal2", fr(p.xf(rot((1, 0, 0), 5)), dz=0.0074))


def gauges(k):
    """Finish panel with the air outlets, then the dials set back inside the pod."""
    fp = Frame((XD, 0.786, -0.431), (0, 0.300, 0.954))
    lx, ly = lambda x: x - XD, lambda y: (y - 0.786) / fp.M[1, 1]
    out = [(-.684, .786), (.140, .786), (.140, .8640), (-.092, .8640, .008), (-.103, .8020, .010), (-.503, .8020, .010), (-.514, .8640, .008), (-.684, .8640)]
    loop = roundpoly([(lx(p[0]), ly(p[1]), *p[2:]) for p in out], step=0.012)
    vents = [(-0.601, 0.128), (-0.0285, 0.104), (0.0830, 0.104)]
    holes = [rect(lx(x) - w / 2 + 0.003, ly(0.8255) - 0.0290, lx(x) + w / 2 - 0.003, ly(0.8255) + 0.0290, 0.004, 0.012) for x, w in vents]
    k.add("hard", fp(slab(loop, 0.0035, 0.100, holes, da=0.03)))
    for x, w in vents:
        louver(k, Frame(fp.at(lx(x), ly(0.8255)), fp.M[:, 2]), w, 0.064)
    inner_ = shapely.affinity.translate(opening(), -XD, -0.790)
    inner_ = shapely.affinity.scale(inner_, 1, 1 / 0.972, origin=(0, 0))
    for name, (x0, y0, m) in PRINT.items():
        w, h = ATLAS[name][2] * m, ATLAS[name][3] * m
        a = shapely.geometry.box(x0 - XD, y0, x0 - XD + w, y0 + h).intersection(inner_)
        lp = A(shapely.segmentize(a.exterior, 0.02).coords)[:-1]
        k.add("decal2", FACE(art_uv(name, panel(FLAT, lp, gap=0, r=0, depth=0, da=0.04, db=0.04), w, h, x0 - XD, y0), dz=0.002))
    back = A(shapely.segmentize(inner_.buffer(0.006).intersection(shapely.geometry.box(-1, -0.004, 1, 0.3)).exterior, 0.02).coords)[:-1]
    p = panel(FLAT, back, gap=0, r=0, depth=0, da=0.08, db=0.08)
    p.uv = np.tile([1480 / ATLAS["size"], 1 - 780 / ATLAS["size"]], (len(p.v), 1))  # blank spot of the print
    k.add("decal2", FACE(p))
    # raised rings and hoods round each dial, and one sloping clear cover
    for d in (("cluster", 375, 430, 345), ("cluster", 1109, 430, 345), ("cluster", 1730, 262, 167), ("gaugeL", 420, 214, 167), ("gaugeR", 300, 214, 167), ("gaugeR", 760, 214, 167)):
        x, y, r = dial(*d)
        k.add("hard", FACE(split(lathe([(r - 0.0006, 0.0015), (r + 0.0004, 0.0055), (r + 0.0022, 0.0055), (r + 0.0034, 0.0015)], 72)), x, y, 0.001))
    k.add("lens", FACE(panel(FLAT, back, gap=0, r=0, depth=0, da=0.2, db=0.2), dz=0.014))


# ------------------------------------------------------------------ dashboard
sweepz = lambda x: 0.040 * (np.abs(x) / 0.75) ** 5 - 0.012 * (np.abs(x) / 0.75) ** 2
droop = lambda x: -0.022 * (np.abs(x) / 0.75) ** 2.5
FOOT = lambda x: -0.705 + 0.135 * (np.abs(x) / 0.70) ** 2.2  # just inside the bottom of the windscreen
PROFILE = [(.852, 0.0), (.868, 0.055), (.896, 0.115), (.905, -.53), (.898, -.478), (.880, -.455), (.862, -.452), (.858, -.464), (.812, -.460), (.808, -.446), (.790, -.440), (.785, -.447),
           (.700, -.447), (.620, -.462), (.586, -.500), (.580, -.60)]


def dashboard(k):
    x = np.linspace(-0.755, 0.755, 170)
    f = lambda y, z: (lambda a: (a, y + droop(a) * (y > 0.85), np.minimum(FOOT(a) + z, -0.545 + 0.12 * (z - 0.115)) if z >= 0 else z + sweepz(a)))
    D = Loft(x, [f(*p) for p in PROFILE], [.02, .05, .05, .04, .020, .014, .006, .003, .003, .005, .006, .005, .03, .02, .02, .01], sub=10).orient((0.4, 2), (0, 1, 0))
    b1 = D.b[-1]
    cut = [(-0.755, 0), (0.755, 0), (0.755, b1), (0.158, b1), (0.158, 3.6), (0.128, 2.75), (-0.755, 2.75)]
    edge = shapely.segmentize(shapely.LineString(A(cut + cut[:1]) * A([1, 0.045])), 0.010)
    top = panel(D, (A(edge.coords)[:-1] / A([1, 0.045]))[::-1], gap=0, r=0, depth=0, da=0.022, db=0.008)
    # under the pod it stops short of the dials
    near = shapely.contains_xy(opening(), top.v[:, 0], top.v[:, 1]) & ((top.v - FACE.o) @ FACE.M[:, 2] > -0.012)
    top.f = [f for f in top.f if not near[list(f)].any()]
    k.add("dash", top)
    # its ends, seen with the doors open: closed as far forward as the door's weatherstrip
    q = D.ev(np.column_stack([np.full(240, 0.755), np.linspace(0, b1, 240)]))
    q = Polygon(np.vstack([q[:, 1:], [(0.575, -0.72), (0.848, -0.72)]])).buffer(0)
    y = np.linspace(0.50, 0.95, 30)
    seal = np.interp(y, [0.500, 0.580, 0.640, 0.710, 0.765, 0.810, 0.862], [-0.658, -0.660, -0.655, -0.645, -0.625, -0.600, -0.552]) * 0.972 + 0.013
    q = q.intersection(Polygon(np.vstack([np.column_stack([y, seal]), [(0.95, 0), (0.50, 0)]])))
    q = max(getattr(q, "geoms", [q]), key=lambda g: g.area)
    end = panel(Plane((0.7545, 0, 0), (0, 1, 0), (0, 0, 1)), A(shapely.segmentize(q.exterior.simplify(0.0006), 0.02).coords)[:-1], gap=0, r=0.003, depth=0.012, da=0.05, db=0.05)
    k.add("dash", end, mirror=True)
    at = lambda px, py, br: on_surface(D, px, py, br)
    # full-width outlet strip ahead of the passenger, with its slats
    zc = lambda q: D.ev(D.find([(q, 0.835)], (0, 1), (7, 8.4)))[0, 2]
    for y in np.linspace(0.8195, 0.8505, 5):
        p = np.stack([np.linspace(0.200, 0.690, 40), np.full(40, y), [zc(q) + 0.002 for q in np.linspace(0.200, 0.690, 40)]], -1)
        k.add("hard", split(sweep(p, rrect(0.016, 0.0026, 0.001, 2), (0, 1, 0)), 40))
    for q in (0.196, 0.360, 0.525, 0.694):
        k.add("hard", rbox(0.004, 0.044, 0.016, 0.001, 2).move(q, 0.835, zc(q) + 0.002))
    # glove box door with its square latch
    g = lambda pts, step=0.012: D.find(roundpoly(pts, step=step), (0, 1), (10.4, 14.5))
    door = g([(0.186, 0.7780, 0.006), (0.700, 0.7780, 0.006), (0.682, 0.6320, 0.012), (0.200, 0.6200, 0.012)])
    latch = g(rect_t(0.232, 0.7190, 0.318, 0.7550, 0.005), 0.008)
    k.add("dash", panel(D, door, [latch], hole_gap=0, off=0.010, gap=0.004, r=0.005, depth=0.018, da=0.03, db=0.06))
    fr = Frame(at(0.275, 0.737, (10.4, 14)).o, (0, 0.03, 1))
    k.add("hard", fr(slab(rect(-0.044, -0.019, 0.044, 0.019, 0.005), 0.0015, 0.012, [rect(-0.036, -0.013, 0.036, 0.013, 0.003)], da=0.03), dz=0.0115))
    k.add("void", fr(slab(rect(-0.037, -0.014, 0.037, 0.014, 0.003), 0, 0, da=0.05), dz=0.002))
    k.add("gloss", fr(rbox(0.040, 0.022, 0.008, 0.002), -0.012, 0, 0.0075))
    k.add("chrome", fr(split(lathe([(0, 0.0012), (0.0052, 0.0012), (0.0062, 0.0)], 20)), 0.023, 0, 0.0085))
    # windscreen outlet and side demisters
    for i in range(-34, 35):
        q = i * 0.0165
        ab = D.find([(q, FOOT(q) + 0.030)], (0, 2), (0.1, 1.6))
        k.add("void", Frame(D.ev(ab)[0] + D.normal(ab)[0] * 0.0004, D.normal(ab)[0], (0, 0, -1))(slab(rect(-0.0062, -0.0100, 0.0062, 0.0100, 0.002), 0, 0, da=0.05)))
    for s in (-1, 1):
        ab = D.find([(0.665 * s, -0.500)], (0, 2), (2.2, 4.0))
        fr = Frame(D.ev(ab)[0], D.normal(ab)[0], (0, 0, -1))
        k.add("hard", fr(slab(rect(-0.036, -0.012, 0.036, 0.012, 0.004), 0.0012, 0.006, [rect(-0.032, -0.008, 0.032, 0.008, 0.002)], da=0.03), dz=0.0022))
        k.add("void", fr(slab(rect(-0.033, -0.009, 0.033, 0.009, 0.002), 0, 0, da=0.05), dz=0.0006))
    return D


def lower_left(k):
    """Switch panel and knee pad to the left of the column."""
    x = np.linspace(-0.700, -0.094, 70)
    lo = lambda y, z: (lambda a: (a, y + 0 * a, z + 0 * a))
    K = Loft(x, [lo(.787, -.455), lo(.7855, -.436), lo(.779, -.429), lo(.700, -.427), (lambda a: (a, .640 + 0 * a, -.434 + 0 * a)), lo(.600, -.456), lo(.582, -.500), lo(.578, -.60)], [.002, .004, .005, .03, .02, .014, .012, .01], sub=10).orient((-0.4, 3), (0, 0, 1))
    k.add("hard", skin(K, 60, 60))
    f = lambda pts, step=0.012: K.find(roundpoly(pts, step=step), (0, 1), (1.6, 4.8))
    k.add("hard", panel(K, f([(-.668, .774, .006), (-.474, .774, .006), (-.486, .672, .010), (-.668, .672, .006)]), off=0.0045, gap=0.002, r=0.0025, depth=0.008, da=0.03, db=0.2))
    for i in range(4):
        rocker(k, Frame(on_surface(K, -0.641 + i * 0.0430, 0.7225, (1.6, 4)).at(0, 0, 0.0052), (0, 0.03, 1)), 0.0300, 0.0680, i)
    k.add("dash", panel(K, f([(-.660, .660, .010), (-.478, .660, .010), (-.470, .612, .012), (-.660, .612, .012)]), off=0.005, gap=0.002, r=0.004, depth=0.008, da=0.03, db=0.2))
    fr = on_surface(K, -0.565, 0.637, (2.6, 5.2))
    k.add("void", fr(slab(rect(-0.040, -0.008, 0.040, 0.008, 0.003), 0, 0, da=0.05), dz=0.0056))
    k.add("hard", fr(rbox(0.070, 0.006, 0.010, 0.002, 2), 0, 0.002, 0.007))


STACK = [(.7865, -.446), (.7850, -.4345), (.779, -.4300), (.72, -.4045), (.64, -.3620), (.575, -.3000), (.530, -.2250), (.506, -.1300), (.498, -.0200), (.496, .1000)]


def stack(k):
    X = lambda t: (lambda a: -0.100 + 0.246 * a)
    S = Loft(np.linspace(0, 1, 30), [lambda a, y=y, z=z: (-0.100 + 0.246 * a, y + 0 * a, z + 0 * a) for y, z in STACK], [.002, .003, .008, .03, .03, .035, .035, .03, .03, .01], sub=12).orient((0.5, 4), (0, 0, 1))
    k.add("hard", skin(S, 24, 110))
    # near-side rail and the walls that carry the panel down to the tunnel
    rail = path3([(-.240, .774, -.440), (-.150, .772, -.424), (-.108, .758, -.412), (-.106, .72, -.390), (-.107, .64, -.347), (-.108, .575, -.286), (-.109, .531, -.212), (-.110, .509, -.12), (-.110, .502, -.02), (-.110, .500, .090)], 0.024)
    k.add("dash", split(sweep(rail, rrect(0.026, 0.036, 0.011, 5), (0, 1, 0.45)), 60))
    walls = [(y - 0.004, z - 0.006) for y, z in STACK[2:]]
    k.add("hard", body([(z, y) for y, z in walls] + [(.100, .250), (-.760, .250), (-.760, .640), (-.560, .776)], -0.112, 0.142, 0.004))

    def seat_at(y, tilt=None):
        """Frame on the stack's centre line at height y."""
        ab = S.find([(0.021, y)], (0, 1), (2, 8.5))
        return Frame(S.ev(ab)[0], S.normal(ab)[0])

    # climate control with the two small switches beside it
    fr = seat_at(0.7435)
    w, h = 0.086, 0.0263
    cx = 0.0205
    k.add("gloss", fr(slab(rect(cx - w - 0.004, -h - 0.004, cx + w + 0.004, h + 0.004, 0.004), 0.0018, 0.012, [rect(cx - w, -h, cx + w, h, 0.002)], da=0.05), dz=0.0065))
    k.add("decal2", fr(art("climate", cx - w, -h, cx + w, h, 0.0045)))
    px = lambda u: cx - w + u / 1080 * 2 * w
    py = lambda v: h - v / 330 * 2 * h
    for u, v in ((300, 120), (392, 280)):
        k.add("chrome", fr(rbox(0.0052, 0.0100, 0.008, 0.0012, 2), px(u), py(v), 0.0080))
    fr2 = Frame(fr.at(-0.0935, 0.0), fr.M[:, 2])
    rocker(k, Frame(fr.at(-0.0905, -0.0040), fr.M[:, 2]), 0.0190, 0.0440, 2)
    # lighter, ashtray lid
    fr = seat_at(0.6880)
    k.add("gloss", fr(split(lathe([(0.0125, 0.004), (0.0150, 0.0070), (0.0182, 0.0074), (0.0196, 0.0050), (0.0196, -0.004)], 40)), -0.0850, 0))
    k.add("hard", fr(split(lathe([(0, 0.0165), (0.0092, 0.0165), (0.0110, 0.0156), (0.0118, 0.0135), (0.0118, 0.003)], 36)), -0.0850, 0))
    k.add("hard", fr(slab(rect(cx - w + 0.004, -0.0185, cx + w, 0.0185, 0.004), 0.0030, 0.014, da=0.04), dz=0.0075))
    k.add("void", fr(slab(rect(cx - 0.030, 0.0080, cx + 0.030, 0.0125, 0.002), 0, 0, da=0.05), dz=0.0078))
    # stereo
    fr = seat_at(0.6190)
    h = 0.0390
    k.add("gloss", fr(slab(rect(cx - w - 0.005, -h - 0.005, cx + w + 0.005, h + 0.005, 0.004), 0.0020, 0.030, [rect(cx - w, -h, cx + w, h, 0.002)], da=0.05), dz=0.0120))
    k.add("decal2", fr(art("radio", cx - w, -h, cx + w, h, 0.0095)))
    knob = lambda r, d: split(lathe([(0, d), (r * 0.80, d), (r * 0.92, d - 0.0008), (r, d - 0.002), (r, 0.001), (r * 1.12, 0.0)], 36))
    for i, r in enumerate((0.0092, 0.0074, 0.0074)):
        q = cx - w + (100 + i * 172) / 1080 * 2 * w, h - 394 / 486 * 2 * h
        k.add("hard", fr(knob(r, 0.013), *q, 0.0095))
        k.add("piping", fr(rbox(0.0010, r * 0.62, 0.0006, 0, 1), q[0], q[1] + r * 0.45, 0.0226))
    # open tray under the stereo
    fr = seat_at(0.5560)
    k.add("void", fr(slab(rect(cx - 0.070, -0.016, cx + 0.070, 0.016, 0.006), 0, 0, da=0.05), dz=0.0012))
    k.add("hard", fr(slab(rect(cx - 0.076, -0.021, cx + 0.076, 0.021, 0.008), 0.0025, 0.006, [rect(cx - 0.070, -0.016, cx + 0.070, 0.016, 0.006)], da=0.05), dz=0.0045))
    return S


def console(k, S):
    shifter(k, Frame((0.014, 0.5030, -0.090), (0, 1, 0.075), (0, 0, -1)), ATLAS)
    # suspension and seat heater keys behind the lever
    fr = Frame((0.040, 0.4985, 0.060), (0, 1, 0.02), (0, 0, -1))
    k.add("gloss", fr(slab(rect(-0.040, -0.030, 0.040, 0.026, 0.006), 0.002, 0.005, da=0.05), dz=0.0030))
    for i in range(2):
        k.add("hard", fr(rbox(0.030, 0.040, 0.010, 0.003), -0.019 + i * 0.038, -0.002, 0.0045))
    # hand brake on the driver's side, grip pointing forwards
    hb = smoothline3([(-0.066, 0.500, 0.175), (-0.066, 0.530, 0.110), (-0.066, 0.552, 0.030), (-0.066, 0.566, -0.045)], 24)
    k.add("rimleather", split(sweep(hb, rrect(0.027, 0.029, 0.011, 6), (0, 1, 0), scale=np.interp(np.linspace(0, 1, 24), [0, .3, .45, .9, 1], [0.95, 0.80, 0.98, 1.04, 0.90])), 45))
    d = hb[-1] - hb[-2]
    k.add("chrome", Frame(hb[-1], d)(split(lathe([(0, 0.010), (0.0050, 0.009), (0.0056, 0.0), (0.0056, -0.01)], 20))))
    k.add("leather", split(sweep(smoothline3([(-0.066, 0.492, 0.100), (-0.066, 0.512, 0.120), (-0.066, 0.522, 0.150)], 8), rrect(0.050, 0.090, 0.020, 5), (0, 1, 0.3), scale=np.linspace(1.0, 0.62, 8)), 60))
    # tall console box with a padded lid
    w = 0.106
    k.add("hard", body([(.085, .470, 0), (.108, .490, .012), (.140, .568, .014), (.160, .584, .010), (.535, .584, .010), (.545, .555, .01), (.545, .250, 0), (.085, .250, 0)], -w, w, 0.008))
    k.add("leather", rbox(0.206, 0.044, 0.385, 0.017, 6).move(0, 0.602, 0.350))
    k.add("hard", rbox(0.040, 0.012, 0.010, 0.003, 2).move(0, 0.590, 0.158))


# ------------------------------------------------------------------ steering
def steering_wheel():
    """Leather rim with the four-armed cushion of the airbag cars."""
    k = Kit("steering")
    n, R = 128, 0.1885
    t = np.arange(n) * 2 * math.pi / n
    ring = np.stack([R * np.cos(t), R * np.sin(t), 0 * t], -1)
    grip = np.zeros(n)
    for a in (6, 174):
        d = np.abs((np.degrees(t) - a + 180) % 360 - 180)
        grip += np.exp(-((d / 24) ** 4)) * 0.10
    k.add("rimleather", split(sweep(ring, circle(0.0148, 18, 0.0160), np.tile([0, 0, 1.0], (n, 1)), closed=True, scale=1 + grip), 60))
    a = np.linspace(0, 2 * math.pi, 900)
    d = np.stack([np.cos(a), np.sin(a), 0 * a], -1)
    stitches(k, d * (R - 0.0134) + A([0, 0, 0.0082]), -d * 0.82 + A([0, 0, 0.55]), 0.0072, 0.0052, 0.0012)
    m = 24
    for s in (1, -1):
        up = smoothline3([(0.060 * s, 0.006, 0.014), (0.105 * s, 0.012, 0.010), (0.145 * s, 0.017, 0.003), (0.180 * s, 0.020, 0.000)], m)
        k.add("hard", split(sweep(up, rrect(0.046, 0.017, 0.007, 5)[::-1], np.tile([0, 0, 1.0], (m, 1)), scale=np.interp(np.linspace(0, 1, m), [0, 0.4, 1], [1.35, 1.0, 0.86])), 40))
        dn = smoothline3([(0.036 * s, -0.050, 0.014), (0.060 * s, -0.095, 0.010), (0.082 * s, -0.135, 0.003), (0.098 * s, -0.158, 0.000)], m)
        k.add("hard", split(sweep(dn, rrect(0.044, 0.016, 0.007, 5)[::-1], np.tile([0, 0, 1.0], (m, 1)), scale=np.interp(np.linspace(0, 1, m), [0, 0.4, 1], [1.35, 1.0, 0.84])), 40))
    # cushion: broad shoulders tapering to the lower arms
    S = Plane((0, 0, 0.054), (1, 0, 0), (0, 1, 0))
    crown = lambda ab: 0.0100 * (1 - (ab[:, 0] / 0.1) ** 2) - 0.0060 * (ab[:, 1] / 0.08) ** 2
    pad = roundpoly([(-0.082, 0.050, 0.020), (0.082, 0.050, 0.020), (0.100, 0.026, 0.010), (0.096, -0.010, 0.012), (0.066, -0.078, 0.018), (-0.066, -0.078, 0.018), (-0.096, -0.010, 0.012), (-0.100, 0.026, 0.010)], step=0.006)
    k.add("dash", panel(S, pad, gap=0, r=0.014, depth=0.056, da=0.012, db=0.012, segs=7, offset=crown))
    # raised centre cover split from the horn wings, with the name moulded in
    inn = roundpoly([(-0.050, 0.043, 0.008), (0.050, 0.043, 0.008), (0.060, 0.000, 0.012), (0.044, -0.070, 0.010), (-0.044, -0.070, 0.010), (-0.060, 0.000, 0.012)], step=0.006)
    k.add("void", panel(S, A(Polygon(inn).buffer(0.0011).exterior.coords)[:-1], gap=0, r=0, depth=0, off=0.0004, da=0.012, db=0.012, offset=crown))
    k.add("dash", panel(S, inn, gap=0, r=0.0022, depth=0.004, da=0.012, db=0.012, segs=4, offset=lambda ab: crown(ab) + 0.0026))
    name = lettering("SUPRA", 0.0085, 0.0012, spacing=1.12)
    name.v = name.v + np.column_stack([0 * name.v[:, 0], 0 * name.v[:, 0] - 0.004, 0.054 + 0.0030 + crown(name.v[:, :2] + A([0, -0.004]))])
    k.add("piping", name)
    k.add("hard", split(lathe([(0.050, 0.006), (0.058, -0.002), (0.058, -0.040), (0.0, -0.040)], 40)))
    return k


# ------------------------------------------------------------------ seats
def seat():
    """Front sport seat: deep bolsters, three broad panels and a separate headrest."""
    k = Kit("seat")
    base = cushion(BASE, [(0, 0.234), (0.5, 0.252), (0.82, 0.252), (1, 0.242)], [(0, 0.0), (0.42, 0.0015), (0.55, 0.009), (0.60, 0.018), (0.70, 0.052), (0.79, 0.064), (0.88, 0.046), (0.95, -0.008)], 3, 0.10, 0.83, BASE_REAR,
                   tuck=lambda s: 1 - 0.30 * smoothstep(0.80, 0.95, s)).orient((0.4, 0.5), (0, 1, 0))
    k.add("leather", grid_part(base))
    back = cushion(BACK, [(0, 0.226), (0.25, 0.268), (0.60, 0.268), (0.82, 0.212), (1, 0.170)], [(0, 0.0), (0.40, 0.002), (0.55, 0.014), (0.60, 0.024), (0.70, 0.072), (0.79, 0.090), (0.88, 0.064), (0.95, -0.002)], 4, 0.10, 0.80, BACK_REAR,
                   tuck=lambda s: 0.55 + 0.45 * smoothstep(0.0, 0.25, s) - 0.62 * smoothstep(0.60, 0.86, s)).orient((0.4, 0.5), (0, 0.4, -1))
    k.add("leather", grid_part(back))
    M = rot((1, 0, 0), 20)
    k.add("leather", rbox(0.262, 0.172, 0.100, 0.044, 7).xf(M).move(0, 1.046, 0.3830))
    k.add("chrome", tube([(0.055, 0.90, 0.345), (0.055, 1.00, 0.380)], 0.006, 12), tube([(-0.055, 0.90, 0.345), (-0.055, 1.00, 0.380)], 0.006, 12))
    # upholstered back shell with its map pocket, and the seat's side hardware
    sh = [(0.150, 0.360, 0.03), (0.215, 0.370, 0.03), (0.300, 0.540, 0.05), (0.420, 0.840, 0.06), (0.440, 0.925, 0.032), (0.405, 0.943, 0.032), (0.350, 0.900, 0.032), (0.245, 0.660, 0.05), (0.130, 0.440, 0.032)]
    k.add("insert", body(sh, -0.206, 0.206, 0.015))
    k.add("hard", body([(-0.300, 0.385, 0.02), (0.170, 0.360, 0.03), (0.170, 0.318, 0.01), (-0.300, 0.330, 0.01)], -0.230, 0.230, 0.012))
    for s in (1, -1):
        k.add("hard", body([(0.060, 0.345, 0.02), (0.205, 0.345, 0.03), (0.215, 0.430, 0.04), (0.165, 0.475, 0.03), (0.105, 0.440, 0.03)], 0.238 * s - 0.011, 0.238 * s + 0.011, 0.006))
        k.add("steel", rbox(0.028, 0.022, 0.60, 0.004, 2).move(0.190 * s, 0.285, -0.06))
        kn = lathe([(0, 0.017), (0.020, 0.017), (0.0235, 0.0145), (0.0240, 0.0)], 12, "x")
        k.add("hard", split(kn if s > 0 else kn.mirror(), 30).move(0.249 * s, 0.392, 0.135))
    return k


# ------------------------------------------------------------------ doors
def doors(k, C):
    z = np.linspace(-0.690, 0.812, 150)
    gx = lambda q: GLASS_X(q) - 0.013
    rise = lambda q: BELT(q) - BELT(0.0) - 0.05 * smoothstep(-0.56, -0.66, q)
    arm = lambda q: 0.10 + 0.90 * smoothstep(-0.52, -0.16, q) * (1 - 0.35 * smoothstep(0.45, 0.80, q))
    f = lambda y, x, push=0.0, w=1.0, glass=0.0: (lambda q: ((gx(q) - glass) if glass else x - push * arm(q), y + w * rise(q), q))
    rows = [
        f(.8745, 0, glass=.001), f(.8765, 0, glass=.026), f(.8690, 0, glass=.046), f(.8450, 0, glass=.054), f(.8000, .7220), f(.7600, .7320, 0, .8), f(.7000, .7400, 0, .4), f(.6640, .7400, 0, .2),
        f(.6590, .7360, .012, .2), f(.6560, .7300, .046, .2), f(.6440, .7270, .060, .2), f(.6080, .7270, .060, .1), f(.5820, .7290, .050, .1), f(.5680, .7350, .024, .1), f(.5600, .7390, .002, .1), f(.5500, .7400, 0, 0), f(.3600, .7480, 0, 0), f(.3000, .7580, 0, 0), f(.2920, .785, 0, 0),
    ]
    sg = [.003, .010, .014, .020, .020, .02, .02, .008, .006, .010, .014, .02, .014, .008, .005, .005, .03, .012, .004]
    D = Loft(z, rows, sg, sub=10).orient((0, 3.5), (-1, 0, 0))
    k.add("dash", skin(D, 110, 40, br=(0, 5.0)), mirror=True)
    k.add("dash", skin(D, 110, 80, br=(5.0, 15.0)), mirror=True)
    k.add("carpet", skin(D, 110, 26, br=(15.0, 18)), mirror=True)
    F = lambda pts, br=(4.2, 8.2), step=0.012: D.find(roundpoly(pts, step=step), SY, br)
    ins = [(.790, .8060, .010), (-.420, .7880, .020), (-.470, .742, .030), (-.420, .690, .030), (-.140, .6760, .02), (.790, .6830, .010)]
    lat = rect_t(-0.360, 0.712, -0.262, 0.770, 0.008)
    k.add("insert", panel(D, F(ins), [F(lat, step=0.008)], off=0.0035, gap=0, hole_gap=0, r=0.0035, depth=0.006, da=0.03, db=0.25), mirror=True)
    c = D.find([(-0.311, 0.741)], SY, (4.2, 8.2))
    for s in (1, -1):
        fr = Frame(D.ev(c)[0] * A([s, 1, 1]), (-s, 0.06, 0))
        k.add("gloss", fr(slab(rect(-0.048, -0.028, 0.048, 0.028, 0.007), 0.003, 0.012, [rect(-0.039, -0.020, 0.039, 0.020, 0.005)], da=0.04), dz=0.0080))
        k.add("void", fr(slab(rect(-0.040, -0.021, 0.040, 0.021, 0.005), 0, 0, da=0.05), dz=0.0030))
        k.add("chrome", fr(rbox(0.056, 0.017, 0.006, 0.0025, 3), -0.006 * s, 0.002, 0.0085))
        # pull handle bridging the front of the armrest
        a, b = (D.ev(D.find([p], SY, (4.2, 9.4)))[0] * A([s, 1, 1]) for p in ((-0.130, 0.700), (0.110, 0.700)))
        n = A([-s, 0, 0])
        h = smoothline3([a + n * 0.002, a + n * 0.030 + A([0, .002, .024]), (a + b) / 2 + n * 0.036, b + n * 0.030 + A([0, .002, -.024]), b + n * 0.002], 30)
        k.add("hard", split(sweep(h, rrect(0.012, 0.026, 0.0055, 5), np.tile([0, 1.0, 0], (30, 1))), 45))
        # window and lock keys on the armrest
        t = D.ev(D.find([(-0.235, 0.7000)], (2, 0), (8.6, 9.8)))[0] * A([s, 1, 1])
        ft = Frame(t, (0, 1, 0), (0, 0, -1))
        k.add("gloss", ft(slab(rect(-0.017, -0.070, 0.017, 0.060, 0.005), 0.0015, 0.004, da=0.05), dz=0.0030))
        for i in range(3 if s < 0 else 1):
            k.add("hard", ft(rbox(0.020, 0.028, 0.007, 0.002, 2), 0, -0.044 + 0.040 * i, 0.0045))
        # speaker grille low in the front corner
        sp = D.ev(D.find([(-0.400, 0.455)], SY, (15, 17)))[0] * A([s, 1, 1])
        fs = Frame(sp, (-s, 0.06, 0))
        k.add("hard", fs(split(lathe([(0, 0.0065), (0.070, 0.0065), (0.079, 0.0050), (0.082, 0.0)], 48))))
        for i in range(-9, 10):
            hw = math.sqrt(max(0, 0.068**2 - (i * 0.0072) ** 2))
            k.add("void", fs(rbox(2 * hw, 0.0030, 0.0006, 0, 1), 0, i * 0.0072, 0.0067))
        k.add("redlens", Frame(D.ev(D.find([(0.755, 0.585)], SY, (11, 13)))[0] * A([s, 1, 1]), (-s, 0.03, 0))(rbox(0.040, 0.022, 0.006, 0.0015, 2), dz=0.001))
    # map pocket
    pk = [(-.270, .500, .010), (.500, .500, .010), (.480, .330, .02), (-.250, .330, .02)]
    k.add("carpet", panel(D, F(pk, (15.1, 17)), off=0.012, gap=0, r=0.004, depth=0.011, da=0.04, db=0.12), mirror=True)
    rim = D.find(np.stack([np.linspace(-.262, .492, 70), np.full(70, .500)], -1), SY, (15.1, 17))
    k.add("rimleather", sweep(D.ev(rim) + D.normal(rim) * 0.0145, rrect(0.010, 0.006, 0.0025, 3), D.normal(rim)), mirror=True)
    # inside of the mirror sail at the front of the glass
    sail = Polygon(C.find(roundpoly([(-0.560, 0.862), (-0.360, 0.866), (-0.360, 0.972)], step=0.01), SY, (5.6, 10.2)))
    for p in inner(C, sail, -0.020):
        k.add("hard", p, mirror=True)
    return D


def quarters(k):
    """Rear side trims, load floor and tail trim."""
    z = np.linspace(0.812, 2.050, 90)
    bx = lambda q: GLASS_X(q) - 0.012
    ly = lambda q: GLASS_Y(q) - 0.014
    f = lambda d, e, y=None: (lambda q: (np.minimum(bx(q) - d, 0.752 - e), ly(q) - e if y is None else y + 0 * q, q))
    wide = lambda y, x: (lambda q: (x + 0 * q, y + 0 * q, q))
    rows = [f(-.006, 0), f(0, 0), f(.022, .012), f(.028, .050), lambda q: (0.5 * (bx(q) - 0.02) + 0.5 * 0.730, 0.80 + 0 * q, q), wide(0.62, 0.732), wide(0.30, 0.740)]
    Q = Loft(z, rows, [.004, .010, .016, .02, .02, .03, .01], sub=10).orient((1, 3), (-1, 0, 0))
    k.add("dash", skin(Q, 70, 34, br=(0, 4.0)), mirror=True)
    k.add("insert", clear_arches(skin(Q, 140, 44, br=(4.0, 6))), mirror=True)
    wheel_boxes(k, arch("R"), 1.2975)
    # armrest and speaker beside the rear seat
    k.add("dash", rbox(0.075, 0.045, 0.325, 0.014, 4).move(0.702, 0.640, 1.0025), mirror=True)
    zz, xx = np.meshgrid(np.linspace(1.24, 2.075, 30), np.linspace(-0.735, 0.735, 44), indexing="ij")
    f = Grid(np.stack([xx, 0.715 + 0 * xx, zz], -1), b=np.linspace(0, 1, 44)).orient((0.5, 0.5), (0, 1, 0))
    k.add("carpet", faced(skin(f, 30, 44)))
    k.add("carpet", split(Part([(-0.52, 0.720, 1.262), (0.52, 0.720, 1.262), (0.52, 0.885, 1.292), (-0.52, 0.885, 1.292)], [(0, 1, 2, 3)])))
    k.add("hard", rbox(1.40, 0.180, 0.02, 0.006).move(0, 0.805, 2.050))
    tail_wall(k, 0.70, 0.715, lambda x: 0.895 + 0 * x, 2.0385, 2.0385)
    k.add("carpet", rbox(0.20, 0.10, 0.58, 0.048, 5).move(0.655, 0.750, 1.44), mirror=True)


# ------------------------------------------------------------------ roof
def lining(k, C, glass):
    B = C.b[-1]
    flip = lambda ab: np.column_stack([ab[:, 0], B - ab[:, 1]])[::-1]
    shell = box(-0.66, 6.7, 2.02, B - 6.7).difference(box(-0.95, 9.9, -0.52, B - 9.9))
    for c in [glass["door"], glass["quarter"], flip(glass["door"]), flip(glass["quarter"]), glass["screen"], glass["hatch"]]:
        shell = shell.difference(Polygon(c).buffer(0))
    e = 9.75
    roof = Polygon([(-0.005, e), (0.835, e), (0.835, B - e), (-0.005, B - e), (-0.10, B - 10.6), (-0.20, B - 11.2), (-0.20, 11.2), (-0.10, 10.6)])
    for p in inner(C, shell.intersection(roof), -0.026, 0.04, 0.25):
        k.add("headliner", p)
    for p in inner(C, shell.difference(roof), -0.025, 0.025, 0.03):
        k.add("pillar", p)
    k.add("pillar", rbox(0.070, 0.030, 0.10, 0.012, 3).move(0.690, 0.862, -0.535), mirror=True)

    def on(x, z, d=0.0):
        ab = C.find([(z, x)], (2, 0), (10.0, B - 10.0), (-0.9, 1.9))
        return C.ev(ab)[0] + C.normal(ab)[0] * d

    # sun visors, map lamp console and mirror
    for s in (1, -1):
        a, b = on(0.305 * s, -0.045, -0.036), on(0.305 * s, 0.110, -0.042)
        n = np.cross(b - a, (1.0, 0, 0))
        n = n if n[1] < 0 else -n
        fr = Frame((a + b) / 2, n, a - b)
        k.add("headliner", fr(rbox(0.350, 0.150, 0.017, 0.0075, 4)))
        q = (a + (b - a) * 0.08)[1:]
        k.add("piping", tube([(0.125 * s, *q), (0.480 * s, *q)], 0.0045, 10))
    fr = Frame(on(0, 0.060, -0.040), (0, -1, 0.06), (0, 0, -1))
    k.add("headliner", fr(rbox(0.135, 0.130, 0.036, 0.010, 4)))
    k.add("gloss", fr(slab(rect(-0.050, -0.046, 0.050, 0.030, 0.006), 0.0015, 0.004, da=0.05), dz=0.0198))
    k.add("clearlens", fr(rbox(0.036, 0.026, 0.004, 0.0015, 2), -0.024, 0.008, 0.021), fr(rbox(0.036, 0.026, 0.004, 0.0015, 2), 0.024, 0.008, 0.021))
    for x in (-0.030, 0.0, 0.030):
        k.add("hard", fr(rbox(0.016, 0.011, 0.007, 0.002, 2), x, -0.032, 0.021))
    m = REAR_MIRROR
    top = on(0, -0.055, -0.022)
    k.add("headliner", rbox(0.050, 0.020, 0.050, 0.006, 3).move(*top))
    k.add("gloss", tube(smoothline3([top, top + A([0, -0.030, -0.018]), m.at(0, 0.010, -0.040), m.at(0, 0, -0.022)], 14), 0.0055, 12))
    rear_mirror(k, m)
    # belts hang from the B-pillars
    for s in (1, -1):
        pts = smoothline3([(0.612 * s, 1.060, 0.700), (0.692 * s, 0.92, 0.690), (0.712 * s, 0.70, 0.665), (0.714 * s, 0.36, 0.640)], 30)
        k.add("belt", split(sweep(pts, rrect(0.0018, 0.046, 0.0006, 1), np.tile([0, 0.05, 1.0], (30, 1))), 60))
        k.add("hard", rbox(0.022, 0.060, 0.062, 0.008, 3).move(0.618 * s, 1.068, 0.700))
        k.add("hard", rbox(0.024, 0.062, 0.030, 0.006, 3).move(0.125 * s, 0.500, 0.170))
        k.add("redlens", rbox(0.014, 0.004, 0.020, 0.001, 1).move(0.125 * s, 0.532, 0.170))


REAR_MIRROR = Frame((0.0, 1.158, -0.105), (-0.355, -0.085, 0.931))


def assemble(k, C, glass):
    """Fixed cabin parts go into k; returns the moving kits with their frames."""
    dashboard(k)
    pod(k)
    gauges(k)
    lower_left(k)
    console(k, stack(k))
    column(k)
    doors(k, C)
    quarters(k)
    floor(k, 0.758, clear_arches, 0.80)
    rear_seat(k, 5, 4, rests=False)
    lining(k, C, glass)
    s = seat()
    for x in (XD - 0.017, 0.392):  # clear of the console, which is wider on the passenger side
        for m, ps in s.parts.items():
            for p in ps:
                k.add(m, p.move(x, 0, 0.1524))  # set back for a grown driver
    hub = lambda *d: Frame(FACE.at(*dial(*d)[:2], 0.003), FACE.M[:, 2], FACE.M[:, 1]).matrix()
    return {
        "steering": (steering_wheel(), Frame(WHEEL, AXIS).matrix()),
        "tach": (needle(0.0505, 0.011), hub("cluster", 375, 430)),
        "speedo": (needle(0.0505, 0.011), hub("cluster", 1109, 430)),
        "boost": (needle(0.0210, 0.005), hub("gaugeL", 420, 214)),
    }
