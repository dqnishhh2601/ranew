// Fixed linear post-processing of an encoder's feature vector: v → unit((v − mean) · W).
//   centre        W = identity (only the mean is removed)
//   pca<k>/<p>    W = the first k principal directions, each divided by (standard deviation ^ p)
//                 p = 1 is full whitening, p = 0.5 is the usual "half" whitening
// The mean and the directions are estimated ONCE, from development reference photographs, and then applied unchanged
// to every other photograph (development queries, the whole final partition, and — if adopted — the app).
// It is an unsupervised statistic of the vectors: no identity label is used to fit it.
import path from "node:path";
import { HERE, WORK, has, readJson, unit, writeJson } from "./common";

export type Post = "none" | "centre" | `pca${number}/${number}`;
export interface Transform { post: Post; dims_in: number; dims_out: number; fitted_on: string; photographs: number; mean: number[]; /** dims_out rows × dims_in columns, already divided by sd^p; absent for "centre". */ matrix?: number[][] }

/** Eigen-decomposition of a symmetric matrix by cyclic Jacobi rotations. Returns eigenvalues (descending) and unit eigenvectors as rows. */
export function symmetricEigen(input: number[][], sweeps = 30, tol = 1e-11): { values: number[]; vectors: number[][] } {
  const n = input.length;
  const a = input.map((r) => Float64Array.from(r));
  const v = Array.from({ length: n }, (_, i) => { const r = new Float64Array(n); r[i] = 1; return r; });
  for (let s = 0; s < sweeps; s++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    if (off < tol) break;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p][q];
        if (Math.abs(apq) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), sn = t * c;
        for (let k = 0; k < n; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - sn * akq; a[k][q] = sn * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - sn * aqk; a[q][k] = sn * apk + c * aqk; }
        // eigenvectors are kept as ROWS of v
        const vp = v[p], vq = v[q];
        for (let k = 0; k < n; k++) { const x = vp[k], y = vq[k]; vp[k] = c * x - sn * y; vq[k] = sn * x + c * y; }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[j][j] - a[i][i]);
  return { values: order.map((i) => a[i][i]), vectors: order.map((i) => Array.from(v[i])) };
}

const eigenCache = new Map<string, { mean: number[]; values: number[]; vectors: number[][] }>();
/** Fit on `data` (rows = photographs). `cacheKey` lets several posts share one eigen-decomposition. */
export function fit(post: Post, data: number[][], fittedOn: string, cacheKey?: string): Transform {
  const d = data[0].length, n = data.length;
  const mean = new Array<number>(d).fill(0);
  for (const r of data) for (let i = 0; i < d; i++) mean[i] += r[i] / n;
  if (post === "none" || post === "centre") return { post, dims_in: d, dims_out: d, fitted_on: fittedOn, photographs: n, mean };
  const m = /^pca(\d+)\/([\d.]+)$/.exec(post);
  if (!m) throw new Error(`unknown post-processing "${post}"`);
  const k = +m[1], power = +m[2];
  let e = cacheKey ? eigenCache.get(cacheKey) : undefined;
  if (!e) {
    const cov = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (const r of data) {
      const x = r.map((y, i) => y - mean[i]);
      for (let i = 0; i < d; i++) { const xi = x[i], row = cov[i]; for (let j = i; j < d; j++) row[j] += xi * x[j]; }
    }
    for (let i = 0; i < d; i++) for (let j = i; j < d; j++) { cov[i][j] /= n - 1; cov[j][i] = cov[i][j]; }
    e = { mean, ...symmetricEigen(cov) };
    if (cacheKey) eigenCache.set(cacheKey, e);
  }
  const matrix = e.vectors.slice(0, k).map((vec, i) => { const sd = Math.sqrt(Math.max(e.values[i], 1e-12)) ** power; return vec.map((x) => +(x / sd).toPrecision(7)); });
  return { post, dims_in: d, dims_out: k, fitted_on: fittedOn, photographs: n, mean: mean.map((x) => +x.toPrecision(7)), matrix };
}

export function apply(t: Transform | null, v: number[]): number[] {
  if (!t || t.post === "none") return v;
  const x = v.map((y, i) => y - t.mean[i]);
  if (!t.matrix) return unit(x);
  return unit(t.matrix.map((row) => { let s = 0; for (let i = 0; i < row.length; i++) s += row[i] * x[i]; return s; }));
}

const safe = (s: string) => s.replace(/[^a-z0-9.+-]+/gi, "_");
/** Work copy (git-ignored) written by the benchmark; the frozen one is copied to eval/reid/transforms by 09-freeze.ts. */
export const transformWorkPath = (encoder: string, view: string, feature: string, post: Post) => path.join(WORK, "transforms", `${safe(`${encoder}.${view}.${feature}.${post}`)}.json`);
export const transformFrozenPath = (encoder: string, view: string, feature: string, post: Post) => path.join(HERE, "transforms", `${safe(`${encoder}.${view}.${feature}.${post}`)}.json`);
export const saveTransform = (file: string, t: Transform) => writeJson(file, t, 0);
export const loadTransform = (file: string): Transform => { if (!has(file)) throw new Error(`transform file missing: ${file}`); return readJson<Transform>(file); };
