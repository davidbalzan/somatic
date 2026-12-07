// Hand focus: once hands have been in view for a moment, tracking focuses on them. Face tracking
// pauses (hand tracking gets the whole budget, and raised hands cover the face anyway) and the head
// values hold still, so gesturing doesn't move a sim view or the 3D window. When the hands leave,
// face tracking resumes and the head values ease back to live instead of jumping.

const blend = (a, b, t) => Object.fromEntries(Object.entries(b).map(([k, v]) =>
  [k, typeof v === 'number' && typeof a?.[k] === 'number' ? a[k] + (v - a[k]) * t : v]));
const smooth = (t) => t * t * (3 - 2 * t);

export function createHandFocus({ holdAfter = 400, releaseAfter = 250, easeMs = 400 } = {}) {
  let handsSince = null, goneSince = null, focused = false;
  let last = null;                  // last head output, { pose, head }
  let easeFrom = null, easeStart = 0;

  return {
    /** Call first each frame. True while the hands have the focus: skip face tracking. */
    update(now, handsInView) {
      if (handsInView) { goneSince = null; handsSince ??= now; } else { handsSince = null; goneSince ??= now; }
      if (!focused && handsSince !== null && now - handsSince >= holdAfter) focused = true;
      else if (focused && goneSince !== null && now - goneSince >= releaseAfter) {
        focused = false;
        easeFrom = last; easeStart = now;
      }
      return focused;
    },

    /** Live head values in (null without a face), the values to use out. */
    output(now, live) {
      if (focused) return last;
      if (!live) return null;
      let out = live;
      if (easeFrom) {
        const t = (now - easeStart) / easeMs;
        if (t >= 1) easeFrom = null;
        else out = { pose: blend(easeFrom.pose, live.pose, smooth(t)), head: blend(easeFrom.head, live.head, smooth(t)) };
      }
      last = out;
      return out;
    },

    get focused() { return focused; },
    /** Still blending back to live; head gestures wait until this ends. */
    get easing() { return !!easeFrom; },
    reset() { handsSince = goneSince = null; focused = false; last = easeFrom = null; },
  };
}
