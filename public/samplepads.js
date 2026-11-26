// Eigene Samples: bis zu 5 Audiodateien vom Gerät laden, das die Oberfläche anzeigt. Sie heißen im Code
// s("smp1") … s("smp5"). Start, Ende und Geschwindigkeit aus der Leiste gelten als Grundeinstellung; begin/end
// im Code beziehen sich auf den eingestellten Ausschnitt (so funktionieren auch chop/striate), speed im Code
// multipliziert sich mit der eingestellten Geschwindigkeit. Dateien und Einstellungen liegen in IndexedDB.
const SamplePads = (() => {
  const SLOTS = 5;
  const MAX_BYTES = 30 * 1024 * 1024;
  const pads = Array.from({ length: SLOTS }, (_, i) => ({ name: `smp${i + 1}`, file: null }));
  const listeners = [];
  let dbPromise = null;

  function db() {
    dbPromise ||= new Promise((resolve, reject) => {
      const req = indexedDB.open('strudel-claude', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('samples');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function store(slot, value) {
    const tx = (await db()).transaction('samples', 'readwrite');
    if (value) tx.objectStore('samples').put(value, slot);
    else tx.objectStore('samples').delete(slot);
  }

  async function storedAll() {
    const tx = (await db()).transaction('samples', 'readonly');
    const os = tx.objectStore('samples');
    return Promise.all(pads.map((_, i) => new Promise((res) => {
      const req = os.get(i);
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    })));
  }

  function persist(i) {
    const p = pads[i];
    store(i, p.file ? { fileName: p.fileName, by: p.by, blob: p.blob, start: p.start, end: p.end, speed: p.speed, reverse: p.reverse } : null);
  }

  function notify() {
    listeners.forEach((f) => f(pads));
  }

  // Meldet den Slot bei Strudel an und hängt die Grundeinstellungen vor jeden Ton.
  async function register(i) {
    const p = pads[i];
    if (p.url) URL.revokeObjectURL(p.url);
    p.url = URL.createObjectURL(p.blob);
    await window.samples({ [p.name]: [p.url] });
    const sound = window.getSound(p.name);
    window.registerSound(p.name, (t, value, onended) => {
      const s = p.start / p.duration;
      const e = p.end / p.duration;
      let begin = s + (value.begin ?? 0) * (e - s);
      let end = s + (value.end ?? 1) * (e - s);
      const speed = (value.speed ?? 1) * p.speed * (p.reverse ? -1 : 1);
      if (speed < 0) [begin, end] = [1 - end, 1 - begin]; // Strudel dreht den Puffer um, also Fenster spiegeln
      return sound.onTrigger(t, { ...value, begin, end, speed }, onended);
    }, sound.data);
  }

  async function load(i, blob, fileName, settings = {}) {
    if (blob.size > MAX_BYTES) throw new Error(`Datei zu groß (${(blob.size / 1048576).toFixed(1)} MB, höchstens 30 MB)`);
    const buffer = await window.getAudioContext().decodeAudioData(await blob.arrayBuffer());
    const p = pads[i];
    Object.assign(p, {
      file: true,
      blob,
      fileName,
      buffer,
      duration: buffer.duration,
      start: Math.min(settings.start ?? 0, buffer.duration),
      end: Math.min(settings.end ?? buffer.duration, buffer.duration),
      speed: settings.speed ?? 1,
      reverse: settings.reverse ?? false,
      by: settings.by ?? 'mensch',
    });
    await register(i);
    notify();
  }

  // Ausgewählte Datei in einen Slot laden (aus der Leiste).
  async function loadFile(i, file) {
    await load(i, file, file.name);
    persist(i);
  }

  // Datei aus der Bibliothek auf dem Pi in einen Slot laden.
  async function loadUrl(i, url, fileName, settings = {}) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await load(i, await res.blob(), fileName, settings);
    persist(i);
  }

  function update(i, patch) {
    const p = pads[i];
    if (!p.file) return;
    if ('start' in patch) p.start = Math.max(0, Math.min(Number(patch.start), p.duration));
    if ('end' in patch) p.end = Math.max(0, Math.min(Number(patch.end), p.duration));
    if (p.end - p.start < 0.01) {
      if ('start' in patch) p.start = Math.max(0, p.end - 0.01);
      else p.end = Math.min(p.duration, p.start + 0.01);
    }
    if ('speed' in patch) p.speed = Math.max(0.1, Math.min(Number(patch.speed), 4));
    if ('reverse' in patch) p.reverse = !!patch.reverse;
    persist(i);
    notify();
  }

  function clear(i) {
    const p = pads[i];
    if (p.url) URL.revokeObjectURL(p.url);
    pads[i] = { name: p.name, file: null };
    persist(i);
    notify();
  }

  // Vorhören ohne Strudel: Ausschnitt mit Geschwindigkeit und Richtung direkt abspielen.
  let previewNode = null;
  function preview(i) {
    const p = pads[i];
    if (!p.file) return;
    previewNode?.stop();
    const ctx = window.getAudioContext();
    ctx.resume();
    let buffer = p.buffer;
    let offset = p.start;
    if (p.reverse) {
      buffer = new AudioBuffer({ length: p.buffer.length, numberOfChannels: p.buffer.numberOfChannels, sampleRate: p.buffer.sampleRate });
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) buffer.getChannelData(ch).set(p.buffer.getChannelData(ch).slice().reverse());
      offset = p.duration - p.end;
    }
    previewNode = new AudioBufferSourceNode(ctx, { buffer, playbackRate: p.speed });
    previewNode.connect(ctx.destination);
    previewNode.start(0, offset, p.end - p.start);
  }

  // Gespeicherte Samples nach dem Laden der Klänge wiederherstellen.
  async function restore() {
    const saved = await storedAll();
    for (const [i, s] of saved.entries()) {
      if (!s) continue;
      try {
        await load(i, s.blob, s.fileName, s);
      } catch (e) {
        console.warn(`Sample ${i + 1} nicht wiederhergestellt`, e);
      }
    }
  }

  // Kurzbeschreibung für Claude
  function describe() {
    return pads.filter((p) => p.file).map((p) => ({
      name: p.name, datei: p.fileName, dauer_s: +p.duration.toFixed(2),
      start_s: +p.start.toFixed(2), ende_s: +p.end.toFixed(2), speed: p.speed, rueckwaerts: p.reverse, von: p.by || 'mensch',
    }));
  }

  return { pads, loadFile, loadUrl, update, clear, preview, restore, describe, onChange: (f) => listeners.push(f) };
})();
