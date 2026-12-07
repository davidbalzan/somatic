// Palm facing (palm or back toward the camera) and flips between the two, like turning a page.
//
// The turn of the hand is the 2D cross product of wrist->index knuckle and wrist->pinky knuckle:
// it changes sign when the hand turns over, and not when it tilts or rotates in the image plane.
// Which sign means "palm" depends on the hand, since left and right are mirror images: in the
// camera's own (unmirrored) image a right palm gives a negative cross product.

const FACING_T = 0.15;  // |turn| below this: hand edge-on, facing unknown (open hands reach ~0.5)
const FLIP_MS = 600;    // a flip passes edge-on within this
const STILL = 0.15;     // ...while the hand stays about where it was (fraction of the frame)
const MATCH = 0.2;      // a hand this close to last frame's is the same hand
const RELABEL_MS = 1000; // the model may relabel a hand showing its back; trust a change after this
const COOLDOWN_MS = 500;

/** Raw turn of the hand from pixel-space points `P(i) -> [x, y, z]`, normalised by palm length. */
export function palmCross(P, palm) {
  const w = P(0), i = P(5), p = P(17);
  return ((i[0] - w[0]) * (p[1] - w[1]) - (i[1] - w[1]) * (p[0] - w[0])) / (palm * palm);
}

/**
 * Tracks hands by position (not by label, which can flip mid-turn) and returns, per hand,
 * facing: 'palm' | 'back' | 'edge', plus flip events { type: 'flip', to: 'palm' | 'back' }.
 * `hands` need { side, centre, cross, count, pinching }.
 */
export function flipTracker() {
  let tracks = [];
  return function update(now, hands) {
    const facing = [], events = [], next = [];
    for (const h of hands) {
      let track = null, best = MATCH;
      for (const t of tracks) {
        const d = Math.hypot(t.centre.x - h.centre.x, t.centre.y - h.centre.y);
        if (!next.includes(t) && d < best) { best = d; track = t; }
      }
      track ??= { side: h.side, otherSince: null, sure: null, quietUntil: 0 };
      next.push(track);
      track.centre = h.centre;

      // Keep the label the hand started with unless the model insists on the other for a while.
      if (h.side === track.side) track.otherSince = null;
      else {
        track.otherSince ??= now;
        if (now - track.otherSince > RELABEL_MS) { track.side = h.side; track.otherSince = null; }
      }

      const turn = track.side === 'R' ? -h.cross : h.cross; // + palm toward the camera
      const sign = Math.abs(turn) > FACING_T ? Math.sign(turn) : 0;
      facing.push(sign > 0 ? 'palm' : sign < 0 ? 'back' : 'edge');

      // Only an open hand flips (a pinch or fist turning is something else).
      if (sign && h.count >= 3 && !h.pinching) {
        const was = track.sure;
        if (was && was.sign !== sign && now - was.t < FLIP_MS && now >= track.quietUntil
          && Math.hypot(h.centre.x - was.centre.x, h.centre.y - was.centre.y) < STILL) {
          const to = sign > 0 ? 'palm' : 'back';
          events.push({ side: h.side, type: 'flip', to, name: `Flip to ${to}` });
          track.quietUntil = now + COOLDOWN_MS;
        }
        track.sure = { sign, t: now, centre: h.centre };
      }
    }
    tracks = next;
    return { facing, events };
  };
}
