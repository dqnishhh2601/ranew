// Image-quality measurements for Identify. Pure arithmetic on pixel arrays: the caller decodes the image (the app
// uses sharp) and passes 8-bit greyscale pixels, so the same code runs in the evaluation and in the app.
//
// What it is for: refuse only what cannot be compared at all, and give optional capture advice for the rest.
// What it must not do: treat a dark or soft-furred cat as a bad photograph. Sharpness is therefore measured
// RELATIVE to the picture's own contrast (a sharp black cat has small absolute edges but large relative ones), and
// darkness is judged on the brightest part of the whole frame, never on the cat crop.

export interface Grey { data: Uint8Array | Uint8ClampedArray | Buffer; width: number; height: number }

export interface QualityMeasures {
  /** Variance of a 4-neighbour Laplacian on the crop (the app's existing `sharpness()` measure, on the cat crop). */
  lapVar: number;
  /** lapVar divided by the crop's intensity variance: edge energy relative to contrast. */
  relSharp: number;
  /** Mean brightness of the crop, 0-255 (reported only; a dark coat is not a fault). */
  cropMean: number;
  /** 95th percentile of brightness over the WHOLE frame. */
  frameP95: number;
  /** 5th percentile of brightness over the whole frame. */
  frameP5: number;
  /** Shorter side of the cat crop in pixels (after the app's 1280-pixel sanitise step). */
  subjectShortSide: number;
  /** Cat crop area as a share of the frame, 0-1. */
  subjectShare: number;
}

export function laplacianVariance(g: Grey): { lapVar: number; variance: number; mean: number } {
  const { data, width: w, height: h } = g;
  let sum = 0, sq = 0, n = 0, isum = 0, isq = 0;
  for (let i = 0; i < data.length; i++) { isum += data[i]; isq += data[i] * data[i]; }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const v = data[i - w] + data[i + w] + data[i - 1] + data[i + 1] - 4 * data[i];
    sum += v; sq += v * v; n++;
  }
  const mean = isum / (data.length || 1);
  const m = sum / (n || 1);
  return { lapVar: sq / (n || 1) - m * m, variance: isq / (data.length || 1) - mean * mean, mean };
}

export function percentile(g: Grey, p: number): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.data.length; i++) hist[g.data[i]]++;
  const target = p * g.data.length;
  let acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v; }
  return 255;
}

/**
 * `crop` and `frame` are greyscale copies resized to fit inside 256×256 (sharp: .greyscale().resize(256, 256, { fit: "inside" })).
 * `cropPx` and `framePx` are the pixel sizes of the cat crop and of the sanitised frame.
 */
export function measureQuality(crop: Grey, frame: Grey, cropPx: { width: number; height: number }, framePx: { width: number; height: number }): QualityMeasures {
  const l = laplacianVariance(crop);
  return {
    lapVar: l.lapVar,
    relSharp: l.lapVar / (l.variance + 25),
    cropMean: l.mean,
    frameP95: percentile(frame, 0.95),
    frameP5: percentile(frame, 0.05),
    subjectShortSide: Math.min(cropPx.width, cropPx.height),
    subjectShare: (cropPx.width * cropPx.height) / (framePx.width * framePx.height || 1),
  };
}

export interface QualityLimits { minSubjectShortSide: number; minRelSharp: number; minFrameP95: number; maxFrameP5: number; adviseSubjectShortSide: number; adviseRelSharp: number }
export type QualityIssue = "subject_too_small" | "too_blurred" | "too_dark" | "washed_out";
export type QualityAdvice = "move_closer_or_crop" | "hold_steady" | "more_light";
export interface QualityVerdict { assessable: boolean; issues: QualityIssue[]; advice: QualityAdvice[] }

/**
 * Hard refusals are deliberately few and extreme; everything else is advice that never blocks a comparison.
 * The limits are in constants.ts (QUALITY_LIMITS) and were fixed on development photographs.
 */
export function judgeQuality(m: QualityMeasures, lim: QualityLimits): QualityVerdict {
  const issues: QualityIssue[] = [];
  if (m.subjectShortSide < lim.minSubjectShortSide) issues.push("subject_too_small");
  if (m.relSharp < lim.minRelSharp) issues.push("too_blurred");
  if (m.frameP95 < lim.minFrameP95) issues.push("too_dark");
  if (m.frameP5 > lim.maxFrameP5) issues.push("washed_out");
  const advice: QualityAdvice[] = [];
  if (!issues.includes("subject_too_small") && m.subjectShortSide < lim.adviseSubjectShortSide) advice.push("move_closer_or_crop");
  if (!issues.includes("too_blurred") && m.relSharp < lim.adviseRelSharp) advice.push("hold_steady");
  if (!issues.includes("too_dark") && m.frameP95 < lim.minFrameP95 * 2) advice.push("more_light");
  return { assessable: issues.length === 0, issues, advice };
}
