"""P-type 14x7 alloy with a 225/60R14 radial. Built facing +z, axle through the origin."""
import numpy as np
from lib import *

R = 0.3128


# Section from the outer bead over the tread to the inner bead: (radius, z).
SIDE = [(0.181, 0.0880), (0.188, 0.0935), (0.1945, 0.0975), (0.2005, 0.1030), (0.2045, 0.1078), (0.2065, 0.1068), (0.222, 0.1110), (0.243, 0.1128), (0.262, 0.1115), (0.2635, 0.1127), (0.2655, 0.1112), (0.281, 0.1068), (0.293, 0.1005), (0.3015, 0.0935)]


def tire(k, R=R, side=SIDE, shoulder=0.3055, words=(("RADIAL  GT", 0.0165, 0.236), ("P225/60R14  91H", 0.0095, 0.232)), n=66, wide=1.0):
    """wide scales the width of the tread."""
    k.add("tire", split(lathe(side + [(shoulder, 0.0885 * wide)], 96), 30))
    k.add("tire", split(lathe([(r, -z) for r, z in side[::-1]], 64), 30))
    face = lambda q: np.interp(q, [a for a, _ in side], [b for _, b in side]) + 0.0002
    for turn, (word, size, r_) in enumerate(words):
        for half in (0, 180):
            M = rot((0, 0, 1), half + 90 * turn)
            k.add("tire", split(arc_text(word, size, r_, face).xf(M), 30))
    # Tread: ribs separated by circumferential grooves, cut by angled sipes.
    crown = lambda z: R - 0.0065 * (abs(z) / 0.0885 / wide) ** 2.4
    ribs = [(a * wide, b * wide) for a, b in ((-0.0885, -0.0560), (-0.0485, -0.0215), (-0.0145, 0.0145), (0.0215, 0.0485), (0.0560, 0.0885))]
    parts = []
    for ri, (z0, z1) in enumerate(ribs):
        sh = ri in (0, 4)
        sk = {0: 0.10, 1: -0.45, 2: 0.55, 3: -0.45, 4: 0.10}[ri]
        zz = np.linspace(z0, z1, 4)
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            g = 0.0021 / R if not sh else 0.0017 / R
            top, bot = [], []
            for z in zz:
                sft = sk * (z - (z0 + z1) / 2) / R
                for a in np.linspace(a0 + g, a1 - g, 4):
                    top.append((crown(z), a + sft, z))
                    bot.append((crown(z) - 0.0075, a + sft, z))
            f, m = [], 4
            for x in range(3):
                for y in range(3):
                    f.append((x * m + y, x * m + y + 1, (x + 1) * m + y + 1, (x + 1) * m + y))
            ring = [0, 1, 2, 3, 7, 11, 15, 14, 13, 12, 8, 4]
            for q in range(12):
                a, b = ring[q], ring[(q + 1) % 12]
                f.append((a, a + 16, b + 16, b))
            v = A(top + bot)
            parts.append(Part(np.stack([v[:, 0] * np.cos(v[:, 1]), v[:, 0] * np.sin(v[:, 1]), v[:, 2]], -1), f))
    V, Fc, c = [], [], 0
    for p in parts:
        V.append(p.v)
        Fc += [tuple(i + c for i in q)[::-1] for q in p.f]
        c += len(p.v)
    k.add("tire", split(Part(np.vstack(V), Fc), 40))
    k.add("tire", split(lathe([(R - 0.0160, 0.0900 * wide), (R - 0.0078, 0.0880 * wide), (R - 0.0074, 0.0), (R - 0.0078, -0.0880 * wide), (R - 0.0160, -0.0900 * wide)], 96), 60))


def arc_text(text, size, radius, height, flip=False):
    """Raised sidewall lettering bent round the wheel centre."""
    from exterior import lettering

    p = lettering(text, size, 0.0012, spacing=1.12)
    s = -1 if flip else 1
    p.v[:, 1] -= size * 0.5
    r = radius + s * p.v[:, 1]
    a = s * (math.pi / 2 - p.v[:, 0] / radius)
    p.v = np.stack([r * np.cos(a), r * np.sin(a), height(r) + p.v[:, 2]], -1)
    return p


def rim(k):
    # Barrel and stepped lip, machined bright.
    lip = [(0.1955, 0.0975), (0.1975, 0.1015), (0.1965, 0.1040), (0.1935, 0.1045), (0.1905, 0.1036), (0.1882, 0.1008), (0.1852, 0.0990), (0.1815, 0.0984), (0.1798, 0.0968), (0.1788, 0.0938), (0.1715, 0.0905)]
    k.add("machined", split(lathe(lip[::-1], 96), 40))
    k.add("alloy", split(lathe([(0.176, -0.095), (0.168, -0.080), (0.163, -0.03), (0.163, 0.02), (0.1690, 0.0662), (0.1722, 0.0890)], 72), 40))
    # Four chevrons dish 18 mm towards the hub. A dark line follows the inside of
    # each one; the open gaps between them run down to the wheel nuts.
    r_arc = 0.1680
    bend = lambda r: (r - 0.050) / 0.0035  # the cone eases into the flat hub
    face = lambda r: 0.0915 - 0.228 * (r_arc - 0.050 - 0.0035 * np.logaddexp(0, bend(r)))
    arc = Point(0, 0).buffer(r_arc, 96)

    def turn(p, d):
        c, s = math.cos(math.radians(d)), math.sin(math.radians(d))
        return shapely.transform(p, lambda q: q @ A([[c, s], [-s, c]]))

    def wedge(x0, h0, angle, inset=0.0):
        """Opening along +x: a flat inner end, straight sides and the rim's own arc."""
        t = math.radians(angle)
        x, h = x0 + inset, h0 + inset * (math.tan(t) - 1 / math.cos(t))
        end = h + (0.2 - x) * math.tan(t)
        return Polygon([(x, -h), (0.2, -end), (0.2, end), (x, h)]).intersection(arc)

    soft = lambda p, r: p.buffer(-r).buffer(r, 6)
    gap = soft(wedge(0.0425, 0.0155, 8.5), 0.004)
    under, key, edge, pocket = (wedge(0.0890, 0.0225, 32, d) for d in (-0.0004, 0.0, 0.0030, 0.0066))

    class Face(Plane):
        def ev(self, ab, da=0, db=0):
            ab = A(ab, float).reshape(-1, 2)
            r = np.hypot(ab[:, 0], ab[:, 1]) + 1e-9
            sl = 0.228 / (1 + np.exp(-bend(r)))
            if da:
                return np.stack([np.ones(len(ab)), np.zeros(len(ab)), sl * ab[:, 0] / r], -1)
            if db:
                return np.stack([np.zeros(len(ab)), np.ones(len(ab)), sl * ab[:, 1] / r], -1)
            return np.stack([ab[:, 0], ab[:, 1], face(r)], -1)

        def normal(self, ab):
            n = np.cross(self.ev(ab, 1), self.ev(ab, 0, 1))
            return n / np.linalg.norm(n, axis=1, keepdims=True)

    S = Face((0, 0, 0), (1, 0, 0), (0, 1, 0))
    ring = lambda poly, st=0.004: roundpoly([tuple(p) for p in A(poly.exterior.coords)[:-1]], step=st)
    keys, gaps = [turn(key, 45 + 90 * i) for i in range(4)], [turn(gap, 90 * i) for i in range(4)]
    k.add("machined", panel(S, ring(Point(0, 0).buffer(0.1724, 96), 0.006), [ring(h) for h in keys + gaps], gap=0, r=0.0008, depth=0.0050, da=0.006, db=0.006, segs=2))

    def walls(hole, top, depths):
        o = ring(hole, 0.005)
        c, n, r0 = A(hole.centroid.coords[0]), len(o), np.hypot(*o.T)
        v = np.vstack([np.column_stack([c + (o - c) * s, face(r0) - top - d]) for d, s in depths])
        f = [(i + j * n, (i + 1) % n + j * n, (i + 1) % n + (j + 1) * n, i + (j + 1) * n) for j in range(len(depths) - 1) for i in range(n)]
        e = np.cross(v[f[0][1]] - v[f[0][0]], v[f[0][3]] - v[f[0][0]])
        k.add("alloy", split(Part(v, f if e[:2] @ (c - v[0, :2]) > 0 else [q[::-1] for q in f]), 40))

    for i in range(4):
        spin = lambda p: turn(p, 45 + 90 * i)
        k.add("groove", panel(S, ring(spin(under.difference(edge))), off=-0.0042, gap=0, r=0, depth=0, da=0.02, db=0.02))
        k.add("machined", panel(S, ring(spin(edge.difference(pocket))), off=-0.0012, gap=0, r=0.0006, depth=0.0060, da=0.02, db=0.02, segs=2))
        walls(spin(pocket), 0.0012, ((0.0005, 1.0), (0.014, 0.95), (0.040, 0.80)))
        walls(gaps[i], 0, ((0.0045, 1.0), (0.020, 0.98), (0.044, 0.93)))
    # Hub: the nuts seat on a cast boss, and a tall cap is scalloped to clear them.
    k.add("alloy", prism(Point(0, 0).buffer(0.0760, 32).exterior.coords[:-1], 0.014, 0.003, 2, lift=0.0320))
    nut = [(0.05715 * math.cos(math.radians(90 * i)), 0.05715 * math.sin(math.radians(90 * i))) for i in range(4)]
    cap = lambda half: soft(turn(shapely.box(-half, -half, half, half), 45).difference(shapely.union_all([Point(c).buffer(0.0190 + 0.0355 - half, 24) for c in nut])), 0.0012)
    k.add("alloy", prism(ring(cap(0.0355), 0.003), 0.0310, 0.0020, 3, lift=0.0590))
    k.add("machined", prism(ring(cap(0.0328), 0.003), 0.0016, 0.0008, 2, lift=0.0897))
    k.add("groove", lettering_flat("TOYOTA", 0.0092).move(0, -0.0046, 0).xf(rot((0, 0, 1), 45)).move(0, 0, 0.0917))
    for c in nut:
        k.add("alloy", split(lathe([(0.0, 0.0500), (0.0132, 0.0500), (0.0142, 0.0490), (0.0145, 0.0440)], 28), 35).move(*c))
        k.add("chrome", split(lathe([(0.0088, 0.0660), (0.0106, 0.0645), (0.0106, 0.0490)][::-1], 6).move(*c), 30))
        k.add("chrome", split(lathe([(0.0092, 0.0640), (0.0090, 0.0720), (0.0074, 0.0768), (0.0042, 0.0796), (0.0, 0.0804)], 24), 40).move(*c))
    # valve in one of the gaps, brake disc behind the spokes
    k.add("rubber", tube([(0.0, 0.1620, 0.052), (0.0, 0.1555, 0.070), (0.0, 0.1515, 0.092)], 0.0040, 12))
    k.add("steel", split(lathe([(0.0, 0.030), (0.072, 0.030), (0.074, 0.010), (0.131, 0.010), (0.132, 0.008), (0.132, -0.010)], 72), 35))


def caliper(k):
    """Fixed parts behind the wheel, shared by all four corners."""
    k.add("under", rbox(0.070, 0.130, 0.060, 0.012, 3).move(-0.108, 0.0, 0.004))
    k.add("under", split(lathe([(0.0, -0.02), (0.120, -0.02), (0.126, -0.03), (0.126, -0.06)], 40), 35))


def lettering_flat(text, size):
    from exterior import lettering

    return lettering(text, size, 0.0003)


def assemble(k, fixed):
    tire(k)
    rim(k)
    caliper(fixed)
