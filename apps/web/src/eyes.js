// Pure eye geometry from landmarks: openness per eye, iris positions and gaze.
// "R"/"L" are the person's own right/left eye. Gaze is mirrored like the video:
// +x = looking to your right (screen right), +y = looking up.

// Corners are listed image-left first; lids as [upper, lower] pairs.
const EYE = {
  R: { a: 33, b: 133, lids: [[159, 145], [158, 153], [160, 144]] },
  L: { a: 362, b: 263, lids: [[386, 374], [385, 380], [387, 373]] },
};
const IRIS = [468, 473]; // centres; ring points follow each (+1..+4)

const d2 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const avg = (s, a, b) => ((s[a] ?? 0) + (s[b] ?? 0)) / 2;

/** Raw eye measurements. */
export function measureEyes(lm, w, h, shapes) {
  const P = (i) => [lm[i].x * w, lm[i].y * h];
  const out = {};
  for (const side of ['R', 'L']) {
    const e = EYE[side], A = P(e.a), B = P(e.b);
    const width = d2(A, B) || 1;
    const ear = e.lids.reduce((s, [u, l]) => s + d2(P(u), P(l)), 0) / e.lids.length / width;
    // The iris whose centre is closest to this eye belongs to it (no index assumptions).
    const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    const iris = IRIS.map(P).reduce((best, c) => (d2(c, mid) < d2(best, mid) ? c : best));
    const ab = [B[0] - A[0], B[1] - A[1]];
    const t = ((iris[0] - A[0]) * ab[0] + (iris[1] - A[1]) * ab[1]) / (width * width);
    out[side] = { ear, t };
  }
  return {
    earR: out.R.ear, earL: out.L.ear,
    t: (out.R.t + out.L.t) / 2, // 0..1 along the eye, image-left to image-right
    look: avg(shapes, 'eyeLookUpLeft', 'eyeLookUpRight') - avg(shapes, 'eyeLookDownLeft', 'eyeLookDownRight'),
  };
}

/** Iris rings in normalized coordinates, for drawing. */
export function irisRings(lm) {
  return IRIS.map((c) => ({ x: lm[c].x, y: lm[c].y, r: Math.hypot(lm[c + 1].x - lm[c].x, lm[c + 1].y - lm[c].y) }));
}

export function averageEyes(samples) {
  const keys = ['earR', 'earL', 't', 'look'];
  return Object.fromEntries(keys.map((k) => [k, samples.reduce((s, e) => s + e[k], 0) / samples.length]));
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Eye state relative to the calibrated neutral: openness 0..1 and gaze -1..1. */
export function relativeEyes(raw, zero) {
  return {
    openR: clamp(raw.earR / zero.earR, 0, 1.2),
    openL: clamp(raw.earL / zero.earL, 0, 1.2),
    gx: clamp(-(raw.t - zero.t) * 7, -1, 1),
    gy: clamp((raw.look - zero.look) * 1.6, -1, 1),
  };
}

/** Counts blinks and spots winks from unsmoothed openness. */
export function blinkDetector() {
  let closedAt = 0, winkAt = 0, winkSide = null;
  const blinks = [];
  let total = 0;
  return function update(t, { openR, openL }) {
    let event = null;
    const shut = openR < 0.45 && openL < 0.45;
    const open = openR > 0.6 && openL > 0.6;
    if (shut && !closedAt) closedAt = t;
    if (open && closedAt) {
      if (t - closedAt < 500) { total++; blinks.push(t); event = 'blink'; }
      closedAt = 0;
    }
    // Wink: one eye shut, the other clearly open, held briefly.
    const side = openR < 0.4 && openL > 0.75 ? 'R' : openL < 0.4 && openR > 0.75 ? 'L' : null;
    if (side !== winkSide) { winkSide = side; winkAt = t; }
    else if (side && t - winkAt > 180 && winkAt > 0) { event = side === 'R' ? 'wink-right' : 'wink-left'; winkAt = -1; }
    while (blinks.length && blinks[0] < t - 60_000) blinks.shift();
    return { event, total, perMin: blinks.length, closedFor: closedAt ? t - closedAt : 0 };
  };
}
