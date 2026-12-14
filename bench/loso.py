# Leave-one-signer-out (LOSO) baselines on the 39-D hand descriptor dumped by signers.mjs.
# For each simulated signer: train on the taught frames of the other five signers, test on this signer's test frames
# (single frames, no temporal filter). Also: the same classifiers trained on the signer's own taught frames.
# Usage:  DUMP=/tmp/en node bench/signers.mjs en  &&  python3 bench/loso.py /tmp/en
import json, sys
import numpy as np
from sklearn.neighbors import KNeighborsClassifier
from sklearn.svm import SVC
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline

pre = sys.argv[1]
def load(part):
    m = json.load(open(f"{pre}.{part}.json"))
    X = np.fromfile(f"{pre}.{part}.f32", dtype=np.float32).reshape(-1, m["dim"])
    return X, np.array(m["signer"]), np.array(m["label"])
Xa, Sa, Ya = load("teach")
Xt, St, Yt = load("test")
models = {
    "knn": lambda: KNeighborsClassifier(n_neighbors=3),
    "svm": lambda: make_pipeline(StandardScaler(), SVC(kernel="rbf", C=10, gamma="scale")),
}
out = {}
for name, mk in models.items():
    loso_ok = own_ok = n = 0
    for s in np.unique(St):
        te = St == s
        m = mk().fit(Xa[Sa != s], Ya[Sa != s]); loso_ok += (m.predict(Xt[te]) == Yt[te]).sum()
        m = mk().fit(Xa[Sa == s], Ya[Sa == s]); own_ok += (m.predict(Xt[te]) == Yt[te]).sum()
        n += te.sum()
    out[f"loso_{name}"] = 100 * loso_ok / n
    out[f"own_{name}"] = 100 * own_ok / n
for k, v in out.items(): print(f"{k:10s} {v:.1f}% of {len(Yt)} frames")
print("RESULT " + json.dumps({"test": "loso", **out}))
