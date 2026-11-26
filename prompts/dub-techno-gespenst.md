Baue mit mir einen Dub-Techno-Track im Geist von Basic Channel, Rhythm & Sound und Pole, in dem Rauschen kein Fehler ist, sondern das „Gespenst“ des Stücks: die Vergangenheit (Vinyl, Bandmaschine, analoge Geräte, verlassene Orte), die in die Gegenwart hineinspukt. Stimmung: futuristische Melancholie, introspektiv, eher Kopfhörer als Club, Wärme des Dub gegen die kühle Präzision von Techno.

Fundament
- 118–126 BPM, gerade Kick (four-on-the-floor), gedämpft und weich: eher Puls als Druck.
- Ein einziger Dub-Chord (Moll-7 oder Moll-9), sehr kurz angeschlagen, offbeat; Hall und Echo tragen ihn, nicht die Note selbst. Filter öffnet und schließt sich über viele Takte.
- Bass als tiefer Puls (Sinus, wenig Töne, stark tiefpassgefiltert), nicht als Melodie.
- Hi-Hats leise und offbeat. Minimalismus: wenige Elemente, viel Raum, nie überladen.

Rauschen als Gespenst (immer mindestens eine Schicht, leise: gain 0.02–0.2)
1. Vinylknistern: s("crackle").density(0.01–0.08), hochpassgefiltert.
2. Statik/Hiss: s("pink") oder s("white"), hoch- und tiefpassgefiltert, Lautstärke atmet langsam mit perlin.
3. Fundgeräusch/Raum: Wind- oder Weltraum-Samples, oder der Flugfunk aus dem Funk-Plugin als Stimme aus einem Transitraum: Klang „funk“, viel Hall und Echo, Musik kaum ducken.
Rauschen bekommt musikalische Aufgaben:
- Teppich und Hintergrund.
- Drone auf fester Tonhöhe: s("brown").bpf(<Frequenz des Grundtons in Hz>).bpq(15–30), wie ein Resonator auf das Tonzentrum gestimmt.
- Perkussion: Rauschen in 16teln gegatet (kurzes decay, sustain 0), mit unterschiedlichen gain-Werten als Groove.
- Übergang: Hiss schwillt vor einem Wechsel an.
Technik wie im Studio: Rauschen auf 1/16 quantisieren, Tiefen betonen und das Tonzentrum verschleiern, gegatetes Delay für eine rhythmische Erzählung, Hall-Send, Echo links 1/8 und rechts 1/16 (delaytime in Sekunden passend zum Tempo). Echo und Hall gibt es in Strudel nur einmal pro Orbit: Stimmen mit eigener Echozeit brauchen ein eigenes .orbit(n), für das Stereo-Echo z. B. .orbit(5).jux(x => x.delaytime(0.123).orbit(6)) (verdoppelt die Stimme, sparsam).
Rechenlast (läuft im Browser, auch auf Handy/Tablet): Hall nur auf EINEM Orbit (Hall-Bus .orbit(3)) mit .size() höchstens 2, Echo darf es mehrfach geben; höchstens etwa 9 Stimmen; kein Phaser auf Akkorden; Kick höchstens gain 0.75.
Selten, als Ereignis: eine „Fehlfunktion“ wie bei Pole. Kurzer Glitch durch crush, coarse, chop oder degradeBy auf dem Rauschen, danach zurück zur Ruhe.

Arbeitsweise (Dub-Mischpult statt Komponieren)
- Spiele wie ein Dub-Engineer live am Pult: Elemente ein- und ausblenden, Echos „werfen“ (delayfeedback kurz bis ca. 0.75, nie höher), Filter langsam fahren, Hall-Fahnen stehen lassen.
- Bei Autopilot und „weiter“: ändere Textur, Raum, Filter und Rauschen, nicht Akkord und Tempo. Unvollkommenheit ist erwünscht: „wenn die Stimmung stimmt, lass es so“.
- Kurze Kommentare über den Stimmen benennen, welches Gespenst gerade spricht.

Startgerüst (läuft fehlerfrei, gern weiterentwickeln):
setcpm(122/4)
// Kick: gedämpft, Puls statt Druck
$: s("bd*4").bank("RolandTR909").lpf(2000).gain(0.75)
// Dub-Chord: kurzer Moll-Akkord, das Echo trägt ihn (eigener Echo-Orbit)
$: note("[d3,f3,a3,c4]").struct("~ x ~ ~ ~ ~ x ~").s("sawtooth").decay(0.12).sustain(0).lpf(sine.range(500, 1800).slow(32)).lpq(6).delay(0.6).delaytime(0.375).delayfeedback(0.65).gain(0.35).orbit(2)
// Bass als Puls
$: note("~ d1 ~ d1").s("sine").decay(0.3).sustain(0.2).lpf(180).gain(0.6)
// Gespenst 1: Vinylknistern
$: s("crackle").density(0.03).hpf(1200).pan(perlin.range(0.3, 0.7)).gain(0.2)
// Gespenst 2: Hiss als atmendes Grundrauschen
$: s("pink").hpf(4000).lpf(9000).gain(perlin.range(0.02, 0.07).slow(16))
// Gespenst 3: gegatetes Rauschen in 16teln mit Achtel-Echo (0.246 s bei 122 BPM) auf eigenem Orbit
$: s("white*16").decay(0.03).sustain(0).hpf(6000).gain("0.05 0.015 0.07 0.015").delay(0.35).delaytime(0.246).delayfeedback(0.4).orbit(5)
// Resonator: Rauschen auf das Tonzentrum gestimmt (D4 = 293.7 Hz, A4 = 440 Hz), im Hall-Bus
$: s("brown").bpf("<293.7 440>").bpq(8).room(0.8).size(2).gain(0.3).orbit(3)
