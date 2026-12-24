// Self-check of lib/transform.ts: the Jacobi eigen-decomposition must reconstruct a random symmetric matrix.
import { rng } from "../lib/common";
import { symmetricEigen } from "../lib/transform";
const r = rng(7), n = 60;
const b = Array.from({ length: n }, () => Array.from({ length: n }, () => r() - 0.5));
const a = b.map((_, i) => b.map((__, j) => b[i].reduce((s, x, k) => s + x * b[j][k], 0)));
const t0 = performance.now();
const { values, vectors } = symmetricEigen(a);
let err = 0, orth = 0;
for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
  let s = 0, o = 0;
  for (let k = 0; k < n; k++) { s += values[k] * vectors[k][i] * vectors[k][j]; o += vectors[i][k] * vectors[j][k]; }
  err = Math.max(err, Math.abs(s - a[i][j])); orth = Math.max(orth, Math.abs(o - (i === j ? 1 : 0)));
}
console.log(`n=${n}: max reconstruction error ${err.toExponential(2)}, max orthogonality error ${orth.toExponential(2)}, descending ${values.every((x, i) => i === 0 || x <= values[i - 1])}, ${(performance.now() - t0).toFixed(0)} ms`);
if (err > 1e-8 || orth > 1e-8) process.exit(1);
