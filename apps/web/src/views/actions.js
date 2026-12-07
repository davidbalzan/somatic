// Actions tab: map gestures to actions on this machine through the Somatic bridge.
// The catalog of gestures and the saved bindings both come from the bridge (packages/protocol).

const TYPES = {
  discrete: ['none', 'mouse', 'keys', 'media', 'launch', 'url', 'command'],
  continuous: ['none', 'scroll'],
  pointer: ['none', 'cursor'],
  move: ['none', 'cursor'],
};
const TYPE_LABEL = {
  none: 'Nothing', mouse: 'Mouse click', keys: 'Key shortcut', media: 'Media key', launch: 'Open app',
  url: 'Open website', command: 'Run command', scroll: 'Scroll', cursor: 'Move cursor',
};
const MEDIA = { playPause: 'Play / pause', next: 'Next track', previous: 'Previous track', volumeUp: 'Volume up', volumeDown: 'Volume down', mute: 'Mute' };
const OS_NAME = { macos: 'macOS', windows: 'Windows', linux: 'Linux' };
const OS_KEY = { macos: 'mac', windows: 'windows', linux: 'linux' };
const APP_HINT = { macos: 'Safari', windows: 'notepad', linux: 'firefox' };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** New action of a type, with sensible defaults. */
function blank(type) {
  switch (type) {
    case 'mouse': return { type, button: 'left', double: false };
    case 'scroll': return { type, axis: 'vertical', speed: 1, invert: false };
    case 'cursor': return { type, speed: 1 };
    case 'keys': return { type, combo: 'CmdOrCtrl+T' };
    case 'media': return { type, key: 'playPause' };
    case 'launch': return { type, target: '' };
    case 'url': return { type, url: 'https://' };
    case 'command': return { type, program: '', args: [] };
    default: return { type };
  }
}

function fields(a, platform) {
  const sel = (k, opts, w = 'min-w-36') => `<select data-k="${k}" class="field ${w}">${Object.entries(opts).map(([v, l]) => `<option value="${v}" ${a[k] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const txt = (k, ph, val = a[k]) => `<input data-k="${k}" class="field min-w-0 flex-1 basis-28" value="${esc(val)}" placeholder="${esc(ph)}" spellcheck="false">`;
  const chk = (k, label) => `<label class="inline-flex items-center gap-2 text-[14px] whitespace-nowrap"><input type="checkbox" data-k="${k}" class="size-4 accent-pink" ${a[k] ? 'checked' : ''}>${label}</label>`;
  switch (a.type) {
    case 'mouse': return sel('button', { left: 'Left', right: 'Right', middle: 'Middle' }) + chk('double', 'Double');
    case 'scroll': return sel('axis', { vertical: 'Up / down', horizontal: 'Left / right' }, 'min-w-32')
      + `<label class="inline-flex items-center gap-1 text-[14px] whitespace-nowrap" title="Speed: 1 = about 24 wheel clicks for a full slide"><span class="sr-only">Speed</span><input type="number" data-k="speed" class="field w-16" min="0.1" max="10" step="0.1" value="${esc(a.speed ?? 1)}">×</label>` + chk('invert', 'Invert');
    case 'keys': {
      const os = OS_KEY[platform];
      return txt('combo', 'CmdOrCtrl+Shift+T') + `<input data-k="${os}" class="field min-w-0 flex-1 basis-24" value="${esc(a[os] ?? '')}" placeholder="${esc(OS_NAME[platform])} only" spellcheck="false" title="Optional: a different combo on ${esc(OS_NAME[platform])}">`;
    }
    case 'cursor': return `<label class="inline-flex items-center gap-1 text-[14px] whitespace-nowrap" title="Pointer speed"><span class="sr-only">Speed</span><input type="number" data-k="speed" class="field w-16" min="0.1" max="10" step="0.1" value="${esc(a.speed ?? 1)}">×</label>`;
    case 'media': return sel('key', MEDIA);
    case 'launch': return txt('target', `App name or path, e.g. ${APP_HINT[platform] ?? 'firefox'}`);
    case 'url': return txt('url', 'https://');
    case 'command': return txt('program', 'Program') + txt('args', 'Arguments', (a.args ?? []).join(' '));
    default: return '';
  }
}

export function createActionsView(root, { onChange, onTest, onArm }) {
  let state = null; // { config, gestures, platform, version }
  let saveTimer = 0;
  const log = [];

  root.innerHTML = `
    <div class="grid gap-4 lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]">
      <section class="panel">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="font-display text-2xl font-medium">Gesture actions</h2>
            <p data-r="conn" class="mt-1 text-[15px] opacity-80">Looking for the Somatic bridge…</p>
          </div>
          <label class="arm btn cursor-pointer select-none" title="Shortcut: A">
            <input data-r="arm" type="checkbox" class="sr-only" disabled>
            <span class="arm-dot"></span><span data-r="armText">Driver off</span>
          </label>
        </div>
        <div data-r="setup" class="mt-4 rounded-xl p-4 text-[15px] ring-1 ring-ink/10 dark:ring-ice/10">
          <p class="font-medium">Start the bridge to map gestures to actions on this computer</p>
          <pre class="mt-2 overflow-x-auto rounded-lg bg-ink/5 p-3 text-[14px] dark:bg-ice/5"><code>cargo run -p somatic</code></pre>
          <p class="mt-2 opacity-80">Run it from the project folder; it opens this page at <code>http://localhost:7377</code>. Tracking itself works without it.</p>
        </div>
        <div data-r="table" class="mt-4 grid gap-5" hidden></div>
      </section>
      <div class="grid content-start gap-4">
        <section class="panel">
          <h2 class="font-display text-2xl font-medium">Activity</h2>
          <ol data-r="log" class="mt-2 grid gap-1 text-[14px] tabular-nums"><li class="opacity-60">Arm the driver, then make a gesture.</li></ol>
        </section>
        <section class="panel">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 class="font-display text-2xl font-medium">OpenTrack</h2>
            <label class="inline-flex items-center gap-2 text-[15px]"><input data-r="otOn" type="checkbox" class="size-4 accent-pink" disabled> Send head pose</label>
          </div>
          <p class="mt-1 text-[15px] opacity-80">For flight and racing sims such as DCS. In OpenTrack choose input “UDP over network” and output “freetrack 2.0 Enhanced”.</p>
          <div class="mt-3 grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
            <label class="grid gap-1 text-[13px]"><span class="opacity-70">Host</span><input data-r="otHost" class="field w-full min-w-0" spellcheck="false" disabled></label>
            <label class="grid gap-1 text-[13px]"><span class="opacity-70">Port</span><input data-r="otPort" type="number" class="field w-full min-w-0" min="1" max="65535" disabled></label>
          </div>
          <dl data-r="pose" class="mt-3 grid grid-cols-3 gap-2 text-[14px] tabular-nums"></dl>
        </section>
      </div>
    </div>`;
  const r = (k) => root.querySelector(`[data-r=${k}]`);
  const table = r('table');

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => onChange(structuredClone(state.config)), 350);
  }

  function renderTable() {
    const { gestures, config, platform } = state;
    const groups = [...new Set(gestures.map((g) => g.group))];
    table.innerHTML = groups.map((group) => `
      <div>
        <h3 class="label mb-1">${esc(group)}</h3>
        <div class="grid divide-y divide-current/10">
          ${gestures.filter((g) => g.group === group).map((g) => {
            const a = config.bindings[g.id] ?? { type: 'none' };
            return `<div class="binding grid items-center gap-2 py-2 md:grid-cols-[8.75rem_9rem_minmax(0,1fr)_auto]" data-id="${esc(g.id)}">
              <span class="text-[15px]">${esc(g.label)}</span>
              <select data-k="type" class="field w-full">${TYPES[g.kind].map((t) => `<option value="${t}" ${a.type === t ? 'selected' : ''}>${TYPE_LABEL[t]}</option>`).join('')}</select>
              <div class="flex min-w-0 flex-wrap items-center gap-2">${fields(a, platform)}</div>
              <button class="btn min-h-9 px-3 text-[14px]" data-test ${g.kind === 'discrete' && a.type !== 'none' ? '' : 'hidden'}>Test</button>
            </div>`;
          }).join('')}
        </div>
      </div>`).join('');
  }

  // One delegated handler for every field in the table.
  table.addEventListener('change', (e) => {
    const row = e.target.closest('[data-id]');
    if (!row || !state) return;
    const id = row.dataset.id, k = e.target.dataset.k;
    const b = state.config.bindings;
    if (k === 'type') {
      b[id] = blank(e.target.value); // "none" is saved too, so the bridge won't re-add a default
      renderTable();
    } else {
      const a = b[id];
      if (e.target.type === 'checkbox') a[k] = e.target.checked;
      else if (e.target.type === 'number') a[k] = Number(e.target.value) || 1;
      else if (k === 'args') a.args = e.target.value.split(' ').filter(Boolean);
      else if (e.target.value.trim() === '' && ['mac', 'windows', 'linux'].includes(k)) delete a[k];
      else a[k] = e.target.value;
    }
    save();
  });
  table.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-test]');
    if (btn) onTest(state.config.bindings[btn.closest('[data-id]').dataset.id]);
  });

  r('arm').addEventListener('change', (e) => setArmed(e.target.checked, true));
  for (const k of ['otOn', 'otHost', 'otPort']) {
    r(k).addEventListener('change', () => {
      state.config.opentrack = { enabled: r('otOn').checked, host: r('otHost').value.trim() || '127.0.0.1', port: Number(r('otPort').value) || 4242 };
      save();
    });
  }

  function setArmed(on, fromUser) {
    r('arm').checked = on;
    r('arm').closest('.arm').classList.toggle('on', on);
    r('armText').textContent = on ? 'Driver on' : 'Driver off';
    if (fromUser) onArm(on);
  }

  function addLog(text, error = false) {
    log.unshift({ t: new Date(), text, error });
    log.length = Math.min(log.length, 12);
    r('log').innerHTML = log.map((l) => `<li class="flex gap-3 ${l.error ? 'text-pink' : ''}"><span class="shrink-0 opacity-60">${l.t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span><span class="min-w-0 break-words">${esc(l.text)}</span></li>`).join('');
  }

  return {
    status(s) {
      const on = s === 'connected';
      r('conn').textContent = on ? 'Connected to the Somatic bridge' : 'The Somatic bridge is not running';
      r('setup').hidden = on;
      table.hidden = !on;
      r('arm').disabled = !on;
      for (const k of ['otOn', 'otHost', 'otPort']) r(k).disabled = !on;
      if (!on) setArmed(false, true);
    },
    config(msg) {
      const keepFocus = table.contains(document.activeElement);
      state = msg;
      r('conn').textContent = `Connected to the Somatic bridge ${msg.version} on ${OS_NAME[msg.platform] ?? msg.platform}`;
      if (!keepFocus) renderTable();
      const ot = msg.config.opentrack ?? {};
      r('otOn').checked = !!ot.enabled;
      r('otHost').value = ot.host ?? '127.0.0.1';
      r('otPort').value = ot.port ?? 4242;
    },
    toggleArm() { if (!r('arm').disabled) setArmed(!r('arm').checked, true); },
    /** From the bridge's tray menu. */
    setArmed(on) { if (!r('arm').disabled) setArmed(on, true); },
    fired(id, bound) {
      const label = state?.gestures.find((g) => g.id === id)?.label ?? id;
      if (!bound) addLog(`${label}: no action set`);
    },
    message(m) {
      if (m.type === 'performed') {
        const label = state?.gestures.find((g) => g.id === m.id)?.label ?? (m.id === 'test' ? 'Test' : m.id);
        addLog(`${label} → ${m.summary}`);
      } else if (m.type === 'error') addLog(m.message, true);
    },
    pose(p) {
      if (!p) return;
      r('pose').innerHTML = [['Yaw', p.yaw, '°'], ['Pitch', p.pitch, '°'], ['Roll', p.roll, '°'], ['X', p.x, ' cm'], ['Y', p.y, ' cm'], ['Z', p.z, ' cm']]
        .map(([k, v, u]) => `<div><dt class="label">${k}</dt><dd>${v.toFixed(1)}${u}</dd></div>`).join('');
    },
  };
}
