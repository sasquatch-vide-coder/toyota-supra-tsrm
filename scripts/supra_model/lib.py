"""Surface modelling helpers for the MK2 Supra.

Coordinates follow the game: x right, y up, z towards the tail, metres, with the
road at y=0 and the middle of the wheelbase near z=0. Meshes are converted to
Blender's axes on creation and come back unchanged through the glTF exporter.
"""
import math
import numpy as np
from scipy.interpolate import PchipInterpolator, RectBivariateSpline
from scipy.spatial import cKDTree
import shapely
from shapely.geometry import Polygon, Point
import bpy
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

A = np.asarray


# ---------------------------------------------------------------- curves
def gauss(points, sigma, ends="hold", spacing=None):
    """Smooth samples (n,k). sigma is per sample, in the units of spacing's metric."""
    p = A(points, float)
    n = len(p)
    if spacing is None:
        d = np.linalg.norm(np.diff(p, axis=0), axis=1)
    else:
        d = np.full(n - 1, spacing)
    s = np.r_[0, np.cumsum(d)]
    sig = np.broadcast_to(sigma, n).astype(float)
    m = n - 1
    left, right = 2 * p[0] - p[m:0:-1], 2 * p[-1] - p[m - 1 :: -1] if m else p
    if ends in ("sym1", "sym"):  # mirror plane x=0 at the last sample
        right = p[m - 1 :: -1] * np.r_[-1, np.ones(p.shape[1] - 1)]
    if ends in ("sym0",):
        left = p[m:0:-1] * np.r_[-1, np.ones(p.shape[1] - 1)]
    P = np.vstack([left, p, right])
    SS = np.r_[-s[m:0:-1], s, 2 * s[-1] - s[m - 1 :: -1]]
    ds = np.gradient(SS)
    W = np.exp(-0.5 * ((s[:, None] - SS[None]) / np.maximum(sig[:, None], 1e-6)) ** 2) * ds[None]
    tiny = sig < 1e-5
    W /= W.sum(1, keepdims=True) + 1e-30
    out = W @ P
    out[tiny] = p[tiny]
    return out


def smooth1(xs, ys, sigma=0.05, step=0.01):
    """1D profile through stations, rounded with a gaussian. Returns a callable."""
    xs, ys = A(xs, float), A(ys, float)
    f = PchipInterpolator(xs, ys, extrapolate=False)
    pad = 4 * sigma + step
    g = np.arange(xs[0] - pad, xs[-1] + pad, step)
    d0 = (ys[1] - ys[0]) / (xs[1] - xs[0])
    d1 = (ys[-1] - ys[-2]) / (xs[-1] - xs[-2])
    v = np.where(g < xs[0], ys[0] + d0 * (g - xs[0]), np.where(g > xs[-1], ys[-1] + d1 * (g - xs[-1]), 0))
    inside = (g >= xs[0]) & (g <= xs[-1])
    v[inside] = f(g[inside])
    k = np.arange(-int(4 * sigma / step), int(4 * sigma / step) + 1) * step
    w = np.exp(-0.5 * (k / sigma) ** 2)
    v2 = np.convolve(np.pad(v, len(k) // 2, mode="edge"), w / w.sum(), "valid")
    return lambda q: np.interp(q, g, v2)


def roundpoly(pts, closed=True, step=0.008):
    """Polyline [(u,v[,radius])] with filleted corners, resampled to an even step."""
    P = [tuple(p) + (0,) * (3 - len(p)) for p in pts]
    n = len(P)
    out = []
    for i, (u, v, r) in enumerate(P):
        c = A([u, v], float)
        if r <= 0 or (not closed and i in (0, n - 1)):
            out.append(c)
            continue
        a, b = A(P[i - 1][:2], float), A(P[(i + 1) % n][:2], float)
        da, db = (a - c) / np.linalg.norm(a - c), (b - c) / np.linalg.norm(b - c)
        half = math.acos(np.clip(da @ db, -1, 1)) / 2
        L = min(r / math.tan(half), 0.49 * np.linalg.norm(a - c), 0.49 * np.linalg.norm(b - c))
        rr = L * math.tan(half)
        mid = (da + db) / np.linalg.norm(da + db)
        o = c + mid * rr / math.sin(half)
        s, e = c + da * L - o, c + db * L - o
        ang = math.acos(np.clip((s @ e) / rr**2, -1, 1))
        k = max(3, int(ang / 0.16))
        for j in range(k + 1):
            t = j / k
            q = (math.sin((1 - t) * ang) * s + math.sin(t * ang) * e) / math.sin(ang)
            out.append(o + q)
    out = A(out)
    if closed:
        out = np.vstack([out, out[:1]])
    keep = np.r_[True, np.linalg.norm(np.diff(out, axis=0), axis=1) > 1e-6]
    out = out[keep]
    res = [out[0]]
    for a, b in zip(out[:-1], out[1:]):
        k = max(1, int(round(np.linalg.norm(b - a) / step)))
        res += [a + (b - a) * j / k for j in range(1, k + 1)]
    res = A(res)
    return res[:-1] if closed else res


def smoothline(pts, sigma=0.03, step=0.008, closed=False):
    p = roundpoly(pts, closed=closed, step=step)
    if closed:
        n = len(p)
        q = gauss(np.vstack([p, p, p]), sigma)
        return q[n : 2 * n]
    return gauss(p, sigma)


# ---------------------------------------------------------------- lofts
class Loft:
    """Smooth surface S(a,b) from a net of control rows.

    net[j] is a row: a callable a -> (x,y,z) arrays. sigma[j] rounds the corner at
    that row, in metres, and may be a callable of a. a runs along the car, b=0..rows-1 runs around the section.
    """

    def __init__(self, avals, rows, sigma, sub=16, end="hold", start="hold", warp=None, asigma=0):
        self.a = A(avals, float)
        nr = len(rows)
        net = np.stack([np.stack(np.broadcast_arrays(*r(self.a)), -1) for r in rows], 1)  # (na,nr,3)
        t = np.linspace(0, nr - 1, (nr - 1) * sub + 1)
        i = np.minimum(t.astype(int), nr - 2)
        f = (t - i)[None, :, None]
        P = net[:, i] * (1 - f) + net[:, i + 1] * f
        G = np.empty_like(P)
        flag = {"sym": "sym1"}.get(end, "hold")
        if start == "sym":
            flag = "sym0"
        for k in range(len(self.a)):
            sg = [s(self.a[k]) if callable(s) else s for s in sigma]
            G[k] = gauss(P[k], np.interp(t, np.arange(nr), sg), flag)
        if asigma:
            for j in range(G.shape[1]):
                keep0, keep1 = G[0, j].copy(), G[-1, j].copy()
                G[:, j] = gauss(G[:, j], asigma)
                G[0, j], G[-1, j] = keep0, keep1
        if warp:
            G = warp(G)
        self.b = t
        self.G = G
        self.f = [RectBivariateSpline(self.a, self.b, G[..., c], kx=3, ky=3) for c in range(3)]
        self.flip = 1.0

    def ev(self, ab, da=0, db=0):
        ab = A(ab, float).reshape(-1, 2)
        a = np.clip(ab[:, 0], self.a[0], self.a[-1])
        b = np.clip(ab[:, 1], self.b[0], self.b[-1])
        return np.stack([f.ev(a, b, dx=da, dy=db) for f in self.f], -1)

    def normal(self, ab):
        n = np.cross(self.ev(ab, 1, 0), self.ev(ab, 0, 1))
        return self.flip * n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)

    def orient(self, ab, direction):
        if (self.normal([ab])[0] @ A(direction, float)) < 0:
            self.flip *= -1
        return self

    def find(self, uv, axes, brange=None, arange=None, iters=6, over=0.0):
        """Surface parameters under projected points. axes picks two of x,y,z; over lets a run past the end of its range."""
        uv = A(uv, float).reshape(-1, 2)
        m0 = np.ones(len(self.a), bool) if arange is None else (self.a >= arange[0]) & (self.a <= arange[1])
        m1 = np.ones(len(self.b), bool) if brange is None else (self.b >= brange[0]) & (self.b <= brange[1])
        ia, ib = np.where(m0)[0], np.where(m1)[0]
        g = self.G[np.ix_(ia, ib)][..., list(axes)]
        _, k = cKDTree(g.reshape(-1, 2)).query(uv)
        ab = np.stack([self.a[ia][k // len(ib)], self.b[ib][k % len(ib)]], -1)
        lo = A([self.a[ia[0]], self.b[ib[0]]])
        hi = A([self.a[ia[-1]] + over, self.b[ib[-1]]])
        for _ in range(iters):
            r = self.ev(ab)[:, list(axes)] - uv
            J0, J1 = self.ev(ab, 1, 0)[:, list(axes)], self.ev(ab, 0, 1)[:, list(axes)]
            det = J0[:, 0] * J1[:, 1] - J0[:, 1] * J1[:, 0]
            det = np.where(np.abs(det) < 1e-9, 1e-9, det)
            da = (r[:, 0] * J1[:, 1] - r[:, 1] * J1[:, 0]) / det
            db = (J0[:, 0] * r[:, 1] - J0[:, 1] * r[:, 0]) / det
            step = np.stack([np.clip(da, -0.05, 0.05), np.clip(db, -0.4, 0.4)], -1)
            ab = np.clip(ab - step, lo, hi)
        return ab

    def grid(self, na, nb, ar=None, br=None):
        ar = ar or (self.a[0], self.a[-1])
        br = br or (self.b[0], self.b[-1])
        aa, bb = np.meshgrid(np.linspace(*ar, na), np.linspace(*br, nb), indexing="ij")
        return np.stack([aa, bb], -1).reshape(-1, 2)


class Plane:
    """Flat patch with the same interface as Loft, a and b in metres."""

    def __init__(self, origin, ax, by, bow=0.0):
        self.o, self.u, self.v = A(origin, float), A(ax, float), A(by, float)
        self.u /= np.linalg.norm(self.u)
        self.v /= np.linalg.norm(self.v)
        self.n = np.cross(self.u, self.v)
        self.bow = bow

    def ev(self, ab, da=0, db=0):
        ab = A(ab, float).reshape(-1, 2)
        if da:
            return np.broadcast_to(self.u, (len(ab), 3))
        if db:
            return np.broadcast_to(self.v, (len(ab), 3))
        return self.o + ab[:, :1] * self.u + ab[:, 1:] * self.v

    def normal(self, ab):
        return np.broadcast_to(self.n, (len(A(ab).reshape(-1, 2)), 3)).copy()


# ---------------------------------------------------------------- mesh parts
def plaque(outline, shift):
    """A plate: one flat outline and its copy, closed round the edge."""
    a, n = A(outline, float), len(outline)
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    return Part(np.vstack([a, a + A(shift, float)]), [q[::-1] for q in f])


class Part:
    sided = False  # True when its facing is certain, so the bake must not turn it over

    def __init__(self, v, f, n=None, uv=None):
        self.v, self.f, self.n = A(v, float), [tuple(int(i) for i in q) for q in f], None if n is None else A(n, float)
        self.uv = None if uv is None else A(uv, float)

    def mirror(self):
        s = A([-1, 1, 1.0])
        return Part(self.v * s, [q[::-1] for q in self.f], None if self.n is None else self.n * s, self.uv)

    def move(self, dx=0, dy=0, dz=0):
        return Part(self.v + A([dx, dy, dz]), self.f, self.n, self.uv)

    def xf(self, M, t=(0, 0, 0)):
        M = A(M, float)
        flip = np.linalg.det(M) < 0
        n = None if self.n is None else self.n @ np.linalg.inv(M)
        if n is not None:
            n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
        return Part(self.v @ M.T + A(t, float), [q[::-1] for q in self.f] if flip else self.f, n, self.uv)

    def __add__(self, o):
        k = len(self.v)
        both = self.n is not None and o.n is not None
        return Part(
            np.vstack([self.v, o.v]),
            self.f + [tuple(i + k for i in q) for q in o.f],
            np.vstack([self.n, o.n]) if both else None,
            np.vstack([self.uv, o.uv]) if self.uv is not None and o.uv is not None else None,
        )


def rot(axis, deg):
    x, y, z = A(axis, float) / np.linalg.norm(axis)
    a = math.radians(deg)
    c, s, C = math.cos(a), math.sin(a), 1 - math.cos(a)
    return A(
        [
            [c + x * x * C, x * y * C - z * s, x * z * C + y * s],
            [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
            [z * x * C - y * s, z * y * C + x * s, c + z * z * C],
        ]
    )


def both(p):
    return p + p.mirror()


def _inset(S, ab, dist, closed=True):
    """Offset a boundary (counter-clockwise in a,b) inwards by dist metres."""
    e0, e1 = S.ev(ab, 1, 0), S.ev(ab, 0, 1)
    p = S.ev(ab)
    n = np.cross(e0, e1)
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    prev, nxt = np.roll(p, 1, 0), np.roll(p, -1, 0)
    t0, t1 = p - prev, nxt - p
    t0 /= np.linalg.norm(t0, axis=1, keepdims=True) + 1e-12
    t1 /= np.linalg.norm(t1, axis=1, keepdims=True) + 1e-12
    w0, w1 = np.cross(n, t0), np.cross(n, t1)
    w = w0 + w1
    w /= np.linalg.norm(w, axis=1, keepdims=True) + 1e-12
    w /= np.maximum(0.5, np.sum(w * w0, 1))[:, None]
    d = w * A(dist).reshape(-1, 1)
    # Walk to p + d: solve in the tangent plane, then correct where the parameter speed changes.
    goal, q = p + d, A(ab, float)
    for _ in range(5):
        E, F, G = np.sum(e0 * e0, 1), np.sum(e0 * e1, 1), np.sum(e1 * e1, 1)
        res = goal - S.ev(q)
        r0, r1 = np.sum(res * e0, 1), np.sum(res * e1, 1)
        det = E * G - F * F + 1e-15
        step = np.stack([(r0 * G - r1 * F) / det, (E * r1 - F * r0) / det], -1)
        if not d.any():
            q = q + step
            break
        # At a crease the speed can jump, and a full step would land far away.
        for _ in range(6):
            worse = np.linalg.norm(goal - S.ev(q + step), axis=1) > np.linalg.norm(res, axis=1) + 1e-5
            if not worse.any():
                break
            step[worse] /= 2
        q = q + step
        e0, e1 = S.ev(q, 1, 0), S.ev(q, 0, 1)
    return q, w


def _dedupe(S, ab, tol=0.0006):
    """Drop loop points that sit on top of their neighbour; they have no tangent."""
    ab = A(ab, float)
    p = S.ev(ab)
    keep, last = [], None
    for i, q in enumerate(p):
        if last is None or np.linalg.norm(q - last) > tol:
            keep.append(i)
            last = q
    if len(keep) > 3 and np.linalg.norm(p[keep[0]] - p[keep[-1]]) <= tol:
        keep.pop()
    return ab[keep]


def _area(p):
    x, y = p[:, 0], p[:, 1]
    return 0.5 * np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)


def panel(S, outline, holes=(), gap=0.004, r=0.0022, depth=0.014, off=0.0, da=0.024, db=0.012, segs=3,
          hole_gap=None, offset=None, seam=None, hole_r=None, hole_depth=None, fine=(), rails=(), lap=False):
    """Trim a panel out of S: rolled edges, a return flange and exact normals.

    outline / holes are (a,b) loops. off moves the panel along the surface normal.
    offset(ab) can add a varying height, e.g. for flares and lamp lenses.
    seam(ab) marks boundary points (0) that butt against another panel without a gap.
    lap leaves out the return flange along the seam, for panels that lie on each other there.
    hole_r and hole_depth give the holes an edge of their own.
    fine lists (outline, step or (step a, step b)) regions of (a,b) that need a denser mesh.
    rails are rows of (a,b) points the mesh should follow, e.g. along a crease.
    """
    loops = [_dedupe(S, outline)] + [_dedupe(S, h) for h in holes]
    sign = S.flip if hasattr(S, "flip") else 1.0
    V, N, FACES, base = [], [], [], 0
    mains, params = [], []
    rolled = (r, depth), (r if hole_r is None else hole_r, depth if hole_depth is None else hole_depth)

    def height(ab):
        return off + (offset(ab) if offset else 0.0)

    def place(ab, d, nr=None):
        n = S.normal(ab)
        return S.ev(ab) + n * (A(height(ab)) + d).reshape(-1, 1), n

    # Metric scale so the triangulation is well shaped in 3D.
    mid = loops[0].mean(0)[None]
    sa = np.linalg.norm(S.ev(mid, 1, 0)) or 1
    sb = np.linalg.norm(S.ev(mid, 0, 1)) or 1
    sc = A([sa, sb])
    for k, lp in enumerate(loops):
        if _area(lp) < 0:
            lp = lp[::-1]
        g = (gap if k == 0 or hole_gap is None else hole_gap) / 2
        s = 1 if k == 0 else -1
        r, depth = rolled[min(k, 1)]
        rings = []
        wt = np.ones(len(lp)) if seam is None else A(seam(lp), float)
        w1 = wt[:, None]
        if r > 0:
            for j in range(segs + 1):
                th = j / segs * math.pi / 2
                ab, w = _inset(S, lp, s * (g + r * (1 - math.sin(th))) * wt)
                p, n = place(ab, -r * (1 - math.cos(th)) * wt)
                m_ = n * math.cos(th) - s * w * math.sin(th)
                rings.append((p, m_ * w1 + n * (1 - w1)))
                if j == 0:
                    mains.append(ab)
        else:
            ab, w = _inset(S, lp, s * g * wt)
            p, n = place(ab, 0)
            rings.append((p, n))
            mains.append(ab)
        if depth > 0:
            ab, w = _inset(S, lp, s * g * wt)
            for d in (r, depth):
                if lap:
                    p, n = place(ab, -d * wt)
                    rings.append((p, -s * w * w1 + n * (1 - w1)))
                    continue
                p, n = place(ab, -d)
                rings.append((p, -s * w))
        m = len(lp)
        start = base
        for p, n in rings:
            V.append(p)
            N.append(n)
        for j in range(len(rings) - 1):
            for i in range(m):
                i2 = (i + 1) % m
                q = (start + j * m + i, start + (j + 1) * m + i, start + (j + 1) * m + i2, start + j * m + i2)
                FACES.append(q if s * sign > 0 else q[::-1])
        params.append((start, m))
        base += len(rings) * m
    # Interior points.
    poly = Polygon(mains[0] * sc, [h * sc for h in mains[1:]])
    if not poly.is_valid:
        poly = poly.buffer(0)
    lo, hi = (mains[0] * sc).min(0), (mains[0] * sc).max(0)
    ga, gb = np.arange(lo[0] + da / 2, hi[0], da), np.arange(lo[1] + db / 2, hi[1], db)
    if len(ga) and len(gb):
        gg = np.stack(np.meshgrid(ga, gb, indexing="ij"), -1).reshape(-1, 2)
        gg = gg[shapely.contains_xy(poly.buffer(-0.45 * min(da, db)), gg[:, 0], gg[:, 1])]
    else:
        gg = np.empty((0, 2))
    for lp, step in fine:
        area = Polygon(A(lp, float) * sc)
        area = area.buffer(0)
        x0, y0, x1, y1 = area.bounds
        sx, sy = (step, step) if np.isscalar(step) else step
        g = np.stack(np.meshgrid(np.arange(x0, x1, sx), np.arange(y0, y1, sy), indexing="ij"), -1).reshape(-1, 2)
        g = g[shapely.contains_xy(area, g[:, 0], g[:, 1])]
        g = g[shapely.contains_xy(poly.buffer(-0.5 * min(sx, sy)), g[:, 0], g[:, 1])]
        gg = np.vstack([gg[~shapely.contains_xy(area.buffer(0.5 * min(sx, sy)), gg[:, 0], gg[:, 1])], g])
    if len(rails):
        inner = poly.buffer(-0.0012)
        row = [A(q, float) * sc for q in rails]
        row = np.vstack([q[shapely.contains_xy(inner, q[:, 0], q[:, 1])] for q in row])
        gg = np.vstack([gg[cKDTree(row).query(gg)[0] > 0.0016], row])
    pts = [Vector(p) for p in np.vstack([m * sc for m in mains] + [gg])]
    edges, c, ref = [], 0, []
    for (start, m) in params:
        edges += [(c + i, c + (i + 1) % m) for i in range(m)]
        ref += list(range(start, start + m))
        c += m
    vs, _, fs, ov, _, _ = delaunay_2d_cdt(pts, edges, [], 0, 1e-7)
    P2 = A([[v.x, v.y] for v in vs]) / sc
    inner_p, inner_n = place(P2, 0)
    idx, extra = {}, []
    for i, o in enumerate(ov):
        hit = [q for q in o if q < c]
        if hit:
            idx[i] = ref[hit[0]]
        else:
            idx[i] = base + len(extra)
            extra.append(i)
    if extra:
        V.append(inner_p[extra])
        N.append(inner_n[extra])
    cen = A([np.mean([[vs[i].x, vs[i].y] for i in f], 0) for f in fs])
    ok = shapely.contains_xy(poly, cen[:, 0], cen[:, 1])
    for f, good in zip(fs, ok):
        if good:
            q = tuple(idx[i] for i in f)
            FACES.append(q if sign > 0 else q[::-1])
    return Part(np.vstack(V), FACES, np.vstack(N))


def skin(S, na, nb, ar=None, br=None, off=0.0):
    """Untrimmed grid over a loft."""
    ab = S.grid(na, nb, ar, br)
    n = S.normal(ab)
    f = []
    for i in range(na - 1):
        for j in range(nb - 1):
            q = (i * nb + j, (i + 1) * nb + j, (i + 1) * nb + j + 1, i * nb + j + 1)
            f.append(q if S.flip > 0 else q[::-1])
    return Part(S.ev(ab) + n * off, f, n)


def frames(path, up=(0, 1, 0), closed=False):
    p = A(path, float)
    t = (np.roll(p, -1, 0) - np.roll(p, 1, 0)) if closed else np.gradient(p, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-12
    up = A(up, float)
    if up.ndim == 1:
        up = np.broadcast_to(up, p.shape)
    s = np.cross(t, up)
    s /= np.linalg.norm(s, axis=1, keepdims=True) + 1e-12
    return t, s, np.cross(s, t)


def sweep(path, section, up=(0, 1, 0), closed=False, cap=True, scale=None, smooth=None):
    """Sweep a closed (side, up) section along a path. smooth: section corner angle to share normals."""
    p = A(path, float)
    sec = A(section, float)
    n, m = len(p), len(sec)
    _, s, u = frames(p, up, closed)
    sc = np.ones(n) if scale is None else A(scale, float)
    v = (p[:, None] + s[:, None] * sec[None, :, :1] * sc[:, None, None] + u[:, None] * sec[None, :, 1:2] * sc[:, None, None]).reshape(-1, 3)
    f = []
    for i in range(n if closed else n - 1):
        i2 = (i + 1) % n
        for j in range(m):
            j2 = (j + 1) % m
            f.append((i * m + j, i * m + j2, i2 * m + j2, i2 * m + j))
    if cap and not closed:
        f.append(tuple(range(m))[::-1])
        f.append(tuple((n - 1) * m + j for j in range(m)))
    if _area(sec) < 0:
        f = [q[::-1] for q in f]
    return Part(v, [q[::-1] for q in f])


def circle(r, n=16, r2=None):
    t = np.arange(n) * 2 * math.pi / n
    return np.stack([r * np.cos(t), (r2 or r) * np.sin(t)], -1)


def rrect(w, h, r, n=4):
    out = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return A(out)


def tube(path, r, n=12, closed=False, cap=True):
    d = A(path[-1], float) - A(path[0], float)
    up = (0, 1, 0) if closed or abs(d[1]) < 0.9 * np.linalg.norm(d) else (0, 0, 1)
    return sweep(path, circle(r, n), up, closed, cap)


def lathe(profile, n=64, axis="z"):
    """Revolve (radius, height) points. Corners sharper than ~35 deg are split by the shading pass."""
    pr = A(profile, float)
    m = len(pr)
    th = np.arange(n) * 2 * math.pi / n
    v = np.stack([np.outer(np.cos(th), pr[:, 0]), np.outer(np.sin(th), pr[:, 0]), np.broadcast_to(pr[:, 1], (n, m))], -1).reshape(-1, 3)
    f = []
    for i in range(n):
        for j in range(m - 1):
            q = [i * m + j, ((i + 1) % n) * m + j, ((i + 1) % n) * m + j + 1, i * m + j + 1]
            if pr[j, 0] < 1e-9:
                q = [q[0], q[2], q[3]]
            elif pr[j + 1, 0] < 1e-9:
                q = [q[0], q[1], q[2]]
            f.append(tuple(q))
    p = Part(v, f)
    if axis == "y":
        p = p.xf(rot((1, 0, 0), -90))
    if axis == "x":
        p = p.xf(rot((0, 1, 0), 90))
    return p


def rbox(w, h, d, r=0.004, seg=3, taper=None):
    """Rounded box centred on the origin. taper scales the +y face (sx, sz)."""
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = (v.co.x * w, v.co.y * h, v.co.z * d)
        if taper and v.co.y > 0:
            v.co.x *= taper[0]
            v.co.z *= taper[1]
    if r > 0:
        r = min(r, 0.49 * min(w, h, d))
        bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=r, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    bm.verts.index_update()
    p = Part([tuple(v.co) for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces])
    bm.free()
    return p


def prism(outline, h, r=0.0015, seg=2, holes=(), lift=0.0):
    """Extrude a 2D outline (x,y) to height h along +z with a rounded top edge."""
    S = Plane((0, 0, h + lift), (1, 0, 0), (0, 1, 0))
    return panel(S, outline, holes, gap=0, r=r, depth=h, da=1, db=1, segs=seg)


# ---------------------------------------------------------------- blender
def to_bl(v):
    v = A(v, float)
    return np.stack([v[:, 0], -v[:, 2], v[:, 1]], -1)


MATERIALS = {}


def material(name, color=(0.8, 0.8, 0.8), rough=0.5, metal=0.0, coat=0.0, alpha=1.0, emit=None, trans=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.03
    b.inputs["Alpha"].default_value = alpha
    b.inputs["Transmission Weight"].default_value = trans
    if emit:
        b.inputs["Emission Color"].default_value = (*emit[:3], 1)
        b.inputs["Emission Strength"].default_value = emit[3]
    MATERIALS[name] = m
    return m


SHARP = math.radians(38)


def build(name, part, mat, parent=None, uvscale=1.0, sharp=SHARP):
    """Create a Blender object. Parts without normals are smooth shaded by angle."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in to_bl(part.v)], [], part.f)
    me.validate(clean_customdata=False)
    me.materials.append(bpy.data.materials[mat])
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if part.n is not None and len(me.vertices) == len(part.v):
        nn = to_bl(part.n)
        nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12
        me.normals_split_custom_set_from_vertices([tuple(q) for q in nn])
    else:
        me.set_sharp_from_angle(angle=sharp)
    # World-scale box projection for grain and fabric detail.
    if not me.polygons:
        return ob
    uv = me.uv_layers.new(name="UVMap")
    if part.uv is not None and len(part.uv) == len(me.vertices):
        li = np.empty(len(me.loops), int)
        me.loops.foreach_get("vertex_index", li)
        uv.data.foreach_set("uv", part.uv[li].ravel())
    else:
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        li = np.empty(len(me.loops), int)
        me.loops.foreach_get("vertex_index", li)
        pn = np.empty(len(me.polygons) * 3)
        me.polygons.foreach_get("normal", pn)
        ls = np.empty(len(me.polygons), int)
        me.polygons.foreach_get("loop_total", ls)
        ax = np.repeat(np.abs(pn.reshape(-1, 3)).argmax(1), ls)
        c = co[li]
        u = np.where(ax == 0, c[:, 1], c[:, 0])
        v = np.where(ax == 2, c[:, 1], c[:, 2])
        uv.data.foreach_set("uv", (np.stack([u, v], -1) * uvscale).ravel())
    if parent:
        ob.parent = parent
    return ob


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


class Grid(Loft):
    """Loft wrapped around an existing (na,nb,3) lattice of points."""

    def __init__(self, G, a=None, b=None):
        self.G = A(G, float)
        self.a = np.linspace(0, 1, G.shape[0]) if a is None else A(a, float)
        self.b = np.linspace(0, 1, G.shape[1]) if b is None else A(b, float)
        self.f = [RectBivariateSpline(self.a, self.b, self.G[..., c], kx=3, ky=3) for c in range(3)]
        self.flip = 1.0


def join(parts):
    """Concatenate parts quickly, keeping exact normals where a part has them."""
    v, f, n, uv, k = [], [], [], [], 0
    mapped = any(p.uv is not None for p in parts)
    for p in parts:
        v.append(p.v)
        n.append(p.n if p.n is not None else auto_normals(p))
        uv.append(p.uv if p.uv is not None else np.zeros((len(p.v), 2)))
        f += [tuple(i + k for i in q) for q in p.f]
        k += len(p.v)
    return Part(np.vstack(v), f, np.vstack(n), np.vstack(uv) if mapped else None)


def auto_normals(p):
    n = np.zeros_like(p.v)
    for q in p.f:
        a, b, c = p.v[q[0]], p.v[q[1]], p.v[q[2]]
        m = np.cross(b - a, c - a)
        for i in q:
            n[i] += m
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-15)


def split(p, deg=35):
    """Give a part exact normals, splitting vertices along edges sharper than deg."""
    v = p.v
    fn = []
    for q in p.f:
        m = np.zeros(3)
        o = v[q[0]]
        for i in range(1, len(q) - 1):
            m += np.cross(v[q[i]] - o, v[q[i + 1]] - o)
        fn.append(m)
    fn = A(fn)
    un = fn / (np.linalg.norm(fn, axis=1, keepdims=True) + 1e-15)
    at = [[] for _ in v]
    for k, q in enumerate(p.f):
        for i in q:
            at[i].append(k)
    cos = math.cos(math.radians(deg))
    V, N, F, key = [], [], [], {}
    for k, q in enumerate(p.f):
        r = []
        for i in q:
            grp = tuple(j for j in at[i] if un[j] @ un[k] > cos)
            h = (i, grp)
            if h not in key:
                key[h] = len(V)
                V.append(v[i])
                m = fn[list(grp)].sum(0)
                N.append(m / (np.linalg.norm(m) + 1e-15))
            r.append(key[h])
        F.append(tuple(r))
    return Part(V, F, N)


class Kit:
    """Collects parts by material until they are turned into Blender objects."""

    def __init__(self, name):
        self.name, self.parts = name, {}

    def add(self, mat, *parts, mirror=False):
        for p in parts:
            if p.n is None:
                p = split(p)
            self.parts.setdefault(mat, []).append(p)
            if mirror:
                self.parts[mat].append(p.mirror())
        return self

    def build(self, parent=None):
        return [build(self.name + "_" + m, join(ps), m, parent) for m, ps in self.parts.items()]
