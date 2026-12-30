"""Body surfaces of the MK4, fitted to ten photographs of one silver car.

mk4_body.json holds three bicubic B-spline patches for the right half (smoothed after the fit so that
reflections run even, at most about 8 mm from what the photographs gave), the shut lines
as curves in space, and the cameras those photographs were taken from.
"""
import json
import os

import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator

from lib import *
from surfaces import smoothstep

DATA = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "mk4_body.json")))
CAMS = {k: (c[:7], (1920, 1200)) for k, c in DATA["cams"].items()}
CURVE = {k: A(v, float) for k, v in DATA["curves"].items()}
MIRROR = A([-1, 1, 1.0])


def curve(name, n=240, lo=0.0, hi=1.0):
    """Points along a measured line, from fraction lo to hi of its length. name may also be a list of points."""
    P = CURVE[name] if isinstance(name, str) else A(name, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    q = np.linspace(s[0] + (s[-1] - s[0]) * lo, s[0] + (s[-1] - s[0]) * hi, n)
    return (CubicSpline(s, P) if len(P) > 3 else PchipInterpolator(s, P))(q)


def _weights(t, d):
    if d == 0:
        w = (1 - t) ** 3, 3 * t**3 - 6 * t**2 + 4, -3 * t**3 + 3 * t**2 + 3 * t + 1, t**3
    elif d == 1:
        w = -3 * (1 - t) ** 2, 9 * t**2 - 12 * t, -9 * t**2 + 6 * t + 3, 3 * t**2
    else:
        w = 6 * (1 - t), 18 * t - 12, -18 * t + 6, 6 * t
    return np.stack(w, -1) / 6


class Patch(Loft):
    """Uniform bicubic B-spline surface with a Loft's interface, carried over to the left half.

    along names the parameter that crosses the middle of the car: b on the front and the roof, a round the tail.
    a and b run in mean metres across the patch, so meshes come out even. The right half is a or b in [0, mid];
    the other half mirrors it.
    """

    def __init__(self, name, along):
        d = DATA[name]
        c = A(d["c"], float)
        if along == "a":
            c = np.concatenate([c[:-1], (c[:-1] * MIRROR)[-2::-1]])
        else:
            c = np.concatenate([c[:, :-1], (c[:, :-1] * MIRROR)[:, -2::-1]], 1)
        self.c, self.along = c, along
        self.na, self.nb = c.shape[0] - 3, c.shape[1] - 3
        self.flip = float(d["flip"])
        # knots of each parameter against mean length across the patch
        u, v = np.linspace(0, self.na, self.na * 2 + 1), np.linspace(0, self.nb, self.nb * 2 + 1)
        g = np.stack(np.meshgrid(u, v, indexing="ij"), -1).reshape(-1, 2)
        self.warp = []
        for q, d_, ax in ((u, (1, 0), 1), (v, (0, 1), 0)):
            sp = np.linalg.norm(self._raw(g, *d_), axis=1).reshape(len(u), len(v)).mean(ax)
            t = np.r_[0, np.cumsum((sp[1:] + sp[:-1]) / 2 * np.diff(q))]
            if (ax == 1) == (along == "a"):
                t = (t + t[-1] - t[::-1]) / 2  # exactly symmetric
            self.warp.append(CubicSpline(t, q))
        self.la, self.lb = (float(w.x[-1]) for w in self.warp)
        self.mid = (self.la if along == "a" else self.lb) / 2
        self.a, self.b = np.linspace(0, self.la, self.na * 3 + 1), np.linspace(0, self.lb, self.nb * 3 + 1)
        self.G = self.ev(self.grid(len(self.a), len(self.b))).reshape(len(self.a), len(self.b), 3)

    def _raw(self, uv, da=0, db=0):
        u, v = np.clip(uv[:, 0], 0, self.na), np.clip(uv[:, 1], 0, self.nb)
        i, j = np.minimum(u.astype(int), self.na - 1), np.minimum(v.astype(int), self.nb - 1)
        n = np.arange(4)
        return np.einsum("ki,kj,kijc->kc", _weights(u - i, da), _weights(v - j, db), self.c[(i[:, None] + n)[:, :, None], (j[:, None] + n)[:, None, :]])

    def ev(self, ab, da=0, db=0):
        ab = A(ab, float).reshape(-1, 2)
        a, b = np.clip(ab[:, 0], 0, self.la), np.clip(ab[:, 1], 0, self.lb)
        out = ab - np.stack([a, b], -1)
        if out.any() and not (da or db):  # runs straight on past its edges
            q = np.stack([a, b], -1)
            return self.ev(q) + self.ev(q, 1, 0) * out[:, :1] + self.ev(q, 0, 1) * out[:, 1:]
        p = self._raw(np.stack([self.warp[0](a), self.warp[1](b)], -1), da, db)
        if da:
            p = p * self.warp[0](a, 1)[:, None] ** da
        if db:
            p = p * self.warp[1](b, 1)[:, None] ** db
        return p

    def half(self):
        """Ranges of a and b on the right half."""
        return ((0, self.mid), (0, self.lb)) if self.along == "a" else ((0, self.la), (0, self.mid))

    def on(self, P, iters=8, over=0.03):
        """Parameters of the surface points nearest to points of the right half, up to a little past its edges."""
        P = A(P, float).reshape(-1, 3)
        if not hasattr(self, "tree"):
            (a0, a1), (b0, b1) = self.half()
            n, m = len(self.a), len(self.b)
            self.cand = self.grid(n, m, (a0, a1), (b0, b1))
            self.tree = cKDTree(self.ev(self.cand))
        q = self.cand[self.tree.query(P)[1]].copy()
        lo, hi = A([-over, -over]), A([r[1] for r in self.half()]) + over
        if self.along == "a":
            hi[0] -= over
        else:
            hi[1] -= over
        for _ in range(iters):
            r, e0, e1 = self.ev(q) - P, self.ev(q, 1, 0), self.ev(q, 0, 1)
            E, F, G = (e0 * e0).sum(1), (e0 * e1).sum(1), (e1 * e1).sum(1)
            x, y = (r * e0).sum(1), (r * e1).sum(1)
            det = E * G - F * F + 1e-15
            q = np.clip(q - np.clip(np.stack([(x * G - y * F) / det, (E * y - F * x) / det], -1), -0.05, 0.05), lo, hi)
        return q

    def line(self, name, step=0.008, lo=0.0, hi=1.0):
        """Parameters under a measured line, evenly spaced."""
        P = curve(name, 600, lo, hi)
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
        q = np.linspace(0, s[-1], max(4, int(round(s[-1] / step)) + 1))
        return self.on(np.stack([np.interp(q, s, P[:, i]) for i in range(3)], -1))

    def other(self, ab):
        """The same points on the other half."""
        q = A(ab, float).copy()
        i = 0 if self.along == "a" else 1
        q[:, i] = 2 * self.mid - q[:, i]
        return q

    def whole(self, ab):
        """Close a right half loop that starts and ends on the middle of the car into a full one."""
        ab = A(ab, float)
        return np.vstack([ab, self.other(ab)[::-1][1:-1]])


class Warp:
    """A patch with pressings added to it: move(points, normals) returns how far each point shifts."""

    STEP = 2e-4

    def __init__(self, base, move):
        self.base, self.move = base, move
        self.a, self.b, self.mid, self.flip = base.a, base.b, base.mid, base.flip
        for f in ("on", "line", "other", "whole", "find", "half", "grid"):
            setattr(self, f, getattr(base, f))

    def _at(self, ab):
        p = self.base.ev(ab)
        return p + self.move(p, self.base.normal(ab))

    def ev(self, ab, da=0, db=0):
        ab = A(ab, float).reshape(-1, 2)
        if not (da or db):
            return self._at(ab)
        d = A([self.STEP if da else 0, 0 if da else self.STEP])
        return (self._at(ab + d) - self._at(ab - d)) / (2 * self.STEP)

    def normal(self, ab):
        n = np.cross(self.ev(ab, 1, 0), self.ev(ab, 0, 1))
        return self.flip * n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def soft_min(*v, s=0.006):
    """Smallest of several fields, blended over about s."""
    v = np.stack(np.broadcast_arrays(*v))
    m = v.min(0)
    return m - s * np.log(np.exp(-(v - m) / s).sum(0))


def soft_floor(v, s=0.004):
    """v where it is positive, easing to zero over about s."""
    return s * np.logaddexp(0, v / s)


def front_surface():
    """Bonnet, wings and nose. a runs from the cowl and door forwards and down to the chin."""
    return Patch("F", "b")


def side_surface():
    """Doors, quarters and rear bumper. a runs back along the side and round the tail, b up from the sill."""
    return Patch("S", "a")


def cabin_surface():
    """Roof, glass and hatch. a runs back over the roof and down the tail, b in from the belt."""
    return Patch("T", "b")
