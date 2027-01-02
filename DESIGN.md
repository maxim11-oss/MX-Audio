---
name: MX Audio
description: Musikplayer für den eigenen Jellyfin-Server, dunkel und Spotify-nah, mit Grün als Akzent
colors:
  bg: "#000000"
  panel: "#121212"
  panel-2: "#1f1f1f"
  raised: "#282828"
  hover: "#2a2a2a"
  line: "rgba(255,255,255,0.1)"
  field-line: "#7c7c7c"
  ink: "#ffffff"
  dim: "#b3b3b3"
  faint: "#a7a7a7"
  accent: "#1ed760"
  accent-hover: "#3be477"
  on-accent: "#000000"
  on-ink: "#000000"
  good: "#1ed760"
  bad: "#ff7a66"
  ambient: "#4a4a4a"
typography:
  display:
    fontFamily: "'Instrument Sans Variable', system-ui, sans-serif"
    fontWeight: 700
    note: "--display ist gleich --body; Überschriften fett (700), überall gleich"
  scale:
    note: "--fs-2xs 11px, --fs-xs 12px, --fs-s 13px, --fs-m 14px, --fs-base 15px, --fs-l 16px, --fs-xl 18px, --fs-2xl 20px"
  body:
    fontFamily: "'Instrument Sans Variable', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'Instrument Sans Variable', system-ui, sans-serif"
    fontSize: "var(--fs-m)"
    fontWeight: 600
  data:
    fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace"
    fontSize: "0.82em"
    fontWeight: 400
rounded:
  scale: "--r-bar 2px, --r-row 4px, --r-cover 6px, --radius 8px, --r-sheet 12px, --r-pill 999px"
  bar: "2px bis 4px"
  surface: "8px"
  sheet: "12px"
  pill: "999px"
  round: "50%"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.pill}"
    padding: "0.6rem 1.25rem"
  button-secondary:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0.55rem 1.1rem"
  button-ghost:
    textColor: "{colors.dim}"
    rounded: "{rounded.pill}"
  button-play:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.round}"
  tab-pressed:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
---

# Design System: MX Audio

Dieses Dokument beschreibt, was der Code heute tut (Stand 1.1.2027). Wo es dem Code widerspricht, gilt der Code;
Änderungen am Aussehen werden zuerst hier und in `audit-2/design-vorschlag.md` besprochen, nicht nebenbei gemacht.

## Overview

MX Audio sieht aus wie ein dunkler Streamingdienst nach dem Vorbild von Spotify: schwarzer Grund, abgerundete
dunkle Flächen, weißer Text, Grün als einziger Akzent. Das steht auch so in den Kopfkommentaren der Stylesheets
(`styles.css`, `spotify-desktop.css`, `stats-spotify.css`, `profile-spotify.css`, `size-*.css`). Cover und
Schrift tragen die Seite; die Oberfläche tritt zurück, sobald Musik läuft.

Farbe kommt aus den Covern, aber nie unter der ganzen App (siehe „Grund: reines Schwarz“): Cover färben den großen Player (`.np`), Mini-Player, die Köpfe von Album, Playlist, Künstler,
Profil und Statistik, das Top-Ergebnis der Suche, Genre-Kacheln und Mixe. Text, Knöpfe und Links bleiben weiß, grau
oder grün, nie in Coverfarbe.

Das Aussehen entsteht in Schichten, die nach Gerät getrennt sind: `styles.css` (Basis), `phone.css` und
`player-phone.css` (Handy, unter 761 px), `tablet.css` (Klasse `html.touch` ab 761 px), `desktop.css`,
`spotify-desktop.css`, `size-*.css` (PC, Maße wie Spotify). Die Ladereihenfolge steht in `web/src/main.jsx` und
darf nur mit einem Vergleich der berechneten Stile geändert werden (`test/ui/styleSnapshot.mjs`,
`test/ui/pageSnapshot.mjs`). Zuletzt laden die Schichten vom 21.12.2026: `konzept/*.css` (Hülle), danach je Bereich
`start-plus.css`, `freunde-plus.css`, `songtext-plus.css`, `kuenstler-plus.css`, `bibliothek-plus.css` (`stats-plus.css`
und `dna.css` bei ihren Seiten). Sie verfeinern das Aussehen, ohne den Aufbau zu ändern, und bleiben auf den eigenen
Bereich begrenzt: Eine Regel für `.mix-art` ohne Vorsatz trifft auch die Bilder der Playlists.

Ausdrücklich unerwünscht: heller Standard, Milchglas, Lichthöfe, Emojis als Symbole, neue Effekte ohne Anlass.

## Colors

Alle Tokens stehen in `:root` in `web/src/styles.css`.

- **Flächen:** `--bg` `#000000` (Grund; `--deep` ist derselbe Wert und wird noch an 14 Stellen gelesen), `--panel`
  `#121212`, `--panel-2` `#1f1f1f`, `--raised` `#282828` (Menüs, erhöhte Flächen), `--hover` `#2a2a2a`,
  `--line` `rgba(255,255,255,0.1)`, `--field-line` `#7c7c7c` (Rand von Eingabefeldern).
- **Text:** `--ink` `#ffffff`, `--dim` `#b3b3b3` (Nebentext), `--faint` `#a7a7a7` (kaum dunkler als `--dim`).
- **Akzent:** `--accent` `#1ed760` (Hover `--accent-hover` `#3be477`, Schrift darauf `--on-accent` `#000000`;
  `--on-ink` `#000000` ist die Schrift auf weißer Fläche, also auf dem gewählten Reiter oder Chip),
  `--channel` (= `--accent`, für Hauptknöpfe), `--good` `#1ed760`, `--bad` `#ff7a66`. Der Akzent ist in den
  Einstellungen wählbar (`musikapp.accent`, gesetzt über `theme.js`); drei Schemata (Standard, Mitternacht,
  Wald) ändern nur Akzent und die Grundfarbe des Players ohne Cover.
- **Feste Werte:** `--white-07`, `--white-10`, `--white-30` (Weiß mit Deckkraft), `--fixed-panel` `#121212`,
  `--fixed-raised` `#282828`, `--fixed-dim` `#b3b3b3`, `--bad-solid` `#e22134`. Anders als `--panel`, `--raised`,
  `--dim` und `--line` werden sie nirgends getönt. `--tint-none` `#3a3a3a` ist der Rückfall der Seitentönung.
- **Tönung am PC:** `size-color.css` überschreibt am PC (`html:not(.touch)`, ab 761 px) Flächen, `--dim`, `--faint` und
  `--line` mit leicht getönten Werten aus `--cover-hue` (`--tone-h`, `--tone-s`); `--bg` bleibt `#000`. Auf
  Touch-Geräten über 760 px gelten stattdessen die Werte aus `desktop.css` (eine Stufe heller).
- **Cover:** `--cover-hue`, `--cover-sat`, `--cover-accent`, `--cover-ambient` kommen aus `coverColor.js`; der große
  Player setzt daraus `--hue`, `--sat`, `--accent`, `--ambient`, `--bg`, `--panel`, `--panel-2` neu. Köpfe von Album-
  und Playlistseiten nutzen `--head-tint` (Handy) und `--dd-tint` (PC), die Statistik `--sx-tint`, das Profil
  `--px-tint`. Weiße Schrift auf diesen Farben bleibt lesbar (4,5:1).
- **Schrift auf dem Licht:** Unter 761 px sind `--dim` und `--faint` innerhalb von `.shell` heller (`#c6c6c6`, `#bdbdbd`,
  `licht.css`), damit sie auch auf hellen Coverfarben 4,5:1 halten.
- Das Orange der Marke (`#D97757`) steht nur im App-Icon, nicht in der Oberfläche. Die Zeichen der Mixe tragen
  feste Farben (Cover, nicht Oberfläche); dahinter liegt abgedunkelt ein Cover aus dem Mix, jeden Tag ein anderes.
- **Fehler:** Schrift und Symbole in `--bad`, Hinweisflächen mit 14 % davon (`color-mix`), volle Flächen (Löschen
  bestätigen) in `--bad-solid`. Keine weiteren Rottöne; `#ff5a5f` in `theme.js` ist eine wählbare Akzentfarbe.

Noch offen: `--faint` gegen `--dim` (am PC getönt deutlich verschieden, an `:root` fast gleich).

### Grund: reines Schwarz

Der Grund der App ist auf allen Geräten `#000`. Am PC sind auch Titelleiste, Seitenleiste, Inhalt, rechte Spalte und
Player-Leiste `#000`, getrennt nur durch Abstand und eine feine Linie (`size-color.css`). Am Tablet stehen die Spalten in
`#121212` auf Schwarz (`desktop.css`). Kein Licht, keine Tönung und kein durchscheinendes Weiß
unter ganzen Flächen: Das gab es in 0.10.24 (`Licht.jsx`), machte das Schwarz grau und wurde auf Wunsch des Besitzers
zurückgenommen. Coverfarbe steht nur im Verlauf oben auf der Seite (`wumms.css`), in Köpfen, im Mini-Player und im großen
Player. Karten sind durchscheinendes Weiß (8,5 %).

### Coverfarbe auf Flächen

- **Top-Ergebnis:** Die Karte steht ganz in der gemessenen Farbe des Covers (`useTint`), Nebentext darauf Weiß mit 86 %.
  Ein Treffer ohne Bild bleibt neutral.
- **Genre-Kacheln:** Fläche in der Farbe eines Covers aus dem Genre (`GenreTiles` in `HomeShelf.jsx`), weiße Schrift.
- **Mixe:** Ein echtes Cover bringt nur seine Helligkeit mit und nimmt den festen Ton des Mixes an, darüber deckt der Grund
  des Mixes zu 82 %. So bleibt das Zeichen auch vor einem weißen Cover klar (rotes Herz 3,9:1).
- **Köpfe am PC** laufen rechts vor der Scrollleiste aus, statt dort mit einer Kante zu enden. Das Künstlerfoto bleibt
  bis zur Scrollleiste voll stehen.

## Typography

Instrument Sans Variable für Text, JetBrains Mono Variable für Messwerte (Format, kHz, Dauer, Zähler). Fraunces
ist seit dem 9.12.2026 entfernt (Beschluss des Besitzers, Variante A).

- **Überschriften:** `--display` ist gleich `--body` (nur noch ein Name, damit die Stellen nicht umgeschrieben
  werden müssen). Die wichtigsten Überschriften stehen auf allen Geräten fett (700) mit `letter-spacing: -0.02em`,
  die Regel steht am Ende von `styles.css` und gilt ohne Medienbedingung (`letter-spacing: -0.02em` nur bei den
  großen Überschriften ab etwa 1,2 rem, kleine Labels wie `.set-body h3` bleiben normal). Nur `.album-by`
  (500, Name 700) ist am PC in `desktop.css` fetter als am Handy (400, Name 600). Es gibt keine
  `font-variation-settings` mehr.
- **Body:** 15 px, Zeilenhöhe 1.5.
- **Leiter:** Schriftgrößen bis 20 px nur aus den Tokens in `styles.css`: `--fs-2xs` 11, `--fs-xs` 12, `--fs-s` 13,
  `--fs-m` 14, `--fs-base` 15, `--fs-l` 16, `--fs-xl` 18, `--fs-2xl` 20 px. Keine Zwischenwerte wie 0.82 oder 0.9 rem
  (am 1.1.2027 alle auf die nächste Stufe gelegt). Größere Überschriften und `clamp()`-Größen setzen ihre Größe
  selbst. Ausgenommen sind der Rückblick (`wrapped/`, `stat-story.css`, `stats-recap.css`) und `error-boundary.css`.
- **Mono** nur für Messwerte und Daten, mit gleich breiten Ziffern.

## Layout

PC: links eine Seitenleiste (Bereiche, angeheftete Alben und Playlists, mit Strg+B schmal oder breit), in der Mitte
der Inhalt auf einer abgerundeten Fläche (8 px Abstand, 8 px Radius), rechts „Läuft gerade“, Songtext
oder Warteschlange, unten die Player-Leiste. Kleinstes Fenster 980 × 640.

Unter 761 px (Handy, Android-App): Leiste unten (Start, Suche, Bibliothek), Menü über das Konto-Zeichen oben links.
Hinter Symbolen und Namen dieser Leiste ist der Verlauf deckend, erst darüber läuft er aus. Hinweise (`toast.js`) sind am Handy so
breit wie der Mini-Player und stehen direkt darüber. Auswahlfenster kommen dort als Blatt von unten (`PlaylistSheet`).
Tablets (Touch, ab 761 px) zeigen die PC-Anordnung mit Touch-Maßen (`tablet*.css`, Klasse `html.touch`).

Die Startseite staffelt ihre Reihen nach Größe (Mixe, groß, mittel, klein; `Shelf size` in `HomeShelf.jsx`). Am Handy sind
Mix-Kacheln 45 % der Breite groß, der dritte Mix lugt hervor.

## Elevation & Depth

Tiefe entsteht über Tonwerte. Schatten nur für Dinge, die über der Seite liegen: Cover im Albumkopf, Menüs, Dialoge,
Warteschlange, der Abspielknopf auf Mix-Kacheln. Sie fallen nach unten und sind weich; am PC trennt eine feine
Innenlinie (`inset 0 0 0 1px`, 6 % Weiß) die Spalten.

## Shapes

Ecken nur aus den Tokens in `styles.css`: `--r-bar` 2, `--r-row` 4, `--r-cover` 6, `--radius` 8, `--r-sheet` 12 px,
`--r-pill` 999 px, dazu 50 % für Kreise. Dünne Balken dürfen halbe Höhe nehmen (1 oder 3 px). Fortschrittsbalken 2 bis 4 px. Textknöpfe (`.primary`, `.secondary`, `.ghost`, `.pm-round`, `.eb button`,
`.px-outline`, `.follow`, `.pl-delete`, `.notice-action`; Schrift 600), Reiter und Chips sind Pillen (999 px). Karten, Felder,
Menüs und Hinweise 8 px (`--radius`), Listenzeilen und Kacheln (Titelzeilen, `side-link`, Warteschlange, `atp-row`, `quick-tile`) 4 px wie bei Spotify, Sheets und Dialoge 12 px, Kreise (50 %) für Symbol- und Abspielknöpfe.
Cover behalten ihre Radien (4 bis 6 px je Stelle), ebenso Chatblasen und Balken in Diagrammen. Die Fehlerseite
(`error-boundary.css`) behält ihre Rückfallwerte, damit sie ohne Stylesheet lesbar bleibt. Runde Eingabezeilen
(Antwort an Freunde, Reaktionen im Chat) sind Pillen; das mehrzeilige Chatfeld behält 22 px.

## Components

- **Buttons** (`.primary`, `.secondary`, `.ghost`): Pille, Schrift 600, Hover nur über Farbe oder Helligkeit
  (Hauptknopf `brightness(1.08)`), keine Größenänderung. Primary: Akzent mit schwarzer Schrift, einmal je Ansicht
  für die Hauptaktion. Secondary: `--panel-2` mit Linie. Ghost: ohne Fläche, gedämpft. Die Sonderfamilien
  `.pm-round` (48 px), `.eb button` (44 px) und `.px-outline` (36 px, weißer Rand) haben dieselbe Schrift (600);
  Höhen bleiben je Stelle wie sie waren. Runde Symbolknöpfe und der Play-Kreis (Akzent, im großen Player größer)
  bleiben Kreise.
- **Fokus:** Tastaturfokus als 2 px Ring in `--channel` mit 2 px Abstand (`:focus-visible` in `styles.css`);
  Textfelder zeigen zusätzlich den Rand in Akzentfarbe. Auf Touch-Geräten sind Tippflächen mindestens 44 px.
- **Reiter und Chips** (eine Auswahl-Optik): Pille, Fläche `--panel-2` (Reiter-Gruppe `.tabs` mit Linie), der
  gewählte Eintrag weiß (`--ink`) mit schwarzer Schrift (`--on-ink`), Hover nur Farbe. Gilt für `.tabs` und
  `.tabs.shelf` (Bibliothek, Suche, Diskografie, Handy, Tablet, PC), `.chips button`, `.stat-chips button`,
  `.chip-action`, `.pl-chips` (Playlist-Vorschläge), die Reiter im großen Player (dort Strich in `--ink`) und den
  Reiterstrich der Warteschlange am PC. Grün steht nur für „spielt gerade“ und den Hauptknopf.
- **Karten:** Album-, Künstler- und Playlistkarten sind Cover mit Text darunter; Kacheln (Genres, `.quick-tile`,
  Mixe) mit Fläche.
- **Titelliste:** Zeilen mit Nummer, kleinem Cover, Titel und Künstler, Dauer in der Textschrift mit gleich breiten
  Ziffern (auch in der Warteschlange), Herz und Menü. Klick wählt,
  Doppelklick spielt, Strg und Umschalt erweitern die Auswahl, Pfeiltasten wandern.
- **Statistik und Freunde:** Vorn stehen nur Minuten, Top-Titel, Top-Künstler und Top-Alben, ohne Kästen
  (`stats-tops.css`), alles Weitere darunter. „Alle anzeigen“ ist eine eigene Seite im Zurück-Stapel. Wiedergaben heißen
  „11 Mal“ (`timesText`), nie mit Malzeichen. Die Spalte der Freunde am PC bleibt beim Scrollen stehen und lässt sich bis
  auf die Profilbilder einklappen. Der grüne Ring um ein Profilbild heißt: hört gerade.
- **SongDNA-Netz:** Das Mausrad scrollt die Seite; Umschalt + Rad oder seitliches Wischen schiebt das Netz.
- **Seitenleiste:** Einträge mit Symbol und Text, gedämpft; aktiver Eintrag weiß.

- **Wochen-, Monats- und Jahresrückblick** (`StatStory.jsx`, `Recap.jsx`, `wrapped/`). Eigene Bildsprache, gilt nur
  dort. Woche und Monat schalten im Rückblick zwischen laufendem und vorigem Zeitraum um, das Vorjahr hat in der
  Jahresansicht einen eigenen Einstieg (ab 1.1.2027). Auf fast schwarzem Grund
  bewegen sich farbige Höhenlinien mit feinen Säumen und Filmkorn. Beim Wechsel verformt sich das Feld. Eine Welle
  wechselt die Farbskala. Der Text steht in der ruhigen Fläche, in Archivo mit variabler Breite. Hochkant wandert
  er unter das Motiv, quer bekommt er eine eigene Spalte. Vorlesetexte behalten auch lange Namen vollständig.
  - Die Woche beginnt mit sieben kurzen Impulsen und der Kalenderwoche. Im Monat umschließt eine Schleife das
    MX-Zeichen. Die Woche hat sieben Pegel, der Monat einen Kalender mit den tatsächlichen Hörtagen.
  - Im Jahr öffnet sich ein Globus. Die Titel laufen als Hüllenstapel, die Künstler als Sammelkarten aus einer
    aufreißenden Folie. Platz eins und Rangliste gehören zusammen. Quer bleiben die übrigen Künstler im Fächer liegen.
    Hörtage, Serie, stärkster Wochentag und Genre erscheinen, wenn die Statistik sie liefert.
  - Jede Wiedergabe am Rekordtag bekommt einen Ring um die Hülle. Ab dem Monat zeigt ein gemeinsamer Gipfel
    die Hörzeit je Person. Im Jahr kommen die Inselkarte für den eigenen Künstleranteil, der Serverglobus mit
    Landflächen nach Hörzeit und die verdeckte Produktionskarte aus der SongDNA dazu. Nur bestätigte Titel zählen.
    Das Programm steht beim Start fest. Namen stehen nur in der App, gespeicherte Gruppenbilder bleiben namenlos.
    In den Chat-Rückblick kommen nur eigene Daten.
  - Jede Szene hat einen Höhepunkt (`hits` in `scenes.js`). Dort läuft eine Druckwelle durch das Farbfeld, Funken
    fliegen und das Motiv federt kurz nach. Große Zahlen laufen als Rollenzähler ein, Titel Buchstabe für Buchstabe.
    Danach muss der Text ruhig stehen. Feiner Staub im Hintergrund bleibt schwächer als jede Schrift.
  - In `scenes.js` stehen Datenbedingung, Vorlesetext, Feldform, Zeichenfunktion, Dauer und Farben je Szene.
    Fehlende Daten lassen keine Lücken. Eine Schallplatte ersetzt fehlende Bilder. Bei reduzierter Bewegung steht das
    Endbild sofort. Ohne WebGL oder bei Kontextverlust zeichnet Canvas 2D die Konturen. Nur die Bewegung darf bei
    langsamen Geräten Auflösung verlieren.
  - Einstiege, Teilen und Chat verwenden die Farben des Rückblicks. Speichern und Jahresposter folgen der Ansicht
    (quer 1920 × 1080, hochkant 1080 × 1920). Die Chatkarte entsteht aus der Hochkantvorschau. Beim Abspielen
    eines geteilten Jahres stehen der Name des Freundes und neutrale Texte im Bild.

## Do's and Don'ts

- **Do** neue Farben aus den Tokens nehmen, wiederkehrende Werte als Token in `styles.css` anlegen.
- **Do** je Ansicht eine Hauptaktion in Akzentgrün, alles andere sekundär oder ohne Fläche.
- **Do** am Handy (unter 761 px) prüfen: kein seitliches Überlaufen, Tippflächen mindestens 44 px.
- **Do** Aussehen je Gerät in der zuständigen Datei ändern und mit den Schnappschüssen vergleichen.
- **Don't** Verläufe als Schmuck, Milchglas, Lichthöfe ohne Versatz oder Emojis als Symbole.
- **Don't** einen hellen Standard einführen; MX Audio bleibt dunkel.
- **Don't** Überschriften mit einem kleinen Etikett darüber versehen. Die Art der Seite (Album, Single, EP, Playlist,
  Künstler, Genre) steht vorn in der Metazeile darunter, getrennt mit „·“.
- **Do** am Handy beim Zurück die Seite bewegen (`backMotion.js`): Sie folgt dem Finger bis 90 % Größe, dahinter steht die
  echte vorige Seite, dann fliegt das Cover in seine Karte oder die Seite gleitet weg. Am PC und Tablet nicht.
- **Don't** Hover-Bewegung per `scale()`; Zustände zeigen sich über Farbe oder Helligkeit, auch bei `top-home` und den
  Play-Knöpfen der Leiste (seit 1.1.2027). Die laufende Songtextzeile am Handy wächst auf 1,08 (`player-phone.css`), das
  ist Hervorhebung, kein Hover. Gehobene Einträge beim Ziehen dürfen leicht wachsen.
- **Don't** Schriftgrößen oder Ecken als freie Zahl setzen, wo es eine Stufe gibt. Großbuchstaben-Etiketten nur in
  der Kopfzeile des großen Players am Handy (wie Spotify).
