// MIDI-Regler: Control-Change-Meldungen (Drehregler, Fader) eines angeschlossenen Controllers werden in Strudel
// zu Signalen von 0 bis 1:  cc(21).range(200, 4000)  oder  ccexp(21, 200, 8000).
// Web-MIDI läuft im Browser der jeweiligen Person, der Controller hängt also am Gerät mit der Oberfläche, nicht am Pi.
// Web-MIDI gibt es nur in sicheren Kontexten (https oder localhost) und nicht in Safari.
const Midi = (() => {
  const DEFAULT = 0.5; // Wert eines Reglers, der noch nie bewegt wurde
  const any = {}; // CC-Nummer -> letzter Wert 0..1 (über alle Kanäle)
  const byChannel = {}; // 'Kanal:CC' -> Wert
  const listeners = new Set();
  let access = null;
  let selected = localStorage.getItem('midiInput') || ''; // '' = alle Geräte
  let clockIn = ''; // Eingang, von dem Takt, Start und Stopp kommen ('' = keiner)
  let onRealtime = null; // fn(status, zeitstempel) für 0xF8 (Takt), 0xFA (Start), 0xFB (Weiter), 0xFC (Stopp)

  const supported = typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

  function setCC(channel, num, value) {
    any[num] = value;
    byChannel[`${channel}:${num}`] = value;
    for (const fn of listeners) fn({ cc: num, channel, value });
  }

  function handle(data) {
    const status = data[0] & 0xf0;
    if (status === 0xb0 && data.length >= 3) setCC((data[0] & 0x0f) + 1, data[1], data[2] / 127);
  }

  function get(num, channel) {
    const v = channel ? byChannel[`${channel}:${num}`] : any[num];
    return v === undefined ? DEFAULT : v;
  }

  function devices() {
    return access ? [...access.inputs.values()].filter((i) => i.state !== 'disconnected').map((i) => ({ id: i.id, name: i.name || i.id })) : [];
  }

  function wire() {
    if (!access) return;
    // Ist das gewählte Gerät nicht angeschlossen, gelten vorübergehend alle (die Auswahl bleibt für später gemerkt)
    const only = devices().some((d) => d.id === selected) ? selected : '';
    for (const input of access.inputs.values()) {
      const forCC = !only || input.id === only;
      const forClock = !!clockIn && input.id === clockIn;
      input.onmidimessage = forCC || forClock ? (e) => {
        const status = e.data[0];
        if (status >= 0xf8) { if (forClock && onRealtime) onRealtime(status, e.timeStamp); return; }
        if (forCC) handle(e.data);
      } : null;
    }
  }

  function outputs() {
    return access ? [...access.outputs.values()].filter((o) => o.state !== 'disconnected').map((o) => ({ id: o.id, name: o.name || o.id })) : [];
  }
  // Meldung an einen Ausgang; timestamp in der Zeitbasis von performance.now() (weglassen = sofort)
  function send(id, data, timestamp) {
    const out = access?.outputs.get(id);
    if (!out || out.state === 'disconnected') return false;
    try {
      out.send(data, timestamp);
      return true;
    } catch {
      return false; // Port gerade geschlossen o. ä.: Senden darf nie die Musik stören
    }
  }
  function setClockInput(id, fn) {
    clockIn = id || '';
    onRealtime = fn || null;
    wire();
  }

  async function enable() {
    if (!supported) throw new Error('Dieser Browser unterstützt kein Web-MIDI (Chrome, Edge oder Opera auf https verwenden).');
    access = await navigator.requestMIDIAccess({ sysex: false });
    access.onstatechange = () => { wire(); for (const fn of listeners) fn(null); };
    wire();
    localStorage.setItem('midiOn', '1');
    for (const fn of listeners) fn(null);
  }

  function select(id) {
    selected = id;
    localStorage.setItem('midiInput', id);
    wire();
  }

  // Bewegte Regler fürs Gespräch mit Claude: { "21": 0.63, … }
  function seen() {
    return { ...any };
  }
  function reset() {
    for (const k of Object.keys(any)) delete any[k];
    for (const k of Object.keys(byChannel)) delete byChannel[k];
    for (const fn of listeners) fn(null);
  }

  // Strudel-Funktionen. Sie lesen den Wert erst bei der Abfrage, die Auswertung des Codes muss nicht auf MIDI warten.
  window.cc = (num, channel) => window.signal(() => get(Number(num), channel));
  window.ccexp = (num, lo, hi, channel) => {
    const a = Math.max(Number(lo), 1e-6);
    const b = Math.max(Number(hi), 1e-6);
    return window.signal(() => a * Math.pow(b / a, get(Number(num), channel)));
  };

  return {
    supported, enable, select, devices, outputs, send, setClockInput, seen, reset, get, handle,
    onChange: (fn) => listeners.add(fn),
    get enabled() { return !!access; },
    get selected() { return selected; },
  };
})();
