// The "figure" stream: the wireframe of you (face mesh and hand skeletons) sent from the tracker
// page to the bridge, which relays it verbatim to the desktop overlay (overlay.html). Points are
// normalized camera coordinates, flattened to [x0, y0, x1, y1, ...] and rounded to keep frames small
// (about 6 KB at 30 fps). `type` must stay the first key: the bridge reads only that.

const r = (v) => Math.round(v * 1e4) / 1e4;
const flat = (points) => points.flatMap((p) => [r(p.x), r(p.y)]);
const unflat = (a) => {
  const out = [];
  for (let i = 0; i < a.length; i += 2) out.push({ x: a[i], y: a[i + 1] });
  return out;
};

/** face: landmarks or null; pose: raw pose for that face; hands: analyzed hands; w, h: camera size. */
export function encodeFigure({ w, h, face, pose, hands }) {
  return {
    type: 'figure',
    w, h,
    face: face ? flat(face) : null,
    pose: face && pose ? { fwd: [r(pose.fwd[0]), r(pose.fwd[1])], size: r(pose.size) } : null,
    hands: hands.map((hand) => ({ lm: flat(hand.lm), pinching: !!hand.pinching })),
  };
}

/** Back to the shapes views/overlay.js draws. */
export function decodeFigure(msg) {
  return {
    w: msg.w, h: msg.h,
    face: msg.face ? unflat(msg.face) : null,
    pose: msg.pose,
    hands: (msg.hands ?? []).map((hand) => ({ lm: unflat(hand.lm), pinching: hand.pinching })),
  };
}
