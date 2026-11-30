---
name: MX Audio
description: Desktop-Musikplayer für den eigenen Jellyfin-Server, dunkel und warm wie eine Plattenhülle
colors:
  sleeve-black: "#000000"
  sleeve-deep: "#000000"
  panel: "#121212"
  panel-raised: "#1f1f1f"
  raised-menu: "#282828"
  hover: "#2a2a2a"
  selected: "#333333"
  line: "rgba(255,255,255,0.1)"
  field-line: "#7c7c7c"
  paper-ink: "#ffffff"
  dim-ink: "#b3b3b3"
  faint-ink: "#a7a7a7"
  off-ink: "#6a6a6a"
  green-accent: "#1ed760"
  green-accent-hover: "#3be477"
  on-accent: "#000000"
  ambient-glow: "#808080"
  amber-mark: "#d97757"
  midnight-accent: "#7fc4ff"
  forest-accent: "#b9e06a"
  good: "#1ed760"
  bad: "#ff7a66"
typography:
  display:
    fontFamily: "'Fraunces Variable', Georgia, serif"
    fontSize: "clamp(2rem, 4.5vw, 3.4rem)"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "-0.015em"
    fontVariation: "'opsz' 144"
  display-sleeve:
    fontFamily: "'Fraunces Variable', Georgia, serif"
    fontSize: "clamp(2.6rem, 5.2vw, 5.4rem)"
    fontWeight: 400
    lineHeight: 0.95
    letterSpacing: "-0.03em"
    fontVariation: "'opsz' 144"
  lead:
    fontFamily: "'Fraunces Variable', Georgia, serif"
    fontSize: "clamp(2rem, 4.5vw, 3.6rem)"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "-0.02em"
    fontVariation: "'opsz' 144"
  title:
    fontFamily: "'Fraunces Variable', Georgia, serif"
    fontSize: "1.5rem"
    fontWeight: 500
    lineHeight: 1.2
  body:
    fontFamily: "'Instrument Sans Variable', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'Instrument Sans Variable', system-ui, sans-serif"
    fontSize: "0.9rem"
    fontWeight: 600
  data:
    fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace"
    fontSize: "0.82em"
    fontWeight: 400
rounded:
  bar: "4px"
  inset: "6px"
  control: "8px"
  surface: "10px"
  panel: "12px"
  round: "50%"
components:
  button-primary:
    backgroundColor: "{colors.green-accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.6rem 1.25rem"
  button-secondary:
    backgroundColor: "{colors.panel-raised}"
    textColor: "{colors.paper-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0.55rem 1.1rem"
  button-play:
    backgroundColor: "{colors.green-accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.round}"
    size: "42px"
  button-icon:
    textColor: "{colors.dim-ink}"
    rounded: "{rounded.round}"
    size: "36px"
  field-search:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.paper-ink}"
    rounded: "{rounded.control}"
    padding: "0 0.9rem"
  nav-link:
    textColor: "{colors.dim-ink}"
    rounded: "{rounded.surface}"
    padding: "0.5rem 0.65rem"
  nav-link-current:
    textColor: "{colors.paper-ink}"
  tab:
    textColor: "{colors.dim-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.inset}"
    padding: "0.4rem 0.95rem"
  tab-pressed:
    backgroundColor: "{colors.paper-ink}"
    textColor: "{colors.on-accent}"
---

# Design System: MX Audio

> **Stand 29.10.2026: PC wie Spotify.** Wie schon auf dem Handy ist die App jetzt auch am PC schwarz: Seitenleiste,
> Inhalt und rechte Spalte sind abgerundete Flächen (8 px Abstand, 8 px Radius) auf `#000`. Die Cover-Farbe färbt
> nicht mehr die ganze App, nur noch einen Verlauf oben im Inhalt und den großen Player (`--cover-…`). Überschriften
> stehen fett in Instrument Sans statt in Fraunces. Links: Bereiche plus angeheftete Alben und Playlists, mit
> Strg+B schmal (nur Symbole und Cover) oder breit. Rechts: „Läuft gerade“, Songtext oder Warteschlange.
> Umgesetzt in `web/src/desktop.css` und `web/src/NowPanel.jsx`. Wo der Text unten davon abweicht, gilt das hier.

> **Stand 30.11.2026: Coverfarben.** Album-, Playlist- und Künstlerköpfe färben sich nach ihrem Cover (wie der große
> Player, der Mini-Player und der Verlauf am PC). Die Farbe kommt überall aus `web/src/coverColor.js`: die Farbe, die
> man im Cover wirklich sieht, Grau bleibt grau, weiße Schrift ist immer lesbar (4,5:1). Flächen nehmen sie unverändert
> (`--ambient`, `--dd-tint`, `--head-tint`), statt sie je Stelle anders abzudunkeln. Helle Zeichen nehmen
> `--cover-accent`. Im großen Player ist `--accent` die Coverfarbe; die gewählte Akzentfarbe heißt dort `--theme-accent`.

## Overview

**Creative North Star: "Die Plattenhülle"**

MX Audio sieht aus wie das, was man in der Hand hält, wenn man ein Album hört: eine dunkle, warme Hülle, auf der das
Cover und die Schrift die Hauptrolle spielen. Die Oberfläche ist das Papier drumherum. Sie ist dunkel, weil man über
Stunden und oft nebenbei hört, und sie tritt zurück, sobald Musik läuft: Dann trägt die ganze App den Farbton des
Covers, das gerade spielt.

Die Typografie ist das Ausdrucksmittel. Fraunces, eine Serifenschrift mit optischer Größe, setzt Titel groß und eng
wie auf einem Plattencover; die kursive Fraunces betont das eine Wort, auf das es ankommt (die Hörzeit in der
Statistik, der Künstler unter einem Albumtitel). Daten wie Format, Abtastrate oder Wiedergaben stehen in einer
Monospace-Schrift, damit man sie als Messwerte erkennt.

Bedienteile sollen griffig und kräftig wirken: deutliche Flächen, klare Zustände, Knöpfe mit Gewicht. Heute sind
sie noch eher flach und zurückhaltend; neue und überarbeitete Teile gehen in die griffigere Richtung, ohne den
warmen, dunklen Grundton zu verlassen. Ausdrücklich unerwünscht sind die Merkmale zusammengeklickter
KI-Oberflächen und ein heller Standard.

**Key Characteristics:**
- Dunkel und warm, alle Flächen aus einem Farbton abgeleitet, der vom laufenden Cover kommt
- Cover groß, mit echter Tiefe; Titel in voller Display-Größe
- Fraunces für Überschriften, kursiv für die Betonung; Instrument Sans für Text; JetBrains Mono nur für Daten
- Das Klangbalken-Motiv aus dem M im Icon als einziges wiederkehrendes Ornament
- Akzentfarbe sparsam: Abspielen, aktiver Zustand, Herz

## Colors

> **Stand 23.11.2026: Palette von Spotify-Desktop.** Die allgemeine Oberfläche hat feste Werte und keinen Farbton
> mehr (Beige, Creme, Bernstein und Braun sind entfallen). Hintergrund `#000000`, Flächen `#121212`, erhöhte
> Flächen und Menüs `#1f1f1f` bis `#282828`, Hover `#2a2a2a`, Auswahl `#333333`, Linien `rgba(255,255,255,.1)`.
> Text `#ffffff`, Zweittext `#b3b3b3`, gedämpft `#a7a7a7`, deaktiviert `#6a6a6a`. Akzent `#1ed760` (Hover
> `#3be477`) mit schwarzer Schrift darauf. Die Tokens stehen in `:root` in `web/src/styles.css`
> (`--bg`, `--panel`, `--panel-2`, `--raised`, `--hover`, `--select`, `--line`, `--ink`, `--dim`, `--faint`,
> `--off`, `--accent`, `--accent-hover`, `--on-accent`). Nur der große Player (`.np`) und die Köpfe der Album- und
> Playlistseiten rechnen weiter aus der Farbe des Covers (`--cover-…`, `tint.js`); `--hue` und `--sat` sind nur noch
> deren Eingabe. Wo der Text unten von „Ein Farbton“ spricht, gilt das hier.

### Primary
- **Grün-Akzent** (green-accent): Abspielknöpfe in Listen und Köpfen (schwarzes Symbol), gedrückte Knöpfe,
  Fokusrahmen, aktiver Zustand. Der Play-Kreis in der unteren Leiste bleibt weiß. Die Akzentfarbe ist in den
  Einstellungen wählbar (Speicherschlüssel `musikapp.accent`); Grün ist nur der Standard, eine gespeicherte Wahl
  bleibt erhalten. Läuft ein Titel, ersetzt die Farbe seines Covers den Akzent im großen Player; auf hellen Farben
  steht schwarze, auf dunklen weiße Schrift (mindestens 4,5:1).
- **Orange der Marke** (amber-mark): #D97757, nur App-Icon und Marke (`branding/`, `build/`, Android-Symbole), nicht
  Teil der Oberfläche.

### Secondary
- **Mitternachtsblau** (midnight-accent) und **Waldgrün** (forest-accent): Akzente der beiden anderen Farbschemata
  (Standard, Mitternacht, Wald). Die Schemata ändern nur Akzent und die Grundfarbe des großen Players ohne Cover.

### Neutral
- **Schwarz** (sleeve-black, sleeve-deep): Seitengrund und Leiste oben. **Fläche** (panel): Seitenleiste, Inhalt, rechte
  Spalte. **Erhöht** (panel-raised, raised-menu): Menüs, Suchfeld, Kacheln, sekundäre Knöpfe. **Hover** und
  **Auswahl**: Zeilen und Einträge.
- **Linie** (line): Trennlinien. **Feldrand** (field-line): Rand von Eingabefeldern.
- **Weiß** (paper-ink): Haupttext. **Gedämpft** (dim-ink, faint-ink): Nebentext und Hinweise (mindestens 4,5:1 auf
  `#121212`). **Deaktiviert** (off-ink): nur für nicht bedienbare Teile.
- **Gut** (good) und **Schlecht** (bad): Erfolg und Fehler, nie als Schmuck; Fehler bleibt in Korallrot.

### Named Rules
**The Fixed Palette Rule.** Neue Flächen und Schriften nehmen die Tokens oben, keine eigenen Hex-Werte und keine
warmen Töne. Nur der große Player und die Köpfe der Seiten tragen die Farbe des Covers.

**The Neutral Head Rule.** Der Kopf einer Album- oder Künstlerseite färbt sich nicht nach dem Cover dieser Seite;
die Farbe kommt nur vom laufenden Titel.

**The Fixed Mix Exception.** Die Zeichen der Mixe tragen feste Farben (Rot, Bernstein, Blau, Grün, Creme; Cover, nicht Oberfläche), damit
man jeden Mix wiedererkennt. Diese Ausnahme gilt nur dort.

## Typography

**Display Font:** Fraunces Variable (mit Georgia)
**Body Font:** Instrument Sans Variable (mit system-ui)
**Label/Mono Font:** JetBrains Mono Variable (mit ui-monospace)

**Character:** Eine weiche, ausdrucksstarke Serife für alles, was man liest wie auf einem Cover, dazu eine nüchterne
Grotesk für die Bedienung. Die Kursive mit der verspielten „WONK“-Achse ist das Gewürz, nicht das Gericht.

### Hierarchy
- **Display Sleeve** (400, clamp 2.6–5.4rem, 0.95): Albumtitel im Kopf der Albumseite. Titel über 34 Zeichen
  bekommen eine kleinere Stufe (clamp 2.1–3.4rem), damit sie nicht über vier Zeilen laufen.
- **Display** (400, clamp 2–3.4rem, 1.05): Köpfe von Playlist-, Künstler- und Genreseiten.
- **Lead** (400, clamp 2–3.6rem, 1.05): Die eine Aussage einer Seite, mit dem betonten Teil kursiv in Akzentfarbe.
- **Title** (500, 1.5rem, 1.2): Abschnittsüberschriften („Mixe für dich“, „Mehr von …“).
- **Body** (400, 15px, 1.5): Text und Listen; Seiteninhalt höchstens 76rem breit.
- **Label** (600, 0.9rem): Knöpfe und Reiter.
- **Data** (400, 0.82em, Mono): Format, kHz, Bit, Dauer, Zähler, Album-Fakten; mit gleich breiten Ziffern.

### Named Rules
**The Italic Emphasis Rule.** Pro Ansicht wird höchstens ein Begriff kursiv in Akzentfarbe gesetzt. Er ist das, was
man aus der Ansicht mitnehmen soll.

**The Mono Means Measurement Rule.** Monospace nur für Messwerte und Daten, nie als Stilmittel für „Technik“.

## Layout

Links eine Seitenleiste mit den Bereichen (13,5rem, einklappbar mit Strg+B), rechts der Inhalt auf einer Bühne, die
die Seite scrollt, unten fest die Player-Leiste. Rechts kann eine Songtext-Spalte (18–24rem) dazukommen.

Seiten gliedern sich in einen Kopf und Abschnitte darunter. Raster für Cover wachsen mit dem Fenster
(Spalten ab 9,5–13rem). Die Albumseite wird ab 1500px zweispaltig: links Cover und Kopf, die nur neben der
Titelliste stehen bleiben, rechts die Titel.

Unter 760px (Handy, Android-App) verschwindet die Seitenleiste; eine Leiste unten führt durch Entdecken,
Bibliothek, Statistik und Anfragen, und das Cover der Albumseite steht groß über dem Titel. Das kleinste
Programmfenster ist 980 × 640.

## Elevation & Depth

Tiefe entsteht vor allem durch Tonwerte: Seitengrund, Fläche und erhabene Fläche liegen wenige Prozent Helligkeit
auseinander. Echte Schatten gibt es nur für Dinge, die über der Seite liegen oder liegen sollen: Cover, Menüs,
Dialoge, der schwebende Abspielknopf.

### Shadow Vocabulary
- **Hüllenschatten** (`box-shadow: 0 30px 60px -30px rgb(0 0 0 / 0.9)`): das große Cover im Albumkopf; im großen
  Player dasselbe mit reinem Schwarz.
- **Menüschatten** (`box-shadow: 0 18px 40px -12px #000`): aufklappende Menüs.
- **Seitenfensterschatten** (`box-shadow: 0 24px 60px -12px #000`): die Warteschlange, die über dem Inhalt aufgeht.
- **Dialogschatten** (`box-shadow: 0 40px 100px -20px #000`): die Schnellsuche (Strg+K).
- **Knopfschatten** (`box-shadow: 0 8px 18px -6px #000`): der Abspielknopf, der auf Mix-Kacheln erscheint.

### Named Rules
**The Offset Shadow Rule.** Schatten fallen nach unten und sind weich. Farbige Lichthöfe ohne Versatz sind Schmuck
und gehören nicht in die App.

## Shapes

Weich gerundet, nie pillenförmig: Knöpfe und Felder 8px, Bereiche der Seitenleiste 10px, große Flächen wie die
Auswahlleiste 12px, Cover 8px (im Albumkopf 6px). Kreise nur für Symbolknöpfe und den Abspielknopf. Die Säulen der
Statistik sind oben 4px gerundet.

Das wiederkehrende Ornament sind elf Klangbalken (9 breit, Abstand 16, voll gerundet): im Icon als M, in den
Mix-Zeichen als Herz, Flamme, Welle, Sonne und Durcheinander.

## Components

### Buttons
- **Shape:** 8px gerundet, Schrift 600.
- **Primary:** Grün-Akzent mit schwarzer Schrift (0.6rem 1.25rem); einmal pro Ansicht für die Hauptaktion
  („Abspielen“).
- **Secondary:** erhabene Fläche mit Linie als Rand (0.55rem 1.1rem) für weitere Aktionen.
- **Ghost:** ohne Fläche, für leise Aktionen in Leisten.
- **Icon:** 36px Kreis, gedämpfte Farbe, leuchtet im aktiven Zustand.
- **Play:** 42px Kreis in Akzentfarbe, im großen Player größer.
- **Hover / Focus:** Flächen werden heller; Tastaturfokus immer als 2px-Rahmen in Akzentfarbe mit 2px Abstand.

### Cards / Containers
- **Corner Style:** Cover 8px, sonst keine Kartenflächen: Album-, Künstler- und Playlistkarten sind Cover mit Text
  darunter, ohne Rahmen.
- **Kacheln mit Fläche:** Genres (erhabene Fläche, 10px) und die Mix-Zeichen (feste Farbflächen, 8px).

### Inputs / Fields
- **Style:** Fläche als Grund, Feldrand als Rand, 8px gerundet.
- **Focus:** Akzentfarbe als Rand und Fokusrahmen.

### Navigation
- **Seitenleiste:** Einträge mit Symbol und Text, gedämpft; der aktive Eintrag in Papierweiß, darunter gleitet eine
  Markierung von Eintrag zu Eintrag. Gruppen mit kleinen Überschriften (Bibliothek, Gemeinsam, Streaming).
- **Reiter:** Gruppe auf einer Fläche mit Linie, der gedrückte Reiter in Papierweiß mit dunkler Schrift.
- **Handy:** Leiste unten mit vier Bereichen.

### Plattenhülle (Signature)
Der Kopf der Albumseite: Cover bis 21rem mit Hüllenschatten, daneben der Titel in Display Sleeve, darunter „von“ und
der Künstler kursiv in Akzentfarbe, eine Zeile Fakten in Mono („Album · 2017 · 10 Titel · 35 Min.“) und die Quelle
(„Originaldatei · FLAC · 44,1 kHz“ oder „Von Spotify“). Kein Kasten drumherum.

### Titelliste
Zeilen mit Nummer, optional kleinem Cover, Titel und Künstler, Dauer in Mono, Herz und Menü. Ein Mausklick wählt
aus, Doppelklick spielt; Strg und Umschalt erweitern die Auswahl, die dann eine Leiste mit gemeinsamen Aktionen
unten an der Liste zeigt. Pfeiltasten wandern von Titel zu Titel.

## Do's and Don'ts

### Do:
- **Do** neue Farben aus den Tokens nehmen (The Fixed Palette Rule).
- **Do** Cover groß zeigen und ihnen den Hüllenschatten geben, wo sie eine Seite anführen.
- **Do** pro Ansicht eine Hauptaktion in Grün-Akzent, alles andere sekundär oder ohne Fläche.
- **Do** Messwerte in Mono mit gleich breiten Ziffern setzen.
- **Do** neue Bedienteile griffig und kräftig gestalten: deutliche Flächen, klare Zustände, sichtbarer Fokus.
- **Do** auf dem Handy (unter 760px) prüfen: kein seitliches Überlaufen, Tippflächen mindestens 44px.

### Don't:
- **Don't** Farbverläufe, Milchglas, lila auf Schwarz, Lichthöfe ohne Versatz oder Emojis als Symbole verwenden.
- **Don't** einen hellen Standard einführen; MX Audio bleibt dunkel.
- **Don't** eine Überschrift mit einem kleinen Etikett darüber versehen; die Überschrift trägt sich selbst.
- **Don't** den Kopf einer Seite in der Farbe ihres eigenen Covers färben (The Neutral Head Rule).
- **Don't** Monospace als Stilmittel einsetzen, wo keine Daten stehen.
- **Don't** Pillenformen oder farbige Ränder links an Listen und Karten.
