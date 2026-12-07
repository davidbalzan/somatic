// Nod ("yes") and shake ("no") detection from recent pitch / yaw history.
const WINDOW_MS = 1400;
const COOLDOWN_MS = 1200;
const SWING_DEG = 5;

/** Number of direction reversals, ignoring wobbles smaller than `th`. */
export function reversals(values, th) {
  let ref = values[0], dir = 0, turns = 0;
  for (const v of values) {
    if (dir === 0) { if (Math.abs(v - ref) >= th) { dir = Math.sign(v - ref); ref = v; } }
    else if ((v - ref) * dir > 0) ref = v;
    else if (Math.abs(v - ref) >= th) { dir = -dir; ref = v; turns++; }
  }
  return turns;
}

const range = (a) => Math.max(...a) - Math.min(...a);

export function gestureDetector() {
  let hist = [];
  let quietUntil = 0;
  return function update(t, yaw, pitch) {
    hist.push({ t, yaw, pitch });
    while (hist.length && hist[0].t < t - WINDOW_MS) hist.shift();
    if (t < quietUntil || hist.length < 8) return null;
    const ys = hist.map((h) => h.yaw), ps = hist.map((h) => h.pitch);
    const ry = range(ys), rp = range(ps);
    let g = null;
    if (rp > ry * 1.5 && reversals(ps, SWING_DEG) >= 2) g = 'nod';
    else if (ry > rp * 1.5 && reversals(ys, SWING_DEG) >= 2) g = 'shake';
    if (g) { hist = []; quietUntil = t + COOLDOWN_MS; }
    return g;
  };
}
