// Klang-Katalog: alle Klänge, die Strudel von Haus aus mitbringt (Drumcomputer, Synthesizer, Instrumente, Samples),
// zum Vorhören. Gespielt wird direkt über superdough, der Code im Editor bleibt unberührt; nur ein Klick auf den Namen
// fügt ein Beispiel ein. Quelle der Liste ist Strudels Klangregister (soundMap), Klänge der eigenen Bibliothek fehlen hier.
const Sounds = (() => {
  const $ = (id) => document.getElementById(id);
  const DRUM_PATH = 'tidal-drum-machines'; // woran man Drumcomputer-Bänke unter den Samples erkennt
  const MAX_ROWS = 300;
  const SYNTHS = { // nur Klänge, die ohne Zusatzangaben etwas Sinnvolles spielen
    sine: 'Sinus, ein reiner, runder Ton',
    triangle: 'Dreieck, weich und etwas hohl',
    square: 'Rechteck, hohl und kernig',
    sawtooth: 'Sägezahn, hell und kräftig (Bass, Lead)',
    supersaw: 'mehrere verstimmte Sägezähne, breiter Lead- und Flächenklang',
    pulse: 'Rechteck mit veränderlicher Pulsbreite',
    white: 'weißes Rauschen',
    pink: 'rosa Rauschen, wärmer als weißes',
    brown: 'braunes Rauschen, dumpfes Rumpeln',
    crackle: 'Knistern wie von Vinyl',
    sbd: 'synthetische Bassdrum',
    bytebeat: 'Bytebeat, Klang aus einer Rechenformel',
    z_sine: 'ZzFX-Sinus (kleiner Spielzeug-Synth)',
    z_sawtooth: 'ZzFX-Sägezahn',
    z_triangle: 'ZzFX-Dreieck',
    z_square: 'ZzFX-Rechteck',
    z_tan: 'ZzFX-Tangens, schneidend und verzerrt',
    z_noise: 'ZzFX-Rauschen',
  };
  const SINGLE = new Set(['white', 'pink', 'brown', 'crackle', 'sbd', 'bytebeat', 'z_noise']); // kein Tonhöhen-Lauf
  const BRANDS = { ajk: 'AJK', mfb: 'MFB', emu: 'E-mu', sequentialcircuits: 'Sequential Circuits', soundmaster: 'Soundmaster', xdrum: 'X-Drum' };
  const BRAND_RE = /^(roland|akai|alesis|boss|casio|doepfer|emu|korg|linn|moog|oberheim|sakata|sequentialcircuits|simmons|soundmaster|univox|visco|yamaha|ajk|mfb|xdrum|serge|rhodes)(.*)$/;
  const ARP = [0, 3, 7, 12]; // Lauf zum Vorhören: Grundton, kleine Terz, Quinte, Oktave
  const CATS = [['drums', 'Drumcomputer'], ['synths', 'Synthesizer'], ['inst', 'Instrumente (Piano, GM-Soundfonts …)'], ['samples', 'Samples (Percussion, Weltmusik, Dirt …)']];

  let cat = localStorage.getItem('sndCat') || 'drums';
  let catalog = null;
  let ready = null;
  const warmed = new Set();

  const nameOf = (m) => ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'][m % 12] + (Math.floor(m / 12) - 1);
  const first = (data) => {
    const s = data.samples;
    const a = Array.isArray(s) ? s[0] : s && Object.values(s)[0];
    return String(Array.isArray(a) ? a[0] : a || '');
  };
  const isOwn = (url) => { try { return new URL(url, location.href).origin === location.origin; } catch { return false; } };

  function prettyBank(id) {
    const m = BRAND_RE.exec(id);
    if (!m) return { label: id, code: id };
    const [, brand, rest] = m;
    const letters = (/^[a-z]*/.exec(rest) || [''])[0];
    const model = letters.length <= 3 ? rest.toUpperCase() : rest.charAt(0).toUpperCase() + rest.slice(1);
    const name = BRANDS[brand] || brand.charAt(0).toUpperCase() + brand.slice(1);
    return { label: model ? `${name} ${model}` : name, code: `${brand.charAt(0).toUpperCase() + brand.slice(1)}${model}` };
  }

  // Liest Strudels Klangregister und sortiert die Klänge in vier Gruppen.
  function scan() {
    const map = window.soundMap?.get?.() || {};
    const drums = {};
    const synths = [];
    const inst = [];
    const samples = [];
    for (const [key, { data }] of Object.entries(map)) {
      if (key.startsWith('_')) continue; // interne Einträge von Sample-Listen (_base)
      if (data.type === 'synth') {
        if (SYNTHS[key]) synths.push({ id: key, info: SYNTHS[key], single: SINGLE.has(key) });
      } else if (data.type === 'soundfont') {
        inst.push({ id: key, info: 'GM-Soundfont', name: key.replace(/^gm_/, '').replace(/_/g, ' ') });
      } else if (data.type === 'sample') {
        const url = first(data);
        if (isOwn(url)) continue; // Bibliothek vom Pi, nicht von Haus aus dabei
        if (url.includes(DRUM_PATH) && key.includes('_')) {
          const [bank, ...rest] = key.split('_');
          (drums[bank] ??= { id: bank, sounds: {} }).sounds[rest.join('_')] = url;
        } else if (!Array.isArray(data.samples)) {
          inst.push({ id: key, info: 'gesampeltes Instrument', name: key });
        } else {
          samples.push({ id: key, count: data.samples.length });
        }
      }
    }
    // Drumcomputer-Bänke gibt es unter mehreren Namen (rolandtr909 und tr909): den längsten behalten
    const seen = new Map();
    for (const d of Object.values(drums)) {
      const sig = Object.entries(d.sounds).sort().map(([k, u]) => `${k}=${u}`).join('|');
      const old = seen.get(sig);
      if (!old || d.id.length > old.id.length) seen.set(sig, d);
    }
    const banks = [...seen.values()].map((d) => ({ ...d, ...prettyBank(d.id), names: Object.keys(d.sounds).sort() }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const by = (a, b) => (a.name || a.id).localeCompare(b.name || b.id);
    return { drums: banks, synths, inst: inst.sort(by), samples: samples.sort(by) };
  }

  // ---- Abspielen ----
  function setStatus(text, error = false) {
    const el = $('snd-status');
    el.textContent = text;
    el.classList.toggle('error', error);
  }

  function audioReady() {
    ready ??= (async () => {
      const ctx = window.getAudioContext();
      if (ctx.state !== 'running') await ctx.resume();
      await window.initAudio?.();
    })();
    return ready;
  }

  // events: [{ at (s), dur (s), g (Pegel 0–1), value }]
  async function fire(events, label) {
    try {
      setStatus(`${label} …`);
      await audioReady();
      const ctx = window.getAudioContext();
      // Ein noch nicht geladener Klang würde beim ersten Anschlag zu spät kommen und ausfallen: erst stumm laden.
      const cold = new Map(events.map((e) => [JSON.stringify(e.value), e.value]).filter(([k]) => !warmed.has(k)));
      await Promise.all([...cold.values()].map((v) => window.superdough({ ...v, gain: 0 }, ctx.currentTime + 0.05, 0.02)));
      for (const k of cold.keys()) warmed.add(k);
      const vol = Number($('snd-vol').value);
      const t0 = ctx.currentTime + 0.1;
      await Promise.all(events.map((e) => window.superdough({ gain: vol * 0.8 * (e.g ?? 1), ...e.value }, t0 + e.at, e.dur)));
      setStatus(`▶ ${label}`);
    } catch (err) {
      setStatus(`${label}: ${err.message || err}`, true);
    }
  }

  const root = () => Number($('snd-root').value);
  const run = (s, extra, dur = 0.2) => ARP.map((iv, i) => ({ at: i * 0.22, dur, value: { s, note: root() + iv, release: 0.15, ...extra } }));

  function drumGroove(bank) {
    const has = (n) => bank.names.includes(n);
    const snare = ['sd', 'cp', 'rim'].find(has);
    const hat = ['hh', 'ch'].find(has);
    const ev = (name, step, g = 1) => ({ at: step * 0.25, dur: 1, g, value: { s: `${bank.id}_${name}` } });
    if (!has('bd') || !snare || !hat) { // Bank ohne Grundausstattung: alle Klänge nacheinander
      return bank.names.slice(0, 12).map((n, i) => ev(n, i * 1.2));
    }
    const out = [];
    for (let s = 0; s < 16; s++) {
      if (s % 4 === 0) out.push(ev('bd', s));
      if (s % 4 === 2) out.push(ev(snare, s, 0.9));
      out.push(ev(hat, s, s % 2 ? 0.35 : 0.55));
    }
    if (has('oh')) out.push(ev('oh', 7, 0.5), ev('oh', 15, 0.5));
    return out;
  }

  // ---- Oberfläche ----
  function btn(text, title, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  }
  function row(playBtn, code, name, info, insert) {
    const el = document.createElement('div');
    el.className = 'lib-row';
    const c = document.createElement('span');
    c.className = 'code';
    c.textContent = code;
    c.title = 'Tippen: Beispiel als neue Stimme ans Ende des Codes setzen (erst ▶ Übernehmen spielt sie)';
    c.addEventListener('click', () => window.appendVoice?.(insert()));
    const n = document.createElement('span');
    n.className = 'name';
    n.textContent = name;
    const i = document.createElement('span');
    i.className = 'kb';
    i.textContent = info;
    el.append(playBtn, c, n, i);
    return el;
  }

  function drumRow(bank) {
    const wrap = document.createElement('div');
    const pick = ['bd', 'sd', 'hh'].filter((n) => bank.names.includes(n));
    const snippet = () => `s("${(pick.length ? pick : bank.names.slice(0, 3)).join(' ')}").bank("${bank.code}")`;
    wrap.append(row(btn('▶', 'Kurzer Beat mit diesem Drumcomputer', () => fire(drumGroove(bank), bank.label)), bank.code, bank.label, `${bank.names.length} Klänge`, snippet));
    const chips = document.createElement('div');
    chips.className = 'snd-chips';
    for (const n of bank.names) chips.append(btn(n, `${n} einzeln anhören`, () => fire([{ at: 0, dur: 1, value: { s: `${bank.id}_${n}` } }], `${bank.label} ${n}`)));
    wrap.append(chips);
    return wrap;
  }

  function synthRow(s) {
    const events = () => (s.single ? [{ at: 0, dur: 0.7, value: { s: s.id, note: root(), release: 0.2 } }] : run(s.id));
    return row(btn('▶', 'Anhören', () => fire(events(), s.id)), s.id, s.info, '',
      () => (s.single ? `s("${s.id}")` : `note("${nameOf(root())} ${nameOf(root() + 3)} ${nameOf(root() + 7)}").s("${s.id}")`));
  }

  function instRow(s) {
    return row(btn('▶', 'Anhören (Lauf aus Grundton, Terz, Quinte, Oktave)', () => fire(run(s.id, { clip: 1 }, 0.3), s.name)), s.id, s.name, s.info,
      () => `note("${nameOf(root())} ${nameOf(root() + 3)} ${nameOf(root() + 7)}").s("${s.id}")`);
  }

  function sampleRow(s) {
    let n = 0; // nächste Variante
    let played = 0; // zuletzt gespielte Variante
    const info = document.createElement('span');
    const label = () => (s.count > 1 ? `${n + 1}/${s.count}` : '');
    const el = row(btn('▶', s.count > 1 ? 'Anhören; jeder Klick spielt die nächste Variante' : 'Anhören', () => {
      played = n;
      fire([{ at: 0, dur: 3, value: { s: s.id, n, clip: 1, release: 0.05 } }], `${s.id}${s.count > 1 ? ':' + n : ''}`);
      n = (n + 1) % s.count;
      info.textContent = label();
    }), s.id, '', '', () => `s("${s.id}${played ? ':' + played : ''}")`);
    info.className = 'kb';
    info.textContent = label();
    info.title = `${s.count} Variante${s.count === 1 ? '' : 'n'}: s("${s.id}:0") bis s("${s.id}:${s.count - 1}")`;
    el.querySelector('.kb').replaceWith(info);
    return el;
  }

  const BUILD = { drums: drumRow, synths: synthRow, inst: instRow, samples: sampleRow };

  function render() {
    if (!catalog) return;
    const filter = $('snd-filter').value.trim().toLowerCase();
    const rows = [];
    const groups = filter ? CATS.map(([k]) => k) : [cat];
    for (const k of groups) {
      for (const item of catalog[k]) {
        const hay = `${item.id} ${item.label || ''} ${item.name || ''} ${item.info || ''} ${(item.names || []).join(' ')}`.toLowerCase();
        if (filter && !hay.includes(filter)) continue;
        if (rows.length < MAX_ROWS) rows.push(BUILD[k](item));
      }
    }
    $('snd-list').replaceChildren(...rows);
    if (!rows.length) setStatus(filter ? 'nichts gefunden' : '');
  }

  function refresh() {
    catalog = scan();
    for (const opt of $('snd-cat').options) opt.textContent = `${CATS.find(([k]) => k === opt.value)[1]} (${catalog[opt.value].length})`;
    render();
  }

  function init() {
    for (const [k, t] of CATS) $('snd-cat').append(new Option(t, k));
    $('snd-cat').value = cat;
    for (let m = 36; m <= 72; m += 12) $('snd-root').append(new Option(nameOf(m), m));
    $('snd-root').value = localStorage.getItem('sndRoot') || 48;
    $('snd-vol').value = localStorage.getItem('sndVol') || 0.7;
    $('snd-cat').addEventListener('change', () => { cat = $('snd-cat').value; localStorage.setItem('sndCat', cat); $('snd-filter').value = ''; render(); });
    $('snd-filter').addEventListener('input', render);
    $('snd-root').addEventListener('change', () => localStorage.setItem('sndRoot', $('snd-root').value));
    $('snd-vol').addEventListener('change', () => localStorage.setItem('sndVol', $('snd-vol').value));
    // Erst beim Öffnen einlesen: Strudel hat dann seine Klänge angemeldet und die Bibliothek ist ebenfalls geladen
    $('sound-panel').addEventListener('toggle', () => { if ($('sound-panel').open) refresh(); });
  }

  return { init, refresh, scan };
})();
