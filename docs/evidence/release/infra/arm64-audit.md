# ARM64 viability audit

**Read on 24 December 2026.** Target: Ubuntu 24.04 on an Oracle Ampere A1 instance (linux, arm64, glibc 2.39).

## What this audit is, and what it is not

**Nothing in this project has been executed on ARM64.** The machine it was developed on is Windows x64
and has neither Docker nor QEMU, so no ARM64 process could be started. This audit only establishes that
a linux-arm64 (glibc) build of every native dependency **exists at the version locked in
`package-lock.json`**. Whether those builds install, load and produce correct results on the real host
is **UNVERIFIED** until someone runs the first deploy there.

How each row was checked:

- **lock**: the entry in `package-lock.json` (its `os`, `cpu` and `libc` fields and version);
- **registry**: `npm view <package>@<locked version>` confirmed that exact version is published with
  `os: linux`, `cpu: arm64` (and `libc: glibc` where the package declares one);
- **tarball**: the files inside the package as installed in this repository's `node_modules` were inspected.

## Needed on the server at run time

| Dependency | Locked version | linux-arm64 (glibc) build | How checked | Notes |
|---|---|---|---|---|
| `sharp` (image resizing, EXIF removal) | 0.35.6 | `@img/sharp-linux-arm64` 0.35.6 and `@img/sharp-libvips-linux-arm64` 1.3.5 | lock + registry | Prebuilt; the package states it needs glibc 2.28 or newer and Node 20.9 or newer. Ubuntu 24.04 has glibc 2.39. No compiler needed. |
| `onnxruntime-node` (the inference worker's engine) | 1.30.0 | bundled inside the main package: `bin/napi-v6/linux/arm64/libonnxruntime.so.1` (24.0 MiB) and `onnxruntime_binding.node` | tarball | No separate per-platform package exists. Both files were read as binaries: ELF, 64-bit, machine type `0xB7` (AArch64); newest symbol versions referenced are `GLIBC_2.28` and `GLIBCXX_3.4.22`, both older than what Ubuntu 24.04 ships. The package's install script only fetches extra GPU libraries on linux/x64; on arm64 it downloads nothing. CPU execution only. |
| `@huggingface/transformers` | 4.3.2 | pure JavaScript | lock | Pins `onnxruntime-node` 1.30.0 (used under Node) and an `onnxruntime-web` build (WebAssembly; not used by the worker). |
| `next` (compiler and server) | 16.5.3 | `@next/swc-linux-arm64-gnu` 16.5.3; `@next/safe-image-optimization-linux-arm64-gnu` 0.0.5 | lock + registry | Needed for `next build`, which `deploy.sh` runs on the host. |
| `pg` (database client) | 8.23.1 | pure JavaScript | lock | The optional native binding `pg-native` is not installed. |
| `tsx` → `esbuild` | 4.23.16 → 0.28.2 | `@esbuild/linux-arm64` 0.28.2 | lock + registry | Marked as a development dependency, but **required in production**: the worker and the database scripts are TypeScript run through `tsx`. `deploy.sh` therefore runs a full `npm ci`, not `--omit=dev`. |
| Node.js | 24.x | official `linux-arm64` tarball from nodejs.org | not fetched here | `setup.sh` downloads it and checks it against the published SHA-256 list. |
| PostgreSQL | 18 (apt, PGDG) | arm64 packages for Ubuntu 24.04 | not fetched here | See "Database" below. |
| Caddy | Ubuntu's package | arm64 package in Ubuntu 24.04 | not fetched here | |

## Needed only to build (on the host, during `deploy.sh`)

| Dependency | Locked version | linux-arm64 (glibc) build | How checked |
|---|---|---|---|
| `@tailwindcss/oxide` | 4.3.3 | `@tailwindcss/oxide-linux-arm64-gnu` 4.3.3 | lock + registry |
| `lightningcss` | 1.32.0 and 1.33.0 (both appear in the lock) | `lightningcss-linux-arm64-gnu` 1.32.0 and 1.33.0 | lock + registry |

## Not needed on the server

| Dependency | Locked version | linux-arm64 build | Notes |
|---|---|---|---|
| `embedded-postgres` | 18.7.0-beta.19 | `@embedded-postgres/linux-arm64` 18.7.0-beta.19 exists (about 59 MB unpacked, has an install script that restores symlinks, declares no `libc`) | **Version status:** every one of the 185 published versions of this package carries a `-beta` suffix, including the newest (`19.0.0-beta.20`); there is no non-beta release to prefer. It bundles PostgreSQL 18.7 for development and tests only. **Production does not use it:** `setup.sh` installs PostgreSQL from apt, and the admin connection string uses a host alias so the app's scripts never start the bundled server. `npm ci` will still download it on the host as an optional dependency; it is never started. |
| `@playwright/test`, `playwright`, `@axe-core/playwright` | 1.66.1 / 4.14.1 | pure JavaScript; browsers are a separate download | Test tooling. `npm ci` installs the JavaScript only; no browser is downloaded unless someone runs `npx playwright install`, which the deployment never does. |
| `rolldown`, `unrs-resolver` | 1.5.1 / 1.13.0 | `@rolldown/binding-linux-arm64-gnu` 1.5.1, `@unrs/resolver-binding-linux-arm64-gnu` 1.13.0 | Development tooling (marked `dev` in the lock). Installed by `npm ci`, not used by the running app. |
| `fsevents` | 2.3.3 | macOS only | Skipped automatically on Linux. |

musl variants of the same packages are also in the lock; Ubuntu uses glibc, so npm will select the `-gnu`
(or unsuffixed glibc) ones.

## Database

The application's tests ran on PostgreSQL 18 (the bundled 18.7). The migrations use no extensions; the
only built-in beyond the basics is `gen_random_uuid()`, part of core PostgreSQL since version 13.
`setup.sh` installs PostgreSQL 18 from the PostgreSQL project's own apt repository by default so that
production matches what was tested, and creates the database with the same encoding and locale settings
the development database used (UTF-8, builtin `C.UTF-8` provider). Ubuntu 24.04's own PostgreSQL 16 is
offered as an alternative (`RANEW_PG_REPO=ubuntu`); the migrations have **not** been run on 16.

That the PGDG repository carries `postgresql-18` for Ubuntu 24.04 on arm64 was **not checked** from this
machine (no apt here). If it does not, `setup.sh` stops at the install step with apt's own message.

## Model weights

The weights are data files (ONNX), independent of CPU architecture. `deploy.sh` downloads the ones listed in
`RANEW_MODELS` from huggingface.co once and then runs each model once (`worker/pull.ts`). **That run is
the first real test of inference on ARM64**: if ONNX Runtime cannot load or execute a model there, the
deploy stops before anything is switched.

Sizes on disk, measured on the development machine: image embedding 85 MB, cat detector 26 MB, speech
76 MB, language model 757 MB.

## Risks that only a real host can settle

| Risk | Why it is open | What settles it |
|---|---|---|
| ONNX Runtime 1.30.0 loads and runs the four models on Ampere A1 | never executed on ARM64 | the model step of the first `deploy.sh` run |
| Inference speed on 2 OCPUs | all timings in this repository are from an x64 laptop | `scripts/loadtest.ts` against the host |
| Recognition results equal those measured on x64 | floating-point kernels differ between architectures; small numeric differences are expected, different rankings are possible | rerun the identification evaluation on the host |
| `next build` completes within the memory available | the build has only run on a 16 GB x64 machine | the build step of the first deploy (`deploy.sh` warns below 1.5 GiB available) |
| `sharp` output is byte-identical or visually identical | different libvips binary | upload a photo and view it (runbook, "Verification") |
| Memory use of each service | never measured on the target | `ops.sh status` and `loadtest.ts sample` on the host |

## Summary

- Every native dependency has a linux-arm64 glibc build at its locked version: **confirmed** from the
  lock file, the registry and (for ONNX Runtime) the binary itself.
- No dependency needs a compiler, Python or `node-gyp` on the host: **confirmed** from the lock (the only
  install scripts are esbuild's, ONNX Runtime's, embedded-postgres's and protobufjs's, none of which compile).
- The application installs, builds, starts and infers correctly on ARM64: **UNVERIFIED**.
