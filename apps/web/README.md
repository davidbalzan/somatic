# Somatic web

Webcam head, eye and expression tracking in the browser: yaw / pitch / roll, position and
distance, nod/shake, eye openness, gaze, blinks and winks, 10 expression measures with a named
expression, a mirrored 3D wireframe head that copies all of it, a 10 s timeline and a pointer
mini game you steer with your head, your eyes or a fingertip.

Hands (MediaPipe Gesture Recognizer, up to two): skeletons on the video, fingers up, pinch,
thumbs up/down, peace, open palm, fist, pointing up, I love you, OK, finger count, wave and swipe.
Thumb contact: which fingertip taps the thumb (with double taps and a tap history). A slide starts
either from that tap or by resting the thumb tip on the side of a finger (held 3 frames; never a
tap or click). While touching, the slide value follows the movement from where it started, along
whichever digit moves: + toward the base, - toward the tip (-1..1), so it can go back and forth
like a scroll wheel; lifting ends it. Geometry in src/thumb.js (point-to-bone distances).
Palm facing: each hand reads as palm or back toward the camera (or edge on), from the sign of
wrist->index knuckle x wrist->pinky knuckle, which only changes when the hand turns over. Turning an
open hand over within 0.6 s, without moving it, is a flip (flip to back / flip to palm); slow turns
and half turns don't count, and a turn cancels a pending click (src/flip.js). A hand only counts
after 4 frames in a row, with stricter MediaPipe confidence (0.7 / 0.8 / 0.7), so folds in clothing
don't pass as hands.
Hand focus: once hands have been in view for 0.4 s, face tracking pauses so hand tracking gets the
whole budget, and the head values (pose, 3D window, OpenTrack, pointer) hold still; nods, shakes
and winks are ignored. 0.25 s after the hands leave, face tracking resumes and the head eases back
to live over 0.4 s (src/focus.js).
In the 3D window: pinch and drag to spin the shape, pinch with both hands to resize, swipe to
change shape, hold a fist to reset, tap index to thumb and slide to push the shape deeper (slide back to bring it closer). The Hands toggle in the header turns it off to save CPU.

A second tab, **3D window** (`#window`), uses head-coupled perspective: the panel acts as a pane
of glass, the camera is placed where your eyes are (estimated in cm from pupil spacing) and the
frustum is skewed through the glass edges (off-axis projection), so a gridded room recedes behind
the screen and the shape sits back in it on a stand. Leaning in moves you into the room by default
("Lean in: zoom", things grow); "True window" keeps strict window optics, where things behind the
glass shrink inside the frame as you approach. Without the camera it follows the mouse.

A third tab, **Virtual desktop** (`#desktop`), tests panning a canvas 2×2 or 3×3 screens big with
the head (eyes add a smaller look-ahead): **Follow** maps head angle to a place on the canvas
(turning "Head reach" degrees reaches an edge), **Edge push** pans while you aim past a central
dead zone. A wink (or L) locks the view onto the screen under the aim dot; another wink releases
it without a jump (follow carries on from there, and that offset fades as the head moves). Raised
hands freeze it; four corner stars and a minimap test the reach. Without the
camera the mouse steers.

A fourth tab, **Actions** (`#actions`), maps gestures to actions on your computer through
`apps/bridge` (see the root README).

With the bridge running, the page streams a wireframe of you (face mesh and hand skeletons) to it
every frame, and the bridge shows it on the desktop: a transparent, click-through window in the
bottom-right corner of the screen, above every app (`overlay.html`, drawn by `views/overlay.js`
like the Tracker's overlay). It covers the camera's whole frame, whose edge is drawn faintly and
turns amber on any side a hand is about to leave, so you can see whether the webcam frames you and
your hands. While the hands have the focus the face holds its last shape.

3D: three.js 0.187 via an import map, loaded only when the 3D tab opens.
Runs fully on-device with [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)
(`@mediapipe/tasks-vision@1.3.0`). Styling: Tailwind v4 browser build. No build step.

## Run

Normally through the bridge: `cargo run -p somatic` from the repo root. For the tracker
alone, any static server works (the camera API needs localhost or https, and ES modules don't load
from `file://`):

```sh
cd apps/web
python3 -m http.server 5173
# open http://localhost:5173
```

Shortcuts: `C` re-center, `M` toggle mesh, `A` driver on/off.

## Layout

```
index.html          markup + Tailwind theme
overlay.html        the desktop overlay's page (shown by the bridge, not opened directly)
src/main.js         wiring and frame loop
src/camera.js       getUserMedia
src/frames.js       per-frame source: camera track (keeps running in background tabs) or <video> polling
src/thumb.js        thumb contact geometry (point-to-bone distances)
src/flip.js         palm or back toward the camera, and flips between them
src/focus.js        hand focus: pause face tracking and hold the head while hands are in view
src/figure.js       the figure stream (wireframe of you): encode in the page, decode in the overlay
src/desktop-overlay.js  overlay.html: draws the figure and the camera frame's edge
src/driver/bridge.js      WebSocket client for the bridge, with reconnect
src/driver/dispatcher.js  tracker output -> gesture / slide / pointer / pose messages
src/tracker.js      MediaPipe Face Landmarker
src/pose.js         landmarks -> yaw/pitch/roll/position/distance (pure)
src/filter.js       One Euro smoothing
src/gestures.js     nod / shake detection
src/hands.js        hand analysis: fingers, pinch, gesture names, wave/swipe/hold events
src/eyes.js         eye openness (EAR), iris gaze, blink / wink detection (pure)
src/expression.js   blendshapes -> expression measures + name (pure)
src/views/*         overlay, 3D avatar, readout, chart, pointer game, eyes, expression
src/views/window3d.js  head-coupled 3D window (three.js, off-axis projection)
src/views/desktop.js   Virtual desktop tab: head/eye panning of a multi-screen canvas
src/views/actions.js   Actions tab: binding editor, arm switch, activity, OpenTrack
src/styles.css      3D + bits Tailwind utilities can't express
```

Pose comes from the face plane (cheek-to-cheek x forehead-to-chin). Eye openness is the
eye-aspect ratio of the lid landmarks; horizontal gaze is the iris position between the eye
corners; vertical gaze and expressions come from MediaPipe blendshapes (left/right pairs
averaged). Everything is relative to a neutral pose and face captured over the first 20 frames
(and on Re-center), so keep a relaxed face then.
