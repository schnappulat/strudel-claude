#!/usr/bin/env node
// Strudel + Claude: Live-Coding per natürlicher Sprache.
// Liefert die Weboberfläche aus und leitet Anweisungen an `claude -p` (Abo-Login, keine Tools) weiter.
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync, createReadStream, statSync, readdirSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createIndex } from './analyze.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, 'public');
const STRUDEL = path.join(HERE, 'node_modules/@strudel/repl/dist');
const WORK = path.join(HERE, 'work'); // leeres Arbeitsverzeichnis für claude
const LIBRARY = path.join(HERE, 'library'); // Sample-Bibliothek auf dem Pi, jeder Ordner mit Audiodateien wird eine Klangbank
const INDEX_FILE = path.join(HERE, 'sample-index.json'); // Analyse der Bibliothek (Dauer, Klangbeginn, Einsätze …)
const PROMPTS = path.join(HERE, 'prompts'); // Stil-Prompts, die dauerhaft mitgeschickt werden können
const HTTP_PORT = Number(process.env.HTTP_PORT || 8090);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 8443);
const CLAUDE = process.env.CLAUDE_BIN || path.join(process.env.HOME, '.local/bin/claude');
const MODELS = ['sonnet', 'haiku', 'opus'];
const TIMEOUT_MS = 120_000;
// Quellcode für Nutzer (AGPL-3.0 §13): nur diese Dateien, keine Zertifikate, Logs oder Samples
const SOURCE_FILES = ['LICENSE', 'README.md', 'package.json', 'package-lock.json', 'server.mjs', 'analyze.mjs',
  'prompt.md', 'prompts', 'public', 'sc', 'strudel-claude.service', '.gitignore'];
const SYSTEM_PROMPT = readFileSync(path.join(HERE, 'prompt.md'), 'utf8');

mkdirSync(WORK, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.aif': 'audio/aiff', '.aiff': 'audio/aiff',
};
const AUDIO = /\.(wav|mp3|m4a|ogg|flac|aiff?)$/i;

const FILLER = new Set(['free', 'samples', 'sample', 'sounds', 'by', 'the', 'and', 'demo', 'vol', 'x', 'of', 'essentials', 'pack']);
// Klangbank-Name aus dem Ordnernamen: klein, ohne Umlaute und Sonderzeichen, nicht mit Ziffer beginnend.
function bankName(dir) {
  const clean = (t) => t.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const parts = dir.split('/').map(clean).filter(Boolean);
  let name = parts.at(-1) || 'bibliothek';
  if (/^\d/.test(name) && parts.length > 1) name = `${parts.at(-2).split('_')[0]}_${name}`;
  // Füllwörter weg, höchstens drei Wörter: "Leviathan 3 - Free Bass Sounds" -> leviathan_3_bass
  const words = name.split('_').filter((w) => !FILLER.has(w));
  return (words.length ? words : name.split('_')).slice(0, 3).join('_').slice(0, 24).replace(/_+$/, '');
}

// Bibliothek einlesen (kurz zwischengespeichert): [{name, dir, files: [{file, kb}]}]
let libCache = { at: 0, banks: [] };
function scanLibrary() {
  if (Date.now() - libCache.at < 30_000) return libCache.banks;
  const banks = [];
  const walk = (rel) => {
    let entries;
    try { entries = readdirSync(path.join(LIBRARY, rel), { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
    const files = entries.filter((e) => e.isFile() && AUDIO.test(e.name) && !e.name.startsWith('._'))
      .map((e) => ({ file: e.name, kb: Math.round(statSync(path.join(LIBRARY, rel, e.name)).size / 1024) }));
    if (files.length) banks.push({ name: bankName(rel || 'bibliothek'), dir: rel, files });
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.')) walk(rel ? `${rel}/${e.name}` : e.name);
  };
  walk('');
  const seen = new Map(); // doppelte Namen durchnummerieren
  for (const b of banks) {
    const n = (seen.get(b.name) || 0) + 1;
    seen.set(b.name, n);
    if (n > 1) b.name = `${b.name}_${n}`;
  }
  libCache = { at: Date.now(), banks };
  return banks;
}

function log(...args) {
  console.log(new Date().toLocaleTimeString('de-DE'), ...args);
}

const sampleIndex = createIndex({
  indexFile: INDEX_FILE, root: LIBRARY, log,
  listFiles: () => scanLibrary().flatMap((b) => b.files.map((f) => (b.dir ? `${b.dir}/${f.file}` : f.file))),
});
setTimeout(() => sampleIndex.update().catch((e) => log('Sample-Analyse abgebrochen:', e.message)), 5000);
setInterval(() => sampleIndex.update().catch(() => {}), 10 * 60_000); // neue Dateien in der Bibliothek

// Suche in der Bibliothek nach Wörtern aus der Anfrage; deutsche Begriffe werden um englische ergänzt.
const norm = (t) => String(t).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const STOP = new Set(('der die das den dem des und oder mit ein eine einen einem einer bau baue mach mache etwas bitte noch dazu aus von vom ' +
  'im in auf fuer zum zur als wie was wir ich du mir mal nur auch nicht sehr mehr weniger lass lasse nimm nimmt dann jetzt hier ' +
  'sample samples slot slots datei dateien bibliothek klang klaenge sound sounds spiel spiele fuege ein einbauen hinzu rein bitte the and').split(' '));
const SYN = {
  eule: ['owl', 'eule'], wal: ['whale'], wale: ['whale'], walgesang: ['whale'], vogel: ['bird'], voegel: ['bird'], moewe: ['moewe', 'gull'],
  glocke: ['bell', 'glocke'], glocken: ['bell', 'glocke'], kuh: ['cow', 'kuh'], kuhglocke: ['cowbell', 'dolomiten'], regen: ['rain'],
  wasser: ['water', 'wasser'], meer: ['ocean', 'sea', 'wave', 'ostsee'], wellen: ['wave'], stimme: ['vocal', 'voice', 'vox'],
  stimmen: ['vocal', 'voice', 'chant'], gesang: ['vocal', 'acapella', 'vox'], kick: ['kick', 'bd'], bassdrum: ['kick', 'bd'],
  klatschen: ['clap'], hihat: ['hat', 'hh'], becken: ['cymbal', 'crash', 'ride'], trommel: ['drum', 'perc'], schlagzeug: ['drum', 'break'],
  klavier: ['piano'], gitarre: ['guitar'], sirene: ['siren'], zug: ['train', 'express'], tempel: ['temple'], rede: ['speech', 'predigt'],
  sprache: ['speech', 'linguistics', 'vocal'], perkussion: ['perc', 'conga', 'bongo'], natur: ['nature', 'field', 'organic'],
  atmo: ['atmo', 'ambient', 'atmos', 'field'], atmosphaere: ['atmo', 'ambient'], wald: ['forest', 'wood'], nacht: ['night'],
  feuer: ['fire'], maschine: ['machine'], roboter: ['robot', 'vocoder'], schreie: ['shout', 'scream'], rufe: ['shout', 'chant'],
  knistern: ['crackle', 'vinyl'], platte: ['vinyl', 'crackle'], weltraum: ['space', 'nebula'], zaun: ['zaun'], bass: ['bass', 'leviathan'],
};
// Passende Wörter, wenn die Anfrage selbst nichts hergibt (z. B. im Autopilot)
const STYLE_WORDS = {
  ambient: ['field', 'atmo', 'ambient', 'nature', 'japan', 'wind', 'water', 'bell', 'nebulae', 'organic', 'chill', 'choir', 'predigt'],
  'dub-reggae': ['dub', 'siren', 'rim', 'conga', 'chant', 'vocal', 'shout', 'timbale', 'cowbell', 'crackle'],
  'minimal-techno-hawtin': ['techno', 'minimal', 'acid', '303', '808', '909', 'perc', 'clap', 'snare', 'vocal'],
  'acid-techno': ['acid', '303', 'techno', '909', 'industrial', 'machine', 'noise', 'printer', 'factory', 'vocal'],
};

function libraryFiles() {
  return scanLibrary().flatMap((b) => b.files.map((f, i) => ({ bank: b.name, i, file: f.file, kb: f.kb, rel: b.dir ? `${b.dir}/${f.file}` : f.file })));
}

function findSamples(text, style, limit = 12) {
  const words = norm(text).split(/[^a-z0-9#]+/).filter((w) => w.length >= 3 && !STOP.has(w));
  let terms = [...new Set(words.flatMap((w) => [w, ...(SYN[w] || [])]))];
  const files = libraryFiles();
  const score = (terms) => files.map((f) => {
    const hay = norm(f.rel);
    const toks = new Set(hay.split(/[^a-z0-9]+/).concat(f.bank.split('_'), [f.bank]));
    let s = 0;
    for (const t of terms) {
      if (toks.has(t)) s += 3;
      else if (t.length >= 4 && hay.includes(t)) s += 2;
    }
    return { ...f, s };
  }).filter((f) => f.s > 0);
  let hits = score(terms);
  let reason = 'passend zur Anfrage';
  if (!hits.length) {
    const styles = [].concat(style || []);
    terms = styles.flatMap((id) => STYLE_WORDS[id] || id.split('-'));
    hits = score(terms);
    reason = styles.length ? `passend zum Stil „${styles.join(' + ')}“ (Anfrage nannte nichts Bestimmtes)` : '';
    if (!hits.length) { hits = files.filter((f) => /[a-z]{4}/i.test(f.file.replace(/zoom/i, ''))).map((f) => ({ ...f, s: 1 })); reason = 'Zufallsauswahl'; }
  }
  // Höchste Treffer zuerst, gleichwertige zufällig mischen und höchstens 4 aus derselben Bank
  hits.forEach((h) => { h.r = Math.random(); });
  hits.sort((a, b) => b.s - a.s || a.r - b.r);
  const perBank = new Map();
  const out = [];
  for (const h of hits) {
    const n = perBank.get(h.bank) || 0;
    if (n >= 4) continue;
    perBank.set(h.bank, n + 1);
    out.push(h);
    if (out.length >= limit) break;
  }
  return { reason, files: out };
}

function describeSample(f, names) {
  const a = sampleIndex.get(f.rel) || {};
  const bits = [`${names[f.bank] || f.bank}:${f.i}`, `„${f.file.replace(AUDIO, '').slice(0, 60)}“`];
  if (a.dur != null) bits.push(`${a.dur} s`, `Klang ${a.start}–${a.end} s`, a.kind, a.bright);
  if (a.onsets?.length) bits.push(`Einsätze ${a.onsets.join(' ')}`);
  if (a.profile) bits.push(`Profil ${a.profile}`);
  if (a.bpm) bits.push(`${a.bpm} BPM`);
  if (a.key) bits.push(`Tonart ${a.key}`);
  if (a.analysed_s) bits.push(`nur erste ${a.analysed_s} s analysiert`);
  if (!a.dur && !a.error) bits.push(`${f.kb} kB, noch nicht analysiert`);
  return bits.filter(Boolean).join(' | ');
}

// Slot-Anweisung von Claude prüfen und in eine ladbare Datei übersetzen
function resolveSlots(slots, names) {
  if (!Array.isArray(slots)) return null;
  const byName = new Map();
  for (const b of scanLibrary()) byName.set(names[b.name] || b.name, b).set(b.name, b);
  const out = [];
  for (const s of slots.slice(0, 5)) {
    const slot = Number(s?.slot);
    if (!(slot >= 1 && slot <= 5)) continue;
    if (s.clear) { out.push({ slot, clear: true }); continue; }
    const m = /^(.+):(\d+)$/.exec(String(s.sample || ''));
    const b = m && byName.get(m[1]);
    const f = b?.files[Number(m[2])];
    if (!f) continue;
    const rel = b.dir ? `${b.dir}/${f.file}` : f.file;
    const dur = sampleIndex.get(rel)?.dur;
    const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
    const start = Math.max(0, num(s.start, 0));
    const end = Math.max(start + 0.01, num(s.end, dur ?? start + 30));
    out.push({ slot, sample: `${m[1]}:${m[2]}`, file: f.file, rel, kb: f.kb, start, end: dur ? Math.min(end, dur) : end,
      speed: Math.max(0.1, Math.min(num(s.speed, 1), 4)), reverse: !!s.reverse });
  }
  return out.length ? out : null;
}

function sendFile(res, root, rel) {
  const file = path.join(root, path.normalize('/' + rel));
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end('Nicht gefunden');
    return;
  }
  // Eigene CSS/JS-Dateien mit Änderungszeit versehen, damit Handy-Browser und Cloudflare nie alte Fassungen mischen
  if (file === path.join(PUBLIC, 'index.html')) {
    const html = readFileSync(file, 'utf8').replace(/(["'])\/([\w-]+\.(?:css|js))\1/g, (m, q, name) => {
      const f = path.join(PUBLIC, name);
      return existsSync(f) ? `${q}/${name}?v=${Math.floor(statSync(f).mtimeMs)}${q}` : m;
    });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html);
    return;
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const size = statSync(file).size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(res.req.headers.range || '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
    return createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
  createReadStream(file).pipe(res);
}

// Ausschnitt einer großen Datei als WAV, damit Slots nicht ganze Aufnahmen laden müssen (höchstens 60 s)
function sendClip(res, params) {
  const rel = params.get('file') || '';
  const file = path.join(LIBRARY, path.normalize('/' + rel));
  if (!file.startsWith(LIBRARY + '/') || !AUDIO.test(file) || !existsSync(file)) return res.writeHead(404).end('Nicht gefunden');
  const start = Math.max(0, Number(params.get('start')) || 0);
  const len = Math.min(60, Math.max(0.05, Number(params.get('len')) || 10));
  const child = spawn('ffmpeg', ['-v', 'error', '-ss', String(start), '-t', String(len), '-i', file, '-ac', '2', '-ar', '44100', '-f', 'wav', '-'],
    { stdio: ['ignore', 'pipe', 'ignore'] });
  res.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-cache' });
  child.stdout.pipe(res);
  res.on('close', () => child.kill());
}

function styleList() {
  if (!existsSync(PROMPTS)) return [];
  return readdirSync(PROMPTS).filter((f) => /^[a-z0-9-]+\.md$/.test(f)).sort()
    .map((f) => ({ id: f.slice(0, -3), title: f.slice(0, -3).replace(/-/g, ' ') }));
}

// Stil aus der Anfrage: alter Einzelname oder Mischung {id: Anteil}; Ergebnis nach Anteil sortiert, in Prozent
function styleMix(style) {
  const raw = typeof style === 'string' ? (style ? { [style]: 100 } : {}) : style && typeof style === 'object' ? style : {};
  const ids = new Set(styleList().map((s) => s.id));
  const mix = Object.entries(raw).map(([id, w]) => ({ id, w: Number(w) })).filter((m) => ids.has(m.id) && m.w > 0);
  const sum = mix.reduce((a, m) => a + m.w, 0);
  return mix.map((m) => ({ id: m.id, pct: Math.round((m.w / sum) * 100) })).sort((a, b) => b.pct - a.pct);
}

// Veränderungsgrad 1–5 für den Autopilot (und vage Anweisungen wie „weiter“)
const CHANGE = {
  1: 'kaum merklich: ein einziger Parameter um ein kleines Stück (Filter, Pegel, Echo-Feedback, Panorama); Struktur und Pattern bleiben identisch.',
  2: 'klein: genau eine kleine, hörbare Veränderung (Filter öffnen, Variation, Fill, eine Stimme leise dazu oder weg).',
  3: 'deutlich: zwei bis drei zusammenhängende Änderungen, z. B. ein neues Pattern für eine Stimme plus ein Effektwechsel, oder eine Stimme raus und eine neue rein.',
  4: 'groß: ein neuer Abschnitt; mehrere Stimmen ändern sich, neue Melodie oder Akkordfolge, Break oder Aufbau. Tempo und Tonart bleiben.',
  5: 'radikal: ein deutlich anderer Teil des Stücks; Arrangement umbauen, Instrumente tauschen, Breakdown oder Drop. Auch eine verwandte Tonart oder ±10 % Tempo sind erlaubt. Der Stil bleibt erkennbar.',
};

function styleText(id) {
  if (!styleList().some((s) => s.id === id)) return null;
  return readFileSync(path.join(PROMPTS, `${id}.md`), 'utf8');
}

// Stil-Text für den Prompt. Im Autopilot ohne Startgerüst, kleine Mischanteile nur mit dem Einleitungsabsatz.
function styleBody(id, { lean, minor }) {
  let text = styleText(id);
  if (lean) text = text.replace(/\n+Startgerüst[\s\S]*$/, '');
  if (lean && minor) text = text.split(/\n\s*\n/)[0];
  return text.trim();
}

// Liefert {system, user}: Feststehendes (Grundanleitung, Stile, Bankliste) als Systemprompt, damit Claude es bei
// aufeinanderfolgenden Aufrufen aus dem Cache lesen kann; Veränderliches (Code, Verlauf, Aufgabe) als Anfrage.
// lean = Autopilot (und dessen Fehlerkorrektur): kürzerer Prompt, weil er sehr oft läuft.
function buildPrompt({ message, code, error, mode, history, radio, midi, clock, samples, library, style, libAccess = 'chat', change, auto }) {
  const level = CHANGE[change] ? Number(change) : 2;
  const lean = mode === 'evolve' || !!auto;
  const sys = [SYSTEM_PROMPT];
  const parts = [];
  const mix = styleMix(style);
  if (mix.length === 1) {
    sys.push('# Dauerhafte Stil-Vorgaben des Menschen (gelten für jede Antwort, auch im Autopilot; ' +
      'das Startgerüst darin nur verwenden, wenn neu angefangen werden soll)\n' + styleBody(mix[0].id, { lean }));
  } else if (mix.length > 1) {
    sys.push('# Stil-Mischung des Menschen (gilt für jede Antwort, auch im Autopilot)\n' +
      `Mische diese Stile nach ihren Anteilen: ${mix.map((m) => `${m.id} ${m.pct} %`).join(', ')}.\n` +
      '- Der Stil mit dem größten Anteil gibt Tempo, Groove und Grundform vor; bei etwa gleichen Anteilen wähle einen Mittelweg (z. B. Tempo dazwischen).\n' +
      '- Die anderen Stile steuern Klangfarben, Instrumente, Effekte und typische Gesten bei, ungefähr im Verhältnis ihrer Anteile. Ein Stil mit kleinem Anteil ist eine Färbung, kein zweites Stück.\n' +
      '- Widersprechen sich Regeln (z. B. Puls gegen keinen Puls), entscheidet der größere Anteil. Regeln zu Rechenlast, Pegel und Orbits gelten immer alle.\n' +
      (lean ? '' : '- Startgerüst (nur bei Neuanfang): das des Hauptstils als Basis, mit Elementen der anderen gefärbt.\n') + '\n' +
      mix.map((m) => `## Stil „${m.id}“ (Anteil ${m.pct} %)\n${styleBody(m.id, { lean, minor: m.pct < 25 })}`).join('\n\n'));
  }
  const banks = scanLibrary();
  const libOn = banks.length && (libAccess === 'all' || (libAccess === 'chat' && !lean));
  const names = library && typeof library === 'object' ? library : {};
  if (libOn && !lean) {
    // Bankname aus dem Browser (kann bei Namensgleichheit mit Strudel-Klängen abweichen), Anzahl, erste Dateinamen
    sys.push('# Sample-Bibliothek auf dem Pi (Klangbank: Anzahl Dateien, Beispiele mit Index; lang = über 1 MB, eher Loop/Fläche)\n' +
      banks.map((b) => {
        const long = b.files.filter((f) => f.kb > 1024).length;
        const ex = b.files.slice(0, 4).map((f, i) => `${i}=${f.file.replace(AUDIO, '').slice(0, 40)}`).join(', ');
        return `${names[b.name] || b.name}: ${b.files.length}${long ? ` (${long} lang)` : ''}; ${ex}`;
      }).join('\n'));
  }
  if (history?.length) {
    const [count, len] = lean ? [4, 200] : [10, 500];
    parts.push('# Bisheriger Verlauf (älteste zuerst)\n' +
      history.slice(-count).map((h) => `${h.role === 'user' ? 'Mensch' : 'Du'}: ${String(h.text).slice(0, len)}`).join('\n'));
  }
  parts.push('# Aktueller Code im Editor (läuft gerade, vom Menschen evtl. selbst bearbeitet)\n```\n' + (code || '// leer') + '\n```');
  if (radio) {
    parts.push('# Funk-Plugin (LiveATC)\nZustand (channels = verfügbare Kanäle, on = läuft gerade): ' + JSON.stringify(radio));
  }
  const ccs = midi && typeof midi === 'object' ? Object.entries(midi).filter(([n, v]) => /^\d{1,3}$/.test(n) && Number.isFinite(v)).slice(0, 32) : [];
  if (ccs.length) {
    parts.push('# MIDI-Regler des Menschen (schon bewegt; Nummer = Wert 0–1)\n' + ccs.map(([n, v]) => `cc(${n}) = ${Number(v).toFixed(2)}`).join(', ') +
      '\nDer Mensch kann diese Regler nur nutzen, wenn du sie mit cc(Nummer) in den Code einbaust (siehe MIDI-Regler in den Regeln).');
  }
  if (clock?.mode === 'extern') {
    parts.push(`# MIDI-Clock: das Tempo kommt von einem externen Gerät${Number.isFinite(clock.bpm) ? ` (gerade ${clock.bpm} BPM)` : ''}\n` +
      'Strudel folgt diesem Tempo, ein setcpm im Code wird ignoriert. Ändere das Tempo nie (auch nicht im Autopilot) und sag dem Menschen, ' +
      'wenn er Tempo wünscht, dass er es am Gerät einstellen muss. Muster gehören ins 4/4-Raster ganzer Zyklen, damit sie zum Gerät passen.');
  } else if (clock?.mode === 'intern') {
    parts.push(`# MIDI-Clock: Strudel ist Master${Number.isFinite(clock.bpm) ? ` (gerade ${clock.bpm} BPM)` : ''}\n` +
      'Strudel sendet seinen Takt an ein Gerät, das dem Tempo folgt. Ändere das Tempo nur, wenn der Mensch es will, und dann nicht abrupt.');
  }
  parts.push('# Eigene Samples des Menschen\n' + (samples?.length ? JSON.stringify(samples)
    : 'Keine geladen. s("smp1") bis s("smp5") nur verwenden, wenn hier welche stehen.'));
  if (libOn && mode !== 'fix') {
    const found = findSamples(message || '', mix.map((m) => m.id), lean ? 6 : 12);
    if (found.files.length) {
      parts.push(`# Gefundene Dateien mit Analyse (${found.reason}; Bank:Index | Name | Dauer | hörbarer Klang von–bis | Art | Helligkeit | ` +
        'stärkste Einsätze in s | Lautstärkeprofil in 12 Abschnitten 0–9 | Tempo/Tonart aus dem Namen)' +
        (lean ? '\nIm Autopilot nur diese Dateien neu einsetzen; Bibliotheksbänke, die schon im Code stehen, dürfen bleiben.' : '') + '\n' +
        found.files.map((f) => '- ' + describeSample(f, names)).join('\n'));
    }
  } else if (!libOn && banks.length) {
    parts.push('# Sample-Bibliothek: für diese Anfrage AUSGESCHALTET\nVerwende keine Bibliotheksbänke und gib kein "slots"-Feld zurück. ' +
      'Bibliotheksbänke, die schon im Code stehen, dürfen bleiben.');
  }
  if (error) parts.push('# Letzter Auswertungsfehler\n' + String(error).slice(0, 1000));
  if (mode === 'fix') parts.push('# Aufgabe\nDein letzter Code hat den obigen Fehler erzeugt. Korrigiere ihn.');
  else if (mode === 'evolve') parts.push(`# Aufgabe (Autopilot)\nEntwickle das Stück weiter. Veränderungsgrad ${level} von 5, ${CHANGE[level]}\n` +
    'Der Veränderungsgrad bestimmt den Umfang und gilt vor den Autopilot-Regeln des Stils; der Stil bestimmt die Art der Veränderung.' +
    (message ? `\nRichtung, die der Mensch vorgegeben hat: ${message}` : ''));
  else parts.push('# Anweisung des Menschen\n' + message + `\n\n(Eingestellter Veränderungsgrad ${level} von 5: ${CHANGE[level]} ` +
    'Er gilt nur, wenn die Anweisung den Umfang offenlässt, z. B. „weiter“, „überrasch mich“ oder „mach was Neues“; konkrete Wünsche setzt du genau so um.)');
  return { system: sys.join('\n\n'), user: parts.join('\n\n') };
}

function parseReply(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(text.slice(start, end + 1));
      return {
        say: String(obj.say ?? ''),
        code: typeof obj.code === 'string' && obj.code.trim() ? obj.code : null,
        radio: obj.radio && typeof obj.radio === 'object' ? obj.radio : null,
        slots: Array.isArray(obj.slots) ? obj.slots : null,
      };
    } catch { /* unten als Text behandeln */ }
  }
  return { say: text.trim(), code: null, radio: null, slots: null };
}

// Der Pi soll nicht mehrere claude-Prozesse gleichzeitig starten.
let queue = Promise.resolve();

// Notbremse, falls die Seite über das Internet missbraucht wird oder ein Tab endlos Anfragen schickt.
const DAILY_LIMIT = Number(process.env.DAILY_LIMIT) || 500;
const usage = { day: '', count: 0 };
function countRequest() {
  const day = new Date().toISOString().slice(0, 10);
  if (usage.day !== day) Object.assign(usage, { day, count: 0 });
  if (usage.count >= DAILY_LIMIT) throw new Error(`Tageslimit von ${DAILY_LIMIT} Claude-Anfragen erreicht, morgen geht es weiter.`);
  usage.count++;
}
function usageInfo() {
  if (usage.day !== new Date().toISOString().slice(0, 10)) return { used: 0, limit: DAILY_LIMIT };
  return { used: usage.count, limit: DAILY_LIMIT };
}

// Rechenlast des Pi: CPU-Anteil aus /proc/stat (alle 2 s gemessen), Temperatur, Speicher, laufende Claude-Anfragen
let claudeRunning = 0;
const loadState = { cpu: null, temp: null, mem: null };
let lastCpu = null;
function readCpuTimes() {
  const f = readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  return { idle: f[3] + (f[4] || 0), total: f.reduce((a, b) => a + b, 0) };
}
function sampleLoad() {
  try {
    const now = readCpuTimes();
    if (lastCpu && now.total > lastCpu.total) loadState.cpu = Math.round(100 * (1 - (now.idle - lastCpu.idle) / (now.total - lastCpu.total)));
    lastCpu = now;
  } catch { /* kein /proc: keine CPU-Anzeige */ }
  try { loadState.temp = Math.round(Number(readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8')) / 100) / 10; } catch { loadState.temp = null; }
  loadState.mem = Math.round(100 * (1 - os.freemem() / os.totalmem()));
}
sampleLoad();
setInterval(sampleLoad, 2000).unref();

// Läuft der Browser auf dem Pi selbst? Über den Tunnel kommt auch alles von localhost, dort stehen aber Weiterleitungs-Köpfe.
function sameMachine(req) {
  if (req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip']) return false;
  const addr = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (addr === '127.0.0.1' || addr === '::1') return true;
  return Object.values(os.networkInterfaces()).flat().some((i) => i && i.address === addr);
}
function loadInfo(req) {
  return { ...loadState, load1: Math.round(os.loadavg()[0] * 100) / 100, cores: os.cpus().length, claude: claudeRunning, same: sameMachine(req) };
}

let lastTokens = null; // Token-Verbrauch der letzten Anfrage, fürs Log
function askClaude({ system, user }, model) {
  const run = () => new Promise((resolve, reject) => {
    const args = ['-p', '--model', model, '--effort', 'low', '--tools', '', '--setting-sources', '',
      '--strict-mcp-config', '--no-session-persistence', '--output-format', 'json', '--system-prompt', system];
    const child = spawn(CLAUDE, args, { cwd: WORK, stdio: ['pipe', 'pipe', 'pipe'] });
    claudeRunning++;
    let counted = true;
    const uncount = () => { if (counted) { counted = false; claudeRunning--; } };
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { uncount(); reject(e); });
    child.on('close', (codeNum) => {
      uncount();
      clearTimeout(timer);
      try {
        const res = JSON.parse(out);
        if (res.is_error) return reject(new Error(res.result || 'Fehler von claude'));
        const u = res.usage || {};
        lastTokens = { in: u.input_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, out: u.output_tokens || 0 };
        resolve(res.result || '');
      } catch {
        reject(new Error(`claude beendet mit Code ${codeNum}: ${(err || out).slice(0, 300)}`));
      }
    });
    child.stdin.end(user);
  });
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 200_000) throw new Error('Anfrage zu groß');
  }
  return JSON.parse(body || '{}');
}

// Quellcode als Zip, frisch aus den aktuellen Dateien gepackt
function sendSource(res) {
  const files = SOURCE_FILES.filter((f) => existsSync(path.join(HERE, f)));
  const zip = spawn('zip', ['-q', '-r', '-X', '-', ...files], { cwd: HERE, stdio: ['ignore', 'pipe', 'ignore'] });
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="strudel-claude-source.zip"', 'Cache-Control': 'no-store' });
  zip.stdout.pipe(res);
  zip.on('error', () => res.end());
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    const t0 = Date.now();
    try {
      const body = await readBody(req);
      const model = MODELS.includes(body.model) ? body.model : 'sonnet';
      if (body.mode !== 'fix' && body.mode !== 'evolve' && !String(body.message || '').trim()) throw new Error('Leere Anweisung');
      countRequest();
      log(`[${body.mode || 'chat'}/${model}${styleMix(body.style).map((m) => `/${m.id}${m.pct < 100 ? ' ' + m.pct + '%' : ''}`).join('')}${body.mode === 'evolve' ? ' V' + (body.change || 2) : ''}]`, String(body.message || body.error || '').slice(0, 120));
      const reply = parseReply(await askClaude(buildPrompt(body), model));
      const lean = body.mode === 'evolve' || !!body.auto;
      const libOn = body.libAccess === 'all' || (body.libAccess !== 'off' && !lean);
      reply.slots = libOn ? resolveSlots(reply.slots, body.library || {}) : null;
      const tk = lastTokens ? ` [Tokens ${lastTokens.in} neu + ${lastTokens.cacheRead} Cache + ${lastTokens.cacheWrite} Cache-Schreiben, ${lastTokens.out} aus]` : '';
      log(`  -> ${((Date.now() - t0) / 1000).toFixed(1)} s${tk}, Code ${reply.code ? 'neu' : 'unverändert'}${reply.radio ? ', Funk ' + JSON.stringify(reply.radio) : ''}${reply.slots ? ', Slots ' + reply.slots.map((x) => `${x.slot}=${x.sample || 'leer'}`).join(' ') : ''}: ${reply.say.slice(0, 120)}`);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ...reply, ms: Date.now() - t0, usage: usageInfo() }));
    } catch (e) {
      log('  Fehler:', e.message);
      res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.message, usage: usageInfo() }));
    }
    return;
  }
  if (req.method !== 'GET') return res.writeHead(405).end();
  if (url.pathname === '/api/usage') {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(usageInfo()));
  }
  if (url.pathname === '/api/load') {
    return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(loadInfo(req)));
  }
  if (url.pathname === '/api/library') {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(scanLibrary()));
  }
  if (url.pathname === '/api/clip') return sendClip(res, url.searchParams);
  if (url.pathname.startsWith('/library/')) return sendFile(res, LIBRARY, decodeURIComponent(url.pathname.slice('/library/'.length)));
  if (url.pathname === '/api/styles') {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(styleList()));
  }
  if (url.pathname === '/source.zip') return sendSource(res);
  if (url.pathname.startsWith('/strudel/')) return sendFile(res, STRUDEL, url.pathname.slice('/strudel/'.length));
  return sendFile(res, PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
}

http.createServer(handler).listen(HTTP_PORT, () => log(`HTTP  http://localhost:${HTTP_PORT}/`));
const key = path.join(HERE, 'cert/key.pem');
const cert = path.join(HERE, 'cert/cert.pem');
if (existsSync(key) && existsSync(cert)) {
  https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, handler)
    .listen(HTTPS_PORT, () => log(`HTTPS https://<Pi-IP>:${HTTPS_PORT}/ (für andere Geräte im Netz)`));
}
