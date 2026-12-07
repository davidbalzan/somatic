// WebSocket client for the Somatic bridge (apps/bridge). The bridge serves this page, so it lives at
// the same host; when the page is served some other way, the client just reports "offline".
// `path` is /ws for the tracker page and /overlay/ws for the desktop overlay.
export function createBridge({ path = '/ws', onConfig = () => {}, onMessage = () => {}, onStatus = () => {} }) {
  let ws = null, open = false, attempt = 0;

  function connect() {
    try { ws = new WebSocket(`ws://${location.host}${path}`); }
    catch { return retry(); }
    ws.onopen = () => {
      open = true; attempt = 0;
      send({ type: 'hello', client: 'somatic web' });
      onStatus('connected');
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.type === 'config') onConfig(msg); else onMessage(msg);
    };
    ws.onclose = () => { if (open) onStatus('offline'); open = false; retry(); };
  }
  function retry() {
    if (attempt === 0) onStatus('offline');
    setTimeout(connect, Math.min(5000, 500 * 2 ** attempt++));
  }
  function send(msg) {
    if (open && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }

  setTimeout(connect); // after the caller has stored the returned client
  return { send, get connected() { return open; } };
}
