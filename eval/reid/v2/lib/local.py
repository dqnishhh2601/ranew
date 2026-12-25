"""B4 — cheap local evidence for a (query, reference) pair, computed for shortlisted identities only.

Two kinds, both on the app's cat crop (the "foreground crop"):
  orb     OpenCV ORB keypoints, Hamming matching with a ratio test, then a RANSAC similarity transform; the evidence
          is the number of geometrically consistent inliers. Dropped (no evidence) for plain coats with too few keypoints.
  tokens  the 16×16 patch tokens that the DINOv2 encoder already produces in the same forward pass as the global
          vector (no second model): mutual nearest neighbours between the two token grids, restricted to foreground
          tokens. Costs one 256×256 matrix product per pair.
Pair results are cached under .data/reid/work/v2/local/.
"""
import json, os
import numpy as np
from pyenv import V2WORK, WORK, app_input, read_json, write_json
import cv2

ORB_PARAMS = {"max_edge": 384, "nfeatures": 800, "ratio": 0.8, "ransac_px": 6.0, "min_keypoints": 40, "min_matches": 8}
TOKEN_PARAMS = {"min_sim": 0.5, "foreground": "first principal component of the image's own patch tokens, sign set by the central 6×6 patches"}


class TokenStore:
    def __init__(self, pool, encoder="dinov2-small.fp32", view="crop"):
        base = os.path.join(V2WORK, "tok", pool, f"{encoder}.{view}")
        meta = read_json(base + ".keys.json")
        self.keys = {k: i for i, k in enumerate(meta["keys"])}
        self.n, self.dim, self.grid = meta["grid"] ** 2, meta["dim"], meta["grid"]
        self.mm = np.memmap(base + ".i8", dtype=np.int8, mode="r", shape=(len(self.keys), self.n, self.dim))
        self._fg = {}

    def get(self, key):
        t = np.asarray(self.mm[self.keys[key]], dtype=np.float32)
        t /= (np.linalg.norm(t, axis=1, keepdims=True) + 1e-6)
        return t

    def fg(self, key):
        """Foreground mask [n] (bool). The first principal component of DINOv2 patch tokens separates the subject from
        its surroundings; its sign is fixed so that the central patches (the cat fills the crop) count as foreground."""
        if key not in self._fg:
            t = self.get(key)
            c = t - t.mean(0, keepdims=True)
            # power iteration for the first right-singular vector
            v = np.ones(self.dim, dtype=np.float32) / np.sqrt(self.dim)
            for _ in range(12):
                v = c.T @ (c @ v); v /= (np.linalg.norm(v) + 1e-9)
            p = (c @ v).reshape(self.grid, self.grid)
            a, b = self.grid // 2 - 3, self.grid // 2 + 3
            if p[a:b, a:b].mean() < 0:
                p = -p
            m = (p > 0).reshape(-1)
            if m.sum() < 16:  # degenerate: keep everything
                m = np.ones(self.n, dtype=bool)
            self._fg[key] = m
        return self._fg[key]


def token_pair(store_q, kq, store_r, kr):
    Tq, Tr = store_q.get(kq), store_r.get(kr)
    mq, mr = store_q.fg(kq), store_r.fg(kr)
    S = Tq @ Tr.T
    def mnn(Sx):
        a = Sx.argmax(1); b = Sx.argmax(0)
        i = np.arange(Sx.shape[0])
        ok = b[a] == i
        v = Sx[i, a]
        strong = ok & (v >= TOKEN_PARAMS["min_sim"])
        return int(strong.sum()), float(v[strong].sum())
    n_all, s_all = mnn(S)
    Sf = S[mq][:, mr]
    n_fg, s_fg = mnn(Sf)
    cham = 0.5 * (float(Sf.max(1).mean()) + float(Sf.max(0).mean()))
    return {"mnn": n_all, "mnn_fg": n_fg, "mnn_fg_sum": round(s_fg, 3), "mnn_fg_share": round(n_fg / max(1, min(int(mq.sum()), int(mr.sum()))), 4), "chamfer_fg": round(cham, 4), "fg_q": int(mq.sum()), "fg_r": int(mr.sum())}


class Orb:
    def __init__(self, pool):
        self.pool = pool
        self.prep = read_json(os.path.join(WORK, "prep", pool, "index.json"))
        self.orb = cv2.ORB_create(nfeatures=ORB_PARAMS["nfeatures"])
        self.clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        self.bf = cv2.BFMatcher(cv2.NORM_HAMMING)
        self._c = {}

    def feats(self, key):
        if key not in self._c:
            img = cv2.imread(app_input(self.pool, key, self.prep), cv2.IMREAD_GRAYSCALE)
            k = ORB_PARAMS["max_edge"] / max(img.shape[:2])
            img = cv2.resize(img, (max(8, round(img.shape[1] * k)), max(8, round(img.shape[0] * k))), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
            kp, des = self.orb.detectAndCompute(self.clahe.apply(img), None)
            self._c[key] = (np.float32([p.pt for p in kp]) if kp else np.zeros((0, 2), np.float32), des)
        return self._c[key]


def orb_pair(orb_q, kq, orb_r, kr):
    pq, dq = orb_q.feats(kq)
    pr, dr = orb_r.feats(kr)
    out = {"kp_q": int(len(pq)), "kp_r": int(len(pr)), "matches": 0, "inliers": 0, "usable": False}
    if dq is None or dr is None or len(pq) < ORB_PARAMS["min_keypoints"] or len(pr) < ORB_PARAMS["min_keypoints"]:
        return out  # plain coat or tiny crop: no local evidence either way
    out["usable"] = True
    good = [m[0] for m in orb_q.bf.knnMatch(dq, dr, k=2) if len(m) == 2 and m[0].distance < ORB_PARAMS["ratio"] * m[1].distance]
    out["matches"] = len(good)
    if len(good) < ORB_PARAMS["min_matches"]:
        return out
    src = np.float32([pq[m.queryIdx] for m in good]); dst = np.float32([pr[m.trainIdx] for m in good])
    M, inl = cv2.estimateAffinePartial2D(src, dst, method=cv2.RANSAC, ransacReprojThreshold=ORB_PARAMS["ransac_px"], maxIters=500, confidence=0.99)
    out["inliers"] = int(inl.sum()) if inl is not None else 0
    return out


class PairCache:
    def __init__(self, name):
        self.path = os.path.join(V2WORK, "local", f"{name}.json")
        self.d = read_json(self.path) if os.path.exists(self.path) else {}
        self.dirty = False

    def get(self, kq, kr, fn):
        k = f"{kq}|{kr}"
        if k not in self.d:
            self.d[k] = fn(); self.dirty = True
        return self.d[k]

    def save(self):
        if self.dirty:
            write_json(self.path, self.d, indent=0); self.dirty = False
