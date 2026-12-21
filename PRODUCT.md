# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Maxim und die Menschen mit einem Konto auf seinem Jellyfin-Server: Freunde und Familie, die die App über das
öffentliche Download-Repo installieren. Sie hören am eigenen PC Musik aus der gemeinsamen Bibliothek, oft nebenbei
und über Stunden, mit Maus und Tastatur. Die App ist nicht für fremde Jellyfin-Betreiber gedacht.

Drei Arten zu hören, alle gleich wichtig:

- **Nebenbei im Hintergrund:** Fenster zu oder klein, gesteuert über Tasten und Taskleiste.
- **Ganze Alben bewusst:** ein Album auswählen, durchhören, Cover und Songtext ansehen.
- **Neues entdecken:** stöbern, Empfehlungen folgen, sehen, was die anderen hören, Fehlendes bei Lidarr anfragen.

Playlists und Mixe von Hand zu pflegen steht nicht im Vordergrund.

## Product Purpose

MX Audio (bis Oktober 2026 „Musikapp“) ist ein Desktop-Musikplayer für den eigenen Jellyfin-Server, auf Wunsch
ergänzt um Spotify. Sie soll die selbst gehostete Bibliothek so
angenehm nutzbar machen wie einen Streamingdienst, sodass niemand aus dem Kreis dafür die Jellyfin-Weboberfläche
oder einen fremden Dienst braucht. Gelungen ist sie, wenn sie der Ort ist, an dem diese Gruppe täglich Musik hört.

## Positioning

Vier Dinge zusammen, die andere Jellyfin-Clients so nicht bieten:

- **Ein richtiges Musikprogramm.** Ein eigener Desktop-Player auf dem Niveau eines Streamingdienstes, keine
  Medienserver-Oberfläche.
- **Die Originaldatei, unverändert.** Abgespielt wird ohne Umrechnen; der Klang hat Vorrang.
- **Gemeinsam hören auf dem eigenen Server.** Statistik, gemeinsamer Geschmack und was bei den anderen läuft, ohne
  Cloud-Dienst.
- **Alles an einem Ort.** Playlist-Import, Anfragen an Lidarr, Last.fm und Songtext sind eingebaut; man verlässt
  die App nicht.

**Messlatte:** Beim Aussehen und Bedienen ist Spotify das Vorbild (dunkel, Grün, Maße wie dort); bei Klangqualität,
Credits und Tiefe in den Daten Roon und Plexamp.

## Operating Context

- Electron-Fenster unter Windows, daneben auch unter Linux (mindestens 980 × 640), installiert per NSIS-Installer, mit automatischen Updates
  aus `maxim11-oss/musikapp-releases`. Das Electron stammt von castLabs (mit Widevine, für Spotify) und wird beim
  Bauen bei castLabs unterschrieben (VMP).
- Läuft im Hintergrund weiter: Symbol neben der Uhr, Wiedergabeknöpfe in der Taskleisten-Vorschau, Medientasten,
  wahlweise Start mit Windows.
- Ein eingebauter Express-Server auf 127.0.0.1:4310 reicht Anfragen an Jellyfin, Last.fm, Lidarr, MusicBrainz,
  LrcLib, Spotify und Apple Music (nur für fehlende Cover) durch. Auf Wunsch lauscht ein zweiter kleiner Server im
  Heimnetz (Port 4311) für die Fernbedienung vom Handy, nur mit geheimem Schlüssel im Link.
- Der Vergleich mit Freunden braucht ein Admin-Konto oder den kleinen Vergleichsdienst am Server (`social/`); die
  Hörstatistik braucht das Jellyfin-Plugin „Playback Reporting".
- Bedienung über Maus und Tastatur: Rechtsklick-Menüs, Ziehen und Ablegen, Tastenkürzel, Schnellsuche (Strg+K),
  Pfeiltasten und Mehrfachauswahl in Titellisten, Zoom mit Strg+Plus/Minus.
- Discord zeigt auf Wunsch, was läuft (über die lokale Discord-App und eine eigene Discord-Anwendung).

## Capabilities and Constraints

- Bereiche: Entdecken, Bibliothek (Alben, Künstler, Playlists mit Ordnern, Favoriten, Genres), Statistik mit Freunden und
  Last.fm, Anfragen (Lidarr), Spotify (nur am PC, mit Premium: eigene Playlists, Lieblingssongs, Alben, Suche).
- Wiedergabe: Warteschlange mit Umsortieren, Radio, Zufall, Smart Shuffle (Playlists mit Empfehlungen), Jam mit Freunden, private Sitzung, Wiederholen, Schlaf-Timer, Klangregler, Lautstärke
  angleichen, Überblenden und lückenlose Übergänge, mitlaufender Songtext, großer Player. Spotify-Titel
  laufen in derselben Warteschlange, aber an Klangregler und Überblenden vorbei.
- Alben filtern nach Genre, Jahrzehnt und Favoriten; mehrere Titel auswählen und gemeinsam einreihen, ablegen oder
  favorisieren.
- Playlist-Import aus Spotify-Link, Datei (CSV, M3U, Text) oder eingefügtem Text; fehlende Titel bleiben als
  Platzhalter sichtbar.
- Einstellungen: Wiedergabe, Darstellung (drei Farbschemata), Programm (Autostart, Updates, Discord-Status,
  Fernbedienung vom Handy), Konten (Jellyfin, Lidarr, Last.fm, Spotify).
- Die App speichert nur den Zugangsschlüssel von Jellyfin, nie das Passwort. Daten liegen in `%APPDATA%\musikapp`;
  Datenordner, Programmdatei und Kennung heißen nach der Umbenennung bewusst weiter „musikapp“, damit Updates und
  Anmeldungen erhalten bleiben.
- Der Quellcode ist öffentlich, die Installer liegen im Download-Repo.
- **Herkunft:** `server/` und `web/src/` stammen aus dem Ultimate Hub. MX Audio ist inzwischen ein eigenes Produkt
  und darf vom Hub abweichen; Überbleibsel des Hubs dürfen entfernt werden.
- **Stand heute, nicht festgeschrieben:** Die Oberfläche ist durchgehend deutsch. Gebaut wird für Windows und
  Android (Capacitor-App mit Android Auto, siehe README).

## Direction

Stand der Wünsche vom 9. Oktober 2026, ergänzt am 16. Oktober 2026 um das inzwischen Gebaute.

**Was heute stört:**

- Die App sieht noch nach einem ausgeschnittenen Teil des Hubs aus, nicht nach einem eigenen Programm.
- Start und Laden dauern, ebenso der Wechsel zwischen Ansichten (Reiter, in ein Album hinein und zurück).
- Dinge sind schwer zu finden: die Navigation oben mit Reitern und Unterreitern, die Suche, Funktionen in
  Menüs (Radio, Klangregler, Import, Schlaf-Timer) sowie Statistik und Freunde.
- Es fehlt Tiefe zur Musik.

**Reihenfolge:**

1. Aufbau und Navigation neu ordnen. Das kommt zuerst; alles andere baut darauf auf.
2. Aufräumen und polieren, bis sich das Vorhandene fertig anfühlt, einschließlich Tempo.
3. Besser entdecken: Empfehlungen, Mixe, Startseite.
4. Tiefe zur Musik, alle vier Teile gewünscht: Credits und Mitwirkende zum Anklicken, Künstlerseiten mit
   Biografie, Diskografie, ähnlichen Künstlern und dem, was in der Bibliothek fehlt, Stöbern nach Genre, Jahr
   und Label, sowie Klangdaten (Format, Auflösung, Dynamik, Signalweg).

**Spielraum:** Der Aufbau darf neu gedacht werden; die Funktionen bleiben. Das Aussehen folgt dem Spotify-nahen
Design (siehe Brand Commitments und `DESIGN.md`).

**Android:** Es gibt eine eigene App (Capacitor) mit derselben Oberfläche. Der Umbau darf einen schmalen
Bildschirm deshalb nicht verbauen. Andere Geräte (iPhone, Browser, Mac, Linux) sind nicht gewünscht.

**Seitdem gewünscht und gebaut (Oktober 2026):** Spotify als zweite Quelle, Überblenden und lückenlose Übergänge,
Genres und Filter, Mehrfachauswahl, Discord-Status und Fernbedienung vom Handy (die letzten fünf nach dem Vorbild
von Feishin).

**Nicht gefragt und deshalb nicht geplant:** mehr gemeinsame Funktionen über das Vorhandene hinaus, Offline-Titel,
Wahl des Ausgabegeräts.

## Freunde, Chat und Profil (November 2026)

Gemeinsames Hören geht jetzt weiter: Freundschaft nach Anfrage, Chat mit Text, Songs und Playlists (Klartext auf dem Server, mit Hinweis), Profil mit Lieblingssong, „Hört gerade“ und „Zuletzt gehört“ (aus, bis man es einschaltet). Playlist-Freigaben sind live und nur lesend. Der Vergleich und „Bei den anderen läuft“ bleiben für alle Konten wie bisher.

## Brand Commitments

- Name: MX Audio (früher Musikapp).
- Stimme: deutsch, per Du, schlicht und sachlich; Fehlermeldungen sagen, was los ist und was hilft.
- Wörter: „Titel“, nie „Song“ (auch Top-Titel, Lieblingstitel). „Songtext“ und „SongDNA“ bleiben. Anweisungen
  ohne „Tippe“ oder „Klicke“, damit sie am PC und am Handy stimmen.
- Zeichen (seit 22.11.2026): drei weiße Klangbalken, außen hoch, in der Mitte kurz, auf
  orangem Grund #D97757 (`branding/app-icon.svg`, gebaut aus `build/icon.svg`). Dasselbe Klangbalken-Motiv tragen die Zeichen der Mixe.
- Aussehen: dunkel, schwarzer Grund, Flächen in Grau, Grün als Akzent, nah an Spotify (siehe `DESIGN.md`). Das
  Cover liefert die Farbe nur für den großen Player und die Köpfe der Seiten. Als eigenes Programm erkennbar ist die App
  über Name, Zeichen und Inhalt.

## Evidence on Hand

- Die laufende App und ihre Oberfläche in `web/src/`; Funktionsbeschreibung in `README.md`.
- Icon-Vorlagen in `branding/` (Quelle) und `build/` (erzeugt mit `npm run icon`).
- Tests für Import und Abgleich: `npm test`.
- Es gibt keine Nutzerzahlen, Rückmeldungen Dritter, Presse oder Vergleichsmessungen. Künftige Arbeit darf
  nichts davon erfinden.

## Product Principles

1. **Die Musik zuerst.** Abspielen, Weiterhören und Finden haben Vorrang vor allem anderen; die Oberfläche tritt
   hinter Cover, Titel und Songtext zurück.
2. **Nichts am Klang verändern, was niemand verlangt hat.** Originaldatei als Normalfall; jede Klangveränderung
   ist eine bewusste Wahl des Hörers.
3. **Der eigene Server ist die Quelle.** Gemeinsames und Statistik entstehen aus den Daten der Gruppe, nicht aus
   einem fremden Dienst.
4. **In der App bleiben.** Was zum Musikhören gehört, wird eingebaut, statt auf andere Programme zu verweisen.
5. **Tiefe statt Breite.** Lieber mehr über die Musik wissen und zeigen, als weitere Dienste anzubinden.
6. **Sich wie ein Windows-Programm benehmen.** Rechtsklick, Tastatur, Taskleiste und Hintergrundbetrieb
   funktionieren so, wie man es erwartet.

## Accessibility & Inclusion

Kein besonderer Bedarf der Nutzer bekannt und kein Standard festgelegt. Die Oberfläche hält sich bisher an
WCAG 2.1 AA als Richtschnur (Kontraste, Tastaturbedienung, weniger Bewegung auf Wunsch).
