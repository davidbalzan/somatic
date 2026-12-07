//! Native "the camera is tracking you" indicator: a menu-bar (macOS) or system-tray (Windows, Linux)
//! icon that shows what the camera and driver are doing even when the browser is hidden, with a menu
//! to turn the driver off from anywhere.
use std::{
    collections::HashMap,
    mem::discriminant,
    time::{Duration, Instant},
};
use tray_icon::{
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    Icon, TrayIcon, TrayIconBuilder,
};

/// What a page last reported about itself.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PageStatus {
    pub camera: bool,
    pub armed: bool,
    pub fps: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum State {
    /// No page, or its camera is off.
    Off,
    /// The camera is on but the page stopped reporting (its tracking loop isn't running).
    Paused,
    /// Watching you; gestures do nothing outside the page.
    Tracking { fps: f64 },
    /// Watching you, and gestures control this computer.
    Armed { fps: f64 },
}

/// A page that hasn't reported for this long counts as paused. It reports once a second.
const STALE: Duration = Duration::from_secs(3);

/// Combine every connected page (status and how long ago it reported) into one state.
pub fn combine(pages: impl IntoIterator<Item = (PageStatus, Duration)>) -> State {
    let (mut live, mut armed, mut stale, mut fps) = (false, false, false, 0.0_f64);
    for (p, age) in pages {
        if !p.camera {
            continue;
        }
        if age > STALE {
            stale = true;
        } else {
            live = true;
            armed |= p.armed;
            fps = fps.max(p.fps);
        }
    }
    match (live, armed, stale) {
        (true, true, _) => State::Armed { fps },
        (true, false, _) => State::Tracking { fps },
        (false, _, true) => State::Paused,
        _ => State::Off,
    }
}

pub enum MenuAction {
    None,
    OpenPage,
    SetArmed(bool),
    /// The overlay item was toggled; read `overlay_wanted`.
    Overlay,
    Quit,
}

pub struct Indicator {
    tray: TrayIcon,
    status: MenuItem,
    arm: MenuItem,
    overlay: CheckMenuItem,
    open: MenuItem,
    quit: MenuItem,
    pages: HashMap<u64, (PageStatus, Instant)>,
    shown: State,
}

impl Indicator {
    /// Must run on the main thread with the event loop already running.
    pub fn new() -> anyhow::Result<Self> {
        let status = MenuItem::new("Camera off", false, None);
        let arm = MenuItem::new("Turn driver on", false, None);
        let overlay = CheckMenuItem::new("Show wireframe overlay", true, true, None);
        let open = MenuItem::new("Open tracker page", true, None);
        let quit = MenuItem::new("Quit Somatic", true, None);
        let menu = Menu::new();
        menu.append_items(&[&status, &PredefinedMenuItem::separator(), &arm, &overlay, &open, &PredefinedMenuItem::separator(), &quit])?;
        let builder = TrayIconBuilder::new().with_menu(Box::new(menu)).with_tooltip(describe(State::Off));
        #[cfg(target_os = "macos")]
        let builder = builder.with_icon_templated(icon(State::Off));
        #[cfg(not(target_os = "macos"))]
        let builder = builder.with_icon(icon(State::Off));
        let tray = builder.build()?;
        Ok(Self { tray, status, arm, overlay, open, quit, pages: HashMap::new(), shown: State::Off })
    }

    pub fn page(&mut self, session: u64, status: Option<PageStatus>) {
        match status {
            Some(s) => { self.pages.insert(session, (s, Instant::now())); }
            None => { self.pages.remove(&session); }
        }
        self.refresh();
    }

    /// Re-evaluate; called on every page report and once a second (to notice pages going quiet).
    pub fn refresh(&mut self) {
        let now = Instant::now();
        let state = combine(self.pages.values().map(|(s, at)| (*s, now - *at)));
        if state == self.shown {
            return;
        }
        if discriminant(&state) != discriminant(&self.shown) {
            set_icon(&self.tray, state);
            self.arm.set_text(if matches!(state, State::Armed { .. }) { "Turn driver off" } else { "Turn driver on" });
            self.arm.set_enabled(matches!(state, State::Tracking { .. } | State::Armed { .. }));
        }
        self.status.set_text(describe(state));
        let _ = self.tray.set_tooltip(Some(describe(state)));
        self.shown = state;
    }

    /// The camera is on and frames are arriving.
    pub fn tracking(&self) -> bool {
        matches!(self.shown, State::Tracking { .. } | State::Armed { .. })
    }

    pub fn overlay_wanted(&self) -> bool {
        self.overlay.is_checked()
    }

    pub fn menu(&self, e: &MenuEvent) -> MenuAction {
        if e.id == *self.arm.id() {
            MenuAction::SetArmed(!matches!(self.shown, State::Armed { .. }))
        } else if e.id == *self.overlay.id() {
            MenuAction::Overlay
        } else if e.id == *self.open.id() {
            MenuAction::OpenPage
        } else if e.id == *self.quit.id() {
            MenuAction::Quit
        } else {
            MenuAction::None
        }
    }
}

/// Off follows the menu bar's own colour on macOS (a template image); the rest keep their colour.
fn set_icon(tray: &TrayIcon, state: State) {
    #[cfg(target_os = "macos")]
    if matches!(state, State::Off) {
        let _ = tray.set_icon_templated(Some(icon(state)));
        return;
    }
    let _ = tray.set_icon(Some(icon(state)));
}

fn describe(state: State) -> String {
    match state {
        State::Off => "Camera off".into(),
        State::Paused => "Tracking paused: the page stopped sending frames".into(),
        State::Tracking { fps } => format!("Tracking at {fps:.0} fps · driver off"),
        State::Armed { fps } => format!("Driver on: gestures control this computer ({fps:.0} fps)"),
    }
}

/// A ring, filled with a dot while tracking: grey off (on macOS tinted to the menu bar), amber
/// paused, teal tracking, pink driver on.
fn icon(state: State) -> Icon {
    const N: u32 = 64;
    const RING_R: f32 = 24.0;
    const RING_HALF: f32 = 4.0;
    const DOT_R: f32 = 12.0;
    let (color, dot) = match state {
        State::Off => ([0x8a, 0x9a, 0xa0], false),
        State::Paused => ([0xf2, 0xa2, 0x0c], false),
        State::Tracking { .. } => ([0x2e, 0xc4, 0xd6], true),
        State::Armed { .. } => ([0xff, 0x2e, 0x7e], true),
    };
    let c = (N as f32 - 1.0) / 2.0;
    let mut rgba = Vec::with_capacity((N * N * 4) as usize);
    for y in 0..N {
        for x in 0..N {
            let d = ((x as f32 - c).powi(2) + (y as f32 - c).powi(2)).sqrt();
            // Coverage with a one-pixel soft edge, for anti-aliasing.
            let ring = (RING_HALF + 0.5 - (d - RING_R).abs()).clamp(0.0, 1.0);
            let fill = if dot { (DOT_R + 0.5 - d).clamp(0.0, 1.0) } else { 0.0 };
            rgba.extend_from_slice(&color);
            rgba.push((ring.max(fill) * 255.0) as u8);
        }
    }
    Icon::from_rgba(rgba, N, N).expect("icon buffer matches its size")
}

#[cfg(test)]
mod tests {
    use super::*;

    const S: Duration = Duration::from_secs(1);
    fn page(camera: bool, armed: bool) -> PageStatus {
        PageStatus { camera, armed, fps: 30.0 }
    }

    #[test]
    fn combines_pages() {
        assert_eq!(combine([]), State::Off);
        assert_eq!(combine([(page(false, false), S)]), State::Off);
        assert_eq!(combine([(page(true, false), S)]), State::Tracking { fps: 30.0 });
        assert_eq!(combine([(page(true, true), S)]), State::Armed { fps: 30.0 });
        // A page that went quiet is paused, not tracking, and an old "armed" doesn't count.
        assert_eq!(combine([(page(true, true), STALE * 2)]), State::Paused);
        // Any live page wins over a stale one.
        assert_eq!(combine([(page(true, true), STALE * 2), (page(true, false), S)]), State::Tracking { fps: 30.0 });
    }
}
