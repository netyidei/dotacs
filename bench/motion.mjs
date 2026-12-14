// Movement signs on simulated hands, for either sign set: letters with a movement (Kazakh Ә, Қ, ...; ASL J, Z),
// traced letters, flaps and the movement words. A trial is correct only if exactly one event with the right label fires.
// Run from the project folder:  node bench/motion.mjs kk 20    or    node bench/motion.mjs en 20   (SEED=1 uses other random hands)
import fs from "fs";
import { POSES, buildHand, toResults, srand, rr, rnd, FIST } from "./synth.mjs";
import { SignEngine } from "../recognizer.js";
import { KK_POSES } from "./kazakh.mjs";
const json = JSON.parse(fs.readFileSync(new URL("../gestures.json", import.meta.url)));
const LANG = process.argv[2] === "en" ? "en" : "kk";
const N = +process.argv[3] || 20;
srand(process.env.SEED ? +process.env.SEED : (LANG === "kk" ? 2026 : 2027));
const TAU = Math.PI * 2;
const polyline = (pts) => (u) => {
  const segs = []; let tot = 0;
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push(l); tot += l; }
  let d = u * tot;
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i] || i === segs.length - 1) { const t = segs[i] ? Math.min(1, d / segs[i]) : 0; return [pts[i][0] + t * (pts[i + 1][0] - pts[i][0]), pts[i][1] + t * (pts[i + 1][1] - pts[i][1])]; }
    d -= segs[i];
  }
};
const pathOf = (say) => { const r = json[LANG].motions.find(m => m.say === say); return polyline(r.path.map(([x, y]) => [-x, y])); };
const wave = { path: (A, c) => (u) => [A * Math.sin(TAU * c * u), 0], A: [0.5, 0.8], c: [2, 3], ms: [900, 1500] };
const shake = { path: (A, c) => (u) => [0, A * Math.sin(TAU * c * u)], A: [0.35, 0.6], c: [2, 3], ms: [800, 1300] };
const circle = { path: (A, c) => (u) => [A * Math.cos(TAU * c * u) - A, A * Math.sin(TAU * c * u)], A: [0.55, 0.9], c: [1.0, 1.3], ms: [900, 1500] };
const down = { path: (A) => (u) => [0.15 * A * u, A * u], A: [1.2, 1.8], c: [1, 1], ms: [450, 800] };
const up = { path: (A) => (u) => [0.1 * A * u, -A * u], A: [1.2, 1.8], c: [1, 1], ms: [450, 800] };
const draw = (say) => ({ path: (A) => (u) => pathOf(say)(u).map(v => v * A), A: [1.1, 1.6], c: [1, 1], ms: [700, 1300] });

// kind: letter (fingerspelling) or word (movement word / application gesture)
const SETS = {
  kk: {
    "Ә": ["letter", { pose: "А", ...wave }], "Ғ": ["letter", { pose: "Г", ...wave }], "Қ": ["letter", { pose: "К", ...shake }], "Ң": ["letter", { pose: "Н", ...wave }],
    "Ө": ["letter", { pose: "О", ...wave }], "Ү": ["letter", { pose: "У", ...wave }], "Ұ": ["letter", { pose: "У", ...down }], "Һ": ["letter", { pose: "Х", ...wave }],
    "Ё": ["letter", { pose: "Е", ...wave }], "Й": ["letter", { pose: "И", ...shake }], "Ц": ["letter", { pose: "Б", ...down }], "Щ": ["letter", { pose: "Ш", ...down }],
    "Ъ": ["letter", { pose: "Ь", ...wave }], "З": ["letter", { pose: "1", ...draw("З") }], "Д": ["letter", { pose: "Б", ...draw("Д") }],
    "Сәлеметсіз бе": ["word", { pose: "5", ...wave }], "Иә": ["word", { pose: "Е", ...shake }], "Жоқ": ["word", { pose: "1", ...wave }],
    "Өтінемін": ["word", { pose: "В", ...circle }], "Кешіріңіз": ["word", { pose: "Е", ...circle }], "Рақмет": ["word", { pose: "В", ...down }],
    "Су": ["word", { pose: "Ш", ...shake }], "Тамақ": ["word", { pose: "О", ...shake }], "Ішу": ["word", { pose: "С", ...up }],
    "Қарным ашты": ["word", { pose: "С", ...down }], "Кім?": ["word", { pose: "1", ...circle }],
    "Сау болыңыз": ["word", { pose: "5", flap: "all", ms: [900, 1300] }], "Келіңіз": ["word", { pose: "1", flap: "index", ms: [900, 1300] }]
  },
  en: {
    "J": ["letter", { pose: "I", ...draw("J") }], "Z": ["letter", { pose: "1", ...draw("Z") }],
    "Hello": ["word", { pose: "5", ...wave }], "Yes": ["word", { pose: "S", ...shake }], "No": ["word", { pose: "1", ...wave }],
    "Please": ["word", { pose: "B", ...circle }], "Sorry": ["word", { pose: "S", ...circle }], "Thank you": ["word", { pose: "B", ...down }],
    "Water": ["word", { pose: "W", ...shake }], "Eat": ["word", { pose: "O", ...shake }], "Drink": ["word", { pose: "C", ...up }],
    "Hungry": ["word", { pose: "C", ...down }], "Who": ["word", { pose: "1", ...circle }], "Call me": ["word", { pose: "Y", ...wave }],
    "Bye": ["word", { pose: "5", flap: "all", ms: [900, 1300] }], "Come": ["word", { pose: "1", flap: "index", ms: [900, 1300] }]
  }
};
const PZ = LANG === "kk" ? KK_POSES : POSES;

function run(def) {
  const pose = PZ[def.pose];
  const eng = new SignEngine(json, { lang: LANG });
  const P = buildHand(pose, { flex: 6, abd: 3, thumb: 0.004 });
  const fist = buildHand({ ...pose, fingers: def.flap === "all" ? {} : { ...pose.fingers, index: FIST } }, { flex: 4, abd: 2, thumb: 0.003 });
  const b = pose.view || {}, k = rr(2.6, 4.2);
  const view = { roll: (b.roll || 0) + rr(-15, 15), yaw: (b.yaw || 0) + rr(-20, 20), pitch: rr(-15, 15), k, left: rnd() < 0.3, cx: 0.5, cy: 0.5 };
  const palmImg = 0.092 * k, aspect = 640 / 480, ms = rr(...def.ms);
  const A = def.A ? rr(...def.A) : 0, c = def.c ? rr(...def.c) : 1, path = def.path ? def.path(A, c) : null;
  const PRE = 600, POST = 700, events = [];
  for (let t = 0; t <= PRE + ms + POST; t += 33) {
    let dx = 0, dy = 0, H = P, moving = false;
    const u = (t - PRE) / ms;
    if (u >= 0 && u <= 1) {
      moving = true;
      if (path) [dx, dy] = path(u);
      else H = Math.sin(TAU * 2 * u - Math.PI / 2) * -1 < 0 ? fist : P;
    } else if (u > 1 && path) [dx, dy] = path(1);
    const v = { ...view, cx: 0.5 + dx * palmImg / aspect, cy: 0.5 + dy * palmImg };
    const r = toResults(H, v, moving ? { world: 0.005, image: 0.006 } : { world: 0.003, image: 0.004 });
    for (const ev of eng.process(r, t, 640, 480).events) events.push(ev.rule.say);
  }
  return events;
}

const acc = { letter: [0, 0], word: [0, 0] };
for (const [say, [kind, def]] of Object.entries(SETS[LANG])) {
  let hit = 0;
  const wrong = {};
  for (let i = 0; i < N; i++) {
    const ev = run(def);
    if (ev.length === 1 && ev[0] === say) hit++;
    else { const k = ev.length ? ev.join("+") : "(nothing)"; wrong[k] = (wrong[k] || 0) + 1; }
  }
  acc[kind][0] += hit; acc[kind][1] += N;
  const top = Object.entries(wrong).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k} ${v}/${N}`).join(", ");
  console.log(say.padEnd(16), kind.padEnd(7), `${hit}/${N}`.padStart(6), top ? "  instead: " + top : "");
}
const pc = ([a, n]) => (n ? 100 * a / n : null);
const all = [acc.letter[0] + acc.word[0], acc.letter[1] + acc.word[1]];
console.log("letters", pc(acc.letter)?.toFixed(1) + "%", " words", pc(acc.word)?.toFixed(1) + "%", " all", pc(all).toFixed(1) + "%");
console.log("RESULT " + JSON.stringify({ test: LANG + "_motion", N, seed: process.env.SEED || "default", letters: pc(acc.letter), nLetters: acc.letter[1] / N, words: pc(acc.word), nWords: acc.word[1] / N, all: pc(all) }));
