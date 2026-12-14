// Ablation on the 27 English held signs: first version (old.mjs) vs. the current features made crisp
// (each feature set to its most likely value, finger probabilities thresholded at 0.5) vs. the current soft scoring.
// Same sign list, same filter and the same simulated hands as bench/noisy.mjs.
// Run from the project folder:  node bench/ablation.mjs 60 [joint noise in degrees, default 9]   (SEED=1 uses other random hands)
import fs from "fs";
import { POSES, buildHand, toResults, srand, rr, rnd } from "./synth.mjs";
import { OldEngine } from "./old.mjs";
import { SignEngine, handFeatures, staticScores, fuseWithModel } from "../recognizer.js";
const json = JSON.parse(fs.readFileSync(new URL("../gestures.json", import.meta.url)));
const ema = (prev, cur, a) => !prev ? cur.map(p => ({ x: p.x, y: p.y, z: p.z || 0 })) :
  cur.map((p, i) => ({ x: prev[i].x + a * (p.x - prev[i].x), y: prev[i].y + a * (p.y - prev[i].y), z: prev[i].z + a * ((p.z || 0) - prev[i].z) }));
function crisp(f) {
  for (const k of Object.keys(f.dist)) {
    const d = f.dist[k]; let best = null;
    for (const [v, p] of Object.entries(d)) if (best === null || p > d[best]) best = v;
    for (const v of Object.keys(d)) d[v] = v === best ? 1 : 0;
  }
  f.probs = f.probs.map(p => (p > 0.5 ? 1 : 0));
  f.touchAmount = f.touchAmount > 0.5 ? 1 : 0;
  return f;
}
// Same as SignEngine._processHand, with the features made crisp before scoring.
class CrispEngine extends SignEngine {
  _processHand(h, det, now, vw, vh) {
    const cfg = this.cfg;
    h.present = true; h.lostSince = null; h.landmarks = det.lm; h.lastPalm = det.pc;
    if (!h.active) { h.active = true; h.appearedAt = now; }
    if (det.side) { const s = /right/i.test(det.side) ? 1 : -1; h.chirScore = h.chirScore ? 0.85 * h.chirScore + 0.15 * s : s; h.chir = h.chirScore >= 0 ? 1 : -1; }
    h.smoothW = ema(h.smoothW, det.world, cfg.smoothing);
    h.smoothI = ema(h.smoothI, det.lm, cfg.smoothing);
    h.features = crisp(handFeatures(h.smoothW, h.smoothI, vw, vh, h.chir, cfg));
    let list = staticScores(this.dict, h.features);
    list = fuseWithModel(list, this.model, h.features.vec, this.dict, cfg.model);
    h.scores = list;
    const fz = h.filter.update(list, now);
    h.rule = fz.rule; h.conf = fz.conf;
    h.sample = this._pushSample(h, now, h.smoothI, vw, vh);
    this._updateSpeed(h);
    if (h.speed > cfg.stillSpeed || h.motion.active) h.lastMovingAt = now;
    this._updateMotion(h, now); this._updateFlap(h, now);
  }
}
const N = +process.argv[2] || 60, FR = 40, WARM = 12;
const FLEX = +(process.argv[3] ?? 9);
srand(process.env.SEED ? +process.env.SEED : 7);
const tot = { old: [0, 0, 0, 0], crisp: [0, 0, 0, 0], soft: [0, 0, 0, 0] };  // correct, frames, no output, label changes
for (const pose of Object.values(POSES)) {
  for (let s = 0; s < N; s++) {
    const engs = { old: new OldEngine(json.en), crisp: new CrispEngine(JSON.parse(JSON.stringify(json))), soft: new SignEngine(JSON.parse(JSON.stringify(json))) };
    const P = buildHand(pose, { flex: FLEX, abd: 4, thumb: 0.006 });
    const b = pose.view || {};
    const view = { roll: (b.roll || 0) + rr(-18, 18), yaw: (b.yaw || 0) + rr(-25, 25), pitch: rr(-20, 20), k: rr(2.4, 4.5), left: rnd() < 0.3, cx: rr(0.35, 0.65), cy: rr(0.45, 0.6) };
    const last = {};
    for (let f = 0; f < FR; f++) {
      const r = toResults(P, view, { world: 0.003, image: 0.004 });
      for (const [k, e] of Object.entries(engs)) {
        const out = e.process(r, f * 33, 640, 480).rule;
        const say = out ? out.say : null;
        if (f >= WARM) {
          tot[k][1]++; if (say === pose.say) tot[k][0]++; if (!say) tot[k][2]++; if (say !== last[k]) tot[k][3]++;
        }
        last[k] = say;
      }
    }
  }
}
console.log(`joint noise ${FLEX} deg |`, Object.entries(tot).map(([k, [a, n, u, c]]) =>
  `${k} ${(100 * a / n).toFixed(1)}% correct, ${(100 * u / n).toFixed(1)}% no output, ${(100 * c / n).toFixed(2)} label changes per 100 frames`).join(" | "));
console.log("RESULT " + JSON.stringify({ test: "ablation", N, flex: FLEX, seed: process.env.SEED || "default",
  ...Object.fromEntries(Object.entries(tot).map(([k, [a, n, u, c]]) => [k, { frame: 100 * a / n, none: 100 * u / n, changes: 100 * c / n }])) }));
