"""B1 — find the cat's face inside the app's cat crop with OpenCV's frontal cat-face Haar cascade (BSD-licensed,
CPU only, 0.4 MB). Parameters were fixed before any result was seen. Writes a face crop (with a margin that keeps
the ears) where one is found; photographs without a detected face simply have no face view.
  python eval/reid/v2/b1-face.py --partition dev|final|holdout
Output: .data/reid/work/v2/face/<pool>/<key>.face.jpg and index.json (box, count); nothing is written to the repository.
"""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
from pyenv import V2WORK, WORK, app_input, manifest_path, pool_arg, read_json, write_json
import cv2

PARAMS = {"cascade": "haarcascade_frontalcatface_extended.xml", "max_edge": 512, "scaleFactor": 1.1, "minNeighbors": 4, "min_size_share_of_short_side": 0.15, "margin": 0.25}
pool = pool_arg()
manifest = read_json(manifest_path(pool))
prep = read_json(os.path.join(WORK, "prep", pool, "index.json"))
out_dir = os.path.join(V2WORK, "face", pool)
cascade = cv2.CascadeClassifier(os.path.join(cv2.data.haarcascades, PARAMS["cascade"]))
index, t_all = {}, []
for it in sorted(manifest["items"], key=lambda i: i["key"]):
    key = it["key"]
    img = cv2.imread(app_input(pool, key, prep))
    H, W = img.shape[:2]
    k = min(1.0, PARAMS["max_edge"] / max(H, W))
    small = cv2.resize(img, (round(W * k), round(H * k))) if k < 1 else img
    grey = cv2.equalizeHist(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY))
    t0 = time.perf_counter()
    m = max(24, int(PARAMS["min_size_share_of_short_side"] * min(grey.shape[:2])))
    faces = cascade.detectMultiScale(grey, scaleFactor=PARAMS["scaleFactor"], minNeighbors=PARAMS["minNeighbors"], minSize=(m, m))
    t_all.append((time.perf_counter() - t0) * 1000)
    if len(faces) == 0:
        index[key] = {"faces": 0}
        continue
    x, y, w, h = max(faces, key=lambda f: f[2] * f[3]) / k  # the largest face
    mx, my = w * PARAMS["margin"], h * PARAMS["margin"]
    x0, y0, x1, y1 = int(max(0, x - mx)), int(max(0, y - my)), int(min(W, x + w + mx)), int(min(H, y + h + my))
    dest = os.path.join(out_dir, f"{key}.face.jpg")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    cv2.imwrite(dest, img[y0:y1, x0:x1], [cv2.IMWRITE_JPEG_QUALITY, 92])
    index[key] = {"faces": int(len(faces)), "box": [x0, y0, x1, y1], "crop_w": W, "crop_h": H, "face_share_of_crop_area": round(((x1 - x0) * (y1 - y0)) / (W * H), 4)}
t_all.sort()
write_json(os.path.join(out_dir, "index.json"), {"params": PARAMS, "median_ms": round(t_all[len(t_all) // 2], 1), "p90_ms": round(t_all[int(len(t_all) * 0.9)], 1), "items": index}, indent=0)
found = sum(1 for v in index.values() if v["faces"])
print(f"[face:{pool}] {found}/{len(index)} photographs with a detected face; median {t_all[len(t_all)//2]:.0f} ms")
