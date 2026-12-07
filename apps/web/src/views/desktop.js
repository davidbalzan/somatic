// Virtual desktop: a canvas several screens big, panned by where you point your head (and, less,
// your eyes). Two ways to steer, to compare:
//   follow: head angle maps to a place on the canvas; turning ~reach degrees reaches an edge.
//   edge:   look past a central dead zone and the view keeps panning that way, faster further out.
// A wink locks the view onto the panel you're aiming at (the head is then free); another wink
// releases it without a jump: follow carries on from where the view is, and that offset fades as
// the head moves, so head-straight drifts back to meaning the middle.
// Holding your hands up (hand focus) freezes the view. Without the camera the mouse steers.

const SMOOTH_S = 0.16;     // follow: time constant of the pan's approach to its target
const DEAD = 0.3;          // edge: aim inside this (of -1..1) doesn't pan
const EDGE_SPEED = 1.1;    // edge: stage widths per second at full aim
const HEAD_TIMEOUT = 400;  // ms without head data before the mouse takes over
const AIM_REACH = 0.42;    // the aim dot travels this fraction of the stage from its centre
const MOUSE_GAIN = 1.15;   // mouse fallback: reach the edges a little before the stage border
const SNAP_S = 0.12;       // lock: time constant of the glide onto the panel
const OFFSET_FADE = 1.2;   // follow: how fast the post-release offset fades per unit of head movement

const APPS = [
  { title: 'Mail', body: () => list(['Quarterly numbers', 'Lunch on Friday?', 'Your build passed', 'Invoice #2291', 'Re: design review']) },
  { title: 'Calendar', body: () => `<div class="grid grid-cols-7 gap-1 text-center text-[12px]">${Array.from({ length: 28 }, (_, i) => `<span class="rounded py-1 ${i === 9 ? 'bg-pink text-white' : 'bg-ink/5 dark:bg-ice/5'}">${i + 1}</span>`).join('')}</div>` },
  { title: 'Notes', body: () => '<p class="text-[14px] leading-relaxed opacity-80">Ideas: pan the desktop with the head, keep the eyes for fine aim, freeze while the hands work. Try both modes and compare how far each corner feels.</p>' },
  { title: 'Terminal', dark: true, body: () => '<pre class="text-[12px] leading-relaxed text-[#9fe8c9]">$ cargo run -p somatic\n   Compiling somatic\n    Finished dev in 3.4s\nsomatic on :7377\npage 1 connected\n$ _</pre>' },
  { title: 'Sales', body: () => `<div class="flex h-24 items-end gap-1.5">${[40, 65, 52, 80, 71, 95, 60].map((h) => `<span class="flex-1 rounded-t bg-[#2ec4d6]" style="height:${h}%"></span>`).join('')}</div>` },
  { title: 'Photos', body: () => `<div class="grid grid-cols-3 gap-1">${['#ffb4c8', '#9fe8c9', '#b7d3ff', '#ffe08a', '#d7c2ff', '#ffc9a3'].map((c) => `<span class="aspect-square rounded" style="background:${c}"></span>`).join('')}</div>` },
  { title: 'Music', body: () => '<p class="font-medium">Night Drive</p><p class="text-[13px] opacity-70">Synthwave mix</p><div class="mt-3 h-1.5 rounded-full bg-ink/10 dark:bg-ice/10"><div class="h-full w-2/5 rounded-full bg-pink"></div></div>' },
  { title: 'Chat', body: () => '<div class="grid gap-1.5 text-[13px]"><span class="justify-self-start rounded-xl bg-ink/5 px-3 py-1.5 dark:bg-ice/10">Did the head pan work?</span><span class="justify-self-end rounded-xl bg-pink px-3 py-1.5 text-white">Corners feel far</span><span class="justify-self-start rounded-xl bg-ink/5 px-3 py-1.5 dark:bg-ice/10">Try edge push</span></div>' },
  { title: 'Tasks', body: () => list(['✓ Track head', '✓ Track hands', '◻ Pan the desktop', '◻ Compare modes']) },
];
const list = (items) => `<ul class="grid gap-1.5 text-[14px]">${items.map((t) => `<li class="truncate border-b border-current/10 pb-1.5">${t}</li>`).join('')}</ul>`;

/** Two or three windows per screen, laid out loosely so every screen looks different. */
function layout(grid) {
  const slots = [[0.06, 0.08, 0.42, 0.5], [0.54, 0.14, 0.38, 0.42], [0.18, 0.62, 0.46, 0.3]];
  const wins = [];
  let n = 0;
  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      const count = 2 + ((row + col) % 2);
      for (let k = 0; k < count; k++, n++) {
        const [x, y, w, h] = slots[(k + row) % 3];
        wins.push({ app: APPS[n % APPS.length], x: (col + x) / grid, y: (row + y) / grid, w: w / grid, h: h / grid });
      }
    }
  }
  return wins;
}

export function createDesktopView({ stage, world, aim, map, source, reached }) {
  const opts = { mode: 'follow', grid: 2, reach: 18, eyes: 0.4 };
  let active = false, raf = 0, last = 0;
  let pan = { x: 0.5, y: 0.5 };        // 0..1 across the scrollable range (0.5 = centre)
  let input = { x: 0, y: 0, frozen: false }, inputAt = -Infinity;
  let mouse = { x: 0, y: 0 };
  let corners = new Set();
  let lock = null;                      // { x, y, n }: panel the view is locked to
  let offset = { x: 0, y: 0 };          // follow: added to the head mapping after a release
  let lastAim = { x: 0, y: 0 };

  function build() {
    const g = opts.grid;
    world.style.width = `${g * 100}%`;
    world.style.height = `${g * 100}%`;
    const screens = Array.from({ length: g * g }, (_, i) => {
      const col = i % g, row = Math.floor(i / g);
      return `<div class="absolute grid place-items-center border border-dashed border-ice/15" style="left:${(col / g) * 100}%;top:${(row / g) * 100}%;width:${100 / g}%;height:${100 / g}%"><span class="font-display text-[clamp(48px,9vw,120px)] font-medium text-ice/[.06]">${i + 1}</span></div>`;
    }).join('');
    const corner = (id, pos) => `<span data-corner="${id}" class="corner absolute grid size-12 place-items-center rounded-full font-display text-xl font-medium" style="${pos}">★</span>`;
    const wins = layout(g).map(({ app, x, y, w, h }) => `
      <section class="absolute flex flex-col overflow-hidden rounded-xl shadow-[0_10px_30px_-12px_rgb(0_0_0/.5)] ring-1 ring-black/10 ${app.dark ? 'bg-[#0d1b22] text-ice' : 'bg-white text-ink dark:bg-deep dark:text-ice'}" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%">
        <header class="flex items-center gap-1.5 border-b border-current/10 px-3 py-2 text-[13px] font-medium"><i class="size-2.5 rounded-full bg-[#ff5f57]"></i><i class="size-2.5 rounded-full bg-[#febc2e]"></i><i class="size-2.5 rounded-full bg-[#28c840]"></i><span class="ml-2">${app.title}</span></header>
        <div class="min-h-0 flex-1 overflow-hidden p-3">${app.body()}</div>
      </section>`).join('');
    world.innerHTML = screens + wins
      + corner('tl', 'left:1.5%;top:2%') + corner('tr', 'right:1.5%;top:2%') + corner('bl', 'left:1.5%;bottom:2%') + corner('br', 'right:1.5%;bottom:2%');
    map.innerHTML = `${layout(g).map(({ x, y, w, h }) => `<i class="absolute rounded-[2px] bg-ice/30" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%"></i>`).join('')}
      <b data-k="view" class="absolute rounded-[3px] ring-2 ring-pink"></b><b data-k="dot" class="absolute size-2 -translate-1/2 rounded-full bg-pink"></b>`;
    map.style.aspectRatio = `${stage.clientWidth} / ${stage.clientHeight}`;
    corners = new Set();
    reached.textContent = 'Corners reached 0 / 4';
    lock = null; offset = { x: 0, y: 0 };
  }

  /** The panel under the aim dot: col/row in the grid, as a pan target. */
  function panelAt(a) {
    const g = opts.grid, clamp = (v) => Math.max(-1, Math.min(1, v));
    const cell = (p, v) => Math.max(0, Math.min(g - 1, Math.floor(((p * (g - 1) + 0.5 + clamp(v) * AIM_REACH) / g) * g)));
    const col = cell(pan.x, a.x), row = cell(pan.y, a.y);
    return { x: col / (g - 1), y: row / (g - 1), n: row * g + col + 1 };
  }

  function toggleLock() {
    if (lock) {
      // Carry on from here: the head's current aim now maps to the current view.
      lock = null;
      offset = { x: pan.x - (0.5 + lastAim.x / 2), y: pan.y - (0.5 + lastAim.y / 2) };
    } else {
      lock = panelAt(lastAim);
    }
  }

  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    mouse = { x: ((e.clientX - r.left) / r.width - 0.5) * 2 * MOUSE_GAIN, y: ((e.clientY - r.top) / r.height - 0.5) * 2 * MOUSE_GAIN };
  });
  stage.addEventListener('pointerleave', () => { mouse = { x: 0, y: 0 }; });
  new ResizeObserver(() => { if (active) map.style.aspectRatio = `${stage.clientWidth} / ${stage.clientHeight}`; }).observe(stage);

  const setSource = (text) => { if (source.textContent !== text) source.textContent = text; };

  /** Aim in -1..1 (x right, y down), from the head (and eyes) or the mouse. */
  function currentAim(now) {
    const head = now - inputAt < HEAD_TIMEOUT;
    if (lock) setSource(`Locked to screen ${lock.n} · wink to release`);
    else if (head) setSource(input.frozen ? 'Held: hands in view' : 'Following your head');
    else setSource('Following your mouse');
    return head ? input : { ...mouse, frozen: false };
  }

  function tick(now) {
    if (!active) return;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
    last = now;
    const a = currentAim(now);
    const clamp01 = (v) => Math.max(0, Math.min(1, v));
    // The offset left by a release fades as the head moves (not while it holds still).
    const fade = Math.exp(-OFFSET_FADE * Math.hypot(a.x - lastAim.x, a.y - lastAim.y));
    offset = { x: offset.x * fade, y: offset.y * fade };
    lastAim = { x: a.x, y: a.y };
    if (lock) {
      const k = 1 - Math.exp(-dt / SNAP_S);
      pan.x += (lock.x - pan.x) * k;
      pan.y += (lock.y - pan.y) * k;
    } else if (!a.frozen) {
      if (opts.mode === 'follow') {
        const k = 1 - Math.exp(-dt / SMOOTH_S);
        pan.x += (clamp01(0.5 + a.x / 2 + offset.x) - pan.x) * k;
        pan.y += (clamp01(0.5 + a.y / 2 + offset.y) - pan.y) * k;
      } else {
        // Speed rises smoothly from the dead zone's edge; per second, in fractions of the range.
        const speed = (v) => { const e = Math.max(0, Math.abs(v) - DEAD) / (1 - DEAD); return Math.sign(v) * e * e * EDGE_SPEED; };
        const range = opts.grid - 1; // scrollable range in stage widths
        pan.x = clamp01(pan.x + (speed(a.x) * dt) / range);
        pan.y = clamp01(pan.y + (speed(a.y) * dt) / range);
      }
    }
    render(a);
    raf = requestAnimationFrame(tick);
  }

  function render(a) {
    const W = stage.clientWidth, H = stage.clientHeight, g = opts.grid;
    const ox = pan.x * (g - 1) * W, oy = pan.y * (g - 1) * H;
    world.style.transform = `translate3d(${-ox}px, ${-oy}px, 0)`;
    const clamp = (v) => Math.max(-1, Math.min(1, v));
    aim.style.transform = `translate(${(0.5 + clamp(a.x) * AIM_REACH) * W}px, ${(0.5 + clamp(a.y) * AIM_REACH) * H}px)`;
    aim.classList.toggle('frozen', !!a.frozen && !lock);
    stage.classList.toggle('locked', !!lock);
    stage.classList.toggle('edge-mode', opts.mode === 'edge');
    // Minimap: the visible part of the canvas, and the aim within it.
    const view = map.querySelector('[data-k=view]'), dot = map.querySelector('[data-k=dot]');
    Object.assign(view.style, { left: `${(pan.x * (g - 1) / g) * 100}%`, top: `${(pan.y * (g - 1) / g) * 100}%`, width: `${100 / g}%`, height: `${100 / g}%` });
    Object.assign(dot.style, { left: `${((pan.x * (g - 1) + 0.5 + clamp(a.x) * AIM_REACH) / g) * 100}%`, top: `${((pan.y * (g - 1) + 0.5 + clamp(a.y) * AIM_REACH) / g) * 100}%` });
    // Reach test: a corner counts once the view has been all the way into it.
    const at = (v, edge) => (edge ? v > 0.985 : v < 0.015);
    for (const [id, ex, ey] of [['tl', 0, 0], ['tr', 1, 0], ['bl', 0, 1], ['br', 1, 1]]) {
      if (!corners.has(id) && at(pan.x, ex) && at(pan.y, ey)) {
        corners.add(id);
        world.querySelector(`[data-corner=${id}]`).classList.add('on');
        reached.textContent = `Corners reached ${corners.size} / 4`;
      }
    }
  }

  return {
    activate() {
      if (active) return;
      if (!world.childElementCount) build();
      active = true; last = 0;
      raf = requestAnimationFrame(tick);
    },
    deactivate() { active = false; cancelAnimationFrame(raf); },
    set(key, value) {
      opts[key] = value;
      if (key === 'grid') build();
    },
    resetReach() { build(); },
    /** Wink (or L): lock onto the panel under the aim, or release. */
    toggleLock,
    /** Per camera frame: head pose (degrees) and gaze (-1..1); `frozen` while hands have focus. */
    setInput(now, { pose, eye, frozen }) {
      if (!pose) return;
      const gaze = eye && !frozen ? opts.eyes : 0;
      input = {
        x: pose.yaw / opts.reach + gaze * (eye?.gx ?? 0),
        y: -(pose.pitch / (opts.reach * 0.75)) - gaze * (eye?.gy ?? 0), // heads tilt less than they turn
        frozen,
      };
      inputAt = now;
    },
  };
}
