"""The MK3 with its hood, doors, hatch, lamps and fuel door hung on hinges, for the garage.
Laid out like garage.py, whose helpers it shares; the engine bay is in mk3_bay.py."""
import numpy as np
import shapely
from shapely.geometry import Polygon
from lib import *
from surfaces import smoothstep
import exterior as E
import garage as G
import garage_parts as parts
import tuning
import interior as shared
import mk3_bay as bay
import mk3_exterior as X
import mk3_interior as I
from bay import bolt, strip, turned
from exterior import SY, TOPV, flip_b, line

HINGES = {
    "hood": ((0, 0.905, -0.640), (1, 0, 0), 50),
    "doorL": ((-0.785, 0.60, -0.640), (0, 1, 0), -62),
    "doorR": ((0.785, 0.60, -0.640), (0, 1, 0), 62),
    "hatch": ((0, 1.236, 0.868), (1, 0, 0), -50),
    "lampL": ((-0.547, 0.716, -1.842), (1, 0, 0), G.LAMP),
    "lampR": ((0.547, 0.716, -1.842), (1, 0, 0), G.LAMP),
    "fan": ((0.05, 0.470, -1.850), (0, 0, 1), 0),
    "fuel": ((0.842, 0.732, 1.503), (-0.12, 1, 0.23), 96),
}
belt = lambda z: np.interp(z, [-0.545, -0.300, 0.100, 0.500, 0.838], [0.8560, 0.8625, 0.8750, 0.8850, 0.8905])
under_glass = lambda z: np.interp(z, [-0.487, -0.300, 0.100, 0.500, 0.745], [0.8780, 0.8765, 0.8890, 0.8985, 0.9035])


# ------------------------------------------------------------------ who swings with what
def owner(mat, p):
    lo, hi = p.v.min(0), p.v.max(0)
    x, y, z = (lo + hi) / 2
    side = "R" if x > 0 else "L"
    wide = hi[0] - lo[0]
    if mat == "void":
        if hi[2] - lo[2] > 1.2 and lo[1] > 0.12 and hi[1] > 0.4:
            return None  # liners behind the shut lines
        if wide > 1.0 and (lo[2] < -1.8 and hi[2] > -1.1 or lo[2] > 2.05 and hi[1] > 0.8):
            return None  # the block that stood in for the engine, and the screen behind the lamps
    if z < -0.75:
        if mat == "paint" and wide > 1.3 and hi[2] > -0.8 and lo[2] < -2.0:
            return "hood"
        if mat == "paint" and 0.5 < abs(x) < 0.6 and y > 0.6 and hi[2] < -1.8 and wide < 0.3 and lo[2] > -2.10:
            return "lamp" + side
        if mat == "rubber" and 0.2 < abs(x) < 0.26 and y > 0.88 and z > -0.9:
            return "hood"  # washer jets
        return "body"
    if x > 0.7 and lo[2] > 1.50 and hi[2] < 1.80 and lo[1] > 0.64 and hi[1] < 0.83 and hi[2] - lo[2] > 0.15:
        return "fuel" if mat == "paint" else None
    if lo[2] > 0.82 and lo[1] > 0.835 and max(abs(lo[0]), abs(hi[0])) < 0.69:
        return "hatch"
    if abs(x) > 0.55 and lo[2] > -0.70 and hi[2] < 0.860 and lo[1] > 0.25:
        if mat == "rubber" and lo[2] > 0.6 or mat == "trim" and hi[1] > 1.2:
            return "body"  # edge of the B-pillar, surround of the frameless glass
        return "door" + side
    return "body"


# ------------------------------------------------------------------ hood
def hood_inner(k, F, loop):
    top = (5.8, F.b[-1] / 2)
    q = panel(F, E._inset_loop(F, loop, 0.012)[0], off=-0.013, gap=0, r=0, depth=0, da=0.03, db=0.03)
    q.f, q.n = [f[::-1] for f in q.f], -q.n
    k.add("paint", q)

    def rib(pts, w, h=0.016, mirror=True):
        ab = line(F, pts, TOPV, top, 0.02)
        k.add("paint", split(sweep(F.ev(ab) - F.normal(ab) * (0.013 + h / 2), rrect(w, h, 0.005, 3), F.normal(ab)), 40), mirror=mirror)

    rib([(-2.066, 0.0), (-2.060, 0.18), (-2.040, 0.375)], 0.045)
    rib([(-0.872, 0.0), (-0.878, 0.24), (-0.800, 0.48), (-0.690, 0.640)], 0.050)
    rib([(-1.790, 0.640), (-1.40, 0.640), (-0.80, 0.640)], 0.042)
    rib([(-2.030, 0.375), (-1.93, 0.372), (-1.830, 0.380)], 0.034)
    rib([(-1.805, 0.400), (-1.795, 0.52), (-1.785, 0.63)], 0.036)
    # moulded insulator over most of it, held by clips
    pad = F.find(roundpoly([(-2.020, 0.0), (-2.010, 0.330, 0.04), (-1.790, 0.345, 0.03), (-1.755, 0.590, 0.05), (-0.900, 0.590, 0.05), (-0.935, 0.300, 0.05), (-0.925, 0.0)], closed=False, step=0.012), TOPV, top)
    pad = np.vstack([pad[:-1], flip_b(pad, F)[::-1][:-1]])
    q = panel(F, pad, off=-0.020, gap=0, r=0.004, depth=0.0, da=0.03, db=0.03)
    q.f, q.n = [f[::-1] for f in q.f], -q.n
    k.add("pad", q)
    for z, x in [(z, x) for z in (-1.96, -1.62, -1.28, -0.98) for x in (0.0, 0.28, -0.28)] + [(z, x) for z in (-1.70, -1.33, -0.96) for x in (0.53, -0.53)]:
        c = F.find([(z, x)], TOPV, (5.8, F.b[-1] - 5.8))
        c, n = F.ev(c)[0], F.normal(c)[0]
        k.add("hard", shared.Frame(c - n * 0.0205, -n, (0, 0, 1))(split(lathe([(0, 0.003), (0.007, 0.0025), (0.010, 0.0)], 16))))
    k.add("steel", split(tube([(-0.022, 0.640, -2.058), (-0.022, 0.592, -2.058), (0.022, 0.592, -2.058), (0.022, 0.640, -2.058)], 0.0045, 10)))


def lamp_wells(k, F):
    x0, x1, z0, z1 = 0.4175, 0.6780, -2.076, -1.840
    a = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    k.add("under", strip([(x, (0.570 if x > 0.6 else 0.600) if z < -2 else 0.690, z) for x, z in a], [(x, 0.43, z) for x, z in a], closed=True), strip([(x0, 0.43, z0), (x1, 0.43, z0)], [(x0, 0.43, z1), (x1, 0.43, z1)]), mirror=True)
    # black lip round the opening, just below the closed cover
    whole = Polygon(roundpoly(X.COVER, step=0.006))

    def ring(grow, depth, n=160):
        g = whole.buffer(grow).exterior
        s = g.project(shapely.Point(-1.96, 0.40))
        q = A([g.interpolate((s + t * g.length) % g.length).coords[0] for t in np.linspace(0, 1, n, endpoint=False)])
        ab = F.find(q, TOPV, (5.8, F.b[-1] / 2))
        return F.ev(ab) - F.normal(ab) * depth

    rows = [ring(0.005, 0.0150), ring(-0.001, 0.0095), ring(-0.006, 0.0125), ring(-0.006, 0.060)]
    k.add("trim", strip(*rows, closed=True), mirror=True)


# ------------------------------------------------------------------ hatch
def along(P, n):
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    return np.column_stack([np.interp(np.linspace(0, s[-1], n), s, P[:, i]) for i in range(3)])


def hatch_edge(C, cuts):
    """Right half of the hatch's outline as three runs of (points, normals, way in to the hatch):
    along the roof, down the rail to the tail corner, and across below the lip to the middle."""
    B = C.b[-1]
    head = cuts["header"]
    down = np.vstack([cuts["rail"], cuts["round"], C.find([(z, X.CUT_X) for z in np.linspace(1.965, 2.122, 14)], TOPV, (6.6, 11))])
    runs = []
    for ab in (head, down):
        P, N = C.ev(ab), C.normal(ab)
        t = np.gradient(P, axis=0)
        s = np.cross(N, t / (np.linalg.norm(t, axis=1, keepdims=True) + 1e-9))
        s *= np.sign(s @ A([-0.6, 0, 0.8]))[:, None]
        runs.append((P, N, s))
    walk = np.linspace(0, X.S_SIDE, 900)
    x = np.linspace(X.CUT_X, 0, 60)
    foot = np.column_stack([x, np.full(60, 0.8475), np.interp(x, *X.rear_path(0.8475)(walk))])
    up = np.tile(A([0, 1.0, 0]), (60, 1))
    out = np.tile(A([0, 0, 1.0]), (60, 1))
    runs.append((foot, out, up))
    return runs


def hatch_frame(nodes, C, cuts, glass):
    k, h = nodes["body"], nodes["hatch"]
    (P0, N0, S0), (P1, N1, S1), (P2, N2, S2) = hatch_edge(C, cuts)
    # ---- body: rolled edge under the roof with its weatherstrip
    head = [P0 - N0 * a + S0 * b for a, b in ((0.010, -0.004), (0.030, -0.003), (0.034, 0.026), (0.020, 0.032))]
    k.add("paint", strip(*head), mirror=True)
    # a ledge from the shut line in to the load opening
    n = int(np.argmax(P1[:, 2] > 1.86))
    N1 = np.where(P1[:, 2:] > 2.09, N1[np.argmax(P1[:, 2] > 2.08)], N1)  # the skin turns down at its very end
    turn = np.vstack([P1[n:], [[0.671, 0.880, 2.150]], P2[:1]])
    fall = np.r_[P1[n:] - N1[n:] * 0.030, [[0.667, 0.842, 2.128]], P2[:1] - A([0.004, 0.0065, 0.006])]
    rail = lambda a, b: P1[: n + 1] - N1[: n + 1] * a + S1[: n + 1] * b
    tail = P2 - A([0, 0.0055, 0.002])
    outer = np.vstack([along(rail(0.030, -0.003), 60)[:-1], along(fall, 34)[:-1], along(tail - A([0, 0.0010, 0.004]), 60)])
    brim = P1[n:] - N1[n:] * 0.010
    for q, floor in ((fall, 0.846), (brim, 0.856)):  # level round the corner, below the end of the wing
        q[:, 1] -= np.maximum(q[:, 1] - floor, 0) * smoothstep(1.93, 2.05, q[:, 2])
    outer[59:92] = along(fall, 34)[:-1]
    rim = np.vstack([along(rail(0.010, -0.004), 60)[:-1], along(np.r_[brim, [[0.671, 0.850, 2.140]], tail[:1]], 34)[:-1], along(tail, 60)])
    # painted wall under the inner edge of the wing's fixed end, down to that ledge
    crest = along(A([*[p for p in X.POD_IN if p[2] > 1.68], (0.6795, 0.9600, 2.1500)]), 60) + A([0.0015, -0.006, 0])
    foot = np.column_stack([crest[:, 0], 0.832 + 0.062 * smoothstep(2.10, 2.14, crest[:, 2]), crest[:, 2]])
    k.add("paint", strip(*[crest + (foot - crest) * t for t in np.linspace(0, 1, 6)]), mirror=True)
    # and the slit under its rear face, set back in the shadow
    under = along(A(X.POD_FOOT), 40)
    rows = [under + A([-0.5 * d, -h, -0.8 * d]) for d, h in ((0.003, -0.006), (0.005, 0.008), (0.010, 0.022), (0.016, 0.036))]
    end_ = A([r[0] for r in rows])
    k.add("paint", strip(*rows), strip(end_, end_ - A([0, 0, 0.055])), mirror=True)
    z = np.linspace(P1[0, 2] + 0.030, 1.86, 40)
    side = np.column_stack([np.interp(z, P1[:, 2], P1[:, 0]) - 0.036, np.interp(z, P1[:, 2], P1[:, 1]) - 0.040, z])
    a = side[-1]
    corner = roundpoly([(a[0], 1.86), (0.560, 2.078, 0.110), (0.0, 2.090)], closed=False, step=0.008)
    cut_ = int(np.argmax(corner[:, 0] < 0.440))
    y = lambda q: a[1] + (0.838 - a[1]) * smoothstep(1.84, 2.075, q)
    corner = np.column_stack([corner[:, 0], y(corner[:, 1]), corner[:, 1]])
    hole = np.vstack([along(side, 60)[:-1], along(corner[: cut_ + 1], 34)[:-1], along(corner[cut_:], 60)])
    outer[-1, 0] = rim[-1, 0] = hole[-1, 0] = 0
    sag = np.interp(np.arange(len(outer)), [70, 92], [0.008, -0.0015])[:, None] * A([[0, 1.0, 0]])  # flat behind the lamps, over their top edge
    span = [outer + (hole - outer) * t - sag * np.sin(np.pi * t) for t in np.linspace(0, 1, 9)]
    k.add("paint", skin(Grid(np.stack(span, 1)).orient((0.7, 0.5), (0, 1, 0)), 200, 14), strip(rim, outer), mirror=True)
    ring = np.vstack([along(head[3], 40)[:-2], along(hole, 220)[3:]])
    ring[-1, 0] = 0
    ring = np.vstack([ring, (ring * A([-1, 1, 1]))[::-1][1:-1]])
    k.add("rubber", split(sweep(ring + A([0, 0.006, 0]), rrect(0.013, 0.021, 0.006, 4), (0, 1, 0), closed=True), 60))
    # trim from there down to the load floor
    o = along(hole[60:], 90)
    o[-1, 0] = 0
    wall = Grid(np.stack([np.column_stack([o[:, 0] + 0.010 * t, o[:, 1] + (0.712 - o[:, 1]) * t, o[:, 2] + 0.004 * t]) for t in np.linspace(0, 1, 7)], 1)).orient((0.9, 0.5), (0, 0, -1))
    k.add("hard", skin(wall, 120, 8), mirror=True)
    k.add("steel", rbox(0.080, 0.014, 0.034, 0.003, 2).move(0, 0.842, 2.140))
    k.add("void", rbox(0.026, 0.004, 0.020, 0.001, 1).move(0, 0.8490, 2.140))
    for x in (0.52, -0.52):
        k.add("rubber", turned([(0, 0.014), (0.008, 0.013), (0.011, 0.009), (0.011, 0.0)], (x, 0.838, 2.118), "y", 20))
    # ---- hatch: returned edge and lining
    for P, N, S in ((P0, N0, S0), (P1, N1, S1)):
        h.add("paint", strip(P - N * 0.010 + S * 0.004, P - N * 0.025 + S * 0.018), mirror=True)
    B = C.b[-1]
    both = lambda q: np.vstack([q[:-1], flip_b(q, C)[::-1][:-1]])
    end = 2.100
    edge = np.vstack([cuts["header"], cuts["rail"], cuts["round"], C.find([(z_, X.CUT_X) for z_ in (1.99, 2.04)], TOPV, (6.6, 11)), C.find(np.stack([np.full(40, end), np.linspace(X.CUT_X, 0, 40)], -1), TOPV, (6.6, B / 2))])
    q = panel(C, E._inset_loop(C, both(edge), 0.016)[0], [E._inset_loop(C, glass["hatch"], 0.014)[0]], off=-0.026, gap=0, hole_gap=0, r=0, depth=0, da=0.03, db=0.03)
    q.f, q.n = [f[::-1] for f in q.f], -q.n
    h.add("pillar", q)
    x = np.linspace(0.655, -0.655, 80)
    crown = C.ev(C.find(np.stack([np.full(80, end - 0.016), x], -1), TOPV, (6.6, B - 6.6))) - A([0, 0.026, 0])
    low = np.interp(np.abs(x), *X.rear_path(0.8475)(walk := np.linspace(0, X.S_SIDE, 900)))
    row = lambda y_, d, m: np.column_stack([x, crown[:, 1] * (1 - m) + y_ * m, crown[:, 2] * (1 - m) + (low - d) * m])
    h.add("pillar", strip(crown, row(0.868, 0.042, 0.75), row(0.858, 0.022, 1.0), row(0.8495, 0.010, 1.0)))
    h.add("steel", split(tube([(-0.020, 0.880, 2.146), (-0.020, 0.852, 2.142), (0.020, 0.852, 2.142), (0.020, 0.880, 2.146)], 0.0045, 10)))


# ------------------------------------------------------------------ all together
def assemble(car, shell, F, C, glass):
    """Returns {node: (kit, matrix)}, each hinged node still closed. Cabin finishes go to *_in nodes."""
    G.finishes()
    cuts = glass["cuts"]
    nodes = {n: Kit(n) for n in ("body", "hood", "lampR", "lampL", "doorR", "doorL", "hatch", "fuel")}
    b = nodes["body"]
    for mat, ps in shell.parts.items():
        for p in ps:
            to = owner(mat, p)
            if to:
                nodes[to].add(mat, p)
    hood_inner(nodes["hood"], F, cuts["hood"])
    doors = parts.Doors(C, X.DOOR_F, X.DOOR_R, lambda z: belt(z) - 0.004, (0, 8), latch=0.640, sill=0.3000)
    parts.door_edges(nodes, doors)
    parts.jambs(b, doors)
    window_seal(b, C, glass["door"])
    hatch_frame(nodes, C, cuts, glass)
    parts.fuel_filler(b, nodes["fuel"], C, cuts["fuel"], HINGES["fuel"])
    for s, n in ((1, "lampR"), (-1, "lampL")):
        G.lamp(nodes[n], s, HINGES["lampR"][0], (-0.021, -0.036, 0.026), (0.4445, 0.6885), (0.004, 0.026), (0.093, 0.066))
    lamp_wells(b, F)
    bay.shell(b, F, cuts["shut"])
    nodes["fan"] = Kit("fan")
    tuning.dress("mk3", nodes, bay, nodes["fan"])
    tuning.tips(nodes)
    # the cabin, with the door trims hung on the doors
    cab, trims = Kit("cabin"), Kit("doors")
    D = I.doors(trims, C)
    # close the ends of the moulded trim back to the door's own lip
    for a in (D.a[0], D.a[-1]):
        for m, b0, b1 in (("dash", 1.0, 15.0), ("carpet", 15.0, 18.0)):
            e = D.ev(np.column_stack([np.full(90, a), np.linspace(b0, b1, 90)]))
            lip = e.copy()
            lip[:, 0] = np.maximum(e[:, 0], 0.750)
            trims.add(m, strip(e, (e + lip) / 2, lip), mirror=True)
    whole, I.doors = I.doors, lambda *a: None
    moving = I.assemble(cab, C, glass)
    I.doors = whole
    rim = Polygon(np.vstack([parts.door_loop(doors, -0.007), [(0.81, 1.4), (-0.66, 1.4)]])).buffer(0)
    for ps in trims.parts.values():
        for p in ps:
            for i in np.flatnonzero(~shapely.contains_xy(rim, p.v[:, 2], p.v[:, 1])):
                q = rim.exterior.interpolate(rim.exterior.project(shapely.Point(p.v[i, 2], p.v[i, 1])))
                p.v[i, 2], p.v[i, 1] = q.x, q.y
    G.share(trims, nodes, lambda m, p: "door" + ("R" if p.v[:, 0].mean() > 0 else "L") + "_in")
    # the lining stops at the hatch opening, and its rail under each side window belongs to the door
    edge = C.ev(np.vstack([cuts["rail"], cuts["round"]]))

    # each is above zero inside the region it names
    def opening(c):
        half = np.interp(c[:, 2], edge[:, 2], np.abs(edge[:, 0])) - 0.004
        return np.min([c[:, 2] - 0.900, half - np.abs(c[:, 0]), c[:, 1] - 0.86], 0)

    inner = lambda c: np.abs(c[:, 0]) - np.interp(c[:, 2], [-0.36, -0.30], [0.705, 0.62])  # the pillar's own lining stays
    sill = lambda c: np.min([inner(c), under_glass(c[:, 2]) + 0.012 - c[:, 1], c[:, 2] + 0.50, 0.790 - c[:, 2]], 0)
    # behind the foot of the windscreen pillar the door's own sail closes the corner
    foot = lambda c: np.min([inner(c), c[:, 2] + 0.546, -0.33 - c[:, 2], np.interp(c[:, 2], [-0.545, -0.300], [0.863, 1.014]) - 0.004 - c[:, 1]], 0)
    kept = []
    for p in cab.parts["pillar"]:
        for s, d in ((1, "doorR_in"), (-1, "doorL_in")):
            q = parts.clip(p, lambda c: np.min([sill(c), -foot(c), c[:, 0] * s], 0))
            if len(q.f):
                nodes[d].add("pillar", q)
        q = parts.clip(p, lambda c: -np.max([opening(c), sill(c), foot(c)], 0))
        if len(q.f):
            kept.append(q)
    cab.parts["pillar"] = kept
    # the side trim stays below the painted ledge at the tail; the pillar's lining ends in a moulded foot
    low = lambda c: np.maximum(1.80 - c[:, 2], 0.822 - c[:, 1])
    cab.parts["dash"] = [q for q in (parts.clip(p, low) if p.v[:, 2].min() > 0.80 and p.v[:, 2].max() > 2.0 else p for p in cab.parts["dash"]) if len(q.f)]
    clear = lambda c: np.max([c[:, 2] - 0.832, c[:, 1] - 0.910, 0.60 - c[:, 2]], 0)
    for kit, m in ((cab, "pillar"), (b, "trim")):
        kit.parts[m] = [q for q in (parts.clip(p, clear) if p.v[:, 1].max() > 1.1 else p for p in kit.parts[m]) if len(q.f)]
    path = shared.smoothline3([(0.708, 0.500, 0.822), (0.709, 0.580, 0.837), (0.709, 0.680, 0.846), (0.710, 0.800, 0.848), (0.718, 0.880, 0.853), (0.717, 0.925, 0.855), (0.712, 0.985, 0.856)], 50)
    foot = split(sweep(path, rrect(0.036, 0.056, 0.012, 5), np.tile([0, 0, 1.0], (50, 1)), scale=np.interp(path[:, 1], [0.80, 0.90], [1.0, 1.22])), 45)
    under = lambda c: C.ev(C.find(np.column_stack([c[:, 2], np.maximum(c[:, 1], 0.70)]), SY, (4.6, 10.2)))[:, 0] - 0.008 - c[:, 0]
    cab.add("pillar", *[parts.clip(p, under) for p in (foot if isinstance(foot, list) else [foot])], mirror=True)
    b.add("hard", rbox(0.075, 0.016, 0.070, 0.006, 3).move(0.722, 0.838, -0.582), mirror=True)
    # floor and side trim end at the sill, not in the door opening
    clear = lambda c: ~((np.abs(c[:, 0]) > 0.735) & (c[:, 1] < 0.52) & (c[:, 2] > 0.55) & (c[:, 2] < 0.90))
    for m in ("carpet", "insert"):
        cab.parts[m] = [q for q in (G.cut(p, clear) if np.abs(p.v[:, 0]).max() > 0.735 else p for p in cab.parts[m]) if len(q.f)]
    cab.parts["hard"] = [p for p in cab.parts["hard"] if not (p.v[:, 2].min() > 1.95 and p.v[:, 1].max() > 0.80)]
    step = lambda z: 0.40 + 0.60 * (1 - smoothstep(1.42, 1.50, z)) - 0.40 * smoothstep(1.70, 1.82, z)
    parts.load_bay(cab, end=2.06, strips=(), straps=False, hump=(0.455, 0.735, 0.165), run=step, mat="dash", trim=False)
    side = [(0.716, y, z) for y, z in ((0.292, 0.712), (0.390, 0.764), (0.520, 0.806), (0.520, 0.930), (0.292, 0.930))]
    cab.add("insert", split(plaque(side, (0.004, 0, 0))), mirror=True)
    nodes["cabin"] = cab
    tuning.trunk(nodes, -0.30, 1.88)
    out = {n: (k, np.eye(4)) for n, k in nodes.items()}
    out.update(moving)
    return out


def window_seal(k, C, loop):
    """Weatherstrip on the body all round the frameless glass, seen with the door open."""
    p = C.ev(loop)
    keep = p[:, 1] > under_glass(p[:, 2]) + 0.006
    i = int(np.argmax(~keep & np.roll(keep, -1)))
    q, ab, keep = np.roll(p, -i - 1, 0), np.roll(loop, -i - 1, 0), np.roll(keep, -i - 1)
    m = int(np.argmin(keep)) if not keep.all() else len(q)
    q, n = q[:m], C.normal(ab[:m])
    k.add("rubber", split(sweep(q - n * 0.0165, rrect(0.012, 0.013, 0.004, 3), n), 50), mirror=True)
