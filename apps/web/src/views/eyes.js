// Two large mirrored eyes (SVG) plus blink and gaze stats.
const EYE_W = 120, EYE_H = 64;

// Almond outline centred on 0,0; lids close by scaling a clip toward the middle.
const almond = `M${-EYE_W / 2} 0 Q 0 ${-EYE_H} ${EYE_W / 2} 0 Q 0 ${EYE_H} ${-EYE_W / 2} 0 Z`;

function eyeSvg(id) {
  return `<g data-eye="${id}">
    <clipPath id="clip-${id}"><path data-lid d="${almond}"/></clipPath>
    <path d="${almond}" fill="var(--eye-white)" stroke="currentColor" stroke-opacity=".25"/>
    <g clip-path="url(#clip-${id})">
      <g data-iris><circle r="21" fill="var(--series-pitch)"/><circle r="9" fill="#06222e"/><circle cx="-5" cy="-6" r="3.5" fill="#fff" fill-opacity=".85"/></g>
    </g>
    <path data-line d="M${-EYE_W / 2} 0 Q 0 0 ${EYE_W / 2} 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0"/>
  </g>`;
}

const gazeWord = (gx, gy) => {
  const h = gx > 0.25 ? 'right' : gx < -0.25 ? 'left' : '';
  const v = gy > 0.25 ? 'up' : gy < -0.25 ? 'down' : '';
  return v && h ? `${v} ${h}` : v || h || 'straight ahead';
};

export function createEyesView(root) {
  root.innerHTML = `
    <svg viewBox="-160 -50 320 100" class="h-[150px] w-full" aria-label="Your eyes, mirrored">
      <g transform="translate(-74 0)">${eyeSvg('sl')}</g>
      <g transform="translate(74 0)">${eyeSvg('sr')}</g>
    </svg>
    <dl class="mt-3 grid grid-cols-3 gap-3 border-t border-current/10 pt-3 text-[15px] tabular-nums">
      <div><dt class="label">Looking</dt><dd data-k="gaze" class="whitespace-nowrap">–</dd></div>
      <div><dt class="label">Blinks</dt><dd data-k="blinks">0</dd></div>
      <div><dt class="label">Last minute</dt><dd data-k="rate">0 / min</dd></div>
    </dl>`;
  // Mirror view: your right eye appears on the screen's right.
  const eyes = { R: root.querySelector('[data-eye=sr]'), L: root.querySelector('[data-eye=sl]') };
  const parts = Object.fromEntries(Object.entries(eyes).map(([k, g]) => [k, {
    lid: g.querySelector('[data-lid]'), iris: g.querySelector('[data-iris]'), line: g.querySelector('[data-line]'),
  }]));
  const k = (name) => root.querySelector(`[data-k=${name}]`);
  const gaze = k('gaze'), blinks = k('blinks'), rate = k('rate');

  return function update(eye, stats) {
    for (const side of ['R', 'L']) {
      const open = Math.min(1, side === 'R' ? eye.openR : eye.openL);
      const p = parts[side];
      p.lid.setAttribute('transform', `scale(1 ${Math.max(0.02, open)})`);
      p.iris.setAttribute('transform', `translate(${eye.gx * 30} ${-eye.gy * 14})`);
      p.line.setAttribute('opacity', open < 0.15 ? 1 : 0);
    }
    gaze.textContent = gazeWord(eye.gx, eye.gy);
    blinks.textContent = stats.total;
    rate.textContent = `${stats.perMin} / min`;
  };
}
