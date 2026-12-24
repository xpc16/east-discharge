// Compare every public frame with its offline counterpart after JS decoding.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

if (!process.argv[2]) throw Error("Usage: node tests/check_site.mjs <staged-directory>");
const staged = pathToFileURL(resolve(process.argv[2], "web") + "/");
globalThis.window = {};
await import(new URL("machine.js", staged));
await import(new URL("lsn.js", staged));
await import(new URL("player.js", staged));
const sim = window.Sim;
let coordinates = 0;
for (const id of Object.keys(sim.labels)) {
  if (id !== "lsn") {
    await import(new URL(id + ".js", staged));
    assert.ok(sim.register(id));
  }
  const raw = await readFile(new URL("../web/" + id + ".js", import.meta.url), "utf8");
  const original = JSON.parse(raw.trim().slice(raw.indexOf("=") + 1, -1));
  for (const branch of ["frames", "disruption"]) {
    const expected = original[branch];
    const actual = sim.data[id][branch];
    assert.equal(actual.length, expected.length);
    for (const [i, frame] of expected.entries()) {
      if (frame.paths) coordinates += sim.decode(frame).length;
      assert.deepStrictEqual(actual[i], frame, id + "/" + branch + " frame " + i);
    }
  }
  console.log(id, original.frames.length, "normal +", original.disruption.length, "disruption frames match");
}
assert.ok(coordinates > 0);
console.log(coordinates, "Float32 coordinates match exactly");
