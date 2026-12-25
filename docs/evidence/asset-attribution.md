# Assets, models and licences

Nothing here was purchased. Licences are as stated by each source at download time (23–24 December 2026); they were not independently verified beyond reading the source's own metadata.

## Added for the Yishun release

### The team's three photographs: rights NOT yet confirmed

Three photographs supplied by the team are the only pictures of the demo cats Ginger, Oreo and Kopi, and one of
them is the picture on the welcome screen.

| Demo cat | What the photograph shows | Where the processed copy is |
|---|---|---|
| Ginger | A ginger cat lying on a corridor floor behind bars | `assets/team/`, `public/entry/` (welcome picture) |
| Oreo | A long-haired black-and-white cat sitting on a tiled floor, wearing a tag | `assets/team/` |
| Kopi | A brown tabby crouching on a lift floor | `assets/team/` |

- **Before any public release the team must confirm who took each photograph and that it may be published.**
  Nothing has been published. Until that is confirmed they are for the private demo only
  (`assets/team/manifest.json`, field `rights`).
- Only processed copies are in the repository: cropped, re-encoded, with no EXIF, XMP or IPTC
  (`npm run verify`, step "photos", checks this). The unprocessed originals are kept outside version control.
- Crops keep the tag's text and the lift's fittings out of the small sizes. Crop positions per use (avatar,
  card, hero) are in the manifest.
- The names and care histories are fictional. Nothing in the app or this repository says these animals are
  strays, live in Yishun, are lost or have a medical condition.
- A fourth image, a hand-drawn sketch, was used only as a layout reference. It is not in the repository.
- The stock folders `assets/cats/known/{ginger,oreo,kopi}` show **different animals** and are no longer
  enrolled for those names. They are used only as "a cat that is not in the neighbourhood" in tests.

### Map

`public/map/yishun.json` is a simplified drawing built offline by `scripts/map/build-yishun.ts` from an
OpenStreetMap extract (Overpass API, data as of 24 December 2026). © OpenStreetMap contributors, Open Database
Licence 1.0. The credit "© OpenStreetMap" is on the map at all times. No map tiles, keys or third-party map
services are used when the app runs.

### Recognition test data (not in this repository)

Cat Individual Images, collected by Tzu-Yuan Lin and published on Kaggle by KUAN-TING (`timost1234`), CC BY 4.0
as declared by the uploader. Used only to measure photo matching. No photograph from it is stored or
redistributed here; `docs/evidence/reid/dataset-and-licence.md` has the details and the caveat that part of it
was collected from social media.

## Photographs (stock, from the original build)

79 photographs of cats (and three non-cat or multi-cat "negative" images) from Wikimedia Commons, used as the demo gallery and as the evaluation fixture. The full per-file table — title, author, licence, source URL — is in [`assets/cats/ATTRIBUTION.md`](../../assets/cats/ATTRIBUTION.md), and the machine-readable copy is `assets/cats/manifest.json`.

| Licence | Files |
|---|---|
| CC BY (2.0 / 3.0 / 4.0) | 40 |
| CC BY-SA (2.0 / 3.0 / 4.0) | 33 |
| CC0 | 5 |
| Public domain | 1 |

Things to know before reusing them:

- The demo names (Mochi, Oreo, Kopi, Ginger, Pepper, Kaya) are **fictional labels**. The photographs show other people's cats; nothing in the app's fictional care history is true of those animals.
- Files were resized on download. In the app, uploads are re-encoded and cropped to thumbnails. Under CC BY-SA, adapted versions must carry the same licence: if the demo gallery is redistributed, redistribute those images under CC BY-SA with the attribution table.
- `lookalike/tuxedo_L1_02.jpg` is marked public domain by Commons without a licence URL.
- One file (`known/oreo/oreo_04.jpg`) shows people in the background and one (`known/kaya/kaya_04.jpg`) shows signage. Both are excluded from the seeded demo gallery and used only as evaluation queries (`assets/cats/roles.json`).
- 31 of the files still carry camera EXIF (none carry GPS). The app strips metadata from every stored copy; the originals in `assets/` are untouched.

## Models (downloaded unmodified, run locally)

| Use | Model | Format | Licence (as stated on the model card) |
|---|---|---|---|
| Image embedding | `facebook/dinov2-small` via `Xenova/dinov2-small` | ONNX fp32, 85 MB | Apache-2.0 |
| Object detection (cat / person / benign objects) | `hustvl/yolos-tiny` via `Xenova/yolos-tiny` | ONNX fp32, 26 MB | Apache-2.0 |
| Speech to text | `openai/whisper-base.en` via `onnx-community/whisper-base.en` | ONNX 8-bit, 76 MB | Apache-2.0 on the ONNX repository; the original Whisper code and weights are MIT |
| Text generation | `Qwen/Qwen2.5-0.5B-Instruct` via `onnx-community/Qwen2.5-0.5B-Instruct` | ONNX 4-bit, ~760 MB folder | Apache-2.0 |

Weights are fetched by `npm run models:pull` into `.models/` (git-ignored) and are not redistributed in this repository.

## Fonts and icons

| Asset | Source | Licence |
|---|---|---|
| Fredoka (titles, buttons, name plates and tab labels). Body text uses the device's own system font. Fredoka replaced Bricolage Grotesque in the Map & Collect redesign; the old package was removed | `@fontsource-variable/fredoka` npm package, self-hosted — no request to a font CDN | SIL Open Font License 1.1 |
| Icons, including the cat outline used as the app mark | `lucide-react` | ISC |

## Test fixtures made for this project

- `tests/fixtures/gps-tagged.jpg` — generated by `scripts/make-gps-fixture.ts`; coordinates are an arbitrary point in the sea.
- `tests/fixtures/voice-fed-mochi.wav` — synthetic speech from the Windows built-in voice ("Microsoft David"), generated locally. It is a synthetic voice, not a person; real accents, outdoor noise and phone microphones were **not** tested.
- `eval/smartlog-phrases.json` — 40 phrases written and annotated by the developer.
