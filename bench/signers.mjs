// Simulated signers with personal habits: rules alone, rules + Teach mode, and (for ASL) the first version.
// Six signers get a fixed personal deviation for every sign; two of them sign with the left hand. Each signer
// "teaches" every sign for 60 frames (2 s, the first 6 dropped) and is then tested on 12 new trials per sign.
// With DUMP=<file prefix> it also writes the 39-D hand descriptors of the taught and tested frames, so that
// bench/loso.py can train leave-one-signer-out baselines (k-nearest neighbours and an RBF support vector machine).
// Run from the project folder:  node bench/signers.mjs en    or    node bench/signers.mjs kk   (SEED=1 uses other random hands)
import fs from "fs";
import { POSES, buildHand, toResults, srand, rr, gauss } from "./synth.mjs";
import { OldEngine } from "./old.mjs";
import { SignEngine, SignModel } from "../recognizer.js";
import { KK_POSES } from "./kazakh.mjs";
const json = JSON.parse(fs.readFileSync(new URL("../gestures.json", import.meta.url)));
const LANG = process.argv[2] === "kk" ? "kk" : "en";
const SET = LANG === "kk" ? Object.fromEntries(Object.entries(KK_POSES).map(([k, p]) => [k, { ...p, say: k }])) : POSES;
const PEOPLE = 6, TESTS = 12, FR = 40, WARM = 12;
srand(process.env.SEED ? +process.env.SEED : 99);
function habit(pose, amt) {
  const p = JSON.parse(JSON.stringify(pose));
  for (const k of Object.keys(p.fingers)) p.fingers[k] = p.fingers[k].map(x => x + amt * 12 * gauss());
  for (const k of ["index", "middle", "ring", "pinky"]) if (!p.fingers[k]) p.fingers[k] = [85 + amt * 10 * gauss(), 100 + amt * 10 * gauss(), 65];
  if (Array.isArray(p.thumb)) p.thumb = p.thumb.map(x => x + amt * 0.009 * gauss());
  const sp = p.spread === true ? { index: 12, middle: 0, ring: -10, pinky: -20 } : typeof p.spread === "object" ? p.spread : { index: 2, middle: 0, ring: -2, pinky: -5 };
  p.spread = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, v + amt * 4 * gauss()]));
  return p;
}
const randView = (pose) => { const b = pose.view || {}; return { roll: (b.roll || 0) + rr(-18, 18), yaw: (b.yaw || 0) + rr(-25, 25), pitch: rr(-20, 20), k: rr(2.4, 4.5), cx: rr(0.35, 0.65), cy: rr(0.45, 0.6) }; };
const J = { flex: 4, abd: 2, thumb: 0.003 }, NOISE = { world: 0.003, image: 0.004 };
const res = { old: [0, 0], rules: [0, 0], teach: [0, 0] };
const labels = Object.values(SET).map(p => p.say);
const dump = { teach: [], test: [] };   // [signer, label index, vector]
for (let person = 0; person < PEOPLE; person++) {
  const left = person % 3 === 2;
  const habits = Object.fromEntries(Object.entries(SET).map(([k, p]) => [k, habit(p, 1)]));
  const model = new SignModel(null, { k: 3, perLabel: 30, ruleWeight: 0.3, suppress: 0.75 });
  for (const [name, pose] of Object.entries(habits)) {
    const eng = new SignEngine(JSON.parse(JSON.stringify(json)), { lang: LANG });
    const P = buildHand(pose, J), view = { ...randView(pose), left };
    const vecs = [];
    for (let f = 0; f < 60; f++) {
      eng.process(toResults(P, view, NOISE), f * 33, 640, 480);
      if (f >= 6) { vecs.push(eng.hands[0].features.vec); dump.teach.push([person, labels.indexOf(pose.say), eng.hands[0].features.vec]); }
    }
    model.addShape(pose.say, vecs);
  }
  for (const [name, pose] of Object.entries(habits)) {
    for (let t = 0; t < TESTS; t++) {
      const P = buildHand(pose, J), view = { ...randView(pose), left };
      const old = LANG === "en" ? new OldEngine(json.en) : null;
      const e0 = new SignEngine(JSON.parse(JSON.stringify(json)), { lang: LANG });
      const e1 = new SignEngine(JSON.parse(JSON.stringify(json)), { lang: LANG }, model);
      for (let f = 0; f < FR; f++) {
        const r = toResults(P, view, NOISE);
        const a = old ? old.process(r, f * 33, 640, 480).rule : null;
        const b = e0.process(r, f * 33, 640, 480).rule, c = e1.process(r, f * 33, 640, 480).rule;
        if (f < WARM) continue;
        dump.test.push([person, labels.indexOf(pose.say), e0.hands[0].features.vec]);
        for (const [k, v] of [["old", a], ["rules", b], ["teach", c]]) {
          if (k === "old" && !old) continue;
          res[k][1]++; if (v && v.say === pose.say) res[k][0]++;
        }
      }
    }
  }
}
const pc = ([a, n]) => (n ? 100 * a / n : null);
for (const [k, v] of Object.entries(res)) if (v[1]) console.log(k.padEnd(8), pc(v).toFixed(1) + "% correct", v[1], "frames");
if (process.env.DUMP) {
  for (const part of ["teach", "test"]) {
    const rows = dump[part], dim = rows[0][2].length;
    const buf = new Float32Array(rows.length * dim);
    rows.forEach((r, i) => buf.set(r[2], i * dim));
    fs.writeFileSync(`${process.env.DUMP}.${part}.f32`, Buffer.from(buf.buffer));
    fs.writeFileSync(`${process.env.DUMP}.${part}.json`, JSON.stringify({ dim, signer: rows.map(r => r[0]), label: rows.map(r => r[1]) }));
  }
  fs.writeFileSync(`${process.env.DUMP}.labels.json`, JSON.stringify(labels));
}
console.log("RESULT " + JSON.stringify({ test: LANG + "_signers", seed: process.env.SEED || "default", signs: labels.length, old: pc(res.old), rules: pc(res.rules), teach: pc(res.teach) }));
