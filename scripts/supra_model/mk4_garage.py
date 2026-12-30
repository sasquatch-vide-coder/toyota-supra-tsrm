"""The MK4 with its hood, doors, hatch and fuel door hung on hinges, for the garage. Its lamps are fixed.
Laid out like garage.py, whose helpers it shares; the engine bay is in mk4_bay.py."""
import numpy as np
import shapely
from shapely.geometry import Polygon
from lib import *
from surfaces import smoothstep
import garage as G
import garage_parts as parts
import tuning
import interior as shared
import mk4_bay as bay
import mk4_exterior as X
import mk4_interior as I
from bay import bolt, strip, turned
from exterior import SY, TOPV
from materials import material

HINGES = {
    "hood": ((0, 0.860, -0.585), (1, 0, 0), 50),
    "doorL": ((-0.800, 0.60, -0.625), (0, 1, 0), -62),
    "doorR": ((0.800, 0.60, -0.625), (0, 1, 0), 62),
    "hatch": ((0, 1.205, 0.850), (1, 0, 0), -52),
    "fan": (bay.FAN, (0, 0, 1), 0),
    "fuel": ((0.862, 0.734, 1.578), (-0.10, 1, 0.20), 96),
}
belt = lambda z: np.interp(z, X.BELT[:, 2], X.BELT[:, 1])


# ------------------------------------------------------------------ who swings with what
def owner(mat, p):
    lo, hi = p.v.min(0), p.v.max(0)
    x, y, z = (lo + hi) / 2
    side = "R" if x > 0 else "L"
    wide = hi[0] - lo[0]
    if mat == "void":
        if wide > 0.9 and lo[2] < -0.80 and hi[2] > -1.9 and hi[2] < 0 and lo[1] > 0.15:
            return None  # the blocks that stood in for the engine
        if wide < 0.30 and lo[2] < -1.7 and hi[2] > -0.65 and hi[2] < -0.5:
            return None  # behind the hood's shut line
        if abs(x) > 0.78 and hi[2] - lo[2] < 0.25 and hi[1] - lo[1] > 0.3 and (hi[2] < -0.45 or 0.5 < lo[2] < 0.6 and hi[2] < 0.80):
            return None  # and the doors'
        if abs(x) > 0.78 and lo[2] > -0.60 and hi[2] < 0.60 and hi[1] - lo[1] < 0.06 and lo[1] > 0.28:
            return None
        if abs(x) > 0.78 and lo[1] > 0.80 and hi[2] < -0.50 and wide < 0.10:
            return None  # at the front corner of the window
        if lo[2] > 0.75 and lo[1] > 0.78:
            return None  # and the hatch's
    if z < -0.75:
        if mat == "paint" and wide > 1.3 and lo[1] > 0.6:
            return "hood"
        if mat == "rubber" and 0.2 < abs(x) < 0.35 and y > 0.88 and z > -0.9:
            return "hood"  # washer jets
        return "body"
    if x > 0.7 and lo[2] > 1.60 and hi[2] < 1.84 and lo[1] > 0.64 and hi[1] < 0.83:
        return "fuel" if mat == "paint" else None
    if lo[0] > 0.655 and wide < 0.04 and lo[2] > 1.80:
        return "body"  # aerial
    if lo[2] > 0.80 and lo[1] > 0.822 and max(abs(lo[0]), abs(hi[0])) < 0.690:
        return "hatch"
    if abs(x) > 0.55 and lo[2] > -0.70 and hi[2] < 0.80 and lo[1] > 0.25:
        if mat == "trim" and hi[1] > 1.1:
            return "body"  # surround of the frameless glass
        return "door" + side
    return "body"


# ------------------------------------------------------------------ hood
def hood_inner(k, F, loop):
    top = (0, F.mid)
    q = panel(F, X.shrink(F, loop, 0.012), off=-0.013, gap=0, r=0, depth=0, da=0.03, db=0.03)
    q.f, q.n = [f[::-1] for f in q.f], -q.n
    k.add("paint", q)
    edge = X.shrink(F, loop, 0.013)
    k.add("paint", split(sweep(F.ev(edge) - F.normal(edge) * 0.0125, rrect(0.010, 0.010, 0.003, 2), F.normal(edge), closed=True), 50))

    def rib(pts, w, h=0.013):
        ab = F.find(smoothline(pts, 0.02, 0.012), TOPV, top)
        k.add("paint", split(sweep(F.ev(ab) - F.normal(ab) * (0.013 + h / 2), rrect(w, h, 0.005, 3), F.normal(ab)), 40), mirror=True)

    rib([(-2.030, 0.0), (-2.020, 0.18), (-2.000, 0.310), (-1.900, 0.400), (-1.850, 0.560), (-1.815, 0.620)], 0.044)
    rib([(-0.850, 0.0), (-0.848, 0.24), (-0.815, 0.42), (-0.740, 0.620), (-0.690, 0.700)], 0.050)
    rib([(-1.800, 0.625), (-1.60, 0.665), (-1.35, 0.705), (-1.00, 0.733), (-0.72, 0.725)], 0.040)
    pad = F.find(roundpoly([(-1.985, 0.0), (-1.970, 0.280, 0.05), (-1.840, 0.390, 0.05), (-1.780, 0.560, 0.06), (-1.30, 0.665, 0.4), (-0.800, 0.690, 0.06), (-0.880, 0.300, 0.10), (-0.890, 0.0)], closed=False, step=0.012), TOPV, top)
    pad[0, 1] = pad[-1, 1] = F.mid
    q = panel(F, F.whole(pad), off=-0.020, gap=0, r=0.004, depth=0.0, da=0.03, db=0.03)
    q.f, q.n = [f[::-1] for f in q.f], -q.n
    k.add("pad", q)
    for z, x in [(z, x) for z in (-1.92, -1.60, -1.26, -0.95) for x in (0.0, 0.30, -0.30)] + [(z, x) for z in (-1.68, -1.30, -0.90) for x in (0.57, -0.57)]:
        c = F.find([(z, abs(x))], TOPV, top)
        m = A([-1 if x < 0 else 1, 1, 1])
        c, n = F.ev(c)[0] * m, F.normal(c)[0] * m
        k.add("hard", shared.Frame(c - n * 0.0205, -n, (0, 0, 1))(split(lathe([(0, 0.003), (0.007, 0.0025), (0.010, 0.0)], 16))))
    y = float(F.ev(F.find([(-2.030, 0.001)], TOPV, top))[0, 1])
    k.add("steel", split(tube([(-0.022, y - 0.020, -2.030), (-0.022, y - 0.062, -2.030), (0.022, y - 0.062, -2.030), (0.022, y - 0.020, -2.030)], 0.0045, 10)))


# ------------------------------------------------------------------ hatch
def lid_outline(T, loop, n=560):
    """The hatch's shut line in space, evenly spaced, with the level direction in to the opening and the skin's normal."""
    ab = X.even(loop, 0.004, closed=True)
    p = X.even(np.column_stack([T.ev(ab), ab]), 0.001, closed=True)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p[:, :3], axis=0), axis=1))]
    q = np.linspace(0, s[-1], n, endpoint=False)
    p = np.stack([np.interp(q, s, p[:, i]) for i in range(5)], -1)
    P, ab = p[:, :3], p[:, 3:]
    t = np.roll(P, -3, 0) - np.roll(P, 3, 0)
    H = np.column_stack([t[:, 2], 0 * q, -t[:, 0]])
    H /= np.linalg.norm(H, axis=1, keepdims=True)
    if np.sum(H * (P.mean(0) - P)) < 0:
        H = -H
    H = X.gauss(np.vstack([H, H, H]), 0.030, spacing=s[-1] / n)[n:2 * n]
    H[:, 1] = 0
    return P, H / np.linalg.norm(H, axis=1, keepdims=True), T.normal(ab)


def hatch_frame(nodes, T, loop, glass):
    k, h = nodes["body"], nodes["hatch"]
    P, H, N = lid_outline(T, loop)
    tail = smoothstep(1.95, 2.08, P[:, 2])
    roof = smoothstep(1.02, 0.90, P[:, 2])
    w = 0.036 + 0.046 * tail
    def row(d, drop):
        """A line d in from the shut line and drop below it, always clear of the lid's lining."""
        q = P + H * np.broadcast_to(d, len(P))[:, None] - np.column_stack([0 * w, np.broadcast_to(drop, len(P)), 0 * w])
        if np.max(d) > 0.02:
            lid = T.ev(T.find(np.column_stack([q[:, 2], np.maximum(np.abs(q[:, 0]), 1e-4)]), TOPV, (0, T.mid)))[:, 1]
            low = X.gaussian_filter1d(np.maximum(q[:, 1] - (lid - 0.036), 0), 5, mode="wrap")
            q[:, 1] -= np.where(P[:, 2] < 1.9, low, 0)
        return q

    # ---- body: a painted gutter under the shut line, and the weatherstrip on its lip
    k.add("paint", strip(row(-0.003, 0.010), row(0.001, 0.016), row(0.004, 0.032), row(0.010, 0.036), row(w - 0.012, 0.037), row(w - 0.006, 0.033), row(w - 0.004, 0.024), row(w, 0.023), closed=True))
    seal = row(w - 0.001, 0.0205 + 0.002 * tail)
    k.add("rubber", split(sweep(seal, rrect(0.012, 0.017, 0.0055, 4), (0, 1, 0), closed=True), 60))
    # trim from there down to the load floor; round the roof and the glass only a narrow rim
    deep = np.where(P[:, 2] > 1.24, np.maximum(P[:, 1] - 0.712, 0.05), 0.058)
    deep = X.gaussian_filter1d(deep, 4, mode="wrap")
    lean = 0.030 + 0.030 * tail
    rows = [row(w + 0.003, 0.0215), row(w + 0.010, 0.0215), row(w + 0.017, 0.027), row(w + 0.020, 0.040)]
    rows += [row(w + 0.020 + lean * t, 0.040 + (deep - 0.040) * t) for t in (0.33, 0.66, 1.0)]
    k.add("hard", strip(*rows, closed=True))
    fold = lambda q: np.where(P[:, 2:] < 1.95, q, rows[-1])
    k.add("pillar", strip(rows[-1], fold(row(0.002, 0.046)), fold(row(-0.004, 0.019)), closed=True))  # closes the space behind it
    # black sill cover between the lamps
    m = np.flatnonzero((P[:, 2] > 2.12) & (np.abs(P[:, 0]) < 0.168))
    m = m[np.argsort(P[m, 0])]
    k.add("hard", strip(*[row(d, h)[m] for d, h in ((0.010, 0.036), (0.012, 0.026), (0.016, 0.024), (w - 0.004, 0.024), (w + 0.004, 0.020))]))
    # striker, and rubber buffers at the corners by the lamps
    i = int(np.argmax(P[:, 2]))
    c = P[i] + H[i] * 0.050
    k.add("steel", rbox(0.070, 0.004, 0.034, 0.001, 2).move(0, c[1] - 0.023, c[2]), split(tube([(-0.016, c[1] - 0.034, c[2]), (-0.016, c[1] - 0.012, c[2]), (0.016, c[1] - 0.012, c[2]), (0.016, c[1] - 0.034, c[2])], 0.0042, 10)))
    for s in (1, -1):
        j = int(np.argmin(np.linalg.norm(P[:, [0, 2]] - A([0.50 * s, 2.095]), axis=1)))
        q = P[j] + H[j] * 0.030
        k.add("rubber", turned([(0, 0.016), (0.008, 0.015), (0.011, 0.010), (0.011, 0.0)], (q[0], q[1] - 0.037, q[2]), "y", 20))
    # ---- hatch: returned edge, lining and the lock
    a, b = (X.shrink(T, loop, d) for d in (0.0045, 0.016))
    edge = lambda ab, d: T.ev(ab) - T.normal(ab) * d
    n = 420
    ring = lambda q: X.even(q, 0.002, closed=True)[(np.linspace(0, 1, n, endpoint=False) * len(X.even(q, 0.002, closed=True))).astype(int)]
    A_, B_ = ring(edge(a, 0.010)), ring(edge(b, 0.025))
    A_ = np.roll(A_, -int(np.argmin(np.linalg.norm(A_ - B_[0], axis=1))), 0)
    if np.linalg.norm(A_[n // 4] - B_[n // 4]) > np.linalg.norm(A_[-(n // 4)] - B_[n // 4]):
        A_ = np.roll(A_[::-1], 1, 0)
    h.add("paint", strip(A_, B_, closed=True))
    q = panel(T, X.shrink(T, loop, 0.014), [X.shrink(T, glass["hatch"], 0.004)], off=-0.026, gap=0, hole_gap=0, r=0, depth=0, da=0.03, db=0.03)
    q.f, q.n = [f[::-1] for f in q.f], -q.n
    h.add("pillar", q)
    h.add("hard", rbox(0.090, 0.050, 0.030, 0.006, 3).move(0, c[1] + 0.045, c[2] - 0.004))
    h.add("steel", rbox(0.050, 0.030, 0.020, 0.003, 2).move(0, c[1] + 0.014, c[2] - 0.002))
    return Polygon((P + H * (w + 0.004)[:, None])[:, [0, 2]]).buffer(0)


def cargo(cab):
    """The belt reels in the corners of the load floor, behind the rear seat."""
    for s in (1, -1):
        x = 0.575 * s
        cab.add("hard", rbox(0.110, 0.130, 0.092, 0.018, 4).move(x, 0.776, 1.352), rbox(0.150, 0.016, 0.120, 0.006, 3).move(x, 0.724, 1.360))
        cab.add("void", rbox(0.054, 0.006, 0.012, 0.002, 1).move(x, 0.8405, 1.340))
        cab.add("steel", split(tube([(x - 0.018, 0.790, 1.396), (x - 0.018, 0.790, 1.412), (x + 0.018, 0.790, 1.412), (x + 0.018, 0.790, 1.396)], 0.0035, 8)))
        cab.add("belt", split(sweep([(x, 0.838, 1.340), (x, 0.880, 1.322), (x - 0.040 * s, 0.912, 1.285), (x - 0.090 * s, 0.905, 1.235)], rrect(0.046, 0.0016, 0.0006, 1)), 60))


# ------------------------------------------------------------------ all together
def finishes():
    G.finishes()
    material("bowl", (0.75, 0.75, 0.74), 0.22, 0.9)  # reflector and lens that light up in the garage
    material("projector", (0.10, 0.11, 0.12), 0.05, coat=0.6)


def assemble(car, shell, F, T, glass):
    """Returns {node: (kit, matrix)}, each hinged node still closed. Cabin finishes go to *_in nodes."""
    finishes()
    cuts = glass["cuts"]
    S = X.side_surface()
    Sw = X.pressed(F, S, T)[1]
    nodes = {n: Kit(n) for n in ("body", "hood", "doorR", "doorL", "hatch", "fuel")}
    b = nodes["body"]
    for mat, ps in shell.parts.items():
        for p in ps:
            to = owner(mat, p)
            lamp = p.v[:, 2].max() < -1.85 and p.v[:, 1].mean() > 0.56 and 0.35 < abs(p.v[:, 0].mean()) < 0.72
            if to:
                nodes[to].add({"reflector": "bowl", "gloss": "projector"}.get(mat, mat) if lamp and np.ptp(p.v[:, 0]) < 0.14 else mat, p)
    hood_inner(nodes["hood"], F, cuts["hood"])
    zy = lambda name, lo: X.curve(name, 60)[X.curve(name, 60)[:, 1] > lo][:, [2, 1]]
    front, rear = zy("doorF", 0.3140), zy("doorR", 0.3255)
    doors = parts.Doors(Sw, front, rear, lambda z: belt(z) - 0.004, (0, S.lb), hinges=(0.44, 0.72), latch=0.660, sill=0.3130, waist=0.812, ar=(0, S.mid), plate=(0.98, 0.010))
    parts.door_edges(nodes, doors)
    for n in ("doorL", "doorR"):  # the dark corner under the mirror shows once the door is open
        nodes[n].parts["void"] = [p for p in nodes[n].parts.get("void", []) if p.v[:, 1].min() < 0.85]
        nodes[n].parts = {m: ps for m, ps in nodes[n].parts.items() if ps}
    parts.jambs(b, doors)
    opening = hatch_frame(nodes, T, cuts["lid"], glass)
    parts.fuel_filler(b, nodes["fuel"], S, cuts["fuel"], HINGES["fuel"])
    bay.shell(b, F)
    nodes["fan"] = Kit("fan")
    tuning.dress("mk4", nodes, bay, nodes["fan"])
    tuning.tips(nodes)
    # the cabin, with the door trims hung on the doors
    cab, trims = Kit("cabin"), Kit("doors")
    I.doors(trims)
    whole, I.doors = I.doors, lambda *a: None
    moving = I.assemble(cab, T, glass)
    I.doors = whole
    rim = Polygon(np.vstack([parts.door_loop(doors, -0.007), [(0.75, 1.4), (-0.60, 1.4)]])).buffer(0)
    loop = parts.door_loop(doors, -0.007)
    ends = [q[np.argsort(q[:, 1])] for q in (loop[loop[:, 0] < -0.45], loop[loop[:, 0] > 0.45])]
    for ps in trims.parts.values():
        for p in ps:
            if p.v[:, 2].min() < -0.55 and p.v[:, 2].max() > 0.60:  # the long trims taper to the door's own ends
                y, z = p.v[:, 1], p.v[:, 2].copy()
                a, b = (np.interp(y, q[:, 1], q[:, 0]) for q in ends)
                p.v[:, 2] = np.where(z < -0.30, -0.30 + (z + 0.30) / 0.30 * (-0.30 - a) * 1.0, np.where(z > 0.45, 0.45 + (z - 0.45) / 0.178 * (np.minimum(b, 0.628) - 0.45), z))
            for i in np.flatnonzero(~shapely.contains_xy(rim, p.v[:, 2], p.v[:, 1])):
                q = rim.exterior.interpolate(rim.exterior.project(shapely.Point(p.v[i, 2], p.v[i, 1])))
                p.v[i, 2], p.v[i, 1] = q.x, q.y
    # close the ends of the moulded trim back to the door's own lip
    for m in ("dash", "carpet"):
        for p in [p for p in trims.parts[m] if len(p.v) in (150 * 60, 150 * 90, 150 * 26)]:
            grid, side = p.v.reshape(150, -1, 3), np.sign(p.v[:, 0].mean())
            for e, q, way in ((grid[0], ends[0], -1), (grid[-1], ends[1], 1)):
                lip = np.column_stack([side * np.maximum(np.abs(e[:, 0]), 0.743), e[:, 1], np.interp(e[:, 1], q[:, 1], q[:, 0]) - 0.004 * way])
                lip[:, 2] = np.maximum(lip[:, 2] * way, e[:, 2] * way) * way
                rows = [e, e * 0.67 + lip * 0.33, e * 0.33 + lip * 0.67, lip]
                cap = strip(*rows)
                n = sum(np.cross(cap.v[r[1]] - cap.v[r[0]], cap.v[r[2]] - cap.v[r[0]]) for r in cap.f)
                if n[2] * way - n[0] * side < 0:
                    cap = strip(*rows[::-1])
                trims.add(m, cap)
    G.share(trims, nodes, lambda m, p: "door" + ("R" if p.v[:, 0].mean() > 0 else "L") + "_in")
    # the lining stops at the hatch opening, and its rail under each side window belongs to the door
    P = lid_outline(T, cuts["lid"])[0]
    line = Polygon(P[:, [0, 2]]).buffer(0)
    over = lambda c: shapely.distance(line.exterior, shapely.points(c[:, [0, 2]])) * np.where(shapely.contains_xy(line, c[:, 0], c[:, 2]), 1, -1) + 0.003
    far = lambda c: shapely.distance(opening.exterior, shapely.points(c[:, [0, 2]])) * np.where(shapely.contains_xy(opening, c[:, 0], c[:, 2]), 1, -1)
    sill = lambda c: np.min([np.abs(c[:, 0]) - 0.62, belt(c[:, 2]) + 0.030 - c[:, 1], c[:, 2] + 0.46, 0.640 - c[:, 2]], 0)
    for mat in ("pillar", "headliner"):
        kept = []
        for p in cab.parts[mat]:
            for s, d in ((1, "doorR_in"), (-1, "doorL_in")):
                q = parts.clip(p, lambda c: np.minimum(sill(c), c[:, 0] * s))
                if mat == "pillar" and len(q.f):
                    nodes[d].add(mat, q)
            q = parts.clip(p, lambda c: -np.maximum(over(c), np.min([np.abs(c[:, 0]) - 0.62, belt(c[:, 2]) + 0.030 - c[:, 1], 0.640 - c[:, 2]], 0)))
            if len(q.f):
                kept.append(q)
        cab.parts[mat] = kept
    # the quarter trims stop at the door's weatherstrip, and under the hatch at its opening
    seal = parts.door_loop(doors, 0.006)
    back = seal[seal[:, 0] > 0.40]
    back = back[np.argsort(back[:, 1])]
    edge = lambda y: -0.02 + (np.interp(y, back[:, 1], back[:, 0]) + 0.02) * 0.972 - 0.004
    for m in ("dash", "insert"):
        kept = []
        for p in cab.parts[m]:
            if np.abs(p.v[:, 0]).min() > 0.55 and np.ptp(p.v[:, 2]) > 1.2 and p.v[:, 2].max() > 1.9:
                p = parts.clip(p, lambda c: c[:, 2] - np.where(np.abs(c[:, 0]) > 0.66, edge(c[:, 1]), 0))
                p = parts.clip(p, lambda c: np.maximum(far(c) + 0.004, 1.10 - c[:, 2]))
            kept.append(p)
        cab.parts[m] = kept
    # and a fillet closes the corner behind the side window
    z = np.linspace(0.780, 1.06, 24)
    lid = np.interp(z, [0.63, 0.90, 1.00, 1.15], [0.902, 0.916, 0.928, 0.945])
    y = lid + 0.016
    ab = Sw.find(np.column_stack([z, y]), SY, (0, S.lb), (0, S.mid))
    foot = np.column_stack([np.interp(z, [0.63, 0.90, 1.00, 1.15], [0.726, 0.722, 0.716, 0.702]) - 0.004, lid - 0.003, z])
    cab.add("pillar", strip(foot, Sw.ev(ab) - Sw.normal(ab) * 0.006), mirror=True)
    # nothing of the dash reaches into the weatherstrip, and a side panel closes each of its ends
    nose = seal[seal[:, 0] < -0.35]
    nose = nose[np.argsort(nose[:, 1])]
    front = lambda y: -0.02 + (np.interp(y, nose[:, 1], nose[:, 0]) + 0.02) * 0.972
    for m in ("dash", "hard", "carpet", "insert", "trim"):
        kept = []
        for p in cab.parts.get(m, []):
            if np.abs(p.v[:, 0]).max() > 0.705 and p.v[:, 2].min() < -0.40:
                under = m == "hard" and p.v[:, 1].max() < 0.66 and np.ptp(p.v[:, 0]) > 0.4  # the panel over the pedals
                if under:
                    p.v[:, 0] = np.clip(p.v[:, 0], -0.700, 0.700)
                p = parts.clip(p, lambda c: np.max([0.703 - np.abs(c[:, 0]), c[:, 2] - front(c[:, 1]) - 0.012, 0.300 - c[:, 1]], 0))
            if len(p.f):
                kept.append(p)
        cab.parts[m] = kept
    y = np.linspace(0.470, 0.888, 40)
    for s, end in ((1, ([0.47, 0.56, 0.62, 0.68, 0.74, 0.80, 0.86, 0.90], [-0.37, -0.351, -0.352, -0.345, -0.385, -0.475, -0.585, -0.60])), (-1, ([0.47, 0.56, 0.62, 0.68, 0.74, 0.80, 0.86, 0.90], [-0.44, -0.360, -0.305, -0.302, -0.345, -0.370, -0.435, -0.46]))):
        z0, z1 = front(y) - 0.006, np.interp(y, *end) - 0.010
        z1 = np.maximum(z1, z0 + 0.004)
        k_ = strip(np.column_stack([0 * y + 0.699 * s, y, z0]), np.column_stack([0 * y + 0.706 * s, y, z0 * 0.5 + z1 * 0.5]), np.column_stack([0 * y + 0.716 * s, y, z1]))
        cab.add("dash", k_)
    clear = lambda c: ~((np.abs(c[:, 0]) > 0.735) & (c[:, 1] < 0.52) & (c[:, 2] > 0.55) & (c[:, 2] < 0.90))
    for m in ("carpet", "insert"):
        cab.parts[m] = [q for q in (G.cut(p, clear) if np.abs(p.v[:, 0]).max() > 0.735 else p for p in cab.parts[m]) if len(q.f)]
    cab.parts["hard"] = [p for p in cab.parts["hard"] if not (p.v[:, 2].min() > 1.95 and p.v[:, 1].max() > 0.78)]
    parts.load_bay(cab, end=2.04, strips=(), straps=False, hump=(0.500, 0.700, 0.040), trim=False)
    cargo(cab)
    cab.parts = {m: ps for m, ps in cab.parts.items() if ps}
    nodes["cabin"] = cab
    tuning.trunk(nodes, -0.30, 1.86)
    out = {n: (k, np.eye(4)) for n, k in nodes.items()}
    out.update(moving)
    return out
