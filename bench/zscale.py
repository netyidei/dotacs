# Label-free estimate of the depth scale of image landmarks: finger bones have a fixed 3-D length, so the right
# z scale is the one that makes bone lengths (relative to the hand's own mean bone length) vary least across samples.
# usage: python3 bench/zscale.py <ASLNow folder> [W H]
import json, glob, sys, os, numpy as np
W, H = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 else (640, 480)
BONES = [(0,1),(1,2),(2,3),(3,4),(0,5),(5,6),(6,7),(7,8),(5,9),(9,10),(10,11),(11,12),(9,13),(13,14),(14,15),(15,16),(13,17),(0,17),(17,18),(18,19),(19,20)]
P = []
for f in glob.glob(os.path.join(sys.argv[1], "[A-Z]", "*.json")):
    d = json.load(open(f)); P.append([[q["x"] * W, q["y"] * H, (q.get("z") or 0) * W] for q in d])
P = np.array(P)
def spread(s):
    Q = P * np.array([1, 1, s]); L = np.stack([np.linalg.norm(Q[:, a] - Q[:, b], axis=1) for a, b in BONES], 1)
    L = L / L.mean(1, keepdims=True); return float((L.std(0) / L.mean(0)).mean())
grid = np.round(np.arange(0.0, 4.01, 0.1), 2); v = [spread(s) for s in grid]
best = float(grid[int(np.argmin(v))])
print("RESULT " + json.dumps({"zscale": best, "cv_at_best": round(min(v), 4), "cv_at_1": round(spread(1.0), 4), "cv_at_0": round(spread(0.0), 4)}))
