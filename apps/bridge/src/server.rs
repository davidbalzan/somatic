//! HTTP + WebSocket server on 127.0.0.1: serves the tracker page and receives gestures from it
//! (`/ws`), and relays the page's figure stream to the desktop overlay (`/overlay/ws`).
use crate::actions::Action;
use crate::app::{MainEvent, ToMain};
use crate::config::{Config, GESTURES};
use crate::executor::Job;
use crate::indicator::PageStatus;
use crate::protocol::{opentrack_packet, Incoming, Outgoing};
use axum::{
    extract::{ws::{Message, WebSocket, WebSocketUpgrade}, State},
    http::{header, HeaderMap, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use std::sync::{atomic::{AtomicU64, Ordering}, Arc};
use tokio::{net::UdpSocket, sync::{broadcast, RwLock}};

#[derive(rust_embed::Embed)]
#[folder = "../web/"]
struct Web;

pub struct AppState {
    pub port: u16,
    pub config: RwLock<Config>,
    pub to_main: ToMain,
    pub next_session: AtomicU64,
    pub events: broadcast::Sender<Outgoing>,
    /// Figure frames from the page, passed on verbatim to the desktop overlay.
    pub figure: broadcast::Sender<Arc<str>>,
    pub udp: UdpSocket,
}

pub async fn run(state: Arc<AppState>) -> anyhow::Result<()> {
    let port = state.port;
    let app = Router::new()
        .route("/ws", get(ws_upgrade))
        .route("/overlay/ws", get(overlay_upgrade))
        .fallback(static_file)
        .with_state(state);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    axum::serve(listener, app).await?;
    Ok(())
}

async fn static_file(uri: Uri) -> Response {
    let path = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        p => p,
    };
    match Web::get(path) {
        Some(file) => {
            let mime = mime_guess::from_path(path).first_or_octet_stream();
            ([(header::CONTENT_TYPE, mime.as_ref().to_string()), (header::CACHE_CONTROL, "no-store".to_string())], file.data).into_response()
        }
        None => (StatusCode::NOT_FOUND, "not found").into_response(),
    }
}

/// Only our own page may connect: other websites (and DNS-rebinding tricks) are refused, because
/// a connection here can press keys and start programs.
fn allowed(headers: &HeaderMap, port: u16) -> bool {
    let own = [format!("localhost:{port}"), format!("127.0.0.1:{port}")];
    let host_ok = headers.get(header::HOST).and_then(|h| h.to_str().ok()).is_some_and(|h| own.iter().any(|o| o == h));
    let origin_ok = headers
        .get(header::ORIGIN)
        .and_then(|o| o.to_str().ok())
        .is_some_and(|o| own.iter().any(|h| o == format!("http://{h}")));
    host_ok && origin_ok
}

async fn ws_upgrade(ws: WebSocketUpgrade, headers: HeaderMap, State(state): State<Arc<AppState>>) -> Response {
    if !allowed(&headers, state.port) {
        return (StatusCode::FORBIDDEN, "only the gesture page served by this bridge may connect").into_response();
    }
    ws.on_upgrade(move |socket| session(socket, state))
}

async fn overlay_upgrade(ws: WebSocketUpgrade, headers: HeaderMap, State(state): State<Arc<AppState>>) -> Response {
    if !allowed(&headers, state.port) {
        return (StatusCode::FORBIDDEN, "only the overlay page served by this bridge may connect").into_response();
    }
    ws.on_upgrade(move |socket| overlay_session(socket, state))
}

/// The overlay only listens: it gets each figure frame as the page sent it. A slow overlay skips
/// frames rather than falling behind.
async fn overlay_session(mut socket: WebSocket, state: Arc<AppState>) {
    let mut frames = state.figure.subscribe();
    loop {
        tokio::select! {
            incoming = socket.recv() => if !matches!(incoming, Some(Ok(_))) { break },
            frame = frames.recv() => match frame {
                Ok(text) => if socket.send(Message::Text(text.to_string().into())).await.is_err() { break },
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(_) => break,
            },
        }
    }
}

/// Figure frames are the bulk of the traffic (30 a second): spot them by their `type` alone and
/// relay them without parsing the rest.
fn is_figure(text: &str) -> bool {
    #[derive(serde::Deserialize)]
    struct Kind<'a> {
        #[serde(rename = "type", borrow)]
        kind: &'a str,
    }
    serde_json::from_str::<Kind>(text).is_ok_and(|k| k.kind == "figure")
}

async fn config_message(state: &AppState) -> Outgoing {
    Outgoing::Config {
        config: state.config.read().await.clone(),
        gestures: serde_json::from_str(GESTURES).unwrap_or_default(),
        platform: std::env::consts::OS,
        version: env!("CARGO_PKG_VERSION"),
    }
}

async fn send(socket: &mut WebSocket, msg: &Outgoing) -> bool {
    match serde_json::to_string(msg) {
        Ok(text) => socket.send(Message::Text(text.into())).await.is_ok(),
        Err(_) => true,
    }
}

async fn session(mut socket: WebSocket, state: Arc<AppState>) {
    let id = state.next_session.fetch_add(1, Ordering::Relaxed);
    eprintln!("page {id} connected");
    let mut events = state.events.subscribe();
    if !send(&mut socket, &config_message(&state).await).await { return; }
    loop {
        tokio::select! {
            incoming = socket.recv() => {
                let Some(Ok(msg)) = incoming else { break };
                let Message::Text(text) = msg else { continue };
                if is_figure(text.as_str()) {
                    let _ = state.figure.send(Arc::from(text.as_str())); // no overlay listening is fine
                    continue;
                }
                match serde_json::from_str::<Incoming>(text.as_str()) {
                    Ok(m) => handle(m, &state, id).await,
                    Err(err) => { send(&mut socket, &Outgoing::Error { message: format!("bad message: {err}") }).await; }
                }
            }
            event = events.recv() => {
                match event {
                    Ok(e) => if !send(&mut socket, &e).await { break },
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(_) => break,
                }
            }
        }
    }
    (state.to_main)(MainEvent::Page { session: id, status: None });
    eprintln!("page {id} disconnected");
}

async fn handle(msg: Incoming, state: &AppState, session: u64) {
    let job = |job| (state.to_main)(MainEvent::Job(job));
    match msg {
        Incoming::Hello { client } => eprintln!("hello from {}", client.as_deref().unwrap_or("page")),
        Incoming::Gesture { id } => {
            let action = state.config.read().await.bindings.get(&id).cloned();
            if let Some(action) = action.filter(|a| !matches!(a, Action::None | Action::Scroll { .. } | Action::Cursor { .. })) {
                job(Job::Run { id, action });
            }
        }
        Incoming::Slide { id, delta } => {
            if let Some(Action::Scroll { axis, speed, invert }) = state.config.read().await.bindings.get(&id).cloned() {
                let sign = if invert { -1.0 } else { 1.0 };
                job(Job::Scroll { axis, amount: delta * speed * sign });
            }
        }
        Incoming::Pointer { id, x, y } => {
            if matches!(state.config.read().await.bindings.get(&id), Some(Action::Cursor { .. })) {
                job(Job::Cursor { x, y });
            }
        }
        Incoming::Move { id, dx, dy } => {
            if let Some(Action::Cursor { speed }) = state.config.read().await.bindings.get(&id).cloned() {
                job(Job::Move { dx: dx * speed, dy: dy * speed });
            }
        }
        Incoming::Pose { x, y, z, yaw, pitch, roll } => {
            let ot = state.config.read().await.opentrack.clone();
            if ot.enabled {
                let _ = state.udp.send_to(&opentrack_packet(x, y, z, yaw, pitch, roll), (ot.host.as_str(), ot.port)).await;
            }
        }
        Incoming::SetConfig { config } => {
            if let Err(err) = config.save() {
                let _ = state.events.send(Outgoing::Error { message: format!("couldn't save config: {err}") });
            }
            *state.config.write().await = config;
            let _ = state.events.send(config_message(state).await);
        }
        Incoming::Test { action } => job(Job::Run { id: "test".into(), action }),
        Incoming::Status { camera, armed, fps } => {
            (state.to_main)(MainEvent::Page { session, status: Some(PageStatus { camera, armed, fps }) });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(host: &str, origin: Option<&str>) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(header::HOST, host.parse().unwrap());
        if let Some(o) = origin { h.insert(header::ORIGIN, o.parse().unwrap()); }
        h
    }

    #[test]
    fn only_own_origin_may_connect() {
        assert!(allowed(&headers("localhost:7377", Some("http://localhost:7377")), 7377));
        assert!(allowed(&headers("127.0.0.1:7377", Some("http://127.0.0.1:7377")), 7377));
        assert!(!allowed(&headers("localhost:7377", Some("https://evil.example")), 7377));
        assert!(!allowed(&headers("localhost:7377", None), 7377));
        assert!(!allowed(&headers("evil.example:7377", Some("http://evil.example:7377")), 7377));
    }

    #[test]
    fn spots_figure_frames() {
        assert!(is_figure(r#"{"type":"figure","w":640,"h":480,"face":null,"hands":[]}"#));
        assert!(!is_figure(r#"{"type":"gesture","id":"tap.index"}"#));
        assert!(!is_figure("not json"));
    }
}
