"""Master body surfaces, traced from the side profile and the solved photo cameras."""
import math
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter1d

from lib import *

W = smooth1([-2.30, -2.1, -1.92, -1.7, -1.32, -0.71, 0, 0.67, 1.3, 1.8, 2.13, 2.3],
            [0.752, 0.780, 0.795, 0.812, 0.828, 0.840, 0.845, 0.840, 0.834, 0.820, 0.802, 0.790], 0.12)
D = smooth1([0.10, 0.20, 0.27, 0.36, 0.44, 0.56, 0.68, 0.78, 0.87, 0.92, 1.0],
            [-0.12, -0.066, -0.036, -0.004, 0.0, 0.002, -0.005, -0.019, -0.045, -0.062, -0.095], 0.012, 0.002)
CREASE = smooth1([-2.3, -1.9, -0.8, 0, 0.8, 1.7, 2.1, 2.3], [0.366, 0.362, 0.342, 0.348, 0.360, 0.402, 0.430, 0.44], 0.2)
# hood on the centre line, and the crease along the top of the fender: both solved from six front photos
HOOD = smooth1([-2.172, -2.146, -2.1, -2.0, -1.9, -1.8, -1.7, -1.6, -1.5, -1.4, -1.2, -1.0, -0.878, -0.75, -0.5],
               [0.645, 0.661, 0.684, 0.721, 0.757, 0.789, 0.814, 0.8355, 0.853, 0.869, 0.899, 0.9255, 0.940, 0.950, 0.955], 0.022, 0.004)
EDGE = smooth1([-2.172, -2.1, -2.0, -1.9, -1.8, -1.7, -1.6, -1.5, -1.4, -1.2, -1.0, -0.8, -0.5],
               [0.631, 0.661, 0.697, 0.728, 0.755, 0.777, 0.796, 0.812, 0.827, 0.854, 0.880, 0.908, 0.918], 0.022, 0.004)
EDGE_X = smooth1([-2.2, -1.94, -1.62, -1.4, -1.12, -0.85, -0.5], [0.750, 0.756, 0.759, 0.765, 0.770, 0.772, 0.772], 0.05)
NOSE = -2.172  # where the hood starts to roll over into its front lip
BULGE_X = smooth1([-2.3, -2.0, -1.5, -0.85, -0.5], [0.185, 0.20, 0.232, 0.272, 0.29], 0.1)
BULGE_H = smooth1([-2.3, -2.02, -1.9, -1.4, -0.95, -0.5], [0, 0, 0.003, 0.0085, 0.013, 0.014], 0.05)

BELT = smooth1([-0.95, -0.6, 0, 0.6, 1.0, 1.43, 1.8, 2.2], [0.858, 0.866, 0.874, 0.884, 0.892, 0.898, 0.900, 0.900], 0.1)
RAIL = smooth1([-0.95, -0.63, -0.5, -0.3, -0.11, -0.05, 0.02, 0.12, 0.5, 0.7, 0.85, 0.95, 1.03, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.98, 2.05, 2.12, 2.25],
               [0.700, 0.915, 1.003, 1.140, 1.268, 1.292, 1.302, 1.306, 1.306, 1.303, 1.297, 1.288, 1.274, 1.254, 1.225, 1.195, 1.165, 1.133, 1.102, 1.068, 1.033, 0.995, 0.964, 0.942, 0.9300, 0.927], 0.022, 0.004)
RAIL_X = smooth1([-0.95, -0.63, -0.5, -0.3, -0.1, 0.05, 0.5, 0.8, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0, 2.12, 2.25],
                 [0.765, 0.718, 0.692, 0.640, 0.582, 0.566, 0.572, 0.567, 0.565, 0.571, 0.583, 0.599, 0.617, 0.639, 0.662, 0.686, 0.708, 0.725, 0.735, 0.734, 0.730], 0.04)
TOP = smooth1([-0.95, -0.434, -0.212, -0.157, -0.1, -0.046, 0.01, 0.12, 0.45, 0.62, 0.75, 0.86, 0.95, 1.03, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.98, 2.05, 2.12, 2.25],
              [0.855, 1.148, 1.271, 1.294, 1.307, 1.315, 1.319, 1.323, 1.323, 1.320, 1.316, 1.311, 1.303, 1.290, 1.271, 1.243, 1.213, 1.183, 1.151, 1.120, 1.086, 1.050, 1.010, 0.976, 0.951, 0.9380, 0.934], 0.018, 0.004)


def side(y):
    return lambda z: (W(z) + D(y(z) if callable(y) else y + 0 * z), (y(z) if callable(y) else y + 0 * z), z)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mirrored(loft):
    """Extend a half loft whose last row lies on x=0 to the full width of the car."""
    G = loft.G
    M = G[:, -2::-1] * A([-1, 1, 1.0])
    loft.G = np.concatenate([G, M], 1)
    loft.B = loft.b[-1]
    loft.b = np.r_[loft.b, 2 * loft.B - loft.b[-2::-1]]
    loft.f = [RectBivariateSpline(loft.a, loft.b, loft.G[..., c], kx=3, ky=3) for c in range(3)]
    return loft


def trim_line(z):
    """Height at which the paint of the nose meets the black lamp surround."""
    return 0.612 + 0.010 * smoothstep(-2.13, -1.95, z)


def front_surface():
    """Fenders, hood and nose. The top stays flat out to a firm crease; the fender falls away below it."""
    a = np.r_[np.linspace(NOSE - 0.047, NOSE - 0.001, 26), np.linspace(NOSE, -2.05, 32), np.linspace(-2.04, -0.52, 153)]
    on = lambda z: np.maximum(z, NOSE)
    old = lambda z: smoothstep(-1.02, -0.74, z)  # towards the door the crease fades into the shoulder of the cabin
    crown = lambda z, x: HOOD(z) - BULGE_H(z) - (HOOD(z) - BULGE_H(z) - EDGE(z)) * (x / EDGE_X(z)) ** 2

    def flank(f, y1):
        """Side of the fender, a share f of the way from the waist up to the crease."""
        def row(z):
            z = on(z)
            y = 0.55 + f * (EDGE(z) - 0.55)
            x = W(z) + D(y) - (W(z) + D(EDGE(z)) - EDGE_X(z)) * f**2.2
            v = 0.55 + y1 * (EDGE(z) - 0.045 - 0.55)
            u = W(z) + D(v) - 0.003 * (y1 == 1)
            return x + (u - x) * old(z), y + (v - y) * old(z), z
        return row

    def edge(z):
        z = on(z)
        return EDGE_X(z) + (W(z) + D(EDGE(z) - 0.03) - 0.020 - EDGE_X(z)) * old(z), EDGE(z), z

    def top(x):
        def row(z):
            z = on(z)
            return x(z), crown(z, x(z)), z
        return row

    low = lambda y: (lambda z: side(y)(on(z)))
    rows = [
        low(0.25), low(CREASE), low(lambda z: CREASE(z) + 0.075), low(0.56), flank(0.5, 0.5), flank(0.84, 1), edge,
        top(lambda z: EDGE_X(z) - 0.055), top(lambda z: 0.52 + 0 * z), top(lambda z: BULGE_X(z) + 0.110), top(lambda z: BULGE_X(z) + 0.030),
        lambda z: (BULGE_X(z) - 0.012, HOOD(on(z)) - 0.0025, on(z)),
        lambda z: (BULGE_X(z) - 0.090, HOOD(on(z)) - 0.0010, on(z)),
        lambda z: (0 * z, HOOD(on(z)), on(z)),
    ]
    fade = lambda new, was: (lambda z: new + (was - new) * float(old(z)))
    sigma = [0.02, 0.013, 0.03, 0.04, 0.04, fade(0.030, 0.026), fade(0.0065, 0.017), fade(0.022, 0.040), 0.05, 0.030, 0.012, 0.013, 0.030, 0.05]
    # front lip: a tight roll, then almost straight down behind the black surround
    u = np.linspace(0, 0.05, 501)
    phi = np.radians(np.interp(u, [0, 0.013], [28, 83]))
    lip = [np.r_[0, np.cumsum(f(phi))[:-1]] * (u[1] - u[0]) for f in (np.cos, np.sin)]

    def warp(G):
        d = np.maximum(NOSE - a, 0)[:, None]
        x, z = np.abs(G[..., 0]), G[..., 2]
        G[..., 2] = z + 0.048 * (x / 0.76) ** 3 * (1 - smoothstep(-2.2, -1.62, z)) - np.interp(d, u, lip[0])
        G[..., 1] -= np.interp(d, u, lip[1])
        return G

    S = Loft(a, rows, sigma, sub=14, end="sym", warp=warp)
    return mirrored(S).orient((-1.2, 13), (0, 1, 0))


def cabin_surface():
    a = np.linspace(-0.93, 2.185, 390)
    belt_x = lambda z: W(z) + D(BELT(z)) - 0.004 + 0.006 * smoothstep(1.65, 2.0, z)
    gx = lambda z, f: belt_x(z) - 0.012 + f * (RAIL_X(z) - belt_x(z) + 0.012)
    gy = lambda z, f: BELT(z) + 0.020 + f * (RAIL(z) - BELT(z) - 0.020)
    bow = lambda z: 0.010 * smoothstep(-0.7, -0.3, z) * (1 - smoothstep(1.2, 1.7, z))
    low = lambda z: smoothstep(1.78, 2.00, z)

    def edge(f, deg, extra=lambda z: 0):
        """Side of the cabin; over the tail it shrinks to a rounded shoulder."""
        c, q = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        rim = lambda z: np.stack([belt_x(z) - (belt_x(z) - RAIL_X(z)) * (1 - c), BELT(z) + (RAIL(z) - BELT(z)) * q])
        full = lambda z: np.stack([gx(z, f) + extra(z), gy(z, f)])
        return lambda z: (*(full(z) * (1 - low(z)) + rim(z) * low(z)), z)
    p = 2.3
    top = lambda f: (lambda z: (f * RAIL_X(z), TOP(z) - (TOP(z) - RAIL(z)) * f**p, z))
    rows = [
        side(0.25), side(CREASE), side(lambda z: CREASE(z) + 0.075), side(0.56),
        side(lambda z: 0.55 + 0.5 * (BELT(z) - 0.035 - 0.55)),
        side(lambda z: BELT(z) - 0.035),
        lambda z: (belt_x(z), BELT(z), z),
        edge(0.0, 22), edge(0.5, 46, bow), edge(0.88, 70),
        lambda z: (RAIL_X(z), RAIL(z), z),
        top(0.90), top(0.66), top(0.33), lambda z: (0 * z, TOP(z), z),
    ]
    tight = lambda wide, z0=0.006: (lambda z: wide + (z0 - wide) * float(low(z)))
    sigma = [0.02, 0.013, 0.03, 0.04, 0.04, 0.018, tight(0.012), tight(0.020), tight(0.05), tight(0.022), tight(0.013), 0.022, 0.06, 0.06, 0.06]

    def even(G):
        """Ease the change in row spacing at the hatch rail, where the spline would otherwise fold."""
        w = np.exp(-(((np.arange(G.shape[1]) / 14 - 10) / 0.45) ** 4))
        for k in np.where(low(a) > 0)[0]:
            d = np.linalg.norm(np.diff(G[k], axis=0), axis=1)
            t = np.r_[0, np.cumsum(d + 1e-9)]
            G[k] = PchipInterpolator(t, G[k])(t + (gaussian_filter1d(t, 2.5, mode="nearest") - t) * w * low(a[k]))
        return G
    S = Loft(a, rows, sigma, sub=14, end="sym", warp=even)
    return mirrored(S).orient((0.3, 14), (0, 1, 0))


CAMS = {
    "A": ([4.4623, 1.4602, -6.2358, -2.4762, -0.1179, -0.0054, 1.7213], (1900, 1213)),
    "B": ([-4.3119, 1.8061, 7.1462, 0.5881, -0.1455, 0.0181, 2.0422], (1900, 1233)),
}


def cam_basis(c):
    ya, pi_, ro = c[3:6]
    fwd = A([math.sin(ya) * math.cos(pi_), math.sin(pi_), -math.cos(ya) * math.cos(pi_)])
    right = A([math.cos(ya), 0, math.sin(ya)])
    up = np.cross(right, fwd)
    return A(c[:3]), fwd, right * math.cos(ro) + up * math.sin(ro), -right * math.sin(ro) + up * math.cos(ro)


def project(name, p):
    c, (w, h) = CAMS[name]
    o, f, r, u = cam_basis(c)
    d = A(p) - o
    k = d @ f
    return np.stack([w / 2 + c[6] * 2000 * (d @ r) / k, h / 2 - c[6] * 2000 * (d @ u) / k], -1)


def unproject(name, S, px, brange=None, arange=None):
    """Find surface points under photo pixels (nearest visible sample, then refine)."""
    g = S.G if brange is None else S.G[:, (S.b >= brange[0]) & (S.b <= brange[1])]
    b = S.b if brange is None else S.b[(S.b >= brange[0]) & (S.b <= brange[1])]
    q = project(name, g.reshape(-1, 3))
    out = []
    for t in A(px, float):
        k = np.argmin(np.sum((q - t) ** 2, 1))
        ab = A([S.a[k // len(b)], b[k % len(b)]])
        for _ in range(8):
            e = 1e-3
            p0 = project(name, S.ev([ab]))[0]
            J = np.stack([(project(name, S.ev([ab + [e, 0]]))[0] - p0) / e, (project(name, S.ev([ab + [0, e]]))[0] - p0) / e], -1)
            ab = ab - np.clip(np.linalg.lstsq(J, p0 - t, rcond=None)[0], -0.1, 0.1)
        out.append(np.r_[ab, S.ev([ab])[0]])
    return A(out)
