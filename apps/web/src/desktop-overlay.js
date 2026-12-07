// The desktop overlay (overlay.html): draws the figure stream relayed by the bridge, so you can see
// at a glance whether the webcam frames you and your hands. The canvas is the camera's whole frame;
// its edge is drawn faintly and lights up on any side a hand is about to leave.
import { createBridge } from './driver/bridge.js';
import { createOverlay } from './views/overlay.js';
import { decodeFigure } from './figure.js';

const STALE_MS = 1000;     // no frames for this long: show the empty frame and a hint
const EDGE = 0.04;         // a hand point this close to an edge (of 0..1) lights that edge
const WIDTH = 480;         // canvas resolution; the height follows the camera's aspect

const canvas = document.getElementById('figure');
const ctx = canvas.getContext('2d');
const figure = createOverlay(canvas, { line: 1.3, meshColor: 'rgba(223,241,247,.6)' });
let staleTimer = 0;

/** The camera frame's edge; sides a hand is near are drawn in amber. */
function drawFrame(hands) {
  const { width: w, height: h } = canvas;
  const near = { left: false, right: false, top: false, bottom: false };
  for (const hand of hands) {
    for (const p of hand.lm) {
      near.left ||= p.x < EDGE; near.right ||= p.x > 1 - EDGE;
      near.top ||= p.y < EDGE; near.bottom ||= p.y > 1 - EDGE;
    }
  }
  const inset = 2, r = 14;
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(223,241,247,.28)';
  ctx.beginPath();
  ctx.roundRect(inset, inset, w - inset * 2, h - inset * 2, r);
  ctx.stroke();
  ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.strokeStyle = '#f2a20c';
  const side = (on, x0, y0, x1, y1) => { if (on) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); } };
  side(near.left, inset, r, inset, h - r);
  side(near.right, w - inset, r, w - inset, h - r);
  side(near.top, r, inset, w - r, inset);
  side(near.bottom, r, h - inset, w - r, h - inset);
}

/**
 * The bridge only shows this window while a page is tracking, so no frames means that page doesn't
 * send them: usually a tab still running code from before the overlay existed.
 */
function idle() {
  if (!canvas.height || canvas.width !== WIDTH) { canvas.width = WIDTH; canvas.height = Math.round(WIDTH * 9 / 16); }
  figure.clear();
  drawFrame([]);
  const { width: w, height: h } = canvas;
  ctx.save();
  ctx.translate(w, 0); ctx.scale(-1, 1); // the canvas is mirrored; text must not be
  ctx.fillStyle = 'rgba(223,241,247,.85)';
  ctx.textAlign = 'center';
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillText('No picture from the tracker', w / 2, h / 2 - 8);
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('Reload the Somatic tab', w / 2, h / 2 + 22);
  ctx.restore();
}
staleTimer = setTimeout(idle, STALE_MS);

createBridge({
  path: '/overlay/ws',
  onMessage(msg) {
    if (msg.type !== 'figure') return;
    const f = decodeFigure(msg);
    const height = Math.round((WIDTH * f.h) / f.w);
    if (canvas.width !== WIDTH || canvas.height !== height) { canvas.width = WIDTH; canvas.height = height; }
    figure.draw({ face: f.face, pose: f.pose, hands: f.hands, mesh: true });
    drawFrame(f.hands);
    clearTimeout(staleTimer);
    staleTimer = setTimeout(idle, STALE_MS);
  },
});
