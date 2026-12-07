// App wiring: camera -> frames -> tracker -> pose -> filters -> views, and gestures -> driver.
import { startCamera, stopCamera } from './camera.js';
import { startFrames } from './frames.js';
import { createBridge } from './driver/bridge.js';
import { createDispatcher } from './driver/dispatcher.js';
import { createActionsView } from './views/actions.js';
import { createTracker, detect, createHandTracker, detectHands } from './tracker.js';
import { analyzeHand, handTracker, toReach } from './hands.js';
import { estimatePose, relativePose, averagePose, eyePosition } from './pose.js';
import { filterBank } from './filter.js';
import { gestureDetector } from './gestures.js';
import { createOverlay } from './views/overlay.js';
import { createAvatar } from './views/avatar.js';
import { createReadout } from './views/readout.js';
import { createChart } from './views/chart.js';
import { createPointer } from './views/pointer.js';
import { measureEyes, averageEyes, relativeEyes, blinkDetector } from './eyes.js';
import { measureExpression, averageExpression, relativeExpression, classify } from './expression.js';
import { createEyesView } from './views/eyes.js';
import { createExpressionView } from './views/expression.js';
import { createWindowView } from './views/window3d.js';
import { createHandsView } from './views/hands.js';
import { createHandFocus } from './focus.js';
import { createDesktopView } from './views/desktop.js';

const $ = (id) => document.getElementById(id);
const ui = {
  start: $('btn-start'), center: $('btn-center'), mesh: $('opt-mesh'), smooth: $('opt-smooth'), hands: $('opt-hands'),
  video: $('video'), canvas: $('overlay'), intro: $('intro'), introMsg: $('intro-msg'),
  status: $('chip-status'), fps: $('chip-fps'), gesture: $('gesture'),
};

const CALIBRATION_FRAMES = 20;
const prefs = (() => { try { return JSON.parse(localStorage.getItem('somatic') ?? localStorage.getItem('head-tracker') ?? '{}'); } catch { return {}; } })();
if (prefs.mesh !== undefined) ui.mesh.checked = prefs.mesh;
if (prefs.smooth !== undefined) ui.smooth.value = prefs.smooth;
if (prefs.hands !== undefined) ui.hands.checked = prefs.hands;
if (prefs.steer === 'eyes' || prefs.steer === 'hand') $(`steer-${prefs.steer}`).checked = true;
const steerMode = () => document.querySelector('input[name=steer]:checked').value;
const savePrefs = () => {
  try { localStorage.removeItem('head-tracker'); localStorage.setItem('somatic', JSON.stringify({ mesh: ui.mesh.checked, smooth: ui.smooth.value, steer: steerMode(), hands: ui.hands.checked })); } catch { /* storage unavailable */ }
};

const overlay = createOverlay(ui.canvas);
// Outside the tracker tab, a transparent wireframe of you (face mesh and hands) in the corner.
const figureCanvas = Object.assign(document.createElement('canvas'), { className: 'figure mirror absolute inset-0 size-full object-contain' });
const figure = createOverlay(figureCanvas, { line: 1.4, meshColor: 'rgba(223,241,247,.6)' });
let lastFace = null; // { lm, pose }: kept while the face model is paused for the hands
const avatar = createAvatar($('avatar'));
const readout = createReadout($('readout'));
const chart = createChart($('chart'));
const pointer = createPointer($('pad'), $('cursor'), $('target'), $('score'), $('avg'));
const eyesView = createEyesView($('eyes'));
const expressionView = createExpressionView($('expression'));
const gestures = gestureDetector();
const blinks = blinkDetector();
const handsView = createHandsView($('hands'));
const trackHands = handTracker();
const handFocus = createHandFocus();
const windowView = createWindowView({
  stage: $('win-stage'), canvas: $('win-canvas'), source: $('win-source'), loading: $('win-loading'),
  toReach,
  onShape: (shape) => { $(`shape-${shape}`).checked = true; },
  onDepth: (depth) => { $('win-depth').value = Math.round(depth * 100); },
});
const desktopView = createDesktopView({
  stage: $('dt-stage'), world: $('dt-world'), aim: $('dt-aim'), map: $('dt-map'), source: $('dt-source'), reached: $('dt-reached'),
});
const filters = filterBank(['yaw', 'pitch', 'roll', 'x', 'y', 'dist']);
const eyeFilters = filterBank(['gx', 'gy']);
const headFilters = filterBank(['x', 'y', 'z']);
const setSmoothing = () => {
  const a = ui.smooth.value / 100;
  filters.set(a); eyeFilters.set(Math.min(1, a + 0.25)); headFilters.set(a * 0.8);
};
setSmoothing();
let exprSmooth = null; // light EMA so meters don't flicker

let handRecognizer = null, handLoading = null;
let landmarker = null, modelLoading = null, running = false, zero = null, calib = [];
let view = 'tracker';
let frameSource = null, frames = 0, fps = 0, fpsT = performance.now(), gestureTimer = 0;

// Driver: the bridge performs actions; the dispatcher decides what to send it.
const driverChip = $('driver-chip');
const actionsView = createActionsView($('actions'), {
  onChange: (config) => bridge.send({ type: 'setConfig', config }),
  onTest: (action) => bridge.send({ type: 'test', action }),
  onArm: (on) => { dispatcher.armed = on; updateDriverChip(); sendStatus(); },
});
const bridge = createBridge({
  onConfig: (msg) => { dispatcher.setConfig(msg.config); actionsView.config(msg); },
  onMessage: (msg) => (msg.type === 'setArmed' ? actionsView.setArmed(msg.armed) : actionsView.message(msg)),
  onStatus: (s) => { actionsView.status(s); updateDriverChip(); sendStatus(); },
});
// Feeds the bridge's tray indicator. Sent from the frame loop (once a second) so that if frames
// stop, the reports stop too and the indicator shows "paused" instead of claiming to track.
function sendStatus() { bridge.send({ type: 'status', camera: running, armed: dispatcher.armed, fps }); }
const dispatcher = createDispatcher(bridge, { onFire: (id, bound) => actionsView.fired(id, bound) });
function updateDriverChip() {
  driverChip.hidden = !bridge.connected;
  driverChip.classList.toggle('on', dispatcher.armed);
  driverChip.classList.toggle('ready', !dispatcher.armed);
  driverChip.textContent = dispatcher.armed ? 'Driver on' : 'Driver off';
}

const setStatus = (text) => { ui.status.textContent = text; };
const recenter = () => {
  zero = null; calib = []; exprSmooth = null;
  handFocus.reset();
  filters.reset(); eyeFilters.reset(); headFilters.reset();
  setStatus('Calibrating: look straight at the screen, relaxed face');
};

const GESTURE_TEXT = { nod: 'Nod: yes', shake: 'Shake: no', 'wink-right': 'Right wink', 'wink-left': 'Left wink' };
function showGesture(text) {
  const badge = view === 'window' ? $('win-gesture') : ui.gesture;
  badge.textContent = text;
  badge.classList.add('on');
  clearTimeout(gestureTimer);
  gestureTimer = setTimeout(() => badge.classList.remove('on'), 1100);
}

// One camera frame: detect, update state, feed the driver, and draw whatever view is showing.
function onFrame(source, w, h, now) {
  if (!running) return;
  const { canvas } = ui;
  if (canvas.width !== w) { canvas.width = w; canvas.height = h; }
  const fw = 480, fh = Math.round((fw * h) / w);
  if (figureCanvas.height !== fh) { figureCanvas.width = fw; figureCanvas.height = fh; }
  if (now - fpsT > 1000) {
    fps = Math.round((frames * 1000) / (now - fpsT));
    ui.fps.textContent = `${fps} fps`;
    frames = 0; fpsT = now;
    sendStatus();
  }
  const handOut = handRecognizer && ui.hands.checked
    ? trackHands(now, detectHands(handRecognizer, source, now).map((hand) => analyzeHand(hand, w, h)))
    : { hands: [], events: [] };
  // While the hands have the focus, the face model doesn't run and the head holds still.
  const focused = handFocus.update(now, handOut.hands.length > 0);
  const face = focused ? null : detect(landmarker, source, now);
  frames++;
  let raw = null, live = null, eye = null, blink = null, headEvent = null;

  if (focused) {
    setStatus('Focused on hands: head held');
  } else if (!face) {
    setStatus(handOut.hands.length ? 'Tracking hands, no face in view' : 'No face in view');
  } else {
    const { lm, shapes } = face;
    const pose0 = estimatePose(lm, w, h);
    lastFace = { lm, pose: pose0 };
    raw = { pose: pose0, eyes: measureEyes(lm, w, h, shapes), expr: measureExpression(shapes), head: eyePosition(lm, w, h, pose0.yaw) };
    if (!zero) {
      calib.push(raw);
      if (calib.length >= CALIBRATION_FRAMES) {
        zero = {
          pose: averagePose(calib.map((c) => c.pose)),
          eyes: averageEyes(calib.map((c) => c.eyes)),
          expr: averageExpression(calib.map((c) => c.expr)),
          head: ['x', 'y', 'z'].reduce((o, k) => ({ ...o, [k]: calib.reduce((sum, c) => sum + c.head[k], 0) / calib.length }), {}),
        };
        setStatus('Tracking');
      }
    } else {
      setStatus('Tracking');
      const eyeRaw = relativeEyes(raw.eyes, zero.eyes);
      eye = { ...eyeRaw, ...eyeFilters.apply(eyeRaw, now) }; // openness stays raw so blinks show
      const exprNow = relativeExpression(raw.expr, zero.expr);
      exprSmooth = exprSmooth ? Object.fromEntries(Object.entries(exprNow).map(([k, v]) => [k, exprSmooth[k] + 0.5 * (v - exprSmooth[k])])) : exprNow;
      blink = blinks(now, eyeRaw);
      live = {
        pose: filters.apply(relativePose(raw.pose, zero.pose), now),
        head: { ...headFilters.apply({ x: raw.head.x - zero.head.x, y: raw.head.y - zero.head.y, z: raw.head.z }, now), z0: zero.head.z },
      };
      // Head gestures only from live tracking, not while held or easing back.
      if (!handFocus.easing) headEvent = gestures(now, live.pose.yaw, live.pose.pitch) ?? (blink.event?.startsWith('wink') ? blink.event : null);
    }
  }

  // Head values everyone uses: live, held while focused on hands, or easing back afterwards.
  const held = handFocus.output(now, live);
  const pose = held?.pose ?? null, head = held?.head ?? null;
  if (head) windowView.setHead(head, now);
  if (view === 'desktop') {
    desktopView.setInput(now, { pose, eye: live ? eye : null, frozen: focused });
    if (headEvent?.startsWith('wink')) desktopView.toggleLock();
  }
  if (pose) chart.push(now, pose);
  if (headEvent && view !== 'actions') showGesture(GESTURE_TEXT[headEvent]);
  if (view === 'tracker' && live) {
    avatar.update(pose, eye, exprSmooth);
    readout(pose);
    eyesView(eye, blink);
    expressionView(exprSmooth, classify(exprSmooth));
  }

  dispatcher.update({ now, handOut, headEvent, pose, head });
  if (view === 'actions') actionsView.pose(pose && head && { ...pose, ...head, z: head.z - head.z0 });

  windowView.setHands(handOut.hands, now);
  for (const e of handOut.events) {
    windowView.onHandEvent(e);
    // Clicks are for the driver; in 3D, pinching to grab is constant, so skip index-tap badges too.
    if (e.type === 'click' || (view === 'window' && e.type === 'tap' && e.finger === 'index')) continue;
    if (view !== 'actions') showGesture(e.name);
  }
  if (view !== 'tracker') {
    // While the hands have the focus the face holds its last shape, like the head values do.
    const shown = face || focused ? lastFace : null;
    figure.draw({ face: shown?.lm ?? null, pose: shown?.pose, hands: handOut.hands, mesh: true });
  }
  if (view === 'tracker') {
    overlay.draw({ face: face?.lm ?? null, pose: raw?.pose, hands: handOut.hands, mesh: ui.mesh.checked });
    handsView(handOut.hands);
    const steer = handOut.hands.find((x) => x.side === 'R') ?? handOut.hands[0];
    pointer(now, { pose, eye, hand: steer ? toReach(steer.tip) : null }, steerMode());
  }
}

// Screen-rate work (the chart). Pauses with the tab; tracking itself doesn't.
function paint(now) {
  if (!running) return;
  if (view === 'tracker') chart.draw(now);
  requestAnimationFrame(paint);
}

function cameraErrorMessage(err) {
  switch (err.name) {
    case 'NotAllowedError':
      return /system/i.test(err.message)
        ? 'macOS is blocking the camera for this browser. Turn it on in System Settings › Privacy & Security › Camera, restart the browser, then press Start camera.'
        : 'Camera access is blocked for this page. Click the camera icon in the address bar, choose Allow, then press Start camera.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is busy or failed to start. Close other apps using it (Zoom, FaceTime, Photo Booth), then press Start camera.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No usable camera was found. Connect one, then press Start camera.';
    default:
      return `Could not start: ${err.message || err.name}`;
  }
}

async function start() {
  ui.start.disabled = true;
  try {
    setStatus('Starting camera…');
    // Load the model while the permission prompt is open.
    modelLoading ??= createTracker().catch((e) => { modelLoading = null; throw e; });
    // Hands are optional: if their model fails, everything else still runs.
    handLoading ??= createHandTracker().catch((e) => { handLoading = null; console.error('[somatic] hand model', e); return null; });
    const pending = setTimeout(() => {
      setStatus('Waiting for camera permission');
      ui.introMsg.textContent = 'Click Allow on the camera prompt next to the address bar. No prompt? Click the camera icon at the right of the address bar.';
    }, 800);
    try { await startCamera(ui.video); } finally { clearTimeout(pending); }
    setStatus('Loading face model…');
    ui.introMsg.textContent = 'Loading the face model (first time takes a few seconds)…';
    landmarker = await modelLoading;
    handRecognizer = await handLoading;
  } catch (err) {
    stopCamera(ui.video);
    ui.start.disabled = false;
    setStatus('Camera off');
    ui.introMsg.textContent = cameraErrorMessage(err);
    console.error('[somatic]', err);
    return;
  }
  ui.intro.hidden = true;
  ui.fps.classList.remove('hidden');
  ui.start.textContent = 'Stop camera';
  ui.start.disabled = false;
  ui.center.disabled = false;
  avatar.idle(false);
  recenter();
  running = true;
  $('win-thumb').hidden = false;
  $('act-thumb').hidden = false;
  $('dt-thumb').hidden = false;
  frames = 0; fps = 0; fpsT = performance.now();
  frameSource = startFrames(ui.video.srcObject, ui.video, onFrame);
  sendStatus();
  requestAnimationFrame(paint);
}

function stop() {
  running = false;
  frameSource?.stop();
  frameSource = null;
  fps = 0;
  sendStatus();
  stopCamera(ui.video);
  overlay.clear();
  figure.clear();
  lastFace = null;
  ui.intro.hidden = false;
  ui.introMsg.textContent = 'Camera is off.';
  ui.fps.classList.add('hidden');
  ui.start.textContent = 'Start camera';
  ui.center.disabled = true;
  $('win-thumb').hidden = true;
  $('act-thumb').hidden = true;
  $('dt-thumb').hidden = true;
  avatar.idle(true);
  setStatus('Camera off');
}

// Tabs (#tracker / #window / #actions). The one <video> moves to whichever view is showing, so it
// stays rendered (it's the camera preview; frames for tracking come from frames.js).
const VIEWS = ['tracker', 'window', 'desktop', 'actions'];
function showView() {
  view = VIEWS.find((v) => location.hash === `#${v}`) ?? 'tracker';
  for (const v of VIEWS) $(`view-${v}`).hidden = view !== v;
  for (const a of document.querySelectorAll('[data-tab]')) {
    if (a.dataset.tab === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const thumb = { window: 'win-thumb', actions: 'act-thumb', desktop: 'dt-thumb' }[view];
  if (thumb) $(thumb).append(ui.video, figureCanvas);
  else { ui.canvas.before(ui.video); figureCanvas.remove(); figure.clear(); }
  if (view === 'window') windowView.activate(); else windowView.deactivate();
  if (view === 'desktop') desktopView.activate(); else desktopView.deactivate();
  if (running) ui.video.play().catch(() => {});
}
window.addEventListener('hashchange', showView);
showView();

for (const r of document.querySelectorAll('input[name=shape]')) r.addEventListener('change', () => windowView.set('shape', r.value));
for (const r of document.querySelectorAll('input[name=approach]')) r.addEventListener('change', () => windowView.set('approach', r.value));
$('win-strength').addEventListener('input', (e) => windowView.set('strength', e.target.value / 100));
$('win-depth').addEventListener('input', (e) => windowView.set('depth', e.target.value / 100));
for (const r of document.querySelectorAll('input[name=dt-mode]')) r.addEventListener('change', () => desktopView.set('mode', r.value));
for (const r of document.querySelectorAll('input[name=dt-grid]')) r.addEventListener('change', () => desktopView.set('grid', Number(r.value)));
$('dt-reach').addEventListener('input', (e) => { desktopView.set('reach', Number(e.target.value)); $('dt-reach-val').textContent = `${e.target.value}°`; });
$('dt-eyes').addEventListener('input', (e) => desktopView.set('eyes', e.target.value / 100));
$('dt-reset').addEventListener('click', () => desktopView.resetReach());
$('dt-full').addEventListener('click', () => {
  const stage = $('dt-stage');
  (document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen()).catch(() => {});
});
$('win-full').addEventListener('click', () => {
  const stage = $('win-stage');
  (document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen()).catch(() => {});
});

ui.start.addEventListener('click', () => (running ? stop() : start()));
ui.center.addEventListener('click', recenter);
ui.mesh.addEventListener('change', savePrefs);
ui.hands.addEventListener('change', () => {
  savePrefs();
  if (!ui.hands.checked) { handsView([]); windowView.setHands([], performance.now()); }
});
ui.smooth.addEventListener('input', () => { setSmoothing(); savePrefs(); });
document.querySelectorAll('input[name=steer]').forEach((r) => r.addEventListener('change', savePrefs));
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') return;
  if (e.key === 'c' && running) recenter();
  if (e.key === 'm') { ui.mesh.checked = !ui.mesh.checked; savePrefs(); }
  if (e.key === 'a') actionsView.toggleArm();
  if (e.key === 'l' && view === 'desktop') desktopView.toggleLock();
});
