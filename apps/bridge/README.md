# Somatic bridge

Native helper for `apps/web`. See the root README for use and `packages/protocol` for messages.

```
src/main.rs      args; starts the server on tokio threads, then hands the main thread to app.rs
src/app.rs       main-thread event loop (tao): tray indicator, desktop overlay, input executor
src/indicator.rs tray icon and menu: off / paused / tracking / driver on, overlay toggle
src/overlay.rs   desktop overlay: transparent, click-through, always-on-top window (wry web view of overlay.html)
src/server.rs    axum: embedded page (rust-embed of ../web), /ws and /overlay/ws with Origin/Host check, OpenTrack UDP
src/protocol.rs  page <-> bridge messages, OpenTrack packet
src/config.rs    bindings + OpenTrack settings, load/save in the OS config folder
src/actions.rs   action types (serde, tagged by "type")
src/keys.rs      "CmdOrCtrl+Shift+T" -> enigo keys
src/executor.rs  performs actions with enigo; scroll accumulates fractional slide deltas
```

Debug builds read the page from disk (edit `apps/web` and reload); release builds embed it.
