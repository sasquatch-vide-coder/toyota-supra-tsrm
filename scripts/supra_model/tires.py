"""Tires that go on in place of the factory ones, on the same rims: <car>-tires.

blender -b --python tires.py -- <work dir> <decal atlas.png> - [samples] [mk2|mk3|mk4]

radial and slick go on the back wheels, and runner on the front with the slicks. lap and racer go on all four. Built like wheel.py:
facing +z, axle through the origin. Each keeps inside the space cars.py leaves the factory tire.
"""
import time
import bmesh
import numpy as np
import bpy
from scipy.interpolate import PchipInterpolator
from lib import *
import materials
import bake as B
from garage_bake import Writer
from exterior import lettering

# size of the lettering, and what it says of the tire's size
CARS = {
    "mk2": dict(letters=0.0400, radial="P225/60R14", slick="24.5 x 8.5-14", runner="24.5 x 5.0-14"),
    "mk3": dict(letters=0.0340, radial="P225/50R16", slick="25.0 x 8.5-16", runner="25.0 x 5.0-16"),
    "mk4": dict(letters=0.0300, radial="P235/45R17", slick="25.5 x 9.0-17", runner="25.5 x 5.0-17"),
}


def words(k, mat, text, size, radius, face, turn):
    """Raised lettering bent round the axle and over the bulge of the sidewall, on both halves."""
    p = lettering(text, size, 0.0012, spacing=1.06)
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in p.v]
    for f in p.f:
        try:
            bm.faces.new([vs[i] for i in f])
        except ValueError:
            pass
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for _ in range(4):  # long triangles would cut through the bulge
        far = [e for e in bm.edges if e.calc_length() > 0.0045]
        if not far:
            break
        bmesh.ops.subdivide_edges(bm, edges=far, cuts=1)
        bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.verts.index_update()
    v, f = A([tuple(q.co) for q in bm.verts]), [tuple(q.index for q in t.verts) for t in bm.faces]
    bm.free()
    v[:, 1] -= size * 0.5
    r = radius + v[:, 1]
    for half in (0, 180):
        a = math.pi / 2 - v[:, 0] / radius + math.radians(turn + half)
        k.add(mat, split(Part(np.stack([r * np.cos(a), r * np.sin(a), face(r) + 0.0004 + v[:, 2]], -1), f), 30))


def carcass(k, side, crown):
    """side runs from the outer bead to the shoulder and crown from there to the middle: (radius, z)."""
    s = A(side)
    curve = PchipInterpolator(s[:, 0], s[:, 1])
    r = np.linspace(s[0, 0], s[-1, 0], 26)
    half = [*zip(r, curve(r)), *crown]
    k.add("tire", split(lathe(half + [(r_, -z) for r_, z in half[::-1]], 120), 38))
    return curve


def tread(k, R, ribs, n, skew, gap, depth, crown):
    """Ribs (z0, z1) between circumferential grooves, each cut n times on the slant."""
    V, F, c = [], [], 0
    ring = [0, 1, 2, 3, 4, 9, 14, 19, 18, 17, 16, 15, 10, 5]
    for (z0, z1), sk, m in zip(ribs, skew, n):
        zz = np.linspace(z0, z1, 4)
        for i in range(m):
            a = np.linspace(2 * math.pi * i / m + gap / R / 2, 2 * math.pi * (i + 1) / m - gap / R / 2, 5)
            for d in (0, depth):
                for z in zz:
                    t = a + sk * (z - (z0 + z1) / 2) / R
                    V.append(np.stack([(crown(z) - d) * np.cos(t), (crown(z) - d) * np.sin(t), np.full(5, z)], -1))
            f = [(x * 5 + y, x * 5 + y + 1, x * 5 + y + 6, x * 5 + y + 5) for x in range(3) for y in range(4)]
            f += [(p, p + 20, q + 20, q) for p, q in zip(ring, ring[1:] + ring[:1])]
            F += [tuple(j + c for j in q)[::-1] for q in f]
            c += 40
    k.add("tire", split(Part(np.vstack(V), F), 40))


def build(CAR):
    M, spec = CAR.module("wheel"), CARS[CAR.name]
    R, size = M.R, spec["letters"]
    bead = [q for q in M.SIDE if q[0] <= M.SIDE[5][0]]  # where it sits on the rim
    r0, z0 = bead[-1]
    wide = max(z for _, z in M.SIDE)  # the factory tire at its fattest
    at = lambda t: r0 + (R - r0) * t
    kits = {}

    k = kits["radial"] = Kit("radial")
    edge = wide - 0.0125
    face = carcass(k, bead + [(at(0.18), wide - 0.0010), (at(0.42), wide), (at(0.70), wide - 0.0030), (at(0.86), wide - 0.0075), (R - 0.0085, edge + 0.0015)],
                   [(R - 0.0085, edge), (R - 0.0078, edge - 0.012), (R - 0.0074, 0.0)])
    crown = lambda z: R - 0.0050 * (abs(z) / edge) ** 3
    a, b = edge * 0.20, edge * 0.62
    tread(k, R, [(-edge, -b - 0.0045), (-b + 0.0045, -a - 0.0035), (-a + 0.0035, a - 0.0035), (a + 0.0035, b - 0.0045), (b + 0.0045, edge)],
          (26, 26, 13, 26, 26), (0.16, 0.75, 0.75, 0.75, 0.16), 0.0044, 0.0066, crown)
    mid = at(0.44)
    words(k, "tirewhite", "DRAG RADIAL", size, mid, face, 0)
    words(k, "tirewhite", spec["radial"], size * 0.42, mid, face, 90)

    k = kits["slick"] = Kit("slick")
    edge = wide - 0.0045
    face = carcass(k, bead + [(at(0.16), wide - 0.0016), (at(0.42), wide), (at(0.72), wide - 0.0012), (R - 0.0125, wide - 0.0026)],
                   [(R - 0.0075, edge), (R - 0.0042, edge - 0.0050), (R - 0.0024, edge - 0.0140), (R - 0.0010, edge - 0.0420), (R, 0.0)])
    words(k, "tireyellow", "DRAG SLICK", size * 1.05, mid, face, 0)
    words(k, "tireyellow", spec["slick"], size * 0.55, mid, face, 90)

    # for a circuit: stiff square shoulders in big blocks, with only two grooves to take the water away
    k = kits["lap"] = Kit("lap")
    edge = wide - 0.0085
    face = carcass(k, bead + [(at(0.18), wide - 0.0014), (at(0.42), wide), (at(0.70), wide - 0.0022), (at(0.88), wide - 0.0052), (R - 0.0075, edge + 0.0010)],
                   [(R - 0.0078, edge), (R - 0.0072, edge - 0.010), (R - 0.0070, 0.0)])
    crown = lambda z: R - 0.0036 * (abs(z) / edge) ** 3
    a = edge * 0.44
    tread(k, R, [(-edge, -a - 0.0050), (-a + 0.0050, a - 0.0050), (a + 0.0050, edge)], (19, 9, 19), (0.34, 1.05, 0.34), 0.0052, 0.0062, crown)
    words(k, "tirewhite", "TRACK DAY", size * 1.02, mid, face, 0)
    words(k, "tirewhite", "SEMI SLICK", size * 0.46, mid, face, 90)

    k = kits["racer"] = Kit("racer")
    edge = wide - 0.0070
    face = carcass(k, bead + [(at(0.16), wide - 0.0024), (at(0.42), wide - 0.0004), (at(0.74), wide - 0.0026), (R - 0.0140, wide - 0.0056)],
                   [(R - 0.0085, edge), (R - 0.0048, edge - 0.0060), (R - 0.0022, edge - 0.0170), (R - 0.0008, edge - 0.0460), (R, 0.0)])
    words(k, "tireyellow", "RACING", size * 1.08, mid, face, 0)
    words(k, "tireyellow", "SLICK", size * 1.08, mid, face, 90)

    # stretched over the wide rim, so its sides lean in to a narrow tread
    k = kits["runner"] = Kit("runner")
    edge = 0.066
    face = carcass(k, bead + [(at(0.15), z0 - 0.0010), (at(0.40), z0 - 0.0085), (at(0.66), z0 - 0.0200), (at(0.85), edge + 0.0080), (R - 0.0100, edge + 0.0020)],
                   [(R - 0.0080, edge), (R - 0.0074, 0.0)])
    crown = lambda z: R - 0.0036 * (abs(z) / edge) ** 3
    for a, b in ((-edge, -0.0400), (-0.0330, -0.0040), (0.0040, 0.0330), (0.0400, edge)):  # plain ribs
        z = np.linspace(a, b, 6)
        k.add("tire", split(lathe([(R - 0.0080, a), *zip(crown(z), z), (R - 0.0080, b)], 120), 40))
    words(k, "tireyellow", spec["runner"], size * 0.70, mid, face, 0)
    return kits


def main():
    t0 = time.time()
    lap = lambda s: print(f"{time.time() - t0:6.1f}s {s}", flush=True)
    CAR = B.CAR
    reset()
    B.gpu(B.SAMPLES)
    materials.exterior(CAR.paint)
    rim = Kit("wheel")
    CAR.module("wheel").rim(rim)
    wide = max(z for _, z in CAR.module("wheel").SIDE) + 0.0021  # its raised lettering included
    kits = build(CAR)
    bpy.context.scene.world = B.world(color=(1, 1, 1))
    for n, kit in kits.items():
        v = np.vstack([p.v for ps in kit.parts.values() for p in ps])
        r = np.hypot(v[:, 0], v[:, 1]).max()
        if r > CAR.tire + 1e-6 or abs(v[:, 2]).max() > wide:
            raise SystemExit(f"{n} is too big: radius {r:.4f}, half width {abs(v[:, 2]).max():.4f} of {wide:.4f}")
    bpy.context.scene.cycles.samples = 32
    turned = B.face_outward([[(f"{n}/{m}", p, np.eye(4)) for m, ps in [*kit.parts.items(), *rim.parts.items()] for p in ps] for n, kit in kits.items()])
    bpy.context.scene.cycles.samples = B.SAMPLES
    lap("turned " + ", ".join(sorted(set(turned))))
    hub = [(m, join(ps), np.eye(4)) for m, ps in rim.parts.items()]
    w = Writer()
    for n, kit in kits.items():
        rubber = [(m, join(ps)) for m, ps in kit.parts.items()]
        o, P, N, F = B.solidify(n, [(m, p, np.eye(4)) for m, p in rubber] + hub)
        own = B.bake(o, {"DIRECT"}).mean(1)
        _, own, _ = B.uncover(P, N, F, own[:, None].repeat(3, 1), own)
        o.hide_render = True
        at = 0
        for m, p in rubber:
            op = B.smooth(p.v, p.n, own[at : at + len(p.v), None], 0.008)[:, 0]
            at += len(p.v)
            w.add(n, m, p, np.column_stack([op] * 4))
        lap(f"{n}: {len(P)} vertices")
    w.save(f"{CAR.name}-tires", nodes={n: np.eye(4).ravel().tolist() for n in kits})
    lap("done")


if __name__ == "__main__":
    main()
