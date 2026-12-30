"""The MK2 with its hood, doors, hatch, lamps and fuel door hung on hinges, for the garage.

The panels come from the same shell the drag strip uses. This module hands each one to the
node it swings with and builds what only shows once it is open (the engine bay is in bay.py): jambs,
drain channels, the backs of the panels and the retractable headlamps.
"""
import numpy as np
import shapely
from shapely.geometry import Polygon, box
from lib import *
from surfaces import *
import exterior as E
import interior as I
from exterior import SY, TOPV, HOODLINE, HOOD_LIP, line, flip_b
from materials import material
import bay
import garage_parts as parts
import tuning
from bay import bolt, curve, pipe, strip, turned, words

LAMP = 45.0

# node: pivot, axis and the angle that opens it
HINGES = {
    "hood": ((0, 0.902, -0.790), (1, 0, 0), 52),
    "doorL": ((-0.785, 0.60, -0.655), (0, 1, 0), -64),
    "doorR": ((0.785, 0.60, -0.655), (0, 1, 0), 64),
    "hatch": ((0, 1.268, 1.062), (1, 0, 0), -56),
    "lampL": ((-0.565, 0.752, -1.868), (1, 0, 0), LAMP),
    "lampR": ((0.565, 0.752, -1.868), (1, 0, 0), LAMP),
    "fan": ((0, 0.470, -1.890), (0, 0, 1), 0),  # turns with the engine
    "fuel": ((0.790, 0.715, 1.586), (-0.16, 1, 0.23), 96),
}


def finishes():
    bay.finishes()
    tuning.finishes()
    m = material
    m("pad", (0.030, 0.030, 0.031), 0.95)
    m("headlamp", (0.75, 0.76, 0.76), 0.2, 0.5)


# ------------------------------------------------------------------ who swings with what
def owner(mat, p):
    lo, hi = p.v.min(0), p.v.max(0)
    x, y, z = (lo + hi) / 2
    side = "R" if x > 0 else "L"
    if mat == "void" and hi[2] - lo[2] > 1.2 and lo[1] > 0.3:
        return None  # liners behind the shut lines
    if mat == "void" and lo[2] < -0.95 and (hi[0] - lo[0]) > 1.0 and hi[1] < 0.6 and -2.05 < z < -1.3:
        return None  # the block that stood in for the engine
    if z < -0.75:
        if mat == "paint" and hi[0] - lo[0] > 1.4 and lo[2] < -2.1 and hi[2] > -0.8:
            return "hood"
        if mat == "paint" and 0.42 < abs(x) < 0.6 and y > 0.68 and hi[2] < -1.85 and hi[0] - lo[0] < 0.3:
            return "lamp" + side
        if mat == "rubber" and abs(x) < 0.32 and y > 0.905 and z < -0.94:
            return "hood"  # washer jets
        return "body"
    if mat == "paint" and 1.6 < lo[2] and hi[2] < 1.9 and x > 0.7 and 0.6 < y < 0.8:
        return "fuel"
    if mat == "rubber" and 1.58 < lo[2] and hi[2] < 1.9 and x > 0.7 and 0.6 < y < 0.8:
        return None  # the dark sheet behind the flap
    if lo[2] > 1.0 and lo[1] > 0.930 and abs(x) < 0.70 and mat != "void":
        return "hatch"
    if lo[2] > 1.9 and lo[1] > 0.800 and abs(x) < 0.70 and hi[1] - lo[1] < 0.3:
        return "hatch"  # the upright face lifts with the glass: script, lock and all
    if abs(x) > 0.55 and lo[2] > -0.72 and hi[2] < 0.68 and hi[2] < 0.67:
        if mat == "glass" or (mat == "trim" and hi[2] - lo[2] > 1.1):
            return "door" + side
        if mat == "paint" and lo[1] > 0.25:
            return "door" + side
        if mat in ("rubber", "trim", "mirror", "void", "gloss", "chrome", "decal") and lo[1] > 0.40:
            return "door" + side
    return "body"


def share(kit, nodes, rule):
    for mat, ps in kit.parts.items():
        for p in ps:
            to = rule(mat, p)
            if to:
                nodes.setdefault(to, Kit(to)).add(mat, p)


def cut(p, keep):
    """The faces whose centre passes keep(centres)."""
    c = A([p.v[list(f)].mean(0) for f in p.f])
    ok = keep(c)
    used = np.unique(np.array([i for f, g in zip(p.f, ok) if g for i in f], int))
    at = np.full(len(p.v), -1)
    at[used] = np.arange(len(used))
    return Part(p.v[used], [tuple(at[list(f)]) for f, g in zip(p.f, ok) if g], p.n[used], None if p.uv is None else p.uv[used])


# ------------------------------------------------------------------ backs of the panels
def hood_loop(F):
    top = (5.6, F.b[-1] / 2)
    hl = line(F, HOODLINE, TOPV, top, 0.05, ar=(-2.2, -0.6))
    half = np.vstack([
        line(F, HOOD_LIP, TOPV, top, 0.05),
        line(F, [(-2.094, 0.434), (-1.888, 0.434, 0.0), (-1.864, 0.700)], TOPV, top),
        hl[::-1][F.ev(hl[::-1])[:, 2] > -1.858],
        line(F, [(-0.775, 0.720), (-0.800, 0.62), (-0.845, 0.40), (-0.862, 0.27), (-0.868, 0.0)], TOPV, top, 0.06),
    ])
    return np.vstack([half, flip_b(half, F)[::-1][1:-1]]), hl


def hood_inner(k, F, loop):
    top = (5.6, F.b[-1] / 2)
    inside = E._inset_loop(F, loop, 0.012)[0]
    k.add("paint", panel(F, inside, off=-0.013, gap=0, r=0, depth=0, da=0.03, db=0.03))
    k.parts["paint"][-1].f = [q[::-1] for q in k.parts["paint"][-1].f]
    k.parts["paint"][-1].n *= -1
    # pressed stiffeners stand out from it, with a felt pad between them
    def rib(pts, w, h=0.016, mirror=True):
        ab = line(F, pts, TOPV, top, 0.02)
        p = F.ev(ab) - F.normal(ab) * (0.013 + h / 2)
        k.add("paint", split(sweep(p, rrect(w, h, 0.005, 3), F.normal(ab)), 40), mirror=mirror)
    rib([(-2.05, 0.0), (-2.05, 0.20), (-2.045, 0.40)], 0.050)
    rib([(-0.915, 0.0), (-0.905, 0.25), (-0.870, 0.55)], 0.055)
    rib([(-1.82, 0.655), (-1.40, 0.665), (-0.88, 0.675)], 0.045)
    rib([(-2.03, 0.10), (-1.60, 0.28), (-0.92, 0.50)], 0.050)
    rib([(-1.84, 0.41), (-1.80, 0.52), (-1.79, 0.65)], 0.040)
    pad = F.find(roundpoly([(-1.86, 0.0), (-1.80, 0.105), (-1.62, 0.235, 0.05), (-1.02, 0.42, 0.04), (-0.985, 0.0)], closed=False, step=0.012), TOPV, top)
    pad = np.vstack([pad[:-1], flip_b(pad, F)[::-1][:-1]])
    q = panel(F, pad, off=-0.019, gap=0, r=0, depth=0, da=0.03, db=0.03)
    q.f, q.n = [f[::-1] for f in q.f], -q.n
    k.add("pad", q)
    for z, x in ((-1.70, 0.0), (-1.38, 0.0), (-1.08, 0.0), (-1.38, 0.18), (-1.10, 0.26), (-1.38, -0.18), (-1.10, -0.26)):
        c = F.find([(z, x)], TOPV, top)
        c, n = F.ev(c)[0], F.normal(c)[0]
        k.add("hard", I.Frame(c - n * 0.0195, -n, (0, 0, 1))(split(lathe([(0, 0.003), (0.007, 0.0025), (0.010, 0.0)], 16))))
    # striker
    k.add("steel", split(tube([(-0.022, 0.690, -2.045), (-0.022, 0.640, -2.045), (0.022, 0.640, -2.045), (0.022, 0.690, -2.045)], 0.0045, 10)))


def hatch_edge(C, L):
    """Right half of the tailgate's outline, from the roof to the middle of the lamp panel: points,
    surface normals and the way in towards the tailgate."""
    B = C.b[-1]
    lead = C.find(roundpoly([(1.048, 0.0), (1.051, 0.43), (1.057, 0.475), (1.066, 0.513), (1.080, 0.540), (1.100, 0.5525)], closed=False, step=0.010), TOPV, (9.8, B / 2))
    shut = E.shut_line(C)
    y = C.ev(shut)[:, 1]
    up = np.vstack([lead, shut[y > E.LID_FOOT + 0.002]])
    foot = E.lid_outline(C, L)[2]
    P, N = np.vstack([C.ev(up), L.ev(foot)]), np.vstack([C.normal(up), L.normal(foot)])
    t = np.gradient(P, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9
    side = np.cross(N, t)
    side *= np.sign(side[len(lead) + 40] @ A([-1.0, 0, 0]))
    return P, N, side, len(lead), len(up)


def load_opening(P, n):
    """Edge of the hole in the body, right half: along the rails, then round a corner in front of the lamp panel."""
    z = np.linspace(1.112, 1.86, 60)
    x = np.interp(z, P[:n, 2], P[:n, 0]) - 0.034
    y0 = lambda q: np.interp(q, P[:n, 2], P[:n, 1]) - 0.045
    plan = roundpoly([(x[-1], 1.86), (x[-1] - 0.012, 2.128, 0.135), (0.0, 2.142)], closed=False, step=0.008)
    plan = np.vstack([np.column_stack([x, z])[:-1], plan])
    drop = smoothstep(1.84, 2.125, plan[:, 1])
    y = y0(np.minimum(plan[:, 1], 2.05))
    return np.column_stack([plan[:, 0], y * (1 - drop) + 0.817 * drop, plan[:, 1]])


def along(P, n):
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    return np.column_stack([np.interp(np.linspace(0, s[-1], n), s, P[:, i]) for i in range(3)])


def hatch_frame(nodes, C):
    L = E.lid_surface(C)
    P, N, side, n0, n1 = hatch_edge(C, L)
    k, h = nodes["body"], nodes["hatch"]
    hole = load_opening(P[:n1], n1)
    # ---- body: a painted ledge from the shut line in to the opening
    lead = slice(0, n0 + 1)
    r = [P - N * a + side * b for a, b in ((0.012, -0.004), (0.038, -0.002), (0.040, 0.030), (0.022, 0.034))]
    k.add("paint", strip(*[q[lead] for q in r]), mirror=True)
    # stations on both edges: along the rail, round the corner, along the lamp panel
    ze = 1.86
    i = int(np.argmax((P[:, 2] > ze) & (np.arange(len(P)) > n0)))
    j = int(np.argmax(hole[:, 2] > ze))
    bend = lambda q: int(np.argmin(np.abs((q[:, 0] - 0.0) / 0.60 - (q[:, 2] - 1.55) / 0.52) + 9 * (q[:, 2] < 1.95)))
    m = bend(hole)
    rim = lambda a, b: P - N * a + side * b
    low = np.zeros((len(P), 3))
    low[n1:, 1] = -0.008  # tucked under the top of the lamp panel
    outer = [rim(0.010, -0.004) + low, rim(0.030, -0.003) + low]
    pick = lambda q, cuts: np.vstack([along(q[a : b + 1], c)[:-1] for a, b, c in cuts] + [q[-1:]])
    rows = [pick(q, ((n0, i, 60), (i, n1 - 1, 40), (n1 - 1, len(P) - 1, 60))) for q in outer]
    inner = pick(hole, ((0, j, 60), (j, m, 40), (m, len(hole) - 1, 60)))
    for q in rows:
        q[-1, 0] = 0
    span = [rows[1] + (inner - rows[1]) * t - A([0, 0.010 * np.sin(np.pi * t), 0]) for t in np.linspace(0, 1, 9)[1:]]
    ledge = Grid(np.stack([rows[1], *span], 1)).orient((0.7, 0.5), (0, 1, 0))
    k.add("paint", skin(ledge, 200, 14), mirror=True)
    k.add("paint", strip(*rows), mirror=True)
    # the opening's flange carries the weatherstrip
    seal = np.vstack([r[3][: n0 + 1], along(hole, 220)[4:]])
    seal[-1, 0] = 0
    ring = np.vstack([seal, (seal * A([-1, 1, 1]))[::-1][1:-1]])
    k.add("rubber", split(sweep(ring + A([0, 0.006, 0]), rrect(0.013, 0.021, 0.006, 4), (0, 1, 0), closed=True), 60))
    # trim from there down to the load floor
    o = along(hole[j:], 90)
    o[-1, 0] = 0
    fall = [np.column_stack([o[:, 0] + 0.004 * t, o[:, 1] + (0.712 - o[:, 1]) * t, o[:, 2] + 0.006 * t]) for t in np.linspace(0, 1, 7)]
    wall = Grid(np.stack(fall, 1)).orient((0.9, 0.5), (0, 0, -1))
    k.add("hard", skin(wall, 120, 8), mirror=True)
    k.add("steel", rbox(0.080, 0.016, 0.034, 0.003, 2).move(0, 0.815, 2.160))
    k.add("void", rbox(0.026, 0.004, 0.020, 0.001, 1).move(0, 0.8225, 2.160))
    for x in (0.60, -0.60):  # rubber stops
        k.add("rubber", turned([(0, 0.016), (0.008, 0.015), (0.011, 0.010), (0.011, 0.0)], (x, 0.822, 2.128), "y", 20))
    # ---- tailgate: returned edge and lining
    q = [P - N * a + side * b for a, b in ((0.013, 0.006), (0.026, 0.020))]
    h.add("paint", strip(*q), mirror=True)
    shut = E.shut_line(C)
    seam, turn = E.lid_seam(C, shut)
    lead = C.find(roundpoly([(1.048, 0.0), (1.051, 0.43), (1.057, 0.475), (1.066, 0.513), (1.080, 0.540), (1.100, 0.5525)], closed=False, step=0.010), TOPV, (9.8, C.b[-1] / 2))
    both_ = lambda q: np.vstack([q[:-1], flip_b(q, C)[::-1][:-1]])
    glass = [(1.100, 0.0), (1.100, 0.492, 0.03), *[(z, E.GLASS_X(z)) for z in (1.27, 1.36, 1.47, 1.60, 1.70, 1.80)], (1.985, 0.632, 0.05), (2.008, 0.0)]
    g = both_(C.find(roundpoly(glass, closed=False, step=0.012), TOPV, (9.8, C.b[-1] / 2)))
    edge = both_(np.vstack([lead, shut[: turn + 1], seam[::-1][1:]]))
    a = panel(C, E._inset_loop(C, edge, 0.018)[0], [E._inset_loop(C, g, 0.016)[0]], off=-0.026, gap=0, hole_gap=0, r=0, depth=0, da=0.03, db=0.03)
    top, down, foot = E.lid_outline(C, L)
    half = np.vstack([top, down, foot])
    skirt = np.vstack([half, (half * A([-1, 1]))[::-1][1:-1]])
    # it reaches forward under the seam to meet the other lining
    b = panel(L, E._inset_loop(L, skirt, 0.018)[0], off=-0.026, gap=0, r=0, depth=0, da=0.03, db=0.03)
    for p in (a, b):
        p.f, p.n = [f[::-1] for f in p.f], -p.n
        h.add("pillar", p)
    joint = C.ev(np.vstack([flip_b(seam, C)[::-1], seam[1:]])) - A([0, 0.0275, 0])
    h.add("pillar", split(sweep(joint[3:-3], rrect(0.052, 0.005, 0.002, 2), (0, 1, 0)), 50))
    h.add("steel", split(tube([(-0.020, 0.868, 2.168), (-0.020, 0.834, 2.162), (0.020, 0.834, 2.162), (0.020, 0.868, 2.168)], 0.0045, 10)))


# ------------------------------------------------------------------ retractable lamps
def lamp(k, s, pivot=None, shift=(0, 0, 0), cheeks=(0.4425, 0.6935), drop=(0.0, 0.020), brow=(0.097, 0.077)):
    """One 200 x 142 mm sealed beam in a black frame under its cover, built raised and then folded away.
    The glass is only a shape here: the BEAM finish in finishes.ts draws its ribs, mirror and bulb."""
    raised = Kit("lamp")
    fr = I.Frame((0.568, 0.748, -2.090), (0, 0, -1))  # its x runs towards the middle of the car
    out = roundpoly([(0.122, brow[0], 0.006), (-0.122, brow[1], 0.006), (-0.122, -0.080, 0.014), (0.122, -0.080, 0.014)], step=0.01)
    raised.add("trim", fr(I.slab(out, 0.004, 0.034, [rrect(0.207, 0.149, 0.031, 6)], da=0.03)))
    inner = rrect(0.207, 0.149, 0.031, 6)
    ring = lambda z: np.column_stack([inner, np.full(len(inner), z)])
    raised.add("trim", fr(strip(ring(-0.002), ring(-0.030), closed=True)))
    dome = lambda ab: 0.009 * (1 - (ab[:, 0] / 0.1) ** 2) * (1 - (ab[:, 1] / 0.071) ** 2)
    raised.add("headlamp", fr(I.slab(rrect(0.200, 0.142, 0.028, 6), 0.004, 0.014, da=0.008, offset=dome), dz=0.004))
    for x, y in ((0.0, 0.0665), (-0.064, -0.0665), (0.064, -0.0665)):  # aiming studs moulded into the rim
        raised.add("clearlens", fr(split(lathe([(0, 0.0045), (0.0026, 0.0045), (0.0038, 0.0032), (0.0044, 0.0)], 14)), x, y, 0.0036))
    # the cover's painted cheeks, each with a black plate held by two screws
    for x, d, drop in ((cheeks[0], -1, drop[0]), (cheeks[1], 1, drop[1])):
        cheek = [(-2.099, 0.850 - drop, 0.003), (-2.057, 0.838 - drop, 0.02), (-1.958, 0.790 - drop, 0.02), (-1.893, 0.757 - drop, 0.003), (-1.893, 0.722 - drop / 2, 0.004), (-1.985, 0.670, 0.004), (-2.060, 0.670, 0.004)]
        raised.add("paint", I.body(cheek, min(x, x - 0.003 * d), max(x, x - 0.003 * d), 0.0012))
        plate = [(-2.090, 0.834 - drop, 0.003), (-2.052, 0.824 - drop, 0.02), (-1.994, 0.796 - drop, 0.008), (-1.972, 0.768 - drop, 0.008), (-1.972, 0.668, 0.004), (-2.090, 0.668, 0.004)]
        raised.add("trim", I.body(plate, min(x, x + 0.002 * d), max(x, x + 0.002 * d), 0.0009))
        for z, y in ((-2.034, 0.782 - drop), (-1.990, 0.754 - drop)):
            screw = I.Frame((x + 0.0018 * d, y, z), (d, 0, 0))
            raised.add("steel", screw(split(lathe([(0, 0.0012), (0.0028, 0.0012), (0.0032, 0.0016), (0.0050, 0.0014), (0.0062, 0.0)], 18))))
    raised.add("under", rbox(0.236, 0.088, 0.030, 0.004, 2).move(0.568, 0.720, -1.985))
    R, c = rot((1, 0, 0), -LAMP), A(pivot or HINGES["lampR"][0])
    for m, ps in raised.parts.items():
        for p in ps:
            q = p.move(*shift).move(*-c).xf(R, c)
            k.add(m, q if s > 0 else q.mirror())


def lamp_wells(k, F):
    v = []
    for x0, x1, y0, y1, z0, z1 in ((0.437, 0.700, 0.45, 0.628, -2.094, -1.870),):
        a = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
        v.append(strip([(x, y1 if z < -2 else 0.735, z) for x, z in a], [(x, y0, z) for x, z in a], closed=True))
        v.append(strip([(x0, y0, z0), (x1, y0, z0)], [(x0, y0, z1), (x1, y0, z1)]))
    k.add("under", *v, mirror=True)
    # black lip round the front of the opening, just below the closed cover
    top = (5.6, F.b[-1] / 2)

    def edge(pts, n=70):
        p = roundpoly(pts, closed=False, step=0.004)
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        q = np.linspace(0, s[-1], n)
        ab = F.find(np.column_stack([np.interp(q, s, p[:, 0]), np.interp(q, s, p[:, 1])]), TOPV, top)
        return F.ev(ab), F.normal(ab)

    a, na = edge([(-1.985, 0.4345), (-2.1165, 0.4345, 0.014), (-2.1010, 0.6995, 0.014), (-1.985, 0.7005)])
    b, nb = edge([(-1.985, 0.4390), (-2.0935, 0.4390, 0.012), (-2.0800, 0.6965, 0.012), (-1.985, 0.6975)])
    m = (a + b) / 2 - (na + nb) * 0.0085
    k.add("trim", strip(a - na * 0.017, m, b - nb * 0.021, b - nb * 0.026, b - A([0, 0.060, 0])), mirror=True)


# ------------------------------------------------------------------ all together
def assemble(car, shell, F, C, glass):
    """Returns {node: (kit, matrix)}, each hinged node still closed. Cabin finishes go to *_in nodes."""
    finishes()
    nodes = {"body": Kit("body")}
    share(shell, nodes, owner)
    loop, hl = hood_loop(F)
    b = nodes["body"]
    hood_inner(nodes["hood"], F, loop)
    doors = parts.Doors(C, E.DOOR_F, E.DOOR_R, lambda z: 0.878)
    parts.door_edges(nodes, doors)
    parts.jambs(b, doors)
    hatch_frame(nodes, C)
    flap = C.find(E.FUEL, SY, (3, 7))
    parts.fuel_filler(b, nodes["fuel"], C, flap, HINGES["fuel"])
    lamp(nodes["lampR"], 1)
    lamp(nodes["lampL"], -1)
    lamp_wells(b, F)
    bay.shell(b, F, hl)
    nodes["fan"] = Kit("fan")
    tuning.dress("mk2", nodes, bay, nodes["fan"])
    tuning.tips(nodes)
    # the cabin, with the door trims hung on the doors
    cab, trims = Kit("cabin"), Kit("doors")
    I.doors(trims)
    whole, I.doors = I.doors, lambda k: None
    moving = I.assemble(cab, C, glass)
    I.doors = whole
    # the trim panels follow the outline of the door they are clipped to
    rim = Polygon(np.vstack([parts.door_loop(doors, -0.007), [(0.61, 1.4), (-0.68, 1.4)]])).buffer(0)
    for ps in trims.parts.values():
        for p in ps:
            for i in np.flatnonzero(~shapely.contains_xy(rim, p.v[:, 2], p.v[:, 1])):
                q = rim.exterior.interpolate(rim.exterior.project(shapely.Point(p.v[i, 2], p.v[i, 1])))
                p.v[i, 2], p.v[i, 1] = q.x, q.y
    share(trims, nodes, lambda m, p: "door" + ("R" if p.v[:, 0].mean() > 0 else "L") + "_in")
    # the lining stops at the hatch opening
    B = C.b[-1]
    edge = C.ev(np.column_stack([np.linspace(1.05, 2.08, 60), np.full(60, E.RAIL)]))

    def outside(c):
        half = np.interp(c[:, 2], edge[:, 2], np.abs(edge[:, 0])) + 0.010
        return ~((c[:, 2] > 1.085) & (np.abs(c[:, 0]) < half) & (c[:, 1] > 0.92))

    # and its rail under each side window belongs to the door
    sill = lambda c: (np.abs(c[:, 0]) > 0.62) & (c[:, 1] < 0.945) & (c[:, 2] > -0.50) & (c[:, 2] < 0.600)
    kept = []
    for p in cab.parts["pillar"]:
        for s, d in ((1, "doorR_in"), (-1, "doorL_in")):
            q = cut(p, lambda c: sill(c) & (c[:, 0] * s > 0))
            if len(q.f):
                nodes[d].add("pillar", q)
        q = cut(p, lambda c: outside(c) & ~sill(c))
        if len(q.f):
            kept.append(q)
    cab.parts["pillar"] = kept
    # the tail trim ends where the tailgate opens, lower than the one the race car has
    cab.parts["hard"] = [p for p in cab.parts["hard"] if p.v[:, 2].min() < 2.05]
    parts.load_bay(cab)
    for x in (I.XD, -I.XD):
        parts.seat_pocket(cab, x, (0.555, 0.3085), (0.800, 0.4070))
    nodes["cabin"] = cab
    tuning.trunk(nodes, -0.30, 1.86)
    out = {n: (k, np.eye(4)) for n, k in nodes.items()}
    out.update(moving)
    return out


def swing(node, share=1.0, hinges=HINGES):
    """World matrix of a hinged node opened by a share of its full angle."""
    base = node.removesuffix("_in")
    M = np.eye(4)
    if base in hinges:
        c, axis, deg = hinges[base]
        M[:3, :3] = rot(axis, deg * share)
        M[:3, 3] = A(c) - M[:3, :3] @ A(c)
    return M
