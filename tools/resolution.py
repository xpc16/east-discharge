"""Re-solve the same inputs on a finer grid and compare derived observables."""

import csv
import json

import numpy as np

from model.build import small
from model.diagnostics import derive
from model.equilibrium import Grid
from model.machine import ROOT
from model.scenario import request


def main():
    grids = [Grid(0.0125), Grid(0.00625)]
    comparisons = []
    for case, t in [
        ("lsn", 0.08),
        ("lsn", 0.53),
        ("lsn", 1.30),
        ("lsn", 5.109),
        ("dn", 5.109),
        ("lim", 5.109),
        ("usn", 5.109),
        ("lsn", 10.82),
        ("lsn", 11.92),
    ]:
        with (ROOT / "data" / (case + ".csv")).open() as f:
            row = next(r for r in csv.DictReader(f) if float(r["t"]) == t)
        h = {k: float(row[k]) for k in ["ip", "w", "nbi", "ne", "vol"]}
        h["n"] = h["ne"] * h["vol"]
        req = request(t, case, h["w"])
        a, b = [derive(g, g.solve(req, tol=5e-7), h) for g in grids]
        part = dict(
            case=case,
            t=t,
            axis_mm=np.linalg.norm(a["axis"] - b["axis"]) * 1e3,
            PF_max_delta_A=np.max(np.abs(a["pf"] - b["pf"])) * 1e3,
            volume_rel=abs(a["vol"] / b["vol"] - 1),
            q95_rel=abs(a["q95"] / b["q95"] - 1),
            force_rel=abs(a["fpf"][0] / b["fpf"][0] - 1),
            te_rel=abs(a["te"] / b["te"] - 1),
        )
        comparisons.append(part)
        print(small(part))
    (ROOT / "data" / "resolution.json").write_text(json.dumps(small(comparisons), indent=2))


if __name__ == "__main__":
    main()
