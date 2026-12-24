"""Reference-informed Ip and PF prior, 0-D particle and thermal evolution."""

import numpy as np
from scipy.interpolate import PchipInterpolator

from .equilibrium import Request
from .machine import BT, REF, null_currents, pf_green

NULL = null_currents()
PHI0 = float(pf_green(1.60, 0.0) @ NULL) * 2 * np.pi
VBD = 5.5
T_FIRST = 0.08
T_LAST = 11.92
T_OFF = 12.05
T_D = 7.5
CASES = ["lsn", "usn", "dn", "lim"]


def ramp(t, a, b):
    x = np.clip((t - a) / (b - a), 0, 1)
    return x * x * (3 - 2 * x)


def curve(xy):
    return PchipInterpolator(*np.array(xy).T)


def symmetric(c):
    return 0.5 * (c + c[np.arange(12) ^ 1])


# Reference #156715 anchors enter as input, not as blind validation.
ip_curve = curve(
    [(-0.20, 0), (0.015, 0), (0.025, 2.0), (0.05, 16.0), (0.08, 30.0), (0.23, 81.0)]
    + [(row["t"], row["ip"]) for row in REF]
    + [(11.70, 77.0), (11.92, 30.0), (12.05, 0), (12.30, 0)]
)
prebias = NULL * (1 - VBD * 0.067 / PHI0)
endbias = -0.034 * NULL
phi_curve = curve(
    [
        (-0.20, PHI0),
        (0, PHI0),
        (0.04, PHI0 - 0.22),
        (0.08, PHI0 - 0.34),
        (0.529, 3.855),
        (1.16, 3.5),
        (1.93, 3.07),
        (2.40, 2.87),
        (3.5, 2.66),
        (5.109, 2.23),
        (8.35, 1.37),
        (9.69, 0.89),
        (11.30, 0.26),
        (12.05, PHI0 * (-0.034)),
    ]
)
prior_curve = PchipInterpolator(
    [0.067] + [row["t"] for row in REF] + [11.70, 12.05],
    [prebias]
    + [row["pf"] for row in REF]
    + [0.48 * symmetric(np.array(REF[-1]["pf"])) + 0.52 * endbias, endbias],
)
shape_out = curve(
    [
        (0.0, 1.48),
        (0.08, 1.67),
        (0.18, 1.91),
        (0.4, 2.249),
        (0.529, 2.303),
        (0.82, 2.27),
        (1.32, 2.28),
        (2.35, 2.282),
        (8.3, 2.282),
        (9.4, 2.286),
        (10.6, 2.28),
        (11.14, 2.276),
        (11.30, 2.255),
        (11.47, 2.118),
        (11.74, 1.87),
        (11.92, 1.68),
        (12.05, 1.5),
    ]
)


def geometry(t, case):
    diverted = case != "lim"
    mix = ramp(t, 0.36, 1.30) * (1 - ramp(t, 10.82, 11.64)) if diverted else 0.0
    gap = 0.053 - 0.020 * ramp(t, 8.38, 8.95) + 0.012 * ramp(t, 9.72, 10.25)
    rin = 1.361 + gap * ramp(t, 1.30, 1.70) * (1 - ramp(t, 10.10, 10.82)) if diverted else 1.361
    rout = float(shape_out(t)) - (
        0.027 * ramp(t, 0.65, 1.9) * (1 - ramp(t, 10.0, 11.2)) if not diverted else 0
    )
    a = (rout - rin) / 2
    height = a * (
        1.03 + 0.12 * ramp(t, 0.15, 0.55) + 0.21 * ramp(t, 0.55, 1.35) * (1 - ramp(t, 10.79, 11.54))
    )
    if case in ("lsn", "usn"):
        height += a * (
            0.195 * ramp(t, 0.53, 0.89) * (1 - ramp(t, 1.12, 1.6))
            + 0.146 * ramp(t, 10.96, 11.31) * (1 - ramp(t, 11.35, 11.62))
        )
    return rin, rout, height, mix


def request(t, case, W):
    ip = float(ip_curve(t)) * 1000
    prior = prior_curve(t)
    rin, rout, height, mix = geometry(t, case)
    z = (
        0.79
        + 0.044 * (1 - ramp(t, 1.28, 1.92))
        + 0.023 * (1 - ramp(t, 2.11, 2.72))
        + 0.018 * ramp(t, 8.32, 8.99)
        - 0.030 * ramp(t, 9.7, 10.82)
    )
    x = (
        1.619 - 0.017 * (1 - ramp(t, 1.28, 1.92)) - 0.033 * ramp(t, 9.72, 10.88)
        if case != "dn"
        else 1.600
    )
    if case == "dn":
        z = 0.808
    pts = {"lsn": ((x, -z),), "usn": ((x, z),), "dn": ((x, -z), (x, z)), "lim": ()}[case]
    if case == "usn":
        prior = prior[np.arange(12) ^ 1]
    if case in ["dn", "lim"]:
        prior = symmetric(prior)
    else:
        prior = symmetric(prior) + mix * (prior - symmetric(prior))
    # A control point on the smooth side opposite a single null.
    extra = ()
    if case in ["lsn", "usn"] and mix > 0:
        top = 0.657 - 0.031 * ramp(t, 8.4, 9.2) + 0.095 * (1 - ramp(t, 1.30, 1.9))
        extra = (((1.681, top * (1 if case == "lsn" else -1)), 0.0002 + 0.001 * (1 - mix) / mix),)
    return Request(
        ip,
        float(W) * 1000,
        prior,
        rin,
        rout,
        height,
        pts,
        mix,
        0.86 + 0.2 * (1 - ramp(t, 1.5, 2.65)) + 0.17 * ramp(t, 9.62, 10.36),
        extra,
        float(phi_curve(t)),
    )


def history(case="lsn", actual=None):
    """Analytic step for dX/dt=S-X/tau with piecewise-constant sources.
    MW, kJ, 1e19 particles, s. Geometry may be supplied by a preceding GS pass.
    """
    dt = 0.001
    t = np.arange(-200, 12301) * dt
    ip = np.maximum(0, ip_curve(t)) * 0.001
    limited = case == "lim"

    def gate(a, b, c, d):
        return ramp(t, a, b) * (1 - ramp(t, c, d))

    # Thermalised fraction of heating power, with explicitly prescribed actuators.
    lh = 0.85 * gate(1.92, 2.22, 9.60, 9.92)
    ec = 1.15 * gate(2.27, 2.54, 9.58, 9.84)
    nbi = 2.0 * gate(2.31, 2.56, 8.33, 8.68)
    aux = lh + ec + nbi
    ohm = ip * (
        0.63
        + 0.95 * (1 - ramp(t, 0.1, 1.7))
        + 0.21 * ramp(t, 9.74, 10.7)
        - 0.27 * gate(2.22, 2.55, 9.45, 9.75)
    )
    pin = 0.76 * lh + 0.91 * ec + 0.82 * nbi + ohm
    # Reduced transport outside the region in which IPB98 was fitted.
    rr = shape_out(np.clip(t, 0, T_OFF))
    inner = 1.361 + (0.053 * gate(1.38, 1.79, 10.0, 10.38) if not limited else 0)
    a = (rr - inner) * 0.5
    R = inner + a
    kap = (
        1.04 + 0.11 * ramp(t, 0.13, 0.53) + (0.20 if limited else 0.34) * gate(0.55, 1.65, 10.35, 11.33)
    )
    vol = 2 * np.pi**2 * a * a * R * kap
    chord_ratio = 1.21 + 0 * t
    if actual is not None:
        ts, vlist, aa, RR, ratio = actual
        v0, a0, r0 = [np.interp(t, ts, j) for j in [vlist, aa, RR]]
        frozen = gate(0.02, T_FIRST, T_LAST, T_OFF)
        vol = vol * (1 - frozen) + v0 * frozen
        a = a * (1 - frozen) + a0 * frozen
        R = R * (1 - frozen) + r0 * frozen
        kap = vol / (2 * np.pi**2 * a * a * R)
        chord_ratio = np.interp(t, ts, ratio)
    # A prescribed gas programme with density feedback and effective recycling.
    target = (
        0.73 * gate(0.014, 0.07, 11.84, 12.05)
        + 1.05 * gate(0.10, 0.89, 11.1, 11.95)
        + 0.39 * gate(0.79, 1.75, 10.55, 11.35)
        + 0.90 * gate(2.10, 2.80, 9.24, 10.2)
        + 0.31 * gate(4.60, 5.42, 6.5, 7.29)
    )
    tau_p = 0.034 + 0.13 * gate(0.18, 1.65, 10.28, 11.94) + 0.065 * gate(2.4, 2.65, 8.6, 9.3)
    N = np.zeros_like(t)
    fuel = np.zeros_like(t)
    for i in range(len(t) - 1):
        s = max(0, vol[i] * target[i] / tau_p[i] + (vol[i] * target[i] - N[i]) / 0.045)
        x = np.exp(-dt / tau_p[i])
        if t[i] >= 11.90:
            s = 0.0
        N[i + 1] = N[i] * x + s * tau_p[i] * (1 - x)
        fuel[i] = s
    ne = N / vol
    line = ne * chord_ratio
    # IPB98(y,2), thermal loss approximated by absorbed power on flattop.
    # Use an effective H for the early ohmic / late low-power segments.
    H = (
        0.86
        + (0 if limited else 0.21) * gate(2.22, 2.63, 9.52, 10.06)
        - 0.1 * gate(9.98, 10.38, 10.85, 11.29)
    )
    tau = (
        H
        * 0.0562
        * ip**0.93
        * BT**0.15
        * line**0.41
        * np.maximum(0.105, pin) ** (-0.69)
        * R**1.97
        * kap**0.78
        * (a / R) ** 0.58
        * 2**0.19
    )
    tau = np.clip(tau, 0.0015, 0.19)
    w = np.zeros_like(t)
    for i in range(len(t) - 1):
        x = np.exp(-dt / tau[i])
        w[i + 1] = w[i] * x + 1000 * pin[i] * tau[i] * (1 - x)
    values = dict(
        ip=ip * 1e3,
        ne=ne,
        nl=line,
        vol=vol,
        w=w,
        aux=aux,
        ohm=ohm,
        pin=pin,
        lh=lh,
        ec=ec,
        nbi=nbi,
        fuel=fuel / 10,
        tau=tau * 1e3,
        n=N,
    )
    return lambda st: {k: float(np.interp(st, t, ar)) for k, ar in values.items()}
