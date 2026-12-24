# Limitations

Read this with `report.md`. It says what the evaluation cannot tell you.

## What transfers to community cats in Yishun, and what does not

**Transfers**

- The pipeline measured is the app's own: the same sanitise step, detector, crop, encoder and ranking rule, imported from the app's source.
- The mechanism: matching a new photograph to reference photographs taken on a different occasion, among dozens of other cats, and declining to suggest a cat that is not in the gallery.
- The order of the models and the effect of cropping, of the reference cap and of quantisation. These are properties of the encoders and are unlikely to reverse on other cats.
- The time and memory ordering of the models on a CPU.

**Does not transfer**

- **The cats.** These are shelter cats and pet cats photographed in and around Taipei. Not one is a Yishun community cat. The mix of coats differs, and a neighbourhood colony often has related cats that look alike, which is harder than a random draw of cats.
- **The photographs.** Enrolled cats here are mostly pet cats photographed indoors at close range by their owners. Community cats are photographed outdoors, from farther away, at dusk or at night, partly hidden, wet, or moving. Expect lower scores and more photographs in which the detector finds no cat.
- **The stored mean vector.** The primary configuration subtracts a mean feature vector estimated on 648 photographs of this dataset. On development data that looked better than the plain feature (cross-validated known top-3 after abstention 28.0% against 17.3%). On the final partition it was not better (20.5% against 23.3%, intervals overlapping almost entirely). The development advantage did not replicate, so there is no evidence here for adopting it, and none at all for outdoor photographs in Yishun.
- **The thresholds.** The floor, strong and margin values are cosine similarities tuned to this dataset's score distribution. A floor set to let 5% of development unknown cats through let 10.8% of final unknown cats through (10 of 93; interval 5.4% to 17.2%), so even within this dataset the setting is only roughly stable. They are a starting point for the app, not a calibrated setting for Yishun. They should be re-checked on photographs of the real cats once neighbours have contributed enough of them.
- **The gallery size.** Results are for a gallery of about 85 cats. A neighbourhood with far more enrolled cats gives more chances for a wrong cat to score highly; one with fewer is easier.
- **Time.** Nothing here spans months or years. A cat that loses an ear tip, gains weight, changes coat with the season or is injured is not represented.

So the gate results say that the feature does or does not work on an independent, public, individually labelled set of cats. They do not say that it works at that level in Yishun.

## Weaknesses of the test itself

- **Small sample.** About 25 enrolled cats and about 75 known queries per partition. The bootstrap intervals are wide. A gate passed or missed by a few points could go the other way on another sample.
- **Sessions were annotated by eye.** The dataset has no EXIF, no original file names and no timestamps. A capture session was defined as one visible setting on one occasion and marked from contact sheets before any model was run. Two photographs from the same day in different rooms count as different sessions; the same sofa on two different days counts as one. When unsure, sessions were merged. This is stricter than nothing and weaker than real timestamps: a query can still come from the same home, with the same lighting and camera, as a reference.
- **Enrolled cats are not a random sample of the dataset.** A cat can only be enrolled if it has at least two sessions. Shelter cats were photographed in one visit to one cage, so almost all of them are distractors or unknown cats. Enrolled cats are almost all owner-photographed pets (identity folders from `0286` upward). A second sampling round restricted to that range was added, before any model was run, because the first round gave too few cats with two sessions.
- **Queries are easier than the unknowns in one respect and harder in another.** Known queries are pet photographs; unknown queries are a mix of shelter and pet photographs (one photograph each, drawn at random from the whole dataset). A threshold tuned on this mix may behave differently when every photograph comes from the same streets.
- **Label noise remains.** Thirty-five identity folders were excluded because they share byte-identical photographs with another folder. A cat filed under two folder numbers WITHOUT any shared file cannot be detected; such a pair would show up as a "wrong" match or a "false" suggestion that is in fact correct. At least one photograph (`0437/0437_019`) appears to show a different cat from the rest of its folder and was kept. Several shelter photographs show cage-mates in the frame. Nothing was removed for these reasons after seeing results.
- **Detector assumptions.** The app refuses to compare a photograph in which it finds no cat unless the person insists, and asks the person to pick when it finds several. The evaluation always compares (whole frame, or the most confident box). The counts are in the report.
- **One photograph per unknown cat.** The unknown false-suggestion rate is per photograph of a never-seen cat. It says nothing about a persistent look-alike that would be suggested every time.
- **Thresholds chosen on about 170 development queries.** The floor is set where 5% of development unknowns get a suggestion, which is 4 or 5 photographs. One photograph either way moves the floor.
- **The licence is the uploader's declaration.** Part of the dataset was "collected from social media". No photograph is redistributed here for that reason.

## What the final errors look like (viewed after the final run; nothing was changed or removed)

The ten unknown-cat photographs that were shown a suggestion by the primary configuration were viewed next to the reference that produced the suggestion. This is a description, made after the results were known. No number in `report.md` depends on it.

- In every one of the ten pairs the two cats have the same coat type (tabby with tabby, black-and-white with black-and-white, black with black, ginger with ginger, ginger-and-white with ginger-and-white, long-haired grey with long-haired grey, colour-point with colour-point).
- In six of the ten the setting is also alike: the same kind of pink wire shelter cage (`0055`→`0145`, `0231`→`0249`, `0241`→`0249`, `0263`→`0267`), the same yellow shelf (`0128`→`0131`), or what may be the same home (`0155`→`0154`: a similar picture hangs on the wall in both).
- For `0128`→`0131` the two photographs may show one cat filed under two folder numbers. That cannot be settled from the photographs, so it is counted as an error.

So the errors are look-alikes, often in look-alike surroundings. A general-purpose encoder scores "same coat, same kind of place" about as high as "same cat on another day". A neighbourhood colony, with related cats photographed at the same feeding spots, has exactly this structure.

## Time, memory and ARM64

- Measured on one x64 laptop CPU with no GPU, while other heavy programs were running. Absolute times are pessimistic and noisy.
- **Nothing was run on ARM64.** Support was checked from package metadata only (the installed `onnxruntime-node` package contains a `linux/arm64` binary and `sharp` lists linux-arm64 packages). Speed and memory on an Oracle Ampere instance are unmeasured.
- Peak RSS is for one process holding the detector and one encoder. It does not include the web server or the database.

## What was not done

- PCA whitening of the feature was measured on development data and separates known from unknown cats better, but a threshold for it cannot be set from this development partition (see `model-comparison.md`). It was not frozen and has no final-partition result.
- The quantised DINOv2 export matched the float one on development data. It was not run on the final partition.
- No fine-tuning or metric learning on cat identities. Every encoder is a general-purpose pretrained model used as published.
- No test-time augmentation, no re-ranking, no averaging over several query photographs.
- No larger encoders (ViT-B/14 and above), by design: the app must run on a small free-tier CPU instance.
- No evaluation on the team's own Yishun photographs. They were not examined here; this evaluation used only the public dataset.
