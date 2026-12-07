//! The main thread: a native event loop that owns the tray indicator, the desktop overlay and
//! performs input actions (macOS wants all of them on the main thread). The server reaches it
//! through `ToMain`.
use crate::executor::{Executor, Job};
use crate::indicator::{Indicator, MenuAction, PageStatus};
use crate::overlay::Overlay;
use crate::protocol::Outgoing;
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tao::{
    event::{Event, StartCause},
    event_loop::{ControlFlow, EventLoopBuilder},
};
use tokio::sync::broadcast;
use tray_icon::menu::MenuEvent;

pub enum MainEvent {
    Job(Job),
    /// A page reported its status, or went away (`None`).
    Page { session: u64, status: Option<PageStatus> },
    Menu(MenuEvent),
}

/// Thread-safe handle for sending work to the main thread.
pub type ToMain = Arc<dyn Fn(MainEvent) + Send + Sync>;

const TICK: Duration = Duration::from_secs(1);

/// Runs forever. `start` gets the handle once the loop exists; whatever it returns is kept alive.
pub fn run<R: 'static>(url: String, events: broadcast::Sender<Outgoing>, start: impl FnOnce(ToMain) -> R) -> ! {
    #[allow(unused_mut)]
    let mut event_loop = EventLoopBuilder::<MainEvent>::with_user_event().build();
    #[cfg(target_os = "macos")]
    {
        // Menu-bar only: no Dock icon, no app menu.
        use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS};
        event_loop.set_activation_policy(ActivationPolicy::Accessory);
    }
    let proxy = Mutex::new(event_loop.create_proxy());
    let to_main: ToMain = Arc::new(move |e| {
        if let Ok(p) = proxy.lock() {
            let _ = p.send_event(e);
        }
    });
    let menu_to_main = to_main.clone();
    MenuEvent::set_event_handler(Some(Arc::new(move |e| menu_to_main(MainEvent::Menu(e)))));
    let keep = start(to_main);

    let mut executor = Executor::new(events.clone());
    let mut indicator: Option<Indicator> = None;
    // Created the first time it's wanted: by then the page is connected, so the server is up.
    let mut overlay: Option<Overlay> = None;
    let mut overlay_failed = false;
    let overlay_url = format!("{url}overlay.html");
    let mut next_tick = Instant::now() + TICK;

    event_loop.run(move |event, target, control_flow| {
        let _ = &keep;
        match event {
            // The tray can only be created once the loop is running.
            Event::NewEvents(StartCause::Init) => match Indicator::new() {
                Ok(i) => indicator = Some(i),
                Err(e) => eprintln!("no tray indicator: {e}"),
            },
            Event::UserEvent(MainEvent::Job(job)) => executor.handle(job),
            Event::UserEvent(MainEvent::Page { session, status }) => {
                if let Some(i) = indicator.as_mut() { i.page(session, status) }
            }
            Event::UserEvent(MainEvent::Menu(e)) => match indicator.as_ref().map(|i| i.menu(&e)) {
                Some(MenuAction::SetArmed(armed)) => { let _ = events.send(Outgoing::SetArmed { armed }); }
                Some(MenuAction::OpenPage) => { let _ = open::that_detached(&url); }
                Some(MenuAction::Overlay) => {} // applied below
                Some(MenuAction::Quit) => *control_flow = ControlFlow::Exit,
                _ => {}
            },
            _ => {}
        }
        if Instant::now() >= next_tick {
            if let Some(i) = indicator.as_mut() { i.refresh() }
            next_tick = Instant::now() + TICK;
        }
        let want = indicator.as_ref().is_some_and(|i| i.tracking() && i.overlay_wanted());
        if want && overlay.is_none() && !overlay_failed {
            match Overlay::new(target, &overlay_url) {
                Ok(o) => overlay = Some(o),
                Err(e) => { eprintln!("no desktop overlay: {e}"); overlay_failed = true; }
            }
        }
        if let Some(o) = overlay.as_mut() { o.show(want) }
        if *control_flow != ControlFlow::Exit {
            *control_flow = ControlFlow::WaitUntil(next_tick);
        }
    })
}
