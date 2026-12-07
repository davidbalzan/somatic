// Rolling 10-second timeline of yaw / pitch / roll on a canvas.
const SPAN_MS = 10_000;
const RANGE = 45;
const SERIES = [
  { key: 'yaw', name: 'Turn', varName: '--series-yaw', width: 2.5 },
  { key: 'pitch', name: 'Tilt', varName: '--series-pitch', width: 1.75 },
  { key: 'roll', name: 'Lean', varName: '--series-roll', width: 1.5 },
];

export function createChart(canvas) {
  const ctx = canvas.getContext('2d');
  const pts = [];
  let W = 0, H = 0;
  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(performance.now());
  };
  const chartResize = new ResizeObserver(resize);
  chartResize.observe(canvas);

  function draw(now) {
    if (!W) return;
    const css = getComputedStyle(document.documentElement);
    const col = (v) => css.getPropertyValue(v).trim();
    const left = 36, right = W < 520 ? 44 : 60, top = 8, bottom = 8;
    const iw = W - left - right, ih = H - top - bottom;
    const X = (t) => left + iw * (1 - (now - t) / SPAN_MS);
    const Y = (v) => top + ih / 2 - (Math.max(-RANGE, Math.min(RANGE, v)) / RANGE) * (ih / 2);

    ctx.clearRect(0, 0, W, H);
    ctx.font = '13px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const v of [-45, -30, -15, 0, 15, 30, 45]) {
      if (W < 520 && Math.abs(v) % 30 === 15) continue;
      ctx.strokeStyle = col('--chart-grid');
      ctx.lineWidth = v === 0 ? 1.5 : 1;
      ctx.beginPath(); ctx.moveTo(left, Y(v)); ctx.lineTo(left + iw, Y(v)); ctx.stroke();
      ctx.fillStyle = col('--chart-text');
      ctx.textAlign = 'right';
      ctx.fillText(`${v > 0 ? '+' : ''}${v}°`, left - 6, Y(v));
    }
    if (pts.length < 2) return;
    for (const s of SERIES.slice().reverse()) {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, X(p.t), Y(p[s.key])));
      ctx.strokeStyle = col(s.varName);
      ctx.lineWidth = s.width;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    // Direct labels at the line ends, nudged apart so they never overlap.
    const last = pts[pts.length - 1];
    const labels = SERIES.map((s) => ({ s, y: Y(last[s.key]) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 16);
    ctx.textAlign = 'left';
    for (const { s, y } of labels) {
      ctx.fillStyle = col(s.varName);
      ctx.fillText(s.name, left + iw + 6, Math.min(H - 8, y));
    }
  }

  return {
    push(t, p) {
      pts.push({ t, yaw: p.yaw, pitch: p.pitch, roll: p.roll });
      while (pts.length && pts[0].t < t - SPAN_MS) pts.shift();
    },
    draw,
  };
}
