//! Performs actions. Lives on the main thread (macOS keyboard-layout lookups expect it; see app.rs)
//! and owns the enigo input simulator.
use crate::actions::{Action, MediaKey, MouseButton, ScrollAxis};
use crate::keys;
use crate::protocol::Outgoing;
use enigo::{Axis, Button, Coordinate, Direction, Enigo, Key, Keyboard, Mouse, Settings};
use std::process::Command;
use tokio::sync::broadcast;

/// Wheel clicks for one full slide (thumb from the tips to the base) at speed 1.
const TICKS_PER_SLIDE: f64 = 24.0;

pub enum Job {
    Run { id: String, action: Action },
    Scroll { axis: ScrollAxis, amount: f64 },
    Cursor { x: f64, y: f64 },
    /// Relative move, as a fraction of the main display.
    Move { dx: f64, dy: f64 },
}

pub struct Executor {
    enigo: Option<Enigo>,
    carry: [f64; 2],     // fractional scroll per axis
    move_carry: [f64; 2], // fractional pointer pixels
    events: broadcast::Sender<Outgoing>,
}

impl Executor {
    pub fn new(events: broadcast::Sender<Outgoing>) -> Self {
        Self { enigo: None, carry: [0.0; 2], move_carry: [0.0; 2], events }
    }

    /// Created on first use, so a missing permission is reported when it matters.
    fn enigo(&mut self) -> Option<&mut Enigo> {
        if self.enigo.is_none() {
            match Enigo::new(&Settings::default()) {
                Ok(e) => self.enigo = Some(e),
                Err(e) => {
                    let message = format!("can't control input: {e}. {}", permission_hint());
                    eprintln!("{message}");
                    let _ = self.events.send(Outgoing::Error { message });
                }
            }
        }
        self.enigo.as_mut()
    }

    pub fn handle(&mut self, job: Job) {
        let events = self.events.clone();
        match job {
            Job::Run { id, action } => {
                let Some(e) = self.enigo() else { return };
                let summary = action.summary();
                match perform(e, &action) {
                    Ok(()) => { let _ = events.send(Outgoing::Performed { id, summary }); }
                    Err(err) => {
                        let message = format!("{id}: {summary} failed: {err}");
                        eprintln!("{message}");
                        let _ = events.send(Outgoing::Error { message });
                    }
                }
            }
            Job::Scroll { axis, amount } => {
                let i = matches!(axis, ScrollAxis::Horizontal) as usize;
                self.carry[i] += amount * TICKS_PER_SLIDE;
                let ticks = self.carry[i].trunc() as i32;
                if ticks == 0 { return }
                self.carry[i] -= ticks as f64;
                let axis = if i == 0 { Axis::Vertical } else { Axis::Horizontal };
                let Some(e) = self.enigo() else { return };
                if let Err(err) = e.scroll(ticks, axis) { eprintln!("scroll failed: {err}"); }
            }
            Job::Move { dx, dy } => {
                let Some(e) = self.enigo() else { return };
                let Ok((w, h)) = e.main_display() else { return };
                // Whole pixels now; keep the fractions so slow, small moves still add up.
                let c = &mut self.move_carry;
                c[0] += dx * w as f64;
                c[1] += dy * h as f64;
                let (px, py) = (c[0].trunc() as i32, c[1].trunc() as i32);
                if px == 0 && py == 0 { return }
                c[0] -= px as f64;
                c[1] -= py as f64;
                let Some(e) = self.enigo() else { return };
                if let Err(err) = e.move_mouse(px, py, Coordinate::Rel) { eprintln!("pointer move failed: {err}"); }
            }
            Job::Cursor { x, y } => {
                let Some(e) = self.enigo() else { return };
                if let Ok((w, h)) = e.main_display() {
                    let (px, py) = ((x.clamp(0.0, 1.0) * w as f64) as i32, (y.clamp(0.0, 1.0) * h as f64) as i32);
                    if let Err(err) = e.move_mouse(px, py, Coordinate::Abs) { eprintln!("cursor failed: {err}"); }
                }
            }
        }
    }
}

fn perform(e: &mut Enigo, action: &Action) -> anyhow::Result<()> {
    match action {
        Action::None | Action::Scroll { .. } | Action::Cursor { .. } => {}
        Action::Mouse { button, double } => {
            let b = match button { MouseButton::Left => Button::Left, MouseButton::Right => Button::Right, MouseButton::Middle => Button::Middle };
            e.button(b, Direction::Click)?;
            if *double { e.button(b, Direction::Click)?; }
        }
        Action::Keys { .. } => {
            let combo = keys::parse(action.combo_for_this_os().unwrap_or_default()).map_err(anyhow::Error::msg)?;
            for m in &combo.modifiers { e.key(*m, Direction::Press)?; }
            let result = e.key(combo.key, Direction::Click);
            for m in combo.modifiers.iter().rev() { e.key(*m, Direction::Release)?; }
            result?;
        }
        Action::Media { key } => {
            let k = match key {
                MediaKey::PlayPause => Key::MediaPlayPause,
                MediaKey::Next => Key::MediaNextTrack,
                MediaKey::Previous => Key::MediaPrevTrack,
                MediaKey::VolumeUp => Key::VolumeUp,
                MediaKey::VolumeDown => Key::VolumeDown,
                MediaKey::Mute => Key::VolumeMute,
            };
            e.key(k, Direction::Click)?;
        }
        Action::Launch { target } => launch(target)?,
        Action::Url { url } => {
            anyhow::ensure!(url.starts_with("https://") || url.starts_with("http://"), "only http(s) URLs can be opened");
            open::that_detached(url)?;
        }
        Action::Command { program, args } => {
            Command::new(program).args(args).spawn()?;
        }
    }
    Ok(())
}

/// Start an app by name or path, the way each OS does it.
fn launch(target: &str) -> anyhow::Result<()> {
    anyhow::ensure!(!target.trim().is_empty(), "no program set");
    #[cfg(target_os = "macos")]
    {
        let mut c = Command::new("open");
        if target.contains('/') { c.arg(target); } else { c.arg("-a").arg(target); }
        c.spawn()?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd").args(["/C", "start", ""]).arg(target).spawn()?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if Command::new(target).spawn().is_err() {
            Command::new("xdg-open").arg(target).spawn()?;
        }
    }
    Ok(())
}

pub fn permission_hint() -> &'static str {
    if cfg!(target_os = "macos") {
        "On macOS allow your terminal (or the somatic binary) in System Settings > Privacy & Security > Accessibility, then restart it."
    } else if cfg!(target_os = "windows") {
        "Windows blocks input into apps running as administrator unless the bridge runs as administrator too."
    } else {
        "On Linux, X11 works out of the box; Wayland input simulation is experimental in enigo."
    }
}
