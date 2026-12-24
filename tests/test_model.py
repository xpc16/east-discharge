"""Recompute physical invariants as well as checking the files distributed to the browser."""

import base64
import csv
import json
import unittest

import numpy as np
from shapely import Point

from model.diagnostics import WALL, derive
from model.equilibrium import Grid
from model.machine import MU0, REF, ROOT, pf_green
from model.scenario import CASES, NULL, request


def js_data(key):
    raw = (ROOT / "web" / (key + ".js")).read_text()
    return json.loads(raw.partition("=")[2].strip().rstrip(";"))


class Physics(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.grid = Grid()
        cls.cases = {c: js_data(c) for c in CASES}
        cls.hits = {c: next(f for f in d["frames"] if f["t"] == 5.109) for c, d in cls.cases.items()}

    def test_open_boundary(self):
        g = self.grid
        j = np.exp(-((g.R - 1.84) ** 2 + g.Z**2) / 0.16**2) * 1e6
        j[~g.core] = 0
        u = g.plasma(j)
        self.assertLess(np.max(np.abs(u - u[::-1])), 2e-11)
        # Interior equation tested independently of the inverse control projection.
        l = (u[1:-1, 2:] + u[1:-1, :-2] + u[:-2, 1:-1] + u[2:, 1:-1] - 4 * u[1:-1, 1:-1]) / (g.h * g.h)
        l -= (u[1:-1, 2:] - u[1:-1, :-2]) / (2 * g.h * g.r[1:-1])
        self.assertLess(np.max(np.abs(l + MU0 * g.r[1:-1] * j[1:-1, 1:-1])), 1e-9)

    def test_j_and_pressure_constraints(self):
        g = self.grid
        for name, hit in self.hits.items():
            s = request(5.109, name, hit["w"])
            o = g.solve(s, tol=1e-6)
            self.assertLess(o["res"], 1e-6)
            p = o["p0"] * o["u"] ** (1 + s.alpha)
            self.assertAlmostEqual(o["j"].sum() * g.area, s.ip, places=4)
            self.assertAlmostEqual(1.5 * np.sum(g.dv * p), s.w, places=5)
            self.assertTrue(np.all(o["j"] > -0.2))
            d = derive(g, o, hit)
            self.assertLess(np.abs(d["fpf"] + d["fint"]).max(), 0.01)
            self.assertLess(d["wallerr"], 1e-4)
            self.assertLess(abs(d["q95"] - hit["q95"]), 0.0001)
            self.assertLess(abs(d["te"] - hit["te"]), 0.001)
            self.assertLess(abs(o["edge"] * 2 * np.pi - s.phi), 1e-7)
            # X points are saddles (both derivatives vanish, negative Hessian determinant).
            for x in d["xp"]:
                from scipy.interpolate import RectBivariateSpline

                sp = RectBivariateSpline(g.r, g.z, o["psi"].T)
                b = np.hypot(sp.ev(*x, dx=1), sp.ev(*x, dy=1)) / x[0]
                self.assertLess(b, 1e-4)
                self.assertLess(sp.ev(*x, dx=2) * sp.ev(*x, dy=2) - sp.ev(*x, dx=1, dy=1) ** 2, 0.0)
                self.assertLess(abs(sp.ev(*x) - o["edge"]), 1e-7)

    def test_topology_and_mirror_symmetry(self):
        lo, up, dn, lim = [self.hits[k] for k in CASES]
        self.assertLess(lo["xp"][0][1], 0.0)
        self.assertGreater(up["xp"][0][1], 0.0)
        self.assertLess(abs(lo["axis"][1] + up["axis"][1]), 0.0001)
        self.assertLess(abs(dn["axis"][1]), 1e-5)
        self.assertEqual(len(dn["xp"]), 2)
        self.assertEqual(len(lim["xp"]), 0)
        self.assertAlmostEqual(lim["major"] - lim["a"], 1.361, places=4)
        for d in self.hits.values():
            self.assertEqual(len(d["legs"]), 2 * len(d["xp"]))
            for leg in d["legs"]:
                self.assertLess(Point(leg[-1]).distance(WALL.boundary), 1e-6)

    def test_physics_magnitudes(self):
        r = self.hits["lsn"]
        self.assertTrue(3 < r["nl"] < 5 and 2 < r["te"] < 5)
        self.assertTrue(130 < r["w"] < 220 and 4.5 < r["q95"] < 7.0)
        self.assertLess(np.linalg.norm(np.array(r["axis"]) - REF[20]["axis"]), 0.01)
        self.assertLess(abs(REF[20]["bp"] - r["bp"]), 0.05)
        self.assertEqual(r["ip"], REF[20]["ip"])
        self.assertLess(js_data("machine")["vac"]["max"], 2.0)
        self.assertAlmostEqual(float(pf_green(1.6, 0.0) @ NULL) * 2 * np.pi, 4.366, places=3)

    def test_serialization(self):
        for case, data in self.cases.items():
            seq = data["frames"]
            times = np.array([d["t"] for d in seq])
            self.assertTrue(np.all(np.diff(times) > 0))
            currents = np.stack([f["pf"] for f in seq])
            self.assertLess(abs(currents).max(), 14.5)
            self.assertLess(abs(np.diff(currents, axis=0) / np.diff(times)[:, None]).max(), 20)
            self.assertTrue(np.all(currents[:, 6:8] == currents[:, 8:10]))
            for f in seq:
                if not f["gs"]:
                    self.assertNotIn("paths", f)
                    continue
                paths = np.frombuffer(base64.b64decode(f["paths"]), dtype="<u2").reshape(
                    12, 128, 2
                ) / 20000 - [0, 1.4]
                areas = (
                    np.sum(
                        paths[:, :, 0]
                        * (np.roll(paths[:, :, 1], -1, axis=1) - np.roll(paths[:, :, 1], 1, axis=1)),
                        axis=1,
                    )
                    * 0.5
                )
                self.assertTrue(np.all(np.diff(areas) > 0))
                self.assertAlmostEqual(areas[-1], f["area"], places=3)
                self.assertLess(abs(np.array(f["bycoil"]).sum(axis=0) - f["fpf"]).max(), 1e-5)
            # CQ removes stored current, but superconducting leads do not switch off on a ms scale.
            ref = next(f for f in seq if f["t"] == 7.5)
            for d in data["disruption"]:
                self.assertFalse(d["gs"])
                self.assertEqual(d["pf"], ref["pf"])
                self.assertNotIn("q95", d)
            dq = data["disruption"]
            self.assertLess(next(f for f in dq if f["t"] == 7.5007)["w"] / ref["w"], 0.01)
            self.assertEqual(next(f for f in dq if f["t"] == 7.5097)["ip"], 0)
            self.assertEqual(seq[0]["ip"], seq[-1]["ip"])
            with (ROOT / "data" / (case + ".csv")).open() as file:
                self.assertEqual(len(list(csv.DictReader(file))), len(seq))


if __name__ == "__main__":
    unittest.main()
