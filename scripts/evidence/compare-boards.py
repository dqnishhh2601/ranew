"""Side-by-side sheets of the three reference boards and the running app, one sheet per board panel.

    python -I scripts/evidence/compare-boards.py <folder with the three board PNGs> <captures folder> <out folder>

Left half of every sheet: one phone panel cut from a board. Right half: the app at 390x844, captured by
`npm run capture:after` (or by the browser tests, for the candidate comparison). The boards were supplied for the
redesign and are not part of the repository, so the sheets are written to a folder that git ignores.
Needs Pillow. Reads images only; runs nothing from the folders it is given.
"""
import os
import sys
from PIL import Image

boards, shots, out = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
H = 844
# panel boxes on the 1817x866 boards, read off the images
PANELS = {
    "C": ("C_Map_and_Collect.png", [(10, 50, 450, 858), (462, 50, 904, 858), (916, 50, 1357, 858), (1369, 50, 1811, 858)]),
    "A": ("A_Neighbourhood_Explorer.png", [(5, 38, 452, 858), (458, 38, 904, 858), (911, 38, 1357, 858), (1363, 38, 1811, 858)]),
    "B": ("B_Field_Journal.png", [(8, 50, 452, 858), (461, 50, 905, 858), (914, 50, 1357, 858), (1366, 50, 1811, 858)]),
}
# which app screen answers which panel: (board, panel index, capture file, short name)
PAIRS = [
    ("C", 0, "20-home-continue.png", "map-with-collection"),
    ("C", 1, "03-scan-is-this.png", "scan-first-encounter"),
    ("C", 2, "06-collection-met.png", "collection-met"),
    ("C", 3, "10-task1-reveal-helping.png", "helping-hand-reveal"),
    ("A", 0, "02-home-invite.png", "map-with-invitation"),
    ("A", 3, "16-task3-reveal-friend.png", "finished-card-reveal"),
    ("B", 1, "candidates.png", "photo-comparison"),
    ("B", 2, "19-collection-friend.png", "collection-with-stamp"),
]
made = []
for board, idx, shot, name in PAIRS:
    src = os.path.join(shots, shot)
    if not os.path.exists(src):
        print("missing capture, skipped:", shot)
        continue
    file, boxes = PANELS[board]
    ref = Image.open(os.path.join(boards, file)).convert("RGB").crop(boxes[idx])
    ref = ref.resize((round(ref.width * H / ref.height), H), Image.LANCZOS)
    app = Image.open(src).convert("RGB")
    app = app.crop((0, 0, min(app.width, 390), min(app.height, H)))
    sheet = Image.new("RGB", (ref.width + 16 + 390, H), "#0d2b2b")
    sheet.paste(ref, (0, 0))
    sheet.paste(app, (ref.width + 16, 0))
    path = os.path.join(out, f"{board}{idx + 1}-{name}.png")
    sheet.save(path)
    made.append(path)
# one overview: the four board C pairs in a row
row = [Image.open(p) for p in made if os.path.basename(p).startswith("C")]
if row:
    over = Image.new("RGB", (sum(i.width for i in row) + 24 * (len(row) - 1), H), "#ffffff")
    x = 0
    for i in row:
        over.paste(i, (x, 0)); x += i.width + 24
    over.save(os.path.join(out, "C-overview.png"))
    made.append(os.path.join(out, "C-overview.png"))
print("\n".join(made))
