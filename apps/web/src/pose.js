// Pure geometry: face landmarks -> head pose. Angles in degrees, mirrored so they
// read like a mirror: +yaw = turned to your right, +pitch = up, +roll = tilt to your right.
export const LM = { nose: 1, forehead: 10, chin: 152, rCheek: 234, lCheek: 454, rEye: 33, lEye: 263 };
export const MARKERS = Object.values(LM);

const DEG = 180 / Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

/** Raw (un-calibrated) pose. lm: normalized landmarks; w,h: video size in px. */
export function estimatePose(lm, w, h) {
  // Pixel space: x right, y down, z away from camera (same scale as x).
  const p = (i) => [lm[i].x * w, lm[i].y * h, lm[i].z * w];
  const right = unit(sub(p(LM.lCheek), p(LM.rCheek)));
  const up = unit(sub(p(LM.forehead), p(LM.chin)));
  const fwd = unit(cross(right, up)); // points out of the face, toward the camera when frontal
  const eyes = Math.hypot(...sub(p(LM.lEye), p(LM.rEye)).slice(0, 2));
  return {
    yaw: Math.atan2(-fwd[0], -fwd[2]) * DEG,
    pitch: Math.atan2(-fwd[1], Math.hypot(fwd[0], fwd[2])) * DEG,
    roll: -Math.atan2(right[1], right[0]) * DEG,
    x: (0.5 - lm[LM.nose].x) * 2, // -1 left .. +1 right (mirrored)
    y: (lm[LM.nose].y - 0.5) * 2, // -1 top .. +1 bottom
    size: eyes / w,               // apparent size, for distance
    fwd,
  };
}

/** Pose relative to a calibration (neutral) pose. */
export function relativePose(raw, zero) {
  if (!zero) return { ...raw, dist: 1 };
  return {
    ...raw,
    yaw: raw.yaw - zero.yaw,
    pitch: raw.pitch - zero.pitch,
    roll: raw.roll - zero.roll,
    dist: zero.size / raw.size, // 1 = calibrated distance, >1 farther
  };
}

/** Average several raw poses into a neutral pose. */
export function averagePose(samples) {
  const keys = ['yaw', 'pitch', 'roll', 'size'];
  return Object.fromEntries(keys.map((k) => [k, samples.reduce((s, p) => s + p[k], 0) / samples.length]));
}

const IPD_CM = 6.3; // average distance between pupils
const IRIS_R = 468, IRIS_L = 473;

/**
 * Eye midpoint relative to the webcam, in cm, from the pupil spacing and an assumed
 * horizontal field of view. Mirrored: +x = your right, +y = up, z = distance.
 */
export function eyePosition(lm, w, h, yawDeg, hfovDeg = 60) {
  const f = w / 2 / Math.tan((hfovDeg * Math.PI) / 360);
  const a = [lm[IRIS_R].x * w, lm[IRIS_R].y * h], b = [lm[IRIS_L].x * w, lm[IRIS_L].y * h];
  // Turning your head shortens the projected spacing; undo that so turning doesn't read as moving away.
  const ipdPx = Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(0.5, Math.cos((yawDeg * Math.PI) / 180));
  const z = (f * IPD_CM) / ipdPx;
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  return { x: (-(mx - w / 2) / f) * z, y: (-(my - h / 2) / f) * z, z };
}
