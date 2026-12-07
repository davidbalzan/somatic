// Facial expression from MediaPipe blendshapes (ARKit-style, 0..1), relative to your neutral face.
// Left/right pairs are averaged, so side naming conventions don't matter.
export const MEASURES = [
  { key: 'smile', label: 'Smile', from: ['mouthSmileLeft', 'mouthSmileRight'] },
  { key: 'jaw', label: 'Mouth open', from: ['jawOpen'] },
  { key: 'browsUp', label: 'Brows raised', from: ['browInnerUp', 'browOuterUpLeft', 'browOuterUpRight'] },
  { key: 'browsDown', label: 'Brows lowered', from: ['browDownLeft', 'browDownRight'] },
  { key: 'frown', label: 'Frown', from: ['mouthFrownLeft', 'mouthFrownRight'] },
  { key: 'pucker', label: 'Pucker', from: ['mouthPucker'] },
  { key: 'puff', label: 'Cheek puff', from: ['cheekPuff'] },
  { key: 'squint', label: 'Squint', from: ['eyeSquintLeft', 'eyeSquintRight'] },
  { key: 'wide', label: 'Eyes wide', from: ['eyeWideLeft', 'eyeWideRight'] },
  { key: 'sneer', label: 'Sneer', from: ['noseSneerLeft', 'noseSneerRight'] },
];

/** Raw measures straight from blendshapes. */
export function measureExpression(shapes) {
  return Object.fromEntries(MEASURES.map((m) => [m.key, m.from.reduce((s, k) => s + (shapes[k] ?? 0), 0) / m.from.length]));
}

export function averageExpression(samples) {
  return Object.fromEntries(MEASURES.map(({ key }) => [key, samples.reduce((s, e) => s + e[key], 0) / samples.length]));
}

/** Rescale so your neutral face reads 0 and the full range still reaches 1. */
export function relativeExpression(raw, zero) {
  return Object.fromEntries(MEASURES.map(({ key }) => {
    const n = Math.min(zero[key], 0.9);
    return [key, Math.max(0, Math.min(1, (raw[key] - n) / (1 - n)))];
  }));
}

/** One name for the face, checked in priority order. */
export function classify(e) {
  if (e.browsUp > 0.45 && (e.jaw > 0.3 || e.wide > 0.3)) return 'Surprised';
  if (e.smile > 0.45) return e.jaw > 0.3 ? 'Laughing' : 'Smiling';
  if (e.pucker > 0.55) return 'Kissy face';
  if (e.puff > 0.45) return 'Puffed cheeks';
  if (e.browsDown > 0.45) return e.sneer > 0.3 ? 'Angry' : 'Frowning';
  if (e.frown > 0.35) return 'Sad';
  if (e.jaw > 0.4) return 'Mouth open';
  if (e.browsUp > 0.5) return 'Eyebrows raised';
  if (e.sneer > 0.4) return 'Sneering';
  if (e.squint > 0.5) return 'Squinting';
  return 'Neutral';
}
