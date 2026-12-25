"""Write integration/parity.json: what the Python evaluation code computes for SYNTHETIC inputs (no photograph is
involved), so that integration/examples.test.ts can check the TypeScript head and decision against it.
  python eval/reid/v2/f03-parity.py
"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import V2, read_json, write_json
from head import apply_head, head_from_json

fz = read_json(os.path.join(V2, "frozen-v2.json"))
head = head_from_json(read_json(os.path.join(V2, "integration", "head-v2.json")))
d = fz["finalist"]["decision"]
g = np.random.default_rng(7)
vectors = []
for _ in range(4):
    x = g.normal(size=len(head["mean"])) * 0.05 + head["mean"]     # near the data mean, like a real encoder vector
    x = (x / np.linalg.norm(x)).astype(np.float32)
    vectors.append({"input": [round(float(v), 6) for v in x], "output": [round(float(v), 6) for v in apply_head(head, x)[0]]})
lin = lambda m, s1, mg: m["weights"][0] * s1 + m["weights"][1] * mg + m["bias"]
decisions = []
for _ in range(400):
    s = np.sort(g.uniform(0.2, 0.95, size=3))[::-1]
    s1, mg = float(s[0]), float(s[0] - s[1])
    open_ = s1 >= d["similarity_floor"] and lin(d["show"], s1, mg) >= d["show_threshold"]
    hl = open_ and d["accept_threshold"] is not None and lin(d["accept"], s1, mg) >= d["accept_threshold"]
    decisions.append({"s": [round(float(v), 6) for v in s], "shown": int((s >= d["similarity_floor"]).sum()) if open_ else 0, "highlighted": bool(hl)})
# keep a balanced handful of each outcome
keep = [x for x in decisions if x["highlighted"]][:15] + [x for x in decisions if x["shown"] and not x["highlighted"]][:15] + [x for x in decisions if not x["shown"]][:15]
write_json(os.path.join(V2, "integration", "parity.json"), {"what": "synthetic inputs and the outputs of eval/reid/v2/lib (head.apply_head, the frozen F1 decision); no photograph or photograph vector", "vectors": vectors, "decisions": keep}, indent=None)
print("parity.json:", len(vectors), "vectors,", len(keep), "decisions", {"highlighted": sum(x["highlighted"] for x in keep), "possible": sum(bool(x["shown"]) and not x["highlighted"] for x in keep), "nothing": sum(not x["shown"] for x in keep)})
