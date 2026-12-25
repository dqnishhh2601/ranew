// The head: a fixed linear correction applied to the encoder's vector before it is stored or compared.
// It shrinks the directions in which photographs of ONE cat differ from each other (pose, framing, light), which the
// development data showed to be the main reason a different cat ranked first. Same arithmetic as eval/reid/v2/lib/head.py.
//
// The numbers live in head-v2.json (mean: 384, directions: 64 × 384, gain: 64), fitted on development photographs of a
// public dataset (identity labels only). They are an aggregate: no photograph or per-photograph vector is in the file.
// A vector that went through the head is NOT comparable with one that did not: it needs its own model version tag.

export interface Head { mean: number[]; directions: number[][]; gain: number[]; dims: number }

export function parseHead(json: { mean: number[]; directions: number[][]; gain: number[]; dims: number }): Head {
  if (json.mean.length !== json.dims || json.directions.length !== json.gain.length || json.directions.some((d) => d.length !== json.dims)) throw new Error("head file has the wrong shape");
  return { mean: json.mean, directions: json.directions, gain: json.gain, dims: json.dims };
}

/** vector: the encoder's L2-normalised CLS vector. Returns a new unit vector of the same length. */
export function applyHead(head: Head, vector: ArrayLike<number>): number[] {
  if (vector.length !== head.dims) throw new Error(`head expects ${head.dims} numbers, got ${vector.length}`);
  const x = new Float64Array(head.dims);
  for (let i = 0; i < x.length; i++) x[i] = vector[i] - head.mean[i];
  const y = Float64Array.from(x);
  for (let k = 0; k < head.directions.length; k++) {
    const d = head.directions[k];
    let p = 0;
    for (let i = 0; i < x.length; i++) p += x[i] * d[i];
    const cut = p * (1 - head.gain[k]);
    for (let i = 0; i < y.length; i++) y[i] -= cut * d[i];
  }
  let n = 0;
  for (let i = 0; i < y.length; i++) n += y[i] * y[i];
  n = Math.sqrt(n) || 1;
  return Array.from(y, (v) => v / n);
}
