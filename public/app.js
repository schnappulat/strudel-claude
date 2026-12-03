// Verbindet den Strudel-Editor mit Claude: Anweisung -> /api/chat -> Code einsetzen und auswerten.
const $ = (id) => document.getElementById(id);
const repl = $('repl');
const messages = $('messages');
const input = $('input');
const statusEl = $('status');

const START_CODE = `setcpm(120/4)
// Drums
$: s("bd*4, [~ cp]*2, hh*8").bank("RolandTR909").gain(0.8)
// Bass
$: note("<a1 a1 f1 g1>*8").s("sawtooth").lpf(600).lpq(4).gain(0.5)`;
const MAX_FIXES = 2; // so oft darf Claude einen eigenen Fehler selbst korrigieren
const history = []; // {role, text} für den Gesprächskontext
const undoStack = [];
let busy = false;
let autopilotTimer = null;
let lastError = null;

function editor() {
  return repl.editor;
}

function addMsg(cls, text, meta) {
  const el = document.createElement('div');
  el.className = `msg ${cls}`;
  el.textContent = text;
  if (meta) {
    const m = document.createElement('span');
    m.className = 'meta';
    m.textContent = meta;
    el.append(m);
  }
  messages.append(el);
  messages.scrollTop = messages.scrollHeight;
  if (!cls.includes('thinking') && document.body.classList.contains('view-code')) $('chat-dot').classList.add('on');
  return el;
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

function errorText(err) {
  return err ? String(err.message || err) : null;
}

// Wertet den Code aus und liefert den Fehlertext oder null.
async function run() {
  const ed = editor();
  await ed.evaluate();
  const err = errorText(ed.repl.state.evalError);
  lastError = err;
  setStatus(err ? `Fehler: ${err}` : '▶ läuft', !!err);
  return err;
}

// Begrenzer am Masterausgang: verhindert Übersteuern, wenn die Stimmen zusammen zu laut werden.
// Strudel legt destinationGain bei einem Reset neu an, daher regelmäßig prüfen.
let limiter = null;
let limitedGain = null;
function ensureLimiter() {
  const gain = window.getSuperdoughAudioController?.()?.output?.destinationGain;
  if (!gain || gain === limitedGain) return;
  const ctx = window.getAudioContext();
  if (!limiter) {
    limiter = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.15 });
    limiter.connect(ctx.destination);
  }
  gain.disconnect();
  gain.connect(limiter);
  limitedGain = gain;
}

// Strudel behält Echo- und Hall-Busse einmal benutzter Orbits bis zum Neuladen; vor allem Hall kostet
// dauerhaft Rechenzeit. Einige Sekunden nach einem Codewechsel werden Orbits abgebaut, die der Code nicht
// mehr nennt (wird ein Orbit doch noch gebraucht, legt Strudel ihn beim nächsten Ton neu an).
let prunedCode = null;
let codeChangedAt = 0;
function pruneOrbits() {
  const active = editor()?.repl?.state?.activeCode;
  if (!active) return;
  if (active !== prunedCode) {
    if (!codeChangedAt) codeChangedAt = Date.now();
    if (Date.now() - codeChangedAt < 4000) return; // Hall- und Echofahnen ausklingen lassen
    const used = new Set(['1', ...[...active.matchAll(/orbit\(\s*(\d+)\s*\)/g)].map((m) => m[1])]);
    const controller = window.getSuperdoughAudioController();
    for (const [num, bus] of Object.entries(controller.nodes)) {
      if (!used.has(num)) {
        bus.disconnect();
        delete controller.nodes[num];
      }
    }
    prunedCode = active;
    codeChangedAt = 0;
  }
}
setInterval(() => {
  if (!editor()) return;
  ensureLimiter();
  pruneOrbits();
}, 1000);

async function ask(body, label) {
  const thinking = addMsg('claude thinking', label);
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, code: editor().code, model: body.model || $('model').value, history, radio: Radio.get(), midi: Midi.seen(), clock: MidiClock.info(), samples: SamplePads.describe(), library: Library.names, style: activeStyles(), change: Number($('change').value), libAccess: $('libaccess').value }),
    });
    const data = await res.json();
    if (data.usage) showUsage(data.usage);
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  } finally {
    thinking.remove();
  }
}

// Von Claude gewählte Bibliotheksdateien in die Slots laden; große Dateien schneidet der Server vorab zu.
async function applySlots(slots) {
  for (const sl of slots) {
    const i = sl.slot - 1;
    const pad = SamplePads.pads[i];
    if (sl.clear) {
      SamplePads.clear(i);
      addMsg('system', `${pad.name} geleert (Claude).`);
      continue;
    }
    try {
      const settings = { start: sl.start, end: sl.end, speed: sl.speed, reverse: sl.reverse, by: 'claude' };
      let url = '/library/' + sl.rel.split('/').map(encodeURIComponent).join('/');
      if (sl.kb > 20000) {
        // nur den Ausschnitt plus etwas Luft holen, damit er an den Reglern noch verschiebbar ist
        const from = Math.max(0, sl.start - 2);
        const len = Math.min(60, sl.end - from + 2);
        url = `/api/clip?file=${encodeURIComponent(sl.rel)}&start=${from}&len=${len}`;
        Object.assign(settings, { start: sl.start - from, end: sl.end - from });
      }
      await SamplePads.loadUrl(i, url, sl.file, settings);
      const p = SamplePads.pads[i];
      addMsg('system', `${pad.name}: „${sl.file}“ (${sl.sample}) von Claude geladen, Ausschnitt ${p.start.toFixed(2)}–${p.end.toFixed(2)} s` +
        (p.speed !== 1 ? `, Tempo ${p.speed}` : '') + (p.reverse ? ', rückwärts' : '') + '.');
    } catch (e) {
      addMsg('system error', `${pad.name}: ${sl.file} ließ sich nicht laden (${e.message}).`);
    }
  }
}

// Schickt eine Anweisung an Claude, setzt den neuen Code ein und korrigiert Fehler selbstständig.
async function instruct(message, mode = 'chat') {
  if (busy) return;
  busy = true;
  $('send').disabled = true;
  try {
    // Der Autopilot läuft sehr oft: eigenes (meist günstigeres) Modell und schlanker Prompt, auch bei der Fehlerkorrektur
    const auto = mode === 'evolve';
    const extra = auto ? { model: $('ap-model').value, auto: true } : {};
    let body = { message, mode, error: lastError, ...extra };
    for (let attempt = 0; attempt <= MAX_FIXES; attempt++) {
      const label = attempt ? 'Claude korrigiert den Fehler' : mode === 'evolve' ? 'Autopilot denkt nach' : 'Claude denkt nach';
      const reply = await ask(body, label);
      const secs = (reply.ms / 1000).toFixed(1) + ' s';
      if (mode !== 'fix' && attempt === 0) {
        history.push({ role: 'user', text: mode === 'evolve' ? '(Autopilot: weiterentwickeln)' : message });
      }
      history.push({ role: 'claude', text: reply.say });
      if (reply.radio) Radio.set(reply.radio);
      if (reply.slots) await applySlots(reply.slots);
      const funk = reply.radio ? ' · Funk geändert' : '';
      if (!reply.code) {
        addMsg('claude', reply.say || '(keine Antwort)', secs + funk);
        return;
      }
      undoStack.push(editor().code);
      $('undo').disabled = false;
      editor().setCode(reply.code);
      const err = await run();
      addMsg('claude', reply.say, `${secs} · Code ${err ? 'mit Fehler' : 'übernommen'}${funk}${mode === 'evolve' ? ' · Autopilot' : ''}`);
      if (!err) return;
      body = { mode: 'fix', error: err, ...extra };
    }
    addMsg('system error', 'Claude hat den Fehler nicht behoben. Mit ↶ Rückgängig zur letzten funktionierenden Fassung.');
  } catch (e) {
    addMsg('system error', `Fehler: ${e.message}`);
  } finally {
    while (history.length > 20) history.shift();
    busy = false;
    $('send').disabled = false;
  }
}

$('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  input.value = '';
  addMsg('user', text);
  instruct(text);
});
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('chat-form').requestSubmit();
  }
});

$('play').addEventListener('click', () => run());
$('apply').addEventListener('click', () => run());
function stopPlayback() {
  editor().stop();
  setStatus('■ gestoppt');
}
$('stop').addEventListener('click', stopPlayback);
window.appPlayback = { start: run, stop: stopPlayback }; // für MIDI-Clock: Start und Stopp vom Gerät
$('undo').addEventListener('click', async () => {
  if (!undoStack.length) return;
  editor().setCode(undoStack.pop());
  $('undo').disabled = !undoStack.length;
  addMsg('system', 'Letzte Änderung zurückgenommen.');
  history.push({ role: 'user', text: '(hat deine letzte Änderung rückgängig gemacht)' });
  if (editor().repl.scheduler.started) await run();
});

function updateAutopilot() {
  clearInterval(autopilotTimer);
  autopilotTimer = null;
  if (!$('autopilot').checked) return;
  autopilotTimer = setInterval(() => {
    if (Date.now() - lastInput > AUTOPILOT_IDLE_MS) {
      $('autopilot').checked = false;
      updateAutopilot();
      addMsg('system', 'Autopilot aus: 30 Minuten keine Eingabe.');
      return;
    }
    if (!busy && editor().repl.scheduler.started) instruct('', 'evolve');
  }, Number($('interval').value) * 1000);
}
// Der Autopilot schaltet sich ab, wenn niemand mehr an der Seite ist (vergessener Tab).
const AUTOPILOT_IDLE_MS = 30 * 60 * 1000;
let lastInput = Date.now();
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { lastInput = Date.now(); }, true);
$('autopilot').addEventListener('change', () => {
  updateAutopilot();
  addMsg('system', $('autopilot').checked
    ? `Autopilot an: alle ${$('interval').selectedOptions[0].text} eine kleine Veränderung, solange die Musik läuft.`
    : 'Autopilot aus.');
});
$('interval').addEventListener('change', updateAutopilot);

// Fehler, die erst beim Abspielen auftreten (z. B. in Mustern), im Status anzeigen und Claude mitgeben.
repl.addEventListener('update', (e) => {
  const err = errorText(e.detail.schedulerError);
  if (err && err !== lastError) {
    lastError = err;
    setStatus(`Fehler beim Abspielen: ${err}`, true);
  }
});

// Funk-Leiste <-> Radio-Plugin
const RADIO_SLIDERS = ['volume', 'echo', 'reverb', 'duck'];
Radio.onChange((st) => {
  $('radio-led').classList.toggle('on', st.active);
  $('radio-off').disabled = !st.on;
  $('radio-channels').replaceChildren(...st.channels.map((ch) => {
    const btn = document.createElement('button');
    btn.className = 'radio-ch' + (ch.on ? ' on' : '');
    btn.title = `${ch.mount}: ${ch.on ? 'ausschalten' : 'einschalten'}`;
    btn.textContent = (ch.on ? '● ' : '○ ') + ch.label;
    btn.addEventListener('click', () => Radio.set({ channels: { [ch.mount]: !ch.on } }));
    const x = document.createElement('span');
    x.className = 'x';
    x.textContent = '×';
    x.title = 'Kanal aus der Liste entfernen';
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      Radio.removeChannel(ch.mount);
    });
    btn.append(x);
    return btn;
  }));
  $('radio-tone').value = st.tone;
  for (const k of RADIO_SLIDERS) $(`radio-${k}`).value = st[k];
});
$('radio-off').addEventListener('click', () => Radio.set({ on: false }));
$('radio-tone').addEventListener('change', () => Radio.set({ tone: $('radio-tone').value }));
for (const k of RADIO_SLIDERS) $(`radio-${k}`).addEventListener('input', (e) => Radio.set({ [k]: e.target.value }));
$('radio-add').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const ch = Radio.addChannel($('radio-add').value);
  if (!ch) {
    addMsg('system error', 'Kein LiveATC-Kanal erkannt. Erwartet wird z. B. https://www.liveatc.net/hlisten.php?mount=kjfk9_s&icao=kjfk oder kjfk9_s.');
    return;
  }
  $('radio-add').value = '';
  Radio.set({ channels: { [ch.mount]: true } });
});
Radio.set({});

// Stil-Mischung: ein Schieberegler pro Prompt-Datei (0–100), gespeichert im Browser
let styleMix = JSON.parse(localStorage.getItem('styleMix') || 'null');
if (!styleMix) styleMix = localStorage.getItem('style') ? { [localStorage.getItem('style')]: 100 } : {}; // alte Einzelauswahl übernehmen
let styleTitles = {};
const activeStyles = () => Object.fromEntries(Object.entries(styleMix).filter(([id, w]) => w > 0 && styleTitles[id]));
function styleSummary() {
  const act = Object.entries(activeStyles());
  if (!act.length) return 'kein Stil';
  if (act.length === 1) return styleTitles[act[0][0]];
  const sum = act.reduce((a, [, w]) => a + w, 0);
  return act.sort((a, b) => b[1] - a[1]).map(([id, w]) => `${styleTitles[id]} ${Math.round((w / sum) * 100)} %`).join(' · ');
}
let styleMsgTimer = null;
function styleChanged() {
  localStorage.setItem('styleMix', JSON.stringify(styleMix));
  $('style-sum').textContent = styleSummary();
  clearTimeout(styleMsgTimer);
  styleMsgTimer = setTimeout(() => addMsg('system', Object.keys(activeStyles()).length
    ? `Stil „${styleSummary()}“ gilt jetzt für jede Anfrage. Schreib z. B. „bau das Startgerüst“.`
    : 'Kein Stil mehr aktiv.'), 800);
}
async function loadStyles() {
  const styles = await (await fetch('/api/styles')).json();
  styleTitles = Object.fromEntries(styles.map((st) => [st.id, st.title]));
  for (const st of styles) {
    const row = document.createElement('label');
    row.className = 'style-row';
    row.innerHTML = '<span></span><input type="range" min="0" max="100" step="10"><output></output>';
    row.querySelector('span').textContent = st.title;
    const range = row.querySelector('input');
    const show = () => { row.querySelector('output').textContent = range.value > 0 ? range.value : '–'; row.classList.toggle('on', range.value > 0); };
    range.value = styleMix[st.id] || 0;
    show();
    range.addEventListener('input', () => { styleMix[st.id] = Number(range.value); show(); $('style-sum').textContent = styleSummary(); });
    range.addEventListener('change', styleChanged);
    $('style-sliders').append(row);
  }
  const off = document.createElement('button');
  off.type = 'button';
  off.textContent = 'alle aus';
  off.addEventListener('click', () => {
    styleMix = {};
    $('style-sliders').querySelectorAll('input').forEach((r) => { r.value = 0; r.dispatchEvent(new Event('input')); });
    styleChanged();
  });
  $('style-sliders').append(off);
  $('style-sum').textContent = styleSummary();
}
loadStyles();

// Modell für den Autopiloten (getrennt vom Chat-Modell)
$('ap-model').value = localStorage.getItem('apModel') || 'haiku';
$('ap-model').addEventListener('change', () => localStorage.setItem('apModel', $('ap-model').value));

// Veränderungsgrad des Autopiloten
const CHANGE_LABELS = ['', 'kaum merklich', 'klein', 'deutlich', 'groß', 'radikal'];
$('change').value = localStorage.getItem('change') || 2;
const showChange = () => { $('change-out').textContent = CHANGE_LABELS[$('change').value]; };
showChange();
$('change').addEventListener('input', showChange);

// Schriftgröße des Codes
function applyFontSize(px) {
  $('font-out').textContent = px;
  editor()?.setFontSize(px);
}
$('font-size').value = localStorage.getItem('fontSize') || 16;
$('font-out').textContent = $('font-size').value;
$('font-size').addEventListener('input', () => applyFontSize(Number($('font-size').value)));
$('font-size').addEventListener('change', () => localStorage.setItem('fontSize', $('font-size').value));
$('change').addEventListener('change', () => localStorage.setItem('change', $('change').value));

$('libaccess').value = localStorage.getItem('libAccess') || 'chat';
$('libaccess').addEventListener('change', () => {
  localStorage.setItem('libAccess', $('libaccess').value);
  addMsg('system', { off: 'Claude greift nicht mehr auf die Sample-Bibliothek zu.', chat: 'Claude darf auf Anfrage Samples aus der Bibliothek wählen und in Slots laden, der Autopilot nicht.',
    all: 'Claude und der Autopilot dürfen Samples aus der Bibliothek wählen und in Slots laden.' }[$('libaccess').value]);
});

// Sample-Slots: Karten einmal aufbauen, danach nur Werte aktualisieren (sonst reißt ein laufendes Ziehen ab)
const slotEls = SamplePads.pads.map((pad, i) => {
  const el = document.createElement('div');
  el.className = 'slot empty';
  el.innerHTML = `
    <div class="slot-head">
      <span class="slot-name">${pad.name}</span>
      <span class="slot-file">leer</span>
      <label><button type="button" class="pick">Datei…</button><input type="file" accept="audio/*"></label>
      <button type="button" class="play" title="Ausschnitt vorhören">▶</button>
      <button type="button" class="clear" title="Slot leeren">×</button>
    </div>
    <div class="slot-row"><span>Start</span><input type="range" class="start" min="0" max="1" step="0.01"><output class="o-start"></output></div>
    <div class="slot-row"><span>Ende</span><input type="range" class="end" min="0" max="1" step="0.01"><output class="o-end"></output></div>
    <div class="slot-row"><span>Tempo</span><input type="range" class="speed" min="0.1" max="4" step="0.05"><output class="o-speed"></output></div>
    <label><input type="checkbox" class="reverse"> rückwärts</label>`;
  const q = (c) => el.querySelector(c);
  q('.pick').addEventListener('click', () => q('input[type=file]').click());
  q('input[type=file]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    q('.slot-file').textContent = 'lädt …';
    try {
      await SamplePads.loadFile(i, file);
      addMsg('system', `${pad.name}: „${file.name}“ geladen (${SamplePads.pads[i].duration.toFixed(2)} s). Im Code: s("${pad.name}")`);
    } catch (err) {
      addMsg('system error', `${pad.name}: ${file.name} ließ sich nicht laden (${err.message}).`);
      SamplePads.clear(i);
    }
  });
  q('.play').addEventListener('click', () => SamplePads.preview(i));
  q('.clear').addEventListener('click', () => SamplePads.clear(i));
  for (const k of ['start', 'end', 'speed']) q(`.${k}`).addEventListener('input', (e) => SamplePads.update(i, { [k]: e.target.value }));
  q('.reverse').addEventListener('change', (e) => SamplePads.update(i, { reverse: e.target.checked }));
  $('sample-slots').append(el);
  return el;
});
SamplePads.onChange((pads) => pads.forEach((p, i) => {
  const el = slotEls[i];
  const q = (c) => el.querySelector(c);
  el.classList.toggle('empty', !p.file);
  q('.slot-file').textContent = p.file ? `${p.fileName} (${p.duration.toFixed(2)} s)` : 'leer';
  q('.slot-file').title = p.file ? p.fileName : '';
  for (const c of ['.start', '.end', '.speed', '.reverse', '.play', '.clear']) q(c).disabled = !p.file;
  if (!p.file) return;
  for (const k of ['start', 'end']) {
    q(`.${k}`).max = p.duration.toFixed(2);
    if (document.activeElement !== q(`.${k}`)) q(`.${k}`).value = p[k];
    q(`.o-${k}`).textContent = p[k].toFixed(2) + ' s';
  }
  if (document.activeElement !== q('.speed')) q('.speed').value = p.speed;
  q('.o-speed').textContent = p.speed.toFixed(2) + '×';
  q('.reverse').checked = p.reverse;
}));
SamplePads.pads.forEach((_, i) => slotEls[i].querySelectorAll('.start,.end,.speed,.reverse,.play,.clear').forEach((c) => { c.disabled = true; }));

// Tageslimit der Claude-Anfragen anzeigen
function showUsage({ used, limit }) {
  const el = $('usage');
  el.textContent = `${used}/${limit}`;
  el.title = `Claude-Anfragen heute: ${used} von ${limit} (Tageslimit)`;
  el.classList.toggle('warn', used >= limit * 0.8 && used < limit);
  el.classList.toggle('full', used >= limit);
}
fetch('/api/usage').then((r) => r.json()).then(showUsage).catch(() => {});

// Handy: Code/Chat-Reiter, Einstellungen hinter ⚙, Funk-Leiste eingeklappt
const compact = matchMedia('(max-width: 800px), (max-height: 500px)');
if (compact.matches) {
  $('radio-panel').open = false;
  input.placeholder = 'Anweisung an Claude …';
}
function setView(view) {
  document.body.classList.toggle('view-code', view === 'code');
  document.body.classList.toggle('view-chat', view === 'chat');
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'chat') {
    $('chat-dot').classList.remove('on');
    messages.scrollTop = messages.scrollHeight;
  }
}
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
setView('code');
$('help-open').addEventListener('click', () => $('help').showModal());
$('settings-toggle').addEventListener('click', () => document.body.classList.toggle('settings-open'));

// Zeichenleiste über dem Code: schwer erreichbare Zeichen einfügen, ohne die Tastatur zu schließen
for (const ch of ['"', '(', ')', '[', ']', '<', '>', '~', '.', ',', '*', '$:', '/', '{', '}', '=>']) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = ch;
  b.addEventListener('pointerdown', (e) => e.preventDefault()); // Fokus im Editor behalten
  b.addEventListener('click', () => {
    const view = editor()?.editor;
    if (!view) return;
    view.dispatch(view.state.replaceSelection(ch));
    view.focus();
  });
  $('keybar').append(b);
}
$('apply').addEventListener('pointerdown', (e) => e.preventDefault());

// Radio-Zusammenfassung in der eingeklappten Leiste
Radio.onChange((st) => {
  const on = st.channels.filter((c) => c.on).map((c) => c.label);
  $('radio-now').textContent = on.length ? on.join(', ') : 'aus';
  $('radio-now').classList.toggle('on', on.length > 0);
});

// Text an der Cursorstelle in den Code einfügen (Bibliothek, Klang-Katalog, MIDI-Regler)
function insertAtCursor(text) {
  const view = editor()?.editor;
  if (!view) return;
  view.dispatch(view.state.replaceSelection(text));
  setView('code');
  view.focus();
}
window.insertAtCursor = insertAtCursor;
// Neue Stimme `$: …` ans Ende des Codes setzen, ohne auszuwerten
window.appendVoice = (text) => {
  const view = editor()?.editor;
  if (!view) return;
  const end = view.state.doc.length;
  const newline = end && view.state.doc.sliceString(end - 1, end) !== '\n' ? '\n' : '';
  const insert = `${newline}$: ${text}\n`;
  view.dispatch({ changes: { from: end, insert }, selection: { anchor: end + insert.length - 1 }, scrollIntoView: true });
  setView('code');
  view.focus();
};

// Bibliothek: Ordner wählen, Dateien vorhören, Code-Namen einfügen oder in einen Slot übernehmen
let libPreview = null;
async function initLibrary() {
  let banks;
  try {
    banks = await Library.init();
  } catch (e) {
    console.warn('Bibliothek nicht geladen', e);
    return;
  }
  if (!banks.length) {
    $('library').hidden = true;
    return;
  }
  for (const b of banks) $('lib-bank').append(new Option(`${b.sound} (${b.files.length})${b.dir ? ' – ' + b.dir : ''}`, b.sound));
  $('lib-bank').value = localStorage.getItem('libBank') || '';
  renderLibrary();
}
function renderLibrary() {
  const filter = $('lib-filter').value.trim().toLowerCase();
  const bank = Library.banks.find((b) => b.sound === $('lib-bank').value);
  const rows = [];
  // Mit Suchbegriff über alle Ordner suchen, sonst den gewählten Ordner zeigen
  for (const b of filter ? Library.banks : bank ? [bank] : []) {
    b.files.forEach((f, n) => {
      if (filter && !`${b.sound} ${b.dir} ${f.file}`.toLowerCase().includes(filter)) return;
      if (rows.length < 300) rows.push(libRow(b, f, n));
    });
  }
  $('lib-files').replaceChildren(...rows);
}
function libRow(b, f, n) {
  const code = n ? `${b.sound}:${n}` : b.sound;
  const row = document.createElement('div');
  row.className = 'lib-row';
  row.innerHTML = `<button type="button" class="pv" title="vorhören">▶</button><span class="code" title="Tippen: s(&quot;${code}&quot;) in den Code einfügen"></span><span class="name"></span><span class="kb"></span>
    <select title="in einen Sample-Slot laden"><option value="">→ Slot</option>${SamplePads.pads.map((p, i) => `<option value="${i}">${p.name}</option>`).join('')}</select>`;
  row.querySelector('.code').textContent = code;
  row.querySelector('.name').textContent = f.file;
  row.querySelector('.name').title = `${b.dir}/${f.file}`;
  row.querySelector('.kb').textContent = f.kb > 1024 ? (f.kb / 1024).toFixed(1) + ' MB' : f.kb + ' KB';
  row.querySelector('.pv').addEventListener('click', () => {
    libPreview?.pause();
    libPreview = new Audio(Library.url(b, f));
    libPreview.play();
  });
  row.querySelector('.code').addEventListener('click', () => insertAtCursor(`s("${code}")`));
  row.querySelector('select').addEventListener('change', async (e) => {
    const raw = e.target.value;
    e.target.value = '';
    if (raw === '') return;
    const i = Number(raw);
    try {
      await SamplePads.loadUrl(i, Library.url(b, f), f.file);
      addMsg('system', `${SamplePads.pads[i].name}: „${f.file}“ aus der Bibliothek geladen.`);
    } catch (err) {
      addMsg('system error', `${f.file} ließ sich nicht laden (${err.message}).`);
    }
  });
  return row;
}
$('lib-bank').addEventListener('change', () => {
  localStorage.setItem('libBank', $('lib-bank').value);
  $('lib-filter').value = '';
  renderLibrary();
});
$('lib-filter').addEventListener('input', renderLibrary);

// MIDI-Regler: Gerät wählen, bewegte Regler als Schaltflächen mit Live-Anzeige; Tippen fügt cc(Nummer) ein
const midiChips = new Map();
let midiRaf = 0;
let midiLedTimer = 0;
function midiSummary() {
  const el = $('midi-now');
  const moved = Object.keys(Midi.seen());
  if (!Midi.supported) el.textContent = 'nicht verfügbar';
  else if (!Midi.enabled) el.textContent = 'aus';
  else if (!Midi.devices().length) el.textContent = 'kein Gerät gefunden';
  else el.textContent = moved.length ? `${moved.length} Regler bewegt` : Midi.devices().map((d) => d.name).join(', ');
  el.classList.toggle('on', Midi.enabled && Midi.devices().length > 0);
}
function renderMidiDevices() {
  const devs = Midi.devices();
  const sel = $('midi-input');
  sel.replaceChildren(new Option('alle Geräte', ''), ...devs.map((d) => new Option(d.name, d.id)));
  sel.value = devs.some((d) => d.id === Midi.selected) ? Midi.selected : '';
  sel.hidden = !Midi.enabled;
  $('midi-enable').hidden = Midi.enabled || !Midi.supported;
  $('midi-reset').hidden = !Midi.enabled;
  $('midi-hint').textContent = !Midi.supported
    ? 'Dieser Browser kann kein Web-MIDI, oder die Seite läuft nicht über https. Chrome, Edge oder Opera über https öffnen.'
    : !Midi.enabled ? 'Der Controller muss am Gerät hängen, auf dem diese Seite geöffnet ist (nicht am Pi).'
      : !devs.length ? 'Controller anschließen; er erscheint hier von selbst.'
        : 'Regler bewegen: Er erscheint unten. Auf die Nummer tippen fügt cc(Nummer) in den Code ein, oder sag Claude „Regler 21 auf den Filter“.';
  midiSummary();
}
function paintMidi() {
  midiRaf = 0;
  const seen = Midi.seen();
  for (const [num, chip] of midiChips) if (!(num in seen)) { chip.el.remove(); midiChips.delete(num); }
  for (const [num, value] of Object.entries(seen)) {
    let chip = midiChips.get(num);
    if (!chip) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'cc';
      el.title = `Tippen: cc(${num}) in den Code einfügen, z. B. .lpf(cc(${num}).range(200, 4000))`;
      el.innerHTML = `<span class="n">CC ${num}</span><span class="bar"><i></i></span><span class="v"></span>`;
      el.addEventListener('click', () => insertAtCursor(`cc(${num})`));
      $('midi-ccs').append(el);
      chip = { el, bar: el.querySelector('i'), v: el.querySelector('.v') };
      midiChips.set(num, chip);
    }
    chip.bar.style.width = `${Math.round(value * 100)}%`;
    chip.v.textContent = value.toFixed(2);
  }
}
Midi.onChange((ev) => {
  if (!ev) { renderMidiDevices(); paintMidi(); return; }
  $('midi-led').classList.add('on');
  clearTimeout(midiLedTimer);
  midiLedTimer = setTimeout(() => $('midi-led').classList.remove('on'), 120);
  if (!midiRaf) midiRaf = requestAnimationFrame(() => { paintMidi(); midiSummary(); });
});
$('midi-enable').addEventListener('click', async () => {
  try {
    await Midi.enable();
  } catch (e) {
    $('midi-hint').textContent = `MIDI ließ sich nicht aktivieren: ${e.message}`;
  }
});
$('midi-input').addEventListener('change', () => Midi.select($('midi-input').value));
$('midi-reset').addEventListener('click', () => Midi.reset());
renderMidiDevices();
// Hat der Browser MIDI schon einmal erlaubt, gleich wieder verbinden (ohne neue Rückfrage)
if (Midi.supported && localStorage.getItem('midiOn') === '1') {
  navigator.permissions?.query({ name: 'midi' }).then((p) => { if (p.state === 'granted') Midi.enable().catch(() => {}); }).catch(() => {});
}

(async function init() {
  while (!editor()) await new Promise((r) => setTimeout(r, 50));
  editor().setCode(START_CODE); // die Komponente übernimmt Code im HTML-Kommentar nicht zuverlässig
  editor().updateSettings({ ...repl.settings, isLineWrappingEnabled: true }); // lange Claude-Zeilen, schmale Handys
  await editor().prebaked;
  applyFontSize(Number($('font-size').value)); // nach updateSettings, das die Größe zurücksetzen kann
  SamplePads.restore();
  initLibrary();
  Sounds.init();
  MidiClock.init();
  setStatus('Bereit. ▶ Play oder einfach eine Anweisung schreiben.');
})();
