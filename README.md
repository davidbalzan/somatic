<p align="center"><img src="docs/banner.svg" alt="Somatic: your head, eyes and hands as input" width="100%"></p>

<p align="center">
  <b>Control your computer with the camera you already have.</b><br>
  Scroll by sliding your thumb along a finger. Move the pointer with a pinch. Flip your hand to
  change desktops. Look around a cockpit by turning your head.
</p>

---

Somatic tracks your **head, eyes, face and hands** from an ordinary webcam, in the browser, on
your machine. A small native helper turns what it sees into real input on **macOS, Windows and
Linux**: clicks, scrolling, the pointer, shortcuts, media keys, apps. It also streams head pose to
**OpenTrack** for sims like DCS.

No special hardware, no cloud and no account. Your video never leaves your computer.

## What it feels like

| You do | It does (default) |
|---|---|
| 👌 Pinch index and thumb, then move your hand | moves the pointer, like a trackpad with acceleration |
| 👆 Tap index to thumb (quick and still) | left click |
| ✌️ Tap middle to thumb | right click |
| 🖐 Rest your thumb on the side of your index and rub toward the tip or the knuckle | scrolls up or down, as far as you like in either direction |
| 🖐 Same, on the middle finger | scrolls sideways |
| 🔄 Flip an open hand palm → back, or back → palm, like turning a page | next / previous desktop |
| 👋 Swipe left / right | back / forward |
| 👍 👎 Hold thumbs up / down | volume up / down |
| 💍 Tap ring to thumb | play / pause |
| 🧑‍✈️ Turn and tilt your head | looks around in DCS and other sims (through OpenTrack) |

Everything is rebindable, and more is there to bind: ring and pinky slides, double taps, wave,
eight hand poses, pointing to aim, nods, head shakes and winks. Each one can be a mouse action,
scrolling, a key shortcut with per-OS variants, a media key, an app, a website or a program.

**Hands first.** Raise your hands and Somatic focuses on them: face tracking pauses and the
head holds still, so gesturing never jerks your sim view. Lower them and the head eases back.

**It knows the difference between a tap and a slide.** A tap acts on release, so a tap that
turns into a scroll, or a pinch that moved the pointer, never clicks by accident. Folds in your
clothes don't count as hands either: a hand must be seen for several frames in a row.

## Quick start

You need [Rust](https://rustup.rs) (stable, 1.85+) and Chrome or Edge.

```sh
git clone https://github.com/davidbalzan/somatic.git
cd somatic
cargo run -p somatic --release      # opens http://localhost:7377
```

1. Press **Start camera** and look at the screen for a second while it calibrates.
2. Open the **Actions** tab, check the bindings, and switch **Driver on** (or press `A`).
3. Go back to whatever you were doing. Tracking keeps running with the tab in the background.

The driver starts **off** every time the page loads, so nothing moves your mouse until you say so.

## Always know when you're being watched

While it runs, an icon in the menu bar (macOS) or system tray (Windows, Linux) shows what the
camera is doing, even with the browser hidden. Its menu turns the driver off from anywhere.

**See yourself as the camera does.** While tracking, a transparent wireframe of you (face and
hands) floats in the bottom-right corner of the screen, above every app, and clicks pass straight
through it. It shows the camera's whole frame, and an edge turns amber when a hand is about to
leave it, so you can tell at a glance whether the webcam frames you and your hands. Turn it off
from the tray menu (**Show wireframe overlay**).

| Icon | Meaning |
|---|---|
| ◯ hollow ring | camera off |
| 🟠 amber ring | camera on, tracking paused |
| 🔵 teal ring + dot | tracking; gestures only affect the page |
| 🔴 pink ring + dot | driver on: gestures control this computer |

## Playgrounds

The page is also a lab for trying ideas, in four tabs:

- **Tracker**: everything it sees, live: head yaw, pitch, roll and distance, gaze, blinks and
  winks, ten expression measures, both hands with finger contacts and palm facing, a 3D head that
  copies you, and a pointer game you steer with your head, eyes or a fingertip.
- **3D window**: head-coupled perspective. The panel becomes a pane of glass with a room behind
  it; move your head and look around the shape inside. Close one eye for the full effect.
- **Virtual desktop**: a desktop four (or nine) screens big that pans as you turn your head, with
  your eyes adding look-ahead. Wink to lock onto a screen and wink again to let go.
- **Actions**: bindings, the driver switch, OpenTrack, and a test button for each one-shot action.

## Head tracking for DCS and other sims

Turn on **OpenTrack › Send head pose** in the Actions tab. In
[OpenTrack](https://github.com/opentrack/opentrack), choose input **UDP over network** (port 4242)
and output **freetrack 2.0 Enhanced**, then start it before the sim. Set curves and dead zones
in OpenTrack, and invert an axis there if it turns the wrong way.

## How it works

```mermaid
flowchart LR
  cam([Webcam]) --> page["Browser page<br/>MediaPipe face + hands<br/>all vision, on-device"]
  page -- "gestures over WebSocket<br/>127.0.0.1 only" --> bridge["somatic bridge<br/>(Rust)"]
  bridge --> os["Mouse · keys · media · apps"]
  bridge --> tray["Menu bar / tray indicator"]
  bridge -- "UDP 4242" --> ot["OpenTrack → DCS"]
  bridge --> ov["Desktop overlay<br/>wireframe of you"]
```

One engine for every OS: the browser does all the tracking with
[MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/guide), and the bridge is the only
native part. It serves the page, performs actions with [enigo](https://crates.io/crates/enigo),
shows the tray icon, and shows the desktop overlay in a [wry](https://crates.io/crates/wry) web view.

```
apps/web           the page: tracking, gestures, playgrounds. Plain ES modules, no build step.
apps/bridge        the native helper (Rust): server, input, tray, OpenTrack
packages/protocol  gesture catalogue, default bindings and the page <-> bridge contract
```

Each folder has its own README with the details.

## Privacy and safety

- **On-device.** Frames are processed in your browser and never uploaded or stored.
- **Local only.** The bridge listens on 127.0.0.1 and accepts connections only from its own page
  (Origin and Host are checked), so other websites can't drive your input.
- **Off by default.** The driver starts off on every page load, and the tray menu turns it off
  from anywhere.
- **Conservative actions.** Programs run without a shell, and only http(s) links can be opened.

## Setup per OS

- **macOS**: allow the terminal you run it from (or the built binary) under System Settings ›
  Privacy & Security › Accessibility, then restart the bridge.
- **Windows**: input can't reach apps running as administrator unless the bridge does too. New
  tray icons can land in the overflow (^) area; drag it onto the taskbar to keep it visible. The
  overlay uses WebView2, which comes with Windows 10 and 11.
- **Linux**: X11 works; Wayland input simulation is experimental in enigo. Building needs GTK,
  AppIndicator and WebKitGTK (for the overlay):
  `sudo apt install libgtk-3-dev libayatana-appindicator3-dev libwebkit2gtk-4.1-dev`. GNOME shows
  tray icons only with the AppIndicator extension.

Options: `--port 7377`, `--no-open`. Bindings are saved in the OS config folder; the path is
printed at start. The page also runs on its own from any static server (for example
`python3 -m http.server` in `apps/web`), as a tracker without the driver.

## Development

```sh
cargo test -p somatic                    # bridge tests
cargo clippy -p somatic --all-targets    # lint
cargo run -p somatic                     # debug build serves apps/web from disk: edit and reload
```

## License

No license has been chosen yet, so all rights are reserved for now.
