# Somatic

Webcam head, eye, expression and hand tracking in the browser, plus a small native helper that
turns gestures into actions on your computer (clicks, scrolling, shortcuts, media keys, opening
apps) and streams head pose to OpenTrack for sims such as DCS. Works on macOS, Windows and Linux.

```
apps/web          the tracker page: all vision runs here (MediaPipe, on-device). No build step.
apps/bridge       somatic (Rust): serves the page, performs actions, sends OpenTrack UDP
packages/protocol gesture catalog, default bindings and the page <-> bridge message format
```

One engine for every OS: the browser does the tracking, and the bridge is the only native part
(input via [enigo](https://crates.io/crates/enigo), server via axum).

## Run

Needs Rust (stable, 1.85+ for edition 2024) and Chrome or Edge.

```sh
cargo run -p somatic --release      # opens http://localhost:7377
```

Press **Start camera**, open the **Actions** tab, set up bindings and switch **Driver on**
(shortcut `A`). The driver starts off every time the page loads. In Chrome and Edge tracking
keeps running when the tab is in the background, so you can switch to another app and keep
gesturing; leave the tracker window open (it can be behind others).

While it runs, an icon in the menu bar (macOS) or system tray (Windows, Linux) shows what the
camera is doing, even when the browser is hidden:

| Icon | Meaning |
|---|---|
| hollow ring | camera off |
| amber ring | camera on but tracking paused (the page stopped sending frames) |
| teal ring + dot | tracking, driver off: gestures only affect the page |
| pink ring + dot | driver on: gestures control this computer |

Its menu turns the driver on or off from anywhere, opens the page, or quits the bridge.

Options: `--port 7377`, `--no-open`. Bindings are saved to the OS config folder (the path is
printed at start).

The page also runs without the bridge (any static server, e.g. `python3 -m http.server` in
`apps/web`); then it is only the tracker.

## Gestures

| Gesture | Default |
|---|---|
| Thumb slide on index: rest the thumb on the side of the index and rub it toward the tip (up) or the knuckle (down); tapping the tips first also works | scroll up/down |
| Thumb slide on middle | scroll left/right |
| Pinch index and thumb, then move your hand | move the pointer (like a trackpad, with acceleration) |
| Tap index / middle to thumb (quick touch and release, hand still) | left / right click |
| Tap ring | play / pause |
| Flip an open hand palm → back / back → palm (like turning a page) | next / previous desktop (macOS Ctrl+→/←, Windows Ctrl+Win+→/←, Linux Super+PgDn/PgUp) |
| Swipe left / right | back / forward |
| Thumbs up / down (hold) | volume up / down |

While your hands are in view (after 0.4 s) the tracker focuses on them: face tracking pauses and
head tracking holds still, so gesturing doesn't move your sim view; it eases back when your hands
leave.

Also bindable: ring and pinky slides, pinky tap, double taps, wave, all hand poses, pointing up
to move the cursor, nod, head shake and winks. A tap acts on release, so a tap that turns into a
slide, or a pinch that moved the pointer, never clicks. When a double tap is bound for a finger, its single tap waits 0.4 s.

Actions: mouse click, scroll, key shortcut (`CmdOrCtrl+Shift+T`, with per-OS overrides), media
key, open app, open website, run a program (no shell).

## Head tracking in DCS and other sims

Turn on **OpenTrack › Send head pose** in the Actions tab. In
[OpenTrack](https://github.com/opentrack/opentrack) choose input **UDP over network** (port 4242)
and output **freetrack 2.0 Enhanced**, then start it before the sim. Set curves and dead zones
there; invert an axis in OpenTrack if it turns the wrong way.

## Permissions per OS

- **macOS**: allow the terminal you run it from (or the built binary) under System Settings ›
  Privacy & Security › Accessibility, then restart the bridge.
- **Windows**: input can't reach apps running as administrator unless the bridge runs as
  administrator too. New tray icons can land in the overflow (^) area; drag it onto the taskbar to
  keep it visible.
- **Linux**: X11 works; Wayland input simulation is experimental in enigo. Building needs GTK and
  AppIndicator for the tray: `sudo apt install libgtk-3-dev libayatana-appindicator3-dev`. GNOME
  shows tray icons only with the AppIndicator extension.

## Safety

The bridge listens on 127.0.0.1 only and accepts WebSocket connections only from its own page
(Origin and Host are checked), so other websites can't drive your input. Commands run without a
shell. Only http(s) URLs can be opened.

## Tests

```sh
cargo test -p somatic
```
