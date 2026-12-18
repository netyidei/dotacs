# Real-landmark check on ASLNow. Fetch the data once:
#   git clone https://huggingface.co/datasets/sid220/asl-now-fingerspelling /tmp/aslnow   (revision 9b3c96a, the latest)
# then: python3 bench/realdata_run.py /tmp/aslnow   -> bench/results_real.json   (about 10 minutes)
import json, os, subprocess, sys, tempfile, math
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data = sys.argv[1]
vec = os.path.join(tempfile.mkdtemp(), "vec.json")
def result(cmd, env=None):
    out = subprocess.run(cmd, cwd=ROOT, env={**os.environ, **(env or {})}, capture_output=True, text=True, check=True).stdout
    return [json.loads(l[7:]) for l in out.splitlines() if l.startswith("RESULT ")][-1]
def wilson(p, n, z=1.96):
    p /= 100; c = (p + z * z / (2 * n)) / (1 + z * z / n); h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [round(100 * (c - h), 1), round(100 * (c + h), 1)]
zs = result(["python3", "bench/zscale.py", data])
R = {"zscale_estimate": zs,
     "main": result(["node", "bench/realdata.mjs", data], {"DUMP": vec}),
     "wide": result(["node", "bench/realdata.mjs", data, "1280", "720"]),
     "zcorrected": result(["node", "bench/realdata.mjs", data], {"ZSCALE": str(zs["zscale"])}),
     "fuse_w0_l1": result(["node", "bench/realdata.mjs", data], {"FUSE": '{"ruleWeight":0,"suppress":1}'}),
     "fuse_w01_l1": result(["node", "bench/realdata.mjs", data], {"FUSE": '{"ruleWeight":0.1,"suppress":1}'}),
     "baselines": result(["python3", "bench/realdata_ml.py", vec]),
     # the simulator fed the same way as ASLNow (image landmarks only), default seed, 60 hands per sign
     "sim_world": result(["node", "bench/noisy.mjs", "60"]),
     "sim_image": result(["node", "bench/noisy.mjs", "60"], {"INPUT": "image"}),
     "sim_image_z05": result(["node", "bench/noisy.mjs", "60"], {"INPUT": "image", "ZSCALE": "0.5"}),
     "sim_image_z0": result(["node", "bench/noisy.mjs", "60"], {"INPUT": "image", "ZSCALE": "0"})}
n = R["main"]["n_rule"]
R["wilson95"] = {k: wilson(R["main"][k], n) for k in ("old", "rules", "typed", "teach_rule17")}
R["wilson95"].update({k: wilson(R["baselines"][k], n) for k in ("knn17", "svm17")})
R["wilson95"]["fuse_w0_l1"] = wilson(R["fuse_w0_l1"]["teach_rule17"], n)
json.dump(R, open(os.path.join(ROOT, "bench", "results_real.json"), "w"), indent=1)
m, b = R["main"], R["baselines"]
print(f"ASLNow {m['n_samples']} samples; 17 letters ({n}): first version {m['old']}%, rules {m['rules']}% {R['wilson95']['rules']}, Teach {m['teach_rule17']}% (w=0,l=1: {R['fuse_w0_l1']['teach_rule17']}%), k-NN {b['knn17']}%, SVM {b['svm17']}%")
print(f"depth x{zs['zscale']}: rules {R['zcorrected']['rules']}%; simulator 17 letters world {R['sim_world']['neu']['frame17']:.1f}, image {R['sim_image']['neu']['frame17']:.1f}, z*0.5 {R['sim_image_z05']['neu']['frame17']:.1f}, z=0 {R['sim_image_z0']['neu']['frame17']:.1f}")
print("dedup", b["dedup0.25"], b["dedup0.5"])
