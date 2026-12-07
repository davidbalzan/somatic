// Turns tracker output into bridge messages (see packages/protocol/README.md).
// Nothing is sent unless the driver is armed, except head pose for OpenTrack when that's enabled.
import { filterBank } from '../filter.js';
import { toReach } from '../hands.js';

const HOLD_IDS = {
  'Thumbs up': 'hold.thumbsUp', 'Thumbs down': 'hold.thumbsDown', Peace: 'hold.peace', 'Open palm': 'hold.openPalm',
  Fist: 'hold.fist', 'Pointing up': 'hold.pointingUp', 'I love you': 'hold.iLoveYou', OK: 'hold.ok',
};
const HEAD_IDS = { nod: 'head.nod', shake: 'head.shake', 'wink-left': 'wink.left', 'wink-right': 'wink.right' };
const DOUBLE_TAP_MS = 400;
// Pinch-move: screen fraction per frame fraction of hand movement, rising with speed (pointer
// acceleration) so slow moves are precise and quick ones cross the screen.
const MOVE_GAIN_MIN = 1.5, MOVE_GAIN_MAX = 5, MOVE_ACCEL = 150, MOVE_DEADZONE = 0.0012;
const moveGain = (step) => Math.min(MOVE_GAIN_MAX, MOVE_GAIN_MIN + MOVE_ACCEL * step);

export function createDispatcher(bridge, { onFire }) {
  let config = null, armed = false;
  const slideFrom = { L: null, R: null };
  const lastClick = {};        // finger -> time of the last click, for double taps
  const pendingSingle = {};    // finger -> timer, when a double tap is also bound
  const pointerFilter = filterBank(['x', 'y']);
  pointerFilter.set(0.7);
  const moveFilter = filterBank(['x', 'y']);
  moveFilter.set(0.5);
  let moveFrom = null; // { side, x, y } of the pinching hand last frame

  const bound = (id) => config?.bindings?.[id] && config.bindings[id].type !== 'none';
  function fire(id) {
    if (!armed) return;
    onFire(id, bound(id));
    if (bound(id)) bridge.send({ type: 'gesture', id });
  }

  // Taps act on release (so a tap that turns into a slide never clicks). If a double tap is bound
  // for that finger, the single waits briefly to see whether a second tap follows.
  function click(finger, now) {
    const double = now - (lastClick[finger] ?? -Infinity) < DOUBLE_TAP_MS;
    lastClick[finger] = double ? -Infinity : now;
    if (!bound(`double.${finger}`)) return fire(`tap.${finger}`);
    if (double) { clearTimeout(pendingSingle[finger]); return fire(`double.${finger}`); }
    pendingSingle[finger] = setTimeout(() => fire(`tap.${finger}`), DOUBLE_TAP_MS);
  }

  return {
    setConfig(c) { config = c; },
    get armed() { return armed; },
    set armed(v) { armed = v; moveFrom = null; for (const k of Object.keys(slideFrom)) slideFrom[k] = null; },

    /** Called once per camera frame. */
    update({ now, handOut, headEvent, pose, head }) {
      if (config?.opentrack?.enabled && pose && head) {
        bridge.send({ type: 'pose', x: head.x, y: head.y, z: head.z - head.z0, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll });
      }
      if (!armed || !config) return;

      for (const e of handOut.events) {
        if (e.type === 'click') click(e.finger, now);
        else if (e.type === 'swipe') fire(e.dir > 0 ? 'swipe.right' : 'swipe.left');
        else if (e.type === 'wave') fire('wave');
        else if (e.type === 'flip') fire(`flip.${e.to}`);
        else if (e.type === 'hold' && HOLD_IDS[e.name]) fire(HOLD_IDS[e.name]);
      }
      if (headEvent && HEAD_IDS[headEvent]) fire(HEAD_IDS[headEvent]);

      // Continuous: thumb slides send how far they moved since the last frame.
      for (const side of ['L', 'R']) {
        const sl = handOut.hands.find((h) => h.side === side)?.slide;
        if (sl?.sliding) {
          const id = `slide.${sl.finger}`;
          if (slideFrom[side] !== null && bound(id)) {
            const delta = sl.value - slideFrom[side];
            if (Math.abs(delta) > 0.002) bridge.send({ type: 'slide', id, delta });
          }
          slideFrom[side] = sl.value;
        } else slideFrom[side] = null;
      }

      // Pinch and move: the pointer follows the hand like a trackpad (right hand preferred).
      if (bound('pinch.move')) {
        const pinching = handOut.hands.filter((h) => h.pinching);
        const hand = pinching.find((h) => h.side === 'R') ?? pinching[0];
        if (!hand || hand.side !== moveFrom?.side) { moveFilter.reset(); moveFrom = null; }
        if (hand) {
          const p = moveFilter.apply(hand.centre, now);
          if (moveFrom) {
            const dx = p.x - moveFrom.x, dy = p.y - moveFrom.y, step = Math.hypot(dx, dy);
            if (step > MOVE_DEADZONE) bridge.send({ type: 'move', id: 'pinch.move', dx: dx * moveGain(step), dy: dy * moveGain(step) });
          }
          moveFrom = { side: hand.side, ...p };
        }
      }

      // Pointer: index pointing up steers the cursor (right hand preferred).
      if (config.bindings.point?.type === 'cursor') {
        const pointing = handOut.hands.filter((h) => h.name === 'Pointing up');
        const hand = pointing.find((h) => h.side === 'R') ?? pointing[0];
        if (hand) {
          const p = pointerFilter.apply(toReach(hand.tip), now);
          bridge.send({ type: 'pointer', id: 'point', x: p.x, y: p.y });
        } else pointerFilter.reset();
      }
    },
  };
}
