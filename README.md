# Strudel + Claude

Live-Coding von Musik per natürlicher Sprache. Man schreibt in normalen Worten, was man hören möchte
(„ruhiger Dub-Beat“, „Bass tiefer“, „mehr Hall“), Claude schreibt daraus Code für
[Strudel](https://strudel.cc), und die Musik ändert sich im Browser sofort.

Die App läuft auf einem Raspberry Pi. Der Klang entsteht vollständig im Browser der jeweiligen Person;
der Pi liefert nur die Oberfläche, die Sample-Bibliothek und die Verbindung zu Claude.

## Lizenz

Dieses Projekt nutzt Strudel (`@strudel/*`), das unter der GNU Affero General Public License 3.0 oder
später steht. Das Projekt selbst steht deshalb ebenfalls unter der **AGPL-3.0-or-later**, siehe `LICENSE`.

- Den Quellcode dieser App bietet der laufende Server allen Nutzern unter `/source.zip` an
  (Link in den Einstellungen und in der Anleitung). Das erfüllt §13 der AGPL.
- Der Quellcode von Strudel selbst: <https://codeberg.org/uzu/strudel>; die genauen Versionen
  stehen in `package-lock.json`. Strudel wird unverändert verwendet.
- Musik, die mit der App erzeugt wird, ist kein Programmcode und fällt nicht unter die Lizenz.
- Nicht im Quellcode-Paket enthalten: TLS-Zertifikate (`cert/`), Logs, die Sample-Bibliothek
  (`library/`) und deren Analyse (`sample-index.json`). Sie gehören nicht zum Programm.

## Aufbau

```
Browser (Strudel-REPL, Web Audio)                    Raspberry Pi
┌───────────────────────────────┐   /api/chat    ┌──────────────────────────────┐
│ app.js       Chat, Autopilot, │ ─────────────► │ server.mjs                   │
│              Einstellungen    │ ◄───────────── │  ├ baut Prompt (prompt.md,   │
│ radio.js     Funk (LiveATC)   │   JSON: code,  │  │  Stile, Samples)          │
│ samplepads.js Slots smp1–5    │   say, radio,  │  ├ claude -p (Abo, ohne Tools)│
│ library.js   Sample-Bibliothek│   slots        │  └ liefert Dateien aus        │
│ sounds.js    Klang-Katalog    │                │  ├ /api/load: Last des Pi    │
│ midi.js      MIDI-Regler cc() │                │                              │
│ load.js      Rechenlast       │                │                              │
└───────────────────────────────┘                │ analyze.mjs  Sample-Analyse   │
        ▲  /library/…, /api/clip                 └──────────────────────────────┘
        └──────────── Audiodateien ◄──────────── library/ (Ordner = Klangbank)
```

### Ablauf einer Anfrage

1. `app.js` schickt Anweisung, aktuellen Code, letzte Fehlermeldung, Verlauf, Stilmischung,
   Veränderungsgrad, Funk-Zustand und Slot-Belegung an `POST /api/chat`.
2. `server.mjs` baut daraus zwei Teile:
   - **System-Prompt** (bleibt gleich und wird von Claude zwischengespeichert): `prompt.md`,
     die gewählten Stil-Prompts aus `prompts/`, ggf. die Liste der Klangbänke.
   - **Nutzer-Teil** (ändert sich): Anweisung, Code, Verlauf, passende Samples aus der Bibliothek.
3. Der Server startet `claude -p --output-format json --system-prompt …` und gibt den Prompt über
   stdin; Claude antwortet mit einem JSON-Objekt (`say`, `code`, optional `radio`, `slots`).
4. `parseReply` prüft die Antwort, `resolveSlots` prüft gewünschte Samples gegen die Bibliothek.
5. Der Browser wertet den Code aus. Schlägt die Auswertung fehl, fragt `app.js` automatisch
   mit `mode: "fix"` und der Fehlermeldung nach.

### Autopilot

Im Autopilot schickt der Browser in festem Abstand `mode: "evolve"`. Diese Anfragen nutzen einen
schlanken Prompt (ohne Startgerüste, Nebenstile nur mit erstem Absatz, ohne Bankliste, kürzerer
Verlauf) und standardmäßig das Modell Haiku, um das Kontingent zu schonen. Der Regler
„Veränderung“ (1–5) legt fest, wie stark jeder Schritt das Stück umbaut. Nach 30 Minuten ohne
Eingabe schaltet sich der Autopilot ab.

### Sample-Bibliothek und Analyse

- Jeder Ordner unter `library/` mit Audiodateien wird eine Strudel-Klangbank (`s("bank:3")`).
- `analyze.mjs` untersucht jede Datei einmal mit ffmpeg: Dauer, wo der Klang beginnt und endet
  (30 dB unter dem Maximum), markante Einsätze, Lautstärkeprofil in 12 Abschnitten, Helligkeit,
  Charakter (One-Shot, Fläche, rhythmisch, wechselnd) sowie Tempo und Tonart aus dem Dateinamen.
  Das Ergebnis liegt in `sample-index.json` und wird alle 10 Minuten für neue Dateien ergänzt.
- `findSamples` sucht zu einer Anweisung passende Dateien (deutsch-englische Synonyme, Stilwörter)
  und gibt Claude deren Analyse mit, damit es gezielt Ausschnitte wählen kann.
- Claude kann Dateien über `slots` in die Slots smp1–smp5 laden und dabei Start, Ende, Tempo und
  Richtung festlegen. Dateien über 20 MB holt der Browser als Ausschnitt über `/api/clip`.
- Ob Claude die Bibliothek nutzen darf, regelt die Einstellung „Samples“ (aus / nur Chat / Chat
  und Autopilot).

## MIDI-Regler, Klang-Katalog und Rechenlast

### MIDI-Regler (`public/midi.js`)

Drehregler und Fader eines MIDI-Controllers (Control Change) lassen sich im Strudel-Code verwenden. Web-MIDI läuft im
Browser der jeweiligen Person: Der Controller hängt am Gerät mit der Oberfläche, nicht am Pi. Es braucht Chrome, Edge oder
Opera und eine sichere Verbindung (https oder localhost); Safari und Firefox ohne Zusatz gehen nicht.

- Im Panel „🎚 MIDI“ aktiviert man MIDI, wählt ein Gerät oder alle, und bewegte Regler erscheinen mit Live-Anzeige.
  Ein Tipp auf `CC 21` fügt `cc(21)` an der Cursorstelle ein.
- `cc(21)` ist ein Strudel-Signal von 0 bis 1: `.lpf(cc(21).range(200, 4000))`. `cc(21, 2)` fragt nur Kanal 2.
  `ccexp(21, 200, 8000)` bildet exponentiell ab (gleichmäßiger für Grenzfrequenzen).
- Der Wert wird bei jedem Notenbeginn abgefragt, nicht fortlaufend. Ein Regler, der noch nie bewegt wurde, steht auf 0,5.
- Claude kennt die bewegten Regler (`midi` im Chat-Request) und baut sie auf Zuruf ein („Regler 21 auf den Filter“);
  die Regeln dazu stehen in `prompt.md`, Abschnitt „MIDI-Regler“.
- Nicht enthalten: Noten und Reglerausgabe. Meldungen, die weder Control Change noch Clock sind, werden ignoriert.

### MIDI-Clock (`public/midiclock.js`)

Der **Takt-Master** ist jederzeit wählbar, auch während die Musik läuft (Auswahl im MIDI-Panel, wird im Browser gemerkt):

| Master | Verhalten |
|---|---|
| kein Takt | nichts wird gesendet oder ausgewertet |
| Strudel (sendet Takt) | 24 Impulse je Viertel, dazu Start und Stopp, an einen wählbaren Ausgang. Die Impulse werden 0,2 s im Voraus mit Zeitstempel gesendet und aus der Zyklusposition des Schedulers berechnet; der Zeitgeber läuft in einem Worker und wird in verdeckten Reitern nicht gedrosselt. Start geht auf den nächsten Taktanfang (ein verspäteter Start ließe das Gerät dauerhaft versetzt laufen). Tempowechsel per `setcpm` gehen mit. Stopp, Master-Wechsel und Ausgangswechsel senden Stopp. |
| Gerät (Strudel folgt) | Tempo aus dem Mittel der letzten 48 Impulse; die Taktlage rastet über eine kleine Tempokorrektur (höchstens ±8 %) ein. Start vom Gerät startet das Stück bei Zyklus 0 neu, Stopp stoppt, Weiter startet ohne Rücksetzen. `setcpm` im Code wird solange ignoriert (der Scheduler wird dafür eingehängt) und gilt nach dem Master-Wechsel wieder. |

- Robustheit beim Folgen: Stopp zählt nur als Wechsel von Lauf zu Stopp (Geräte, die im Stillstand wiederholt Stopp senden, würgen Play nicht ab); unplausible Tempi (außerhalb 30–300 BPM, etwa durch gebündelte oder fehlende Zeitstempel) werden verworfen, dann zählt die Ankunftszeit; nach einer Taktpause von über 0,3 s beginnt die Tempomessung neu; ein Fehler beim Senden stört die Musik nie. Ist der Ton im Browser noch gesperrt, sagt es die Statuszeile.
- Ein Strudel-Zyklus entspricht vier Schlägen, also 96 Impulsen. Die Taktlage stimmt für Muster in ganzen Takten.
- **Versatz (ms):** Ausgleich für die Verspätung, mit der Strudel gegenüber dem Gerät klingt (Bluetooth, lange Tonwege).
- Grenzen: Strudel kennt keine Positionssprünge, deshalb wird die Taktlage bei Stopp und Weiter nur auf ganze Takte genau abgeglichen; die Taktlage-Abweichung steht in der Statuszeile. Songposition (SPP) wird ignoriert.
- Claude bekommt Master und Tempo mit (`clock` im Chat-Request). Folgt Strudel einem Gerät, ändert Claude das Tempo nicht und verweist auf das Gerät.

### Klang-Katalog (`public/sounds.js`)

Das Panel „🔊 Klänge vorhören“ zeigt alles, was Strudel von Haus aus mitbringt: Drumcomputer (rund 70 Bänke aus
tidal-drum-machines, Aliasnamen zusammengefasst), Synthesizer, Instrumente (gesampelte und die General-MIDI-Soundfonts) und
Samples. Die Liste wird beim Öffnen aus Strudels Klangregister (`soundMap`) gelesen; Klänge der eigenen Bibliothek fehlen.

- Gespielt wird direkt über `superdough`, ohne den Editor oder das laufende Stück anzufassen. Ein Klang, der noch nicht
  geladen ist, wird zuerst stumm geladen, sonst käme der erste Anschlag zu spät und fiele aus.
- Drumcomputer: ▶ spielt zwei Takte Beat, die Schaltflächen darunter jeden Klang einzeln. Synthesizer und Instrumente spielen
  einen Lauf aus Grundton, kleiner Terz, Quinte und Oktave (Lage einstellbar), Samples ihre Varianten der Reihe nach.
- Ein Tipp auf den Namen setzt ein Beispiel als neue `$:`-Stimme ans Ende des Codes, ohne es auszuwerten.

### Rechenlast (`public/load.js`, `GET /api/load`)

- **🖥 Rechner mit der Oberfläche:** Browser dürfen die CPU nicht direkt lesen. Gezeigt werden der CPU-Druck des Systems
  (Compute Pressure API, nur Chrome und Edge am PC), Tonaussetzer der letzten Minute (`AudioContext.playbackStats`) und die
  Verzögerung der Oberfläche. Wo ein Browser etwas nicht anbietet, fehlt die Angabe.
- **🍓 Raspberry Pi:** CPU-Anteil aus `/proc/stat` (alle 2 s gemessen), Temperatur, Speicher und die Zahl laufender
  Claude-Anfragen. Öffnet man die Oberfläche auf dem Pi selbst, ist es derselbe Rechner und es gibt nur eine Anzeige
  (erkannt an der Verbindungsadresse; über den Tunnel zählt der Weiterleitungs-Kopf `x-forwarded-for`).
- Gelb ab Tonaussetzer, hohem CPU-Druck, 70 % CPU oder 70 °C; Rot bei Dauerüberlastung, 90 % CPU oder 80 °C.

## Stile und ihre Quellen

Jeder Stil-Prompt in `prompts/` fasst wissenschaftliche Arbeiten über die jeweilige Musikrichtung zusammen und
übersetzt sie in Arbeitsanweisungen für Strudel. Die Prompts beschreiben Arbeitsweisen und Klang, sie bauen keine
bestimmten Stücke nach.

| Stil | Datei | Quellen |
|---|---|---|
| Ambient | `prompts/ambient.md` | Aslan & Şahin Topal (2026): „Ambient Music as Sonic Ambiance: Space, Atmosphere, and Sound“, *Journal of Music Research Online* 16, <https://doi.org/10.20851/hbnqfs66>; Rupert Till (2017): „Ambient Music“, in: Partridge & Moberg (Hg.), *The Bloomsbury Handbook of Religion and Popular Music*, London: Bloomsbury, S. 327–337 |
| Dub Reggae | `prompts/dub-reggae.md` | Martin Pfleiderer: „Riddim & Sound“; Jan Herbst (2016): „Dub Reggae – das virtuelle Mischpult als Instrument“ |
| Dub Techno (Gespenst) | `prompts/dub-techno-gespenst.md` | Bahadirhan Koçer (2024): „Noise as a Spectre in Dub Techno“ |
| Dub Techno (orphisch) | `prompts/dub-techno-orphisch.md` | Bahadirhan Koçer (2024): „Noise as a Spectre in Dub Techno“; Bahadirhan Koçer: „Dub Techno as Orphic Experience“ (Masterarbeit) |
| Minimal Techno (Hawtin) | `prompts/minimal-techno-hawtin.md` | Nicolas Bougaïeff (2013): „An Approach to Composition Based on a Minimal Techno Case Study“, Dissertation, University of Huddersfield, <https://eprints.hud.ac.uk/id/eprint/18067/> (Kapitel Minimal-Music-Geschichte, Plastikman Live, Analyse von „Plasticine“); ergänzend Philip Sherburne: „Digital Discipline: Minimalism in House and Techno“, in: Cox & Warner (Hg.), *Audio Culture* |
| Acid Techno | `prompts/acid-techno.md` | Rick Bull (1997): „The Aesthetics of Acid“, <https://www.snarl.org/youth/rickacid.pdf>; Botond Vitos (2014): „Along the Lines of the Roland TB-303: Three Perversions of Acid Techno“, *Dancecult* 6(1), <https://doi.org/10.12801/1947-5403.2014.06.01.14>; Jonathan Postawka (2024): „Was ist Acid Techno?“, systmus, Universität Hamburg, <https://systmus.blogs.uni-hamburg.de/was-ist-acid-techno/> |

Musik-Software: [Strudel](https://strudel.cc) (AGPL-3.0). Drumcomputer-Samples lädt Strudel zur Laufzeit aus der
Sammlung tidal-drum-machines (über [dough-samples](https://github.com/felixroos/dough-samples)).

## Dateien

| Datei | Inhalt |
|---|---|
| `server.mjs` | HTTP/HTTPS-Server, Prompt-Aufbau, Aufruf von `claude`, Tageslimit, Sample-Suche, Auslieferung |
| `analyze.mjs` | Analyse der Audiodateien und Index-Verwaltung |
| `prompt.md` | Grund-Anweisungen an Claude: Strudel-Kurzreferenz, Antwortformat, Regeln |
| `prompts/*.md` | Stil-Prompts (Ambient, Dub Reggae, Dub Techno, Minimal Techno, Acid Techno), in der App mischbar |
| `public/index.html` | Oberfläche und eingebaute Anleitung |
| `public/app.js` | Chat, Editor, Autopilot, Einstellungen, Stilmischer, Übernahme von Claudes Antworten |
| `public/radio.js` | Funk-Plugin: LiveATC-Streams mit Funkgeräte-Klang, Echo, Hall, Ducking |
| `public/samplepads.js` | Sample-Slots smp1–smp5, gespeichert in IndexedDB |
| `public/library.js` | Anmeldung der Bibliothek als Klangbänke, Vorhören, Übernahme in Slots |
| `public/sounds.js` | Klang-Katalog: Drumcomputer, Synthesizer, Instrumente und Samples von Strudel vorhören |
| `public/midi.js` | Web-MIDI: Regler als Strudel-Signale `cc(n)` und `ccexp(n, min, max)`, Ein- und Ausgänge |
| `public/midiclock.js` | MIDI-Clock mit wählbarem Master (Strudel sendet oder folgt einem Gerät) |
| `public/load.js` | Rechenlast-Anzeige für den Rechner mit der Oberfläche und den Pi |
| `public/style.css` | Gestaltung |
| `sc` | Steuerung: `sc start | stop | status | log` |
| `strudel-claude.service` | Vorlage für einen systemd-Dienst |

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
|---|---|
| `POST /api/chat` | Anweisung an Claude, Antwort als JSON |
| `GET /api/usage` | Anfragen heute und Tageslimit |
| `GET /api/library` | Klangbänke und Dateien der Bibliothek |
| `GET /api/load` | Rechenlast des Pi: `cpu`, `temp`, `mem`, `load1`, `cores`, `claude` (laufende Anfragen), `same` (Browser auf dem Pi selbst) |
| `GET /api/styles` | verfügbare Stil-Prompts |
| `GET /api/clip?file=…&start=…&len=…` | Ausschnitt einer großen Audiodatei (höchstens 60 s) |
| `GET /library/…` | Audiodatei aus der Bibliothek |
| `GET /strudel/…` | Strudel-Bibliothek aus `node_modules/@strudel/repl/dist` |
| `GET /source.zip` | Quellcode dieser App (AGPL) |

## Installation

Voraussetzungen: Node.js 20 oder neuer, ffmpeg/ffprobe, `zip`, die Claude-Code-CLI (`claude`) mit
angemeldetem Konto.

```sh
npm install
node server.mjs            # oder: ./sc start
```

Umgebungsvariablen: `HTTP_PORT` (8090), `HTTPS_PORT` (8443, nur wenn `cert/cert.pem` und
`cert/key.pem` existieren), `CLAUDE_BIN`, `DAILY_LIMIT` (500).

HTTPS ist im Heimnetz nötig, weil Browser Audio-Funktionen und Web-MIDI nur in sicheren Kontexten
erlauben (das gilt für die Seite, auf der der Controller hängt). Für den Zugang von außen eignet sich ein Tunnel mit vorgeschalteter Anmeldung; die App
selbst hat keine Benutzerverwaltung.
