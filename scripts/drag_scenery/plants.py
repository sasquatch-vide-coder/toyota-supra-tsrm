"""Grows the trees, bushes and grass beside the strip and photographs them in the game's own evening light.

blender -b --factory-startup --python-use-system-env --python plants.py -- <sky.f32> <work dir> [samples]

Every plant is seen from four sides: looking into the sun, 60 and 120 degrees off, and with the sun behind the
camera, which stands so that the sun is on the right. The game blends between them and mirrors them for the other
half circle. Writes one picture per view; sheet.cjs packs them.
"""
import math
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector

SKY, OUT, SAMPLES = (sys.argv[sys.argv.index("--") + 1 :] + ["96"])[:3]
SUN = np.array([21, 15.75, -73.5]) / np.linalg.norm([21, 15.75, -73.5])
SUNLIGHT = (3.68, 2.28, 1.17)
VIEWS = (0, 60, 120, 180)
rng = np.random.default_rng(11)


# ------------------------------------------------------------------ growing
def crown(balls, count):
    """Points spread through a crown made of ellipsoids (x, y, z, rx, ry, rz), denser near its skin."""
    out = []
    for x, y, z, a, b, c in balls:
        d = rng.normal(size=(count, 3))
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        out.append(d * rng.uniform(0.25, 1, (count, 1)) ** 0.5 * (a, b, c) + (x, y, z))
    return np.concatenate(out)


def colonise(trunk, goals, step, reach, kill, droop=0.0, rounds=160):
    """Branches grow towards the free space around them until all of it is taken."""
    nodes, parent = [np.array(p, float) for p in trunk], [-1] + list(range(len(trunk) - 1))
    goals = goals.copy()
    for _ in range(rounds):
        P = np.array(nodes)
        d = np.linalg.norm(goals[:, None] - P[None], axis=2)
        near = d.argmin(1)
        far = d[np.arange(len(goals)), near]
        goals, near, far = goals[far > kill], near[far > kill], far[far > kill]
        if not len(goals):
            break
        pull = far < reach
        if not pull.any():
            pull = far <= far.min() + step
        grown = 0
        for i in np.unique(near[pull]):
            way = goals[pull & (near == i)] - P[i]
            way = (way / np.linalg.norm(way, axis=1, keepdims=True)).sum(0) + rng.normal(size=3) * 0.25
            way = way / (np.linalg.norm(way) + 1e-9) + (0, 0, -droop)
            new = P[i] + step * way / np.linalg.norm(way)
            if np.linalg.norm(P - new, axis=1).min() > step * 0.3:
                nodes.append(new)
                parent.append(int(i))
                grown += 1
        if not grown:
            break
    return np.array(nodes), np.array(parent)


def thickness(parent, tip, power=2.3):
    r = np.zeros(len(parent))
    kids = np.zeros(len(parent), int)
    for p in parent[1:]:
        kids[p] += 1
    r[kids == 0] = tip**power
    for i in range(len(parent) - 1, 0, -1):
        r[parent[i]] += max(r[i], tip**power)
    return r ** (1 / power), kids


def tubes(nodes, parent, radius, sides=6):
    v, f = [], []
    for i in range(1, len(nodes)):
        a, b = nodes[parent[i]], nodes[i]
        t = (b - a) / (np.linalg.norm(b - a) + 1e-9)
        u = np.cross(t, (0.3, 0.9, 0.2))
        u /= np.linalg.norm(u)
        w = np.cross(t, u)
        at = len(v)
        for p, r in ((a, radius[parent[i]] if parent[i] else radius[i]), (b, radius[i])):
            r = min(r, radius[i] * 1.5)
            for k in range(sides):
                q = 2 * math.pi * k / sides
                v.append(p + r * (math.cos(q) * u + math.sin(q) * w))
        f += [(at + k, at + (k + 1) % sides, at + sides + (k + 1) % sides, at + sides + k) for k in range(sides)]
    return np.array(v), f


def leaves(centres, each, spread, long, wide, hang=0.0, up=0.25):
    """Folded leaves scattered round twigs."""
    n = len(centres) * each
    c = np.repeat(centres, each, 0) + rng.normal(size=(n, 3)) * spread
    t = rng.normal(size=(n, 3)) + (0, 0, -hang)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    side = np.cross(t, rng.normal(size=(n, 3)) + (0, 0, up * 3))
    side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-9
    face = np.cross(side, t)
    size = rng.uniform(0.65, 1.25, (n, 1))
    L, S, F = t * long * size, side * wide * size, face * wide * size * 0.35
    v = np.stack([c, c + L * 0.45 + S + F, c + L, c + L * 0.45 - S + F], 1).reshape(-1, 3)
    i = np.arange(n) * 4
    return v, np.concatenate([np.stack([i, i + 1, i + 2], 1), np.stack([i, i + 2, i + 3], 1)])


# ------------------------------------------------------------------ the species
def broad(seed, height, wide, base, lumps, twig, leaf, each, spread, hang=0.0, dense=260):
    global rng
    rng = np.random.default_rng(seed)
    balls = [(0, 0, base + (height - base) * 0.52, wide * 0.72, wide * 0.72, (height - base) * 0.46)]
    for _ in range(lumps):
        a, h = rng.uniform(0, 2 * math.pi), rng.uniform(0.16, 0.86)
        r = wide * (0.40 + 0.55 * math.sin(math.pi * min(1, h + 0.12))) * rng.uniform(0.75, 1.05)
        s = wide * rng.uniform(0.26, 0.44)
        balls.append((r * math.cos(a), r * math.sin(a), base + h * (height - base), s, s, s * 0.72))
    goals = crown(balls, dense)
    goals = goals[goals[:, 2] > base * 0.85]
    trunk = [(0.12 * math.sin(z * 1.1 + seed), 0.10 * math.cos(z * 0.9), z) for z in np.arange(0, base * 1.02, twig)]
    nodes, parent = colonise(trunk, goals, twig, wide * 0.75, twig * 1.5)
    radius, kids = thickness(parent, 0.0045 + height * 0.0005, 2.55)
    wood = tubes(nodes, parent, radius)
    tips = nodes[(radius < np.quantile(radius, 0.80)) & (nodes[:, 2] > base * 0.8)]
    # Clumps of different fullness, so that the sky shows between them.
    keep = 0.5 + 0.5 * np.sin(tips @ rng.normal(size=3) * 2.2 / wide + seed) * np.sin(tips @ rng.normal(size=3) * 3.1 / wide)
    tips = tips[rng.uniform(size=len(tips)) < 0.45 + 0.6 * keep]
    return wood, leaves(tips, each, spread, *leaf, hang)


def pine(seed, height, wide):
    global rng
    rng = np.random.default_rng(seed)
    nodes, parent, tips = [np.zeros(3)], [-1], []
    for z in np.arange(0.4, height, 0.4):
        nodes.append(np.array([0.05 * math.sin(z), 0.05 * math.cos(z * 1.3), z]))
        parent.append(len(nodes) - 2)
    trunk = len(nodes)
    for z in np.arange(height * 0.16, height * 0.985, 0.30):
        f = (z - height * 0.16) / (height * 0.84)
        for a in rng.uniform(0, 2 * math.pi, 5 if f < 0.9 else 3):
            reach = wide * (1 - f) ** 0.8 * rng.uniform(0.5, 1.15) * (1 + 0.18 * math.sin(a * 2 + seed)) + 0.12
            last = min(trunk - 1, int(z / 0.4))
            p = nodes[last] + (0, 0, z - nodes[last][2] + rng.uniform(-0.15, 0.15))
            sag = rng.uniform(0.45, 1.0)
            steps = max(2, int(reach / 0.28))
            for k in range(steps):
                q = (k + 1) / steps
                p = p + np.array([math.cos(a), math.sin(a), 0.38 - sag * q + 0.35 * q * q]) * reach / steps + rng.normal(size=3) * 0.03
                nodes.append(p)
                parent.append(last)
                last = len(nodes) - 1
                if q > 0.22:
                    tips.append(p)
                    for s in (-1, 1):
                        away = np.array([-math.sin(a) * s, math.cos(a) * s, -0.15]) * reach * 0.26 * (1.15 - q)
                        tips += [p + away * j for j in (0.4, 0.75, 1.0)]
    radius, _ = thickness(np.array(parent), 0.009, 2.0)
    return tubes(np.array(nodes), parent, radius), leaves(np.array(tips), 34, 0.10, 0.15, 0.008, 0.25)


def blades(seed, count, height, spread, lean, thick=0.0032, ears=0.35):
    global rng
    rng = np.random.default_rng(seed)
    v, f, tone = [], [], []
    for _ in range(count):
        a, r = rng.uniform(0, 2 * math.pi), spread * math.sqrt(rng.uniform())
        base = np.array([r * math.cos(a), r * math.sin(a), 0])
        h = height * rng.uniform(0.45, 1.0) * (1 - 0.35 * r / spread)
        d = a + rng.normal() * 0.8
        way = np.array([math.cos(d), math.sin(d), 0]) * lean * rng.uniform(0.2, 1.3)
        side = np.array([-math.sin(d), math.cos(d), 0]) if rng.uniform() < 0.5 else np.array([math.cos(d), math.sin(d), 0])
        at = len(v)
        for k in range(7):
            s = k / 6
            p = base + way * h * s**2.1 + (0, 0, h * (s - 0.16 * lean * s**3))
            w = thick * (1 - s**2.2) + 0.0003
            v += [p - side * w, p + side * w]
            if k:
                f.append((at + 2 * k - 2, at + 2 * k - 1, at + 2 * k + 1, at + 2 * k))
        if rng.uniform() < ears:
            tip = v[-1]
            for k in range(14):
                q = tip + (0, 0, height * (0.012 * k - 0.05)) + rng.normal(size=3) * 0.004 * height
                i = len(v)
                u = rng.normal(size=3) * 0.005 * height
                v += [q, q + u + (0, 0, 0.014 * height), q + (0, 0, 0.02 * height), q - u + (0, 0, 0.01 * height)]
                f.append((i, i + 1, i + 2, i + 3))
    return np.array(v), f


# ------------------------------------------------------------------ the studio
def material(name, color, through=0.0, rough=0.6, vary=0.25):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    out, add = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeMixShader")
    look, clear = n.new("ShaderNodeBsdfPrincipled"), n.new("ShaderNodeBsdfTranslucent")
    info, ramp = n.new("ShaderNodeNewGeometry"), n.new("ShaderNodeHueSaturation")
    for sock, out_ in (("Value", (1 - vary, 1 + vary)), ("Hue", (0.5 - vary * 0.09, 0.5 + vary * 0.05))):
        spread = n.new("ShaderNodeMapRange")
        spread.inputs["To Min"].default_value, spread.inputs["To Max"].default_value = out_
        l.new(info.outputs["Random Per Island"], spread.inputs["Value"])
        l.new(spread.outputs[0], ramp.inputs[sock])
    ramp.inputs["Color"].default_value = (*color, 1)
    l.new(ramp.outputs[0], look.inputs["Base Color"])
    l.new(ramp.outputs[0], clear.inputs["Color"])
    look.inputs["Roughness"].default_value = rough
    look.inputs["Specular IOR Level"].default_value = 0.35
    add.inputs[0].default_value = through
    l.new(look.outputs[0], add.inputs[1])
    l.new(clear.outputs[0], add.inputs[2])
    l.new(add.outputs[0], out.inputs[0])
    return m


def model(name, v, f, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in v], [], [tuple(int(i) for i in q) for q in f])
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def studio(size):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    s.cycles.device = "GPU"
    s.cycles.samples = int(SAMPLES)
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 10
    s.cycles.transmission_bounces = 8
    s.cycles.transparent_max_bounces = 16
    s.render.film_transparent = True
    s.render.resolution_x = s.render.resolution_y = size
    s.cycles.film_exposure = 0.5  # room for light above white; the game doubles it again
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_depth = "16"
    s.render.image_settings.color_mode = "RGBA"
    s.view_settings.view_transform = "Raw"
    # The sky of the game, all round. Its azimuth 0 is -z in the game, which is +y here.
    px = np.fromfile(SKY, "f4").reshape(256, 512, 3)
    img = bpy.data.images.new("sky", 512, 256, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.dstack([px[::-1], np.ones((256, 512))]).astype("f4").ravel())
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    n, l = w.node_tree.nodes, w.node_tree.links
    env = n.new("ShaderNodeTexEnvironment")
    env.image = img
    coord, turn = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeMapping")
    turn.name = "turn"
    l.new(coord.outputs["Generated"], turn.inputs[0])
    l.new(turn.outputs[0], env.inputs[0])
    l.new(env.outputs[0], n["Background"].inputs[0])
    sun = bpy.data.lights.new("sun", "SUN")
    sun.angle, sun.energy, sun.color = math.radians(1.2), 1.0, SUNLIGHT
    lamp = bpy.data.objects.new("sun", sun)
    s.collection.objects.link(lamp)
    cam = bpy.data.cameras.new("cam")
    cam.type = "ORTHO"
    eye = bpy.data.objects.new("cam", cam)
    s.collection.objects.link(eye)
    s.camera = eye
    ground = model("ground", [(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [(0, 1, 2, 3)], material("ground", (0.15, 0.115, 0.06), vary=0))
    ground.visible_camera = False
    return eye, lamp, turn


def shoot(name, objects, size, eye, lamp, turn):
    """`size` metres across. The camera stays on the -y side looking along +y; the light goes round instead."""
    s = bpy.context.scene
    height = math.asin(SUN[1])
    for i, view in enumerate(VIEWS):
        # Looking along +y with the sun `view` degrees to the right of straight ahead.
        a = math.radians(view)
        to = Vector((math.sin(a) * math.cos(height), math.cos(a) * math.cos(height), math.sin(height)))
        lamp.matrix_world = to.to_track_quat("Z", "Y").to_matrix().to_4x4()
        mine = math.atan2(SUN[0], -SUN[2])  # where the sun stands in the picture of the sky
        turn.inputs["Rotation"].default_value = (0, 0, a - mine)
        tip = math.radians(3)
        eye.data.ortho_scale = size
        eye.matrix_world = Matrix.Translation((0, -80 * math.cos(tip), size * 0.485 + 80 * math.sin(tip))) @ Matrix.Rotation(math.pi / 2 - tip, 4, "X")
        s.render.filepath = f"{OUT}/{name}-{i}.png"
        bpy.ops.render.render(write_still=True)
    for o in objects:
        bpy.data.objects.remove(o)


def main():
    t0 = time.time()
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    rig = studio(512)
    bark = material("bark", (0.115, 0.085, 0.062), rough=0.9)
    pale = material("pale", (0.34, 0.27, 0.21), rough=0.85)
    green = material("green", (0.135, 0.165, 0.034), 0.5, 0.42, 0.32)
    olive = material("olive", (0.165, 0.180, 0.070), 0.45, 0.38, 0.28)
    gold = material("gold", (0.38, 0.235, 0.036), 0.55, 0.5, 0.32)
    needle = material("needle", (0.055, 0.085, 0.032), 0.25, 0.5, 0.25)
    straw = material("straw", (0.36, 0.265, 0.105), 0.45, 0.55, 0.3)
    fresh = material("fresh", (0.155, 0.165, 0.042), 0.45, 0.5, 0.3)
    trees = {
        "oak": (broad(3, 9.6, 4.2, 1.9, 16, 0.30, (0.125, 0.040), 74, 0.27), bark, green, 11),
        "gum": (broad(8, 14.2, 3.3, 3.8, 15, 0.36, (0.18, 0.024), 92, 0.33, 0.8, 200), pale, olive, 15.4),
        "ash": (broad(21, 8.0, 3.2, 1.7, 12, 0.28, (0.11, 0.038), 66, 0.24), bark, gold, 9.2),
        "pine": (pine(5, 12.6, 2.9), bark, needle, 13.4),
        "bush": (broad(31, 1.65, 1.0, 0.1, 12, 0.075, (0.048, 0.015), 52, 0.06, 0, 200), bark, olive, 2.7),
    }
    for name, ((wood, leaf), a, b, size) in trees.items():
        made = [model("wood", *wood, a), model("leaf", *leaf, b)]
        shoot(name, made, size, *rig)
        print(f"{time.time() - t0:6.1f}s {name}: {len(leaf[1]) // 2} leaves", flush=True)
    made = [model("a", *blades(41, 520, 1.15, 0.42, 0.55, 0.0042, 0.6), straw), model("b", *blades(42, 260, 0.6, 0.45, 0.7), fresh)]
    shoot("clump", made, 1.5, *rig)
    bpy.context.scene.render.resolution_x = bpy.context.scene.render.resolution_y = 256
    for i, (seed, tall, mix) in enumerate(((51, 0.34, 0.45), (52, 0.42, 0.8), (53, 0.26, 0.3), (54, 0.52, 0.9))):
        made = [model("a", *blades(seed, int(210 * mix) + 20, tall, 0.20, 0.75, 0.0030, 0.45), straw), model("b", *blades(seed + 20, int(230 * (1.15 - mix)) + 20, tall * 0.72, 0.21, 0.8, 0.0032, 0), fresh)]
        shoot(f"grass{i}", made, 0.62, *rig)
    print(f"{time.time() - t0:6.1f}s done", flush=True)


main()
