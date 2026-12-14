# Reproduces every number in the paper: runs each test with the default seed and seeds 1-5,
# then prints mean +/- standard deviation and a paired t-test for the soft-vs-crisp ablation.
# Run from the project folder:  python3 bench/run_all.py      (about 15 minutes on 2 CPU cores; needs Node.js 18+,
# numpy, scikit-learn and scipy). Results are also written to bench/results.json.
import json, os, statistics as st, subprocess, sys, tempfile
from scipy import stats

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEEDS = [None, 1, 2, 3, 4, 5]

def run(cmd, seed=None, env_extra=None):
    env = dict(os.environ)
    env.pop("SEED", None)
    if seed is not None: env["SEED"] = str(seed)
    env.update(env_extra or {})
    out = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, text=True, check=True).stdout
    return [json.loads(l[7:]) for l in out.splitlines() if l.startswith("RESULT ")]

runs = {}
for seed in SEEDS:
    tag = "default" if seed is None else str(seed)
    print("seed", tag, flush=True)
    r = {}
    r["en_static"] = run(["node", "bench/noisy.mjs", "60"], seed)[0]
    r["ablation"] = run(["node", "bench/ablation.mjs", "60"], seed)[0]
    r["kk_static"] = run(["node", "bench/kazakh.mjs", "60"], seed)[0]
    for lang in ("en", "kk"):
        r[f"{lang}_motion"] = run(["node", "bench/motion.mjs", lang, "20"], seed)[0]
        r[f"{lang}_pairs"] = run(["node", "bench/pairs.mjs", lang, "40"], seed)[0]
        with tempfile.TemporaryDirectory() as d:
            pre = os.path.join(d, lang)
            r[f"{lang}_signers"] = run(["node", "bench/signers.mjs", lang], seed, {"DUMP": pre})[0]
            r[f"{lang}_loso"] = run([sys.executable, "bench/loso.py", pre])[0]
    runs[tag] = r

sweep = {fl: run(["node", "bench/ablation.mjs", "60", str(fl)])[0] for fl in (3, 6, 9, 12, 15, 18)}

def get(path):
    vals = []
    for r in runs.values():
        v = r
        for k in path.split("."): v = v[k]
        vals.append(v)
    return vals

ROWS = [
    ("ASL held signs, first version: frames", "en_static.old.frame"), ("ASL held signs, first version: signs", "en_static.old.sign"),
    ("ASL held signs, soft scoring: frames", "en_static.neu.frame"), ("ASL held signs, soft scoring: signs", "en_static.neu.sign"),
    ("ASL held, first version: no output", "en_static.old.none"), ("ASL held, soft: no output", "en_static.neu.none"),
    ("Ablation: first version", "ablation.old.frame"), ("Ablation: crisp scoring", "ablation.crisp.frame"), ("Ablation: soft scoring", "ablation.soft.frame"),
    ("Ablation: crisp label changes/100", "ablation.crisp.changes"), ("Ablation: soft label changes/100", "ablation.soft.changes"), ("Ablation: first version label changes/100", "ablation.old.changes"),
    ("Kazakh held signs: frames", "kk_static.frame"), ("Kazakh held signs: signs", "kk_static.sign"),
    ("ASL signers: first version", "en_signers.old"), ("ASL signers: rules", "en_signers.rules"), ("ASL signers: rules + Teach mode", "en_signers.teach"),
    ("ASL signers: LOSO k-NN", "en_loso.loso_knn"), ("ASL signers: LOSO SVM", "en_loso.loso_svm"), ("ASL signers: own k-NN", "en_loso.own_knn"), ("ASL signers: own SVM", "en_loso.own_svm"),
    ("Kazakh signers: rules", "kk_signers.rules"), ("Kazakh signers: rules + Teach mode", "kk_signers.teach"),
    ("Kazakh signers: LOSO k-NN", "kk_loso.loso_knn"), ("Kazakh signers: LOSO SVM", "kk_loso.loso_svm"), ("Kazakh signers: own k-NN", "kk_loso.own_knn"), ("Kazakh signers: own SVM", "kk_loso.own_svm"),
    ("Kazakh movement letters", "kk_motion.letters"), ("Kazakh movement words", "kk_motion.words"),
    ("ASL movement letters (J, Z)", "en_motion.letters"), ("ASL movement words", "en_motion.words"),
    ("ASL two-hand held: frames", "en_pairs.heldFrame"), ("ASL two-hand held: signs", "en_pairs.heldSign"), ("ASL two-hand moving", "en_pairs.moving"),
    ("Kazakh two-hand held: frames", "kk_pairs.heldFrame"), ("Kazakh two-hand held: signs", "kk_pairs.heldSign"), ("Kazakh two-hand moving", "kk_pairs.moving"),
]
summary = {}
for name, path in ROWS:
    v = get(path)
    summary[name] = {"mean": st.mean(v), "sd": st.stdev(v), "min": min(v), "max": max(v), "values": v}
    print(f"{name:45s} {st.mean(v):6.1f} +/- {st.stdev(v):4.1f}   ({min(v):.1f}-{max(v):.1f})")

soft, crisp = get("ablation.soft.frame"), get("ablation.crisp.frame")
t = stats.ttest_rel(soft, crisp)
cs, cc = get("ablation.soft.changes"), get("ablation.crisp.changes")
t2 = stats.ttest_rel(cs, cc)
print(f"paired t-test soft vs crisp accuracy: diff {st.mean([a - b for a, b in zip(soft, crisp)]):.2f} points, t={t.statistic:.2f}, p={t.pvalue:.4f}")
print(f"paired t-test soft vs crisp label changes: diff {st.mean([a - b for a, b in zip(cs, cc)]):.2f}, t={t2.statistic:.2f}, p={t2.pvalue:.4f}")
print("noise sweep (default seed):")
for fl, r in sweep.items(): print(f"  {fl:2d} deg  first {r['old']['frame']:.1f}  crisp {r['crisp']['frame']:.1f}  soft {r['soft']['frame']:.1f}")
json.dump({"runs": runs, "summary": summary, "ttest_accuracy": [t.statistic, t.pvalue], "ttest_changes": [t2.statistic, t2.pvalue],
           "sweep": sweep}, open(os.path.join(ROOT, "bench", "results.json"), "w"), indent=1, ensure_ascii=False)
