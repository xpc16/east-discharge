"""Free-boundary Grad–Shafranov inverse equilibrium in cylindrical R,Z.
Dirichlet data for the plasma self field come from the open-space Green
function. PF currents are re-fitted at every nonlinear iteration.
"""

from __future__ import annotations

from dataclasses import dataclass
from hashlib import sha256

import numpy as np
from scipy.fft import dst
from scipy.interpolate import CubicSpline
from scipy.linalg.lapack import dgtsv
from scipy.ndimage import label

from .machine import MU0, ROOT, WIRING, flux, pf_green


@dataclass
class Request:
    ip: float  # A
    w: float  # thermal energy, J
    prior: np.ndarray  # 12 PF currents, kA
    rin: float
    rout: float
    height: float  # extent of a limited plasma
    x: tuple = ()  # constrained X-points
    mix: float = 0.0
    alpha: float = 1.2
    extra: tuple = ()
    phi: float | None = None


class Grid:
    def __init__(self, h=0.0125):
        self.r = np.linspace(1.25, 2.45, round(1.2 / h) + 1)
        self.z = np.linspace(-1.25, 1.25, round(2.5 / h) + 1)
        self.R, self.Z = np.meshgrid(self.r, self.z)
        self.h = h
        self.area = h * h
        self.dv = 2 * np.pi * self.R * self.area
        self.core = (np.abs(self.Z) < 1.04) & (self.R > 1.325) & (self.R < 2.38)
        self.src = np.where(self.core.ravel())[0]
        self._setup_poisson()
        # Invalidate the field cache after geometry or quadrature edits.
        version = sha256()
        for path in ["data/pf_active.xml", "model/machine.py", "model/equilibrium.py"]:
            version.update((ROOT / path).read_bytes())
        cache = ROOT / ".work" / f"green-{version.hexdigest()[:12]}-{h:g}.npz"
        cache.parent.mkdir(exist_ok=True)
        if cache.exists():
            with np.load(cache) as d:
                self.pf14 = d["pf14"]
                self.bc = d["bc"]
        else:
            self.pf14 = pf_green(self.R, self.Z, combine=False)
            # Sample remote boundary, cubic reconstruction along each side.
            rb, zb = self.boundary.T
            rr, zz = self.R.ravel()[self.src], self.Z.ravel()[self.src]
            self.bc = np.array([flux(r, z, rr, zz) * self.area for r, z in zip(rb, zb)])
            np.savez(cache, pf14=self.pf14, bc=self.bc)
        self.pf = np.zeros((12,) + self.R.shape)
        np.add.at(self.pf, WIRING, self.pf14)
        self.pfm = self.pf.reshape(12, -1)

    def _setup_poisson(self):
        # Diagonalise the vertical part with a sine transform; one radial
        # tridiagonal system per mode, concatenated for a single LAPACK call.
        r, h = self.r[1:-1], self.h
        nz, nr = len(self.z) - 2, len(r)
        self.dl = 1 + h / (2 * r)
        self.du = 1 - h / (2 * r)
        self.diag = np.repeat(-4 + 2 * np.cos(np.arange(1, nz + 1) * np.pi / (nz + 1)), nr)
        self.sub = np.tile(np.r_[self.dl[1:], 0], nz)[:-1]
        self.sup = np.tile(np.r_[self.du[:-1], 0], nz)[:-1]
        rb, zb = np.linspace(1.25, 2.45, 33), np.linspace(-1.25, 1.25, 49)
        self.boundary = np.array(
            [(r, z) for z in (-1.25, 1.25) for r in rb] + [(r, z) for r in (1.25, 2.45) for z in zb]
        )
        self.ir = CubicSpline(rb, np.eye(len(rb)))(self.r)
        self.iz = CubicSpline(zb, np.eye(len(zb)))(self.z)

    def plasma(self, j):
        b = self.bc @ j.ravel()[self.src]
        p = np.empty_like(j)
        p[[0, -1], :] = b[:66].reshape(2, -1) @ self.ir.T
        p[:, [0, -1]] = self.iz @ b[66:].reshape(2, -1).T
        rhs = -MU0 * self.area * self.r[1:-1] * j[1:-1, 1:-1]
        rhs[0] -= p[0, 1:-1]
        rhs[-1] -= p[-1, 1:-1]
        rhs[:, 0] -= self.dl[0] * p[1:-1, 0]
        rhs[:, -1] -= self.du[-1] * p[1:-1, -1]
        modes = dst(rhs, axis=0, type=1)
        *_, sol, info = dgtsv(self.sub, self.diag, self.sup, modes.ravel(), overwrite_b=True)
        assert info == 0
        p[1:-1, 1:-1] = dst(sol.reshape(rhs.shape), axis=0, type=1) / (2 * (len(self.z) - 1))
        return p

    def stencil(self, r, z, dr=0, dz=0):
        def weights(y, d):
            i = int(np.floor(y))
            x = y - i
            a = np.array([[-1, 3, -3, 1], [3, -6, 3, 0], [-2, -3, 6, -1], [0, 6, 0, 0]]) / 6
            b = [x**3, x * x, x, 1] if not d else [3 * x * x, 2 * x, 1, 0]
            return np.arange(i - 1, i + 3), np.dot(b, a) / self.h**d

        ix, wx = weights((r - self.r[0]) / self.h, dr)
        iz, wz = weights((z - self.z[0]) / self.h, dz)
        return ((iz[:, None] * len(self.r) + ix).ravel(), np.outer(wz, wx).ravel())

    def inverse(self, s):
        """Min-norm correction to the reference PF waveform.
        Hard constraints at Rin/Rout. During shaping, relax the limited height
        and engage the divertor null and isoflux equations continuously."""
        eq = []
        a = (s.rin, 0.0)
        eq.append(((s.rout, 0.0), a, 0.0, 0.0))
        if s.phi is not None:
            eq.append((a, None, 0.0, s.phi / (2 * np.pi)))
        if len(s.x) == 1 and s.mix > 0:
            # Vertical tangency of the inboard LCFS to the high field side limiter.
            slack = (s.rin - 1.361) / 0.018
            eq.append(((s.rin, 0.0, 0, 1), None, 0.004 * slack**1.1, 0.0))
        if s.mix < 1:
            # Soft height target, weak enough to let an asymmetric shift develop.
            for sign in (-1, 1):
                eq.append(
                    (
                        ((s.rin + s.rout) * 0.5 - 0.12 * (s.rout - s.rin), s.height * sign),
                        a,
                        0.0004 * s.mix / (1 - s.mix + 1e-8),
                        0.0,
                    )
                )
        for r, z in s.x:
            if s.mix <= 0:
                continue
            eps = 0.0015 * (1 - s.mix) / s.mix
            dx = -0.26 * MU0 * s.ip * 1.85 / (2 * np.pi) * (1 - s.mix) ** 1.5
            eq.extend(
                [
                    ((r, z), a, eps, dx),
                    ((r, z, 1, 0), None, eps * 3, 0.0),
                    ((r, z, 0, 1), None, eps * 3, 0.0),
                ]
            )
        for pos, eps in s.extra:
            eq.append((pos, a, eps, 0.0))
        rows = np.zeros((len(eq), self.R.size))
        for k, (pt, base, _, __) in enumerate(eq):
            idx, w = self.stencil(*pt)
            rows[k, idx] += w
            if base:
                idx, w = self.stencil(*base)
                rows[k, idx] -= w
        # Compress the matrix since only the local interpolation stencils enter.
        ids = np.where((rows != 0).any(axis=0))[0]
        rows = rows[:, ids]
        A = rows @ self.pfm[:, ids].T
        eps = np.array([e[2] for e in eq])
        K = A.T @ np.linalg.pinv(A @ A.T + np.diag(eps**2), rcond=1e-12)
        return ids, K @ rows, (np.eye(12) - K @ A) @ s.prior + K @ np.array([e[3] for e in eq])

    def initial(self, s):
        a = 0.5 * (s.rout - s.rin)
        z = self.Z / s.height
        y = (self.R - s.rin - a) / a + 0.22 * z * z
        j = np.clip(1 - y * y - z * z, 0, 1) ** s.alpha
        return j * (s.ip / (self.area * j.sum()))

    def solve(self, s, seed=None, tol=1.0e-5, maxiter=140):
        ids, project, prior = self.inverse(s)
        j = self.initial(s) if seed is None else seed * (s.ip / (seed.sum() * self.area))
        idx, w = self.stencil(s.rin, 0)
        ia = round((0.5 * (s.rin + s.rout) - self.r[0]) / self.h)
        iz = len(self.z) // 2
        # Exclude the private-flux regions past an established X-point.
        valid = self.core.copy()
        if s.mix > 0.43:
            for rx, zx in s.x:
                valid &= self.Z * np.sign(zx) < abs(zx)
        damping = 0.62
        last = 1.0
        history = []
        for step in range(maxiter):
            p = self.plasma(j)
            pf = prior - project @ p.ravel()[ids]
            psi = p + (pf @ self.pfm).reshape(j.shape)
            edge = psi.ravel()[idx] @ w
            mask, _ = label((psi > edge) & valid)
            inside = mask == mask[iz, ia]
            if mask[iz, ia] == 0:
                raise ArithmeticError("no magnetic axis inside requested limits")
            span = psi[inside].max() - edge
            u = np.where(inside, (psi - edge) / span, 0.0)
            shape = u**s.alpha
            # Determine p' and FF' from the integrated pressure and current.
            p0 = (2 / 3) * s.w / (self.dv * u * shape).sum()
            cp = (1 + s.alpha) * p0 / span
            cf = (s.ip / self.area - (cp * self.R * shape).sum()) / (shape / self.R).sum()
            rhs = (cp * self.R + cf / self.R) * shape
            res = np.abs(j - rhs).sum() * self.area / s.ip
            if res < tol:
                break
            if res > last * 1.2 and step > 4:
                damping = max(0.22, damping * 0.75)
            last = res
            # Anderson mixing of Picard iterates; small constrained least squares.
            history.append((rhs - j, rhs))
            if len(history) > 5:
                history.pop(0)
            if step >= 2:
                D = np.stack([v[0].ravel() for v in history])
                G = D @ D.T
                try:
                    c = np.linalg.solve(G + 1e-10 * np.trace(G) * np.eye(len(G)), np.ones(len(G)))
                    c = c / c.sum()
                    if np.abs(c).max() < 12:
                        mix = sum(wi * v[1] for wi, v in zip(c, history))
                        # The chosen current profile has no return-current layer. Anderson
                        # extrapolation near the moving LCFS can otherwise leave tiny negative
                        # currents outside it. Project the iterate onto the admissible set.
                        j = np.maximum(0.16 * rhs + 0.84 * mix, 0.0)
                        j *= s.ip / (j.sum() * self.area)
                        continue
                except np.linalg.LinAlgError:
                    pass
            j += damping * (rhs - j)
        return dict(
            s=s,
            pf=pf,
            psi=psi,
            plasma=p,
            edge=edge,
            span=span,
            u=u,
            j=j,
            inside=inside,
            p0=p0,
            cp=cp,
            cf=cf,
            res=res,
            niter=step + 1,
            vol=self.dv[inside].sum(),
            area=inside.sum() * self.area,
        )
