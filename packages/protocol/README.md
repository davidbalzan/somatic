# Protocol

Shared contract between `apps/web` (gesture engine, runs in the browser) and `apps/bridge`
(native helper that performs actions). The bridge embeds both JSON files at build time and sends
the catalog to the page, so this folder is the single source of truth.

- `gestures.json`: every gesture id the page can emit, with a label, group and kind:
  `discrete` (fires once), `continuous` (sends deltas while active), `pointer` (sends positions)
  or `move` (sends relative pointer moves).
- `default-config.json`: default bindings. A gesture missing from the user's saved config gets its
  default, so new defaults reach existing users; turning one off saves `{"type":"none"}`.

## Transport

WebSocket at `ws://localhost:<port>/ws` (default port 7377), JSON text frames. The bridge only
listens on 127.0.0.1 and only accepts connections whose `Origin` is the bridge's own page, so other
websites can't drive it.

The desktop overlay (`overlay.html`, shown by the bridge in its own window) connects to
`/overlay/ws`, with the same check. It only receives: every `figure` frame the page sends, verbatim.

## Page → bridge

| type        | fields                                   | meaning |
|-------------|------------------------------------------|---------|
| `hello`     | `client`                                 | sent on connect |
| `gesture`   | `id`                                     | a discrete gesture happened |
| `slide`     | `id`, `delta`                            | continuous gesture moved by `delta` (slide units, 1 = full slide) |
| `pointer`   | `id`, `x`, `y`                           | pointer position, 0..1 across the main display |
| `move`      | `id`, `dx`, `dy`                         | relative pointer move, as a fraction of the main display (acceleration already applied) |
| `pose`      | `x`, `y`, `z` (cm), `yaw`, `pitch`, `roll` (deg) | head pose, forwarded to OpenTrack when enabled |
| `status`    | `camera`, `armed`, `fps`                 | once a second from the frame loop and on every change; drives the tray indicator (no report for 3 s = paused) |
| `figure`    | `w`, `h`, `face`, `pose`, `hands`        | every frame: the wireframe of you for the desktop overlay. Points are normalized camera coordinates flattened to `[x0, y0, x1, y1, …]`; `face` is 478 points or null, `pose` is `{fwd: [x, y], size}`, `hands` is `[{lm: 21 points, pinching}]`. `type` must come first: the bridge reads only that and relays the frame unparsed (`apps/web/src/figure.js`) |
| `setConfig` | `config`                                 | replace and save the configuration |
| `test`      | `action`                                 | run one action now (the editor's Test button) |

## Bridge → page

| type        | fields                                    |
|-------------|-------------------------------------------|
| `config`    | `config`, `gestures`, `platform`, `version` |
| `performed` | `id`, `summary`                           |
| `setArmed`  | `armed` (the tray menu switched the driver) |
| `error`     | `message`                                 |

## Actions

Tagged by `type`:

| type      | fields |
|-----------|--------|
| `none`    | |
| `mouse`   | `button`: `left` \| `right` \| `middle`, `double` (bool) |
| `scroll`  | `axis`: `vertical` \| `horizontal`, `speed` (1 = about 24 wheel clicks per full slide), `invert` |
| `keys`    | `combo` such as `CmdOrCtrl+Shift+T`; optional per-OS overrides `mac`, `windows`, `linux` |
| `media`   | `key`: `playPause` \| `next` \| `previous` \| `volumeUp` \| `volumeDown` \| `mute` |
| `launch`  | `target`: an app name (macOS), a path, or a program on `PATH` |
| `url`     | `url` (http or https) |
| `command` | `program`, `args` (no shell) |
| `cursor`  | moves the mouse pointer (`pointer` and `move` gestures); `speed` scales `move` |

Key names in combos: modifiers `Cmd`, `Ctrl`, `Alt`/`Option`, `Shift`, `CmdOrCtrl` (Cmd on macOS,
Ctrl elsewhere); keys `A`–`Z`, `0`–`9`, `F1`–`F12`, `Left`, `Right`, `Up`, `Down`, `Enter`, `Escape`,
`Tab`, `Space`, `Backspace`, `Delete`, `Home`, `End`, `PageUp`, `PageDown`, and any single
character such as `[` or `/`.

## OpenTrack

When `opentrack.enabled` is true the bridge forwards each `pose` as one UDP datagram of six
little-endian f64 values `x, y, z, yaw, pitch, roll` to `opentrack.host:port`. In OpenTrack pick
the input "UDP over network" with the same port, and an output your game supports (DCS:
"freetrack 2.0 Enhanced").
