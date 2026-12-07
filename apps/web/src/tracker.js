// MediaPipe wrappers, all on-device: Face Landmarker (478 3D points + blendshapes) and
// Gesture Recognizer (21 points per hand, handedness, 7 canned gestures).
import { FilesetResolver, FaceLandmarker, GestureRecognizer } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

export const TESSELATION = FaceLandmarker.FACE_LANDMARKS_TESSELATION;
export const HAND_CONNECTIONS = GestureRecognizer.HAND_CONNECTIONS;

let filesetPromise = null;
const fileset = () => (filesetPromise ??= FilesetResolver.forVisionTasks(WASM));
async function gpuOrCpu(make) {
  try { return await make('GPU'); } catch { return make('CPU'); }
}

export async function createTracker() {
  const fs = await fileset();
  return gpuOrCpu((delegate) => FaceLandmarker.createFromOptions(fs, {
    baseOptions: { modelAssetPath: FACE_MODEL, delegate },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
  }));
}

export async function createHandTracker() {
  const fs = await fileset();
  return gpuOrCpu((delegate) => GestureRecognizer.createFromOptions(fs, {
    baseOptions: { modelAssetPath: HAND_MODEL, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    // Stricter than the 0.5 defaults: folds in clothing were passing as hands. Presence is the
    // landmark model's "this really is a hand" score; real hands sit well above it.
    minHandDetectionConfidence: 0.7,
    minHandPresenceConfidence: 0.8,
    minTrackingConfidence: 0.7,
  }));
}

/** First face as { lm: 478 landmarks, shapes: { blendshapeName: 0..1 } }, or null. */
export function detect(landmarker, video, now) {
  const r = landmarker.detectForVideo(video, now);
  const lm = r.faceLandmarks?.[0];
  if (!lm) return null;
  const shapes = {};
  for (const c of r.faceBlendshapes?.[0]?.categories ?? []) shapes[c.categoryName] = c.score;
  return { lm, shapes };
}

/**
 * Hands as [{ lm, side: 'L' | 'R' (the person's own hand), gesture: { name, score } | null }].
 * Handedness refers to the subject's hands when the frame is not mirrored, which ours isn't.
 */
export function detectHands(recognizer, video, now) {
  const r = recognizer.recognizeForVideo(video, now);
  return r.landmarks.map((lm, i) => {
    const g = r.gestures[i]?.[0];
    return {
      lm,
      side: r.handedness[i]?.[0]?.categoryName === 'Left' ? 'L' : 'R',
      gesture: g && g.categoryName !== 'None' ? { name: g.categoryName, score: g.score } : null,
    };
  });
}
