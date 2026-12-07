//! Somatic's native bridge: serves the Somatic page on localhost, turns its gestures into keyboard,
//! mouse and app actions, forwards head pose to OpenTrack, and shows a tray indicator while the
//! camera is tracking.
mod actions;
mod app;
mod config;
mod executor;
mod indicator;
mod keys;
mod overlay;
mod protocol;
mod server;

use std::sync::{atomic::AtomicU64, Arc};
use tokio::sync::{broadcast, RwLock};

const DEFAULT_PORT: u16 = 7377;

struct Args {
    port: u16,
    open_browser: bool,
}

fn args() -> anyhow::Result<Args> {
    let mut out = Args { port: DEFAULT_PORT, open_browser: true };
    let mut it = std::env::args().skip(1);
    while let Some(a) = it.next() {
        match a.as_str() {
            "--port" => out.port = it.next().ok_or_else(|| anyhow::anyhow!("--port needs a number"))?.parse()?,
            "--no-open" => out.open_browser = false,
            "-h" | "--help" => {
                println!("somatic [--port {DEFAULT_PORT}] [--no-open]");
                std::process::exit(0);
            }
            other => anyhow::bail!("unknown argument {other} (try --help)"),
        }
    }
    Ok(out)
}

fn main() -> anyhow::Result<()> {
    let Args { port, open_browser } = args()?;
    let url = format!("http://localhost:{port}/");
    let (events, _) = broadcast::channel(64);
    // The page's figure frames, relayed to the desktop overlay; only the latest few matter.
    let (figure, _) = broadcast::channel(4);
    let server_events = events.clone();

    println!("somatic {} on {url}", env!("CARGO_PKG_VERSION"));
    println!("config: {}", config::Config::path().display());
    println!("{}", executor::permission_hint());

    // The main thread runs the native event loop (tray + input); the server runs on tokio threads.
    let page = url.clone();
    app::run(url, events, move |to_main| {
        let runtime = tokio::runtime::Runtime::new().expect("tokio runtime");
        runtime.spawn(async move {
            let udp = match tokio::net::UdpSocket::bind("127.0.0.1:0").await {
                Ok(s) => s,
                Err(e) => { eprintln!("can't open UDP socket for OpenTrack: {e}"); std::process::exit(1) }
            };
            let state = Arc::new(server::AppState {
                port,
                config: RwLock::new(config::Config::load()),
                to_main,
                next_session: AtomicU64::new(1),
                events: server_events,
                figure,
                udp,
            });
            if let Err(e) = server::run(state).await {
                eprintln!("server stopped: {e} (is port {port} already in use? try --port)");
                std::process::exit(1);
            }
        });
        if open_browser && open::that_detached(&page).is_err() {
            println!("open {page} in Chrome or Edge");
        }
        runtime
    })
}
