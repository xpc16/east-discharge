"""Axisymmetric field of the EAST windings. R,Z in m, PF leads in kA."""

import json
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from scipy.special import ellipe, ellipk

ROOT = Path(__file__).resolve().parents[1]
MU0 = 4e-7 * np.pi
BT = 2.425
R0 = 1.85
FVAC = BT * R0  # Magnitude, T m
REF = json.loads((ROOT / "data/reference.json").read_text())
WALL = ET.parse(ROOT / "data/wall.xml")


def wall_points(tag):
    node = WALL.find(".//" + tag)
    return np.array(
        [[float(x) for x in node.findtext(k).split(",") if x.strip()] for k in ["r", "z"]]
    ).T


LIMITER = wall_points("limiter/unit/outline")
INNER, OUTER = wall_points("outline_inner"), wall_points("outline_outer")
COILS = []
for el in ET.parse(ROOT / "data/pf_active.xml").findall("coil"):
    geom = el.find("element/geometry/rectangle")
    COILS.append(
        dict(
            name=el.findtext("name").strip(),
            **{k: float(geom.findtext(k)) for k in ["r", "z", "width", "height"]},
            turns=int(el.findtext("element/turns_with_sign")),
        )
    )
# PF7 + PF9 and PF8 + PF10 are wired in series. IC coils idle in this ideal axisymmetric model.
WIRING = np.array([0, 1, 2, 3, 4, 5, 6, 7, 6, 7, 8, 9, 10, 11])


def flux(r, z, rc, zc):
    """Green function psi = R A_phi = flux/(2pi), Wb/rad per ampere in one ring."""
    m = np.minimum(4 * r * rc / ((r + rc) ** 2 + (z - zc) ** 2), 1 - 1e-14)
    return (MU0 / (2 * np.pi)) * np.sqrt(r * rc / m) * ((2 - m) * ellipk(m) - 2 * ellipe(m))


def filaments(c, n=4):
    # Gaussian quadrature over each winding cross section.
    x, w = np.polynomial.legendre.leggauss(n)
    for xi, wi in zip(x, w):
        for xj, wj in zip(x, w):
            yield c["r"] + xi * c["width"] / 2, c["z"] + xj * c["height"] / 2, wi * wj * c["turns"] / 4


def pf_green(r, z, combine=True, order=4):
    g = np.zeros((12 if combine else 14,) + np.broadcast(r, z).shape)
    for i, c in enumerate(COILS[:14]):
        for rc, zc, nt in filaments(c, order):
            g[WIRING[i] if combine else i] += 1000 * nt * flux(r, z, rc, zc)
    return g


def null_currents():
    """Minimum-stray-field prebias around the inboard ignition region."""
    r, z = np.meshgrid(np.linspace(1.43, 2.12, 12), np.linspace(-0.36, 0.36, 12))
    h = 1e-4
    br = -(pf_green(r, z + h) - pf_green(r, z - h)) / (2 * h * r)
    bz = (pf_green(r + h, z) - pf_green(r - h, z)) / (2 * h * r)
    a = np.hstack([br.reshape(12, -1), bz.reshape(12, -1)]).T
    prior = np.repeat([10.8, 10.6, 11.8, 3.0, 1.0, 0.15], 2)
    # Minimise rms Bp regularised toward a plausible initial magnetisation state.
    wt = 2.0e-4
    return np.linalg.solve(a.T @ a + wt**2 * np.eye(12), wt**2 * prior)


if __name__ == "__main__":
    c = null_currents()
    print(c)
    print("flux", 2 * np.pi * pf_green(1.6, 0.0) @ c)
    r, z = np.meshgrid(np.linspace(1.43, 2.12, 70), np.linspace(-0.36, 0.36, 71))
    v = np.einsum("i,ijk->jk", c, pf_green(r, z))
    b = np.hypot(*np.gradient(v, z[:, 0], r[0])) / r
    print("mT", 1e3 * b.min(), 1e3 * b.max(), 1e3 * np.sqrt((b * b).mean()))
