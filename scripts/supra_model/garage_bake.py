"""Light the garage and the car standing in it, for packing.

blender -b --python garage_bake.py -- <work dir> <decal atlas.png> - [samples] [mk2] [room|car]

The room is baked empty: its floor and walls into a picture, garage-light.png, and the rest into its points.
The car is baked twice, shut and with everything open, and each
vertex keeps the brighter of the two, so nothing turns black when a panel is lifted. Outer
skin that is in the open either way keeps its shut light, so the panels match the body beside them.

Parts that can be swapped (tuning.py) go to a second file, <car>-tuned. Each is lit in a car built
with it, so factory and aftermarket parts in the same place never shade each other.
"""
import json
import sys
import time
import numpy as np
import bpy
from mathutils import Vector
from scipy.spatial import cKDTree
from lib import *
import materials
import bake as B
import garage
import room as R
import tuning
import exterior

LEVEL = 1.0
PART = B.ARGS[5] if len(B.ARGS) > 5 else "car"
SHADOW = dict(x0=-2.5, x1=2.5, z0=-3.2, z1=3.4, w=512, h=672)


def emitters():
    for name, color in R.COLORS.items():
        material(name, color, 0.9)
    for name, power in R.GLOWS.items():
        material(name, (0, 0, 0), 0.9, emit=(*R.COLORS[name], power))


class Writer:
    def __init__(self):
        self.parts, self.blob, self.size = [], [], 0

    def put(self, a, kind):
        a = np.ascontiguousarray(a, kind)
        at = self.size
        self.blob.append(a.tobytes())
        self.size += len(self.blob[-1])
        return [at, a.size, kind]

    def add(self, node, mat, p, light):
        tri = [t for f in p.f for t in ((f[0], f[i], f[i + 1]) for i in range(1, len(f) - 1))]
        self.parts.append(dict(node=node, material=mat, count=len(p.v), position=self.put(p.v, "f4"), normal=self.put(p.n, "f4"), light=self.put(light, "f4"), index=self.put(tri, "u4"), **({"uv": self.put(p.uv, "f4")} if p.uv is not None else {})))

    def save(self, name, **info):
        json.dump(dict(parts=self.parts, **info), open(f"{B.OUT}/{name}.json", "w"))
        open(f"{B.OUT}/{name}.bin", "wb").write(b"".join(self.blob))


def room_objects():
    """The floor on its own, then all that stands on it."""
    parts = [(m, join(ps), np.eye(4)) for m, ps in R.assemble().parts.items() if m != "line"]
    return [B.solidify(n, [q for q in parts if (q[0] == "floor") == (n == "floor")])[0] for n in ("floor", "walls")]


def picture(sheets):
    """Bakes the light on the floor and the walls into one picture. The packer stores it dithered."""
    w, h = R.SHEET
    img = bpy.data.images.new("light", w, h, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    for o, p in sheets:
        me = o.data
        loops = np.empty(len(me.loops), int)
        me.loops.foreach_get("vertex_index", loops)
        me.uv_layers.new(name="u").data.foreach_set("uv", (p.uv * [1, -1] + [0, 1])[loops].ravel())
        n = me.materials[0].node_tree.nodes.new("ShaderNodeTexImage")
        n.image = img
        me.materials[0].node_tree.nodes.active = n
        for x in bpy.context.selected_objects:
            x.select_set(False)
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="IMAGE_TEXTURES", margin=6, use_clear=False)
    a = np.empty(w * h * 4, "f4")
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1, :, :3].copy()


def bake_room(lap):
    kit = R.assemble()
    lap("room built")
    flats = {n: [p for p in kit.parts.pop(n)] for n in ("floor", "wall")}
    line = kit.parts.pop("line")
    rest = [(m, join(ps)) for m, ps in kit.parts.items()]
    walls = B.solidify("walls", [(m, p, np.eye(4)) for m, p in rest])
    sheets = [(B.solidify(f"{n}{i}", [(n, p, np.eye(4))])[0], p) for n, ps in flats.items() for i, p in enumerate(ps)]
    stripes = B.solidify("line", [("line", join(line), np.eye(4))])
    for o, p in sheets:
        o.data.materials[0] = o.data.materials[0].copy()
    _, P, N, _ = walls
    L = B.bake(walls[0], {"DIRECT", "INDIRECT"}) * LEVEL
    L = np.vstack([B.smooth(P, N, L, 0.06), B.bake(stripes[0], {"DIRECT", "INDIRECT"})])
    lap(f"{len(P)} vertices, light {np.percentile(L, [5, 50, 95]).round(3)}")
    stripes[0].hide_render = True  # it lies so close that the floor under it would bake black
    a = picture(sheets) * LEVEL
    lap(f"picture, light {np.percentile(a[a.sum(2) > 0], [5, 50, 95, 99.9]).round(3)}")
    np.save(f"{B.OUT}/garage-light.npy", a.astype("f4"))
    w, at = Writer(), 0
    for m, p in rest + [("line", join(line))]:
        l = L[at : at + len(p.v)]
        at += len(p.v)
        w.add("room", m, p, np.column_stack([l, np.ones(len(l))]))
    for n, ps in flats.items():
        w.add("room", n, join(ps), np.ones((4 * len(ps), 4)))
    w.save("garage", nodes={"room": np.eye(4).ravel().tolist()}, colors=R.COLORS, light=dict(zip(("w", "h"), R.SHEET)))


def bake_car(lap):
    CAR = B.CAR
    materials.exterior(CAR.paint)
    materials.cabin(B.ATLAS_PNG, CAR.tones)
    shell, C, glass = B.load_shell()
    wh, fixed = Kit("wheel"), Kit("fixed")
    CAR.module("wheel").assemble(wh, fixed)
    for s, z in CAR.corners:
        M = rot((0, 1, 0), 90 * s)
        for m, ps in fixed.parts.items():
            for p in ps:
                shell.add(m, p.xf(M, (B.HUB_X * s, B.HUB_Y, z)))
    own_parts = CAR.module("garage")
    hinges = own_parts.HINGES
    every = own_parts.assemble(CAR, shell, CAR.module("exterior").front_surface(), C, glass)
    nodes = {n: v for n, v in every.items() if tuning.shows(n, {})}
    extra = {n: v for n, v in every.items() if n not in nodes}
    builds = tuning.builds(list(every))
    pose = lambda share: {n: garage.swing(n, share, hinges) @ M for n, (_, M) in nodes.items()}
    shut, wide = pose(0), pose(1)
    B.clearance([(f"{n}/{m}", p, shut.get(n, M)) for n, (kit, M) in every.items() for m, ps in kit.parts.items() for p in ps])
    lap("wheels turn freely")
    bpy.context.scene.world = B.world(color=(1, 1, 1))
    bpy.context.scene.cycles.samples = 32
    turned = B.face_outward([
        [(f"{n}/{m}", p, wide[n]) for n, (kit, _) in nodes.items() for m, ps in kit.parts.items() if m not in B.GLASSY for p in ps],
        [(f"wheel/{m}", p, np.eye(4)) for m, ps in wh.parts.items() for p in ps],
        *[[(f"{n}/{m}", p, extra[n][1]) for n in names for m, ps in extra[n][0].parts.items() for p in ps] for _, names in builds],
    ])
    bpy.context.scene.cycles.samples = B.SAMPLES
    lap("turned " + ", ".join(f"{k} x{turned.count(k)}" for k in sorted(set(turned))))
    built = [(n, m, join(ps)) for n, (kit, _) in nodes.items() for m, ps in kit.parts.items()]
    opaque = [(n, m, p) for n, m, p in built if m not in B.GLASSY + B.FLUSH]
    poses = [B.solidify(name, [(m, p, M[n]) for n, m, p in opaque]) for name, M in (("shut", shut), ("open", wide))]
    rubber = [(m, join(ps)) for m, ps in wh.parts.items()]
    casts = []
    for i, (s, z) in enumerate(CAR.corners):
        M = np.eye(4)
        M[:3, :3], M[:3, 3] = rot((0, 1, 0), 90 * s), (B.HUB_X * s, B.HUB_Y, z)
        casts.append(B.solidify(f"hub{i}", [(m, p, M) for m, p in rubber]))
    hubs = [c[0] for c in casts]
    ground = room_objects()
    floor = ground[:1]
    black, white = B.world(), B.world(color=(1, 1, 1))
    scene = bpy.context.scene
    scene.world = black
    poses[1][0].hide_render = True
    lap(f"built {len(poses[0][1])} vertices")

    # shadow on the floor: the same light with and without the car
    q = SHADOW
    me = bpy.data.meshes.new("catch")
    me.from_pydata([tuple(x) for x in to_bl([(q["x0"], 0.001, q["z1"]), (q["x1"], 0.001, q["z1"]), (q["x1"], 0.001, q["z0"]), (q["x0"], 0.001, q["z0"])])], [], [(0, 1, 2, 3)])
    me.uv_layers.new(name="u").data.foreach_set("uv", [0, 0, 1, 0, 1, 1, 0, 1])
    catch = bpy.data.objects.new("catch", me)
    scene.collection.objects.link(catch)
    m = material("catch", R.COLORS["floor"], 0.9)
    me.materials.append(m)
    img = bpy.data.images.new("shade", q["w"], q["h"], float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    n = m.node_tree.nodes.new("ShaderNodeTexImage")
    n.image = img
    m.node_tree.nodes.active = n
    floor[0].hide_render = True

    def shade():
        for o in bpy.context.selected_objects:
            o.select_set(False)
        catch.select_set(True)
        bpy.context.view_layer.objects.active = catch
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="IMAGE_TEXTURES", margin=0)
        a = np.empty(q["w"] * q["h"] * 4, "f4")
        img.pixels.foreach_get(a)
        return a.reshape(q["h"], q["w"], 4)[..., :3].copy()

    dark = shade()
    for o in [poses[0][0]] + hubs:
        o.hide_render = True
    clear = shade()
    for o in hubs:
        o.hide_render = False
    np.save(f"{B.OUT}/{CAR.name}-garage-shade.npy", (dark / np.maximum(clear, 1e-3))[::-1].astype("f4"))
    catch.hide_render = True
    floor[0].hide_render = False
    for mt in bpy.data.materials:
        b = mt.node_tree and mt.node_tree.nodes.get("Principled BSDF")
        if b and b.inputs["Alpha"].default_value > 0.99:
            for k, x in (("Metallic", 0), ("Coat Weight", 0), ("Specular IOR Level", 0), ("Roughness", 1)):
                b.inputs[k].default_value = x
    lap("floor shadow")

    seen = []
    for o, P, N, F in poses:
        for other in poses:
            other[0].hide_render = other[0] is not o
        scene.world = black
        for g in ground:
            g.hide_render = False
        light = B.bake(o, {"DIRECT", "INDIRECT"}) * LEVEL
        scene.world = white
        for g in ground:
            g.hide_render = True
        sight = B.bake(o, {"DIRECT"}).mean(1)
        light, sight, hidden = B.uncover(P, N, F, light, sight)
        seen.append(np.column_stack([B.smooth(P, N, light), B.smooth(P, N, sight[:, None], 0.015)]))
        lap(f"{o.name}: light {np.percentile(light, [5, 50, 95]).round(3)}, {hidden} hidden vertices")
    L = np.maximum(*seen)
    # what is always there also sees some of the light it gets once the parts above it are gone
    fixed_ = [(m, p, wide[n]) for n, m, p in opaque if "=" not in n and n != "fan"]
    still = np.concatenate([np.full(len(p.v), "=" not in n and n != "fan") for n, m, p in opaque])
    poses[1][0].hide_render = True
    bare = B.solidify("bare", fixed_)
    scene.world = black
    for g in ground:
        g.hide_render = False
    light = B.bake(bare[0], {"DIRECT", "INDIRECT"}) * LEVEL
    scene.world = white
    for g in ground:
        g.hide_render = True
    light, sight, _ = B.uncover(*bare[1:], light, B.bake(bare[0], {"DIRECT"}).mean(1))
    under = L[still]
    bay_ = bare[1][:, 2] < -0.80
    under[bay_] = np.maximum(under[bay_], 0.6 * np.column_stack([B.smooth(*bare[1:3], light), B.smooth(*bare[1:3], sight[:, None], 0.015)])[bay_])
    L[still] = under
    bare[0].hide_render = True
    lap("bay without its swappable parts")
    lit = {}
    for i, (levels, names) in enumerate(builds):
        rest = B.solidify(f"rest{i}", [(m, p, wide.get(n, every[n][1])) for n, m, p in opaque if "=" in n and tuning.shows(n, levels) or n == "fan" and tuning.shows(n, levels)]
                          + [(m, join(ps), M) for n, (kit, M) in extra.items() if n not in names and tuning.shows(n, levels) for m, ps in kit.parts.items()])
        bare[0].hide_render = False
        part = [(n, m, join(ps)) for n in names for m, ps in extra[n][0].parts.items()]
        o, Q, Qn, Qf = B.solidify(f"build{i}", [(m, p, extra[n][1]) for n, m, p in part])
        scene.world = black
        for g in ground:
            g.hide_render = False
        light = B.bake(o, {"DIRECT", "INDIRECT"}) * LEVEL
        scene.world = white
        for g in ground:
            g.hide_render = True
        light, sight, _ = B.uncover(Q, Qn, Qf, light, B.bake(o, {"DIRECT"}).mean(1))
        both_ = np.column_stack([B.smooth(Q, Qn, light), B.smooth(Q, Qn, sight[:, None], 0.015)])
        at = 0
        for n, m, p in part:
            lit[n, m] = (p, both_[at : at + len(p.v)])
            at += len(p.v)
        for q in (o, rest[0], bare[0]):
            q.hide_render = True
        lap(f"build {i}: {levels}, {len(Q)} vertices")
    # so does the block of an engine from another car
    for n in [n for n in extra if tuning.rules(n).keys() == {"swap"}]:
        part = [(m, join(ps)) for m, ps in extra[n][0].parts.items()]
        o, Q, Qn, Qf = B.solidify("block", [(m, p, extra[n][1]) for m, p in part])
        bare[0].hide_render = False
        scene.world = black
        for g in ground:
            g.hide_render = False
        light = B.bake(o, {"DIRECT", "INDIRECT"}) * LEVEL
        scene.world = white
        for g in ground:
            g.hide_render = True
        light, sight, _ = B.uncover(Q, Qn, Qf, light, B.bake(o, {"DIRECT"}).mean(1))
        both_, at = 0.6 * np.column_stack([B.smooth(Q, Qn, light), B.smooth(Q, Qn, sight[:, None], 0.015)]), 0
        for m, p in part:
            lit[n, m] = (p, np.maximum(lit[n, m][1], both_[at : at + len(p.v)]))
            at += len(p.v)
        o.hide_render = bare[0].hide_render = True
        lap(f"{n} without its swappable parts")
    out = np.concatenate([np.full(len(p.v), n in ("body", *hinges) and m in ("paint", "gloss", "trim", "rubber")) for n, m, p in opaque])
    keep = (exterior.smoothstep(0.35, 0.60, seen[0][:, 3]) * out)[:, None]
    L = L * (1 - keep) + seen[0] * keep
    for o in [p[0] for p in poses] + hubs[1:]:
        o.hide_render = True
    own = B.bake(hubs[0], {"DIRECT"}).mean(1)
    _, own, _ = B.uncover(*casts[0][1:], own[:, None].repeat(3, 1), own)

    w, at = Writer(), 0
    P, N = poses[1][1:3]
    near = cKDTree(P)
    for node, mat, p in built:
        if mat in B.FLUSH:
            M = wide[node]
            v, nn = p.v @ M[:3, :3].T + M[:3, 3], p.n @ M[:3, :3].T
            d, i = near.query(v, k=10, workers=8)
            g = np.clip(np.einsum("ij,ikj->ik", nn, N[i]), 0.01, 1) ** 8 / (d + 0.002) ** 2
            l = np.einsum("ik,ikj->ij", g, L[i]) / g.sum(1, keepdims=True)
        elif mat in B.GLASSY:
            l = np.tile([0.2, 0.2, 0.2, 1.0], (len(p.v), 1))
        else:
            l = L[at : at + len(p.v)]
            at += len(p.v)
        w.add(node, mat, p, l)
    at = 0
    for mat, p in rubber:
        op = B.smooth(p.v, p.n, own[at : at + len(p.v), None], 0.008)[:, 0]
        at += len(p.v)
        w.add("wheel", mat, p, np.column_stack([op, op, op, op]))
    engine = lambda n: tuning.rules(n).get("swap", [0])[0]
    for level, name in ((0, "tuned"), (1, "7m"), (2, "2jz")):  # each engine from another car is a file of its own
        some = {k: v for k, v in lit.items() if engine(k[0]) == level}
        if some:
            save_extra(some, f"{CAR.name}-{name}")
    w.save(f"{CAR.name}-garage", nodes={n: M.T.ravel().tolist() for n, (_, M) in nodes.items()}, shadow=SHADOW,
           extras={n: dict(hinge=dict(zip(("at", "axis", "angle"), hinges[n.removesuffix("_in")]))) for n in nodes if n.removesuffix("_in") in hinges})


def save_extra(lit, name):
    w = Writer()
    for (n, m), (p, light) in lit.items():
        w.add(n, m, p, light)
    w.save(name, nodes={n: np.eye(4).ravel().tolist() for n, _ in lit})


def main():
    t0 = time.time()
    lap = lambda s: print(f"{time.time() - t0:6.1f}s {s}", flush=True)
    reset()
    B.gpu(B.SAMPLES)
    emitters()
    bpy.context.scene.world = B.world()
    (bake_room if PART == "room" else bake_car)(lap)
    lap("done")


if __name__ == "__main__":
    main()
