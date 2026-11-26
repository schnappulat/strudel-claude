// Sample-Bibliothek auf dem Pi: jeder Ordner mit Audiodateien wird eine Strudel-Klangbank, s("bank:n").
// Dateien werden erst beim ersten Abspielen geladen. Einzelne Dateien lassen sich zusätzlich in einen
// Sample-Slot (smp1 … smp5) übernehmen, um Ausschnitt, Tempo und Richtung einzustellen.
const Library = (() => {
  let banks = [];
  const names = {}; // Bankname vom Server -> im Browser angemeldeter Name

  const url = (bank, file) => '/library/' + [...bank.dir.split('/').filter(Boolean), file.file].map(encodeURIComponent).join('/');

  // Nach Strudels Grundklängen aufrufen, damit Namensgleichheiten erkannt werden.
  async function init() {
    banks = await (await fetch('/api/library')).json();
    const map = {};
    for (const b of banks) {
      b.sound = window.getSound(b.name) ? `${b.name}_lib` : b.name; // nie einen Strudel-Klang überdecken
      names[b.name] = b.sound;
      map[b.sound] = b.files.map((f) => url(b, f));
    }
    if (banks.length) await window.samples(map);
    return banks;
  }

  return { init, url, names, get banks() { return banks; } };
})();
