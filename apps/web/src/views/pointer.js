// Head-pointer mini game: steer a dot with yaw/pitch and dwell on targets.
const REACH_DEG = { x: 22, y: 16 };
const DWELL_MS = 700;

export function createPointer(pad, cursor, target, scoreEl, avgEl) {
  let tx = 0.5, ty = 0.5, dwell = 0, last = 0, spawned = 0, hits = 0, totalMs = 0;
  const place = (el, x, y) => { el.style.transform = `translate(${x * pad.clientWidth}px, ${y * pad.clientHeight}px)`; };
  const spawn = (now) => {
    tx = 0.12 + Math.random() * 0.76; ty = 0.15 + Math.random() * 0.7;
    dwell = 0; spawned = now;
    place(target, tx, ty);
    target.classList.remove('pop'); void target.offsetWidth; target.classList.add('pop');
  };
  place(cursor, 0.5, 0.5);
  spawn(performance.now());

  /**
   * mode 'head' steers with yaw/pitch, 'eyes' with gaze (-1..1), 'hand' with a fingertip in the
   * reach zone (0..1). Inputs that aren't available leave the dot where it is.
   */
  return function update(now, { pose, eye, hand }, mode) {
    const clamp = (v) => Math.max(0.02, Math.min(0.98, v));
    let cx, cy;
    if (mode === 'hand') {
      if (!hand) return;
      cx = clamp(hand.x); cy = clamp(hand.y);
    } else {
      if (!pose) return;
      const [ux, uy] = mode === 'eyes' && eye ? [eye.gx, eye.gy] : [pose.yaw / REACH_DEG.x, pose.pitch / REACH_DEG.y];
      cx = clamp(0.5 + ux / 2); cy = clamp(0.5 - uy / 2);
    }
    place(cursor, cx, cy);
    const dt = last ? now - last : 0; last = now;
    const dx = (cx - tx) * pad.clientWidth, dy = (cy - ty) * pad.clientHeight;
    dwell = Math.hypot(dx, dy) < 28 ? dwell + dt : Math.max(0, dwell - dt * 2);
    target.style.setProperty('--p', Math.min(1, dwell / DWELL_MS));
    if (dwell >= DWELL_MS) {
      hits++; totalMs += now - spawned;
      scoreEl.textContent = hits;
      avgEl.textContent = `${(totalMs / hits / 1000).toFixed(1)} s`;
      spawn(now);
    }
  };
}
