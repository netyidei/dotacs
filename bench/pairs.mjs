// Two-hand signs on simulated hands, for either sign set.
// Held pairs (e.g. Pray, Love, Friend): frame accuracy of the output label and sign-level accuracy (first typed sign).
// Moving pairs (alternate, clap, apart, together): a trial is correct only if exactly one event with the right label fires.
// Run from the project folder:  node bench/pairs.mjs en 40    or    node bench/pairs.mjs kk 40   (SEED=1 uses other random hands)
import fs from "fs";
import { POSES, buildHand, toResults, srand, rr, rnd } from "./synth.mjs";
import { SignEngine } from "../recognizer.js";
import { KK_POSES } from "./kazakh.mjs";
import { Committer } from "./commit.mjs";
const json = JSON.parse(fs.readFileSync(new URL("../gestures.json", import.meta.url)));
const LANG = process.argv[2] === "en" ? "en" : "kk";
const N = +process.argv[3] || 40;
srand(process.env.SEED ? +process.env.SEED : (LANG === "kk" ? 31 : 32));
const PZ = LANG === "kk" ? KK_POSES : POSES;
const TAU = Math.PI * 2, aspect = 640 / 480;
const LEVEL = { flex: 9, abd: 4, thumb: 0.006 };
const GAP = { overlap: 0.4, near: 1.2, far: 2.6 };   // palm-centre distance in palm lengths

// hand shapes and placement for every two-hand sign; moving ones give a function of u in [0,1]
const SETS = {
  en: {
    "Pray": { shapes: ["B", "B"], gap: "overlap" }, "More": { shapes: ["O", "O"], gap: "near" }, "Love": { shapes: ["S", "S"], gap: "near" },
    "Help": { shapes: ["S", "B"], gap: "near" }, "Friend": { shapes: ["X", "X"], gap: "near" }, "Play": { shapes: ["Y", "Y"], gap: "far" },
    "67": { shapes: ["B", "B"], move: "alternate" }, "Clap": { shapes: ["B", "B"], move: "clap" },
    "Big": { shapes: ["L", "L"], move: "apart" }, "Book": { shapes: ["B", "B"], move: "apart" }, "Small": { shapes: ["B", "B"], move: "together" }
  },
  kk: {
    "Тағы": { shapes: ["О", "О"], gap: "near" }, "Махаббат": { shapes: ["Е", "Е"], gap: "near" }, "Көмектесіңіз": { shapes: ["Е", "В"], gap: "near" },
    "Дос": { shapes: ["Х", "Х"], gap: "near" }, "Ойнайық": { shapes: ["У", "У"], gap: "far" },
    "Жарайсың": { shapes: ["В", "В"], move: "clap" },
    "Үлкен": { shapes: ["Ь", "Ь"], move: "apart" }, "Кітап": { shapes: ["В", "В"], move: "apart" }, "Кішкентай": { shapes: ["В", "В"], move: "together" }
  }
};
// returns [gap in palm lengths, vertical offset of hand A, vertical offset of hand B] (palm lengths) at u in [0,1]
function mover(kind) {
  if (kind === "alternate") { const A = rr(0.5, 0.8), c = rr(2, 3); return (u) => [2.0, A * Math.sin(TAU * c * u), -A * Math.sin(TAU * c * u)]; }
  if (kind === "clap") { const c = rr(2, 3); return (u) => [1.35 + 0.95 * Math.cos(TAU * c * u), 0, 0]; }   // starts apart, hands meet c times
  const g0 = rr(0.4, 0.6), g1 = rr(2.2, 2.6);
  if (kind === "apart") return (u) => [g0 + (g1 - g0) * u, 0, 0];
  return (u) => [g1 - (g1 - g0) * u, 0, 0];
}

function frameResults(HA, HB, vA, vB, gap, yA, yB, noise) {
  const palmImg = 0.092 * (vA.k + vB.k) / 2;
  const a = toResults(HA, { ...vA, cx: 0.5 - gap * palmImg / aspect / 2, cy: vA.cy + yA * palmImg }, noise);
  const b = toResults(HB, { ...vB, cx: 0.5 + gap * palmImg / aspect / 2, cy: vB.cy + yB * palmImg }, noise);
  return { landmarks: [...a.landmarks, ...b.landmarks], worldLandmarks: [...a.worldLandmarks, ...b.worldLandmarks], handedness: [...a.handedness, ...b.handedness] };
}
function views(def) {
  const k = rr(2.6, 3.4);
  const v = (name, left) => { const b = PZ[name].view || {}; return { roll: (b.roll || 0) + rr(-15, 15), yaw: (b.yaw || 0) + rr(-20, 20), pitch: rr(-15, 15), k, left, cy: rr(0.5, 0.55) }; };
  // hand A is shown on the image's left; it is the signer's right hand in the mirrored webcam view
  return [v(def.shapes[0], true), v(def.shapes[1], false)];
}

const held = { frame: [0, 0], sign: [0, 0] }, moving = [0, 0];
for (const [say, def] of Object.entries(SETS[LANG])) {
  const wrong = {};
  let hit = 0, tot = 0;
  for (let i = 0; i < N; i++) {
    const eng = new SignEngine(json, { lang: LANG });
    const HA = buildHand(PZ[def.shapes[0]], LEVEL), HB = buildHand(PZ[def.shapes[1]], LEVEL);
    const [vA, vB] = views(def);
    if (!def.move) {
      const cm = new Committer();
      const gap = GAP[def.gap] * rr(0.85, 1.15);
      for (let f = 0; f < 40; f++) {
        const out = eng.process(frameResults(HA, HB, vA, vB, gap, 0, 0, { world: 0.003, image: 0.004 }), f * 33, 640, 480);
        cm.update(out.rule, out.conf, f * 33);
        if (f < 12) continue;
        tot++; held.frame[1]++;
        if (out.rule && out.rule.say === say) { hit++; held.frame[0]++; }
        else { const k = out.rule ? out.rule.say : "(none)"; wrong[k] = (wrong[k] || 0) + 1; }
      }
      held.sign[1]++; if (cm.typed === say) held.sign[0]++;
    } else {
      const f = mover(def.move), ms = /apart|together/.test(def.move) ? rr(500, 900) : rr(1000, 1500), PRE = 600, POST = 700, events = [];
      for (let t = 0; t <= PRE + ms + POST; t += 33) {
        const u = Math.max(0, Math.min(1, (t - PRE) / ms));
        const [gap, yA, yB] = f(u);
        const mv = t >= PRE && t <= PRE + ms;
        const r = frameResults(HA, HB, vA, vB, gap, yA, yB, mv ? { world: 0.005, image: 0.006 } : { world: 0.003, image: 0.004 });
        for (const ev of eng.process(r, t, 640, 480).events) events.push(ev.rule.say);
      }
      tot++; moving[1]++;
      if (events.length === 1 && events[0] === say) { hit++; moving[0]++; }
      else { const k = events.length ? events.join("+") : "(nothing)"; wrong[k] = (wrong[k] || 0) + 1; }
    }
  }
  const top = Object.entries(wrong).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k} ${(100 * v / tot).toFixed(0)}%`).join(", ");
  console.log(say.padEnd(14), (def.move ? "moving" : "held").padEnd(7), (100 * hit / tot).toFixed(1).padStart(6) + "%", top ? "  instead: " + top : "");
}
const pc = ([a, n]) => (n ? 100 * a / n : null);
console.log("held pairs: frames", pc(held.frame)?.toFixed(1) + "%", " sign-level", pc(held.sign)?.toFixed(1) + "%", " | moving pairs:", pc(moving).toFixed(1) + "%");
console.log("RESULT " + JSON.stringify({ test: LANG + "_pairs", N, seed: process.env.SEED || "default", heldFrame: pc(held.frame), heldSign: pc(held.sign), moving: pc(moving),
  nHeld: Object.values(SETS[LANG]).filter(d => !d.move).length, nMoving: Object.values(SETS[LANG]).filter(d => d.move).length }));
