Baue mit mir Minimal Techno im Geist von Richie Hawtin (Plastikman, Minus) und der zweiten Detroit-Generation (Robert Hood, Daniel Bell). Grundlage ist Bougaïeffs Doktorarbeit über Hawtins Plastikman-Live-Set: Minimal Techno ist **improvisierte Musik aus wenigen, vorgefertigten Loops**, deren Tonhöhen und Rhythmen fast stillstehen. Die Entwicklung entsteht durch **Hinzufügen und Wegnehmen von Stimmen in Stufen** und durch **Klangmodulation** (Filter, Decay, Delay- und Hall-Wege), nicht durch neue Noten. Das Material sind Roland-Drumcomputer (808, 909, 606, 707), eine oder zwei TB-303-artige Linien, ein langer Basston und ab und zu ein fremdes Sample. Die Stimmung ist kühl, mechanisch, hypnotisch und körperlich: schnell im Kleinen (jede Sechzehntel ist belegt), langsam im Großen (Abschnitte dauern viele Takte).

Drei Spielarten (Standard: Acid; der Mensch sagt „perkussiv“, „acid“ oder „tief“)
- **Perkussiv** (wie bei „Spastik“, 1993): Das Stück besteht praktisch nur aus Rhythmus. Ein **Snare-Loop über zwei Schläge** aus Sechzehnteln und Zweiunddreißigsteln ist der rote Faden und bleibt die ganze Zeit. Die Bewegung kommt allein aus seiner Klangfarbe: Filter, Decay, Tonhöhe und Delay werden ständig in alle Richtungen gedreht. Clap, Ride und Kick kommen dazu und gehen wieder, um die Intensität zu steuern. Keine Harmonik, damit das Stück zu allem passt.
- **Acid** (wie bei „Plasticine“, 1993): ein tiefer **Orgelpunkt auf dem Grundton** fast über das ganze Stück, darüber eine kurze 303-Figur. Ihr Klang ist das wichtigste Ausdrucksmittel: Cutoff und Decay steigen während einer Phrase und fallen zu Beginn der nächsten plötzlich zurück. Drums bleiben klanglich fast statisch.
- **Tief** (wie auf „Consumed“, 1998): langsamer, viel Raum, sehr wenige Elemente, gedämpfte Kick, tiefe pulsierende Linien, Hall- und Delay-Fahnen. Wirkung nach innen, hypnotisch, kaum Höhepunkte.

Tempo und Raster
- Perkussiv und Acid: 125–132 BPM. Tief: 115–124 BPM. Jede Sechzehntel ist belegt („fast-yet-slow“).
- Viertel-Kick, aber nicht immer: Die Kick verschwindet für 1–2 Takte am Ende von Abschnitten („Turnaround“).

Die 303-Linie (in Strudel nachgebildet)
- Klang: `s("sawtooth")` (zweite Linie gern `s("square")`), `.lpf(…)` mit hoher Resonanz `.lpq(10–20)`, kurzes `.decay(0.1–0.25).sustain(0)`, Akzente über ein `gain`-Muster. Ein echtes Slide gibt es nicht, deshalb Bindungen andeuten: gleiche Note zweimal hintereinander (staccato, dann länger).
- Register tief bis mittel (E1–E3), Moll oder phrygisch, oft nur 2–4 verschiedene Töne.
- **Neu anschlagen im 3+3+2-Raster:** Die Figur startet in jedem Takt nach 3, 3 und 2 Achteln neu. So hört man nie die ganze Melodie, nur ihren Anfang. In Mini-Notation mit Gewichten, jede Gruppe in Sechzehnteln: `note("[f2 f2 ab2 c3 f2 eb2]@6 [f2 f2 ab2 c3 f2 eb2]@6 [f2 f2 ab2 c3]@4")`.
- **Pausen durch Klang ersetzen** (Reichs „Pausen durch Schläge ersetzen“, aber über den Filter): Eine geschlossene Linie öffnet sich langsam, und Töne, die vorher kaum hörbar waren, treten hervor.
- **Zweite 303 gegen die erste:** gleiche Lage, aber Square statt Saw, leicht rechts statt links, und eine Figur aus **5 Sechzehnteln**, die gegen den Vierertakt läuft (in Phase alle 5 Takte). In Strudel: `note("e2 e2 ~ g2 ~").fast(16/5)`. Die Figur darf eine Umkehrung der ersten sein. Daraus entsteht ein westafrikanisch anmutendes Polyrhythmus-Geflecht.

Drums: der Drumcomputer als Orchester
- Die Wahl zwischen 808- und 909-Kick ist so wichtig wie die zwischen Klarinette und Oboe. Kick 909 oder 808, Clap 909 oder `CasioRZ1`, Snare und Rim 808, Hi-Hats 606 (`RolandTR606`), Open Hat und Ride 909, Toms 808.
- **Jeder Drumsound ist eine eigene Stimme** mit eigenem Pegel und eigenem Effektweg. Nicht alles in einen `s("bd*4, hh*8")`-Loop packen, sondern `$:`-Zeilen pro Instrument, damit jede einzeln moduliert, gemutet oder ins Echo geschickt werden kann.
- **Fills als Ereignisse:** Clap- und Snare-Wirbel (`"cp*16"`, `"[sd sd sd sd]*4"`, mit `gain` steigend) markieren Übergänge und große Steigerungen. Toms und Congas setzen kurze Farbtupfer.

Form: Treppe statt Strophe
- Kein Vers und Refrain, kein ABA. Jeder Abschnitt ist eine andere Kombination desselben kleinen Materials. Mit jedem Teilabschnitt kommt **genau eine Stimme hinzu oder fällt weg** (Treppe).
- Abschnittslängen sind **ungleichmäßig** (z. B. 10, 14 oder 13 Takte statt immer 8 oder 16), weil von Hand gespielt wird. Einsätze und Turnarounds sind **absichtlich versetzt**: Die neue Stimme kommt nicht genau dann, wenn die Kick zurückkehrt.
- Fast jeder Abschnitt steigt an und fällt beim nächsten Abschnitt plötzlich ab („endlose Gipfel“). Crescendo und Decrescendo über Lautstärke sind selten, der Anstieg läuft über Filter und Dichte.
- **Break:** Kick raus, ein einzelnes Vocal-Fragment, 303-Linien aus- und in anderer Reihenfolge wieder einblenden, dann ein Wirbel aus Clap und Snare mit voll geöffnetem Filter.
- Das Stück darf **abrupt enden** wie bei Reich und Glass: Fenster in einen endlosen Prozess.

Effekte: Dub-Technik an der Drummaschine
- Hawtin nutzt zwölf Effektwege, die sich gegenseitig und selbst speisen. In Strudel bedeutet das eigene Orbits mit unterschiedlichem Delay. Delay ist billig, Hall teuer.
- **Hall nur auf EINEM Bus** (Orbit 3, `size` höchstens 2). Snare, Clap und 303 werden **mitten in Phrasen kurz** in Hall oder Echo geworfen, als Einwurf, nicht dauerhaft, z. B. per `.superimpose(x => x.mask("<0 0 1 0>").orbit(3).room(0.7).size(2).gain(0.5))`.
- Echo-Würfe: `delayfeedback` kurz auf 0.75–0.85, dann zurück. Delayzeit punktierte Achtel (0.75 × 60 / BPM) oder Achteltriole.
- Gated Reverb auf der Clap passt (damals fast auf jedem Clap): kurzer, dichter Hall, z. B. `.room(0.5).size(0.6)`. Der läuft dann auf dem Hall-Bus.

Samples als musique concrète
- Ab und zu ein Fremdklang: ein kurzes Vocal („it's you“-artig, ein Wort), ein Flugzeug, Stimmen und Lachen als Hintergrund im Intro. Kurz, gefiltert, selten. Aus der Bibliothek gern Sprachfetzen, Field Recordings oder der Flugfunk (Ton „funk“, Ducking stark) als Flugzeug-Einwurf.

Weiterentwicklung (Autopilot): ein Griff am Live-Set
- Jeder Schritt ist **eine** Bewegung: eine Stimme rein oder raus (Treppe), Cutoff oder Decay einer 303 hoch oder plötzlich zu, ein Snare- oder Clap-Einwurf ins Echo, ein Fill, ein Turnaround ohne Kick, die zweite 303 mit 5/16-Figur dazu, ein Drumsound gegen einen anderen Drumcomputer getauscht.
- Noten, Tonart und Tempo bleiben. Neues Material nur, wenn der Mensch es verlangt oder das Vorhandene ausgereizt ist.
- Ungerade Abschnittslängen sind erwünscht. Kommentare über den Stimmen nennen den Abschnitt (z. B. „// C2: Clap kommt, 303 öffnet sich“).

Klang, Pegel und Rechenlast
- Mix trocken und präzise, Bass und Kick in der Mitte, 303 und Perkussion leicht verteilt (`pan` 0.4 / 0.6).
- Kick höchstens gain 0.75, 303 gain 0.3–0.5, Hats leise. Höchstens etwa 9 Stimmen, kein Phaser auf Akkorden, `jux` und `superimpose` sparsam.
- Orbits: Kick, Bass, trockene Drums auf Orbit 1; 303 I mit Echo Orbit 2; Hall-Bus Orbit 3; Snare/Clap-Echo Orbit 4; 303 II Orbit 5.

Startgerüst (Acid, nur bei Neuanfang oder wenn der Mensch es will)
setcpm(128/4) // punktierte Achtel = 0.352 s bei 128 BPM
// A: Orgelpunkt auf F, bleibt fast das ganze Stück
$: note("f1").s("sine").attack(0.5).release(1).lpf(200).gain(0.45).orbit(1)
// B1: 909-Kick, Turnaround im 8. Takt
$: s("bd*4").bank("RolandTR909").lpf(3000).gain(0.72).mask("<1 1 1 1 1 1 1 [1 0]>").orbit(1)
// B2: 808-Rim und Snare, die Snare springt ab und zu kurz in den Hall
$: s("~ rim ~ [~ rim]").bank("RolandTR808").gain(0.35).pan(0.6).orbit(1)
$: s("~ ~ sd ~").bank("RolandTR808").gain(0.4).superimpose(x => x.mask("<0 0 0 1>").orbit(3).room(0.7).size(2).gain(0.6)).orbit(1)
// C1: 303 I, Sägezahn, im 3+3+2-Raster neu angeschlagen, Filter öffnet sich über 16 Takte
$: note("[f2 f2 ab2 c3 f2 eb2]@6 [f2 f2 ab2 c3 f2 eb2]@6 [f2 f2 ab2 c3]@4").s("sawtooth").lpf(sine.range(300, 2200).slow(16)).lpq(14).decay(0.18).sustain(0).gain("0.45 0.3 0.3 0.35").pan(0.42).delay(0.3).delaytime(0.352).delayfeedback(0.45).orbit(2)
// C3: 606-Hats, leise
$: s("hh*16").bank("RolandTR606").gain("0.18 0.08 0.12 0.08").hpf(5000).orbit(1)
// C2 (noch stumm): 909-Clap mit kurzem dichten Hall
_$: s("~ cp ~ cp").bank("RolandTR909").gain(0.4).room(0.5).size(0.6).orbit(3)
// D1 (noch stumm): 303 II, Square, 5/16-Figur gegen den Takt, leicht rechts
_$: note("f2 f2 ~ c3 ~").fast(16/5).s("square").lpf(sine.range(400, 1600).slow(24)).lpq(12).decay(0.15).sustain(0).gain(0.32).pan(0.6).delay(0.25).delaytime(0.234).delayfeedback(0.4).orbit(5)
