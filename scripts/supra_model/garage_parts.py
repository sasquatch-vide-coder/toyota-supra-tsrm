"""What every car in the garage shares once it is opened up: door edges and jambs, the fuel filler
behind its flap, and the load bay behind the rear seat."""
import numpy as np
from shapely.geometry import Polygon
from lib import *
from surfaces import *
import interior as I
from exterior import SY
from bay import curve, lead, spun, sticker, strip, turned


def clip(p, field):
    """What is left of a part where field(points) is above zero, cut straight through its faces."""
    d = field(p.v)
    v, n, f, made = list(p.v), list(p.n), [], {}

    def edge(i, j):
        key = (min(i, j), max(i, j))
        if key not in made:
            a, b = key
            t = d[a] / (d[a] - d[b])
            made[key] = len(v)
            v.append(p.v[a] + (p.v[b] - p.v[a]) * t)
            m = p.n[a] + (p.n[b] - p.n[a]) * t
            n.append(m / (np.linalg.norm(m) + 1e-12))
        return made[key]

    for q in p.f:
        ok = [d[i] > 0 for i in q]
        if all(ok):
            f.append(q)
        elif any(ok) and np.ptp(p.v[list(q)], axis=0).max() > 0.5:  # a wide face goes whole, to where its middle lies
            if field(p.v[list(q)].mean(0)[None])[0] > 0:
                f.append(q)
        elif any(ok):
            out = []
            for i, j in zip(q, q[1:] + q[:1]):
                if d[i] > 0:
                    out.append(i)
                if (d[i] > 0) != (d[j] > 0):
                    out.append(edge(i, j))
            if len(out) > 2:
                f.append(tuple(out))
    used = np.unique([i for q in f for i in q]).astype(int)
    at = np.full(len(v), -1)
    at[used] = np.arange(len(used))
    return Part(A(v)[used], [tuple(at[list(q)]) for q in f], A(n)[used]) if f else Part(np.zeros((0, 3)), [], np.zeros((0, 3)))


# ------------------------------------------------------------------ doors
class Doors:
    """Where a car's doors are cut: front and rear shut lines as (z, y), top(z) of the painted skin,
    and br (and ar), the part of the cabin surface C they lie on."""

    def __init__(self, C, front, rear, top, br=(0, 9.5), hinges=(0.42, 0.74), latch=0.655, sill=0.3035, waist=0.800, ar=None, plate=(1.12, -0.02)):
        self.C, self.front, self.rear, self.top, self.br, self.ar, self.plate = C, front, rear, top, br, ar, plate
        self.hinges, self.latch, self.sill, self.waist = hinges, latch, sill, waist
        self.z0, self.z1 = max(p[0] for p in front if p[1] < 0.8 and p[1] > 0.5), min(p[0] for p in rear if 0.6 < p[1] < 0.8)


def door_loop(D, grow=0.0):
    """Outline of the painted door skin in side view, front top corner first, round the bottom to the rear."""
    f = smoothline(D.front, 0.025)
    r = smoothline(D.rear, 0.018)
    poly = Polygon(np.vstack([f, r[::-1]])).buffer(grow, join_style=1)
    q = A(poly.exterior.coords)[:-1]
    q = q[q[:, 1] < D.top(q[:, 0])]
    # the open run begins at the front top corner
    d = np.linalg.norm(q - np.roll(q, 1, 0), axis=1)
    q = np.roll(q, -int(np.argmax(d)), 0)
    if q[0, 0] > 0:
        q = q[::-1]
    return smoothline([tuple(x) for x in q], 0.006, 0.012)


def on_skin(D, zy, depth):
    ab = D.C.find(zy, SY, D.br, D.ar)
    return D.C.ev(ab) - D.C.normal(ab) * depth


def door_edges(nodes, D):
    q = door_loop(D, -0.004)
    skin_ = on_skin(D, q, 0.010)
    mid = skin_.copy()
    mid[:, 0] = np.minimum(mid[:, 0] - 0.014, D.waist)
    lip = np.column_stack([np.full(len(q), 0.741), q[:, 1], q[:, 0]])
    c = lip.mean(0)
    lip[:, 1:] = c[1:] + (lip[:, 1:] - c[1:]) * 0.985
    band = strip(skin_, mid, lip)
    for s, p in (("R", band), ("L", band.mirror())):
        d = nodes["door" + s]
        d.add("paint", p)
        m = 1 if s == "R" else -1
        d.add("rubber", split(sweep(lip * A([m, 1, 1]) + A([0.004 * m, 0, 0]), circle(0.0055, 8), (1, 0, 0)), 60))
        # latch, check strap and hinges
        y, z = D.latch, np.interp(D.latch, *A(sorted((p[1], p[0]) for p in D.rear)).T) - 0.0105
        d.add("steel", rbox(0.034, 0.085, 0.006, 0.002, 2).move(0.772 * m, y, z))
        d.add("void", rbox(0.016, 0.030, 0.007, 0.001, 1).move(0.768 * m, y, z + 0.0005))
        for h in (*D.hinges, 0.58):
            f = np.interp(h, *A(sorted((p[1], p[0]) for p in D.front)).T)
            size, x, back = ((0.012, 0.018, 0.075), 0.752, 0.030) if h == 0.58 else ((0.030, 0.060, 0.050), 0.775, 0.002)
            d.add("steel", rbox(*size, 0.003, 2).move(x * m, h, f - back))


def jambs(k, D):
    """Painted aperture behind each door, its weatherstrip, striker and sill plate."""
    q = door_loop(D, 0.006)
    skin_ = on_skin(D, q, 0.011)
    step = skin_.copy()
    step[:, 0] = 0.752
    c = A([0, 0.58, -0.02])
    tuck = np.column_stack([np.full(len(q), 0.722), q[:, 1], q[:, 0]])
    tuck[:, 1:] = c[1:] + (tuck[:, 1:] - c[1:]) * 1.004
    k.add("paint", strip(skin_, step, tuck), mirror=True)
    seal = tuck.copy()
    seal[:, 1:] = c[1:] + (seal[:, 1:] - c[1:]) * 0.972
    k.add("rubber", split(sweep(seal, circle(0.009, 10), (1, 0, 0)), 60), mirror=True)
    inner = np.column_stack([np.full(len(q), 0.700), *(seal[:, 1:].T)])
    k.add("paint", strip(tuck, seal, inner), mirror=True)
    k.add("trim", rbox(0.072, 0.008, D.plate[0], 0.003, 2).move(0.752, D.sill, D.plate[1]), mirror=True)
    for z in np.linspace(-0.43, 0.43, 9) * D.plate[0] + D.plate[1]:
        k.add("chrome", turned([(0, 0.0012), (0.005, 0.0012), (0.006, 0)], (0.752, D.sill + 0.004, z), "y", 14), mirror=True)
    z = np.interp(D.latch, *A(sorted((p[1], p[0]) for p in D.rear)).T) - 0.002
    k.add("steel", split(tube([(0.752, D.latch, z), (0.752, D.latch, z - 0.020), (0.780, D.latch, z - 0.020), (0.780, D.latch, z)], 0.0045, 10)), mirror=True)


# ------------------------------------------------------------------ fuel filler
def fuel_filler(body, flap, S, loop, hinge, deep=0.070, label=True):
    """Pocket, neck and cap behind the flap, and the inside of the flap with its gooseneck.
    loop is the flap's outline on S; hinge is its (pivot, axis, angle), set ahead of the opening so
    the flap swings clear of the panel."""
    p, n = S.ev(loop), S.normal(loop)
    c, m = p.mean(0), n.mean(0)
    m /= np.linalg.norm(m)
    pull = lambda t, d: c + (p - c) * t - n * d
    back = c + (p - c) * 0.965
    back = back - np.outer((back - c) @ m + deep, m)  # flat floor
    body.add("paint", strip(pull(1.018, 0.009), pull(1.012, 0.013), pull(0.985, 0.022), back, closed=True))
    k = len(back)
    body.add("paint", split(Part(np.vstack([back, back.mean(0)]), [(i, (i + 1) % k, k) for i in range(k)])))
    fr = I.Frame(back.mean(0), m)  # x forwards, y up, z out of the car
    at = (-0.022, -0.006)
    neck = lambda mat, prof, k=36: body.add(mat, fr(split(lathe(prof, k)), *at))
    neck("rubber", [(0.050, 0.0), (0.050, 0.004), (0.046, 0.008), (0.040, 0.009), (0.040, 0.012), (0.034, 0.014)])
    neck("cad", [(0.0335, 0.0), (0.0335, 0.020), (0.030, 0.021)])
    neck("hard", [(0.0385, 0.019), (0.0390, 0.021), (0.0390, 0.032), (0.0370, 0.035), (0.024, 0.036), (0, 0.036)], 48)
    for i in range(24):
        a = i * math.pi / 12
        body.add("hard", fr(rbox(0.0030, 0.0026, 0.011, 0.0008, 1).xf(rot((0, 0, 1), math.degrees(a))).move(0.0392 * math.cos(a), 0.0392 * math.sin(a), 0.0265), *at))
    body.add("hard", fr(rbox(0.060, 0.013, 0.013, 0.004, 3).xf(rot((0, 0, 1), 28)), *at, 0.041))
    lead(body, [tuple(fr.at(at[0] - 0.030, at[1] - 0.022, 0.024)), tuple(fr.at(-0.066, -0.034, 0.018)), tuple(fr.at(-0.082, -0.036, 0.004))], 0.0022, "hard")
    body.add("void", fr(split(lathe([(0, 0.0012), (0.0055, 0.0010), (0.0065, 0.0)], 14)), 0.060, -0.046, 0.0))
    # latch on the rear wall
    body.add("hard", fr(rbox(0.016, 0.026, 0.020, 0.003, 2), -0.094, 0.004, deep - 0.030))
    # inside of the flap: a pressed panel, a bead round it, a catch and the usual label
    from exterior import _inset_loop
    inner = _inset_loop(S, loop, 0.005)[0]
    q = panel(S, inner, off=-0.0085, gap=0, r=0, depth=0, da=0.02, db=0.02)
    q.f, q.n = [f[::-1] for f in q.f], -q.n
    flap.add("paint", q)
    for d, w in ((0.011, 0.006), (0.030, 0.005)):
        b = _inset_loop(S, loop, d)[0]
        flap.add("paint", split(sweep(S.ev(b) - S.normal(b) * 0.0095, rrect(w, 0.0040, 0.0016, 2), S.normal(b), closed=True), 50))
    fl = I.Frame(c - m * 0.0095, -m)  # x to the rear
    flap.add("steel", fl(rbox(0.004, 0.018, 0.016, 0.001, 1), 0.086, 0.004, 0.007), fl(rbox(0.012, 0.018, 0.003, 0.001, 1), 0.082, 0.004, 0.014))
    if label:
        sticker(flap, I.Frame(fl.at(0.022, 0.004, 0.0004), -m), 0.066, 0.034, "decalfill", 3, 21)
    for y in (0.050, -0.050):
        flap.add("rubber", fl(split(lathe([(0, 0.006), (0.004, 0.005), (0.005, 0.0)], 12)), 0.078, y, 0.0))
    # gooseneck, bent round the edge of the opening
    H, axis = A(hinge[0], float), A(hinge[1], float) / np.linalg.norm(hinge[1])
    front = p[np.argmin(np.abs(p[:, 1] - H[1]) + 10 * (p[:, 2] > c[2]))]
    z = lambda d: front[2] + d
    path = curve([tuple(H), (H[0] - 0.030, H[1], H[2] - 0.004), (H[0] - 0.045, H[1], H[2] + 0.012), (H[0] - 0.045, H[1], z(0.016)), (H[0] - 0.030, H[1], z(0.030)), tuple(A([front[0], front[1], z(0.040)]) - m * 0.013), tuple(A([front[0], front[1], z(0.074)]) - m * 0.012)], 34)
    path[:, 0] = np.minimum(path[:, 0], front[0] - 0.011)
    flap.add("cad", split(sweep(path, rrect(0.0045, 0.030, 0.002, 2), axis), 40))
    flap.add("cad", fl(rbox(0.030, 0.044, 0.003, 0.001, 1), -0.030, 0, 0.0018))
    spun(flap, "cad", [(0, -0.021), (0.0055, -0.021), (0.0055, 0.021), (0, 0.021)], H, axis, 14)
    near = [(i.min() - 1.5 * np.ptp(i), i.max() + 1.5 * np.ptp(i)) for i in loop.T[:2]]
    for q in flap.parts["cad"]:  # all of it stays under the paint
        q.v[:, 0] = np.minimum(q.v[:, 0], S.ev(S.find(q.v[:, [2, 1]], SY, near[1], near[0]))[:, 0] - 0.005)


# ------------------------------------------------------------------ load bay
FOOT, HEAD = (0.7165, 1.272), (0.888, 1.306)  # (y, z) of the rear seat's back, bottom and top


def load_bay(cab, floor=0.7155, end=2.04, half=0.545, strips=((0.0, 1.31, 1.53), (0.20, 1.31, 1.53), (0.0, 1.555, 1.99), (0.22, 1.555, 1.99), (0.43, 1.76, 1.99)), straps=True, hump=(0.470, 0.735, 0.104), run=lambda z: 1 - smoothstep(1.52, 1.84, z), mat="carpet", trim=True):
    """Carpeted backs on the two halves of the rear seat, wheel humps, wear strips and luggage straps.
    Takes out the plain sheets that do for the race car, where nobody sees them from behind."""
    lean = lambda y: FOOT[1] + (y - FOOT[0]) * (HEAD[1] - FOOT[1]) / (HEAD[0] - FOOT[0])
    keep = []
    for p in cab.parts["carpet"]:
        lo, hi = p.v.min(0), p.v.max(0)
        board = len(p.v) < 12 and lo[2] > 1.2 and lo[2] < 1.3
        pad = min(abs(lo[0]), abs(hi[0])) > 0.5 and lo[2] > 1.05 and hi[2] < 1.85
        if not (board or pad):
            keep.append(p)
    cab.parts["carpet"] = keep
    # the padding ends flat against the boards
    for p in cab.parts["leather"]:
        if p.v[:, 2].min() > 1.0:
            low = p.v[:, 1] < HEAD[0]
            p.v[low, 2] = np.minimum(p.v[low, 2], lean(p.v[low, 1]) - 0.012)
    n = A([0, -(HEAD[1] - FOOT[1]), HEAD[0] - FOOT[0]])
    tall = np.linalg.norm(n)
    wide = half - 0.007
    for s in (1, -1):
        fr = I.Frame((s * (0.007 + wide / 2), (FOOT[0] + HEAD[0]) / 2, (FOOT[1] + HEAD[1]) / 2), n)
        cab.add("carpet", fr(I.slab(rrect(wide, tall, 0.016, 5), 0.005, 0.016, da=0.03)))
        cab.add("alu" if trim else "hard", fr(rbox(wide - 0.040, 0.0085, 0.0026, 0.001, 1), 0, tall / 2 - 0.0125, 0.0008))
        cab.add("hard", fr(rbox(wide - 0.030, 0.0125, 0.0016, 0.0005, 1), 0, tall / 2 - 0.0125, 0.0006))
        # release at the outer corner and the striker it holds
        x = s * (wide / 2 - 0.034)
        cab.add("hard", fr(rbox(0.044, 0.026, 0.012, 0.004, 3), x, tall / 2 - 0.036, 0.004), fr(rbox(0.024, 0.012, 0.010, 0.003, 2), x, tall / 2 - 0.034, 0.011))
        cab.add("steel", fr(split(tube([(0, 0, 0), (0.030, 0, 0), (0.030, 0.018, 0), (0, 0.018, 0)], 0.003, 8)), x if s > 0 else x - 0.030, tall / 2 - 0.045, 0.004))
    cab.add("hard", rbox(0.030, 0.160, 0.004, 0.001, 1).move(0, 0.800, 1.262))
    # carpet over the wheelhouses, rising out of the floor
    x0, x1, h = hump
    z, u = np.linspace(1.262, 1.86, 60), np.linspace(0, 1, 34)
    Z, U = np.meshgrid(z, u, indexing="ij")
    rise = smoothstep(0.0, 0.55 if trim else 0.30, U) * run(Z) * (0.94 + 0.06 * U)
    X = x0 + (x1 - x0) * U + 0.10 * smoothstep(1.52, 1.84, Z) * (1 - U)
    g = Grid(np.stack([X, floor + 0.0006 + h * rise, Z], -1)).orient((0.4, 0.5), (0, 1, 0))
    top = skin(g, 60, 34)
    cab.add(mat, top, top.mirror())
    foot = np.stack([X[:, 3], floor + 0.002 + h * rise[:, 3], z], -1)
    cab.add("piping" if trim else "hard", split(sweep(foot, rrect(0.0055, 0.0030, 0.0012, 2)), 60), mirror=True)
    for s in (1, -1) if trim else ():  # rubber rests for the luggage cover
        cab.add("hard", split(lathe([(0, 0.030), (0.011, 0.029), (0.016, 0.024), (0.022, 0.0)], 24, "y")).move(s * (x1 - 0.075), floor + h * 0.985, 1.37))
    for x, a, b in strips:
        for s in (1, -1) if x else (1,):
            b_ = min(b, end - 0.03)
            cab.add("rubber", rbox(0.0150, 0.0030, b_ - a, 0.0010, 1).move(x * s, floor + 0.0014, (a + b_) / 2))
            for d in (-0.0052, 0.0, 0.0052):
                cab.add("alu" if d else "hard", rbox(0.0018, 0.0018, b_ - a - 0.004, 0.0005, 1).move(x * s + d, floor + 0.0034, (a + b_) / 2))
    if straps:
        for s in (1, -1):
            t = np.linspace(0, 1, 26)
            line = np.stack([s * (0.235 - 0.215 * t), floor + 0.0052 + 0.004 * np.sin(np.pi * t * 3) ** 2, 1.45 + (end - 0.065 - 1.45) * t], -1)
            cab.add("belt", split(sweep(line, rrect(0.026, 0.0016, 0.0005, 1)), 60))
            cab.add("hard", rbox(0.046, 0.006, 0.018, 0.002, 2).move(s * 0.235, floor + 0.004, 1.448))
        cab.add("steel", rbox(0.070, 0.005, 0.022, 0.001, 1).move(0, floor + 0.007, end - 0.066))


def seat_pocket(cab, x, low, high, w=0.36):
    """Map pocket on the back of a front seat. low and high are (y, z) on the shell behind it."""
    n = A([0, -(high[1] - low[1]), high[0] - low[0]])
    tall = np.linalg.norm(n)
    fr = I.Frame((x, (low[0] + high[0]) / 2, (low[1] + high[1]) / 2), n)
    cab.add("insert", fr(I.slab(rrect(w, tall, 0.022, 5), 0.005, 0.010, da=0.03, offset=lambda ab: 0.010 * np.maximum(0, 1 - (2 * ab[:, 0] / w) ** 2) * (0.5 + ab[:, 1] / tall)), dz=0.009))
    cab.add("piping", fr(split(tube([(-w / 2 + 0.012, 0, 0), (0, 0.004, 0.012), (w / 2 - 0.012, 0, 0)], 0.0035, 8), 60), 0, tall / 2 - 0.010, 0.010))
