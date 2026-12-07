// Pure-ish hand analysis: which fingers are up, pinch, a friendly gesture name, plus a stateful
// tracker for pinch hysteresis, motion gestures (wave, swipe), held-gesture events, and thumb
// contact gestures: which finger taps the thumb, and sliding along a finger or the thumb.
// Points are mirrored like the video: x 0 = screen left, 1 = screen right.
import { reversals } from './gestures.js';
import { thumbContacts, TOUCH_FINGERS } from './thumb.js';
import { palmCross, flipTracker } from './flip.js';

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const TIP = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
const PIP = { index: 6, middle: 10, ring: 14, pinky: 18 };

const BUILTIN = {
  Closed_Fist: 'Fist', Open_Palm: 'Open palm', Pointing_Up: 'Pointing up',
  Thumb_Down: 'Thumbs down', Thumb_Up: 'Thumbs up', Victory: 'Peace', ILoveYou: 'I love you',
};

// Thumb tip to a fingertip, in palm lengths. Neighbouring fingertips are only ~0.2 apart, so the
// touching finger must also be clearly nearer than the runner-up. A pinch is the index touching.
const TOUCH_ON = 0.26, TOUCH_OFF = 0.38, TOUCH_MARGIN = 0.05;
const CONFIRM_FRAMES = 4; // a newly seen hand counts only after this many frames in a row
const SLIDE_OFF = 0.34;   // contact ends when neither tip is this close to the other digit
const SLIDE_SPAN = 0.6;   // fraction of a digit's length that counts as a full slide
// Thumb tip laid on the side of a finger (not at its tip) also starts a slide, one that can go both ways.
const SIDE_ON = 0.2;      // thumb tip this close to the finger's bones (palm widths)
const SIDE_MAX_T = 0.8;   // ...and below this point along the finger (1 = tip; tips are taps)
const SIDE_FRAMES = 3;    // held this many frames, so a thumb passing by doesn't start one
const DOUBLE_TAP_MS = 450;
const CLICK_MS = 500;     // a touch released this quickly, without sliding, is a click...
const CLICK_MOVE = 0.03;  // ...if the hand also stayed put (fraction of the frame); else it was a pinch-move
const CLICK_TURN = 0.25;  // ...and didn't turn over (a flip brings fingertips together edge-on)

/** One frame of one hand, no history. */
export function analyzeHand(hand, w, h) {
  const P = (i) => [hand.lm[i].x * w, hand.lm[i].y * h, hand.lm[i].z * w];
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const wrist = P(0);
  const palm = d(wrist, P(9)) || 1;
  const up = {};
  for (const f of FINGERS) {
    up[f] = f === 'thumb'
      ? d(P(4), P(17)) > d(P(3), P(17)) && d(P(4), P(5)) > palm * 0.5
      : d(P(TIP[f]), wrist) > d(P(PIP[f]), wrist) * 1.15;
  }
  const pt = (i) => ({ x: 1 - hand.lm[i].x, y: hand.lm[i].y });
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const centre = [0, 5, 9, 13, 17].map(pt).reduce((s, p) => ({ x: s.x + p.x / 5, y: s.y + p.y / 5 }), { x: 0, y: 0 });
  return {
    side: hand.side,
    up,
    count: FINGERS.filter((f) => up[f]).length,
    pinch: d(P(4), P(8)) / palm,
    // In a fist the tucked thumb also touches the index; a real pinch keeps the index reaching out.
    indexOut: d(P(8), wrist) > d(P(5), wrist) * 1.05,
    tip: pt(8),
    pinchPoint: mid(pt(4), pt(8)),
    centre,
    builtin: hand.gesture && hand.gesture.score > 0.55 ? BUILTIN[hand.gesture.name] ?? null : null,
    contacts: thumbContacts(P, palm),
    cross: palmCross(P, palm), // turn of the hand; flips sign when it turns over (see flip.js)
    // A finger curled into the palm (tip folded well back toward the wrist) can't be "tapping".
    curled: Object.fromEntries(TOUCH_FINGERS.map((f) => [f, d(P(TIP[f]), wrist) < d(P(PIP[f]), wrist) * 0.9])),
    lm: hand.lm,
  };
}

const argmin = (obj, keys) => keys.reduce((best, k) => (obj[k] < obj[best] ? k : best));

function nameFor(a, pinching, touch, slide) {
  const others = a.up.middle && a.up.ring && a.up.pinky;
  if (pinching && others) return 'OK';
  if (pinching) return 'Pinch';
  if (touch) return `Thumb + ${touch}`;
  if (slide?.sliding) return `Sliding ${slide.finger}`;
  if (a.builtin) return a.builtin;
  if (a.count === 0) return 'Fist';
  return a.count === 1 ? '1 finger' : `${a.count} fingers`;
}

/** Map a point to a comfortable "reach zone" so you needn't touch the frame edges. */
export function toReach(p) {
  const c = (v) => Math.max(0, Math.min(1, v));
  return { x: c((p.x - 0.15) / 0.7), y: c((p.y - 0.12) / 0.62) };
}

const WINDOW_MS = 1500, HOLD_MS = 450, COOLDOWN_MS = 900;

export function handTracker({ confirmFrames = CONFIRM_FRAMES } = {}) {
  const state = { L: fresh(), R: fresh() };
  function fresh() {
    return { pinching: false, hist: [], held: null, heldSince: 0, fired: null, quietUntil: 0,
      touch: null, taps: [], contact: null, side: null };
  }

  /**
   * Thumb contact as one gesture. It starts either with a fingertip tapping the thumb tip (a tap; a
   * quick release is a click) or with the thumb tip laid on the side of a finger. While either tip
   * stays on the other digit, the slide value follows the movement from where it started: toward
   * the base is positive, toward the tip negative (-1..1), so a slide can go back and forth like a
   * scroll wheel. Lifting (neither tip on the other digit) ends the contact.
   */
  function updateContact(now, a, s, events) {
    const { tips, along } = a.contacts;
    const fist = a.builtin === 'Fist' || TOUCH_FINGERS.every((k) => a.curled[k]);
    const c = s.contact;
    if (c) {
      const at = along[c.finger];
      if (fist || at.d > SLIDE_OFF) {
        s.contact = null;
        // Released without sliding: a click. Drivers act on this, so a slide never clicks first.
        if (!c.side && !c.sliding && !c.moved && now - c.start < CLICK_MS) events.push({ side: a.side, type: 'click', finger: c.finger, name: `Click: ${c.finger}` });
      }
      else {
        c.moved ||= Math.hypot(a.centre.x - c.c0.x, a.centre.y - c.c0.y) > CLICK_MOVE || Math.abs(a.cross - c.x0) > CLICK_TURN;
        // How far the contact moved from where it started, along whichever digit it slides on
        // (the one that moved more), signed: + toward the base, - toward the tip.
        const onThumb = (c.t0 - at.onThumb) / SLIDE_SPAN, onFinger = (c.f0 - at.onFinger) / SLIDE_SPAN;
        const raw = Math.abs(onThumb) > Math.abs(onFinger) ? onThumb : onFinger;
        c.value += 0.5 * (Math.max(-1, Math.min(1, raw)) - c.value);
        c.sliding = Math.abs(c.value) > 0.12;
        if (!c.fired && Math.abs(c.value) > 0.5) {
          c.fired = true;
          events.push({ side: a.side, type: 'slide', finger: c.finger, name: `Slide: ${c.finger}` });
        } else if (c.fired && Math.abs(c.value) < 0.2) c.fired = false;
      }
    }
    if (!s.contact && !fist) {
      const open = TOUCH_FINGERS.filter((k) => !a.curled[k]);
      if (open.length) {
        const f = argmin(tips, open);
        const runnerUp = Math.min(...TOUCH_FINGERS.filter((k) => k !== f).map((k) => tips[k]));
        if (tips[f] < TOUCH_ON && runnerUp - tips[f] > TOUCH_MARGIN) {
          s.contact = { finger: f, t0: along[f].onThumb, f0: along[f].onFinger, value: 0, sliding: false, fired: false, start: now, c0: a.centre, x0: a.cross, moved: false };
          s.side = null;
          const prev = s.taps[s.taps.length - 1];
          const double = prev && prev.f === f && now - prev.t < DOUBLE_TAP_MS;
          s.taps.push({ f, t: now });
          if (s.taps.length > 8) s.taps.shift();
          events.push({ side: a.side, type: 'tap', finger: f, double, name: `${double ? 'Double tap' : 'Tap'}: ${f}` });
        }
      }
      if (!s.contact) s.contact = sideContact(now, along, open, s);
    }
    // "Touching" = tips still together and not sliding (this is what a pinch is for the index).
    const now_ = s.contact;
    s.touch = now_ && !now_.sliding && tips[now_.finger] < TOUCH_OFF ? now_.finger : null;
    return now_ ? { finger: now_.finger, value: now_.value, sliding: now_.sliding } : null;
  }

  /** Thumb tip resting on the side of a finger, held a few frames: a slide with no tap or click. */
  function sideContact(now, along, open, s) {
    const dist = Object.fromEntries(TOUCH_FINGERS.map((k) => [k, along[k].d]));
    const f = open.length ? argmin(dist, open) : null;
    const runnerUp = f && Math.min(...TOUCH_FINGERS.filter((k) => k !== f).map((k) => dist[k]));
    const ok = f && along[f].onThumb === 1 && along[f].onFinger < SIDE_MAX_T && dist[f] < SIDE_ON && runnerUp - dist[f] > TOUCH_MARGIN;
    if (!ok) { s.side = null; return null; }
    s.side = s.side?.finger === f ? { finger: f, n: s.side.n + 1 } : { finger: f, n: 1 };
    if (s.side.n < SIDE_FRAMES) return null;
    s.side = null;
    return { finger: f, t0: 1, f0: along[f].onFinger, value: 0, sliding: false, fired: false, start: now, side: true, c0: null, x0: 0, moved: true };
  }

  const streak = { L: 0, R: 0 }; // consecutive frames each hand has been seen
  const trackFlips = flipTracker();

  return function update(now, analyzed) {
    const events = [];
    const seen = new Set();
    for (const a of analyzed) seen.add(a.side);
    for (const side of ['L', 'R']) streak[side] = seen.has(side) ? streak[side] + 1 : 0;
    // One-off detections (a fold in a sleeve, a shadow) never reach gestures, focus or the driver.
    const confirmed = analyzed.filter((a) => streak[a.side] >= confirmFrames);
    const hands = confirmed.map((a) => {
      const s = state[a.side];
      const slide = updateContact(now, a, s, events);
      s.pinching = s.touch === 'index' && a.indexOut;
      const name = nameFor(a, s.pinching, s.touch, slide);

      // Held gestures fire once after a short hold (thumbs up, peace, fist...).
      if (name !== s.held) { s.held = name; s.heldSince = now; s.fired = null; }
      else if (now - s.heldSince > HOLD_MS && s.fired !== name && now > s.quietUntil) {
        s.fired = name;
        if (a.builtin || name === 'OK') events.push({ side: a.side, type: 'hold', name });
      }

      // Motion gestures from the palm centre.
      s.hist.push({ t: now, x: a.centre.x, open: a.count >= 4 });
      while (s.hist.length && s.hist[0].t < now - WINDOW_MS) s.hist.shift();
      if (now > s.quietUntil && s.hist.length > 6) {
        const xs = s.hist.map((p) => p.x);
        const recent = s.hist.filter((p) => p.t > now - 300);
        const dx = recent.length > 2 ? recent[recent.length - 1].x - recent[0].x : 0;
        if (s.hist.every((p) => p.open) && reversals(xs, 0.04) >= 3) events.push({ side: a.side, type: 'wave', name: 'Wave' });
        else if (!s.pinching && Math.abs(dx) > 0.22) events.push({ side: a.side, type: 'swipe', name: dx > 0 ? 'Swipe right' : 'Swipe left', dir: Math.sign(dx) });
        if (events.some((e) => e.side === a.side && (e.type === 'wave' || e.type === 'swipe'))) { s.hist = []; s.quietUntil = now + COOLDOWN_MS; }
      }
      return { ...a, name, pinching: s.pinching, touch: s.touch, slide, taps: s.taps.map((x) => x.f) };
    });
    for (const side of ['L', 'R']) if (!seen.has(side)) state[side] = fresh();
    // Palm or back toward the camera, and flips between them.
    const flips = trackFlips(now, hands);
    flips.facing.forEach((f, i) => { hands[i].facing = f; });
    events.push(...flips.events);
    return { hands, events };
  };
}
