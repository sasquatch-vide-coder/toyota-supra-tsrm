"""Cabin of the MK4 Turbo: a cockpit whose padded rail climbs out of the console, arches over
the dials and comes down beside the door. Positions were measured in five photographs."""
from functools import partial
from scipy.interpolate import CubicSpline
import interior
from interior import *
from mk4_exterior import ARCH, emblem

ATLAS = json.load(open(os.path.join(HERE, "mk4_decals.json")))
art = partial(interior.art, atlas=ATLAS)
art_uv = partial(interior.art_uv, atlas=ATLAS)
WHEEL = A([-0.358, 0.826, -0.135])
AXIS = A([0.0, 0.420, 0.9075])
SEAT = 0.345  # seats either side of the middle
STACK = Frame((-0.040, 0.639, -0.277), (-0.344, 0.337, 0.877))  # centre stack, turned to the driver
CONSOLE = Frame((0.020, 0.512, 0.050), (-0.19, 1.0, 0.05), (0, 0, -1))  # x right, y forwards


# ------------------------------------------------------------------ finish panel
_zc = smooth1([-.80, -.72, -.655, -.59, -.496, -.37, -.247, -.16, -.04, .16], [-.285, -.331, -.367, -.394, -.4235, -.4420, -.4200, -.3858, -.3388, -.2604], 0.016, 0.004)
FY = np.arange(0.46, 0.981, 0.08)


def face_z(x, y):
    """The panel round the driver leans back and turns in at both ends."""
    return _zc(x) - 0.384 * (y - 0.80)


PANEL = Loft(np.linspace(-0.80, 0.16, 120), [lambda a, y=y: (a, y + 0 * a, face_z(a, y)) for y in FY], [0] * len(FY), sub=2).orient((-0.3, 3), (0, 0, 1))
on_panel = lambda p: np.column_stack([A(p)[:, 0], (A(p)[:, 1] - FY[0]) / 0.08])
facing = lambda x, y, d=0.0: Frame(A([x, y, face_z(x, y)]), PANEL.normal(on_panel([(x, y)]))[0])


def spot(u, v, d=0.0):
    """Frame at a place on the centre stack, in its own axes."""
    return Frame(STACK.at(u, v, d), STACK.M[:, 2])


# Inner edge of the padded rail, from the back of the console round to the door:
# point, outward face of the panel beside it, width of the rail
STACK_N, DOOR_N = A([-.344, .337, .877]), A([.46, .36, .81])
UP, OUT = A([-.10, 1, 0]), A([0, .15, .99])
RAIL = [((.066, .5135, .215), UP, 2.1), ((.079, .5190, .140), UP, 1.9), ((.088, .5235, .080), UP, 1.6), ((.097, .5280, .015), UP, 1.4), ((.111, .5350, -.075), UP, 1.15), ((.1200, .5405, -.145), UP + .5 * STACK_N, 1.0),
        ((.1195, .5550, -.183), STACK_N, 1.0), ((.1140, .5800, -.194), STACK_N, 1.0), ((.0940, .6300, -.221), STACK_N, 1.0), ((.0750, .6820, -.248), STACK_N, 1.0), ((.0510, .7360, -.279), STACK_N, 1.0),
        ((.0230, .7860, -.309), STACK_N, 1.0), ((-.0080, .8290, -.334), STACK_N * .8 + OUT * .2, 1.0), ((-.0360, .8620, -.349), STACK_N * .5 + OUT * .5, 1.0), ((-.0720, .8880, -.361), STACK_N * .2 + OUT * .8, 1.0), ((-.130, .9070, -.374), OUT, 1.0),
        ((-.210, .9180, -.386), OUT, 1.0), ((-.310, .9235, -.394), OUT, 1.0), ((-.410, .9235, -.394), OUT, 1.0), ((-.510, .9170, -.388), OUT, 1.0), ((-.595, .9000, -.378), DOOR_N * .3 + OUT * .7, .95), ((-.652, .8690, -.366), DOOR_N * .6 + OUT * .4, .85),
        ((-.688, .8260, -.347), DOOR_N, .75), ((-.707, .7700, -.321), DOOR_N, .7), ((-.717, .7100, -.293), DOOR_N, .7), ((-.722, .6600, -.278), DOOR_N, .7), ((-.728, .6250, -.278), DOOR_N, .7)]


def clear_arches(p):
    """Drop the faces of a hidden sheet that would hang down into a wheelhouse."""
    hit = np.zeros(len(p.v), bool)
    for c in ARCH.values():
        hole = Polygon(np.vstack([c[:, [2, 1]], [(c[-1, 2], -1), (c[0, 2], -1)]])).buffer(0)
        hit |= shapely.contains_xy(hole, p.v[:, 2], p.v[:, 1]) & (abs(p.v[:, 0]) > 0.45)
    return Part(p.v, [f for f in p.f if not hit[list(f)].any()], p.n, p.uv)


def path3(pts, sigma, step=0.006):
    p = A(pts, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    q = np.linspace(0, s[-1], int(s[-1] / step) + 1)
    return gauss(np.stack([np.interp(q, s, p[:, i]) for i in range(p.shape[1])], -1), sigma, spacing=step), s, q


EDGE, EDGE_S, EDGE_Q = path3([p for p, _, _ in RAIL], 0.013)


def rail_frame():
    along = lambda v: gauss(np.stack([PchipInterpolator(EDGE_S, A(v, float)[:, i])(EDGE_Q) for i in range(len(v[0]))], -1), 0.02, spacing=EDGE_Q[1])
    f = along([n / np.linalg.norm(n) for _, n, _ in RAIL])
    t = np.gradient(EDGE, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    f -= (f * t).sum(1, keepdims=True) * t
    f /= np.linalg.norm(f, axis=1, keepdims=True)
    return f, np.cross(t, f), along([(w,) for *_, w in RAIL])


# ------------------------------------------------------------------ dashboard
_base = [(0, -.686), (.20, -.682), (.40, -.670), (.60, -.645), (.70, -.618), (.76, -.592)]
FOOT = lambda x: np.interp(np.abs(x), *zip(*_base)) + 0.016  # just inside the bottom of the windscreen
droop = lambda x: -0.022 * (np.abs(x) / 0.65) ** 2.5
sweepz = lambda x: 0.018 * (np.clip(np.abs(x) - 0.15, 0, 1) / 0.5) ** 2 + 0.040 * smoothstep(0.645, 0.755, np.abs(x))
# passenger side: height, depth, where it meets the sweep of the cockpit
PROFILE = [(.8900, None, .075), (.8800, -.6100, .100), (.8660, -.5550, .118), (.8480, -.5200, .126), (.8370, -.4980, .127), (.8110, -.4530, .125), (.7800, -.4210, .127), (.7480, -.4010, .138), (.7310, -.3880, .152),
           (.7200, -.3740, .167), (.7070, -.3625, .184), (.6950, -.3600, .198), (.6860, -.3660, .207), (.6800, -.3800, .210), (.6760, -.4050, .211), (.6000, -.4150, .210), (.5250, -.4150, .206)]
FAR = 0.744


def passenger():
    u = np.linspace(0, 1, 110)
    rows = []
    for y, z, x0 in PROFILE:
        def row(a, y=y, z=z, x0=x0):
            x = x0 + (FAR - x0) * a
            top = y + droop(x) * smoothstep(0.66, 0.74, y)
            return x, top, FOOT(x) if z is None else np.maximum(z + sweepz(x), FOOT(x) + 0.01)
        rows.append(row)
    return Loft(u, rows, [.02, .03, .022, .010, .006, .012, .014, .010, .009, .009, .009, .009, .008, .006, .006, .01, .01], sub=10).orient((0.5, 6), (0, 0, 1))


def dashboard(k):
    P = passenger()
    f, o, w = rail_frame()
    n = len(EDGE)
    # where the leather lands after it has rolled over the rail
    side = lambda y: P.ev([(0, np.interp(-y, [-p[0] for p in PROFILE], range(len(PROFILE))))])[0]
    X, Y, Z = (1.0, 0, 0), (0, -1.0, 0), (0, -.15, -1.0)
    land = [((.150, .33, .235), Y), ((.150, .33, .15), Y), ((.150, .33, .09), Y), ((.150, .33, .02), Y), ((.151, .33, -.08), Y), ((.153, .35, -.18), Y), ((.160, .38, -.27), Y), ((.172, .42, -.35), (.3, -.95, -.2)), (side(.600), X), (side(.692), X), (side(.742), X),
            (side(.786), X), (side(.838), X), (side(.866), (.8, .1, -.5)), ((.060, .888, FOOT(.06)), Z), ((-.030, .889, FOOT(.03)), Z), ((-.160, .888, FOOT(.16)), Z), ((-.300, .886, FOOT(.30)), Z), ((-.420, .884, FOOT(.42)), Z), ((-.530, .880, FOOT(.53)), Z), ((-.630, .874, FOOT(.63)), Z), ((-.722, .866, -.560), (-.6, .1, -.6)),
            ((-.748, .846, -.440), (-.9, .2, -.2)), ((-.748, .775, -.362), (-.9, .1, .1)), ((-.748, .705, -.332), (-.9, 0, .2)), ((-.748, .640, -.318), (-.9, 0, .2)), ((-.748, .585, -.312), (-.9, 0, .2))]
    door = smoothstep(*EDGE_S[[19, 22]], EDGE_Q)[:, None]  # a valley between the rail and the door
    span = lambda v, sg=0.012: gauss(np.stack([PchipInterpolator(EDGE_S, A(v, float)[:, i])(EDGE_Q) for i in range(3)], -1), sg, spacing=EDGE_Q[1])
    Q, V = span([p for p, _ in land]), span([v for _, v in land], 0.03)
    rows = [EDGE + o * (a * w if a > 0.012 else a) + f * b for a, b in ((-.002, -.020), (.0004, -.003), (.0055, .0068), (.0150, .0100), (.0255, .0060), (.0310, -.0040))]
    p0 = rows[-1]
    d = np.linalg.norm(Q - p0, axis=1, keepdims=True)
    for h in (.08, .17, .27, .38, .5, .62, .74, .86, 1.0):
        h00, h10, h01, h11 = 2 * h**3 - 3 * h**2 + 1, h**3 - 2 * h**2 + h, -2 * h**3 + 3 * h**2, h**3 - h**2
        rows.append(p0 * h00 + (o * .30 - f * .95) * d * (1 + 1.1 * door) * h10 + Q * h01 + V * d * 0.9 * h11)
    u = np.linspace(0, 1, n)
    R = Loft(u, [lambda q, g=g: tuple(np.interp(q, u, g[:, c]) for c in range(3)) for g in rows], [0, .003, .004, .004, .004, .005] + [.010] * 8 + [0], sub=8).orient((0.5, 3), (0, 0, 1))
    k.add("dash", skin(R, 300, 96))
    # ---- passenger side
    at = lambda pts, br, step=0.010: P.find(roundpoly(pts, step=step), (0, 1), br)
    face, low = (3.6, 9.4), (9.6, 13.6)
    inset = [(.1265, .8300, .012), (.560, .8230, .02), (.632, .8130, .024), (.664, .7350, .022), (.640, .7225, .012), (.560, .7265), (.250, .7315), (.1560, .7330, .018)]
    lid = [(.2010, .8290, .003), (.5620, .8230, .003), (.5800, .7255, .003), (.2150, .7315, .003)]
    hole = at(inset, face)
    edge = shapely.segmentize(shapely.LineString(A([(0, 0), (1, 0), (1, len(PROFILE) - 1), (0, len(PROFILE) - 1), (0, 0)]) * A([1, .08])), 0.012)
    k.add("dash", panel(P, (A(edge.coords)[:-1] / A([1, .08]))[::-1], [hole], gap=0, hole_gap=0.0024, r=0, depth=0, hole_r=0.0028, hole_depth=0.010, da=0.030, db=0.10))
    whole, cover = Polygon(roundpoly(inset, step=0.006)), Polygon(roundpoly(lid, step=0.006))
    outline = lambda g: P.find(A(shapely.segmentize(g.exterior, 0.008).coords)[:-1], (0, 1), face)
    rest = sorted(whole.difference(cover.buffer(0.0009)).buffer(-0.0004).geoms, key=lambda g: -g.area)[:2]
    inner_, outer_ = sorted(rest, key=lambda g: g.centroid.x)
    latch = at(rect_t(.3530, .7510, .4490, .7790, .006), face, 0.006)
    k.add("dash", panel(P, outline(cover), [latch], gap=0.0012, hole_gap=0, off=0.0010, r=0.0022, depth=0.012, hole_r=0.003, hole_depth=0.016, da=0.03, db=0.12))
    fr = on_surface(P, .401, .765, face)
    k.add("void", fr(slab(rect(-.050, -.018, .050, .018, .005), 0, 0, da=0.05), dz=-0.0135))
    k.add("hard", fr(rbox(.050, .026, .012, .003, 3), .004, 0, -.0050), fr(rbox(.074, .012, .008, .002, 2), .004, 0, -.0095))
    vents = ((inner_, .1645, .7790, .0700, .0830, .7375, 6), (outer_, .6165, .7725, .0580, .0850, .7310, 7))
    for g, x, y, vw, vh, yt, n_ in vents:
        fr = on_surface(P, x, y, face)
        c = fr.at()
        fr = Frame(c, fr.M[:, 2], A([.05 if x > .5 else -.05, 1, 0]))
        cut = fr(Part(np.column_stack([rect(-vw / 2 + .004, -vh / 2 + .004, vw / 2 - .004, vh / 2 - .004, .006, .008), np.zeros(len(rect(-vw / 2 + .004, -vh / 2 + .004, vw / 2 - .004, vh / 2 - .004, .006, .008)))]), [])).v
        holes = [P.find(cut[:, :2], (0, 1), face)]
        if x > .5:
            slot = at([(.5930, .8080, .003), (.6250, .8040, .003), (.6200, .8160, .003), (.5930, .8190, .003)], face, 0.005)
            holes.append(slot)
        k.add("hard", panel(P, outline(g), holes, gap=0.0010, hole_gap=0, off=0.0010, r=0.0018, depth=0.010, da=0.03, db=0.12))
        louver(k, fr, vw, vh, n_)
        if x > .5:
            fs = on_surface(P, .6080, .8120, face)
            k.add("void", fs(slab(rect(-.021, -.012, .021, .012, .003), 0, 0, da=0.05), dz=-0.010))
            k.add("hard", fs(rbox(.036, .0022, .012, .0006, 1), 0, .0000, -.004), fs(rbox(.036, .0022, .012, .0006, 1), 0, -.0055, -.004))
        ft = on_surface(P, x - (.004 if x > .5 else -.006), yt, face)
        k.add("void", ft(slab(rect(-.0150, -.0040, .0150, .0040, .002), 0, 0, da=0.05), dz=0.0016))
        for i in range(-6, 7):
            k.add("hard", ft(rbox(.0011, .0062, .0040, .0003, 1), i * .0019, 0, .0020 - .0022 * (i / 6) ** 2))
        for s in (-1, 1):
            k.add("piping", ft(rbox(.0045, .0008, .0004, 0, 1), s * .021, .0012, .0014), ft(rbox(.0045, .0008, .0004, 0, 1), s * .021, -.0012, .0014))
    # ---- glove box: a padded roll over a plain door
    gx = np.linspace(0, 1, 60)
    G = Loft(gx, [lambda a, y=y, z=z, i=i, j=j: (lambda x: (x, y + 0.6 * droop(x) * 0, z + sweepz(x)))(i + (j - i) * a) for y, z, i, j in ((.6730, -.4000, .2080, .5950), (.6745, -.3700, .2075, .5960), (.6640, -.3490, .2065, .6000), (.6450, -.3440, .2055, .6040), (.6250, -.3530, .2045, .6030), (.5850, -.3720, .2020, .5900), (.5420, -.3920, .2000, .5600), (.5330, -.4100, .2000, .5500), (.5310, -.4400, .2000, .5480))],
             [.002, .006, .012, .014, .014, .02, .010, .006, .002], sub=10).orient((0.5, 3), (0, 0, 1))
    b1 = G.b[-1]
    ring = shapely.segmentize(shapely.LineString(A([(0, 0), (1, 0), (1, b1), (0, b1), (0, 0)]) * A([1, .06])), 0.012)
    latch = G.find(roundpoly(rect_t(.3680, .5920, .4430, .6330, .003), step=0.006), (0, 1), (2.6, 6.5))
    k.add("dash", panel(G, (A(ring.coords)[:-1] / A([1, .06]))[::-1], [latch], gap=0, hole_gap=0, r=0.004, depth=0.050, hole_r=0.0015, hole_depth=0.010, da=0.03, db=0.10))
    fr = on_surface(G, .4055, .6120, (2.6, 6.5))
    k.add("hard", fr(slab(rect(-.0380, -.0215, .0380, .0215, .003), 0, 0, da=0.05), dz=-.0055), fr(slab(rect(-.0365, -.0085, .0085, .0195, .003), .0018, .008, da=0.05), dz=.0010))
    k.add("hard", fr(slab(rect(.0100, -.0085, .0365, .0195, .003), .0018, .008, da=0.05), dz=.0010))
    k.add("chrome", fr(split(lathe([(0, .0016), (.0050, .0016), (.0060, .0004)], 20)), .0235, .0055, .0010))
    k.add("void", fr(rbox(.0012, .0060, .0006, 0, 1), .0235, .0055, .0028))
    # under-dash cover closes the view up behind it
    k.add("hard", Part([(.160, .530, -.40), (.744, .520, -.40), (.744, .500, -.66), (.160, .500, -.66)], [(0, 1, 2, 3)]))
    # ---- outlets on top: screen, side windows, and the little discs at the ends
    for i in range(-33, 34):
        q = i * 0.0165
        z = FOOT(q) + 0.034
        S, br = (P, (0, 2)) if q > .10 else (R, (8, 14))
        ab = S.find([(q, z)], (0, 2), br, (0, 1) if q > .10 else (0.42, 0.93))
        if np.linalg.norm(S.ev(ab)[0][[0, 2]] - A([q, z])) < 0.004:
            k.add("void", Frame(S.ev(ab)[0] + S.normal(ab)[0] * 0.0005, S.normal(ab)[0], (0, 0, -1))(slab(rect(-.0062, -.0085, .0062, .0085, .002), 0, 0, da=0.05)))
    for S, x, z, br, ar in ((P, .632, -.548, (1.2, 3.4), (0, 1)), (R, -.655, -.462, (6, 14), (0.5, 1))):
        ab = S.find([(x, z)], (0, 2), br, ar)
        fr = Frame(S.ev(ab)[0], S.normal(ab)[0], (0, 0, -1))
        k.add("hard", fr(split(lathe([(0, .0012), (.030, .0012), (.0335, .0004), (.0345, -.001)], 48).xf(np.diag([1.0, .62, 1.0])))))
        for i in range(-5, 6):
            hw = .029 * math.sqrt(1 - (i / 6) ** 2)
            k.add("void", fr(rbox(2 * hw, .0014, .0005, 0, 1), 0, i * .0031, .0013))
    # window outlet in the hollow outside the rail, slats running along it
    cres = R.find(A([(-.6460, .9000), (-.6640, .8960), (-.6790, .8850), (-.6900, .8690), (-.6960, .8520), (-.6860, .8600), (-.6720, .8760), (-.6590, .8890)]), (0, 1), (4.5, 9.0), (.62, .92))
    cres = smooth_loop(cres * A([1, .03])) / A([1, .03])
    k.add("void", panel(R, cres, gap=0, r=0, depth=0, off=.0006, da=.02, db=.2))
    c = np.vstack([cres, cres[:1]])
    k.add("hard", split(sweep(R.ev(c) + R.normal(c) * .0006, rrect(.0030, .0024, .0009, 2), R.normal(c)), 50))
    a0, a1 = cres[:, 0].min(), cres[:, 0].max()
    hole = Polygon(cres)
    for i in range(1, 5):
        a = np.linspace(a0, a1, 60)
        span_ = [hole.intersection(shapely.LineString([(q, -1), (q, 99)])).bounds for q in a[1:-1]]
        line = A([(q, b[1] + (b[3] - b[1]) * i / 5) for q, b in zip(a[1:-1], span_) if len(b) and b[3] - b[1] > .25])
        k.add("hard", split(sweep(R.ev(line) + R.normal(line) * .0004, rrect(.0014, .0030, .0005, 1), R.normal(line)), 50))
    return P, R


def smooth_loop(p, n=64):
    """Closed curve through a few points."""
    q = np.vstack([p, p[:1]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
    c = CubicSpline(s, q, bc_type="periodic")(np.linspace(0, s[-1], n, endpoint=False))
    return c


def louver(k, fr, w, h, m):
    """Dash outlet: broad tilting slats behind a soft-cornered frame."""
    x, y = w / 2 - .0055, h / 2 - .0055
    hole = rect(-x, -y, x, y, .005, .008)
    k.add("hard", fr(slab(rect(-w / 2, -h / 2, w / 2, h / 2, .008), .0022, .012, [hole], da=0.03), dz=.0040))
    n = len(hole)
    ring = lambda s, z: np.column_stack([hole * s, np.full(n, z)])
    k.add("hard", fr(split(Part(np.vstack([ring(1, .0020), ring(.96, -.036)]), [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]))))
    k.add("void", fr(Part([(-x, -y, -.036), (x, -y, -.036), (x, y, -.036), (-x, y, -.036)], [(0, 1, 2, 3)])))
    for i in range(5):
        k.add("hard", fr(rbox(.0014, 2 * y, .012, .0004, 1), -x + (i + .5) * 2 * x / 5, 0, -.0260))
    for i in range(m):
        k.add("hard", fr(rbox(2 * x - .001, .0024, .0170, .0010, 2).xf(rot((1, 0, 0), 14)), 0, -y + (i + .5) * 2 * y / m, -.0085))
    k.add("gloss", fr(rbox(.0150, .0060, .0080, .0018, 2), 0, -y + (m // 2 + .5) * 2 * y / m, -.0005))


# ------------------------------------------------------------------ round the driver
DIALS = {"speedo": (-.4965, .7900), "tach": (-.3705, .8165), "aux": (-.2455, .7900)}
OPEN = 0.0565  # radius of a dial's rim


def dial_frame(name):
    x, y = DIALS[name]
    n = PANEL.normal(on_panel([(x, y)]))[0] * A([.45, 1, 1])
    return Frame((x, y, face_z(x, y)), n)


def ringed(fr, r, n=48):
    """Outline of a circle on a frame, projected to x and y of the panel."""
    c = circle(r, n)
    return fr(Part(np.column_stack([c, np.zeros(n)]), [])).v[:, :2]


ROUND = [spot(-.0080, .1423), Frame((-.655, .767, face_z(-.655, .767)), PANEL.normal(on_panel([(-.655, .767)]))[0])]
KEY = Frame((-.2140, .6750, face_z(-.2140, .6750)), PANEL.normal(on_panel([(-.2140, .6750)]))[0])
RADIO = (-.0608, -.0920, .1222, .0080)
KEYS = {"keysA": (-.0885, .0630, .0177, .0890), "keysB": (-.0680, .0232, .0450, .0465)}


def eyeball(k, fr, r=0.0345):
    """Round outlet: a barrel with a ring and three spokes."""
    lat = lambda pr, n=64: fr(split(lathe(pr, n)))
    k.add("hard", lat([(r - .0030, -.030), (r - .0022, -.002), (r - .0010, .0010), (r + .0010, .0018), (r + .0022, .0010), (r + .0026, -.003)]))
    k.add("void", lat([(0, -.030), (r - .003, -.030)], 40))
    for i in range(7):
        x = (i - 3) * .0088
        k.add("hard", fr(rbox(.0012, 2 * math.sqrt(max(0, (r - .003) ** 2 - x * x)), .010, .0004, 1), x, 0, -.0235))
    k.add("hard", lat([(r * .60, -.012), (r * .60, -.0030), (r * .64, -.0030), (r * .64, -.012)]))
    for a in (90, 210, 330):
        k.add("hard", fr(split(sweep([(0, 0, 0), (r * .5, 0, -.0004), (r - .0032, 0, -.0030)], rrect(.0062, .0072, .0018, 2), (0, 0, 1)), 40).xf(rot((0, 0, 1), a)), dz=-.0040))
    k.add("hard", lat([(0, .0022), (.0052, .0022), (.0066, .0012), (.0072, -.006)], 28))
    k.add("piping", fr(split(lathe([(.0024, .0025), (.0032, .0025)], 20))))


def turner(k, fr, name, r=0.0245):
    """Printed ring with a knob in the middle."""
    d = panel(FLAT, circle(r - .0006, 48), gap=0, r=0, depth=0, da=1, db=1)
    k.add("decal2", fr(art_uv(name, d, 2 * r, 2 * r, -r, -r), dz=.0014))
    k.add("hard", fr(split(lathe([(r - .0010, .0010), (r - .0004, .0021), (r + .0006, .0021), (r + .0015, -.0010)], 56))))
    k.add("hard", fr(split(lathe([(0, .0150), (.0080, .0150), (.0094, .0140), (.0100, .0120), (.0108, .0010), (.0125, 0)], 40))))
    k.add("piping", fr(rbox(.0010, .0060, .0005, 0, 1), 0, .0052, .0152))


def cap(k, fr, name, x0, y0, x1, y1, px, d=0.0045, mat="gloss"):
    """Raised key whose legend is cut from a print; px is its place there."""
    k.add(mat, fr(rbox(x1 - x0 - .0008, y1 - y0 - .0006, .010, .0012, 2), (x0 + x1) / 2, (y0 + y1) / 2, d - .0050))
    e = .0009
    p = art(name, x0 + e, y0 + e, x1 - e, y1 - e, d + .0003)
    X, Y, W_, H_ = ATLAS[name]
    s = ATLAS["size"]
    u0, v0, u1, v1 = px
    p.uv = A([((X + u0) / s, 1 - (Y + v1) / s), ((X + u1) / s, 1 - (Y + v1) / s), ((X + u1) / s, 1 - (Y + v0) / s), ((X + u0) / s, 1 - (Y + v0) / s)])
    k.add("decal2", fr(p))


def cockpit(k):
    """Finish panel round the driver with everything that sits in it."""
    e = EDGE[:, :2]
    lo = int(np.argmin(np.linalg.norm(EDGE - A([.1195, .5550, -.183]), axis=1)))
    hi = int(np.argmin(np.linalg.norm(EDGE - A([-.0080, .8290, -.334]), axis=1)))
    lo2 = int(np.argmin(np.linalg.norm(EDGE - A([-.688, .8260, -.347]), axis=1)))
    top = [(-.036, .8440), (-.100, .8680), (-.200, .8850), (-.310, .8920), (-.410, .8920), (-.510, .8860), (-.595, .8690), (-.655, .8450)]
    foot = roundpoly([(-.712, .6240, .004), (-.607, .6120, .05), (-.480, .6020, .2), (-.350, .5980, .2), (-.243, .6040, .05), (-.196, .6010, .04), (-.151, .5640, .03), (-.130, .5280, .02), (-.121, .4990)], closed=False, step=0.008)
    loop = np.vstack([e[lo:hi:2], top, e[lo2:-2:2], foot, [(-.121 + .0120 * i, .4990 + .00215 * i) for i in range(1, 20)]])
    loop = tidy_loop(loop)
    holes = [ringed(dial_frame(n), OPEN - .0005) for n in DIALS] + [ringed(f, .0350) for f in ROUND]
    u0, v0, u1, v1 = RADIO
    rc = lambda a, b, c, d, r=.002: STACK(Part(np.column_stack([rect(a, b, c, d, r, .008), np.zeros(len(rect(a, b, c, d, r, .008)))]), [])).v[:, :2]
    holes += [rc(u0, v0, u1, v1), ringed(KEY, .0290), ringed(spot(-.1032, .0237), .0205)]
    holes += [rc(a - .0012, b - .0012, c + .0012, d + .0012, .003) for a, b, c, d in KEYS.values()]
    k.add("hard", panel(PANEL, on_panel(loop), [on_panel(h) for h in holes], gap=0.0008, hole_gap=0, r=0.0014, depth=0.014, da=0.014, db=0.16))
    # solid sides of the centre stack below it
    side = [(-.0700, -.1700, .01), (.1300, -.1700, .01), (.1300, -.0300, .01), (-.1250, -.0300, .03), (-.1000, -.0850, .03)]
    k.add("hard", STACK(slab(roundpoly(side, step=0.01), .002, .260, da=0.05), dz=-.0120))
    # ---- dials
    for n in DIALS:
        fr = dial_frame(n)
        k.add("hard", fr(split(lathe([(.0500, -.0190), (.0518, -.0090), (.0538, .0010), (.0552, .0040), (.0570, .0046), (.0584, .0036), (.0590, .0005), (.0590, -.004)], 96), 50)))
        face = panel(FLAT, circle(.0506, 72), gap=0, r=0, depth=0, da=1, db=1)
        k.add("decal2", fr(art_uv(n, face, .1034, .1034, -.0517, -.0517), dz=-.0186))
        k.add("lens", fr(panel(FLAT, circle(.0532, 48), gap=0, r=0, depth=0, da=1, db=1), dz=-.0030))
    for x, d in ((-.4375, 0), (-.3035, 1)):  # turn signals between them
        fr = facing(x, .8440)
        X, Y, W_, H_ = ATLAS["arrows"]
        p = art("arrows", -.0090, -.0085, .0090, .0085, .0004)
        p.uv[:, 0] = [(X + (d * 100 + c) / 1.0) / ATLAS["size"] for c in (2, 98, 98, 2)]
        k.add("decal2", fr(p))
    # ---- outlets, clock, heater
    for fr in ROUND:
        eyeball(k, fr)
    d = panel(FLAT, circle(.0255, 48), gap=0, r=0, depth=0, da=1, db=1)
    fr = spot(-.0883, .1507)
    k.add("decal2", fr(art_uv("clock", d, .0522, .0522, -.0261, -.0261), dz=.0010))
    k.add("hard", fr(split(lathe([(.0252, .0006), (.0255, .0016), (.0262, .0014), (.0266, 0)], 56))))
    turner(k, spot(.0530, .0934), "temp")
    turner(k, spot(.0816, .0438), "fan")
    for name, cuts in (("keysA", ((0, 168), (172, 390), (394, 604), (608, 760))), ("keysB", tuple((i * 86.6 + 1, i * 86.6 + 86) for i in range(6)))):
        a, b, c, t = KEYS[name]
        w, h = ATLAS[name][2:]
        rows = (48, h) if name == "keysA" else (0, h)
        ys = b, t - .0062
        k.add("void", STACK(slab(rect(a - .002, b - .002, c + .002, t + .002, .003), 0, 0, da=0.05), dz=-.0030))
        k.add("gloss", STACK(slab(rect(a, t - .0052, c, t, .001), .0006, .006, da=0.05), dz=.0004))
        for i, (p, q) in enumerate(cuts):
            x0, x1 = a + (c - a) * p / w, a + (c - a) * q / w
            cap(k, STACK, name, x0, ys[0], x1, ys[1], (p, rows[0], q, rows[1]))
            on = i in ((1, 2) if name == "keysA" else (1,))
            k.add("clearlens" if on else "hard", STACK(rbox(.0058, .0016, .0010, .0003, 1), (x0 + x1) / 2, t - .0026, .0008))
    for i in range(3):  # sensor grille
        k.add("void", STACK(slab(rect(-.1370, .0655 + i * .0050, -.1185, .0680 + i * .0050, .0008), 0, 0, da=0.05), dz=.0006))
    # lighter
    fr = spot(-.1032, .0237)
    k.add("hard", fr(split(lathe([(.0115, -.0120), (.0150, -.0040), (.0195, .0012), (.0212, .0012), (.0220, -.0010)], 48))))
    k.add("chrome", fr(split(lathe([(.0098, -.0040), (.0103, -.0030), (.0112, -.0032), (.0116, -.0120)], 40))))
    k.add("gloss", fr(split(lathe([(0, .0052), (.0076, .0052), (.0090, .0042), (.0096, .0020), (.0098, -.0120)], 40))))
    # stereo and the two blanks under it
    k.add("void", STACK(slab(rect(u0 - .002, v0 - .002, u1 + .002, v1 + .002, .002), 0, 0, da=0.05), dz=-.0110))
    k.add("gloss", STACK(slab(rect(u0 + .0012, v0 + .0012, u1 - .0012, v1 - .0012, .0025), .0014, .012, da=0.05), dz=.0018))
    k.add("decal2", STACK(art("radio", u0 + .0026, v0 + .0026, u1 - .0026, v1 - .0026, .0022)))
    for px, py, r in ((140, 162, .0105), (140, 388, .0085)):
        x, y = u0 + .0026 + px / 1080 * .1778, v1 - .0026 - py / 590 * .0948
        k.add("hard", STACK(split(lathe([(0, .0130), (r * .8, .0130), (r * .93, .0120), (r, .0100), (r * 1.04, .0010), (r * 1.2, 0)], 40)), x, y, .0020))
        k.add("piping", STACK(rbox(.0009, r * .55, .0005, 0, 1), x, y + r * .5, .0152))
    for a, c in ((.0285, .1255), (-.0285, .0145)):
        k.add("void", STACK(slab(rect(a - .0010, -.1270, c + .0010, -.1055, .003), 0, 0, da=0.05), dz=.0006))
        k.add("gloss", STACK(slab(rect(a, -.1260, c, -.1065, .003), .0014, .006, da=0.05), dz=.0018))
    # ---- ignition, and the controls by the door
    k.add("hard", KEY(split(lathe([(.0130, -.0160), (.0160, -.0100), (.0250, -.0010), (.0282, .0016), (.0300, .0012), (.0310, -.0020)], 56), 50)))
    k.add("hard", KEY(split(lathe([(.0112, -.0100), (.0122, -.0092), (.0132, -.0110), (.0136, -.0180)], 40))))
    k.add("steel", KEY(split(lathe([(0, -.0088), (.0095, -.0088), (.0112, -.0104)], 36))))
    k.add("chrome", KEY(rbox(.0022, .0085, .020, .0005, 1), 0, 0, .0010))
    k.add("rubber", KEY(rbox(.0062, .0250, .0270, .0026, 3), 0, 0, .0220))
    fr = facing(-.586, .7510)
    k.add("gloss", fr(split(lathe([(0, .0100), (.0072, .0100), (.0086, .0088), (.0092, .0010), (.0112, .0006), (.0116, -.001)], 36))))
    fr = facing(-.6460, .7110)
    k.add("void", fr(slab(rect(-.0165, -.0098, .0165, .0098, .003), 0, 0, da=0.05), dz=.0006))
    cap(k, fr, "switches", -.0155, -.0088, .0155, .0088, (164, 8, 316, 118), .0035, "hard")
    fr = facing(-.7000, .7060)
    d = panel(FLAT, circle(.0190, 40), gap=0, r=0, depth=0, da=1, db=1)
    k.add("decal2", fr(art_uv("mirrors", d, .0400, .0400, -.0200, -.0200), dz=.0016))
    k.add("hard", fr(split(lathe([(.0186, .0010), (.0192, .0024), (.0204, .0020), (.0208, 0)], 48))), fr(rbox(.0100, .0080, .0060, .0016, 2), 0, 0, .0030))
    visor(k)
    pods(k)


def tidy_loop(p, tol=0.003):
    p = A(p, float)
    g = Polygon(p).buffer(0)
    g = max(getattr(g, "geoms", [g]), key=lambda q: q.area)
    return A(shapely.segmentize(g.simplify(0.0002).exterior, 0.008).coords)[:-1]


def visor(k):
    """Plain lip under the padded hood that shades the dials."""
    f, o, _ = rail_frame()
    m = np.arange(len(EDGE))[(EDGE[:, 1] > .8300)]
    a, b = m[0], m[-1] + 1
    E, f, o = EDGE[a:b], f[a:b], o[a:b]
    u = np.linspace(0, 1, len(E))
    end = np.minimum(u, 1 - u)
    deep = E - A([0, 1, 0]) * (.030 * smoothstep(0, .12, end) + .004)[:, None]
    deep[:, 2] = face_z(deep[:, 0], deep[:, 1]) - .002
    rows = [E + o * .003 - f * .016, E - o * .0004 - f * .0040, E - o * .0055 - f * .0004, E - o * .0125 - f * .0030, E - o * .0165 - f * .0140, .5 * (E - o * .021 - f * .02) + .5 * deep, deep]
    V = Loft(u, [lambda q, g=g: tuple(np.interp(q, u, g[:, c]) for c in range(3)) for g in rows], [0, .002, .003, .003, .004, .01, 0], sub=8).orient((0.5, 2.5), (0, 0, 1))
    k.add("hard", skin(V, 150, 40))


def pods(k):
    """Shelves in the upper corners: telltales and mileage on one side, warning lamps on the other."""
    left = Frame((-.685, .639, -.288), (.344, .337, .877))
    for fr, s in ((STACK, 1), (left, -1)):
        lip = (EDGE - fr.o) @ fr.M
        keep = (lip[:, 1] > .150)
        lid = Polygon(np.vstack([lip[keep][:, :2], [(-.30 * s, .10), (.02 * s, .10)]])).buffer(0)
        shape = Polygon(A([(.050, .1880), (-.1500, .1880), (-.1720, .1960), (-.1960, .2180), (-.2150, .2480), (-.2300, .3200), (.050, .3200)]) * A([s, 1])).buffer(-.010).buffer(.010)
        g = shape.intersection(lid.buffer(-.0065))
        g = max(getattr(g, "geoms", [g]), key=lambda q: q.area).buffer(-.0120).buffer(.0120)
        out = A(shapely.segmentize(g.exterior, .006).coords)[:-1]
        P = Plane((0, 0, .0370), (1, 0, 0), (0, 1, -.32 / 1.0))  # leans back towards the top
        P.o = A([0, 0, .0370 + .32 * .190])
        sg = lambda pts: roundpoly([(x * s, y * 1.05, *r) for x, y, *r in pts], step=.005)
        ab = lambda q: A(q) * A([1, 1.05])
        strip = [(-.0560, .1945, .004), (-.1520, .1945, .008), (-.1600, .2060, .005), (-.0560, .2060, .003)]
        window = [(-.0880, .2160, .003), (-.1690, .2160, .006), (-.1760, .2300, .005), (-.0960, .2300, .006)]
        button = [(.0020, .1945, .004), (-.0460, .1945, .003), (-.0460, .2090, .003), (-.0180, .2090, .010)]
        cuts = [sg(strip), sg(window)] + ([sg(button)] if s > 0 else [])
        k.add("hard", fr(panel(P, ab(out), cuts, gap=0, hole_gap=0, r=.0055, depth=.060, hole_r=.0012, hole_depth=.008, da=.02, db=.02, segs=4)))
        back = lambda pts, d: panel(P, sg(pts), gap=-.001, r=0, depth=0, off=-d, da=1, db=1)
        lay = lambda name, x0, x1, y0, y1, d: (lambda p: Part(P.ev(p.v[:, :2]) - P.n * d, p.f, np.tile(P.n, (4, 1)), p.uv))(art(name, x0, y0 * 1.05, x1, y1 * 1.05, 0))
        k.add("gloss", fr(back(strip, .0030)), fr(back(window, .0060)))
        if s > 0:
            k.add("decal2", fr(lay("telltales", -.1500, -.0620, .1953, .2054, .0026)), fr(lay("odometer", -.1660, -.1000, .2168, .2292, .0056)))
            k.add("gloss", fr(panel(P, sg(button), gap=.0012, r=.0020, depth=.006, off=.0012, da=.02, db=.02)))
            q = lay("switches", -.0390, -.0230, .1965, .2070, -.0014)
            X, Y, *_ = ATLAS["switches"]
            z = ATLAS["size"]
            q.uv = A([((X + 14) / z, 1 - (Y + 124) / z), ((X + 146) / z, 1 - (Y + 124) / z), ((X + 146) / z, 1 - (Y + 22) / z), ((X + 14) / z, 1 - (Y + 22) / z)])
            k.add("decal2", fr(q))


def knee_panel(k):
    """Cover under the panel that hides the column's foot."""
    x = np.linspace(-0.742, -0.112, 70)
    bow = lambda a: np.interp(a, [-.742, -.60, -.35, -.24, -.17, -.112], [.632, .612, .598, .600, .585, .500])
    lo = lambda dy, z, w: (lambda a: (a, w * (bow(a) + dy) + (1 - w) * (.500 + dy), np.minimum(face_z(a, w * bow(a) + (1 - w) * .5) + z, z - .30)))
    K = Loft(x, [lo(.012, -.030, 1), lo(-.004, -.012, 1), lo(-.022, -.016, 1), lo(-.045, -.060, .8), lo(-.030, -.120, .2), lo(-.045, -.260, 0)], [.002, .006, .012, .02, .02, .01], sub=10).orient((-.4, 2), (0, 0, 1))
    k.add("hard", skin(K, 60, 40))


# ------------------------------------------------------------------ console
def console(k):
    e = EDGE[EDGE[:, 2] > -.190]
    line = [(p[0] - .0006, p[2]) for p in e[::2] if p[2] < .135]
    outline = [(-.012, .172)] + [(.030, .172), (.058, .163), (.072, .148)] + line + [(.119, -.176), (-.121, -.262), (-.096, -.170), (-.062, -.080), (-.043, -.010), (-.030, .070)]
    loc = lambda x, z: ((A([x, .512 + .19 * (x - .02) - .05 * (z - .05), z]) - CONSOLE.o) @ CONSOLE.M)[:2]
    q = Polygon([loc(*p) for p in outline]).buffer(0).buffer(-.006).buffer(.006)
    t = np.linspace(0, 2 * math.pi, 80, endpoint=False)
    c0, turn = A([.0080, .1040]), math.radians(40)
    oval = lambda a, b, dx=0, dy=0: c0 + A([dx, dy]) + np.stack([a * np.cos(t) * math.cos(turn) - b * np.sin(t) * math.sin(turn), a * np.cos(t) * math.sin(turn) + b * np.sin(t) * math.cos(turn)], -1)
    ash = rect(-.0240, -.0820, .0480, -.0180, .007, .006)
    loop = A(shapely.segmentize(q.exterior, .008).coords)[:-1]
    k.add("hard", CONSOLE(slab(loop, .0016, .016, [oval(.0960, .0680), ash], da=0.03)))
    # shift boot in its oval ring
    ring = lambda a, b, z: np.column_stack([oval(a, b), np.full(80, z)])
    sec = [ring(.0920, .0640, -.012), ring(.0925, .0645, .0020), ring(.0945, .0665, .0052), ring(.0975, .0695, .0048), ring(.0990, .0710, .0008), ring(.0990, .0710, -.004)]
    k.add("gloss", CONSOLE(split(Part(np.vstack(sec), [(i * 80 + j, i * 80 + (j + 1) % 80, (i + 1) * 80 + (j + 1) % 80, (i + 1) * 80 + j) for i in range(5) for j in range(80)]), 50)))
    lever = A([.0110, .0960])
    prof = path3([(1.0, -.012), (.95, -.0165), (.84, -.0150), (.74, -.0050), (.69, .0075), (.62, .0125), (.52, .0100), (.47, .0125), (.44, .0215), (.385, .0290), (.30, .0305), (.25, .0315), (.235, .0360), (.225, .0420)], .006, .014)[0]
    h = np.linspace(0, 1, len(prof))
    rows = []
    for (g, y), q in zip(prof, h):
        a, b = .0905 * g + .0020 * (1 - g), .0625 * g + .0060 * (1 - g)
        soft = math.sin(math.pi * q) ** .8
        crease = 1 + soft * (.070 * np.sin(2 * t + 1.1 + 2.5 * q) + .034 * np.sin(5 * t - 6 * q) + .034 * (1 - 2 * np.abs(np.sin(2 * t + 5 * q)) ** .7))
        lift = soft * (.0060 * np.sin(t - .6) + .0026 * np.sin(3 * t + 9 * q))
        away = smoothstep(1.0, .55, g)
        rows.append(np.column_stack([(oval(a, b) - c0) * crease[:, None] + c0 * (1 - away) + lever * away, y + lift]))
    m = len(rows)
    k.add("leather", CONSOLE(split(Part(np.vstack(rows), [(i * 80 + j, i * 80 + (j + 1) % 80, (i + 1) * 80 + (j + 1) % 80, (i + 1) * 80 + j) for i in range(m - 1) for j in range(80)]), 80)))
    lean = Frame(CONSOLE.at(*lever, .0300), (0.02, 1.0, 0.10), (0, 0, -1))
    k.add("gloss", lean(split(lathe([(.0185, -.002), (.0212, .0010), (.0216, .0060), (.0206, .0085), (.0200, .0092), (.0204, .0105), (.0202, .0140), (.0188, .0155)], 40), 40)))
    kn = [(0, .0690), (.0090, .0687), (.0165, .0668), (.0216, .0626), (.0241, .0560), (.0243, .0500), (.0229, .0420), (.0200, .0340), (.0180, .0270), (.0174, .0190), (.0178, .0145), (.0120, .0140)]
    k.add("rimleather", lean(split(lathe(kn, 48), 50)))
    disc = panel(FLAT, circle(.0125, 36), gap=0, r=0, depth=0, da=1, db=1)
    k.add("decal2", lean(art_uv("shift", disc, .0262, .0262, -.0131, -.0131), dz=.0695))
    # ashtray lid with its thumb notch
    k.add("void", CONSOLE(slab(rect(-.0250, -.0830, .0490, -.0170, .007), 0, 0, da=0.05), dz=-.006))
    k.add("hard", CONSOLE(slab(rect(-.0225, -.0805, .0465, -.0195, .006), .0018, .008, da=0.05), dz=.0012))
    k.add("void", CONSOLE(slab(rect(.0010, -.0265, .0230, -.0225, .0015), 0, 0, da=0.05), dz=.0016))
    # body of the console, the tray beside it and the hand brake on the driver's side
    k.add("hard", body([(-.330, .250, 0), (-.330, .470, .02), (-.262, .478, .01), (.262, .478, .012), (.262, .250, 0)], -.098, .140, .010))
    hb = smoothline3([(-.0830, .6060, -.118), (-.0795, .5830, -.076), (-.0755, .5600, -.034), (-.0710, .5310, .024), (-.0665, .4990, .092), (-.0640, .4700, .165)], 40)
    u = np.linspace(0, 1, 40)
    k.add("rimleather", split(sweep(hb[:18], rrect(.0270, .0300, .0120, 6), (0, 1, 0), scale=np.interp(u[:18], [0, .03, .08, .40, .44], [.72, .90, 1.0, 1.02, .97])), 45))
    k.add("hard", split(sweep(hb[17:], rrect(.0280, .0320, .0110, 6), (0, 1, 0), scale=np.interp(u[17:], [.42, .46, 1], [.94, 1.0, 1.18])), 45))
    k.add("gloss", Frame(hb[0], hb[0] - hb[1])(split(lathe([(0, .0170), (.0052, .0165), (.0064, .0150), (.0066, 0), (.0100, -.001)], 24))))
    k.add("hard", body([(.030, .470, .01), (.075, .492, .02), (.215, .505, .015), (.240, .470, .01)], -.088, -.043, .008))
    # armrest box
    x0, x1 = -.0450, .1420
    k.add("hard", body([(.236, .250, 0), (.236, .505, .010), (.244, .524, .006), (.600, .524, .006), (.606, .250, 0)], x0, x1, .007))
    k.add("leather", rbox(x1 - x0 + .003, .040, .372, .016, 6).move((x0 + x1) / 2, .5420, .4220))
    fr = Frame((-.0180, .5630, .2830), (0, 1, .02), (0, 0, -1))
    k.add("hard", fr(slab(rect(-.0190, -.0270, .0190, .0270, .005), .0018, .005, [rect(-.0140, -.0215, .0140, .0215, .003)], da=0.05), dz=.0022))
    k.add("void", fr(slab(rect(-.0150, -.0225, .0150, .0225, .003), 0, 0, da=0.05), dz=.0004))
    k.add("gloss", fr(rbox(.0250, .0360, .0070, .0020, 3).xf(rot((1, 0, 0), 5)), 0, .002, .0010))


# ------------------------------------------------------------------ steering
def column(k):
    fr = Frame(WHEEL, AXIS)
    path = [(0, -.002, -.044), (0, -.002, -.10), (0, .000, -.17), (0, .002, -.29)]
    k.add("hard", fr(split(sweep(path, rrect(.112, .092, .026, 6), (0, 1, 0), scale=[.86, 1.0, 1.04, 1.04]), 40)))
    k.add("void", fr(rbox(.1155, .0010, .20, 0, 1), 0, -.004, -.150))
    for s in (-1, 1):  # lights on the left, wipers on the right
        a, b = A([.046 * s, .012, -.076]), A([.172 * s, .034, -.058])
        d = b - a
        p = np.stack([a + d * t for t in np.linspace(0, 1, 26)])
        u = np.linspace(0, 1, 26)
        w = np.interp(u, [0, .30, .48, .56, .96, 1], [.50, .46, .78, 1.0, 1.0, .80])
        k.add("gloss", fr(split(sweep(p, rrect(.0230, .0150, .0060, 5), (0, .3, 1), scale=w), 40)))
        c = Frame(a + d * .86, (0, .10, 1), (0, 1, 0))
        k.add("piping", *[fr(c(rbox(.0060, .0007, .0004, 0, 1), dx=0, dy=q, dz=.0080)) for q in (-.004, 0, .004)])
        k.add("rubber", fr(rbox(.014, .034, .030, .005), .053 * s, .010, -.076))
    # tilt lever
    k.add("gloss", fr(split(sweep([(-.050, -.030, -.082), (-.080, -.034, -.076), (-.112, -.036, -.070)], rrect(.0140, .0070, .0025, 3), (0, 0, 1)), 40)))


def steering_wheel():
    """Leather rim and four-armed cushion of the airbag cars."""
    k = Kit("steering")
    n, R, tube_r = 128, 0.1755, 0.0145
    t = np.arange(n) * 2 * math.pi / n
    ring = np.stack([R * np.cos(t), R * np.sin(t), 0 * t], -1)
    grip = np.zeros(n)
    for a in (9, 171):
        d = np.abs((np.degrees(t) - a + 180) % 360 - 180)
        grip += np.exp(-((d / 22) ** 4)) * 0.10
    k.add("rimleather", split(sweep(ring, circle(tube_r, 18, tube_r * 1.08), np.tile([0, 0, 1.0], (n, 1)), closed=True, scale=1 + grip), 60))
    a = np.linspace(0, 2 * math.pi, 900)
    d = np.stack([np.cos(a), np.sin(a), 0 * a], -1)
    stitches(k, d * (R - .0132) + A([0, 0, .0078]), -d * .82 + A([0, 0, .55]), .0062, .0042, .0008)
    m = 26
    q = np.linspace(0, 1, m)
    for s in (1, -1):
        up = smoothline3([(.074 * s, .016, .014), (.106 * s, .020, .008), (.140 * s, .023, .001), (.170 * s, .025, -.001)], m)
        k.add("hard", split(sweep(up, rrect(.0400, .0200, .008, 5)[::-1], np.tile([0, 0, 1.0], (m, 1)), scale=np.interp(q, [0, .40, .8, 1], [1.45, .96, .92, 1.05])), 40))
        dn = smoothline3([(.046 * s, -.070, .012), (.064 * s, -.094, .007), (.082 * s, -.117, .001), (.100 * s, -.139, -.001)], m)
        k.add("hard", split(sweep(dn, rrect(.0480, .0180, .008, 5)[::-1], np.tile([0, 0, 1.0], (m, 1)), scale=np.interp(q, [0, .45, .8, 1], [1.35, .98, .92, 1.0])), 40))
        for path, i, w in ((up, 14, .0405), (dn, 15, .0480)):  # joints between the padded and the bare part of each arm
            c, e = path[i], path[i + 1] - path[i - 1]
            k.add("void", Frame(c, (0, 0, 1), np.cross((0, 0, 1), e))(rbox(.0012, w * .99, .0215, 0, 1)))
    # cushion with the parting line across it
    top = 0.0440
    S = Plane((0, 0, top), (1, 0, 0), (0, 1, 0))
    crown = lambda ab: .0085 * (1 - (ab[:, 0] / .1) ** 2) - .0085 * (np.clip(ab[:, 1] + .015, -1, 1) / .08) ** 2 - .0022 * np.exp(-((ab[:, 1] + .004 + .05 * np.clip(np.abs(ab[:, 0]) - .03, 0, 1)) / .0013) ** 2) * (np.abs(ab[:, 0]) > .0305)
    pad = roundpoly([(-.084, .058, .022), (0, .0615, .3), (.084, .058, .022), (.104, .020, .040), (.099, -.040, .050), (.070, -.104, .030), (0, -.1075, .3), (-.070, -.104, .030), (-.099, -.040, .050), (-.104, .020, .040)], step=.006)
    rails = [np.column_stack([np.linspace(s * .031, s * .098, 60), -.004 - .05 * (np.linspace(.031, .098, 60) - .03) + e]) for s in (-1, 1) for e in (-.0030, -.0013, 0, .0013, .0030)]
    k.add("dash", panel(S, pad, gap=0, r=.016, depth=.054, da=.010, db=.010, segs=8, offset=crown, rails=rails))
    # maker's emblem in its oval well
    c = A([0, -.0045])
    lay = lambda o: o + c
    k.add("hard", panel(S, lay(np.stack([.0305 * np.cos(t), .0215 * np.sin(t)], -1)), gap=0, r=.0010, depth=.003, off=.0010, da=.008, db=.008, offset=crown))
    for o, hs in emblem(.0540, .0365):
        k.add("dash", panel(S, lay(o), [lay(h) for h in hs], gap=0, hole_gap=0, r=.0006, depth=.0020, off=.0030, da=.02, db=.02, segs=2, offset=crown))
    for text, y in (("SRS", -.0600), ("AIRBAG", -.0680)):
        w = lettering(text, .0062, .0007, spacing=1.15)
        w.v = w.v + np.column_stack([0 * w.v[:, 0], 0 * w.v[:, 0] + y, top + .0002 + crown(w.v[:, :2] + A([0, y]))])
        k.add("insert", w)
    k.add("hard", split(lathe([(.052, .010), (.060, 0), (.060, -.044), (0, -.044)], 40)))
    return k


# ------------------------------------------------------------------ seats
def seat():
    """Front sport seat in black leather: deep bolsters and a headrest that caps the backrest."""
    k = Kit("seat")
    base = [(.300, .400), (.190, .412), (.010, .432), (-.130, .452), (-.188, .440), (-.206, .396), (-.200, .320)]
    b = cushion(base, [(0, .236), (.5, .262), (.82, .258), (1, .246)], [(0, 0.0), (.42, .0015), (.55, .008), (.60, .017), (.70, .048), (.79, .060), (.88, .044), (.95, -.008)], 2, .22, .84, A(BASE_REAR) + [0, .135, -.036],
                tuck=lambda s: 1 - .35 * smoothstep(.76, .95, s)).orient((.4, .5), (0, 1, 0))
    k.add("leather", grid_part(b))
    # backrest: a panel that narrows to an arch, bolsters round it, three seams across the small of the back
    path = smoothline([(.232, .415), (.268, .470), (.322, .590), (.386, .740), (.440, .870), (.488, .985), (.514, 1.050), (.536, 1.082), (.566, 1.090), (.592, 1.078), (.604, 1.050)], .016, .004)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    L, ns, nu = s[-1], 300, 151
    q = np.linspace(0, L, ns)
    P = np.stack([np.interp(q, s, path[:, i]) for i in (0, 1)], -1)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    N = np.stack([-T[:, 1], T[:, 0]], -1)
    if N[ns // 3, 0] > 0:
        N = -N
    half = smooth1([0, .12, .26, .38, .46, .51, .57, .63, .68, .72, .76, L], [.212, .250, .262, .247, .208, .176, .161, .160, .149, .126, .094, .064], .018, .004)(q)
    u = np.sin(np.linspace(-1, 1, nu) * math.pi / 2 * .94) / math.sin(math.pi / 2 * .94)
    X = half[:, None] * u
    Lq = np.broadcast_to(q[:, None], X.shape)
    centre = roundpoly([(-.128, .02, .02), (.128, .02, .02), (.141, .24, .3), (.121, .42, .3), (.098, .545, .085), (.045, .612, .06), (-.045, .612, .06), (-.098, .545, .085), (-.121, .42, .3), (-.141, .24, .3)], step=.006)
    ring = Polygon(centre)
    pts = shapely.points(X, Lq)
    dist = shapely.distance(ring.exterior, pts) * np.where(shapely.contains_xy(ring, X, Lq), 1, -1)
    edge = 1 - np.abs(u)  # 0 at the outer edge
    bolster = np.interp(q, [0, .10, .22, .42, .55, .64, L], [.30, .75, 1.0, .85, .45, .22, .12])[:, None]
    rise = smoothstep(0.004, -.055, dist) * .068 * bolster
    fall = np.interp(edge, [0, .015, .05, .12, .22, 1], [-.040, -.032, -.020, -.006, 0, 0]) * np.interp(q, [0, L * .8, L], [1, .8, .4])[:, None]
    seam = -.0065 * np.exp(-(dist / .0065) ** 2)
    inside = smoothstep(.004, .012, dist)
    for y in (.150, .235, .320):
        seam = seam - inside * .0055 * np.exp(-((Lq - y - .02 * (X / .13) ** 2) / .0048) ** 2)
    cap_ = .492 - .10 * np.abs(X)  # lower edge of the headrest cover, either side of the panel
    seam = seam - (1 - inside) * .0060 * np.exp(-((Lq - cap_) / .0045) ** 2) + (1 - inside) * .009 * smoothstep(cap_, cap_ + .025, Lq) * smoothstep(L, L - .10, Lq)
    seam = seam - (1 - inside) * .0035 * np.exp(-(X / .0030) ** 2) * smoothstep(.60, .62, Lq)
    h = rise + fall + seam
    G = np.stack([X, P[:, 1:] + N[:, 1:] * h, P[:, :1] + N[:, :1] * h], -1)
    rear = A([(0, .335, .405), (.066, .350, .450), (.197, .395, .560), (.360, .460, .715), (.501, .520, .850), (.626, .555, .960), (.696, .568, 1.010), (.735, .574, 1.030), (.766, .578, 1.038), (L, .585, 1.045)])
    back = Grid(wrapped(G, np.stack([PchipInterpolator(rear[:, 0], rear[:, i])(q) for i in (1, 2)], -1))).orient((.4, .5), (0, .4, -1))
    k.add("leather", grid_part(back))
    # moulded back shell and the seat's hardware
    sh = [(.285, .335, .03), (.350, .345, .03), (.425, .520, .05), (.535, .800, .06), (.594, .960, .03), (.614, 1.050, .032), (.580, 1.086, .032), (.518, .985, .03), (.420, .730, .05), (.300, .460, .03)]
    out = body(sh, -.196, .196, .014)
    taper = np.interp(out.v[:, 1], [.33, .72, .93, 1.01, 1.045, 1.07, 1.085], [1, 1, .80, .74, .66, .52, .36])
    out.v[:, 0] *= taper
    k.add("insert", Part(out.v, out.f))
    k.add("hard", body([(-.165, .350, .02), (.300, .335, .03), (.300, .290, .01), (-.165, .300, .01)], -.228, .228, .012))
    for x in (1, -1):
        k.add("hard", body([(-.120, .305, .02), (.290, .300, .02), (.345, .350, .02), (.335, .420, .03), (.285, .430, .03), (.215, .380, .05), (-.110, .355, .02)], .240 * x - .012, .240 * x + .012, .007))
        k.add("steel", rbox(.028, .022, .60, .004, 2).move(.190 * x, .285, .06))
        k.add("gloss", split(sweep([(.254 * x, .352, .110), (.256 * x, .366, .160), (.256 * x, .386, .215)], rrect(.012, .024, .005, 4), (0, 1, 0)), 40))
    return k


# ------------------------------------------------------------------ doors
_bx = lambda z: np.interp(z, [-.485, -.40, -.30, -.07, .30, .65, .80], [.789, .783, .775, .758, .749, .746, .745]) - .021
_by = lambda z: np.interp(z, [-.485, -.40, -.30, -.07, .30, .65, .80], [.8845, .888, .889, .890, .896, .907, .915]) - .004
ARM = PchipInterpolator([-.60, -.45, -.36, -.253, -.150, -.090, -.030, .030, .085, .125, .165, .220, .320, .64], [.770, .752, .735, .687, .616, .594, .600, .612, .616, .604, .586, .576, .574, .570])
SLOPE = lambda z: .056 * (1 - smoothstep(-.130, -.050, z)) + .010  # fall of the armrest's top towards the seat
PUSH = lambda z: np.interp(z, [-.60, -.42, -.30, -.20, .45, .60, .64], [.040, .075, .090, .093, .093, .070, .060])


def door_loft():
    z = np.linspace(-0.600, 0.628, 170)
    top = lambda dx, dy: (lambda q: (_bx(q) - dx, _by(q) + dy, q))
    mid = lambda x, y: (lambda q: (x + 0 * q, y + 0 * q, q))
    arm = lambda f, dy, s=1.0: (lambda q: (.742 - PUSH(q) * f, ARM(q) - SLOPE(q) * s + dy, q))
    rows = [top(-.004, -.004), top(.010, -.001), top(.026, -.006), top(.034, -.026), top(.032, -.060), top(.016, -.092), mid(.738, .772), lambda q: (.742 + 0 * q, np.maximum(.690, ARM(q) + .025), q), arm(0, .008, 0), arm(.05, .001, 0),
            arm(.90, .003, .95), arm(1.0, -.012), arm(1.0, -.052), arm(.93, -.080), arm(.55, -.105), arm(.10, -.120), lambda q: (.745 + 0 * q, .435 + 0 * q, q), mid(.750, .330), mid(.760, .300), mid(.785, .292)]
    sg = [.002, .006, .010, .014, .016, .018, .016, .010, .006, .005, .006, .007, .010, .012, .014, .012, .02, .015, .006, .003]
    return Loft(z, rows, sg, sub=10).orient((0, 3.5), (-1, 0, 0))


def doors(k):
    D = door_loft()
    part = lambda mat, b0, b1, n: k.add(mat, skin(D, 150, n, br=(b0, b1)), mirror=True)
    part("dash", 0, 7.5, 60)
    part("dash", 7.5, 15.4, 90)
    part("carpet", 15.4, 19, 26)
    F = lambda pts, br, step=0.010: D.find(roundpoly(pts, step=step), SY, br)
    # black sealing strip along the window
    z = np.linspace(-0.500, 0.620, 80)
    ab = D.find(np.stack([z, _bx(z) - .012], -1), (2, 0), (.4, 2))
    k.add("rubber", sweep(D.ev(ab) + D.normal(ab) * .0015, rrect(.012, .006, .002, 2), D.normal(ab)), mirror=True)
    # grey cloth insert between the roll and the armrest
    for s in (1, -1):
        flip = A([s, 1, 1])
        at = lambda p, br: (lambda c: (D.ev(c)[0] * flip, D.normal(c)[0] * flip))(D.find([p], SY, br))
        # speaker
        c, n = at((-.095, .690), (5.6, 8.4))
        fs = Frame(c - n * .001, n)
        k.add("hard", fs(split(lathe([(.0760, .0062), (.0800, .0085), (.0840, .0080), (.0875, .0040), (.0885, -.004)], 72), 50)))
        k.add("insert", fs(split(lathe([(0, .0092), (.030, .0088), (.055, .0078), (.0770, .0058)], 64))))
        # window switches on the sloping end of the armrest
        q = D.ev(D.find([(-.185, .690)], (2, 0), (9.2, 10.4)))[0] * flip
        m = D.normal(D.find([(-.185, .690)], (2, 0), (9.2, 10.4)))[0] * flip
        ft = Frame(q, m, (0, .55, -.83))
        k.add("hard", ft(slab(rect(-.0360, -.0740, .0360, .0760, .010), .0016, .005, da=0.05), dz=.0022))
        if s < 0:
            for i, (x, y, w, h) in enumerate(((-.0170, .0360, .0130, .0130), (.0130, .0360, .0150, .0190), (-.0130, -.0200, .0200, .0400), (.0130, -.0200, .0200, .0400))):
                k.add("void", ft(slab(rect(x - w / 2 - .0014, y - h / 2 - .0014, x + w / 2 + .0014, y + h / 2 + .0014, .003), 0, 0, da=0.05), dz=.0026))
                k.add("gloss", ft(rbox(w, h, .007, .0018, 3).xf(rot((1, 0, 0), 7 if i > 1 else 0)), x, y, .0030))
        else:
            k.add("void", ft(slab(rect(-.0140, -.0260, .0140, .0260, .004), 0, 0, da=0.05), dz=.0026))
            k.add("gloss", ft(rbox(.0210, .0440, .008, .0020, 3).xf(rot((1, 0, 0), 7)), 0, 0, .0030))
        # release handle in its dished recess
        c, n = at((.052, .5580), (11.05, 13.0))
        fh = Frame(c, (-s, 0.05, 0.0))
        loop = rect(-.0560, -.0330, .0560, .0330, .016)
        k.add("hard", fh(slab(loop, .0030, .012, [rect(-.0490, -.0265, .0490, .0265, .012)], da=0.04), dz=.0042))
        k.add("void", fh(slab(rect(-.0500, -.0275, .0500, .0275, .012), 0, 0, da=0.05), dz=.0016))
        k.add("gloss", fh(rbox(.0560, .0400, .0060, .0025, 3), -.010 * s, .001, .0040))
        k.add("redlens", fh(rbox(.0040, .0120, .0020, .0006, 1), .0300 * s, .002, .0044))
        k.add("chrome", fh(rbox(.0060, .0180, .0040, .0014, 2), .0380 * s, 0, .0048))
        # stitched seam along the armrest
        z = np.linspace(.150, .560, 240)
        e = D.find(np.stack([z, .742 - PUSH(z) * .70], -1), (2, 0), (9.2, 10.4))
        stitches(k, (D.ev(e) + D.normal(e) * .0004) * flip, D.normal(e) * flip, .0062, .0042, .0008)
        k.add("redlens", Frame(*[v for v in at((.560, .470), (15.2, 17))])(rbox(.050, .022, .006, .0015, 2), dz=.001))
    # map pocket
    pk = [(-.300, .430, .010), (.380, .430, .010), (.360, .315, .02), (-.280, .315, .02)]
    k.add("carpet", panel(D, F(pk, (15.4, 17.9)), off=.012, gap=0, r=.004, depth=.011, da=.04, db=.12), mirror=True)
    return D


def quarters(k):
    """Rear side trims, load floor and tail trim."""
    z = np.linspace(0.628, 2.030, 90)
    zz = [.628, .90, 1.00, 1.15, 1.38, 1.60, 1.90, 2.04]
    bx = smooth1(zz, [.726, .722, .716, .702, .672, .672, .668, .640], .03, .01)
    ly = smooth1(zz, [.902, .916, .928, .945, .945, .925, .890, .868], .03, .01)
    f = lambda d, e: (lambda q: (bx(q) - d, ly(q) - e, q))
    tail = lambda q: np.interp(q, [1.78, 2.03], [0, .072])  # the body narrows behind the wheel
    wide = lambda y, x: (lambda q: (x - tail(q), y + 0 * q, q))
    rows = [f(-.010, .002), f(0, 0), f(.024, .012), f(.030, .055), lambda q: (.5 * (bx(q) - .02) + .5 * .725, .79 + 0 * q, q), wide(.62, .732), wide(.30, .740)]
    Q = Loft(z, rows, [.004, .010, .016, .02, .02, .03, .01], sub=10).orient((1, 3), (-1, 0, 0))
    k.add("dash", skin(Q, 70, 34, br=(0, 4.0)), mirror=True)
    low = clear_arches(skin(Q, 140, 44, br=(4.0, 6)))
    low.f = [q for q in low.f if low.v[q[0], 1] > .66 or low.v[q[0], 2] < 1.28]  # nothing below the load floor
    k.add("insert", low, mirror=True)
    wheel_boxes(k, ARCH["R"][:, [2, 1]], 1.275, .318, .458)
    k.add("dash", rbox(.075, .045, .36, .014, 4).move(.702, .640, .985), mirror=True)
    zz, xx = np.meshgrid(np.linspace(1.24, 2.045, 30), np.linspace(-1, 1, 44), indexing="ij")
    xx = xx * np.interp(zz, [1.24, 1.78, 2.045], [.725, .722, .652])
    f = Grid(np.stack([xx, .715 + 0 * xx, zz], -1), b=np.linspace(0, 1, 44)).orient((.5, .5), (0, 1, 0))
    k.add("carpet", faced(skin(f, 30, 44)))
    k.add("carpet", split(Part([(-.52, .720, 1.262), (.52, .720, 1.262), (.52, .885, 1.292), (-.52, .885, 1.292)], [(0, 1, 2, 3)])))
    k.add("carpet", rbox(.20, .10, .58, .048, 5).move(.650, .750, 1.42), mirror=True)


# ------------------------------------------------------------------ roof
REAR_MIRROR = Frame((0.020, 1.1240, -0.1000), (-0.3160, -0.0450, 0.9477))


def lining(k, T, glass):
    half = (0, T.mid)
    grid2 = lambda pts: T.find(A(pts), (2, 0), half, (0, T.la * .8))
    loops = [glass["door"], glass["quarter"], T.other(glass["door"])[::-1], T.other(glass["quarter"])[::-1], glass["screen"], glass["hatch"]]
    a0, a1 = grid2([(-.560, .10)])[0, 0], grid2([(2.030, .10)])[0, 0]
    shell = box(a0, .010, a1, T.lb - .010)
    for c in loops:
        shell = shell.difference(Polygon(c).buffer(-.04).buffer(.04))
    shell = shell.difference(Polygon([(a0 - 1, .22), (grid2([(-.30, .3)])[0, 0], .30), (grid2([(-.30, .3)])[0, 0], T.lb - .30), (a0 - 1, T.lb - .22)]))
    side = grid2([(-.010, .30), (.030, .440), (.120, .500), (.300, .520), (.600, .510), (.780, .470), (.850, .380), (.870, .20)])
    line = np.vstack([side, T.other(side)[::-1]])
    roof = Polygon(line).buffer(-.02).buffer(.02)
    for p in lining_of(T, shell.intersection(roof), -.024):
        k.add("headliner", p)
    for p in lining_of(T, shell.difference(roof), -.022):
        k.add("pillar", p)

    # wall behind the load floor, up to the skin of the hatch
    tail_wall(k, .656, .710, lambda x: T.ev(T.find(np.column_stack([np.full(x.size, 2.028), np.abs(x).ravel()]), (2, 0), half))[:, 1].reshape(x.shape) - .016, 2.030, 2.026)

    def on(x, z, d=0.0):
        ab = grid2([(z, abs(x))])
        return (T.ev(ab)[0] + T.normal(ab)[0] * d) * A([1 if x >= 0 else -1, 1, 1])

    # sun visors, map lamp console and mirror
    for s in (1, -1):
        a, b = on(.310 * s, .030, -.036), on(.310 * s, .180, -.042)
        n = np.cross(b - a, (1.0, 0, 0))
        n = n if n[1] < 0 else -n
        fr = Frame((a + b) / 2, n, a - b)
        k.add("headliner", fr(rbox(.340, .148, .017, .0075, 4)))
        q = (a + (b - a) * .08)[1:]
        k.add("piping", tube([(.135 * s, *q), (.475 * s, *q)], .0045, 10))
    fr = Frame((.008, 1.1840, .0350), (0, -1, .30), (0, 0, -1))
    lamp = [(-.152, .078, .030), (.152, .078, .030), (.132, -.078, .020), (-.132, -.078, .020)]
    k.add("headliner", fr(panel(FLAT, roundpoly(lamp, step=.008), gap=0, r=.016, depth=.030, da=.03, db=.03, segs=5)))
    k.add("hard", fr(slab(rect(-.098, -.040, .098, .052, .010), .0015, .004, da=0.05), dz=.0016))
    k.add("clearlens", *[fr(slab(rect(x - .038, .006, x + .038, .044, .005), .0015, .003, da=0.05), dz=.0034) for x in (-.044, .044)])
    for x in (-.044, 0.0, .044):
        k.add("hard", fr(rbox(.022, .013, .007, .002, 2), x, -.018, .0030))
    m = REAR_MIRROR
    k.add("gloss", split(sweep(smoothline3([(.0140, 1.1880, -.020), (.0145, 1.1740, -.062), (.0165, 1.1560, -.104), m.at(.004, .010, -.028)], 14), rrect(.0480, .0140, .0060, 4), (0, 1, 0), scale=np.linspace(1.05, .62, 14)), 40))
    rear_mirror(k, m, 1.22)
    # belts hang from the pillars behind the doors
    for s in (1, -1):
        c = on(.575 * s, .690, -.040)
        pts = smoothline3([c, (.655 * s, .960, .700), (.705 * s, .72, .690), (.708 * s, .36, .670)], 30)
        k.add("belt", split(sweep(pts, rrect(.0018, .046, .0006, 1), np.tile([0, .05, 1.0], (30, 1))), 60))
        k.add("hard", rbox(.022, .060, .062, .008, 3).move(*(c + A([.006 * s, .008, 0]))))
        x = .1600 if s > 0 else -.1180
        k.add("hard", rbox(.024, .062, .030, .006, 3).move(x, .455, .230))
        k.add("redlens", rbox(.014, .004, .020, .001, 1).move(x, .487, .230))


def lining_of(T, poly, off):
    """Trim on the inside of the shell, facing the occupants."""
    out = []
    for g in getattr(poly, "geoms", [poly]):
        if g.geom_type != "Polygon" or g.area < 4e-4:
            continue
        lp = lambda c: A(shapely.segmentize(c, .016).coords)[:-1]
        p = panel(T, lp(g.exterior), [lp(h) for h in g.interiors], gap=0, r=0, depth=0, off=off, da=.030, db=.030)
        out.append(Part(p.v, [q[::-1] for q in p.f], -p.n))
        out[-1].sided = True
    return out


def assemble(k, C, glass):
    """Fixed cabin parts go into k; returns the moving kits with their frames."""
    dashboard(k)
    cockpit(k)
    knee_panel(k)
    console(k)
    column(k)
    doors(k)
    quarters(k)
    floor(k, 0.752, clear_arches, 0.80)
    rear_seat(k, 5, 4, rests=False)
    lining(k, C, glass)
    s = seat()
    for x in (-SEAT, SEAT):
        for m, ps in s.parts.items():
            for p in ps:
                k.add(m, p.move(x))
    hub = lambda n: (lambda fr: Frame(fr.at(0, 0, -.0150), fr.M[:, 2], fr.M[:, 1]).matrix())(dial_frame(n))
    return {
        "steering": (steering_wheel(), Frame(WHEEL, AXIS).matrix()),
        "tach": (needle(.0425, .0130), hub("tach")),
        "speedo": (needle(.0425, .0130), hub("speedo")),
    }
