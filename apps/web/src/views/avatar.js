// CSS-3D wireframe head that mirrors the tracked pose, eyes and expression.
const W = 150, H = 190, R = 75; // head half-depth ~ half-width
const FACE_Z = R * 0.86;

function build() {
  const parts = [];
  // Meridians: vertical ellipses rotated around the Y axis.
  for (let a = 0; a < 180; a += 30) {
    parts.push(`<div class="ring" style="width:${W}px;height:${H}px;margin:${-H / 2}px 0 0 ${-W / 2}px;transform:rotateY(${a}deg)"></div>`);
  }
  // Parallels: horizontal circles stacked along Y, shrinking toward the poles.
  for (let k = -3; k <= 3; k++) {
    const y = (k / 4) * (H / 2);
    const r = Math.sqrt(1 - (y / (H / 2)) ** 2);
    const d = 2 * R * r;
    parts.push(`<div class="ring" style="width:${d}px;height:${d}px;margin:${-d / 2}px 0 0 ${-d / 2}px;transform:translateY(${y}px) rotateX(90deg)"></div>`);
  }
  // Face features on the front surface; the inner element carries the expression.
  const at = (x, y, z, inner) => `<div class="feature-at" style="transform:translate3d(${x}px,${y}px,${z}px)">${inner}</div>`;
  for (const [side, x] of [['sl', -24], ['sr', 24]]) {
    parts.push(at(x, -16, FACE_Z, `<div class="av-eye" data-eye="${side}"><i></i></div>`));
    parts.push(at(x, -34, FACE_Z * 0.97, `<div class="av-brow" data-brow="${side}"></div>`));
  }
  parts.push(at(0, 36, FACE_Z * 0.95, '<div class="av-mouth" data-mouth></div>'));
  parts.push(`<div class="ray" style="transform:translateZ(${R}px) rotateY(-90deg)"></div>`);
  parts.push(`<div class="tip" style="transform:translateZ(${R + 120}px)"></div>`);
  return parts.join('');
}

export function createAvatar(scene) {
  scene.innerHTML = `<div class="shadow"></div><div class="head">${build()}</div>`;
  const head = scene.querySelector('.head');
  const shadow = scene.querySelector('.shadow');
  // Mirror: your right eye is drawn on the screen's right (sr).
  const eyes = { R: scene.querySelector('[data-eye=sr]'), L: scene.querySelector('[data-eye=sl]') };
  const brows = [...scene.querySelectorAll('[data-brow]')];
  const mouth = scene.querySelector('[data-mouth]');
  return {
    idle(on) { scene.classList.toggle('idle', on); if (on) head.style.transform = ''; },
    update({ yaw, pitch, roll, x, y, dist }, eye, expr) {
      const tx = x * 60, ty = y * 40, sc = Math.min(1.4, Math.max(0.6, 1 / dist));
      head.style.transform = `translate(${tx}px,${ty}px) scale(${sc}) rotateY(${yaw}deg) rotateX(${pitch}deg) rotateZ(${roll}deg)`;
      shadow.style.transform = `translateX(${tx}px) scaleX(${sc})`;
      if (!eye) return;
      for (const s of ['R', 'L']) {
        const open = Math.max(0.08, Math.min(1, s === 'R' ? eye.openR : eye.openL));
        eyes[s].style.transform = `scaleY(${open})`;
        eyes[s].firstChild.style.transform = `translate(${eye.gx * 5}px, ${-eye.gy * 3}px)`;
      }
      const lift = expr.browsUp * 9 - expr.browsDown * 5;
      for (const b of brows) {
        const tilt = (b.dataset.brow === 'sl' ? 1 : -1) * expr.browsDown * 14; // inner ends drop when frowning
        b.style.transform = `translateY(${-lift}px) rotate(${tilt}deg)`;
      }
      mouth.style.width = `${30 + expr.smile * 16 - expr.pucker * 14}px`;
      mouth.style.height = `${4 + expr.jaw * 26}px`;
      mouth.style.borderRadius = expr.smile > 0.3 && expr.jaw < 0.25 ? '0 0 40px 40px' : '50%';
    },
  };
}
