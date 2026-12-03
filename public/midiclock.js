// MIDI-Clock (24 Impulse pro Viertel) mit wählbarem Master:
//   intern  Strudel ist Master: sendet Takt, Start und Stopp an einen MIDI-Ausgang. Die Impulse werden mit Zeitstempel im
//           Voraus gesendet und aus der Zyklusposition des Strudel-Schedulers berechnet, nicht aus einem Zeitgeber.
//   extern  Ein Gerät ist Master: Strudel übernimmt dessen Tempo und rastet in die Taktphase ein. Start startet das Stück
//           neu bei Zyklus 0, Stopp stoppt es, Weiter (Continue) startet ohne Rücksetzen der Geräteposition.
//   off     kein Takt.
// Ein Strudel-Zyklus entspricht 4 Schlägen (setcpm(BPM/4)) und damit 96 Impulsen. Der Master lässt sich jederzeit wechseln.
const MidiClock = (() => {
  const $ = (id) => document.getElementById(id);
  const TICKS = 96; // Impulse pro Zyklus
  const LOOKAHEAD = 0.2; // so weit im Voraus werden Impulse gesendet (s)
  const store = (k, d) => localStorage.getItem(k) ?? d;
  let mode = store('clockMode', 'off');
  let devOut = store('clockOut', '');
  let devIn = store('clockIn', '');
  let offset = Number(store('clockOffset', 0)); // ms: so viel später klingt Strudel als das Gerät

  const sched = () => document.getElementById('repl').editor?.repl?.scheduler;

  // ---- Strudel als Master ----
  const sent = { state: 'idle', next: 0, startCycle: 0 }; // idle | pending (wartet auf Taktanfang) | run
  let worker = null;
  let perfDiff = null;

  function pump() {
    if (mode !== 'intern' || !devOut) return;
    const sc = sched();
    const ctx = window.getAudioContext?.();
    if (!sc || !ctx) return;
    const lat = sc.latency ?? 0.1;
    const at = (cycle) => ctx.currentTime + (cycle - sc.now()) / sc.cps + lat; // Audiozeit, zu der der Zyklus erklingt
    // Audiouhr -> performance.now(): die Paare aus getOutputTimestamp() rauschen um einige ms, deshalb geglättet
    const stamp = ctx.getOutputTimestamp();
    const diff = stamp.performanceTime - stamp.contextTime * 1000;
    perfDiff = perfDiff === null || Math.abs(diff - perfDiff) > 200 ? diff : perfDiff + 0.05 * (diff - perfDiff);
    const perf = (t) => perfDiff + t * 1000 + offset;
    const horizon = ctx.currentTime + LOOKAHEAD;
    if (sc.started && sent.state === 'idle') {
      // Start nur auf einem Taktanfang: ein verspäteter Start würde das Gerät dauerhaft versetzt laufen lassen
      sent.startCycle = Math.max(0, Math.ceil(sc.now() - lat * sc.cps));
      sent.next = sent.startCycle * TICKS;
      sent.state = 'pending';
    }
    if (sent.state === 'pending' && at(sent.startCycle) < horizon) {
      Midi.send(devOut, [0xfa], perf(at(sent.startCycle)));
      sent.state = 'run';
    }
    if (sent.state === 'run') {
      for (let i = 0; i < 64 && at(sent.next / TICKS) < horizon; i++, sent.next++) Midi.send(devOut, [0xf8], perf(at(sent.next / TICKS)));
    }
    if (!sc.started && sent.state !== 'idle') haltOutput();
  }
  function haltOutput() {
    if (sent.state === 'run') Midi.send(devOut, [0xfc]);
    sent.state = 'idle';
  }

  // ---- Gerät als Master ----
  const ext = { running: false, n: -1, times: [], arrivals: [], count: 0, bpm: null, err: 0, errAvg: 0, lastTick: 0 };
  let codeCps = null; // Tempo, das der Code zuletzt gesetzt hat (gilt wieder, sobald das Gerät nicht mehr Master ist)
  let origSetCps = null;
  const following = () => mode === 'extern' && ext.bpm && performance.now() - ext.lastTick < 1500;

  // setcpm() im Code soll das Gerätetempo nicht überstimmen
  function patchScheduler() {
    const sc = sched();
    if (!sc || origSetCps) return;
    origSetCps = sc.setCps.bind(sc);
    sc.setCps = (cps) => { codeCps = cps; if (!following()) origSetCps(cps); };
  }

  function playback(action) {
    const app = window.appPlayback;
    if (!app) return;
    if (action === 'stop') app.stop();
    else if (action === 'restart') { app.stop(); app.start(); }
    else if (!sched()?.started) app.start();
  }

  // Tempo aus dem Abstand der Impulse. Die Zeitstempel des Geräts können gebündelt oder 0 sein; dann zählt die Ankunftszeit.
  function tempoOf(times) {
    const n = times.length - 1;
    const bpm = (t) => (t[t.length - 1] - t[0] > 0 ? 60000 / (((t[t.length - 1] - t[0]) / n) * 24) : NaN);
    for (const t of [times, ext.arrivals]) {
      const v = bpm(t.slice(-times.length));
      if (v >= 30 && v <= 300) return v;
    }
    return null;
  }

  function follow(sc, ts) {
    const bpm = tempoOf(ext.times);
    if (bpm === null) return; // unplausibel: Strudel behält sein Tempo
    ext.bpm = ext.bpm ? ext.bpm * 0.7 + bpm * 0.3 : bpm;
    let cps = ext.bpm / 240;
    if (ext.running && sc.started && ext.n >= 0) {
      // Wo das Gerät steht und wo Strudel gerade erklingt (in Zyklen), Unterschied auf den nächsten Taktanfang gerundet
      const heard = sc.now() - (sc.latency ?? 0.1) * sc.cps - ((performance.now() - ts) / 1000) * sc.cps;
      let err = ext.n / TICKS + (offset / 1000) * sc.cps - heard;
      err -= Math.round(err);
      if (Number.isFinite(err)) {
        ext.err = err;
        ext.errAvg = ext.errAvg * 0.8 + err * 0.2;
        cps *= 1 + Math.max(-0.08, Math.min(0.08, 1.2 * ext.errAvg)); // Tempo leicht anpassen, bis die Phase passt
      }
    }
    if (Number.isFinite(cps) && cps > 0.01 && Math.abs(cps - sc.cps) / sc.cps > 0.0005) origSetCps(cps);
  }

  function onRealtime(status, ts) {
    if (mode !== 'extern') return;
    patchScheduler();
    const sc = sched();
    if (!sc) return;
    if (status === 0xf8) {
      const now = performance.now();
      if (now - ext.lastTick > 300) { ext.times = []; ext.arrivals = []; ext.count = 0; } // Takt war weg: alte Impulse verwerfen
      ext.lastTick = now;
      ext.times.push(ts);
      ext.arrivals.push(now);
      if (ext.times.length > 48) { ext.times.shift(); ext.arrivals.shift(); }
      if (ext.running) ext.n++;
      if (++ext.count % 6 === 0 && ext.times.length >= 24) follow(sc, ts);
    } else if (status === 0xfa) {
      Object.assign(ext, { running: true, n: -1, err: 0, errAvg: 0 });
      playback('restart');
    } else if (status === 0xfb) {
      ext.running = true;
      playback('start');
    } else if (status === 0xfc && ext.running) {
      // Nur der Wechsel von Lauf zu Stopp zählt: Geräte, die im Stillstand wiederholt Stopp senden, sollen Play nicht abwürgen
      ext.running = false;
      playback('stop');
    }
  }

  // ---- Master wählen ----
  function apply() {
    Midi.setClockInput(mode === 'extern' ? devIn : '', onRealtime);
    if (mode === 'intern' && !worker) {
      worker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 20)'], { type: 'text/javascript' })));
      worker.onmessage = pump; // ein Worker-Zeitgeber wird in verdeckten Reitern nicht gedrosselt
    } else if (mode !== 'intern' && worker) {
      worker.terminate();
      worker = null;
    }
  }

  function setMode(next) {
    if (next === mode) return;
    if (mode === 'intern') haltOutput(); // dem Gerät nicht ohne Taktgeber weiterlaufen lassen
    if (mode === 'extern') {
      Object.assign(ext, { running: false, n: -1, times: [], arrivals: [], count: 0, bpm: null });
      if (origSetCps && codeCps) origSetCps(codeCps);
    }
    mode = next;
    localStorage.setItem('clockMode', mode);
    apply();
    renderDevices();
  }

  // ---- Oberfläche ----
  function renderDevices() {
    const sel = $('clock-dev');
    const list = mode === 'extern' ? Midi.devices() : mode === 'intern' ? Midi.outputs() : [];
    const want = mode === 'extern' ? devIn : devOut;
    sel.replaceChildren(...list.map((d) => new Option(d.name, d.id)));
    sel.hidden = mode === 'off';
    sel.title = mode === 'extern' ? 'Gerät, dessen Takt Strudel folgt' : 'Ausgang, an den Strudel den Takt sendet';
    if (list.length) {
      const id = list.some((d) => d.id === want) ? want : list[0].id;
      sel.value = id;
      if (mode === 'extern') devIn = id; else devOut = id;
    }
    $('clock-offset-label').hidden = mode === 'off';
    apply();
  }

  function status() {
    const sc = sched();
    const el = $('clock-status');
    const name = (list, id) => list.find((d) => d.id === id)?.name || 'Gerät';
    let text = '';
    if (!Midi.enabled && mode !== 'off') text = 'MIDI zuerst aktivieren';
    else if (mode === 'intern') {
      const bpm = sc ? (sc.cps * 240).toFixed(1) : '–';
      text = !Midi.outputs().length ? 'kein Ausgang gefunden'
        : sent.state === 'run' ? `♩ ${bpm} BPM → ${name(Midi.outputs(), devOut)}, läuft`
          : sent.state === 'pending' ? 'Start wartet auf den nächsten Taktanfang'
            : `♩ ${bpm} BPM, sendet Start mit Play`;
    } else if (mode === 'extern') {
      const dev = name(Midi.devices(), devIn);
      if (!Midi.devices().length) text = 'kein Eingang gefunden';
      else if (!following()) text = `kein Takt von ${dev}: dort Clock-Ausgabe einschalten`;
      else {
        const ms = sc && ext.running && sc.started ? Math.round((ext.err / sc.cps) * 1000) : null;
        text = `♩ ${ext.bpm.toFixed(1)} BPM von ${dev}, ${ext.running ? 'läuft' : 'Stopp'}${ms === null ? '' : `, Abweichung ${ms > 0 ? '+' : ''}${ms} ms`}`;
      }
    }
    if (text && mode !== 'off' && window.getAudioContext?.().state === 'suspended') text += ' · Ton gesperrt: einmal ▶ tippen';
    el.textContent = text;
    return text;
  }

  function init() {
    $('clock-mode').value = mode;
    $('clock-offset').value = offset;
    $('clock-mode').addEventListener('change', () => setMode($('clock-mode').value));
    $('clock-dev').addEventListener('change', () => {
      if (mode === 'extern') { devIn = $('clock-dev').value; localStorage.setItem('clockIn', devIn); Object.assign(ext, { times: [], arrivals: [], count: 0, bpm: null }); }
      else { haltOutput(); devOut = $('clock-dev').value; localStorage.setItem('clockOut', devOut); }
      apply();
    });
    $('clock-offset').addEventListener('change', () => {
      offset = Math.max(-500, Math.min(500, Number($('clock-offset').value) || 0));
      $('clock-offset').value = offset;
      localStorage.setItem('clockOffset', offset);
    });
    Midi.onChange((ev) => { if (!ev) renderDevices(); }); // Geräte angesteckt, abgezogen oder MIDI aktiviert
    renderDevices();
    setInterval(() => { patchScheduler(); status(); }, 500);
  }

  // Für Claude: Wer gibt das Tempo vor?
  function info() {
    const sc = sched();
    if (mode === 'off') return null;
    return { mode, bpm: mode === 'extern' ? (ext.bpm ? Math.round(ext.bpm * 10) / 10 : null) : sc ? Math.round(sc.cps * 2400) / 10 : null };
  }

  return { init, info, status, pump, onRealtime, ext, sent, get mode() { return mode; } };
})();
