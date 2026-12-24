"""Geometric, magnetic and kinetic diagnostics derived from a converged slice."""

import contourpy
import numpy as np
from scipy.interpolate import RectBivariateSpline
from scipy.optimize import root
from shapely import LineString, Point, Polygon, distance, points

from .machine import BT, FVAC, LIMITER, MU0, WIRING

WALL = Polygon(LIMITER)
LEVELS = np.array([0.025, 0.075, 0.15, 0.25, 0.36, 0.48, 0.60, 0.715, 0.815, 0.895, 0.95, 1.0])
SAMPLES = 128
INNER_EDGE = 1 - 0.00012


def density_geometry(g, o):
    """Line/volume density ratio for the chosen particle profile."""
    inside, u = o["inside"], o["u"]
    nshape = inside * (0.20 + 0.8 * u**0.43)
    avg = (g.dv * nshape).sum() / o["vol"]
    row = np.unravel_index(u.argmax(), u.shape)[0]
    line = nshape[row].sum() / inside[row].sum()
    return line / avg, avg


def arc_resample(c, n, loop=True):
    if loop:
        c = c[:-1]
        if np.sum(c[:, 0] * np.roll(c[:, 1], -1) - np.roll(c[:, 0], -1) * c[:, 1]) < 0:
            c = c[::-1]
        # Start at a fixed horizontal ray through the O point (coordinates relative to O).
        i = np.where((c[:, 1] <= 0) & (np.roll(c[:, 1], -1) > 0) & (c[:, 0] > 0))[0][0]
        c = np.roll(c, -i - 1, axis=0)
        p = c[-1] + (c[0] - c[-1]) * (-c[-1, 1] / (c[0, 1] - c[-1, 1]))
        c = np.vstack([p, c, p])
    cum = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
    xx = np.linspace(0, cum[-1], n, endpoint=not loop)
    return np.stack([np.interp(xx, cum, v) for v in c.T], axis=1)


def legs_from_x(cg, pt):
    # The open contour on the private side of the null has both divertor legs.
    curves = [l for l in cg.lines(INNER_EDGE) if not np.allclose(l[0], l[-1])]
    path = min(curves, key=lambda v: np.linalg.norm(v - pt, axis=1).min())
    i = np.linalg.norm(path - pt, axis=1).argmin()
    legs = []
    for sub in [path[:i][::-1], path[i + 1 :]]:
        # Clip at the first physical material surface, not at a rectangular viewport.
        path0 = LineString(np.vstack([pt, sub]))
        parts = path0.intersection(WALL)
        if parts.geom_type == "MultiLineString":
            parts = min(parts.geoms, key=lambda l: l.distance(Point(pt)))
        segment = np.array(parts.coords)
        assert np.linalg.norm(segment[0] - pt) < 1e-6
        assert WALL.boundary.distance(Point(segment[-1])) < 2e-6
        legs.append(arc_resample(segment, 22, False))
    return sorted(legs, key=lambda l: l[-1, 0])


def surfaces(g, o):
    s = o["s"]
    sp = RectBivariateSpline(g.r, g.z, o["psi"].T)

    def grad(p):
        return np.stack((sp.ev(*p.T, dx=1), sp.ev(*p.T, dy=1)), axis=-1)

    iz, ir = np.unravel_index(o["u"].argmax(), g.R.shape)
    sol = root(grad, np.array([g.r[ir], g.z[iz]]))
    assert sol.success
    axis = sol.x
    span = float(sp.ev(*axis) - o["edge"])
    # Locate connected flux surfaces enclosing the magnetic axis.
    rr = np.linspace(g.r[0], g.r[-1], 2 * len(g.r) - 1)
    zz = np.linspace(g.z[0], g.z[-1], 2 * len(g.z) - 1)
    cg = contourpy.contour_generator(x=rr, y=zz, z=1 - (sp(rr, zz).T - o["edge"]) / span)
    polys = []
    for lev in LEVELS:
        lines = cg.lines(min(lev, INNER_EDGE))
        curves = [
            v for v in lines if np.array_equal(v[0], v[-1]) and v[:, 0].min() < axis[0] < v[:, 0].max()
        ]
        if not curves:
            raise ArithmeticError(f"Flux surface {lev} is open, mix={s.mix}")
        line = max(curves, key=len)
        polys.append(arc_resample(line - axis, SAMPLES) + axis)
    polys = np.array(polys)
    # Newton correction normal to the surface, including the LCFS.
    v = polys.reshape(-1, 2)
    for _ in range(3):
        diff = (sp.ev(*v.T) - o["edge"]) - np.repeat(1 - LEVELS, SAMPLES) * span
        dpsi = grad(v)
        v -= dpsi * (diff / (np.square(dpsi).sum(axis=1) + 1e-15))[:, None]
    xps = s.x if s.mix == 1.0 else ()
    legs = []
    for pt in xps:
        k = np.linalg.norm(polys[-1] - pt, axis=1).argmin()
        polys[-1, k] = pt
        legs += legs_from_x(cg, pt)
    lc = polys[-1]
    a = np.ptp(lc[:, 0]) / 2
    major = lc[:, 0].min() + a
    # Area and volume of the revolved polygon using Green's theorem.
    nxt = np.roll(lc, -1, axis=0)
    cross = lc[:, 0] * nxt[:, 1] - nxt[:, 0] * lc[:, 1]
    area = 0.5 * cross.sum()
    vol = (np.pi / 3) * np.dot(cross, lc[:, 0] + nxt[:, 0])
    kappa = np.ptp(lc[:, 1]) / (2 * a)
    delta = (major - 0.5 * (lc[lc[:, 1].argmax(), 0] + lc[lc[:, 1].argmin(), 0])) / a
    circumference = np.linalg.norm(nxt - lc, axis=1).sum()
    # q on the 95% surface, integrated in poloidal arc length.
    qline = polys[-2]
    dl = np.linalg.norm(np.roll(qline, -1, axis=0) - qline, axis=1)
    F95 = np.sqrt(FVAC**2 + 2 * MU0 * o["cf"] * span * 0.05 ** (1 + s.alpha) / (1 + s.alpha))
    q95 = (
        F95
        * np.sum(0.5 * (dl + np.roll(dl, 1)) / (qline[:, 0] * np.linalg.norm(grad(qline), axis=1)))
        / (2 * np.pi)
    )
    # JxB = grad p; samples in kN/m³ for the vector overlay.
    samples = polys[6, ::16]
    pinch = grad(samples) * o["cp"] * (1 - LEVELS[6]) ** s.alpha / 1000
    residual = np.max(np.abs((sp.ev(*v.T) - o["edge"]) / span - np.repeat(1 - LEVELS, SAMPLES)))
    return dict(
        major=major,
        a=a,
        k=kappa,
        delta=delta,
        axis=axis,
        q95=q95,
        area=area,
        vol=vol,
        perimeter=circumference,
        psi=span,
        paths=polys,
        xp=np.array(xps),
        legs=np.array(legs),
        pinch=pinch,
        wallerr=distance(points(lc), WALL).max(),
        contourerr=residual,
    )


def forces(g, o):
    """Axisymmetric major-radius generalised force and vertical force in kN.
    Azimuthal symmetry cancels the Cartesian horizontal resultant.
    """
    if not hasattr(g, "pf_grad"):
        dz, dr = np.gradient(g.pf14, g.h, axis=(1, 2), edge_order=2)
        g.pf_grad = np.stack([dr, dz]).reshape(28, -1)
    j = o["j"]
    # Each PF coil acts on toroidal current alone: integral Jphi grad(psi_k)/R dV.
    fp = (g.pf_grad @ j.ravel()).reshape(2, 14).T * (2 * np.pi * g.area / 1000) * o["pf"][WIRING, None]
    dz, dr = np.gradient(o["plasma"], g.h)
    v = np.stack([dr, dz])
    selfp = (v * j).sum(axis=(1, 2)) * (2 * np.pi * g.area / 1000)
    dz, dr = np.gradient(o["psi"], g.h)
    v = np.stack([dr, dz])
    pol = -(v * (o["cf"] * o["u"] ** o["s"].alpha / g.R**2) * g.dv).sum(axis=(1, 2)) / 1000
    press = -(v * (o["cp"] * o["u"] ** o["s"].alpha) * g.dv).sum(axis=(1, 2)) / 1000
    return dict(
        bycoil=fp, fpf=fp.sum(axis=0), fhoop=selfp, ftor=pol, fpress=press, fint=selfp + pol + press
    )


def derive(g, o, hist):
    m = surfaces(g, o)
    s = o["s"]
    ratio, norm = density_geometry(g, o)
    den = hist["n"] / m["vol"]
    # Quasineutral deuterium. A chosen Ti/Te partitions thermal pressure.
    ti_over_te = 0.63 + 0.24 * hist["nbi"] / 2
    te = o["p0"] * norm / (1.602176634e3 * den * (1 + ti_over_te))
    pmean = (2 / 3) * s.w / m["vol"]
    bp = 2 * MU0 * pmean / (MU0 * s.ip / m["perimeter"]) ** 2
    bt = 2 * MU0 * pmean / BT**2 * 100
    ngw = (s.ip / 1e6) / (np.pi * m["a"] ** 2) * 10
    j0 = o["j"].max() * 1e-6
    return {
        **hist,
        **m,
        **forces(g, o),
        "te": te,
        "ti": te * ti_over_te,
        "nl": den * ratio,
        "ne": den,
        "n0": den / norm,
        "jcoef": [o["cp"] * 1e-6, o["cf"] * 1e-6],
        "p0": o["p0"] * 0.001,
        "bp": bp,
        "bt": bt,
        "ngw": ngw,
        "fgw": ratio * den / ngw,
        "j0": j0,
        "pf": o["pf"][WIRING],
        "phi": o["edge"] * 2 * np.pi,
        "alpha": s.alpha,
        "res": o["res"],
        "iterations": o["niter"],
    }
