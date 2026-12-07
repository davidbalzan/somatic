// One Euro filter: smooths jitter when still, stays responsive when moving.
export class OneEuro {
  constructor(minCutoff = 1, beta = 0.05, dCutoff = 1) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.reset();
  }
  reset() { this.t = null; this.x = 0; this.dx = 0; }
  filter(x, tMs) {
    if (this.t === null) { this.t = tMs; this.x = x; return x; }
    const dt = Math.max((tMs - this.t) / 1000, 1e-3);
    this.t = tMs;
    const alpha = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.dx += alpha(this.dCutoff) * ((x - this.x) / dt - this.dx);
    this.x += alpha(this.minCutoff + this.beta * Math.abs(this.dx)) * (x - this.x);
    return this.x;
  }
}

/** A bank of named filters sharing one setting. */
export function filterBank(keys) {
  const f = Object.fromEntries(keys.map((k) => [k, new OneEuro()]));
  return {
    /** amount 0..1: 0 = raw, 1 = heavy smoothing */
    set(amount) {
      const minCutoff = 8 * (1 - amount) ** 2 + 0.3;
      for (const k of keys) { f[k].minCutoff = minCutoff; }
    },
    apply(obj, t) {
      const out = { ...obj };
      for (const k of keys) out[k] = f[k].filter(obj[k], t);
      return out;
    },
    reset() { for (const k of keys) f[k].reset(); },
  };
}
