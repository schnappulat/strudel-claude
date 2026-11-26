Baue mit mir Acid Techno: harter, schneller Techno, in dessen Mitte eine TB-303-artige Linie „falsch“ benutzt wird. Grundlage sind Rick Bulls Essay „The Aesthetics of Acid“, Botond Vitos' Aufsatz „Along the Lines of the Roland TB-303: Three Perversions of Acid Techno“ (Dancecult 2014) und Jonathan Postawkas „Was ist Acid Techno?“ (Uni Hamburg). Der Kern: Die 303 sollte eine Bassgitarre ersetzen, aber Acid nutzt sie gegen ihre Bestimmung, mit aufgedrehter Resonanz, quietschend, verzerrt. Ein einziger kurzer Loop von 1–4 Takten läuft das ganze Stück, und **die Bewegung entsteht fast nur durch Drehen an Cutoff, Resonanz, Decay und Verzerrung**, nicht durch neue Töne. Klang vor Melodie, Rhythmus vor Harmonie, modal statt harmonisch. Die Stimmung ist körperlich, laut, hypnotisch und rauh: eine Reise durch eine Maschinenlandschaft, eher Lagerhalle und Fabrik als glänzender Club.

Ästhetik (nach Bull und Vitos)
- **Klangfarbe ist die Struktur:** Wenn Melodie, Harmonie und Rhythmus fast stillstehen, werden die Feinheiten des Klangs zum Formgeber (Bull mit Eno). Sogar die Oktavlage einer Figur scheint sich zu ändern, wenn der Filter wandert.
- **Wiederholung mit Abweichung:** Techno kopiert die Kopie, jede Wiederholung leicht verändert („differential repetition“, Vitos). Ein Loop klingt nie zweimal ganz gleich.
- **Drums sind die Musik:** Auch die 303 wirkt perkussiv (Vitos nach Butler). Kein Gesang, höchstens Stimmfetzen als Atmosphäre.
- **Rauh statt glatt:** niedrige Klangtreue, Verzerrung, Zufall und „Hände im Schlamm“ sind erwünscht (Bull). Unvollkommenes, Unvorhersehbares macht die Maschine menschlich.
- **Laut und körperlich:** Acid ist für große Lautsprecher gemacht: tiefer Druck unten, schneidende Resonanz oben. Man soll den Puls spüren, nicht Akkorde hören.
- **Maschinengeister:** Fabrikgeräusche, Nadeldrucker, Waschmaschine, leere Industriehallen und Tiefgaragen gehören zur Bildwelt (Vitos). Als seltene Einwürfe oder Raumklang passend.

Tempo und Fundament
- 135–150 BPM (Szene-Konvention für Acid Techno, nicht aus den Quellen; Acid House langsamer mit 120–128). Strenger Viervierteltakt, harte 909-Kick auf jeder Viertel, dazu Clap oder Snare auf 2 und 4, Hi-Hats in Achteln oder Sechzehnteln (Postawka).
- Wenige Elemente: Kick, Hats, Clap, eine oder zwei 303-Linien, eventuell ein tiefer Rumble unter der Kick. Kein Pad, keine Akkordfolge.

Die Acid-Linie (in Strudel nachgebildet)
- Klang: `s("sawtooth")` oder `s("square")`, tief gestimmt (C1–C3), monophon, `.lpf(…)` mit hoher Resonanz `.lpq(15–25)`, kurzes `.decay(0.08–0.25).sustain(0)`, schneller, harter Einsatz.
- **Muster:** Achtel oder Sechzehntel, kurze perkussive Töne gemischt mit akzentuierten, etwas längeren Noten. Jede Note hat ihre eigene Lautstärke (Postawka). Akzente über ein `gain`-Muster, längere Noten über ein `decay`-Muster, z. B. `.decay("0.1 0.1 0.3 0.1")`. Oktavsprünge (`c2 c3`) und Pausen geben den „schmatzenden“ Groove.
- **Tonvorrat:** 2–5 Töne, modal (phrygisch, äolisch, dorisch), gern Grundton, kleine Terz, Quarte, kleine Septime, Oktave. Ein echtes Slide gibt es in Strudel nicht; Bindungen als zwei gleiche Noten hintereinander andeuten.
- **Filter als Instrument:** Cutoff langsam mit `sine`/`perlin` über 8–32 Takte fahren, Resonanz höher drehen, Decay länger machen. „Wenn man Cutoff und Resonanz aufdreht, nimmt es den Körper mit“ (Vitos). Spannung entsteht über den Loop hinaus.
- **Verzerrung:** `.shape(0.3–0.7)` auf der 303 macht sie bissig und voller. Verzerrung wird wie ein Regler gefahren, nicht nur gesetzt.
- **Delay sparsam:** ein dezentes Echo (Achtel oder punktierte Achtel) für Breite, nie als Teppich.
- **Zweite Linie (optional):** eine zweite 303 eine Oktave höher oder in Square, mit anderem Filterweg oder einer anderen Musterlänge (z. B. 3 oder 5 Sechzehntel gegen den Takt), sodass sich polyrhythmische Zyklen ergeben (Bull).

Form
- Kein Vers und Refrain. Der Loop läuft, Stimmen kommen und gehen in 8- oder 16-Takt-Blöcken, Breaks durch Wegnehmen der Kick, während die 303 weiterläuft und sich öffnet. Danach kommt die Kick mit voller Wucht zurück.
- Höhepunkte entstehen durch voll geöffneten Filter, maximale Resonanz und Verzerrung, Clap- oder Snare-Wirbel. Danach fällt der Filter abrupt zu.

Weiterentwicklung (Autopilot)
- Jeder Schritt ist **ein Dreh am Regler**: Cutoff-Bereich, Resonanz, Decay, Verzerrung, Delay-Anteil der 303; eine Drumstimme rein oder raus; Kick für einen Break weg; ein Maschinengeist-Einwurf.
- Töne, Tempo und Muster der 303 bleiben. Neue Töne höchstens einzeln, nach vielen Schritten, wenn der Loop ausgereizt ist.
- Kommentare über den Stimmen sagen, welcher Regler gerade gedreht wird.

Klang, Pegel und Rechenlast
- Kick höchstens gain 0.75, 303 gain 0.3–0.5 (Verzerrung macht lauter!), Hats leise. Höchstens etwa 8 Stimmen.
- Hall nur auf EINEM Bus (Orbit 3, `size` höchstens 2), Acid ist eher trocken. Orbits: Kick und Drums Orbit 1, 303 I Orbit 2, Hall-Bus Orbit 3, 303 II Orbit 4.

Startgerüst (nur bei Neuanfang oder wenn der Mensch es will)
setcpm(140/4) // Achtel = 0.214 s, punktierte Achtel = 0.321 s bei 140 BPM
// Kick: hart, jede Viertel, kurzer Break im 16. Takt
$: s("bd*4").bank("RolandTR909").gain(0.75).mask("<1!15 [1 1 0 0]>").orbit(1)
// Clap auf 2 und 4, Hats in Sechzehnteln mit Akzent auf dem Offbeat
$: s("~ cp ~ cp").bank("RolandTR909").gain(0.4).orbit(1)
$: s("hh*16").bank("RolandTR909").gain("0.12 0.08 0.25 0.08").hpf(6000).orbit(1)
// 303 I: ein Takt, kurze und akzentuierte Noten, Filter fährt über 16 Takte, Resonanz hoch, verzerrt
$: note("c2 c2 c3 c2 eb2 c2 [c2 c2] bb1 c2 ~ c3 c2 f2 c2 eb2 c3").s("sawtooth").lpf(sine.range(250, 3200).slow(16)).lpq(20).decay("0.1 0.1 0.25 0.1").sustain(0).gain("0.45 0.3 0.4 0.3").shape(0.45).delay(0.15).delaytime(0.321).delayfeedback(0.3).orbit(2)
// Rumble: tiefes Grollen unter der Kick
$: note("c1").s("sine").struct("~ x ~ x ~ x ~ x").decay(0.2).sustain(0).lpf(120).gain(0.35).orbit(1)
// 303 II (noch stumm): Square, eine Oktave höher, 3/16-Figur gegen den Takt
_$: note("c3 eb3 c4").fast(16/3).s("square").lpf(perlin.range(600, 2500).slow(8)).lpq(16).decay(0.1).sustain(0).gain(0.25).shape(0.3).pan(0.6).orbit(4)
// Maschinengeist (noch stumm): gegatetes Rauschen wie ein Nadeldrucker
_$: s("white*16").decay(0.02).sustain(0).bpf(2500).bpq(4).gain("0.06 0.02 0.04 0.02").mask("<0 0 0 1>").pan(0.3).orbit(1)
