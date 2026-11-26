// Analyse der Sample-Bibliothek, damit Claude Dateien gezielt auswählen und schneiden kann.
// Pro Datei: Dauer, wo der Klang wirklich beginnt und endet, markante Einsätze, grobes Lautstärkeprofil,
// Helligkeit sowie Tempo und Tonart aus dem Dateinamen. Läuft einmal im Hintergrund, danach nur für neue Dateien.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, statSync, renameSync } from 'node:fs';

const RATE = 8000; // für Hüllkurve und Einsätze genügt eine niedrige Abtastrate
const FRAME = 400; // 50 ms
const MAX_SECONDS = 600; // sehr lange Aufnahmen nur in den ersten 10 Minuten analysieren

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn('nice', ['-n', '15', cmd, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let err = '';
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(err.slice(-300)))));
  });
}

async function duration(file) {
  const out = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number(String(out).trim()) || 0;
}

// Tempo und Tonart aus dem Namen: "Lev3_Toploop_120_C_03", "glug_jug_2_90bpm", "Bass_Am_128"
export function nameHints(name) {
  const base = name.replace(/\.[^.]+$/, '');
  const hints = {};
  const bpm = /(\d{2,3})\s*-?bpm/i.exec(base) || /(?:^|[_\s-])(\d{2,3})(?=[_\s-]|$)/.exec(base);
  if (bpm && +bpm[1] >= 60 && +bpm[1] <= 190) hints.bpm = +bpm[1];
  const key = /(?:^|[_\s-])([A-G](?:#|b|s)?)\s?(m|min|minor|maj|major|dur|moll)?(?=[_\s-]|$)/.exec(base);
  if (key) hints.key = key[1].replace(/s$/, '#') + (/^(m|min|minor|moll)$/i.test(key[2] || '') ? 'm' : '');
  const secs = /(\d+)\s?s(?=[_\s-]|$)/.exec(base);
  if (secs) hints.named_s = +secs[1];
  return hints;
}

export async function analyzeFile(file) {
  const dur = await duration(file);
  const pcm = await run('ffmpeg', ['-v', 'error', '-t', String(MAX_SECONDS), '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-']);
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  const frames = Math.floor(samples.length / FRAME);
  if (!frames) return { dur: +dur.toFixed(2) };
  const rms = new Float32Array(frames);
  let zc = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * FRAME; i < (f + 1) * FRAME; i++) {
      const v = samples[i] / 32768;
      sum += v * v;
      if (i && (samples[i] >= 0) !== (samples[i - 1] >= 0)) zc++;
    }
    rms[f] = Math.sqrt(sum / FRAME);
  }
  const db = (x) => 20 * Math.log10(x + 1e-9);
  const peak = Math.max(...rms);
  const peakDb = db(peak);
  // Klangbeginn und -ende: erster und letzter Frame höchstens 30 dB unter dem lautesten
  let first = 0;
  let last = frames - 1;
  while (first < frames && db(rms[first]) < peakDb - 30) first++;
  while (last > first && db(rms[last]) < peakDb - 30) last--;
  // Einsätze: Energiesprung gegenüber den vorigen 200 ms, mindestens 150 ms Abstand, die 8 stärksten
  const cands = [];
  for (let f = 4; f < frames; f++) {
    const before = (rms[f - 1] + rms[f - 2] + rms[f - 3] + rms[f - 4]) / 4;
    const rise = rms[f] - before;
    if (rise > peak * 0.15 && rms[f] >= rms[f - 1] && (f + 1 >= frames || rms[f] >= rms[f + 1])) cands.push({ f, rise });
  }
  cands.sort((a, b) => b.rise - a.rise);
  const picked = [];
  for (const c of cands) {
    if (picked.every((p) => Math.abs(p.f - c.f) >= 3)) picked.push(c);
    if (picked.length >= 8) break;
  }
  const t = (f) => +((f * FRAME) / RATE).toFixed(2);
  const onsets = picked.map((p) => t(p.f)).sort((a, b) => a - b);
  // Lautstärkeprofil in 12 Abschnitten, 0 (still) bis 9 (am lautesten)
  const segs = 12;
  let profile = '';
  for (let s = 0; s < segs; s++) {
    const a = Math.floor((s * frames) / segs);
    const b = Math.max(a + 1, Math.floor(((s + 1) * frames) / segs));
    let m = 0;
    for (let f = a; f < b; f++) m = Math.max(m, rms[f]);
    profile += Math.max(0, Math.min(9, Math.round(((db(m) - peakDb + 40) / 40) * 9)));
  }
  // Helligkeit grob über Nulldurchgänge (bei 8 kHz: viele = rauschig/hell, wenige = dunkel/tonal tief)
  const zcr = zc / samples.length;
  const bright = zcr > 0.25 ? 'hell/rauschig' : zcr > 0.1 ? 'mittel' : 'dunkel';
  // Charakter: viele Einsätze in kurzer Zeit = perkussiv, gleichmäßige Lautstärke = Fläche
  const active = rms.slice(first, last + 1);
  const mean = active.reduce((a, b) => a + b, 0) / active.length;
  const varc = Math.sqrt(active.reduce((a, b) => a + (b - mean) ** 2, 0) / active.length) / (mean + 1e-9);
  const len = t(last + 1) - t(first);
  const kind = len < 1.2 ? 'One-Shot' : varc < 0.35 ? 'Fläche/gleichmäßig' : onsets.length >= 6 && len < 30 ? 'rhythmisch' : 'wechselnd';
  return {
    dur: +dur.toFixed(2), start: t(first), end: Math.min(t(last + 1), +dur.toFixed(2)),
    onsets, profile, bright, kind, level_db: Math.round(peakDb),
    ...(dur > MAX_SECONDS ? { analysed_s: MAX_SECONDS } : {}),
  };
}

// Index laden, fehlende oder geänderte Dateien nacharbeiten, regelmäßig speichern.
export function createIndex({ indexFile, root, listFiles, log }) {
  let index = {};
  try { index = JSON.parse(readFileSync(indexFile, 'utf8')); } catch { /* neu anlegen */ }
  let running = false;
  const save = () => {
    writeFileSync(indexFile + '.tmp', JSON.stringify(index));
    renameSync(indexFile + '.tmp', indexFile);
  };

  async function update() {
    if (running) return;
    running = true;
    try {
      const files = listFiles();
      const wanted = new Set(files);
      let changed = 0;
      for (const rel of Object.keys(index)) if (!wanted.has(rel)) { delete index[rel]; changed++; }
      const todo = files.filter((rel) => {
        const st = statSync(`${root}/${rel}`);
        const e = index[rel];
        return !e || e.size !== st.size || e.mtime !== Math.floor(st.mtimeMs);
      });
      if (todo.length) log(`Sample-Analyse: ${todo.length} Dateien`);
      const t0 = Date.now();
      for (const [n, rel] of todo.entries()) {
        const full = `${root}/${rel}`;
        if (!existsSync(full)) continue;
        const st = statSync(full);
        try {
          index[rel] = { ...(await analyzeFile(full)), ...nameHints(rel.split('/').pop()), size: st.size, mtime: Math.floor(st.mtimeMs) };
        } catch (e) {
          index[rel] = { error: e.message.slice(0, 100), size: st.size, mtime: Math.floor(st.mtimeMs) };
        }
        changed++;
        if (n % 50 === 49) {
          save();
          log(`Sample-Analyse: ${n + 1}/${todo.length}`);
        }
      }
      if (changed) save();
      if (todo.length) log(`Sample-Analyse fertig (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    } finally {
      running = false;
    }
  }

  return { update, get: (rel) => index[rel], get all() { return index; }, get running() { return running; } };
}
