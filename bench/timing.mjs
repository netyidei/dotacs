// Per-frame cost of SignEngine.process on simulated hands (rules only, and with a taught model of every sign).
// Run from the project folder:  node bench/timing.mjs
import fs from "fs";
import { performance } from "perf_hooks";
import { POSES, buildHand, toResults, srand, rr, rnd } from "./synth.mjs";
import { SignEngine, SignModel } from "../recognizer.js";
const json = JSON.parse(fs.readFileSync(new URL("../gestures.json", import.meta.url)));
srand(5);
const frames = [];
for (const pose of Object.values(POSES)) for (let s = 0; s < 20; s++) {
  const P = buildHand(pose, { flex: 9, abd: 4, thumb: 0.006 });
  const b = pose.view || {};
  const view = { roll: (b.roll || 0) + rr(-18, 18), yaw: (b.yaw || 0) + rr(-25, 25), pitch: rr(-20, 20), k: rr(2.4, 4.5), left: rnd() < 0.3, cx: 0.5, cy: 0.5 };
  for (let f = 0; f < 40; f++) frames.push(toResults(P, view, { world: 0.003, image: 0.004 }));
}
const model = new SignModel(null);
{ const eng = new SignEngine(JSON.parse(JSON.stringify(json)));
  for (const pose of Object.values(POSES)) { const P = buildHand(pose, { flex: 4, abd: 2, thumb: 0.003 }); const vecs = [];
    for (let f = 0; f < 60; f++) { eng.process(toResults(P, { k: 3.2 }, { world: 0.003, image: 0.004 }), f * 33, 640, 480); if (f >= 6) vecs.push(eng.hands[0].features.vec); }
    model.addShape(pose.say, vecs); } }
function run(m) {
  const eng = new SignEngine(JSON.parse(JSON.stringify(json)), {}, m);
  const ts = [];
  for (let rep = 0; rep < 3; rep++) frames.forEach((r, i) => { const t0 = performance.now(); eng.process(r, (rep * frames.length + i) * 33, 640, 480); ts.push(performance.now() - t0); });
  ts.sort((a, b) => a - b);
  const q = (p) => ts[Math.floor(p * (ts.length - 1))];
  return { frames: ts.length, mean_ms: +(ts.reduce((a, b) => a + b, 0) / ts.length).toFixed(4), median_ms: +q(0.5).toFixed(4), p95_ms: +q(0.95).toFixed(4) };
}
run(null); // warm-up
console.log("rules only      ", JSON.stringify(run(null)));
console.log("with 27 taught  ", JSON.stringify(run(model)), "vectors/sign:", model.cfg.perLabel, "dim:", [...model.shapes.values()][0][0].length);
