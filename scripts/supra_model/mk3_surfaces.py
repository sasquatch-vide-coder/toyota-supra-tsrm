"""Master body surfaces of the MK3, traced from its side profile and four solved photo cameras."""
import numpy as np
from scipy.ndimage import gaussian_filter1d
from lib import *
from surfaces import mirrored, smoothstep

# half-width at the side moulding: full over both axles, waisted at the doors
W = smooth1([-2.30, -2.12, -2.03, -1.93, -1.80, -1.65, -1.50, -1.30, -1.04, -0.65, 0.0, 0.50, 0.80, 1.10, 1.30, 1.50, 1.85, 2.0, 2.3],
            [0.600, 0.715, 0.768, 0.798, 0.823, 0.843, 0.854, 0.861, 0.857, 0.844, 0.834, 0.836, 0.846, 0.864, 0.8725, 0.872, 0.858, 0.845, 0.82], 0.06)
D = smooth1([0.10, 0.17, 0.22, 0.285, 0.34, 0.40, 0.47, 0.535, 0.60, 0.68, 0.76, 0.83, 0.875, 0.92, 1.0],
            [-0.085, -0.052, -0.038, -0.032, -0.036, -0.028, -0.010, 0.0, 0.001, -0.003, -0.012, -0.027, -0.043, -0.066, -0.12], 0.014, 0.002)
HOOD = smooth1([-2.258, -2.245, -2.235, -2.2, -2.15, -2.1, -2.05, -2.0, -1.94, -1.87, -1.82, -1.71, -1.6, -1.49, -1.38, -1.27, -1.16, -1.05, -0.94, -0.83, -0.72, -0.5],
               [0.540, 0.553, 0.567, 0.598, 0.624, 0.645, 0.667, 0.687, 0.707, 0.735, 0.750, 0.782, 0.814, 0.837, 0.857, 0.873, 0.889, 0.901, 0.910, 0.918, 0.926, 0.938], 0.010, 0.002)
# bonnet to wing shut line, against the loft's own a (see front_surface)
FENDER = smooth1([-2.258, -2.245, -2.2, -2.155, -2.05, -1.9, -1.78, -1.67, -1.43, -1.16, -0.93, -0.69, -0.5],
                 [0.540, 0.553, 0.590, 0.622, 0.657, 0.698, 0.725, 0.747, 0.786, 0.822, 0.844, 0.858, 0.868], 0.014, 0.002)
BULGE_X = smooth1([-2.3, -2.0, -1.5, -0.85, -0.5], [0.205, 0.228, 0.252, 0.268, 0.275], 0.1)
BULGE_H = smooth1([-2.3, -2.16, -2.05, -1.7, -1.25, -0.5], [0, 0.002, 0.007, 0.010, 0.015, 0.016], 0.05)

BELT = smooth1([-0.95, -0.6, -0.3, 0.1, 0.5, 0.8, 1.1, 1.5, 1.8, 2.0, 2.2], [0.846, 0.850, 0.858, 0.870, 0.880, 0.886, 0.895, 0.898, 0.893, 0.884, 0.874], 0.08)
GLASS_X = smooth1([-0.95, -0.6, -0.3, 0.0, 0.4, 0.82, 1.07, 1.5, 1.81, 2.0, 2.2], [0.775, 0.772, 0.778, 0.780, 0.778, 0.765, 0.730, 0.680, 0.660, 0.680, 0.690], 0.10)
GLASS_Y = smooth1([-0.95, -0.6, -0.3, 0.1, 0.5, 0.8, 1.1, 1.5, 1.7, 1.83, 2.0, 2.2], [0.855, 0.860, 0.868, 0.880, 0.890, 0.896, 0.908, 0.915, 0.918, 0.918, 0.905, 0.892], 0.06)
RAIL = smooth1([-0.95, -0.66, -0.5, -0.3, -0.1, 0.0, 0.06, 0.15, 0.45, 0.65, 0.78, 0.86, 0.95, 1.3, 1.6, 1.83, 2.0, 2.2],
               [0.655, 0.832, 0.930, 1.052, 1.172, 1.226, 1.248, 1.264, 1.272, 1.267, 1.254, 1.238, 1.212, 1.106, 1.010, 0.940, 0.918, 0.903], 0.026, 0.004)
RAIL_X = smooth1([-0.95, -0.6, -0.3, 0.0, 0.15, 0.45, 0.7, 0.95, 1.3, 1.6, 1.85, 2.0, 2.2],
                 [0.775, 0.738, 0.645, 0.552, 0.532, 0.528, 0.530, 0.536, 0.562, 0.588, 0.612, 0.632, 0.640], 0.06)
TOP = smooth1([-0.95, -0.88, -0.6, -0.49, -0.38, -0.27, -0.16, -0.05, 0.0, 0.06, 0.17, 0.28, 0.5, 0.61, 0.72, 0.83, 0.94, 1.05, 1.17, 1.28, 1.39, 1.5, 1.6, 1.7, 1.78, 1.9, 2.0, 2.1, 2.2],
              [0.765, 0.806, 0.962, 1.023, 1.086, 1.145, 1.201, 1.254, 1.271, 1.281, 1.292, 1.298, 1.2995, 1.296, 1.287, 1.264, 1.232, 1.200, 1.167, 1.138, 1.110, 1.077, 1.042, 1.012, 0.990, 0.958, 0.940, 0.930, 0.924], 0.018, 0.004)

# ---- tail in plan at y=0.75: from the middle round the corner and forward along the side
_s = np.linspace(2.0, 1.45, 23)
_plan = smoothline([(0, 2.213), (0.30, 2.211), (0.50, 2.202), (0.62, 2.188), (0.70, 2.166), (0.758, 2.134), (0.797, 2.092), (0.822, 2.045)] + [(W(z) + D(0.75), z) for z in _s], 0.018, 0.004)
_len = np.r_[0, np.cumsum(np.linalg.norm(np.diff(_plan, axis=0), axis=1))]
LEAN = smooth1([0.54, 0.60, 0.66, 0.72, 0.78, 0.84, 0.88, 0.92], [0.014, 0.014, 0.011, 0.004, -0.006, -0.022, -0.036, -0.052], 0.02, 0.002)
S_SIDE = float(np.interp(-2.0, -_plan[:, 1], _len))  # arc length where the straight side takes over
S_END = float(_len[-1])


def rear_path(y):
    """Plan line of the tail at height y, by signed arc length from the centre."""

    def f(s):
        q = np.abs(s)
        x, z = np.interp(q, _len, _plan[:, 0]), np.interp(q, _len, _plan[:, 1])
        turn = smoothstep(0.45, 0.80, x)
        back = smoothstep(2.02, 2.16, z)
        return np.sign(s) * (x + (D(y) - D(0.75)) * turn), z + LEAN(y) * back

    return f


def side(y):
    f = lambda z: y(z) if callable(y) else y + 0 * z
    return lambda z: (W(z) + D(f(z)), f(z), z)


def front_surface():
    a = np.r_[np.linspace(-2.250, -2.05, 56), np.linspace(-2.045, -0.52, 153)]
    fade = lambda q: 1 - smoothstep(-2.2, -1.65, q)
    H, S = HOOD, FENDER
    m = lambda q: smoothstep(-1.15, -0.62, q)  # towards the door the shoulder tightens to meet the door's own
    # each row sets out from its own place on the nose, so the leading edge sweeps back in plan
    sw = lambda y, k=0.170: (lambda q: (W(q + k * fade(q)) + D(y(q)), y(q), q + k * fade(q)))
    up = lambda f: (lambda q: 0.55 + f * (np.maximum(S(q) - 0.080, 0.553) - 0.55))
    rows = [
        sw(lambda q: 0.16 + 0 * q), sw(lambda q: 0.30 + 0 * q), sw(lambda q: 0.42 + 0 * q), sw(lambda q: 0.545 - 0.035 * fade(q)), sw(up(0.5)),
        lambda q: (W(q + 0.165 * fade(q)) + (D(up(1)(q)) - 0.012) * (1 - m(q)) - 0.019 * m(q), np.minimum(up(1)(q), S(q)) + 0.008 * m(q), q + 0.165 * fade(q)),
        lambda q: (0.768 - 0.060 * fade(q) + 0.042 * m(q), S(q) - 0.024 * (1 - fade(q)) ** 0.7 + 0.022 * m(q), q + 0.150 * fade(q)),
        lambda q: (0.685 - 0.040 * fade(q) - 0.007 * m(q), S(q) + 0.005 * m(q), q + 0.100 * fade(q)),
        lambda q: (0.52 + 0 * q, S(q) + 0.42 * (H(q) - BULGE_H(q) - 0.010 - S(q)), q + 0.036 * fade(q)),
        lambda q: (BULGE_X(q) + 0.120, S(q) + 0.78 * (H(q) - BULGE_H(q) - 0.012 - S(q)), q + 0.016 * fade(q)),
        lambda q: (BULGE_X(q) + 0.024, H(q) - BULGE_H(q) - 0.012, q + 0.007 * fade(q)),
        lambda q: (BULGE_X(q) - 0.010, H(q) - 0.0085, q + 0.004 * fade(q)),
        lambda q: (BULGE_X(q) - 0.100, H(q) - 0.0030, q + 0.001 * fade(q)),
        lambda q: (0 * q, H(q), q),
    ]
    sigma = [0.02, 0.02, 0.03, 0.03, 0.04, 0.034, 0.034, 0.040, 0.05, 0.035, 0.009, 0.010, 0.030, 0.05]
    S_ = Loft(a, rows, sigma, sub=14, end="sym")
    return mirrored(S_).orient((-1.2, 13), (0, 1, 0))


def cabin_surface():
    turn = np.linspace(2.0, 2.0 + S_SIDE - 0.645, 70)
    a = np.r_[np.linspace(-0.93, 1.99, 366), turn]
    end = a[-1]
    # past z=2 the lower rows go round the tail corner, the upper ones run out to the lip
    flank = lambda y: (lambda q: _eased(q, y))
    lipz = lambda x: 2.150 - 0.030 * (np.abs(x) / 0.65) ** 3
    zz = lambda q, x: np.where(q <= 2.0, q, 2.0 + (q - 2.0) / (end - 2.0) * (lipz(x) - 2.0))
    mid = lambda fx, fy: (lambda q: _upper(q, fx, fy, zz))
    lerp = lambda t: (lambda z: GLASS_X(z) + t * (RAIL_X(z) - GLASS_X(z)))
    lery = lambda t: (lambda z: GLASS_Y(z) + t * (RAIL(z) - GLASS_Y(z)))
    bow = lambda z: 0.012 * smoothstep(-0.7, -0.3, z) * (1 - smoothstep(1.2, 1.7, z))
    p = 2.2
    top = lambda f: mid(lambda z: f * RAIL_X(z), lambda z: TOP(z) - (TOP(z) - RAIL(z)) * f**p)
    rows = [
        flank(0.16), flank(0.30), flank(0.42), flank(0.545),
        flank(lambda z: 0.55 + 0.5 * (BELT(z) - 0.035 - 0.55)),
        flank(lambda z: BELT(z) - 0.035),
        flank(BELT),
        mid(GLASS_X, GLASS_Y),
        mid(lambda z: lerp(0.5)(z) + bow(z), lery(0.5)),
        mid(lerp(0.88), lery(0.88)),
        mid(RAIL_X, RAIL),
        top(0.90), top(0.66), top(0.33), top(0.0),
    ]
    sigma = [0.02, 0.02, 0.03, 0.03, 0.04, 0.026, 0.022, 0.012, 0.05, 0.022, 0.013, 0.022, 0.06, 0.06, 0.06]
    S = Loft(a, rows, sigma, sub=14, end="sym")
    return mirrored(S).orient((0.3, 14), (0, 1, 0))


def _corner(q, y):
    h = lambda z: y(z) if callable(y) else y + 0 * z
    x0, y0 = W(q) + D(h(q)), h(q)
    yy = h(np.minimum(q, 2.0 + 0.4 * np.maximum(q - 2.0, 0)))
    s = S_SIDE - np.maximum(q - 2.0, 0)
    x1, z1 = np.empty_like(q), np.empty_like(q)
    for i, (si, yi) in enumerate(zip(s, yy)):
        x1[i], z1[i] = rear_path(yi)(si)
    b = q > 2.0
    return np.where(b, x1, x0), np.where(b, yy, y0), np.where(b, z1, q)


def _eased(q, y):
    """The side flows into the tail corner without a kink where the two meet at z = 2."""
    t = np.arange(1.80, 2.20, 0.001)
    raw = np.stack(_corner(t, y), -1)
    soft = gaussian_filter1d(gaussian_filter1d(raw, 14, axis=0, mode="nearest"), 14, axis=0, mode="nearest")
    w = (smoothstep(1.86, 1.95, t) * smoothstep(2.14, 2.05, t))[:, None]
    fix = (soft - raw) * w
    return tuple(c + np.interp(q, t, fix[:, i]) for i, c in enumerate(_corner(q, y)))


def _upper(q, fx, fy, zz):
    z = q
    for _ in range(3):
        z = zz(q, fx(z))
    return fx(z), fy(z), z


CAMS = {k: (c, wh) for k, c, wh in (
    ("c25", [-3.044, 1.611, -6.067, 2.625, -0.175, 0.027, 1.174], (1280, 711)),
    ("c26", [-2.832, 1.601, 5.659, 0.542, -0.194, -0.003, 1.0605], (1280, 705)),
    ("c21", [4.588, 1.055, -19.669, -2.908, -0.023, 0.002, 4.6615], (1280, 725)),
    ("c22", [3.114, 1.124, 4.965, -0.637, -0.119, 0.007, 0.9265], (1280, 603)),
)}
