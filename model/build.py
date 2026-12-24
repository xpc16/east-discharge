"""Build self-contained web data. Run from repository root with python -m model.build."""

import base64
import csv
import json
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from shapely import LineString, Point

from .diagnostics import LEVELS, SAMPLES, density_geometry, derive, surfaces
from .equilibrium import Grid
from .machine import (
    BT,
    COILS,
    INNER,
    LIMITER,
    OUTER,
    R0,
    REF,
    ROOT,
    WIRING,
)
from .scenario import (
    CASES,
    NULL,
    PHI0,
    T_D,
    T_FIRST,
    T_LAST,
    T_OFF,
    VBD,
    endbias,
    history,
    phi_curve,
    ramp,
    request,
)

# Exact knots at actuator changes, reference times, topology transitions and quench.
TIMES = np.unique(
    np.round(
        np.r_[
            np.arange(0.08, 0.65, 0.025),
            np.arange(0.66, 1.8, 0.02),
            np.arange(1.8, 2.2, 0.05),
            np.arange(2.2, 2.94, 0.025),
            np.arange(3.0, 8.3, 0.125),
            np.arange(8.33, 9.99, 0.045),
            np.arange(10, 11.94, 0.02),
            [q["t"] for q in REF],
            1.30,
            2.31,
            2.56,
            4.6,
            5.42,
            T_D,
            8.68,
            9.6,
            9.84,
            9.92,
            10.82,
            11.22,
            T_LAST,
        ],
        6,
    )
)
TIMES = TIMES[(TIMES >= T_FIRST) & (TIMES <= T_LAST)]
WEB = ROOT / "web"
DATA = ROOT / "data"


def encode(paths):
    # Fixed-point with 50 micrometre resolution, little-endian uint16.
    x = np.round((paths + [0, 1.4]) * 20000)
    assert x.min() >= 0 and x.max() < 65536
    return base64.b64encode(x.astype("<u2").tobytes()).decode("ascii")


def small(x):
    if isinstance(x, dict):
        return {k: small(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [small(v) for v in x]
    if isinstance(x, np.ndarray):
        return small(x.tolist())
    if isinstance(x, (float, np.floating)):
        return float("%.5g" % x) if abs(x) < 1e-5 else round(float(x), 7)
    if isinstance(x, np.integer):
        return int(x)
    return x


def write_js(path, key, obj):
    payload = json.dumps(small(obj), separators=(",", ":"), allow_nan=False, ensure_ascii=False)
    path.write_text("window." + key + "=" + payload + ";\n", encoding="utf-8")


def fit_geometry(g, case):
    # First pass supplies volume, minor radius and chord integrals to the balance model.
    # Exact LCFS geometry avoids grid-cell count noise in the feedback signal.
    hist = history(case)
    coarse = np.unique(np.r_[TIMES[::4], TIMES[-1], 5.109, T_D, 1.30, 10.82])
    y = []
    for t in coarse:
        o = g.solve(request(t, case, hist(t)["w"]))
        geo = surfaces(g, o)
        y.append([geo["vol"], geo["a"], geo["major"], density_geometry(g, o)[0]])
    return history(case, (coarse, *np.array(y).T))


def frame(g, case, t, hist):
    h = hist(t)
    s = request(t, case, h["w"])
    o = g.solve(s, tol=1.0e-8)
    m = derive(g, o, h)
    m.update(t=t, vl=-float(phi_curve.derivative()(t)), gs=1)
    m["betaN"] = m["bt"] * m["a"] * BT / (s.ip / 1e6)
    m["iperr"] = abs(g.area * o["j"].sum() / s.ip - 1)
    m["werr"] = abs(1.5 * (g.dv * o["p0"] * o["u"] ** (s.alpha + 1)).sum() / s.w - 1.0)
    m["forceerr"] = float(np.linalg.norm(m["fint"] + m["fpf"]) / np.linalg.norm(m["fpf"]))
    return m


def short_segments(arr, hist):
    # Before a closed equilibrium is established and after deconfinement the model
    # uses transient scalars only. No extrapolation of q, magnetic axis or forces.
    out = []
    for t in [
        -0.2,
        -0.1,
        -0.03,
        -0.005,
        0,
        0.005,
        0.01,
        0.015,
        0.02,
        0.025,
        0.03,
        0.04,
        0.05,
        0.06,
        0.07,
        0.075,
    ]:
        h = hist(t)
        if t <= 0.025:
            phi = PHI0 - max(0, t) * VBD
            pf = NULL[WIRING] * (phi / PHI0)
            vl = VBD if t >= 0 else 0
        else:
            u = (t - 0.025) / (0.08 - 0.025)
            pf = NULL[WIRING] * (1 - 0.025 * VBD / PHI0) * (1 - u) + arr[0]["pf"] * u
            phi = (PHI0 - 0.025 * VBD) * (1 - u) + arr[0]["phi"] * u
            vl = (PHI0 - 0.025 * VBD - arr[0]["phi"]) / 0.055
        f = (h["ip"] / arr[0]["ip"]) ** 0.84
        out.append(
            dict(
                h,
                t=t,
                pf=pf,
                phi=phi,
                vl=vl,
                gs=0,
                te=arr[0]["te"] * f,
                ti=arr[0]["ti"] * f,
                vol=0 if t <= 0.015 else h["vol"],
            )
        )
    out.extend(arr)
    for t in [11.94, 11.96, 11.98, 12.0, 12.02, 12.035, 12.05, 12.12, 12.30]:
        u = min(1.0, (t - T_LAST) / (T_OFF - T_LAST))
        h = hist(t)
        f = (h["ip"] / arr[-1]["ip"]) ** 0.8
        if t >= T_OFF:
            for key in ["n", "ne", "nl", "fuel", "pin", "ohm", "w", "vol", "tau", "ip"]:
                h[key] = 0.0
        out.append(
            dict(
                h,
                t=t,
                pf=arr[-1]["pf"] * (1 - u) + endbias[WIRING] * u,
                gs=0,
                phi=float(phi_curve(min(t, T_OFF))),
                vl=-float(phi_curve.derivative()(t)) if t < T_OFF else 0.0,
                te=arr[-1]["te"] * f,
                ti=arr[-1]["ti"] * f,
            )
        )
    return out


def disruption(k):
    # The equilibrium assumption is deliberately dropped at the thermal quench.
    # 0.7 ms thermal collapse and linear 9 ms CQ, with superconducting PF held.
    out = []
    for ms in [
        0.05,
        0.10,
        0.16,
        0.22,
        0.30,
        0.40,
        0.50,
        0.60,
        0.70,
        0.9,
        1.3,
        1.7,
        2.5,
        3.0,
        4.0,
        5.0,
        6.0,
        7.0,
        8.0,
        9.0,
        9.7,
        11.0,
        14.0,
        20.0,
        35.0,
        60.0,
        100.0,
    ]:
        cool = np.exp(-ms / 0.123)
        ipfrac = np.clip(1 - (ms - 0.7) / 9.0, 0, 1)
        rho = np.exp(-max(ms - 0.7, 0) / 6.0) * (1 - ramp(ms, 7.0, 9.7))
        te = (0.0085 + (k["te"] - 0.0085) * cool) if ipfrac > 0 else 0.0
        ti = (0.0085 + (k["ti"] - 0.0085) * cool) if ipfrac > 0 else 0.0
        w = k["w"] * rho * (te + ti) / (k["te"] + k["ti"])
        out.append(
            dict(
                t=T_D + ms * 0.001,
                ip=k["ip"] * ipfrac,
                n=k["n"] * rho,
                nl=k["nl"] * rho,
                ne=k["ne"] * rho,
                te=te,
                ti=ti,
                w=w,
                aux=0.0,
                pin=0.0,
                fuel=0.0,
                lh=0.0,
                ec=0.0,
                nbi=0.0,
                pf=k["pf"],
                gs=0,
                dis=1,
            )
        )
    return out


def validate(case, arr, full):
    pf = np.stack([d["pf"] for d in full])
    slew = np.abs(np.diff(pf, axis=0) / np.diff([d["t"] for d in full])[:, None])
    r = {
        "case": case,
        "slices": len(arr),
        "maxPF_kA": np.max(np.abs(pf)),
        "maxRate_kAs": slew.max(),
        "atRate_s": full[np.argmax(slew.max(axis=1))]["t"],
    }
    for k in ["res", "iperr", "werr", "forceerr", "wallerr", "contourerr", "iterations"]:
        r[k] = max(d[k] for d in arr)
    target = next(d for d in arr if d["t"] == 5.109)
    r["flat"] = {
        k: target[k]
        for k in [
            "ip",
            "nl",
            "te",
            "ti",
            "w",
            "q95",
            "betaN",
            "bp",
            "a",
            "k",
            "delta",
            "axis",
            "xp",
            "fpf",
            "fint",
            "legs",
        ]
        if k != "legs"
    }
    r["flat"]["strikes"] = [v[-1] for v in target["legs"]]
    if case == "lsn":
        # This comparison is a consistency check: the data also inform our targets.
        comparisons = []
        for row in REF:
            hit = next(d for d in arr if d["t"] == row["t"])
            d_axis = np.linalg.norm(row["axis"] - hit["axis"])
            curve = LineString(np.vstack([hit["paths"][-1], hit["paths"][-1, 0]]))
            d_shape = np.array([Point(x).distance(curve) for x in row["rz"]])
            d_pf = np.array(row["pf"]) - np.delete(hit["pf"], [8, 9])
            comparisons.append(
                dict(
                    t=row["t"],
                    axis_mm=d_axis * 1000,
                    boundary_mm=1000 * d_shape.mean(),
                    pf_rmse_kA=np.mean(d_pf**2) ** 0.5,
                    bp_sim=hit["bp"],
                    bp_ref=row["bp"],
                )
            )
        r["comparisons"] = comparisons
    assert r["res"] < 1.01e-8 and r["maxPF_kA"] < 14.5 and r["maxRate_kAs"] < 20, r
    assert r["wallerr"] < 0.0005 and r["forceerr"] < 0.002 and r["contourerr"] < 0.0002, r
    assert np.all(pf[:, 6:8] == pf[:, 8:10])
    return r


def csv_export(case, data):
    fields = [
        "t",
        "gs",
        "dis",
        "ip",
        "vl",
        "phi",
        "nl",
        "ne",
        "te",
        "ti",
        "w",
        "aux",
        "lh",
        "ec",
        "nbi",
        "pin",
        "fuel",
        "tau",
        "major",
        "a",
        "k",
        "delta",
        "area",
        "vol",
        "q95",
        "bp",
        "bt",
        "betaN",
        "fgw",
        "p0",
        "j0",
        "psi",
        "res",
    ]
    with (DATA / (case + ".csv")).open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(
            fields
            + ["Raxis", "Zaxis", "PF_Fr", "PF_Fz", "Fint_r", "Fint_z"]
            + ["PF" + str(k + 1) for k in range(14)]
            + ["IC1", "IC2", "TF_est"]
            + ["PF%d_F%s" % (k + 1, c) for k in range(14) for c in "rz"]
        )
        for m in data:
            writer.writerow(
                small(
                    [m.get(k, "") for k in fields]
                    + list(m.get("axis", ["", ""]))
                    + list(m.get("fpf", ["", ""]))
                    + list(m.get("fint", ["", ""]))
                    + list(m["pf"])
                    + [0, 0, 14.3 * BT / 3.5]
                    + list(m["bycoil"].ravel() if "bycoil" in m else [""] * 28)
                )
            )


def run(case):
    g = Grid()
    t0 = time.perf_counter()
    hist = fit_geometry(g, case)
    arr = []
    for t in TIMES:
        try:
            arr.append(frame(g, case, t, hist))
        except Exception as ex:
            raise ValueError(f"{case} t={t}") from ex
    full = short_segments(arr, hist)
    disrupted = disruption(next(d for d in arr if d["t"] == T_D))
    r = validate(case, arr, full)
    print(
        case,
        round(time.perf_counter() - t0, 2),
        "s",
        small({k: v for k, v in r.items() if k not in ["flat", "comparisons"]}),
        flush=True,
    )
    csv_export(case, full)
    csv_export(case + "-disruption", [d for d in full if d["t"] <= T_D] + disrupted)
    for m in arr:
        m["paths"] = encode(m["paths"])
        for key in ["forceerr", "iperr", "werr", "wallerr", "contourerr", "iterations"]:
            m.pop(key)
    write_js(WEB / (case + ".js"), case.upper(), dict(frames=full, disruption=disrupted))
    return r


def vacuum(g):
    """Poloidal stray field near ignition. Toroidal field is nonzero throughout."""
    p = (NULL @ g.pfm).reshape(g.R.shape)
    dz, dr = np.gradient(p, g.h)
    b = np.hypot(dz, dr) / g.R * 1e3
    region = (g.R >= 1.43) & (g.R <= 2.12) & (np.abs(g.Z) <= 0.36)
    import contourpy

    cg = contourpy.contour_generator(x=g.r, y=g.z, z=b)
    return dict(
        max=float(b[region].max()),
        rms=float(np.mean(b[region] ** 2) ** 0.5),
        contours=[
            dict(level=k, lines=[v.round(5) for v in cg.lines(k) if len(v) > 3])
            for k in [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20]
        ],
    )


def main():
    g = Grid()
    with ProcessPoolExecutor(max_workers=4) as pool:
        checks = list(pool.map(run, CASES))
    vac = vacuum(g)
    r = dict(
        bt=BT,
        r0=R0,
        tf=14.3 * BT / 3.5,
        levels=LEVELS,
        samples=SAMPLES,
        coils=COILS,
        wall=LIMITER,
        inner=INNER,
        outer=OUTER,
        first=T_FIRST,
        last=T_LAST,
        off=T_OFF,
        quench=T_D,
        vac=vac,
        report=checks,
        ref=REF,
    )
    write_js(WEB / "machine.js", "EAST", r)
    (DATA / "validation.json").write_text(
        json.dumps(
            small(
                dict(
                    geometry="EAST",
                    grid=list(g.R.shape),
                    h=g.h,
                    maxStray_mT=vac["max"],
                    rmsStray_mT=vac["rms"],
                    cases=checks,
                )
            ),
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
