"""Models the crowd and photographs each person from five sides, for the game to light and to dress.

blender -b --factory-startup --python-use-system-env --python people.py -- <work dir>

Each picture is 2.2 m across. Two are written per person and side: <pose>-<side>-n.png holds which way each point
faces (x, y in red and green), <pose>-<side>-m.png what it is (red: 0 hair, 1/3 trousers, 2/3 shirt, 1 skin) and how
much light its folds let in (green). sheet.cjs packs them, with FLAT=1.
"""
import math
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

OUT = sys.argv[sys.argv.index("--") + 1]
SIDES = (0, 45, 90, 135, 180)
HAIR, LEGS, SHIRT, SKIN = 0.0, 1 / 3, 2 / 3, 1.0


def limb(points, radii, squash=(1, 1), step=0.012):
    """Balls along a line, close enough to read as one solid."""
    out = []
    for (a, b), (r, s) in zip(zip(points, points[1:]), zip(radii, radii[1:])):
        a, b = Vector(a), Vector(b)
        n = max(2, int((b - a).length / step))
        out += [(a.lerp(b, i / n), r + (s - r) * i / n, squash) for i in range(n + 1)]
    return out


def solid(name, balls, voxel, folds):
    """Melts balls into one skin."""
    v, f = [], []
    ico = bpy.data.meshes.new("ball")
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
    unit, faces = [p.co.copy() for p in bm.verts], [[p.index for p in q.verts] for q in bm.faces]
    bm.free()
    bpy.data.meshes.remove(ico)
    for c, r, (w, d) in balls:
        at = len(v)
        v += [(c.x + p.x * r * w, c.y + p.y * r * d, c.z + p.z * r) for p in unit]
        f += [[i + at for i in q] for q in faces]
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    re = o.modifiers.new("melt", "REMESH")
    re.mode, re.voxel_size, re.use_smooth_shade = "VOXEL", voxel, True
    so = o.modifiers.new("soft", "SMOOTH")
    so.factor, so.iterations = 0.5, 9
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    if folds:
        for p in me.vertices:
            q = p.co * 7
            q.z *= 1.7
            lines = 1 - abs(noise.noise(q + Vector((3, 1, 7)))) * 3.2
            p.co += p.normal * folds * max(-1, lines)
    return me


def person(pose, seat, look):
    """`pose`: hands and elbows for each arm, how far the chest leans and whether they sit."""
    lean, arms, sits, nod = pose
    base = 0.09 if sits else 0.92
    hip = Vector((0, 0.02, base))
    chest = hip + Vector((0, -lean * 0.42, 0.40 * math.cos(lean)))
    neck = chest + Vector((0, -lean * 0.12, 0.13))
    head = neck + Vector((0, -0.03 - lean * 0.06 - nod * 0.05, 0.155))
    wide, belly = look["wide"], look["belly"]
    shirt = limb([hip + Vector((0, 0, 0.02)), hip.lerp(chest, 0.5), chest, neck - Vector((0, 0, 0.05))], [0.135 * wide, (0.13 + belly) * wide, 0.145 * wide, 0.085], (1.22, 0.86))
    skin, trousers = [], limb([hip + Vector((0, 0, 0.03)), hip - Vector((0, 0, 0.03))], [0.14 * wide, 0.135 * wide], (1.15, 0.92))
    for s, (elbow, hand) in zip((-1, 1), arms):
        shoulder = chest + Vector((s * 0.185 * wide, 0.0, 0.055))
        elbow, hand = shoulder + Vector((s * elbow[0], elbow[1], elbow[2])), shoulder + Vector((s * hand[0], hand[1], hand[2]))
        if look["sleeves"]:
            shirt += limb([shoulder, elbow, elbow.lerp(hand, 0.85)], [0.066, 0.053, 0.04])
        else:
            shirt += limb([shoulder, shoulder.lerp(elbow, 0.62)], [0.068, 0.061])
            skin += limb([shoulder.lerp(elbow, 0.5), elbow, hand], [0.045, 0.040, 0.029])
        skin += limb([hand, hand + (hand - elbow).normalized() * 0.085], [0.034, 0.030], (1.1, 0.8))
        root = hip + Vector((s * 0.085, -0.01, -0.02))
        if sits:
            knee = root + Vector((s * 0.06, -0.43, 0.035))
            foot = knee + Vector((s * 0.01, 0.02 if lean > 0.2 else -0.07, -0.44))
        else:
            knee = root + Vector((s * 0.025, -0.02, -0.43))
            foot = knee + Vector((s * 0.02, 0.02, -0.41))
        trousers += limb([root, knee, foot], [0.092 * wide, 0.064, 0.050])
        trousers += limb([foot - Vector((0, -0.03, 0.02)), foot - Vector((0, 0.12, 0.035))], [0.045, 0.04], (0.95, 1))
    skin += limb([neck - Vector((0, 0, 0.05)), head - Vector((0, 0, 0.05))], [0.055, 0.052])
    skin += limb([head + Vector((0, -0.012, 0.03)), head + Vector((0, -0.022, -0.075))], [0.092, 0.062], (0.88, 1.02))
    skin += [(head + Vector((0, -0.108, -0.018)), 0.017, (0.8, 1)), (head + Vector((-0.083, 0.0, -0.01)), 0.022, (0.5, 1)), (head + Vector((0.083, 0.0, -0.01)), 0.022, (0.5, 1))]
    hair = [(head + Vector((0, 0.013, 0.050)), 0.097, (0.93, 1.02)), (head + Vector((0, 0.035, 0.0)), 0.088, (0.98, 0.95))]
    if look["hair"] == "long":
        hair += limb([head + Vector((0, 0.045, 0.0)), head + Vector((0, 0.075, -0.16)), head + Vector((0, 0.07, -0.25))], [0.095, 0.085, 0.05], (1.0, 0.62))
        hair += [(head + Vector((x, -0.015, -0.03)), 0.05, (0.5, 1)) for x in (-0.085, 0.085)]
    if look["hair"] == "cap":
        hair += limb([head + Vector((0, -0.06, 0.055)), head + Vector((0, -0.165, 0.035))], [0.062, 0.05], (1.1, 0.8))
    extra = []
    if look.get("phone"):
        p = sum((chest + Vector((s * (0.185 * wide + h[0]), h[1], 0.055 + h[2])) for s, (_, h) in zip((-1, 1), arms)), Vector()) / 2
        extra = [(p + Vector((x * 0.02, -0.05, z * 0.02 + 0.03)), 0.017, (1, 0.5)) for x in range(-4, 5) for z in range(-2, 3)]
    parts = [("trousers", trousers, 0.011, 0.007, LEGS), ("shirt", shirt, 0.011, 0.008, SHIRT), ("skin", skin, 0.008, 0, SKIN), ("hair", hair, 0.008, 0.004, HAIR)]
    if extra:
        parts.append(("phone", extra, 0.008, 0, HAIR))
    made = []
    for name, balls, voxel, folds, value in parts:
        o = bpy.data.objects.new(name, solid(name, balls, voxel, folds))
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.clear()
        o.data.materials.append(cover(value))
        for face in o.data.polygons:
            face.use_smooth = True
        o.matrix_world = Matrix.Translation((0, 0, seat))
        made.append(o)
    return made


covers = {}


def cover(value):
    """Shows either the way a surface faces or what it is, by the mode of the scene."""
    if value in covers:
        return covers[value]
    m = bpy.data.materials.new(f"m{value:.2f}")
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    out, glow, geo = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeEmission"), n.new("ShaderNodeNewGeometry")
    turn, scale = n.new("ShaderNodeVectorTransform"), n.new("ShaderNodeVectorMath")
    turn.vector_type, turn.convert_from, turn.convert_to = "NORMAL", "WORLD", "CAMERA"
    scale.operation = "MULTIPLY_ADD"
    scale.inputs[1].default_value = scale.inputs[2].default_value = (0.5, 0.5, 0.5)
    ao, what, mix = n.new("ShaderNodeAmbientOcclusion"), n.new("ShaderNodeCombineColor"), n.new("ShaderNodeMix")
    ao.samples, ao.inputs["Distance"].default_value = 24, 0.22
    what.inputs[0].default_value = value
    mix.data_type = "RGBA"
    mode = n.new("ShaderNodeAttribute")
    mode.attribute_type, mode.attribute_name = "VIEW_LAYER", "mode"
    l.new(geo.outputs["Normal"], turn.inputs[0])
    l.new(turn.outputs[0], scale.inputs[0])
    l.new(ao.outputs["AO"], what.inputs[1])
    l.new(mode.outputs["Fac"], mix.inputs[0])
    l.new(scale.outputs[0], mix.inputs[6])
    l.new(what.outputs[0], mix.inputs[7])
    l.new(mix.outputs[2], glow.inputs[0])
    l.new(glow.outputs[0], out.inputs[0])
    covers[value] = m
    return m


for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
s = bpy.context.scene
s.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "OPTIX"
s.cycles.device, s.cycles.samples, s.cycles.use_denoising = "GPU", 48, False
s.render.film_transparent = True
s.render.resolution_x = s.render.resolution_y = 256
s.render.image_settings.file_format, s.render.image_settings.color_mode, s.render.image_settings.color_depth = "PNG", "RGBA", "16"
s.view_settings.view_transform = "Raw"
s["mode"] = 0.0
eye = bpy.data.objects.new("eye", bpy.data.cameras.new("eye"))
eye.data.type, eye.data.ortho_scale = "ORTHO", 2.2
eye.matrix_world = Matrix.Translation((0, -10, 1.1)) @ Matrix.Rotation(math.pi / 2, 4, "X")
s.collection.objects.link(eye)
s.camera = eye

# Where elbow and hand are from the shoulder: outwards, back, up.
lap = ((0.05, -0.05, -0.26), (-0.06, -0.27, -0.33))
knees = ((0.05, -0.17, -0.22), (-0.09, -0.36, -0.17))
drink = ((0.05, -0.08, -0.25), (-0.05, -0.27, -0.10))
up = ((0.13, -0.05, 0.22), (0.10, -0.08, 0.50))
fist = ((0.17, -0.06, 0.14), (0.05, -0.12, 0.40))
hang = ((0.06, 0.02, -0.28), (0.05, -0.06, -0.52))
hips = ((0.18, 0.05, -0.24), (0.01, -0.07, -0.36))
film = ((0.08, -0.18, -0.12), (-0.11, -0.30, 0.10))
clap = ((0.10, -0.12, -0.18), (-0.15, -0.31, 0.02))
PEOPLE = {
    "sit-lap": ((0.05, (lap, lap), True, 0.3), dict(wide=1.0, belly=0.0, sleeves=False, hair="short")),
    "sit-lean": ((0.55, (knees, knees), True, -0.6), dict(wide=1.05, belly=0.02, sleeves=True, hair="cap")),
    "sit-drink": ((0.10, (lap, drink), True, 0), dict(wide=0.88, belly=0.0, sleeves=False, hair="long")),
    "sit-clap": ((0.12, (clap, clap), True, 0), dict(wide=1.12, belly=0.04, sleeves=False, hair="cap")),
    "stand": ((0.0, (hang, hips), False, 0), dict(wide=1.04, belly=0.02, sleeves=True, hair="short")),
    "film": ((0.02, (film, film), False, 0), dict(wide=0.92, belly=0.0, sleeves=False, hair="long", phone=True)),
    "cheer": ((-0.05, (up, up), False, -0.5), dict(wide=1.0, belly=0.0, sleeves=False, hair="short")),
    "fist": ((0.0, (hips, fist), False, -0.3), dict(wide=0.96, belly=0.0, sleeves=True, hair="cap")),
}
for name, (pose, look) in PEOPLE.items():
    made = person(pose, 0.5 if pose[2] else 0.02, look)
    for i, side in enumerate(SIDES):
        for o in made:
            o.matrix_world = Matrix.Rotation(math.radians(side), 4, "Z") @ Matrix.Translation((0, 0, 0.5 if pose[2] else 0.02))
        for mode, tag in ((0.0, "n"), (1.0, "m")):
            s["mode"] = mode
            bpy.context.view_layer.update()
            s.render.filepath = f"{OUT}/{name}-{i}-{tag}.png"
            bpy.ops.render.render(write_still=True)
    for o in made:
        bpy.data.objects.remove(o)
    print("made", name, flush=True)
