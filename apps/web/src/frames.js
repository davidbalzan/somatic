// Camera frame source. Where the browser supports it (Chrome, Edge), frames are read straight from
// the camera track, so tracking keeps running while the tab is hidden or the window is covered;
// that is what lets gestures drive other apps. Elsewhere it polls the <video> element, which only
// runs while the page is visible.
export function startFrames(stream, video, onFrame) {
  if ('MediaStreamTrackProcessor' in window) {
    const track = stream.getVideoTracks()[0].clone();
    const reader = new window.MediaStreamTrackProcessor({ track }).readable.getReader();
    let stopped = false;
    (async () => {
      while (!stopped) {
        const { value: frame, done } = await reader.read();
        if (done) break;
        try { onFrame(frame, frame.displayWidth, frame.displayHeight, performance.now()); }
        catch (err) { console.error('[somatic] frame', err); }
        finally { frame.close(); }
      }
    })().catch((err) => console.error('[somatic] frames', err));
    return { background: true, stop() { stopped = true; reader.cancel().catch(() => {}); track.stop(); } };
  }

  // Poll the <video> once per screen refresh and process each new frame (capped near 30 Hz).
  let active = true, lastTime = -1, lastRun = 0;
  const tick = (now) => {
    if (!active) return;
    if (video.readyState >= 2 && video.currentTime !== lastTime && now - lastRun > 30) {
      lastTime = video.currentTime; lastRun = now;
      try { onFrame(video, video.videoWidth, video.videoHeight, performance.now()); }
      catch (err) { console.error('[somatic] frame', err); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { background: false, stop() { active = false; } };
}
