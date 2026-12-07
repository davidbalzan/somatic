//! Desktop overlay: a small transparent window in the bottom-right corner of the screen, above every
//! app and ignoring the mouse, that shows the wireframe of you (face mesh and hands) inside the
//! camera's frame, so you can tell whether the webcam frames you and your hands. It is a web view of
//! the page's `overlay.html`, drawn by the same code as the tracker; the server relays the page's
//! figure stream to it. Shown only while the camera is tracking and the tray item is checked.
use tao::{
    dpi::{LogicalPosition, LogicalSize},
    event_loop::EventLoopWindowTarget,
    window::{Window, WindowBuilder},
};
use wry::{WebView, WebViewBuilder};

/// 4:3 like most webcams; other aspects are letterboxed inside it by the page.
const WIDTH: f64 = 288.0;
const HEIGHT: f64 = 216.0;
const MARGIN: f64 = 16.0;
/// Room left at the bottom for the Dock or taskbar.
const BOTTOM: f64 = 96.0;

pub struct Overlay {
    window: Window,
    _webview: WebView,
    shown: bool,
}

impl Overlay {
    /// Main thread only, with the server already up (the web view loads `url` straight away).
    pub fn new<T: 'static>(target: &EventLoopWindowTarget<T>, url: &str) -> anyhow::Result<Self> {
        let mut builder = WindowBuilder::new()
            .with_title("Somatic overlay")
            .with_inner_size(LogicalSize::new(WIDTH, HEIGHT))
            .with_decorations(false)
            .with_transparent(true)
            .with_resizable(false)
            .with_always_on_top(true)
            .with_visible_on_all_workspaces(true)
            .with_focused(false)
            .with_focusable(false)
            .with_visible(false);
        if let Some(monitor) = target.primary_monitor() {
            let scale = monitor.scale_factor();
            let pos = monitor.position().to_logical::<f64>(scale);
            let size = monitor.size().to_logical::<f64>(scale);
            builder = builder.with_position(LogicalPosition::new(
                pos.x + size.width - WIDTH - MARGIN,
                pos.y + size.height - HEIGHT - BOTTOM,
            ));
        }
        #[cfg(target_os = "windows")]
        let builder = {
            use tao::platform::windows::WindowBuilderExtWindows;
            builder.with_skip_taskbar(true)
        };
        #[cfg(target_os = "linux")]
        let builder = {
            use tao::platform::unix::WindowBuilderExtUnix;
            builder.with_skip_taskbar(true)
        };
        let window = builder.build(target)?;
        window.set_ignore_cursor_events(true)?;

        let web = WebViewBuilder::new().with_url(url).with_transparent(true).with_focused(false);
        #[cfg(not(target_os = "linux"))]
        let webview = web.build(&window)?;
        #[cfg(target_os = "linux")]
        let webview = {
            use tao::platform::unix::WindowExtUnix;
            use wry::WebViewBuilderExtUnix;
            let vbox = window.default_vbox().ok_or_else(|| anyhow::anyhow!("no GTK container for the overlay"))?;
            web.build_gtk(vbox)?
        };
        Ok(Self { window, _webview: webview, shown: false })
    }

    pub fn show(&mut self, on: bool) {
        if on != self.shown {
            self.window.set_visible(on);
            self.shown = on;
        }
    }
}
