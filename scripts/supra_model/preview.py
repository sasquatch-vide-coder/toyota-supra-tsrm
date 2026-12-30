"""Quick Cycles renders for checking the model against the photographs."""
import hashlib, os, pickle, sys, time, math
import numpy as np
import bpy
from mathutils import Matrix, Vector
from lib import *
import surfaces, materials
from cars import Car

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[sys.argv.index("--") + 1]
VIEWS = sys.argv[sys.argv.index("--") + 2].split(",")
SAMPLES = int(sys.argv[sys.argv.index("--") + 3]) if len(sys.argv) > sys.argv.index("--") + 3 else 48
CAR = Car(sys.argv[sys.argv.index("--") + 4] if len(sys.argv) > sys.argv.index("--") + 4 else "mk2")


def gpu():
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "OPTIX"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "OPTIX"
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "GPU"
    s.cycles.use_denoising = True
    s.cycles.denoiser = "OPTIX"
    s.cycles.max_bounces = 8
    s.cycles.transparent_max_bounces = 16


def world(img=None, strength=1.0):
    s = bpy.context.scene
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sun_elevation, sky.sun_rotation = math.radians(38), math.radians(215)
    try:
        sky.sun_disc = True
        sky.sun_intensity = 0.35
    except Exception:
        pass
    nt.links.new(sky.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 0.10 * strength


def look(pos, target, lens=50):
    c = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    bpy.context.scene.collection.objects.link(c)
    p, t = Vector(to_bl([pos])[0]), Vector(to_bl([target])[0])
    c.location = p
    c.rotation_euler = (t - p).to_track_quat("-Z", "Y").to_euler()
    c.data.lens = lens
    c.data.clip_start = 0.02
    return c


def photo_cam(name):
    c, (w, h) = CAR.module("surfaces").CAMS[name]
    o, f, r, u = surfaces.cam_basis(c)
    ob = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    bpy.context.scene.collection.objects.link(ob)
    R, U, B = (to_bl([q])[0] for q in (r, u, -f))
    M = Matrix(((R[0], U[0], B[0]), (R[1], U[1], B[1]), (R[2], U[2], B[2]))).to_4x4()
    M.translation = Vector(to_bl([o])[0])
    ob.matrix_world = M
    ob.data.sensor_width = 36
    ob.data.lens = c[6] * 2000 / w * 36
    return ob, (w, h)


def car(interior=True):
    materials.exterior(CAR.paint)
    # the shell takes a while to trim, so keep it until its sources change
    src = b"".join(open(os.path.join(HERE, n), "rb").read() for n in CAR.sources())
    cache = f"{OUT}/shell-{hashlib.md5(src).hexdigest()}.pkl"
    if os.path.exists(cache):
        k, C, glass = pickle.load(open(cache, "rb"))
    else:
        k = Kit("body")
        F, C, glass = CAR.module("exterior").assemble(k)
        pickle.dump((k, C, glass), open(cache, "wb"))
    k.build()
    w, fx = Kit("wheel"), Kit("caliper")
    CAR.module("wheel").assemble(w, fx)
    ws = w.build() + fx.build()
    for i, (s, z) in enumerate(CAR.corners):
        e = bpy.data.objects.new("hub%d" % i, None)
        bpy.context.scene.collection.objects.link(e)
        e.location = to_bl([(CAR.hub[0] * s, CAR.hub[1], z)])[0]
        e.rotation_euler = (0, 0, math.pi / 2 if s > 0 else -math.pi / 2)
        for o in ws:
            c = o.copy()
            c.parent = e
            bpy.context.scene.collection.objects.link(c)
    for o in ws:
        o.hide_render = True
    if interior:
        I = CAR.module("interior")
        materials.cabin(f"{OUT}/{CAR.decals}.png", CAR.tones)
        c = Kit("cabin")
        moving = I.assemble(c, C, glass)
        c.build()
        for name, (kit, M) in moving.items():
            B = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1.0]])
            e = bpy.data.objects.new(name, None)
            bpy.context.scene.collection.objects.link(e)
            e.matrix_world = Matrix((B @ M @ np.linalg.inv(B)).tolist())
            if name != "steering":
                e.matrix_world = e.matrix_world @ Matrix.Rotation(math.radians(-120), 4, "Y")
            for o in kit.build():
                o.parent = e


def ground():
    bpy.ops.mesh.primitive_plane_add(size=60)
    material("ground", (0.16, 0.16, 0.165), 0.8)
    bpy.context.object.data.materials.append(bpy.data.materials["ground"])


CAMS = {
    "side": ((-14, 0.75, 0.02), (0, 0.66, 0.02), 95),
    "front": ((0, 1.05, -8.2), (0, 0.62, 0), 62),
    "rear": ((0, 1.10, 8.2), (0, 0.62, 0), 62),
    "chase": ((-2.6, 1.35, 7.0), (0, 0.7, 0.4), 52),
    "hero": ((-3.0, 0.95, -5.4), (0.0, 0.62, -0.3), 50),
    "nose": ((-1.5, 0.85, -4.1), (-0.25, 0.50, -2.0), 70),
    "tail": ((-1.4, 1.15, 4.5), (-0.2, 0.62, 2.1), 62),
    "wheel": ((-2.5, 0.55, -2.3), (-0.8, 0.33, -1.32), 85),
    "door": ((-3.0, 1.15, 0.6), (-0.8, 0.85, 0.2), 60),
    "top": ((0.01, 9.0, -0.0), (0, 0, 0.0), 60),
    "cornerF": ((-2.1, 0.75, -2.75), (-0.76, 0.50, -2.02), 80),
    "hood": ((-1.2, 1.55, -3.1), (-0.15, 0.80, -1.5), 60),
    "cornerR": ((-2.0, 0.75, 3.0), (-0.78, 0.50, 2.10), 80),
    "dlo": ((-3.2, 1.15, -1.2), (-0.7, 1.02, -0.05), 75),
    "glassF": ((0.9, 1.75, -2.6), (0.0, 1.05, -0.5), 60),
    "apillar": ((-1.9, 1.5, -1.7), (-0.74, 0.91, -0.66), 110),
    "sill": ((-2.4, 0.6, -0.2), (-0.80, 0.30, -0.75), 70),
    "hatchc": ((-1.7, 1.6, 2.9), (-0.55, 0.98, 1.95), 80),
    "roof": ((-2.2, 2.1, -2.0), (-0.4, 1.25, -0.1), 70),
    "z1": ((-1.15, 1.35, -1.35), (-0.725, 0.915, -0.83), 110),
    "z2": ((-1.6, 1.55, -0.9), (-0.60, 1.25, -0.07), 130),
    "drv": ((-0.355, 1.10, 0.28), (-0.30, 0.94, -0.60), 19),
    "dashR": ((0.10, 1.12, 0.22), (0.18, 0.78, -0.45), 26),
    "clus": ((-0.355, 1.08, 0.0), (-0.355, 0.86, -0.56), 40),
    "stackv": ((-0.12, 0.98, 0.05), (0.02, 0.66, -0.37), 32),
    "door1": ((-0.10, 1.05, 0.05), (-0.75, 0.70, -0.05), 24),
    "seats": ((0.05, 1.15, -0.45), (0.10, 0.70, 0.45), 22),
    "roof1": ((-0.355, 0.95, 0.35), (-0.05, 1.25, -0.25), 22),
    "back1": ((0.0, 1.10, 0.10), (0.0, 0.75, 1.2), 20),
}


for i, v in enumerate(VIEWS):  # name:eye:target:lens, with x/y/z points
    if ":" in v:
        n, p, t, l = v.split(":")
        CAMS[n] = (tuple(map(float, p.split("/"))), tuple(map(float, t.split("/"))), float(l))
        VIEWS[i] = n

INSIDE = ("drv", "dashR", "clus", "stackv", "door1", "seats", "roof1", "back1")


def shoot(names, res=(1280, 800)):
    s = bpy.context.scene
    s.cycles.samples = SAMPLES
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "AgX - Medium High Contrast"
    for n in names:
        s.view_settings.exposure = 2.2 if n in INSIDE else 0.0
        if n in CAR.module("surfaces").CAMS:
            cam, (w, h) = photo_cam(n)
            s.render.resolution_x, s.render.resolution_y = w, h
        else:
            p, t, lens = CAMS[n]
            cam = look(p, t, lens)
            s.render.resolution_x, s.render.resolution_y = res
        s.camera = cam
        s.render.image_settings.file_format = "JPEG"
        s.render.image_settings.quality = 92
        s.render.filepath = f"{OUT}/p_{n}.jpg"
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    t = time.time()
    reset()
    gpu()
    world()
    car(any(v in INSIDE or v in CAR.module("surfaces").CAMS for v in VIEWS) and not os.environ.get("SHELL_ONLY"))
    ground()
    print("built", round(time.time() - t, 1), "s; tris", sum(len(o.data.loop_triangles) or sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH" and not o.hide_render))
    shoot(VIEWS)
    print("done", round(time.time() - t, 1), "s")
