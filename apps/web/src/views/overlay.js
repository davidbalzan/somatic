// Draws the face mesh, marker dots, gaze ray, iris rings and hand skeletons over the
// (CSS-mirrored) video. Everything is drawn in raw camera coordinates.
import { TESSELATION, HAND_CONNECTIONS } from '../tracker.js';
import { MARKERS, LM } from '../pose.js';
import { irisRings } from '../eyes.js';

const PINK = '#ff2e7e', CYAN = '#7fd3ea', ICE = 'rgba(223,241,247,.42)';
const TIPS = [4, 8, 12, 16, 20];

/** `line` scales every stroke and dot (for small canvases); `meshColor` is the face mesh's colour. */
export function createOverlay(canvas, { line = 1, meshColor = ICE } = {}) {
  const ctx = canvas.getContext('2d');

  function dot(x, y, r, fill, stroke, lw) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  function drawFace(lm, pose, mesh, w, h, s) {
    const px = (i) => [lm[i].x * w, lm[i].y * h];
    if (mesh) {
      ctx.beginPath();
      for (const { start, end } of TESSELATION) {
        const a = px(start), b = px(end);
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      }
      ctx.strokeStyle = meshColor;
      ctx.lineWidth = s * 1.1;
      ctx.stroke();
    }
    // Gaze ray from the nose tip along the face normal.
    const [nx, ny] = px(LM.nose);
    const len = pose.size * w * 2.2;
    ctx.beginPath();
    ctx.moveTo(nx, ny);
    ctx.lineTo(nx + pose.fwd[0] * len, ny + pose.fwd[1] * len);
    ctx.strokeStyle = PINK; ctx.lineWidth = 3 * s; ctx.lineCap = 'round';
    ctx.stroke();

    ctx.lineWidth = 2 * s; ctx.strokeStyle = CYAN;
    for (const ring of irisRings(lm)) {
      ctx.beginPath();
      ctx.arc(ring.x * w, ring.y * h, ring.r * w, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const i of MARKERS) { const [x, y] = px(i); dot(x, y, 4 * s, PINK, '#fff', 1.5 * s); }
  }

  function drawHand(hand, w, h, s) {
    const px = (i) => [hand.lm[i].x * w, hand.lm[i].y * h];
    ctx.beginPath();
    for (const { start, end } of HAND_CONNECTIONS) {
      const a = px(start), b = px(end);
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    }
    ctx.strokeStyle = 'rgba(223,241,247,.85)'; ctx.lineWidth = 2.5 * s; ctx.lineCap = 'round';
    ctx.stroke();
    for (let i = 0; i < 21; i++) {
      const [x, y] = px(i);
      const tip = TIPS.includes(i);
      dot(x, y, (tip ? 5 : 3) * s, tip ? PINK : CYAN, tip ? '#fff' : null, 1.5 * s);
    }
    if (hand.pinching) {
      const [ax, ay] = px(4), [bx, by] = px(8);
      ctx.beginPath();
      ctx.arc((ax + bx) / 2, (ay + by) / 2, 14 * s, 0, Math.PI * 2);
      ctx.strokeStyle = PINK; ctx.lineWidth = 3 * s;
      ctx.stroke();
    }
  }

  return {
    clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); },
    /** face: landmarks or null; pose: raw pose for the face; hands: analyzed hands. */
    draw({ face, pose, hands, mesh }) {
      const { width: w, height: h } = canvas;
      ctx.clearRect(0, 0, w, h);
      const s = Math.max(1, w / 640) * line;
      if (face) drawFace(face, pose, mesh, w, h, s);
      for (const hand of hands) drawHand(hand, w, h, s);
    },
  };
}
