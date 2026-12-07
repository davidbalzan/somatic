// Numeric readout with centre-zero meters.
const ROWS = [
  { key: 'yaw', label: 'Turn', pos: 'right', neg: 'left', max: 45 },
  { key: 'pitch', label: 'Tilt', pos: 'up', neg: 'down', max: 35 },
  { key: 'roll', label: 'Lean', pos: 'right', neg: 'left', max: 35 },
];

export function createReadout(root) {
  root.innerHTML = ROWS.map((r) => `
    <div class="grid grid-cols-[3.5rem_minmax(0,1fr)_7.5rem] items-center gap-3">
      <span class="label">${r.label}</span>
      <div class="meter"><i data-bar="${r.key}"></i></div>
      <span class="text-right text-[15px] whitespace-nowrap tabular-nums"><b class="font-display text-3xl font-medium" data-val="${r.key}">0°</b> <span class="opacity-70" data-dir="${r.key}"></span></span>
    </div>`).join('') + `
    <div class="mt-1 grid grid-cols-3 gap-3 border-t border-current/10 pt-3 text-[15px] tabular-nums">
      <div><div class="label">Across</div><span data-val="x">0%</span></div>
      <div><div class="label">Height</div><span data-val="y">0%</span></div>
      <div><div class="label">Distance</div><span data-val="dist">×1.00</span></div>
    </div>`;
  const q = (s) => root.querySelector(s);
  const els = Object.fromEntries(ROWS.map((r) => [r.key, { bar: q(`[data-bar=${r.key}]`), val: q(`[data-val=${r.key}]`), dir: q(`[data-dir=${r.key}]`) }]));
  const x = q('[data-val=x]'), y = q('[data-val=y]'), dist = q('[data-val=dist]');

  return function update(p) {
    for (const r of ROWS) {
      const v = p[r.key], e = els[r.key];
      const f = Math.max(-1, Math.min(1, v / r.max)) * 50;
      e.bar.style.left = `${Math.min(50, 50 + f)}%`;
      e.bar.style.width = `${Math.abs(f)}%`;
      e.val.textContent = `${Math.abs(v).toFixed(0)}°`;
      e.dir.textContent = Math.abs(v) < 2 ? 'centre' : v > 0 ? r.pos : r.neg;
    }
    x.textContent = `${p.x >= 0 ? 'R' : 'L'} ${Math.abs(p.x * 100).toFixed(0)}%`;
    y.textContent = `${p.y <= 0 ? 'Up' : 'Down'} ${Math.abs(p.y * 100).toFixed(0)}%`;
    dist.textContent = p.dist > 1.04 ? `${p.dist.toFixed(2)}× farther` : p.dist < 0.96 ? `${(1 / p.dist).toFixed(2)}× closer` : 'centre';
  };
}
