// Rechenlast-Anzeige in der Kopfzeile.
//   🖥  der Rechner, auf dem diese Oberfläche läuft. Ein Browser darf die CPU-Auslastung nicht direkt lesen, deshalb drei Näherungen:
//       CPU-Druck des Systems (Compute Pressure API; Chrome/Edge am PC), Verzögerung der Oberfläche (wie spät Zeitgeber feuern)
//       und Aussetzer der Tonausgabe (AudioContext.playbackStats; Chrome/Edge), das eigentliche Warnzeichen für Überlastung.
//   🍓  der Raspberry Pi: CPU, Temperatur, Speicher und laufende Claude-Anfragen vom Server (/api/load).
//       Wird die Oberfläche auf dem Pi selbst geöffnet, ist es derselbe Rechner: dann gibt es nur eine Anzeige.
const Load = (() => {
  const $ = (id) => document.getElementById(id);
  const WARN = 'warn';
  const FULL = 'full';
  const PRESSURE = { nominal: 'ruhig', fair: 'mäßig', serious: 'hoch', critical: 'kritisch' };
  let server = null;
  let pressure = null;
  const under = []; // { t, ev, dur }: Zähler der Tonaussetzer, einmal pro Sekunde
  const lags = []; // größte Verspätung eines 500-ms-Zeitgebers, letzte 6 Messungen

  // Verzögerung der Oberfläche
  let lastTick = performance.now();
  setInterval(() => {
    const now = performance.now();
    lags.push(Math.max(0, now - lastTick - 500));
    if (lags.length > 6) lags.shift();
    lastTick = now;
  }, 500);

  // Zeitgeber werden in verdeckten Reitern gedrosselt: nach dem Zurückkehren nicht als Überlastung zählen
  document.addEventListener('visibilitychange', () => { lags.length = 0; lastTick = performance.now(); });

  // CPU-Druck des Systems (nur wo der Browser ihn anbietet)
  try {
    if ('PressureObserver' in window) {
      const po = new PressureObserver((records) => { pressure = records[records.length - 1].state; render(); });
      po.observe('cpu', { sampleInterval: 1000 }).catch(() => {});
    }
  } catch { /* nicht erlaubt oder nicht vorhanden */ }

  // Aussetzer der Tonausgabe: sobald Strudel einen AudioContext hat
  function watchAudio() {
    if (!window.getSuperdoughAudioController?.()?.output) return;
    const ps = window.getAudioContext?.().playbackStats;
    if (!ps) return;
    const now = Date.now();
    under.push({ t: now, ev: ps.underrunEvents, dur: ps.underrunDuration });
    while (under.length > 1 && now - under[0].t > 60000) under.shift();
  }

  async function poll() {
    if (document.hidden) return;
    try {
      const res = await fetch('/api/load', { cache: 'no-store' });
      server = res.ok ? await res.json() : null;
    } catch {
      server = null;
    }
    render();
  }

  function level(pill, lv, text, title) {
    pill.textContent = text;
    pill.title = title;
    pill.classList.toggle(WARN, lv === WARN);
    pill.classList.toggle(FULL, lv === FULL);
  }

  function render() {
    const lag = Math.max(0, ...lags);
    const same = !!server?.same;

    // Rechner mit der Oberfläche
    let lv = '';
    const bump = (cond, to) => { if (cond && lv !== FULL) lv = to; };
    const text = [];
    const tip = [];
    let recent = 0;
    if (under.length > 1) {
      const first = under[0];
      const last = under[under.length - 1];
      recent = last.ev - first.ev;
      const secs = (last.dur - first.dur).toFixed(2);
      tip.push(recent ? `Tonaussetzer in der letzten Minute: ${recent} (zusammen ${secs} s). Der Rechner kommt mit der Klangberechnung nicht hinterher, dann helfen weniger Hall und weniger Stimmen.`
        : 'Keine Tonaussetzer in der letzten Minute.');
      text.push(recent ? `${recent} Aussetzer` : '');
      bump(recent >= 1, WARN);
      bump(recent >= 5, FULL);
    }
    if (pressure) {
      text.unshift(PRESSURE[pressure] || pressure);
      tip.push(`CPU-Druck des Rechners: ${PRESSURE[pressure] || pressure}.`);
      bump(pressure === 'serious', WARN);
      bump(pressure === 'critical', FULL);
    }
    if (same && server?.cpu != null) {
      text.push(`CPU ${server.cpu} %`);
      tip.push(`Die Oberfläche läuft auf dem Pi selbst: CPU ${server.cpu} %, Temperatur ${server.temp ?? '?'} °C, Speicher ${server.mem} %.`);
      bump(server.cpu >= 70, WARN);
      bump(server.cpu >= 90, FULL);
    }
    tip.push(`Verzögerung der Oberfläche: ${Math.round(lag)} ms.`);
    bump(lag > 100, WARN);
    bump(lag > 300, FULL);
    if (!pressure && lag > 100) text.unshift(`${Math.round(lag)} ms`);
    if (!pressure) tip.push('Dieser Browser verrät nur die Verzögerung der Oberfläche (Chrome oder Edge am PC zeigen auch den CPU-Druck).');
    const shown = text.filter(Boolean);
    level($('load-client'), lv, `🖥 ${shown.length ? shown.join(' · ') : 'ok'}`, `Dieser Rechner (mit der Oberfläche)\n${tip.join('\n')}`);

    // Raspberry Pi
    const pi = $('load-pi');
    pi.hidden = !server || same || server.cpu == null;
    if (!pi.hidden) {
      let pl = '';
      if (server.cpu >= 70 || (server.temp ?? 0) >= 70) pl = WARN;
      if (server.cpu >= 90 || (server.temp ?? 0) >= 80) pl = FULL;
      const busy = server.claude > 0 ? ` · Claude ×${server.claude}` : '';
      level(pi, pl, `🍓 ${server.cpu} %${busy}`,
        `Raspberry Pi (Server)\nCPU ${server.cpu} % (Last ${server.load1} bei ${server.cores} Kernen)\nTemperatur ${server.temp ?? '?'} °C · Speicher ${server.mem} %\n` +
        `${server.claude} Claude-Anfrage${server.claude === 1 ? '' : 'n'} in Arbeit. Der Pi liefert nur Oberfläche, Samples und die Verbindung zu Claude; der Klang entsteht im Browser.`);
    }
  }

  setInterval(poll, 3000);
  setInterval(() => { watchAudio(); render(); }, 1000);
  poll();

  return { render };
})();
