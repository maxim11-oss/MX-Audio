# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Maxim und die Menschen mit einem Konto auf seinem Jellyfin-Server: Freunde und Familie, die die App über das
öffentliche Download-Repo installieren. Sie hören am eigenen PC Musik aus der gemeinsamen Bibliothek, oft nebenbei
und über Stunden, mit Maus und Tastatur. Die App ist nicht für fremde Jellyfin-Betreiber gedacht.

## Product Purpose

Musikapp ist ein Desktop-Musikplayer für den eigenen Jellyfin-Server. Sie soll die selbst gehostete Bibliothek so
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

## Operating Context

- Electron-Fenster unter Windows (mindestens 980 × 640), installiert per NSIS-Installer, mit automatischen Updates
  aus `maxim11-oss/musikapp-releases`.
- Läuft im Hintergrund weiter: Symbol neben der Uhr, Wiedergabeknöpfe in der Taskleisten-Vorschau, Medientasten,
  wahlweise Start mit Windows.
- Ein eingebauter Express-Server auf 127.0.0.1:4310 reicht Anfragen an Jellyfin, Last.fm, Lidarr, MusicBrainz,
  LrcLib und Spotify durch.
- Der Vergleich mit Freunden braucht ein Admin-Konto oder den kleinen Vergleichsdienst am Server (`social/`); die
  Hörstatistik braucht das Jellyfin-Plugin „Playback Reporting".
- Bedienung über Maus und Tastatur: Rechtsklick-Menüs, Ziehen und Ablegen, Tastenkürzel, Schnellsuche (Strg+K),
  Zoom mit Strg+Plus/Minus.

## Capabilities and Constraints

- Bereiche: Entdecken, Bibliothek (Alben, Künstler, Playlists, Favoriten), Statistik mit Freunden und Last.fm,
  Anfragen (Lidarr).
- Wiedergabe: Warteschlange mit Umsortieren, Radio, Zufall, Wiederholen, Schlaf-Timer, Klangregler, Lautstärke
  angleichen, mitlaufender Songtext, großer Player, Ruhemodus.
- Playlist-Import aus Spotify-Link, Datei (CSV, M3U, Text) oder eingefügtem Text; fehlende Titel bleiben als
  Platzhalter sichtbar.
- Einstellungen: Wiedergabe, Darstellung (drei Farbschemata), Programm, Konten.
- Die App speichert nur den Zugangsschlüssel von Jellyfin, nie das Passwort. Daten liegen in `%APPDATA%\musikapp`.
- Der Quellcode ist privat; öffentlich sind nur die Installer.
- **Herkunft:** `server/` und `web/src/` stammen aus dem Ultimate Hub. Musikapp ist inzwischen ein eigenes Produkt
  und darf vom Hub abweichen; Überbleibsel des Hubs dürfen entfernt werden.
- **Stand heute, nicht festgeschrieben:** Die Oberfläche ist durchgehend deutsch, und gebaut wird nur für Windows.
  Ob das so bleibt, ist offen.

## Brand Commitments

- Name: Musikapp.
- Stimme: deutsch, per Du, schlicht und sachlich; Fehlermeldungen sagen, was los ist und was hilft.
- Zeichen: die bernsteinfarbene Scheibe (`build/icon.svg`).

## Evidence on Hand

- Die laufende App und ihre Oberfläche in `web/src/`; Funktionsbeschreibung in `README.md`.
- Icon-Vorlagen in `build/`.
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
5. **Sich wie ein Windows-Programm benehmen.** Rechtsklick, Tastatur, Taskleiste und Hintergrundbetrieb
   funktionieren so, wie man es erwartet.

## Accessibility & Inclusion

Kein besonderer Bedarf der Nutzer bekannt und kein Standard festgelegt. Die Oberfläche hält sich bisher an
WCAG 2.1 AA als Richtschnur (Kontraste, Tastaturbedienung, weniger Bewegung auf Wunsch).
