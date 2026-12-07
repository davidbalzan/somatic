// Hands panel: one card per hand (mirrored: your left hand on the left).
import { FINGERS } from '../hands.js';
import { TOUCH_FINGERS } from '../thumb.js';

const SIDES = [{ side: 'L', title: 'Left hand' }, { side: 'R', title: 'Right hand' }];
const SHORT = { thumb: 'T', index: 'I', middle: 'M', ring: 'R', pinky: 'P' };

export function createHandsView(root) {
  root.innerHTML = SIDES.map(({ side, title }) => `
    <div class="hand-card rounded-xl p-4 ring-1 ring-ink/10 dark:ring-ice/10" data-side="${side}">
      <div class="flex items-baseline justify-between gap-2">
        <p class="label">${title}</p>
        <p class="label tabular-nums" data-k="pos"></p>
      </div>
      <p class="font-display text-3xl leading-[1.05] font-medium" data-k="name">Not in view</p>
      <div class="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-end gap-5">
        <div class="flex items-end gap-1.5" aria-label="Fingers up">
          ${FINGERS.map((f) => `<div class="grid justify-items-center gap-1"><i class="finger" data-f="${f}"></i><span class="text-[13px] opacity-70">${SHORT[f]}</span></div>`).join('')}
        </div>
        <div>
          <div class="mb-1 flex justify-between text-[13px]"><span class="opacity-70">Pinch</span><span data-k="pinch" class="tabular-nums"></span></div>
          <div class="level"><i data-k="pinchbar"></i></div>
        </div>
      </div>
      <div class="mt-4 grid items-center gap-x-5 gap-y-3 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div class="flex items-center gap-1.5">
          <span class="mr-1 text-[13px] opacity-70">Thumb on</span>
          ${TOUCH_FINGERS.map((f) => `<span class="tchip" data-t="${f}" title="${f}">${SHORT[f]}</span>`).join('')}
        </div>
        <div>
          <div class="mb-1 flex justify-between gap-2 text-[13px]"><span class="opacity-70">Slide</span><span data-k="slide" class="truncate tabular-nums"></span></div>
          <div class="slider" data-k="track"><i data-k="knob"></i></div>
        </div>
      </div>
      <p class="mt-3 text-[13px]"><span class="opacity-70">Taps</span> <span data-k="taps" class="font-medium tracking-wide tabular-nums">–</span></p>
    </div>`).join('');
  const cards = Object.fromEntries(SIDES.map(({ side }) => {
    const c = root.querySelector(`[data-side=${side}]`);
    const q = (k) => c.querySelector(`[data-k=${k}]`);
    return [side, {
      card: c, name: q('name'), pos: q('pos'), pinch: q('pinch'), bar: q('pinchbar'),
      slide: q('slide'), track: q('track'), knob: q('knob'), taps: q('taps'),
      fingers: Object.fromEntries(FINGERS.map((f) => [f, c.querySelector(`[data-f=${f}]`)])),
      touch: Object.fromEntries(TOUCH_FINGERS.map((f) => [f, c.querySelector(`[data-t=${f}]`)])),
    }];
  }));

  return function update(hands) {
    for (const { side } of SIDES) {
      const v = cards[side], hand = hands.find((h) => h.side === side);
      v.card.classList.toggle('absent', !hand);
      if (!hand) {
        v.name.textContent = 'Not in view'; v.pos.textContent = ''; v.pinch.textContent = ''; v.bar.style.width = '0%';
        v.slide.textContent = ''; v.track.classList.remove('on');
        for (const f of TOUCH_FINGERS) v.touch[f].classList.remove('on');
        continue;
      }
      for (const f of TOUCH_FINGERS) v.touch[f].classList.toggle('on', hand.touch === f);
      v.taps.textContent = hand.taps.length ? hand.taps.map((f) => SHORT[f]).join(' ') : '–';
      v.track.classList.toggle('on', !!hand.slide);
      if (hand.slide) {
        // -1 (toward the tip) .. +1 (toward the base), centred on where the contact started.
        v.knob.style.left = `${(50 + hand.slide.value * 50).toFixed(1)}%`;
        const pct = Math.round(Math.abs(hand.slide.value) * 100);
        v.slide.textContent = `${hand.slide.finger} · ${pct ? (hand.slide.value > 0 ? '↓ ' : '↑ ') : ''}${pct}%`;
      } else {
        v.knob.style.left = '';
        v.slide.textContent = 'rest your thumb on a finger and slide';
      }
      if (v.name.textContent !== hand.name) v.name.textContent = hand.name;
      for (const f of FINGERS) v.fingers[f].classList.toggle('up', hand.up[f]);
      const close = Math.max(0, Math.min(1, 1 - (hand.pinch - 0.1) / 0.7));
      v.bar.style.width = `${(close * 100).toFixed(0)}%`;
      v.bar.classList.toggle('hot', hand.pinching);
      v.pinch.textContent = hand.pinching ? 'pinching' : `${Math.round(close * 100)}%`;
      const facing = { palm: 'palm toward you', back: 'back toward you', edge: 'edge on' }[hand.facing] ?? '';
      v.pos.textContent = `${facing} · ${Math.round(hand.centre.x * 100)}% across · ${Math.round(hand.centre.y * 100)}% down`;
    }
  };
}
