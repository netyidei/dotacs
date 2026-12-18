# k-NN and RBF-SVM on the app's 39-D hand descriptor for ASLNow, 5-fold stratified CV, and a near-duplicate check.
# ASLNow has no signer IDs, so folds mix people (an optimistic, not a signer-independent, estimate). The check keeps
# one sample per cluster of near-duplicates (single linkage within a letter, distance threshold t) and repeats the
# tests with leave-one-out; the rules need no training and are scored on the same samples.
import json, sys, numpy as np
from scipy.cluster.hierarchy import linkage, fcluster
from sklearn.model_selection import StratifiedKFold, LeaveOneOut, cross_val_predict
from sklearn.neighbors import KNeighborsClassifier
from sklearn.svm import SVC
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
d = json.load(open(sys.argv[1]))
RULE = set("ABCDFGHIKLOSUVWXY")
L = np.array([x[0] for x in d]); X = np.array([x[1] for x in d], float); R = np.array([str(x[2]) for x in d])
svm = lambda: make_pipeline(StandardScaler(), SVC(C=10, gamma="scale"))
pc = lambda a: round(100 * float(a), 1)
out = {}
for name, mask in (("24", np.ones(len(L), bool)), ("17", np.isin(L, list(RULE)))):
    cv = StratifiedKFold(5, shuffle=True, random_state=0)
    for mname, m in (("knn", KNeighborsClassifier(3)), ("svm", svm())):
        out[f"{mname}{name}"] = pc((cross_val_predict(m, X[mask], L[mask], cv=cv) == L[mask]).mean())
m17 = np.isin(L, list(RULE)); X17, L17, R17 = X[m17], L[m17], R[m17]
for t in (0.25, 0.5):
    keep = []
    for lab in np.unique(L17):
        idx = np.where(L17 == lab)[0]; c = fcluster(linkage(X17[idx], "single"), t, "distance")
        keep += [idx[c == k][0] for k in np.unique(c)]
    keep = np.array(keep); Xk, Lk = X17[keep], L17[keep]
    per = [int((Lk == l).sum()) for l in np.unique(Lk)]
    out[f"dedup{t}"] = {"n": len(keep), "median_per_letter": int(np.median(per)),
        "nn1": pc((cross_val_predict(KNeighborsClassifier(1), Xk, Lk, cv=LeaveOneOut()) == Lk).mean()),
        "svm": pc((cross_val_predict(svm(), Xk, Lk, cv=LeaveOneOut()) == Lk).mean()),
        "rules": pc((R17[keep] == Lk).mean())}
print("RESULT " + json.dumps(out))
