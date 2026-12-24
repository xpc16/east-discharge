// Check geometry independently of the ray/segment solver in the player.
import assert from "node:assert/strict";
globalThis.window = {};
for (const file of ["machine", "lsn", "usn", "dn", "lim", "player"]) {
  await import("../web/" + file + ".js");
}
const sim = window.Sim;
const { coils, state, E } = sim;
assert.equal(state.force, true);
assert.equal(coils.length, 14);
assert.equal(new Set(coils.map(c => c.color)).size, 3);
for (const [i, coil] of coils.entries()) {
  assert.match(coil.color, /^#[0-9a-f]{6}$/);
  assert.equal(coil.color, sim.coilGroups[coil.group].color);
  assert.equal(coil.name, "PF" + (i + 1));
  assert.equal(coil.group, i < 6 ? "cs" : i < 10 ? "df" : "outer");
  assert.equal(Math.sign(coil.z), i % 2 ? -1 : 1);
  if (i >= 6 && i <= 9) {
    assert.equal(coils[coil.partner].partner, i);
    assert.equal(Math.sign(coils[coil.partner].z), Math.sign(coil.z));
  } else assert.equal(coil.partner, -1);
}
assert.equal(coils[6].partner, 8);
assert.equal(coils[7].partner, 9);

function boundaryDistance([r, z], paths) {
  let least = Infinity;
  for (let i = paths.length - 2 * E.samples; i < paths.length; i += 2) {
    const j = i + 2 === paths.length ? i + 2 - 2 * E.samples : i + 2;
    const dr = paths[j] - paths[i], dz = paths[j + 1] - paths[i + 1];
    const x = r - paths[i], y = z - paths[i + 1];
    const t = Math.max(0, Math.min(1, (x * dr + y * dz) / (dr * dr + dz * dz || 1)));
    least = Math.min(least, (x - t * dr) ** 2 + (y - t * dz) ** 2);
  }
  return Math.sqrt(least);
}
let equilibria = 0, interpolated = 0, vectors = 0, worst = 0, maxSumError = 0;
let opacities = 0, zeroCrossings = 0;
for (const id of Object.keys(sim.labels)) {
  state.config = id;
  for (const end of ["normal", "disrupt"]) {
    state.end = end;
    sim.prepare();
    const frames = sim.stream();
    const peaks = coils.map((_, i) => Math.max(...frames.map(f => Math.abs(f.pf[i]))));
    const maxima = coils.map(() => 0);
    for (let n = 0; n < frames.length; n++) {
      const ts = [frames[n].t];
      if (n + 1 < frames.length) {
        const a = frames[n], b = frames[n + 1];
        ts.push((a.t + b.t) / 2);
        for (let i = 0; i < coils.length; i++) {
          if (a.pf[i] * b.pf[i] >= 0) continue;
          const t = a.t + (b.t - a.t) * a.pf[i] / (a.pf[i] - b.pf[i]);
          assert.ok(sim.sample(t).pfOpacity[i] < 1e-10, "fill at current reversal");
          zeroCrossings++;
        }
      }
      for (const t of ts) {
        const f = sim.sample(t);
        assert.deepEqual(f.pfPeaks, peaks);
        for (let i = 0; i < coils.length; i++) {
          const expected = peaks[i] ? Math.abs(f.pf[i]) / peaks[i] : 0;
          assert.ok(Math.abs(f.pfOpacity[i] - expected) < 1e-12);
          maxima[i] = Math.max(maxima[i], f.pfOpacity[i]);
          opacities++;
        }
        state.force = false;
        const stage = sim.copy(f);
        state.force = true;
        assert.deepEqual(sim.copy(f), stage);
        assert.equal(stage.title, sim.stage(t).label);
        assert.equal(stage.detail.includes("径向力平衡"), sim.stage(t).i === 6);
        assert.equal(sim.forceGain(f, false), 1);
        const gain = sim.forceGain(f, true);
        const arrows = sim.forceVectors(f), zoomed = sim.forceVectors(f, gain);
        if (!f.gs) {
          assert.equal(gain, 1);
          assert.equal(arrows.length, 0);
          assert.equal(zoomed.length, 0);
          continue;
        }
        assert.equal(arrows.length, 14);
        assert.equal(zoomed.length, arrows.length);
        const peak = Math.max(...arrows.map(v => v.magnitude));
        assert.equal(gain, Math.max(1, Math.min(24, 110 / peak)));
        assert.equal(f.pf[6], f.pf[8]);
        assert.equal(f.pf[7], f.pf[9]);
        if (end === "normal" && t === frames[n].t) equilibria++;
        if (t !== frames[n].t) interpolated++;
        const sum = [0, 0];
        for (const [i, arrow] of arrows.entries()) {
          const { from, to, fr, fz, magnitude } = arrow;
          const [r0, z0] = f.axis;
          const [r, z] = from;
          const coil = coils[i];
          assert.equal(i, arrow.i);
          const s = (r - r0) / (coil.r - r0);
          assert.ok(s > 0 && s < 1);
          assert.ok(Math.abs(z - z0 - s * (coil.z - z0)) < 1e-10);
          const error = boundaryDistance(from, f.paths);
          worst = Math.max(worst, error);
          assert.ok(error < 1e-9);
          assert.equal(fr, f.bycoil[i][0]);
          assert.equal(fz, f.bycoil[i][1]);
          assert.ok(Math.abs(Math.hypot(fr, fz) - magnitude) < 1e-8);
          for (const j of [0, 1]) {
            assert.ok(Math.abs(to[j] - from[j] - f.bycoil[i][j] * sim.forceScale) < 1e-12);
            assert.equal(zoomed[i].from[j], from[j]);
            assert.ok(Math.abs(zoomed[i].to[j] - from[j] - gain * (to[j] - from[j])) < 1e-12);
            sum[j] += f.bycoil[i][j];
          }
          vectors++;
        }
        for (const j of [0, 1]) {
          maxSumError = Math.max(maxSumError, Math.abs(sum[j] - f.fpf[j]));
          assert.ok(Math.abs(sum[j] - f.fpf[j]) < 1e-4);
        }
      }
    }
    assert.deepEqual(maxima, peaks.map(peak => peak ? 1 : 0));
  }
}
assert.equal(equilibria, 4 * 348);
assert.ok(zeroCrossings > 0);
console.log({ opacities, zeroCrossings });
console.log({ equilibria, interpolated, vectors, maxBoundaryDistance_m: worst, maxSumError_kN: maxSumError });
