"""Shared paths and guards for the Python side of eval/reid/v2 (offline evaluation only; nothing here ships)."""
import hashlib, json, os, sys

ROOT = os.getcwd()
CV4 = os.path.join(ROOT, ".data", "reid", "pydeps", "cv4")  # OpenCV 4.12 (has the cat-face cascade); see licences.md
if os.path.isdir(CV4) and CV4 not in sys.path:
    sys.path.insert(0, CV4)
WORK = os.path.join(ROOT, ".data", "reid", "work")
V2WORK = os.path.join(WORK, "v2")
V2 = os.path.join(ROOT, "eval", "reid", "v2")
EVID = os.path.join(ROOT, "docs", "evidence", "reid-v2")
HOLDOUT_MANIFEST = os.path.join(V2, "manifests", "manifest.holdout.json")


def read_json(p):
    with open(p, "r", encoding="utf8") as f:
        return json.load(f)


def write_json(p, obj, indent=1):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf8", newline="\n") as f:
        json.dump(obj, f, indent=indent, ensure_ascii=False)
        f.write("\n")


def manifest_path(pool):
    return HOLDOUT_MANIFEST if pool == "holdout" else os.path.join(ROOT, "eval", "reid", "manifests", f"manifest.{pool}.json")


def assert_holdout_open():
    """Same guard as lib/lock.ts: the holdout stays closed until frozen-v2.json names the locked manifest."""
    fz = os.path.join(V2, "frozen-v2.json")
    if not os.path.exists(fz):
        raise SystemExit("The holdout is closed: eval/reid/v2/frozen-v2.json does not exist yet.")
    with open(HOLDOUT_MANIFEST, "rb") as f:
        sha = hashlib.sha256(f.read()).hexdigest()
    lock = read_json(os.path.join(V2, "holdout-lock.json"))
    if sha != lock["manifest_sha256"] or read_json(fz)["holdout_manifest_sha256"] != sha:
        raise SystemExit("frozen-v2.json does not name the locked holdout manifest.")


def pool_arg(argv=None):
    argv = argv or sys.argv
    p = argv[argv.index("--partition") + 1] if "--partition" in argv else None
    if p not in ("dev", "final", "holdout"):
        raise SystemExit("pass --partition dev | final | holdout")
    if p == "holdout":
        assert_holdout_open()
    return p


def app_input(pool, key, prep_index):
    return os.path.join(WORK, "prep", pool, f"{key}.{'crop' if prep_index[key]['usedCrop'] else 'full'}.jpg")
