// Real-data check on ASLNow (huggingface.co/datasets/sid220/asl-now-fingerspelling, MIT licence):
// single frames of MediaPipe Web hand landmarks from several people. One JSON per sample, folder = letter.
// usage: node bench/realdata.mjs <ASLNow data folder> [W H]
// The dataset stores no handedness and no world landmarks. Handedness is inferred from the palm
// (assuming the palm faces the camera); world coordinates fall back to the image coordinates in pixels,
// as the app does when MediaPipe gives none. Each sample is held for 40 frames (33 ms apart).
import fs from "fs"; import path from "path";
import { OldEngine } from "./old.mjs";
import { SignEngine, SignModel } from "../recognizer.js";
import { Committer } from "./commit.mjs";
const json = JSON.parse(fs.readFileSync(new URL("../gestures.json", import.meta.url)));
const DIR = process.argv[2], VW = +(process.argv[3] || 640), VH = +(process.argv[4] || 480);
const FR = 40, FOLDS = 5;
// FUSE overrides the fusion weights of Teach mode, e.g. FUSE='{"ruleWeight":0,"suppress":1}' (defaults w=0.3, lambda=0.75).
const FUSE = { k: 3, perLabel: 30, ruleWeight: 0.3, suppress: 0.75, ...JSON.parse(process.env.FUSE || "{}") };
const cross = (lm) => (lm[5].x - lm[0].x) * (lm[17].y - lm[0].y) - (lm[5].y - lm[0].y) * (lm[17].x - lm[0].x);
const side = (lm) => process.env.HAND === "right" ? "Right" : process.env.HAND === "left" ? "Left" : (cross(lm) < 0 ? "Right" : "Left");
const samples = [];
for (const L of fs.readdirSync(DIR).filter(d => /^[A-Z]$/.test(d)).sort()) for (const f of fs.readdirSync(path.join(DIR, L)).filter(f => f.endsWith(".json")).sort())
  samples.push({ L, f, lm: JSON.parse(fs.readFileSync(path.join(DIR, L, f))) });
// ZSCALE multiplies the depth (bench/zscale.py estimates it without labels: 1.9 for ASLNow, 1.0 for the simulator).
const ZS = +(process.env.ZSCALE ?? 1);
const results = (lm) => ({ landmarks: [lm], worldLandmarks: [lm.map(q => ({ x: q.x * VW, y: q.y * VH, z: (q.z || 0) * VW * ZS }))], handedness: [[{ categoryName: side(lm), score: 0.9 }]] });
const RULE = new Set(["A","B","C","D","F","G","H","I","K","L","O","S","U","V","W","X","Y"]);   // held ASL letters with a rule
const STATIC = [...RULE, "E","M","N","P","Q","R","T"].sort();   // all held letters (J and Z move)

function run(lm, model = null) {
  const old = new OldEngine(json.en), eng = new SignEngine(JSON.parse(JSON.stringify(json)), { lang: "en", model: FUSE }, model);
  const c = new Committer(); let o = null, n = null, vec = null;
  for (let f = 0; f < FR; f++) {
    const r = results(lm);
    o = old.process(r, f * 33, VW, VH).rule;
    const out = eng.process(r, f * 33, VW, VH); n = out.rule; c.update(n, out.conf, f * 33);
    if (f === FR - 1) vec = Array.from(eng.hands[0].features.vec);
  }
  return { old: o?.say ?? null, rule: n?.say ?? null, typed: c.typed, vec };
}

// 1) rules only (and the first version)
const per = {}, conf = {};
for (const s of samples) {
  const r = run(s.lm); Object.assign(s, r);
  const p = per[s.L] ||= { n: 0, old: 0, rule: 0, typed: 0, none: 0, anyTyped: 0 };
  p.n++; if (r.old === s.L) p.old++; if (r.rule === s.L) p.rule++; if (r.typed === s.L) p.typed++;
  if (!r.rule) p.none++; if (r.typed) p.anyTyped++;
  (conf[s.L] ||= {})[r.rule ?? "-"] = ((conf[s.L] || {})[r.rule ?? "-"] || 0) + 1;
}
const sum = (Ls, k) => Ls.reduce((a, L) => a + per[L][k], 0);
const ruleLs = [...RULE].filter(L => per[L]);
const N = sum(ruleLs, "n"), pc = (a, b) => +(100 * a / b).toFixed(1);
console.log("letter   n   old   rules  typed  top labels");
for (const L of Object.keys(per).sort()) {
  const p = per[L], top = Object.entries(conf[L]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k}:${Math.round(100 * v / p.n)}%`).join(" ");
  console.log(L.padEnd(4), String(p.n).padStart(4), String(pc(p.old, p.n)).padStart(6), String(pc(p.rule, p.n)).padStart(6), String(pc(p.typed, p.n)).padStart(6), " ", RULE.has(L) ? "" : "(no rule)", top);
}
const noRule = Object.keys(per).filter(L => !RULE.has(L));
const R = {
  n_samples: samples.length, n_rule: N,
  old: pc(sum(ruleLs, "old"), N), rules: pc(sum(ruleLs, "rule"), N), typed: pc(sum(ruleLs, "typed"), N),
  none: pc(sum(ruleLs, "none"), N),
  norule_typed: pc(sum(noRule, "anyTyped"), sum(noRule, "n")), norule_n: sum(noRule, "n"),
  per: Object.fromEntries(ruleLs.map(L => [L, pc(per[L].rule, per[L].n)])),
};
// 2) Teach mode: 5 folds, the 24 held letters taught from the other folds (rules + taught examples)
let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const fold = new Map(); for (const L of STATIC) { const ss = samples.filter(s => s.L === L); ss.sort(() => rnd() - 0.5); ss.forEach((s, i) => fold.set(s, i % FOLDS)); }
const tch = { ok: 0, n: 0, okRule: 0, nRule: 0 }, tper = {};
for (let k = 0; k < FOLDS; k++) {
  const model = new SignModel(null, { k: 3, perLabel: 30, ruleWeight: 0.3, suppress: 0.75 });
  for (const L of STATIC) model.addShape(L, samples.filter(s => s.L === L && fold.get(s) !== k).map(s => s.vec));
  for (const s of samples.filter(s => fold.get(s) === k)) {
    const r = run(s.lm, model); tch.n++; if (r.rule === s.L) tch.ok++;
    const q = tper[s.L] ||= [0, 0]; q[1]++; if (r.rule === s.L) q[0]++;
    if (RULE.has(s.L)) { tch.nRule++; if (r.rule === s.L) tch.okRule++; }
  }
}
R.teach24 = pc(tch.ok, tch.n); R.teach_per = Object.fromEntries(Object.entries(tper).map(([L, [a, n]]) => [L, pc(a, n)]));
const nr = STATIC.filter(L => !RULE.has(L)); R.teach_norule7 = pc(nr.reduce((a, L) => a + tper[L][0], 0), nr.reduce((a, L) => a + tper[L][1], 0)); R.teach_rule17 = pc(tch.okRule, tch.nRule); R.n_static = tch.n;
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify(samples.filter(s => STATIC.includes(s.L)).map(s => [s.L, s.vec, s.rule, s.old])));
if (process.env.CONF) fs.writeFileSync(process.env.CONF, JSON.stringify(conf));
console.log("RESULT " + JSON.stringify({ test: "aslnow", VW, VH, hand: process.env.HAND || "auto", zscale: ZS, fuse: FUSE, ...R }));
