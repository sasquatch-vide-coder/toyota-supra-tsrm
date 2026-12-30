"""The garage the cars are shown in: a block-walled workshop with a glass door, long light bars and retro stripes.

Coordinates match the cars: metres, x right, y up, z towards the tail; the car stands on the origin.
The floor and walls are plain sheets whose light goes into a picture (garage-light.webp); the game gives them
their blocks, joints and stains (garage/room.ts). Everything else carries its light in its points.
The light bars must stay where they are: the cars were lit by them.
"""
import json
import os
import numpy as np
from lib import *
import exterior as E
from garage import turned, words

X, Z, H = 7.4, 8.2, 4.3  # half width, half length, height
BARS = [(x, z) for x in (-2.35, 2.35) for z in (-3.1, 0.35, 3.8)]
GLOW = 34.0

# Linear colours; the packer writes them into the model. room.ts says how each one shines.
COLORS = {
    "floor": (0.17, 0.168, 0.162), "line": (0.62, 0.36, 0.035), "wall": (0.42, 0.415, 0.40), "deck": (0.060, 0.063, 0.070),
    "girder": (0.030, 0.031, 0.034), "duct": (0.40, 0.41, 0.42), "red": (0.42, 0.016, 0.010), "orange": (0.62, 0.13, 0.012), "yellow": (0.66, 0.36, 0.025),
    "white": (0.70, 0.70, 0.68), "metal": (0.40, 0.40, 0.41), "chrome": (0.62, 0.62, 0.63), "dark": (0.075, 0.078, 0.085), "black": (0.020, 0.020, 0.022), "rubber": (0.026, 0.026, 0.027),
    "wood": (0.33, 0.185, 0.085), "peg": (0.105, 0.108, 0.115), "card": (0.33, 0.215, 0.12), "tape": (0.45, 0.33, 0.19), "blue": (0.025, 0.09, 0.27), "green": (0.02, 0.13, 0.055),
    "gold": (0.72, 0.43, 0.10), "print": (0.012, 0.012, 0.014), "iron": (0.12, 0.115, 0.11), "cast": (0.33, 0.33, 0.33), "tire": (0.052, 0.052, 0.053), "alloy": (0.52, 0.53, 0.55),
    "lamp": (1.0, 0.97, 0.92), "led": (1.0, 0.86, 0.66), "neon": (1.0, 0.075, 0.03), "neonb": (1.0, 0.30, 0.03), "neonc": (1.0, 0.60, 0.10), "exit": (0.05, 1.0, 0.35), "pane": (1.0, 0.56, 0.34),
}
GLOWS = {"lamp": GLOW, "led": 9.0, "neon": 7.0, "neonb": 7.0, "neonc": 7.0, "exit": 2.5, "pane": 0.55}

# Where the light of each sheet lies in the picture: left, top, width, height in pixels.
SHEET = (2048, 1360)
PLACES = {"floor": (4, 4, 1210, 1342), "ahead": (1224, 4, 816, 238), "behind": (1224, 250, 816, 238), "left": (1224, 496, 816, 216), "right": (1224, 720, 816, 216)}


# ---------------------------------------------------------------- shapes
def sheet(o, u, v, nu, nv, place=None):
    """Flat grid from corner o along u and v, fine enough to carry baked light, or mapped to its place in the picture."""
    o, u, v = A(o, float), A(u, float), A(v, float)
    s, t = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv), indexing="ij")
    p = o + s[..., None] * u + t[..., None] * v
    f = [(i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j + 1, i * nv + j + 1) for i in range(nu - 1) for j in range(nv - 1)]
    n = np.cross(u, v)
    uv = None
    if place:
        x, y, w, h = PLACES[place]
        uv = np.stack([(x + s * w) / SHEET[0], (y + (1 - t) * h) / SHEET[1]], -1).reshape(-1, 2)
    return Part(p.reshape(-1, 3), f, np.tile(n / np.linalg.norm(n), (nu * nv, 1)), uv)


def cube(w, h, d, x, y, z, r=0.006, step=0.16):
    """A box standing on y, with rounded edges, cut finely enough for light to fall off across it."""
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = (v.co.x * w, v.co.y * h, v.co.z * d)
    for a, size in enumerate((w, h, d)):
        no = [0, 0, 0]
        no[a] = 1
        n = min(40, int(size / step))
        for i in range(1, n + 1):
            co = [0, 0, 0]
            co[a] = size * (i / (n + 1) - 0.5)
            bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=co, plane_no=no)
    r = min(r, 0.45 * min(w, h, d))
    if r > 0:
        edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle() > 1]
        bmesh.ops.bevel(bm, geom=edges, offset=r, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
    bm.verts.index_update()
    p = Part([tuple(v.co) for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces])
    bm.free()
    return split(p.move(x, y + h / 2, z), 50)


def bar(a, b, r, n=8):
    """A straight rod from a to b."""
    return split(tube([a, b], r, n), 50)


def pipe(points, r, n=10, bend=0.05):
    """A pipe through points with bent corners."""
    p = [A(q, float) for q in points]
    out = [p[0]]
    for a, b, c in zip(p, p[1:], p[2:]):
        k = min(bend, 0.45 * np.linalg.norm(b - a), 0.45 * np.linalg.norm(c - b))
        s, e = b + (a - b) / np.linalg.norm(a - b) * k, b + (c - b) / np.linalg.norm(c - b) * k
        out += [(1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e for t in np.linspace(0, 1, 6)]
    return split(tube([tuple(q) for q in out + [p[-1]]], r, n), 50)


def round_(profile, at, axis="y", n=28):
    """A turned shape from (radius, height) points in either order: the wall must face out for its light."""
    r, h = A(profile, float).T
    return turned(profile if ((r[1:] + r[:-1]) * np.diff(h)).sum() >= 0 else profile[::-1], at, axis, n)


def stand(k, make, turn, x, z, y=0.0):
    """Builds something in its own frame (x along it, y up, z out of it) and sets it down, turned."""
    q = Kit("q")
    make(q)
    for m, ps in q.parts.items():
        k.add(m, *[p.xf(rot((0, 1, 0), turn), (x, y, z)) for p in ps])


def tyre(x, y, z, axis="y", r=0.317, w=0.205, n=32):
    a = w / 2
    prof = [(0.205, -a + 0.016), (0.222, -a + 0.002), (0.262, -a), (r - 0.018, -a + 0.012), (r - 0.004, -a + 0.026)]
    for q in np.linspace(-a + 0.046, a - 0.046, 3):
        prof += [(r, q - 0.006), (r - 0.007, q - 0.005), (r - 0.007, q + 0.005), (r, q + 0.006)]
    prof += [(r - 0.004, a - 0.026), (r - 0.018, a - 0.012), (0.262, a), (0.222, a - 0.002), (0.205, a - 0.016), (0.200, 0.0), (0.205, -a + 0.016)]
    return round_(prof[::-1], (x, y, z), axis, n)


# ---------------------------------------------------------------- furniture, each with its back to z=0
def drawers(k, x, y, z, w, rows, mat="red"):
    """Drawer fronts with full-width pulls, from the bottom up."""
    for h in rows:
        k.add(mat, cube(w, h - 0.008, 0.020, x, y, z, 0.004, 0.3))
        k.add("chrome", cube(w - 0.03, 0.017, 0.016, x, y + h - 0.030, z + 0.015, 0.006, 0.3))
        y += h
    return y


def rollcab(k, w=1.16, top=True, mat="red"):
    d = 0.56
    k.add(mat, cube(w, 0.80, d, 0, 0.14, d / 2 + 0.03, 0.010))
    half = (w - 0.07) / 2
    for s in (-1, 1):
        rows = (0.225, 0.165, 0.13, 0.13, 0.125) if s < 0 else (0.13, 0.13, 0.13, 0.13, 0.13, 0.125)
        drawers(k, s * (half / 2 + 0.006), 0.152, d + 0.038, half, rows, mat)
    k.add("black", cube(w + 0.02, 0.028, d + 0.03, 0, 0.94, d / 2 + 0.03, 0.006))
    for a in (-w / 2 + 0.09, w / 2 - 0.09):
        for b in (0.10, d - 0.04):
            k.add("rubber", round_([(0, -0.022), (0.056, -0.022), (0.060, -0.014), (0.060, 0.014), (0.056, 0.022), (0, 0.022)], (a, 0.060, b), "x", 20))
            k.add("metal", cube(0.062, 0.075, 0.066, a, 0.070, b, 0.004))
    k.add("chrome", pipe([(w / 2 + 0.002, 0.80, 0.10), (w / 2 + 0.06, 0.80, 0.10), (w / 2 + 0.06, 0.80, d - 0.03), (w / 2 + 0.002, 0.80, d - 0.03)], 0.011, 10, 0.04))
    if top:
        k.add(mat, cube(w - 0.02, 0.44, 0.42, 0, 0.968, 0.25, 0.010), cube(w, 0.026, 0.44, 0, 1.408, 0.25, 0.008))
        q = drawers(k, 0, 0.978, 0.466, w - 0.06, (0.10, 0.085, 0.075), mat)
        for i in range(3):
            drawers(k, (i - 1) * (w - 0.06) / 3, q, 0.466, (w - 0.06) / 3 - 0.008, (0.075, 0.075), mat)
        k.add("white", words("TSRM", 0.042, (0, 1.421 - 0.013, 0.471), across=(1, 0, 0), up=(0, 1, 0), depth=0.002))


def locker(k, w=0.92, h=1.95, mat="dark"):
    d = 0.50
    k.add(mat, cube(w, h, d, 0, 0.05, d / 2 + 0.01, 0.008))
    for s in (-1, 1):
        k.add(mat, cube(w / 2 - 0.012, h - 0.05, 0.018, s * w / 4, 0.075, d + 0.018, 0.005))
        k.add("chrome", cube(0.016, 0.17, 0.022, s * 0.035, 1.02, d + 0.038, 0.006))
        for i in range(5):
            k.add("black", cube(w / 2 - 0.16, 0.010, 0.004, s * w / 4, h - 0.12 - i * 0.030, d + 0.0275, 0.001, 0.3))
    k.add("yellow", cube(w - 0.03, 0.030, 0.003, 0, 1.52, d + 0.0275, 0.001, 0.3))


def bench(k, w=3.3):
    d = 0.72
    k.add("wood", cube(w, 0.062, d, 0, 0.880, d / 2 + 0.02, 0.008, 0.11))
    for x in (-w / 2 + 0.06, 0.32, w / 2 - 0.06):
        for z in (0.09, d - 0.06):
            k.add("dark", cube(0.060, 0.880, 0.060, x, 0, z, 0.004))
    k.add("dark", cube(w - 0.14, 0.070, 0.030, 0, 0.805, d - 0.045, 0.003), cube(w - 0.14, 0.070, 0.030, 0, 0.805, 0.075, 0.003))
    k.add("metal", cube(1.90, 0.022, d - 0.16, -0.62, 0.24, d / 2 + 0.02, 0.003))
    k.add("red", cube(1.14, 0.60, d - 0.14, 0.97, 0.20, d / 2 + 0.01, 0.006))
    drawers(k, 0.97, 0.215, d - 0.050, 1.10, (0.20, 0.14, 0.13, 0.11))
    # vise: jaws, screw and swivel base
    x, z = -w / 2 + 0.34, d - 0.10
    k.add("blue", round_([(0, 0.050), (0.060, 0.050), (0.078, 0.030), (0.092, 0.018), (0.092, 0)], (x, 0.942, z - 0.10), "y", 32))
    k.add("blue", cube(0.100, 0.075, 0.170, x, 0.990, z - 0.10, 0.014), cube(0.150, 0.085, 0.052, x, 1.045, z - 0.055, 0.012), cube(0.150, 0.110, 0.048, x, 1.020, z + 0.075, 0.012), cube(0.062, 0.052, 0.200, x, 0.995, z + 0.00, 0.008))
    k.add("chrome", cube(0.150, 0.024, 0.010, x, 1.103, z - 0.026, 0.002), cube(0.150, 0.024, 0.010, x, 1.103, z + 0.048, 0.002), bar((x, 1.035, z + 0.09), (x, 1.035, z + 0.165), 0.013, 14), bar((x - 0.12, 1.062, z + 0.152), (x + 0.12, 1.008, z + 0.152), 0.0065, 10))
    # bench grinder
    x, z = w / 2 - 0.36, 0.34
    k.add("green", cube(0.20, 0.030, 0.16, x, 0.942, z, 0.008), cube(0.090, 0.090, 0.090, x, 0.968, z, 0.012), round_([(0, -0.105), (0.070, -0.105), (0.080, -0.090), (0.080, 0.090), (0.070, 0.105), (0, 0.105)], (x, 1.105, z), "x", 32))
    for s in (-1, 1):
        k.add("iron", round_([(0, -0.016), (0.100, -0.016), (0.104, -0.010), (0.104, 0.010), (0.100, 0.016), (0, 0.016)], (x + s * 0.165, 1.105, z), "x", 36))
        k.add("card", round_([(0, -0.0125), (0.090, -0.0125), (0.090, 0.0125), (0, 0.0125)], (x + s * 0.165, 1.105, z + 0.022), "x", 36))
        k.add("metal", cube(0.050, 0.010, 0.060, x + s * 0.165, 1.075, z + 0.135, 0.002))
    # oil, spray cans, a radio and small parts
    for i, m in enumerate(("yellow", "red", "white", "blue", "black", "yellow")):
        q = -0.62 + i * 0.128
        k.add(m, cube(0.092, 0.205, 0.066, q, 0.942, 0.13, 0.016))
        k.add("white" if m in ("red", "black", "blue") else "black", cube(0.074, 0.085, 0.002, q, 0.985, 0.1645, 0.0005, 0.3))
        k.add("black", round_([(0, 0.032), (0.018, 0.032), (0.018, 0.0)], (q + 0.02, 1.145, 0.13), "y", 16))
    for i, m in enumerate(("blue", "orange", "white", "red", "green")):
        q = 0.26 + i * 0.078
        k.add(m, round_([(0, 0.170), (0.013, 0.170), (0.024, 0.158), (0.032, 0.150), (0.032, 0.004), (0.030, 0.0)], (q, 0.942, 0.12), "y", 20))
        k.add("white", round_([(0, 0.205), (0.0145, 0.205), (0.0155, 0.202), (0.0155, 0.168)], (q, 0.942, 0.12), "y", 16))
    x = 0.86
    k.add("black", cube(0.34, 0.185, 0.115, x, 0.942, 0.16, 0.018), pipe([(x - 0.13, 1.120, 0.16), (x - 0.13, 1.175, 0.16), (x + 0.13, 1.175, 0.16), (x + 0.13, 1.120, 0.16)], 0.007, 8, 0.03))
    for s in (-1, 1):
        k.add("metal", round_([(0, 0.0), (0.052, 0.0), (0.060, 0.006), (0.064, 0.0)], (x + s * 0.105, 1.030, 0.2175), "z", 28))
    k.add("chrome", cube(0.074, 0.030, 0.004, x, 1.060, 0.2175, 0.001), bar((x + 0.15, 1.12, 0.13), (x + 0.29, 1.47, 0.10), 0.0022, 6))
    k.add("white", round_([(0, 0.004), (0.036, 0.004), (0.036, 0.095), (0.041, 0.095), (0.041, 0.0), (0, 0.0)][::-1], (-0.86, 0.942, 0.50), "y", 24), pipe([(-0.82, 1.020, 0.50), (-0.790, 1.015, 0.50), (-0.790, 0.968, 0.50), (-0.82, 0.963, 0.50)], 0.0055, 8, 0.02))
    # what lies about: a tray of pistons, a cloth and a socket set
    k.add("black", cube(0.42, 0.012, 0.28, -0.40, 0.942, 0.48, 0.005))
    for i in range(3):
        k.add("alloy", round_([(0, 0.078), (0.040, 0.078), (0.043, 0.075), (0.043, 0.066), (0.041, 0.065), (0.043, 0.062), (0.043, 0.052), (0.041, 0.051), (0.043, 0.048), (0.043, 0.0)], (-0.52 + i * 0.115, 0.955, 0.50), "y", 32))
    k.add("red", cube(0.36, 0.030, 0.20, 0.30, 0.942, 0.52, 0.006))
    k.add("black", cube(0.33, 0.006, 0.17, 0.30, 0.968, 0.52, 0.002))
    for i in range(10):
        for j in range(3):
            r = 0.006 + 0.0007 * i + 0.0012 * j
            k.add("chrome", round_([(0, 0.020), (r * 0.7, 0.020), (r, 0.018), (r, 0)], (0.165 + i * 0.030, 0.972, 0.465 + j * 0.052), "y", 12))
    # below: boxes
    q = -1.46
    for m, wide, tall in (("card", 0.40, 0.27), ("card", 0.34, 0.20), ("dark", 0.44, 0.24), ("card", 0.36, 0.30)):
        carton(k, q + wide / 2, 0.262, 0.40, wide, tall, 0.40, m)
        q += wide + 0.07


def carton(k, x, y, z, w, h, d, mat="card"):
    """A taped box, or a tote with a lid."""
    k.add(mat, cube(w, h, d, x, y, z, 0.005))
    if mat == "card":
        k.add("tape", cube(0.050, 0.0016, d + 0.002, x, y + h, z, 0.0004, 0.2), cube(0.050, 0.070, 0.0016, x, y + h - 0.070, z + d / 2 + 0.0008, 0.0004, 0.2))
        k.add("white", cube(w * 0.30, h * 0.30, 0.0016, x + w * 0.26, y + h * 0.16, z + d / 2 + 0.0008, 0.0004, 0.3))
    else:
        k.add("yellow" if mat == "black" else mat, cube(w + 0.024, 0.030, d + 0.024, x, y + h, z, 0.008))
        k.add("black", cube(0.11, 0.034, 0.020, x, y + h - 0.040, z + d / 2 + 0.008, 0.005))


def spanner(at, size, turn=0):
    """A combination spanner lying flat, its open end up."""
    s = size
    t = np.radians(np.linspace(-62, 242, 22))
    head = [(0.115 * s * np.cos(a), 0.95 * s + 0.115 * s * np.sin(a)) for a in t]
    jaw = [(-0.050 * s, 0.985 * s), (-0.050 * s, 0.930 * s), (0.050 * s, 0.930 * s), (0.050 * s, 0.985 * s)]
    outline = [p for p in head if not (abs(p[0]) < 0.052 * s and p[1] > 0.95 * s)]
    left = [p for p in outline if p[0] < 0 and p[1] > 0.88 * s][::-1]
    right = [p for p in outline if p[0] > 0 and p[1] > 0.88 * s]
    ring = [(0.082 * s * np.cos(a), 0.085 * s + 0.082 * s * np.sin(a)) for a in np.radians(np.linspace(120, 420, 20))]
    loop = [(0.034 * s, 0.86 * s)] + sorted(right, key=lambda p: p[1]) + jaw[::-1] + sorted(left, key=lambda p: -p[1]) + [(-0.034 * s, 0.86 * s)] + ring
    hole = [(0.044 * s * np.cos(a), 0.085 * s + 0.044 * s * np.sin(a)) for a in np.arange(12) * np.pi / 6]
    return prism(loop, 0.007, 0.0012, 1, [hole]).xf(rot((0, 0, 1), turn), at)


def pegboard(k, w=3.3):
    y0, h = 1.62, 1.12
    k.add("peg", cube(w, h, 0.016, 0, y0, 0.030, 0.002, 0.10))
    k.add("metal", cube(w + 0.04, 0.030, 0.034, 0, y0 - 0.030, 0.022, 0.003), cube(w + 0.04, 0.030, 0.034, 0, y0 + h, 0.022, 0.003))
    f = 0.046
    for i in range(12):  # spanners, largest first
        s = 0.36 - 0.021 * i
        k.add("chrome", spanner((-w / 2 + 0.15 + i * 0.088, 2.66 - s, f), s))
    for i in range(8):  # screwdrivers
        q = -0.42 + i * 0.066
        k.add(("red", "yellow", "black")[i % 3], round_([(0, 0.0), (0.012, 0.002), (0.0155, 0.014), (0.0135, 0.050), (0.0155, 0.085), (0.012, 0.105), (0, 0.105)], (q, 2.53, f + 0.012), "y", 14))
        k.add("chrome", bar((q, 2.53, f + 0.012), (q, 2.53 - 0.10 - 0.012 * (i % 4), f + 0.012), 0.0034, 8))
    for i, m in enumerate(("wood", "red", "black")):  # hammers
        q = 0.26 + i * 0.19
        k.add(m, cube(0.026, 0.27, 0.020, q, 2.30, f + 0.012, 0.008))
        k.add("iron" if i < 2 else "rubber", round_([(0, -0.062), (0.017, -0.062), (0.020, -0.056), (0.020, -0.030), (0.014, -0.022), (0.014, 0.022), (0.020, 0.030), (0.020, 0.056), (0.017, 0.062), (0, 0.062)], (q, 2.578, f + 0.014), "x", 20))
    for i in range(4):  # pliers
        q = 0.86 + i * 0.105
        m = ("red", "blue", "yellow", "red")[i]
        for s in (-1, 1):
            k.add(m, pipe([(q + s * 0.006, 2.555, f + 0.006), (q + s * 0.026, 2.50, f + 0.006), (q + s * 0.022, 2.40, f + 0.006)], 0.0072, 8, 0.03))
        k.add("iron", cube(0.032, 0.080, 0.013, q, 2.545, f + 0.006, 0.006))
    # hacksaw, tapes and a level
    k.add("orange", pipe([(1.30, 2.40, f + 0.008), (1.30, 2.51, f + 0.008), (1.58, 2.51, f + 0.008), (1.58, 2.42, f + 0.008)], 0.0075, 8, 0.02))
    k.add("metal", cube(0.29, 0.013, 0.0016, 1.44, 2.398, f + 0.008, 0.0004))
    for i, m in enumerate(("yellow", "black", "white", "blue")):
        k.add(m, round_([(0.030, -0.024), (0.054, -0.024), (0.054, 0.024), (0.030, 0.024), (0.030, -0.024)], (0.90 + i * 0.128, 2.23, f + 0.026), "z", 28))
    k.add("yellow", cube(0.62, 0.055, 0.024, 0.10, 2.140, f + 0.012, 0.004))
    k.add("chrome", bar((-1.52, 2.12, f + 0.022), (-0.40, 2.12, f + 0.022), 0.0045, 8))
    for i in range(16):  # sockets on their rail
        r = 0.026 - 0.0009 * i
        k.add("chrome", round_([(0, -0.012), (r * 0.8, -0.012), (r, -0.008), (r, 0.040), (r * 0.8, 0.042), (r * 0.74, 0.030), (0, 0.030)], (-1.48 + i * 0.070, 2.12, f + 0.012), "z", 18))
    # bins for bolts
    for row in range(2):
        for i in range(13):
            q = -w / 2 + 0.15 + i * 0.25
            m = ("yellow", "yellow", "blue", "red")[(i // 3 + row) % 4]
            y = 1.645 + row * 0.175
            k.add(m, cube(0.215, 0.012, 0.160, q, y, f + 0.080, 0.003, 0.3), cube(0.215, 0.066, 0.009, q, y, f + 0.160, 0.003, 0.3), *[cube(0.009, 0.108, 0.160, q + s * 0.103, y, f + 0.080, 0.003, 0.3) for s in (-1, 1)])
            k.add("iron", cube(0.190, 0.036 + 0.02 * ((i * 7 + row * 3) % 3) / 2, 0.140, q, y + 0.010, f + 0.080, 0.010, 0.3))
    # hood with its own light
    k.add("dark", cube(w + 0.10, 0.075, 0.30, 0, 2.815, 0.155, 0.010))
    k.add("led", sheet((-w / 2, 2.812, 0.185), (w, 0, 0), (0, 0, 0.026), 30, 2))


def shelving(k, seed, w=2.0):
    h = 2.15
    for x in (-w / 2, w / 2):
        for z in (0.06, 0.52):
            k.add("blue", cube(0.045, h, 0.040, x, 0, z, 0.003))
        for i in range(4):
            y = 0.25 + i * 0.5
            k.add("blue", bar((x, y, 0.07), (x, y + 0.38, 0.51), 0.008, 6))
    rng = np.random.default_rng(seed)
    for n, y in enumerate((0.16, 0.76, 1.36, 1.96)):
        k.add("orange", cube(w, 0.070, 0.026, 0, y - 0.050, 0.535, 0.004), cube(w, 0.070, 0.026, 0, y - 0.050, 0.045, 0.004))
        k.add("wood", cube(w - 0.03, 0.020, 0.47, 0, y, 0.29, 0.002))
        q = -w / 2 + 0.05
        while y < 2.2:
            wide, tall = rng.uniform(0.28, 0.46), rng.uniform(0.20, 0.40) if n < 3 else rng.uniform(0.2, 0.5)
            if q + wide > w / 2 - 0.05:
                break
            kind = rng.choice(["card", "card", "card", "black", "dark", "blue", "cans"])
            if kind == "cans":
                for i in range(int(wide / 0.125)):
                    m = ("white", "red", "yellow")[i % 3]
                    k.add(m, round_([(0, 0.150), (0.052, 0.150), (0.055, 0.146), (0.055, 0.004), (0.052, 0)], (q + 0.06 + i * 0.122, y + 0.021, 0.36), "y", 22))
                    k.add("metal", round_([(0.040, 0.1535), (0.050, 0.1535), (0.0565, 0.150), (0.0565, 0.142)], (q + 0.06 + i * 0.122, y + 0.021, 0.36), "y", 22))
            else:
                carton(k, q + wide / 2, y + 0.021, 0.30 + rng.uniform(-0.02, 0.03), wide, tall, 0.40, kind)
            q += wide + rng.uniform(0.02, 0.10)


def tire_rack(k, w=2.35):
    for x in (-w / 2, w / 2):
        k.add("dark", cube(0.050, 1.92, 0.050, x, 0, 0.09, 0.004), cube(0.050, 1.92, 0.050, x, 0, 0.60, 0.004), cube(0.050, 0.050, 0.56, x, 1.87, 0.345, 0.004), cube(0.050, 0.050, 0.56, x, 0.0, 0.345, 0.004))
    for y in (0.16, 1.02):
        for z in (0.16, 0.53):
            k.add("yellow", bar((-w / 2, y, z), (w / 2, y, z), 0.019, 10))
        for i in range(10):
            if y > 1 and i in (6, 7):
                continue
            k.add("tire", tyre(-w / 2 + 0.145 + i * 0.228, y + 0.275, 0.345, "x"))


def compressor(k):
    k.add("red", round_([(0, 1.30), (0.10, 1.29), (0.20, 1.255), (0.262, 1.19), (0.280, 1.12), (0.280, 0.30), (0.262, 0.23), (0.20, 0.165), (0.10, 0.13), (0, 0.12)], (0, 0, 0.36), "y", 48))
    for a in np.radians((45, 135, 225, 315)):
        k.add("black", cube(0.05, 0.30, 0.05, 0.225 * np.cos(a), 0, 0.36 + 0.225 * np.sin(a), 0.004))
    k.add("black", cube(0.62, 0.030, 0.42, 0, 1.31, 0.36, 0.006))
    k.add("iron", cube(0.20, 0.17, 0.20, -0.15, 1.34, 0.36, 0.02), *[cube(0.24, 0.007, 0.24, -0.15, 1.355 + i * 0.022, 0.36, 0.002) for i in range(8)], cube(0.13, 0.07, 0.17, -0.15, 1.52, 0.36, 0.016))
    k.add("dark", round_([(0, -0.15), (0.075, -0.15), (0.092, -0.13), (0.092, 0.11), (0.080, 0.13), (0, 0.13)], (0.16, 1.435, 0.36), "z", 32))
    k.add("black", round_([(0.055, -0.014), (0.165, -0.014), (0.172, -0.010), (0.166, 0), (0.172, 0.010), (0.165, 0.014), (0.055, 0.014)], (-0.15, 1.45, 0.525), "z", 40), round_([(0, -0.012), (0.055, -0.012), (0.055, 0.012), (0, 0.012)], (0.16, 1.435, 0.525), "z", 24))
    k.add("orange", cube(0.60, 0.40, 0.012, 0, 1.33, 0.560, 0.005))
    k.add("chrome", pipe([(-0.15, 1.56, 0.30), (-0.15, 1.66, 0.30), (0.02, 1.66, 0.30), (0.02, 1.26, 0.30)], 0.010, 10, 0.05), bar((0.15, 0.95, 0.60), (0.15, 0.95, 0.68), 0.010))
    k.add("white", round_([(0, 0.004), (0.034, 0.004), (0.038, 0.010), (0.040, 0.0), (0.040, -0.015)], (0.15, 0.95, 0.690), "z", 24))
    k.add("white", words("150 PSI", 0.060, (0, 0.70, 0.641), across=(1, 0, 0), up=(0, 1, 0), depth=0.002))


def drum(k, mat, x=0.0, z=0.32):
    prof = [(0, 0.872), (0.270, 0.872), (0.272, 0.885), (0.290, 0.885), (0.290, 0.865)]
    for y in (0.60, 0.30):
        prof += [(0.284, y + 0.022), (0.294, y + 0.008), (0.294, y - 0.008), (0.284, y - 0.022)]
    k.add(mat, round_(prof + [(0.284, 0.02), (0.290, 0.015), (0.290, 0.0)], (x, 0, z), "y", 48))
    k.add("chrome", round_([(0, 0.010), (0.028, 0.010), (0.030, 0.0)], (x + 0.17, 0.872, z), "y", 16))


def crane(k):
    """An engine hoist with its boom up and a chain on the hook."""
    for s in (-1, 1):
        k.add("orange", cube(0.075, 0.075, 1.50, s * 0.36, 0.085, 0.85, 0.005))
        for z in (0.12, 1.56):
            k.add("rubber", round_([(0, -0.020), (0.044, -0.020), (0.044, 0.020), (0, 0.020)], (s * 0.36, 0.044, z), "x", 20))
    k.add("orange", cube(0.80, 0.085, 0.085, 0, 0.085, 0.14, 0.005), cube(0.090, 1.46, 0.090, 0, 0.17, 0.14, 0.005))
    a, b = A((0, 1.60, 0.10)), A((0, 1.93, 1.32))
    d = b - a
    boom = cube(0.080, 0.095, np.linalg.norm(d), 0, -0.0475, 0, 0.005).xf(rot((1, 0, 0), -np.degrees(np.arctan2(d[1], d[2]))), (a + b) / 2)
    k.add("orange", boom)
    k.add("black", bar((0, 0.75, 0.20), (0, 1.33, 0.46), 0.036, 18))
    k.add("chrome", bar((0, 1.30, 0.447), (0, 1.71, 0.63), 0.016, 14), pipe([(0.02, 0.95, 0.30), (0.20, 1.06, 0.42)], 0.010))
    for i in range(12):
        ring = tube([(0.012 * np.cos(q), 0.021 * np.sin(q), 0) for q in np.arange(12) * np.pi / 6], 0.0036, 6, closed=True).xf(rot((0, 1, 0), 90 * (i % 2)), (0, 1.84 - i * 0.031, 1.29))
        k.add("metal", ring)
    k.add("iron", pipe([(0, 1.475, 1.29), (0, 1.40, 1.29), (0, 1.365, 1.325), (0, 1.385, 1.352)], 0.010, 10, 0.03))
    k.add("black", words("2 TON", 0.060, (0.0405, 1.70, 0.55), across=(0, d[1] / np.linalg.norm(d), -d[2] / np.linalg.norm(d)) if False else (0, 0, -1), up=(0, 1, 0), depth=0.001))


def jack(k):
    for s in (-1, 1):
        k.add("red", prism([(-0.33, 0.045), (0.33, 0.045), (0.33, 0.095), (0.05, 0.155), (-0.22, 0.160), (-0.33, 0.120)], 0.010, 0.001, 1).xf(rot((0, 1, 0), 90), (s * 0.125 - 0.005, 0, 0)))
        k.add("iron", round_([(0, -0.028), (0.052, -0.028), (0.052, 0.028), (0, 0.028)], (s * 0.155, 0.052, -0.26), "x", 24))
        k.add("iron", round_([(0, -0.016), (0.032, -0.016), (0.032, 0.016), (0, 0.016)], (s * 0.155, 0.032, 0.27), "x", 20))
    k.add("red", cube(0.115, 0.040, 0.44, 0, 0.112, -0.05, 0.006))
    k.add("rubber", round_([(0, 0.030), (0.030, 0.030), (0.034, 0.036), (0.050, 0.036), (0.052, 0.0), (0, 0.0)], (0, 0.150, -0.27), "y", 28))
    k.add("black", cube(0.10, 0.090, 0.16, 0, 0.070, 0.22, 0.012), bar((0, 0.13, 0.27), (0, 1.08, 0.66), 0.0165, 14))
    k.add("rubber", bar((0, 0.86, 0.572), (0, 1.09, 0.664), 0.0205, 14))


def axle_stand(k, x, z, h=0.40):
    for a in (-1, 1):
        for b in (-1, 1):
            k.add("red", bar((x + a * 0.115, 0.004, z + b * 0.095), (x + a * 0.028, h * 0.74, z + b * 0.024), 0.013, 8))
            k.add("red", cube(0.060, 0.008, 0.050, x + a * 0.115, 0, z + b * 0.095, 0.002))
        k.add("red", bar((x + a * 0.085, 0.10, z - 0.072), (x + a * 0.085, 0.10, z + 0.072), 0.007, 6))
    k.add("red", cube(0.076, 0.055, 0.066, x, h * 0.70, z, 0.006))
    k.add("iron", cube(0.030, h * 0.42, 0.026, x, h * 0.70, z, 0.003), prism([(-0.055, 0.0), (0.055, 0.0), (0.062, 0.042), (0.042, 0.042), (0.030, 0.016), (-0.030, 0.016), (-0.042, 0.042), (-0.062, 0.042)], 0.045, 0.002, 1).move(x, h * 1.11, z - 0.0225))


def stool(k, x, z, h=0.60):
    k.add("red", round_([(0, 0.075), (0.120, 0.075), (0.165, 0.064), (0.182, 0.040), (0.176, 0.012), (0.168, 0)], (x, h, z), "y", 40))
    k.add("chrome", round_([(0.182, 0.008), (0.187, 0.004), (0.187, -0.020), (0.182, -0.024), (0.0, -0.024)], (x, h, z), "y", 40), bar((x, 0.09, z), (x, h, z), 0.024, 18))
    k.add("chrome", tube([(x + 0.155 * np.cos(a), 0.235, z + 0.155 * np.sin(a)) for a in np.arange(28) * 2 * np.pi / 28], 0.008, 8, closed=True))
    for a in np.arange(5) * 2 * np.pi / 5:
        c, s = np.cos(a), np.sin(a)
        k.add("chrome", bar((x, 0.115, z), (x + 0.235 * c, 0.080, z + 0.235 * s), 0.013, 10), bar((x, 0.235, z), (x + 0.155 * c, 0.235, z + 0.155 * s), 0.006, 6))
        k.add("rubber", round_([(0, -0.013), (0.027, -0.013), (0.027, 0.013), (0, 0.013)], (x + 0.245 * c, 0.028, z + 0.245 * s), "x", 16))


def bottle(k, x, z, mat, h=1.28, r=0.112):
    k.add(mat, round_([(0, h), (0.030, h), (0.036, h - 0.04), (0.070, h - 0.085), (r, h - 0.16), (r, 0.012), (r - 0.012, 0)], (x, 0.05, z), "y", 32))
    k.add("chrome", round_([(0, 0.10), (0.016, 0.10), (0.016, 0.03), (0.022, 0.03), (0.022, 0)], (x, 0.05 + h, z), "y", 16))
    k.add("gold", cube(0.05, 0.05, 0.09, x, h + 0.075, z + 0.055, 0.012))
    for s in (-1, 1):
        k.add("white", round_([(0, 0.006), (0.027, 0.006), (0.030, 0.0), (0.030, -0.014), (0, -0.014)], (x + s * 0.045, h + 0.15, z + 0.105), "z", 20))


def welding_cart(k):
    bottle(k, -0.13, 0.24, "green")
    bottle(k, 0.13, 0.24, "black", 1.05)
    k.add("dark", cube(0.56, 0.040, 0.36, 0, 0.012, 0.24, 0.004), cube(0.54, 0.030, 0.012, 0, 0.82, 0.115, 0.002))
    k.add("dark", pipe([(-0.27, 0.03, 0.10), (-0.27, 1.12, 0.05), (0.27, 1.12, 0.05), (0.27, 0.03, 0.10)], 0.014, 10, 0.06))
    for s in (-1, 1):
        k.add("rubber", round_([(0, -0.022), (0.092, -0.022), (0.100, -0.012), (0.100, 0.012), (0.092, 0.022), (0, 0.022)], (s * 0.315, 0.10, 0.12), "x", 28))
    for i, m in enumerate(("red", "green")):
        k.add(m, tube([(0.25 + (0.11 + 0.004 * np.sin(5 * a)) * np.cos(a), 0.72 + 0.14 * np.sin(a), 0.36 + 0.012 * i + 0.002 * a) for a in np.linspace(0, 6 * np.pi, 100)], 0.0062, 6))


def extinguisher(k):
    k.add("white", cube(0.24, 0.32, 0.006, 0, 1.92, 0.012, 0.002))
    k.add("red", cube(0.21, 0.29, 0.003, 0, 1.935, 0.0165, 0.001))
    k.add("white", words("FIRE", 0.052, (0, 2.08, 0.018), across=(1, 0, 0), up=(0, 1, 0), depth=0.002), prism([(-0.02, 0), (0.02, 0), (0.02, -0.05), (0.045, -0.05), (0, -0.11), (-0.045, -0.05), (-0.02, -0.05)][::-1], 0.002, 0, 1).move(0, 2.06, 0.018))
    k.add("red", round_([(0, 0.44), (0.020, 0.44), (0.034, 0.425), (0.066, 0.385), (0.080, 0.34), (0.080, 0.012), (0.072, 0)], (0, 1.02, 0.12), "y", 32))
    k.add("white", round_([(0.0808, 0.25), (0.0808, 0.12)], (0, 1.02, 0.12), "y", 32))
    k.add("black", cube(0.030, 0.035, 0.13, 0, 1.475, 0.13, 0.006), cube(0.026, 0.018, 0.13, 0, 1.53, 0.14, 0.005), pipe([(0.02, 1.47, 0.12), (0.115, 1.45, 0.12), (0.112, 1.18, 0.13), (0.090, 1.10, 0.14)], 0.010, 8, 0.05))
    k.add("chrome", cube(0.034, 0.050, 0.034, 0, 1.445, 0.12, 0.006))


def way_out(k):
    """A steel door with a push bar and a lit sign over it."""
    k.add("dark", cube(1.06, 2.16, 0.050, 0, 0, 0.030, 0.004))
    k.add("orange", cube(0.92, 2.07, 0.030, 0, 0.012, 0.055, 0.004))
    k.add("metal", cube(0.92, 0.24, 0.004, 0, 0.03, 0.072, 0.001), cube(0.80, 0.055, 0.050, 0, 1.00, 0.115, 0.012), cube(0.06, 0.12, 0.045, -0.40, 0.97, 0.090, 0.006), cube(0.06, 0.12, 0.045, 0.40, 0.97, 0.090, 0.006))
    k.add("black", cube(0.40, 0.18, 0.050, 0, 2.26, 0.030, 0.008))
    k.add("exit", words("EXIT", 0.105, (0, 2.35, 0.0555), across=(1, 0, 0), up=(0, 1, 0), depth=0.004))


def panel_box(k):
    k.add("dark", cube(0.42, 0.66, 0.13, 0, 1.30, 0.070, 0.006))
    k.add("metal", cube(0.38, 0.62, 0.010, 0, 1.32, 0.139, 0.003), cube(0.022, 0.060, 0.014, 0.15, 1.60, 0.148, 0.003))
    k.add("yellow", prism([(-0.05, 0), (0.05, 0), (0, 0.087)], 0.001, 0, 1).move(0, 1.70, 0.1445))
    for s in (-0.12, 0.0, 0.12):
        k.add("duct", bar((s, 1.955, 0.06), (s, H - 0.02, 0.06), 0.014, 12))
        k.add("duct", *[cube(0.055, 0.022, 0.03, s, y, 0.05, 0.003) for y in (2.5, 3.4)])


def poster(k, car, name, years, mat):
    """A framed print of one generation: its outline over the stripes."""
    k.add("black", *[cube(w, h, 0.030, x, y, 0.026, 0.004) for w, h, x, y in ((1.02, 0.024, 0, 0), (1.02, 0.024, 0, 0.70), (0.024, 0.724, -0.498, 0), (0.024, 0.724, 0.498, 0))])
    k.add("print", sheet((-0.49, 0.02, 0.022), (0.98, 0, 0), (0, 0.69, 0), 9, 7))
    q = PROFILE[car]
    z, top = A(q["z"]), A(q["top"])
    s = 0.86 / (z[-1] - z[0])
    mid = (z[0] + z[-1]) / 2
    side = Polygon(np.vstack([gauss(np.column_stack([z, top]), 0.012), [(z[-1], 0.30), (z[-1] - 0.10, 0.22), (z[0] + 0.12, 0.20), (z[0], 0.30)]])).buffer(0)
    for axle in AXLES[car]:
        side = side.difference(Point(axle, 0.32).buffer(0.365, 24)).union(Point(axle, 0.32).buffer(0.315, 24).difference(Point(axle, 0.32).buffer(0.215, 24))).union(Point(axle, 0.32).buffer(0.175, 24))
    for g in side.geoms:
        g = g.simplify(0.002)
        ring = lambda c: [((a - mid) * s, b * s + 0.245) for a, b in A(shapely.geometry.polygon.LinearRing(c.coords).coords)[:-1]][:: 1 if c.is_ccw else -1]
        k.add(mat, prism(ring(g.exterior), 0.0012, 0, 1, [ring(h)[::-1] for h in g.interiors]).move(0, 0, 0.0225))
    k.add("white", words(name, 0.088, (-0.27, 0.125, 0.0225), across=(1, 0, 0), up=(0, 1, 0), depth=0.0015), words(years, 0.046, (0.30, 0.108, 0.0225), across=(1, 0, 0), up=(0, 1, 0), depth=0.0015))
    for i, m in enumerate(("yellow", "orange", "red")):
        k.add(m, sheet((-0.49, 0.600 + i * 0.020, 0.0232), (0.98, 0, 0), (0, 0.014, 0), 5, 2))


AXLES = {"mk2": (-1.32, 1.295), "mk3": (-1.2975, 1.2975), "mk4": (-1.275, 1.275)}
PROFILE = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "profiles.json")))


def outline_sign(k, car, w=2.5):
    """A car in neon: its roofline, sills and wheel arches in one bent tube each."""
    q = PROFILE[car]
    z, top = A(q["z"]), A(q["top"])
    s = w / (z[-1] - z[0])
    x = (z - (z[0] + z[-1]) / 2) * s
    p = gauss(np.column_stack([x, top * s, np.zeros(len(x))]), 0.012)
    ends = [(p[0, 0] - 0.008, 0.20 * s, 0)], [(p[-1, 0] + 0.008, 0.26 * s, 0)]
    k.add("neon", split(tube([tuple(v) for v in np.vstack([ends[0], p, ends[1]])], 0.0095, 8), 60))
    for axle in AXLES[car]:
        c = (axle - (z[0] + z[-1]) / 2) * s
        k.add("neonc", split(tube([(c + 0.34 * s * np.cos(a), (0.32 + 0.34 * np.sin(a)) * s, 0) for a in np.linspace(-0.18, np.pi + 0.18, 40)], 0.0085, 8), 60))
        k.add("neonb", tube([(c + 0.20 * s * np.cos(a), (0.32 + 0.20 * np.sin(a)) * s, 0) for a in np.arange(36) * np.pi / 18], 0.0075, 8, closed=True))
    a, b = ((axle - (z[0] + z[-1]) / 2) * s for axle in (-1.275 + 0.36, 1.275 - 0.36))
    k.add("neon", split(tube([(a, 0.22 * s, 0), (b, 0.20 * s, 0)], 0.0095, 8), 60))
    for i in range(6, 200, 38):  # clips on the wall
        k.add("metal", bar((p[i, 0], p[i, 1], -0.045), (p[i, 0], p[i, 1], 0), 0.005, 6))


def trophy(k, x, h, mat="gold"):
    k.add("black", cube(0.11, 0.05, 0.11, x, 0, 0.13, 0.004))
    k.add(mat, round_([(0, h), (0.050 * h / 0.3, h), (0.062 * h / 0.3, h - 0.01), (0.055 * h / 0.3, h * 0.72), (0.030 * h / 0.3, h * 0.56), (0.010, h * 0.48), (0.010, h * 0.30), (0.020, h * 0.24), (0.038, h * 0.18), (0.038, h * 0.17)], (x, 0, 0.13), "y", 32))
    for s in (-1, 1):
        k.add(mat, pipe([(x + s * 0.052 * h / 0.3, h * 0.92, 0.13), (x + s * 0.095 * h / 0.3, h * 0.90, 0.13), (x + s * 0.080 * h / 0.3, h * 0.68, 0.13), (x + s * 0.034 * h / 0.3, h * 0.60, 0.13)], 0.0045, 8, 0.03))


def engine(k):
    """The MK4's twin-turbo six, on a stand."""
    import mk4_bay
    import tuning
    own = {}
    tuning.mk4(tuning.Bay(own), mk4_bay, None)
    tuning.housing4(own.setdefault("body", Kit("body")), mk4_bay)
    LOOK = dict(cast="cast", camcover="cast", cad="cast", steel="metal", iron="iron", shield="metal", hose="rubber", rubber="rubber", hard="black", trim="black", gloss="black", under="iron", camgreen="black", gold="gold")
    v = []
    for when, q in own.items():
        if not tuning.fits(when, {}) or "air=" in when or when.startswith("ic=") or "cooling" in when:
            continue
        for m, ps in q.parts.items():
            for p in ps:
                lo, hi = p.v.min(0), p.v.max(0)
                if m not in LOOK or lo[0] < -0.36 or hi[0] > 0.37 or lo[2] < -1.70 or hi[2] > -0.62:
                    continue  # what reaches out to the car stayed in the car
                k.add(LOOK[m], p)
                v.append((lo, hi))
    return A([q[0] for q in v]).min(0), A([q[1] for q in v]).max(0)


def engine_on_stand(k):
    q = Kit("e")
    lo, hi = engine(q)
    c = (lo + hi) / 2
    up = 0.62 - lo[1]
    for m, ps in q.parts.items():
        k.add(m, *[p.move(-c[0], up, -c[2]) for p in ps])
    back = (hi[2] - lo[2]) / 2
    y = up + (lo[1] + hi[1]) / 2 - 0.03
    k.add("blue", cube(0.075, y + 0.10, 0.075, 0, 0.06, back + 0.30, 0.005), cube(0.80, 0.070, 0.070, 0, 0.075, back + 0.30, 0.005), cube(0.075, 0.070, back * 2 + 0.70, 0, 0.075, -0.05, 0.005), cube(0.46, 0.070, 0.070, 0, 0.075, -back - 0.36, 0.005))
    k.add("blue", round_([(0, 0), (0.040, 0), (0.040, 0.20), (0, 0.20)], (0, y, back + 0.13), "z", 24), round_([(0, 0), (0.115, 0), (0.120, 0.004), (0.120, 0.014), (0, 0.014)], (0, y, back + 0.10), "z", 32))
    for a in np.radians((40, 140, 220, 320)):
        k.add("metal", bar((0.10 * np.cos(a), y + 0.10 * np.sin(a), back + 0.105), (0.17 * np.cos(a), y + 0.15 * np.sin(a), back - 0.02), 0.013, 10))
    for x, z in ((-0.36, back + 0.30), (0.36, back + 0.30), (-0.19, -back - 0.36), (0.19, -back - 0.36)):
        k.add("rubber", round_([(0, -0.018), (0.038, -0.018), (0.038, 0.018), (0, 0.018)], (x, 0.038, z), "x", 20))
        k.add("metal", cube(0.050, 0.040, 0.050, x, 0.045, z, 0.004))


def wheels(k):
    """One wheel of each generation, hung on the wall."""
    from cars import Car
    LOOK = dict(alloy="alloy", machined="alloy", rubber="rubber", chrome="chrome", steel="metal")
    for i, name in enumerate(("mk2", "mk3", "mk4")):
        q = Kit("w")
        Car(name).module("wheel").assemble(q, Kit("no"))
        for m, ps in q.parts.items():
            if m in LOOK:
                k.add(LOOK[m], *[p.move((i - 1) * 0.84, 0, 0.135) for p in ps if p.v[:, 2].max() > 0.03])
        k.add("tire", tyre((i - 1) * 0.84, 0, 0.135, "z", 0.317, 0.215, 56))
        k.add("black", round_([(0, 0), (0.19, 0), (0.19, 0.012), (0, 0.012)], ((i - 1) * 0.84, 0, 0.09), "z", 40))
        k.add("white", words(("A60", "A70", "A80")[i], 0.075, ((i - 1) * 0.84, -0.46, 0.012), across=(1, 0, 0), up=(0, 1, 0), depth=0.012))


# ---------------------------------------------------------------- the building
def glass_door(k):
    """A sectional door of aluminium frames with frosted panes, its back to z=0, on tracks that turn under the roof."""
    w, h, rows, cols = 5.0, 3.25, 5, 5
    k.add("black", cube(w + 0.36, 0.30, 0.10, 0, h, 0.055, 0.008), *[cube(0.18, h, 0.10, s * (w / 2 + 0.09), 0, 0.055, 0.006) for s in (-1, 1)])
    k.add("pane", sheet((-w / 2, 0, 0.058), (w, 0, 0), (0, h, 0), 41, 27))
    dy, dx = h / rows, w / cols
    for i in range(rows):
        for y, t in ((i * dy, 0.060), ((i + 1) * dy - 0.060, 0.056)):
            k.add("metal", cube(w, t, 0.044, 0, y + 0.002, 0.082, 0.004, 0.2))
        for j in range(cols + 1):
            k.add("metal", cube(0.070, dy - 0.12, 0.040, np.clip(-w / 2 + j * dx, -w / 2 + 0.035, w / 2 - 0.035), i * dy + 0.06, 0.081, 0.004, 0.2))
        for j in (0, 2, 3, 5):
            k.add("duct", cube(0.060, 0.100, 0.012, np.clip(-w / 2 + j * dx, -w / 2 + 0.05, w / 2 - 0.05), (i + 1) * dy - 0.05, 0.110, 0.003)) if i < rows - 1 else None
    k.add("rubber", cube(w, 0.030, 0.050, 0, 0, 0.082, 0.010))
    k.add("black", cube(0.24, 0.040, 0.045, 0, 0.72, 0.120, 0.010))
    for s in (-1, 1):
        x = s * (w / 2 + 0.045)
        track = [(x, 0.10, 0.135), (x, h - 0.10, 0.135), (x, h + 0.32, 0.55), (x, h + 0.36, 2.60)]
        k.add("duct", pipe(track, 0.026, 8, 0.45), bar((x, h + 0.36, 2.45), (x, H, 2.45), 0.012))
    k.add("iron", bar((-w / 2, h + 0.48, 0.19), (w / 2, h + 0.48, 0.19), 0.015, 12))
    coil = [(q, h + 0.48 + 0.042 * np.sin(a), 0.19 + 0.042 * np.cos(a)) for q, a in zip(np.linspace(-1.5, 1.5, 700), np.linspace(0, 2 * np.pi * 58, 700))]
    k.add("iron", tube(coil, 0.0075, 5))
    k.add("red", cube(0.30, 0.17, 0.42, 0, H - 0.42, 2.75, 0.02))
    k.add("black", cube(0.050, 0.055, 2.55, 0, H - 0.36, 1.35, 0.004))


def window(k, w=2.5, h=1.0):
    k.add("pane", sheet((-w / 2, 0, 0.020), (w, 0, 0), (0, h, 0), 21, 9))
    k.add("black", *[cube(w + 0.10, 0.055, 0.060, 0, y, 0.035, 0.004) for y in (-0.050, h - 0.005)], *[cube(0.055, h, 0.060, s * (w / 2 + 0.022), 0, 0.035, 0.004) for s in (-1, 1)])
    k.add("black", *[cube(0.022, h, 0.034, -w / 2 + w * i / 5, 0, 0.035, 0.002) for i in range(1, 5)], cube(w, 0.022, 0.034, 0, h / 2 - 0.011, 0.035, 0.002))
    k.add("dark", cube(w + 0.16, 0.035, 0.12, 0, -0.085, 0.060, 0.004))


def truss(k, z):
    """An open web joist across the room."""
    top, low = H - 0.045, H - 0.40
    for y, t in ((top - 0.02, 0.05), (low, 0.045)):
        k.add("girder", cube(2 * X, t, 0.028, 0, y, z - 0.026, 0.002, 0.4), cube(2 * X, t, 0.028, 0, y, z + 0.026, 0.002, 0.4))
    q = np.linspace(-X + 0.1, X - 0.1, 41)
    for i in range(40):
        a, b = (low + 0.02, top) if i % 2 else (top, low + 0.02)
        k.add("girder", split(tube([(q[i], a, z), (q[i + 1], b, z)], 0.0125, 6), 60))


def assemble(sheets=True):
    k = Kit("room")
    if sheets:
        k.add("floor", sheet((-X, 0, Z), (2 * X, 0, 0), (0, 0, -2 * Z), 2, 2, "floor"))
        k.add("wall", sheet((-X, 0, -Z), (2 * X, 0, 0), (0, H, 0), 2, 2, "ahead"), sheet((X, 0, Z), (-2 * X, 0, 0), (0, H, 0), 2, 2, "behind"),
              sheet((-X, 0, Z), (0, 0, -2 * Z), (0, H, 0), 2, 2, "left"), sheet((X, 0, -Z), (0, 0, 2 * Z), (0, H, 0), 2, 2, "right"))
    k.add("deck", sheet((-X, H, -Z), (2 * X, 0, 0), (0, 0, 2 * Z), 50, 90))
    for x, z, w, d in ((0, -Z + 0.008, 2 * X, 0.016), (-X + 0.008, 0, 0.016, 2 * Z), (X - 0.008, 0, 0.016, 2 * Z), (-4.96, Z - 0.008, 4.6, 0.016), (4.96, Z - 0.008, 4.6, 0.016)):
        k.add("rubber", cube(w, 0.11, d, x, 0, z, 0.003))
    # roof: joists, light bars on wires, a duct and the pipes of the sprinklers
    for z in np.linspace(-6.9, 6.9, 7):
        truss(k, z)
    for x, z in BARS:
        k.add("dark", cube(0.34, 0.062, 3.10, x, H - 0.612, z, 0.008))
        k.add("lamp", sheet((x - 0.13, H - 0.625, z - 1.50), (0.26, 0, 0), (0, 0, 3.0), 3, 16))
        for s in (-1, 1):
            k.add("metal", cube(0.016, 0.018, 3.06, x + s * 0.142, H - 0.630, z, 0.003), cube(0.31, 0.020, 0.030, x, H - 0.632, z + s * 1.525, 0.003))
            k.add("metal", bar((x - 0.10, H - 0.55, z + s * 1.15), (x, H - 0.36, z + s * 1.15), 0.0022, 5), bar((x + 0.10, H - 0.55, z + s * 1.15), (x, H - 0.36, z + s * 1.15), 0.0022, 5), bar((x, H - 0.36, z + s * 1.15), (x, H, z + s * 1.15), 0.0030, 5))
    prof = []
    for i in range(17):
        q = -Z + 0.02 + i * (2 * Z - 0.04) / 16
        prof += [(0.200, q - 0.012), (0.212, q - 0.006), (0.212, q + 0.006), (0.200, q + 0.012)]
    k.add("duct", round_(prof[1:-1], (-5.15, 3.62, 0), "z", 36))
    for z in (-5.2, -1.7, 1.7, 5.2):
        k.add("duct", cube(0.16, 0.030, 0.55, -5.02, 3.43, z, 0.004))
        k.add("black", *[cube(0.13, 0.006, 0.022, -5.02, 3.426, z - 0.22 + i * 0.055, 0.001) for i in range(9)])
        k.add("metal", *[bar((-5.15 + s * 0.215, 3.62, z + 0.6), (-5.15 + s * 0.215, H, z + 0.6), 0.004, 6) for s in (-1, 1)])
    k.add("red", bar((0.55, H - 0.10, -Z), (0.55, H - 0.10, Z), 0.024, 12), bar((5.2, H - 0.10, -Z), (5.2, H - 0.10, Z), 0.024, 12))
    for x in (0.55, 5.2):
        for z in (-5.7, -1.2, 3.2, 6.2):
            k.add("gold", round_([(0, 0), (0.018, 0), (0.018, -0.045), (0.008, -0.060), (0.026, -0.082), (0, -0.084)][::-1], (x, H - 0.12, z), "y", 14))
    for x, z, a in ((X - 0.03, -5.0, 0), (X - 0.03, 3.4, 0), (-X + 0.03, 1.48, 0)):  # conduit down to the sockets
        s = -1 if x > 0 else 1
        k.add("duct", bar((x, 1.22, z), (x, H, z), 0.012, 10))
        k.add("metal", cube(0.05, 0.12, 0.075, x, 1.10, z, 0.005))
        k.add("white", cube(0.004, 0.10, 0.060, x + s * 0.027, 1.11, z, 0.001))
    # bay markings
    for x in (-1.72, 1.72):
        k.add("line", sheet((x - 0.04, 0.0025, 3.2), (0.08, 0, 0), (0, 0, -6.4), 2, 60))
    k.add("line", sheet((-1.76, 0.0025, -3.2), (3.52, 0, 0), (0, 0, -0.08), 34, 2))

    # ahead of the car: the sign, a wheel of each generation, a neon Supra, trophies and an engine on its stand
    for turn_, text, size, y, mat in ((0, "TSRM", 0.98, 2.86, "white"),):
        p = words(text, size, (0, y, -Z + 0.075), across=(1, 0, 0), up=(0, 1, 0), depth=0.055)
        k.add(mat, p)
        k.add("led", words(text, size * 0.985, (0, y, -Z + 0.070), across=(-1, 0, 0), up=(0, 1, 0), depth=0.002).xf(np.diag([-1.0, 1, 1])))
        for x in np.linspace(p.v[:, 0].min() + 0.1, p.v[:, 0].max() - 0.1, 7):
            k.add("metal", bar((x, y, -Z), (x, y, -Z + 0.08), 0.006, 6))
    for i, m in enumerate(("neonc", "neonb", "neon")):
        y = 2.115 - i * 0.075
        k.add(m, pipe([(-1.86, y, -Z), (-1.86, y, -Z + 0.055), (1.86, y, -Z + 0.055), (1.86, y, -Z)], 0.0105, 10, 0.03))
    k.add("black", words("SUPRA GARAGE", 0.150, (0, 1.80, -Z + 0.012), across=(1, 0, 0), up=(0, 1, 0), depth=0.024))
    stand(k, wheels, 0, -4.75, -Z, 2.62)
    stand(k, lambda q: outline_sign(q, "mk4"), 0, 4.75, -Z + 0.055, 2.28)
    k.add("wood", cube(2.3, 0.045, 0.26, 4.75, 1.86, -Z + 0.13, 0.004))
    for x in (-0.95, 0.95):
        k.add("black", cube(0.030, 0.16, 0.030, 4.75 + x, 1.70, -Z + 0.02, 0.003), cube(0.030, 0.024, 0.22, 4.75 + x, 1.836, -Z + 0.12, 0.003))
    shelf = lambda q: [trophy(q, x, h, m) for x, h, m in ((-0.92, 0.26, "gold"), (-0.62, 0.36, "gold"), (-0.30, 0.22, "chrome"), (0.05, 0.42, "gold"), (0.40, 0.28, "chrome"), (0.70, 0.34, "gold"), (0.96, 0.22, "gold"))]
    stand(k, shelf, 0, 4.75, -Z, 1.905)
    stand(k, engine_on_stand, 128, -4.9, -6.55)
    stand(k, compressor, 0, 3.1, -Z + 0.06)
    stand(k, lambda q: drum(q, "blue"), 20, 4.25, -Z + 0.05)
    stand(k, lambda q: drum(q, "black"), 70, 4.90, -Z + 0.42)
    stand(k, welding_cart, 0, 5.95, -Z + 0.02)

    # right: tool cabinets, the bench under its board, a locker and the hoist
    stand(k, rollcab, -90, X, -4.72)
    stand(k, rollcab, -90, X, -3.50)
    stand(k, lambda q: locker(q), -90, X, -2.30)
    stand(k, bench, -90, X, 0.30)
    stand(k, pegboard, -90, X, 0.30)
    stool(k, X - 0.75, -0.55)
    stand(k, locker, -90, X, 2.62)
    stand(k, crane, 180, X - 1.15, 6.7)
    stand(k, panel_box, -90, X, 5.2)

    # left: tires, shelves and the prints under high windows
    stand(k, tire_rack, 90, -X, -4.75)
    stand(k, lambda q: shelving(q, 9), 90, -X, -2.05)
    stand(k, lambda q: shelving(q, 21), 90, -X, 0.10)
    stand(k, lambda q: poster(q, "mk2", "MK2", "1982 - 1986", "white"), 90, -X, 2.35, 1.72)
    stand(k, lambda q: poster(q, "mk3", "MK3", "1986 - 1992", "white"), 90, -X, 3.75, 1.72)
    stand(k, lambda q: poster(q, "mk4", "MK4", "1993 - 1998", "white"), 90, -X, 5.15, 1.72)
    for z in (-4.6, -0.95, 2.70, 6.2):
        stand(k, window, 90, -X, z, 2.90)
    stand(k, lambda q: rollcab(q, 0.92, False, "dark"), 90, -X, 2.75)
    stool(k, -X + 0.75, 4.05)
    stand(k, lambda q: drum(q, "red"), 90, -X + 0.03, 5.35)

    # behind the car: the door, the way out and the extinguisher
    stand(k, glass_door, 180, 0, Z)
    stand(k, way_out, 180, 5.55, Z)
    stand(k, extinguisher, 180, 3.75, Z)
    stand(k, lambda q: locker(q, 0.92, 1.95, "red"), 180, -4.2, Z)
    stand(k, lambda q: locker(q, 0.92, 1.95, "red"), 180, -5.14, Z)
    # on the floor
    stand(k, jack, 200, X - 1.75, -5.35)
    axle_stand(k, X - 2.45, -5.9)
    axle_stand(k, X - 2.1, -6.35)
    for i, (x, z) in enumerate(((-X + 0.75, -6.75), (-X + 0.75, -6.75), (-X + 0.75, -6.75))):
        k.add("tire", tyre(x + 0.012 * i, 0.105 + 0.207 * i, z + 0.01 * (i % 2)))
    return k
