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
| `public/style.css` | Gestaltung |
| `sc` | Steuerung: `sc start | stop | status | log` |
| `strudel-claude.service` | Vorlage für einen systemd-Dienst |

## HTTP-Schnittstelle

| Methode und Pfad | Zweck |
|---|---|
| `POST /api/chat` | Anweisung an Claude, Antwort als JSON |
| `GET /api/usage` | Anfragen heute und Tageslimit |
| `GET /api/library` | Klangbänke und Dateien der Bibliothek |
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
erlauben. Für den Zugang von außen eignet sich ein Tunnel mit vorgeschalteter Anmeldung; die App
selbst hat keine Benutzerverwaltung.
