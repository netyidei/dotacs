import fs from "fs";
import { POSES, buildHand, toResults, srand, rr, rnd } from "./synth.mjs";
import { OldEngine } from "./old.mjs";
import { SignEngine } from "../recognizer.js";
import { Committer } from "./commit.mjs";
const json = JSON.parse(fs.readFileSync(new URL("../gestures.json", import.meta.url)));
const N = +process.argv[2] || 40, FR = 40, WARM = 12;
const LEVEL = { flex: +(process.argv[3] ?? 9), abd: 4, thumb: 0.006, world: 0.003, image: 0.004, rot: 1 };
srand(process.env.SEED ? +process.env.SEED : 7);   // SEED=1 ... repeats the test with other random hands
const tot = { old: { ok: 0, wrong: 0, unk: 0, flips: 0 }, neu: { ok: 0, wrong: 0, unk: 0, flips: 0 } };
const per = {};
// INPUT=image feeds the recognizers the way bench/realdata.mjs feeds ASLNow: no world landmarks (image landmarks as
// pixels of a 640x480 frame, z relative to the wrist on the x scale, as MediaPipe gives it) and handedness from the palm.
// ZSCALE multiplies that z (0 = no depth). Without INPUT the simulator's world landmarks and handedness are used.
const IMG = process.env.INPUT === "image", ZS = +(process.env.ZSCALE ?? 1);
function imageOnly(r) {
  const lm = r.landmarks[0], z0 = lm[0].z;
  const L = lm.map(q => ({ x: q.x, y: q.y, z: (q.z - z0) / (640 / 480) * ZS }));
  const cross = (L[5].x - L[0].x) * (L[17].y - L[0].y) - (L[5].y - L[0].y) * (L[17].x - L[0].x);
  return { landmarks: [L], worldLandmarks: [L.map(q => ({ x: q.x * 640, y: q.y * 480, z: q.z * 640 }))],
    handedness: [[{ categoryName: cross < 0 ? "Right" : "Left", score: 0.9 }]] };
}
const RULE17 = new Set(["A","B","C","D","F","G","H","I","K","L","O","S","U","V","W","X","Y"]);
const signs = { old: [0, 0], neu: [0, 0] };   // sign-level: trials where the first typed sign is correct
for (const [name, pose] of Object.entries(POSES)) {
  per[name] = { old: 0, neu: 0, n: 0, oldWrong: {}, newWrong: {} };
  for (let s = 0; s < N; s++) {
    const old = new OldEngine(json.en || json), eng = new SignEngine(JSON.parse(JSON.stringify(json)), JSON.parse(process.env.CFG || '{}'));
    const P = buildHand(pose, { flex: LEVEL.flex, abd: LEVEL.abd, thumb: LEVEL.thumb });
    const base = pose.view || {};
    const view = { roll: (base.roll || 0) + rr(-18, 18) * LEVEL.rot, yaw: (base.yaw || 0) + rr(-25, 25) * LEVEL.rot,
      pitch: rr(-20, 20) * LEVEL.rot, k: rr(2.4, 4.5), left: rnd() < 0.3, cx: rr(0.35, 0.65), cy: rr(0.45, 0.6) };
    let lastO = null, lastN = null;
    const cO = new Committer(), cN = new Committer();
    for (let f = 0; f < FR; f++) {
      let r = toResults(P, view, { world: LEVEL.world, image: LEVEL.image });
      if (IMG) r = imageOnly(r);
      const o = old.process(r, f * 33, 640, 480).rule;
      const no = eng.process(r, f * 33, 640, 480), n = no.rule;
      cO.update(o, 1, f * 33); cN.update(n, no.conf, f * 33);   // the first version has no confidence
      if (f < WARM) { lastO = o?.say; lastN = n?.say; continue; }
      for (const [k, v, last] of [["old", o, lastO], ["neu", n, lastN]]) {
        const t = tot[k];
        if (!v) t.unk++; else if (v.say === pose.say) t.ok++; else { t.wrong++; const w = k === "old" ? per[name].oldWrong : per[name].newWrong; w[v.say] = (w[v.say] || 0) + 1; }
        if ((v?.say ?? null) !== last) t.flips++;
      }
      if (o?.say === pose.say) per[name].old++;
      if (n?.say === pose.say) per[name].neu++;
      per[name].n++;
      lastO = o?.say ?? null; lastN = n?.say ?? null;
    }
    signs.old[1]++; signs.neu[1]++;
    if (cO.typed === pose.say) signs.old[0]++;
    if (cN.typed === pose.say) signs.neu[0]++;
  }
}
const pct = (a, b) => (100 * a / b).toFixed(1).padStart(5) + "%";
for (const [name, r] of Object.entries(per)) {
  const top = (w) => Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k}:${(100 * v / r.n).toFixed(0)}%`).join(" ");
  console.log(name.padEnd(5), "old", pct(r.old, r.n), "  new", pct(r.neu, r.n), "   old confuses:", top(r.oldWrong).padEnd(18), " new confuses:", top(r.newWrong));
}
for (const k of ["old", "neu"]) {
  const t = tot[k], all = t.ok + t.wrong + t.unk;
  console.log(k === "old" ? "OLD" : "NEW", "correct", pct(t.ok, all), " wrong", pct(t.wrong, all), " unknown", pct(t.unk, all), " label changes per 100 frames", (100 * t.flips / all).toFixed(1));
}
const R = {};
for (const k of ["old", "neu"]) { const t = tot[k], all = t.ok + t.wrong + t.unk; R[k] = { frame: 100 * t.ok / all, none: 100 * t.unk / all, changes: 100 * t.flips / all, sign: 100 * signs[k][0] / signs[k][1] }; }
const s17 = (k) => { let a = 0, n = 0; for (const [nm, r] of Object.entries(per)) if (RULE17.has(nm)) { a += r[k]; n += r.n; } return 100 * a / n; };
R.old.frame17 = s17("old"); R.neu.frame17 = s17("neu");
console.log("17 ASL letters: OLD", R.old.frame17.toFixed(1), " NEW", R.neu.frame17.toFixed(1));
console.log("sign-level (first typed sign correct): OLD", pct(signs.old[0], signs.old[1]), " NEW", pct(signs.neu[0], signs.neu[1]));
console.log("RESULT " + JSON.stringify({ test: "en_static", input: IMG ? "image" : "world", zscale: ZS, N, seed: process.env.SEED || "default", ...R }));
