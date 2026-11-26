// Funk-Plugin: LiveATC-Streams in Strudels AudioContext, mit Funkgeräte-Klang, Echo im Songtempo,
// Hall und Absenken der Musik, solange ein Funkspruch läuft. Mehrere Kanäle lassen sich einzeln
// ein- und ausschalten und laufen durch dieselbe Effektkette. Steuerbar über die Leiste und durch Claude.
const Radio = (() => {
  const STREAM = (mount) => `https://d.liveatc.net/${mount}`; // leitet auf den Server mit CORS weiter
  const VOICE_LEVEL = 0.015; // RMS, ab dem ein Funkspruch als aktiv gilt
  const HOLD = 0.5; // Sekunden, die die Musik nach einem Funkspruch noch abgesenkt bleibt
  const DEFAULT_CHANNELS = [
    { mount: 'kjfk9_s', label: 'New York JFK' },
    { mount: 'rjtt_app_dep', label: 'Tokio Haneda' },
    { mount: 'eham_twr_0624', label: 'Amsterdam' },
    { mount: 'lszh1_twr_1432', label: 'Zürich' },
  ];

  const state = { volume: 0.4, tone: 'funk', echo: 0.3, reverb: 0.3, duck: 0.15 };
  const saved = JSON.parse(localStorage.getItem('radioChannels') || 'null');
  const channels = (saved || DEFAULT_CHANNELS).map((c) => ({ mount: c.mount, label: c.label || c.mount, on: false }));
  const listeners = [];
  let nodes = null;
  let lastVoice = -1;
  let active = false;

  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, Number(v) || 0));
  const anyOn = () => channels.some((c) => c.on);

  // Nimmt eine hlisten-URL, eine Stream-URL oder einen Kanalnamen und liefert den Kanalnamen.
  function parseMount(text) {
    const s = String(text || '').trim();
    const m = s.match(/[?&]mount=([a-z0-9_]+)/i) || s.match(/liveatc\.net\/([a-z0-9_]+)\/?(?:[?#].*)?$/i) || s.match(/^([a-z0-9_]+)$/i);
    return m ? m[1].toLowerCase() : null;
  }

  function saveChannels() {
    localStorage.setItem('radioChannels', JSON.stringify(channels.map(({ mount, label }) => ({ mount, label }))));
  }

  function impulse(ctx, seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return buf;
  }

  function curve(amount) {
    const c = new Float32Array(1024);
    const k = amount * 40;
    for (let i = 0; i < c.length; i++) {
      const x = (i / (c.length - 1)) * 2 - 1;
      c[i] = k ? ((1 + k) * x) / (1 + k * Math.abs(x)) : x;
    }
    return c;
  }

  // Gemeinsame Effektkette: alle Kanäle -> mix -> Funkfilter -> trocken/Echo/Hall -> out
  function build() {
    const ctx = window.getAudioContext();
    const n = {
      ctx,
      mix: new GainNode(ctx),
      hp: new BiquadFilterNode(ctx, { type: 'highpass', Q: 0.7 }),
      lp: new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.7 }),
      drive: new WaveShaperNode(ctx, { oversample: '2x' }),
      dry: new GainNode(ctx),
      delay: new DelayNode(ctx, { maxDelayTime: 2 }),
      feedback: new GainNode(ctx, { gain: 0.35 }),
      echo: new GainNode(ctx),
      verb: new ConvolverNode(ctx, { buffer: impulse(ctx, 2.5) }),
      verbGain: new GainNode(ctx),
      out: new GainNode(ctx, { gain: 0 }),
      meter: new AnalyserNode(ctx, { fftSize: 1024 }),
    };
    n.mix.connect(n.hp).connect(n.lp).connect(n.drive).connect(n.dry).connect(n.out);
    n.hp.connect(n.meter);
    n.drive.connect(n.delay).connect(n.feedback).connect(n.delay);
    n.delay.connect(n.echo).connect(n.out);
    n.drive.connect(n.verb).connect(n.verbGain).connect(n.out);
    n.out.connect(ctx.destination);
    nodes = n;
    setInterval(tick, 50);
  }

  // Jeder Kanal bekommt beim ersten Einschalten sein eigenes Audio-Element.
  function attach(ch) {
    if (ch.audio) return;
    ch.audio = new Audio();
    ch.audio.crossOrigin = 'anonymous'; // sonst liefert der Browser der Audio-Bearbeitung nur Stille
    ch.audio.preload = 'none';
    ch.audio.addEventListener('error', () => retry(ch));
    ch.audio.addEventListener('ended', () => retry(ch));
    nodes.ctx.createMediaElementSource(ch.audio).connect(nodes.mix);
  }

  function start(ch) {
    attach(ch);
    ch.audio.src = STREAM(ch.mount);
    ch.audio.play().catch(() => retry(ch));
  }

  function stop(ch) {
    clearTimeout(ch.retryTimer);
    ch.retryTimer = null;
    if (!ch.audio) return;
    ch.audio.pause();
    ch.audio.removeAttribute('src');
    ch.audio.load();
  }

  function retry(ch) {
    if (!ch.on || ch.retryTimer) return;
    ch.retryTimer = setTimeout(() => {
      ch.retryTimer = null;
      if (ch.on) start(ch);
    }, 5000);
  }

  function applyParams() {
    if (!nodes) return;
    const t = nodes.ctx.currentTime;
    const funk = state.tone === 'funk';
    nodes.hp.frequency.setTargetAtTime(funk ? 400 : 60, t, 0.05);
    nodes.lp.frequency.setTargetAtTime(funk ? 3000 : 12000, t, 0.05);
    nodes.drive.curve = curve(funk ? 0.3 : 0);
    nodes.echo.gain.setTargetAtTime(state.echo * 0.8, t, 0.05);
    nodes.verbGain.gain.setTargetAtTime(state.reverb * 1.2, t, 0.05);
    nodes.out.gain.setTargetAtTime(anyOn() ? state.volume : 0, t, 0.05);
  }

  function musicGain() {
    return window.getSuperdoughAudioController?.()?.output?.destinationGain?.gain;
  }

  function snapshot() {
    return { ...state, on: anyOn(), active, channels: channels.map(({ mount, label, on }) => ({ mount, label, on })) };
  }

  function notify() {
    const snap = snapshot();
    listeners.forEach((f) => f(snap));
  }

  // Funkspruch erkennen, Musik absenken, Echo ans Songtempo anpassen.
  function tick() {
    const t = nodes.ctx.currentTime;
    const buf = new Float32Array(nodes.meter.fftSize);
    nodes.meter.getFloatTimeDomainData(buf);
    const rms = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length);
    const on = anyOn();
    if (on && rms > VOICE_LEVEL) lastVoice = t;
    const voice = on && lastVoice >= 0 && t - lastVoice < HOLD;
    if (voice !== active) {
      active = voice;
      notify();
    }
    const g = musicGain();
    if (g) g.setTargetAtTime(voice ? 1 - state.duck : 1, t, voice ? 0.05 : 0.4);
    const cps = window.document.getElementById('repl')?.editor?.repl?.scheduler?.cps || 0.5;
    nodes.delay.delayTime.setTargetAtTime(clamp(0.75 / (4 * cps), 0.05, 1.9), t, 0.1); // punktierte Achtel
  }

  function setChannel(ch, on) {
    if (ch.on === on) return;
    ch.on = on;
    if (on) start(ch);
    else stop(ch);
  }

  function addChannel(text, label) {
    const mount = parseMount(text);
    if (!mount) return null;
    let ch = channels.find((c) => c.mount === mount);
    if (!ch) {
      ch = { mount, label: label || mount, on: false };
      channels.push(ch);
      saveChannels();
    }
    return ch;
  }

  function removeChannel(mount) {
    const i = channels.findIndex((c) => c.mount === mount);
    if (i < 0) return;
    setChannel(channels[i], false);
    channels.splice(i, 1);
    saveChannels();
    applyParams();
    notify();
  }

  // Übernimmt Änderungen (von der Leiste oder von Claude); unbekannte Felder werden ignoriert.
  //   channels: {mount: true/false}  einzelne Kanäle schalten
  //   mount: "x"                     nur diesen Kanal hören (wird bei Bedarf angelegt)
  //   on: false                      alle aus; on: true schaltet den ersten Kanal ein, falls keiner läuft
  function set(patch = {}) {
    if ((patch.channels || patch.mount || patch.on) && !nodes) build();
    if (nodes) nodes.ctx.resume();
    if (patch.mount) {
      const ch = addChannel(patch.mount);
      if (ch) channels.forEach((c) => setChannel(c, c === ch));
    }
    if (patch.channels && typeof patch.channels === 'object') {
      for (const [mount, on] of Object.entries(patch.channels)) {
        const ch = channels.find((c) => c.mount === mount) || (on ? addChannel(mount) : null);
        if (ch) setChannel(ch, !!on);
      }
    }
    if (patch.on === false) channels.forEach((c) => setChannel(c, false));
    if (patch.on === true && !anyOn() && channels.length) setChannel(channels[0], true);
    if ('tone' in patch && ['funk', 'klar'].includes(patch.tone)) state.tone = patch.tone;
    for (const k of ['volume', 'echo', 'reverb', 'duck']) if (k in patch) state[k] = clamp(patch[k]);
    applyParams();
    notify();
    return snapshot();
  }

  return {
    set,
    parseMount,
    addChannel: (text, label) => {
      const ch = addChannel(text, label);
      notify();
      return ch;
    },
    removeChannel,
    get: snapshot,
    onChange: (f) => listeners.push(f),
  };
})();
