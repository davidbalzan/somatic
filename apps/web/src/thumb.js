// Thumb contact geometry (pure). Distances are in palm lengths (wrist to middle knuckle).
// - tips:  thumb tip to each fingertip, for "which finger touches my thumb" taps
// - along: whichever tip is resting on the other digit (fingertip on the thumb's bones, or thumb
//          tip on the finger's bones), how far away it is, and where it sits along each digit
//          (0 = base knuckle, 1 = tip). Sliding moves that point away from the tips.
export const TOUCH_FINGERS = ['index', 'middle', 'ring', 'pinky'];
const CHAIN = { thumb: [2, 3, 4], index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] };
const TIP = { index: 8, middle: 12, ring: 16, pinky: 20 };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.sqrt(dot(a, a));
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Closest points between segments p1-q1 and p2-q2: distance and the parameter on each (0..1). */
export function segmentClosest(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s = 0, t = 0;
  if (a < 1e-9 && e < 1e-9) { s = t = 0; }
  else if (a < 1e-9) { t = clamp01(f / e); }
  else {
    const c = dot(d1, r);
    if (e < 1e-9) { s = clamp01(-c / a); }
    else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > 1e-9 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); } else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    }
  }
  const c1 = [p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s];
  const c2 = [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t];
  return { d: len(sub(c1, c2)), s, t };
}

/** Point to joint chain: distance and where along the chain (fraction of its length, 0 = base). */
export function pointOnChain(p, C) {
  const L = C.slice(1).map((q, i) => len(sub(q, C[i])));
  const total = L.reduce((x, y) => x + y, 0) || 1;
  let best = { d: Infinity, t: 0 }, before = 0;
  for (let i = 0; i < L.length; i++) {
    const r = segmentClosest(p, p, C[i], C[i + 1]);
    if (r.d < best.d) best = { d: r.d, t: (before + r.t * L[i]) / total };
    before += L[i];
  }
  return best;
}

/** P(i) -> [x, y, z] in pixels; palm in pixels. */
export function thumbContacts(P, palm) {
  const thumb = CHAIN.thumb.map(P), thumbTip = P(4);
  const tips = {}, along = {};
  for (const f of TOUCH_FINGERS) {
    tips[f] = len(sub(thumbTip, P(TIP[f]))) / palm;
    const fingerOnThumb = pointOnChain(P(TIP[f]), thumb);       // fingertip resting on the thumb
    const thumbOnFinger = pointOnChain(thumbTip, CHAIN[f].map(P)); // thumb tip resting on the finger
    along[f] = fingerOnThumb.d <= thumbOnFinger.d
      ? { d: fingerOnThumb.d / palm, onThumb: fingerOnThumb.t, onFinger: 1 }
      : { d: thumbOnFinger.d / palm, onThumb: 1, onFinger: thumbOnFinger.t };
  }
  return { tips, along };
}
