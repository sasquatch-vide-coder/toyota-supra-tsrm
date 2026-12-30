"""Path-trace the track's light onto the finished car and write it out for packing.

blender -b --python bake.py -- <work dir> <decal atlas.png> <track light.f32> [samples] [mk2|mk3]

Every vertex receives the light it gets from the sky, the track and bounces of
the sun (rgb) and how much open sky it sees (alpha). The renderer adds the
direct sun itself, so it can cast live shadows. A second pass records the
shadow the car leaves on the road.
"""
import hashlib
import json
import os
import pickle
import sys
import time
import numpy as np
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from scipy.spatial import cKDTree
from lib import *
import materials
from cars import Car

HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = sys.argv[sys.argv.index("--") + 1 :]
OUT, ATLAS_PNG, LIGHT = ARGS[:3]
SAMPLES = int(ARGS[3]) if len(ARGS) > 3 else 512
CAR = Car(ARGS[4] if len(ARGS) > 4 else "mk2")
SUN_DIR = A([4, 3, -14]) / np.linalg.norm([4, 3, -14])
SUN = A([3.68, 2.28, 1.17])
HEMI = 0.51 / math.pi * A([0.62, 0.62, 0.63])
SHADOW = dict(x0=-3.4, x1=1.6, z0=-3.2, z1=9.2, w=512, h=1024)
FLUSH = ("decal", "decalfill", "decal2", "stitch")  # lie on a surface and share its light
GLASSY = ("windshield", "glass", "cover", "lens", "heater")
HUB_X, HUB_Y = CAR.hub
B4 = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1.0]])


def bl_matrix(m):
    return Matrix((B4 @ m @ np.linalg.inv(B4)).tolist())


def gpu(samples):
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "OPTIX"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "OPTIX"
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "GPU"
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = False
    s.cycles.max_bounces = 8
    s.cycles.diffuse_bounces = 6
    s.cycles.sample_clamp_indirect = 6


def world(img=None, color=(0, 0, 0), strength=1.0):
    s = bpy.context.scene
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    bg.inputs[0].default_value = (*color, 1)
    bg.inputs[1].default_value = strength
    if img:
        t = nt.nodes.new("ShaderNodeTexEnvironment")
        t.image = img
        nt.links.new(t.outputs[0], bg.inputs[0])
    return w


def light_image():
    a = np.fromfile(LIGHT, "f4").reshape(512, 1024, 4).copy()
    a[..., :3] += HEMI
    a = np.roll(a, -256, axis=1)  # Blender puts +x in the middle of the panorama
    a[..., 3] = 1
    im = bpy.data.images.new("track", 1024, 512, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(a.ravel())
    im.update()
    return im


def solidify(name, parts):
    """One object for all opaque parts [(material, part, matrix)], so each pass is a single bake."""
    v, n, f, slot, slots, k = [], [], [], [], [], 0
    for mat, p, M in parts:
        R = M[:3, :3]
        v.append(p.v @ R.T + M[:3, 3])
        n.append(p.n @ R.T)
        f += [tuple(i + k for i in q) for q in p.f]
        k += len(p.v)
        if mat not in slots:
            slots.append(mat)
        slot += [slots.index(mat)] * len(p.f)
    V, N = np.vstack(v), np.vstack(n)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    me = bpy.data.meshes.new(name)
    me.from_pydata(to_bl(V), [], f)
    for m in slots:
        me.materials.append(bpy.data.materials[m])
    me.polygons.foreach_set("material_index", np.array(slot, "i4"))
    me.polygons.foreach_set("use_smooth", np.ones(len(f), bool))
    me.normals_split_custom_set_from_vertices(to_bl(N))
    assert len(me.vertices) == len(V) and len(me.polygons) == len(f)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o, V, N, f


def bake(o, passes, name="light"):
    me = o.data
    c = me.color_attributes.get(name) or me.color_attributes.new(name, "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = c
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type="DIFFUSE", pass_filter=passes, target="VERTEX_COLORS", margin=0)
    c = me.color_attributes[name]
    a = np.empty(len(c.data) * 4, "f4")
    c.data.foreach_get("color", a)
    return a.reshape(-1, 4)[:, :3]


def smooth(pos, nrm, val, radius=0.022):
    """Bilateral average over nearby points that face the same way; removes path-tracing grain."""
    t = cKDTree(pos)
    k = min(24, len(pos))
    d, i = t.query(pos, k=k, distance_upper_bound=radius, workers=8)
    ok = np.isfinite(d)
    i = np.where(ok, i, 0)
    facing = np.clip(np.einsum("ij,ikj->ik", nrm, nrm[i]), 0, 1) ** 24
    lum = val.mean(1)
    near = np.exp(-(((lum[i] - lum[:, None]) / (0.22 * np.maximum(lum[:, None], lum[i]) + 0.004)) ** 2))
    w = np.where(ok, np.exp(-((d / (radius * 0.55)) ** 2)) * facing * near, 0)
    w[:, 0] = np.maximum(w[:, 0], 1e-3)
    return np.einsum("ik,ikj->ij", w, val[i]) / w.sum(1, keepdims=True)


def face_outward(groups):
    """Turn sheets that were built inside out: the side that sees more sky is the outside."""
    turned = []
    for group in groups:  # [(label, part, matrix)]
        seen = []
        for sign in (1, -1):
            o, V, _, _ = solidify("side", [("void", Part(p.v, p.f if sign > 0 else [q[::-1] for q in p.f], p.n * sign), M) for _, p, M in group])
            seen.append(bake(o, {"DIRECT"}).mean(1))
            bpy.data.objects.remove(o)
        at = 0
        for label, p, _ in group:
            a, b = (x[at : at + len(p.v)].mean() for x in seen)
            at += len(p.v)
            if b > 0.02 and b > 2.2 * a and not p.sided:
                p.n, p.f = -p.n, [tuple(q[::-1]) for q in p.f]
                turned.append(label)
    return turned


def uncover(P, N, faces, light, sight):
    """Panel edges tucked under trim or buried in a cushion receive no light at all. Carry the
    light of their visible neighbours in under it, so the dark never bleeds out past its edge."""
    low = np.flatnonzero(sight < 0.07)
    tree = BVHTree.FromPolygons(P.tolist(), faces)
    hidden = np.zeros(len(P), bool)
    for i in low:
        _, n, _, d = tree.ray_cast(Vector(P[i] + N[i] * 2e-4), Vector(N[i]), 0.12)
        hidden[i] = n is not None and (d < 0.035 or n @ Vector(N[i]) > 0.1)  # close under something, or inside it
    # slivers that bake black in the middle of a lit face
    d, j = cKDTree(P).query(P[low], k=16, distance_upper_bound=0.012, workers=8)
    same = np.isfinite(d)
    j = np.where(same, j, 0)
    same &= np.einsum("ij,ikj->ik", N[low], N[j]) > 0.95
    around = np.nanmedian(np.where(same, sight[j], np.nan), 1)  # a vertex is always its own neighbour
    hidden[low] |= (same.sum(1) > 4) & (sight[low] < 0.25 * around)
    # the far side of a sheet that passes through another panel
    e = edges(faces)
    e = np.unique(np.vstack([e, e[:, ::-1]]), axis=0)
    lift, beyond = P + N * 1e-3, np.zeros(len(P), bool)

    def through(a, b):
        way = lift[b] - lift[a]
        far = np.linalg.norm(way)
        return far > 1e-4 and tree.ray_cast(Vector(lift[a]), Vector(way / far), far)[0] is not None

    for a, b in e[(sight[e[:, 1]] < 0.07) & (sight[e[:, 1]] < 0.6 * sight[e[:, 0]]) & ~hidden[e[:, 1]] & ~hidden[e[:, 0]]]:
        beyond[b] = beyond[b] or through(a, b)
    for _ in range(3):
        for a, b in e[beyond[e[:, 0]] & ~(beyond | hidden)[e[:, 1]] & (sight[e[:, 1]] < 0.03)]:
            beyond[b] = beyond[b] or not through(a, b)
    hidden |= beyond
    e = e[hidden[e[:, 0]]]  # from a hidden vertex to each neighbour
    w = 1 / (np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1) + 1e-4)
    known, val = ~hidden, np.column_stack([light, sight])
    for _ in range(80):
        use = known[e[:, 1]]
        n = np.bincount(e[use, 0], w[use], len(P))
        new = (n > 0) & ~known
        if not new.any():
            break
        for c in range(val.shape[1]):
            t = np.bincount(e[use, 0], w[use] * val[e[use, 1], c], len(P))
            val[new, c] = t[new] / n[new]
        known |= new
    return val[:, :3], val[:, 3], int(hidden.sum())


def edges(faces):
    n = np.array([len(q) for q in faces])
    flat = np.fromiter((i for q in faces for i in q), "i8", n.sum())
    end = np.cumsum(n)
    nxt = np.roll(flat, -1)
    nxt[end - 1] = flat[end - n]
    return np.column_stack([flat, nxt])


def load_shell():
    src = b"".join(open(os.path.join(HERE, n), "rb").read() for n in CAR.sources())
    cache = f"{OUT}/shell-{hashlib.md5(src).hexdigest()}.pkl"
    if os.path.exists(cache):
        return pickle.load(open(cache, "rb"))
    k = Kit("body")
    _, C, glass = CAR.module("exterior").assemble(k)
    pickle.dump((k, C, glass), open(cache, "wb"))
    return k, C, glass


def clearance(parts):
    """Stop if anything fixed to the car reaches into the space a wheel turns in."""
    i, j = np.meshgrid(range(25), range(25))
    a, b = (q[i + j <= 24] / 24 for q in (i, j))
    for name, p, M in parts:
        v = p.v @ M[:3, :3].T + M[:3, 3]
        t = v[[q for f in p.f for q in ((f[0], f[m], f[m + 1]) for m in range(1, len(f) - 1))]]
        for s, z in CAR.corners:
            near = (t[..., 0].max(1) * s > 0.6 if s > 0 else t[..., 0].min(1) < -0.6) & (t[..., 1].min(1) < 0.64) & (t[..., 2].min(1) < z + 0.33) & (t[..., 2].max(1) > z - 0.33)
            T = t[near]
            q = (T[:, None, 0] * (1 - a - b)[:, None] + T[:, None, 1] * a[:, None] + T[:, None, 2] * b[:, None]).reshape(-1, 3)
            r, d = np.hypot(q[:, 1] - HUB_Y, q[:, 2] - z), q[:, 0] * s - HUB_X
            hit = (r < CAR.tire) & (((r > CAR.bore) & (abs(d) < CAR.tread)) | (d > CAR.spokes))
            if hit.any():
                raise SystemExit(f"{name} crosses the wheel at {(s, z)}: {q[hit].min(0).round(3)} to {q[hit].max(0).round(3)}")


def main():
    t0 = time.time()
    lap = lambda s: print(f"{time.time() - t0:6.1f}s {s}", flush=True)
    reset()
    gpu(SAMPLES)
    materials.exterior(CAR.paint)
    materials.cabin(ATLAS_PNG, CAR.tones)
    shell, C, glass = load_shell()
    cab = Kit("cabin")
    moving = CAR.module("interior").assemble(cab, C, glass)
    wh, fixed = Kit("wheel"), Kit("fixed")
    CAR.module("wheel").assemble(wh, fixed)
    # the static caliper and hub carriers belong to the body
    for s, z in CAR.corners:
        M = rot((0, 1, 0), 90 * s)
        for m, ps in fixed.parts.items():
            for p in ps:
                shell.add(m, p.xf(M, (HUB_X * s, HUB_Y, z)))
    nodes = {"body": (shell, np.eye(4)), "cabin": (cab, np.eye(4))}
    nodes.update(moving)
    clearance([(f"{n}/{m}", p, M) for n, (kit, M) in nodes.items() for m, ps in kit.parts.items() for p in ps])
    lap("wheels turn freely")
    bpy.context.scene.world = world(color=(1, 1, 1))
    bpy.context.scene.cycles.samples = 32
    turned = face_outward(
        [
            [(f"{n}/{m}", p, M) for n, (kit, M) in nodes.items() for m, ps in kit.parts.items() if m not in GLASSY for p in ps],
            [(f"wheel/{m}", p, np.eye(4)) for m, ps in wh.parts.items() for p in ps],
        ]
    )
    bpy.context.scene.cycles.samples = SAMPLES
    lap("turned " + ", ".join(f"{k} x{turned.count(k)}" for k in sorted(set(turned))))
    built = [(name, m, join(ps)) for name, (kit, _) in nodes.items() for m, ps in kit.parts.items()]
    opaque = [(n, m, p) for n, m, p in built if m not in GLASSY + FLUSH]
    car, P, N, F = solidify("car", [(m, p, nodes[n][1]) for n, m, p in opaque])
    rubber = [(m, join(ps)) for m, ps in wh.parts.items()]
    spin = []
    for s, z in CAR.corners:
        M = np.eye(4)
        M[:3, :3], M[:3, 3] = rot((0, 1, 0), 90 * s), (HUB_X * s, HUB_Y, z)
        spin.append((s, M))
    casts = [solidify(f"hub{i}", [(m, p, M) for m, p in rubber]) for i, (_, M) in enumerate(spin)]
    hubs = [c[0] for c in casts]
    bpy.ops.mesh.primitive_plane_add(size=120)
    road = bpy.context.object
    material("road", (0.115, 0.110, 0.108), 0.9)
    road.data.materials.append(bpy.data.materials["road"])
    lamp = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    lamp.data.energy = 1.0
    lamp.data.color = tuple(SUN)
    lamp.data.angle = 0.012
    bpy.context.scene.collection.objects.link(lamp)
    d = Vector(to_bl([SUN_DIR])[0])
    lamp.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    lap(f"built {len(P)} vertices")

    track, black = world(light_image()), world()
    scene = bpy.context.scene

    # Road shadow: the same pixels with and without the car above them.
    q = SHADOW
    me = bpy.data.meshes.new("catch")
    v = [(q["x0"], 0.001, q["z1"]), (q["x1"], 0.001, q["z1"]), (q["x1"], 0.001, q["z0"]), (q["x0"], 0.001, q["z0"])]
    me.from_pydata([tuple(x) for x in to_bl(v)], [], [(0, 1, 2, 3)])
    me.uv_layers.new(name="u").data.foreach_set("uv", [0, 0, 1, 0, 1, 1, 0, 1])
    catch = bpy.data.objects.new("catch", me)
    scene.collection.objects.link(catch)
    m = material("catch", (0.115, 0.110, 0.108), 0.9)
    me.materials.append(m)
    img = bpy.data.images.new("shade", q["w"], q["h"], float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    nt = m.node_tree
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = img
    nt.nodes.active = n
    scene.world = track
    lamp.hide_render = False
    road.hide_render = True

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
    for o in [car] + hubs:
        o.hide_render = True
    clear = shade().mean((0, 1))
    for o in [car] + hubs:
        o.hide_render = False
    np.save(f"{OUT}/{CAR.name}-shade.npy", (dark / clear)[::-1].astype("f4"))
    catch.hide_render = True
    # Vertices should record plain incoming light: metal and clear coats would hold it back.
    for m in bpy.data.materials:
        b = m.node_tree and m.node_tree.nodes.get("Principled BSDF")
        if b and b.inputs["Alpha"].default_value > 0.99:
            for k, x in (("Metallic", 0), ("Coat Weight", 0), ("Specular IOR Level", 0), ("Roughness", 1)):
                b.inputs[k].default_value = x
    lap(f"road shadow, open road light {clear.round(3)}")

    road.hide_render = False
    scene.world = track
    lamp.hide_render = True
    sky = bake(car, {"DIRECT", "INDIRECT"})
    lap("sky and track light")
    scene.world = black
    lamp.hide_render = False
    sun = bake(car, {"INDIRECT"})
    lap("sun bounces")
    lamp.hide_render = True
    road.hide_render = True
    scene.world = world(color=(1, 1, 1))
    sight = bake(car, {"DIRECT"})
    lap("openness")

    # wheels turn, so they only keep the shading of their own spokes and treads
    for o in [car] + hubs[1:]:
        o.hide_render = True
    own = bake(hubs[0], {"DIRECT"}).mean(1)
    _, own, _ = uncover(*casts[0][1:], own[:, None].repeat(3, 1), own)
    lap(f"wheel openness {own.mean():.2f}")

    out, blob = [], []

    def put(a, kind):
        a = np.ascontiguousarray(a, kind)
        at = sum(len(b) for b in blob)
        blob.append(a.tobytes())
        return [at, a.size, kind]

    def emit(node, mat, p, light):
        tri = [t for f in p.f for t in ((f[0], f[i], f[i + 1]) for i in range(1, len(f) - 1))]
        out.append(dict(node=node, material=mat, count=len(p.v), position=put(p.v, "f4"), normal=put(p.n, "f4"), light=put(light, "f4"), index=put(tri, "u4"), **({"uv": put(p.uv, "f4")} if p.uv is not None else {})))

    light, sight, hidden = uncover(P, N, F, sky + sun, sight.mean(1))
    lap(f"lit {hidden} hidden vertices")
    L = np.column_stack([smooth(P, N, light), smooth(P, N, sight[:, None], 0.015)])
    lap("smoothed")
    at, near = 0, cKDTree(P)
    for node, mat, p in built:
        if mat in FLUSH:
            M = nodes[node][1]
            v, nn = p.v @ M[:3, :3].T + M[:3, 3], p.n @ M[:3, :3].T
            d, i = near.query(v, k=10, workers=8)
            w = np.clip(np.einsum("ij,ikj->ik", nn, N[i]), 0.01, 1) ** 8 / (d + 0.002) ** 2
            l = np.einsum("ik,ikj->ij", w, L[i]) / w.sum(1, keepdims=True)
        elif mat in GLASSY:
            l = np.tile([0.2, 0.2, 0.2, 1.0], (len(p.v), 1))
        else:
            l = L[at : at + len(p.v)]
            at += len(p.v)
        emit(node, mat, p, l)
    at = 0
    for mat, p in rubber:
        op = smooth(p.v, p.n, own[at : at + len(p.v), None], 0.008)[:, 0]
        at += len(p.v)
        emit("wheel", mat, p, np.column_stack([op, op, op, op]))
    json.dump(dict(parts=out, nodes={n: M.T.ravel().tolist() for n, (_, M) in nodes.items()}, shadow=SHADOW, light=[float(x) for x in np.percentile(L[:, :3], [50, 99, 99.9, 100])]), open(f"{OUT}/{CAR.name}.json", "w"))
    open(f"{OUT}/{CAR.name}.bin", "wb").write(b"".join(blob))
    lap(f"wrote {sum(len(b) for b in blob) / 1e6:.0f} MB; light percentiles {np.percentile(L[:, :3], [1, 50, 90, 99, 99.9, 100]).round(3)}")


if __name__ == "__main__":
    main()
