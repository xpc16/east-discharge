"""Extract a small numeric reference from publicly released equilibrium inputs."""

import json
from pathlib import Path

import numpy as np

root = Path(__file__).resolve().parents[1]
directory = root / ".work/PF/results/paper_betan/freegsnke_whole_shot/156715/pcs/_slices"
ref = []
for path in sorted(directory.glob("*.npz")):
    with np.load(path, allow_pickle=False) as f:
        assert int(f["shot"]) == 156715
        ref.append(
            dict(
                t=round(float(f["t_efit"]), 6),
                ip=round(float(f["Ip_A"]) * 1e-3, 5),
                bt=round(float(f["bcentr"]), 5),
                bp=round(float(f["betap"]), 5),
                axis=np.round([f["rmaxis"], f["zmaxis"]], 6).tolist(),
                pf=(f["pcpf12"].astype(float) * 1e-3).round(6).tolist(),
                rz=np.array([f["r8"], f["z8"]]).T.round(6).tolist(),
            )
        )
assert len(ref) == 45
(root / "data/reference.json").write_text(json.dumps(ref, indent=1))
print("Reference slices", len(ref), ref[0]["t"], ref[-1]["t"])
