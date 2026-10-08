# Musikapp

Desktop-Musikplayer für deinen Jellyfin-Server. Kein Spotify-Streaming, keine Werbung.

## Starten

Unter Windows: Doppelklick auf `start.bat`. Beim ersten Mal installiert es alles automatisch.

Oder von Hand:

1. Node.js installieren (nodejs.org, LTS-Version)
2. In diesem Ordner im Terminal:

       npm install
       npm start

3. Beim ersten Start: Adresse deines Jellyfin-Servers (z. B. http://192.168.1.50:8096), Benutzername und Passwort eingeben.

Als Programm bauen (Windows-Installer): `npm run dist`

## Was drin ist

- Bibliothek nach Alben und nach Künstlern, Wiedergabelisten und Suche aus Jellyfin
- Warteschlange (springen, Titel entfernen), Zufall, Wiederholen
- 10-Band-Equalizer mit Presets, der Pegel wird automatisch abgesenkt, damit nichts übersteuert
- Suche in Titel, Künstler und Album
- Gespielte Titel werden an Jellyfin gemeldet (Wiedergabezähler)
- Live-Lyrics (aus Jellyfin) mit Vollbild-Ansicht
- Farbe wechselt mit dem Cover des laufenden Songs
- Playlist-Import: Spotify-Link oder CSV-Datei

## Tasten

- Leertaste: Wiedergabe / Pause
- Pfeil links / rechts: 5 Sekunden zurück / vor
- Strg + Pfeil links / rechts: voriger / nächster Titel
- Pfeil hoch / runter: Lautstärke
- Strg + F oder `/`: Suche

## Songtexte

Jellyfin liefert Lyrics, wenn neben der Musikdatei eine `.lrc`-Datei liegt (gleicher Name, z. B. `Song.mp3` und `Song.lrc`) oder die Lyrics in den Datei-Tags stehen. Nur `.lrc` ist zeitlich synchron (Karaoke-Effekt). Du brauchst Jellyfin 10.9 oder neuer.

## Playlist-Import

Die App liest nur Titel und Künstler und sucht sie in deiner Jellyfin-Bibliothek. Titel, die du nicht hast, werden als "Nicht vorhanden" markiert.

**CSV (am einfachsten):** Playlist mit Exportify (exportify.net) als CSV exportieren und in der App wählen.

**Spotify-Link (nur Desktop-App):**
1. Auf developer.spotify.com/dashboard eine App anlegen.
2. Redirect-URI eintragen: `http://127.0.0.1:8888/callback`
3. Die Client-ID in der App unter Einstellungen (Klick unten links auf den Server) eintragen.
4. Beim Import öffnet sich der Browser zum Spotify-Login.

Spotify ändert seine Schnittstelle manchmal. Wenn der Link-Import nicht klappt, nimm die CSV.

## Tests

    node test/lib.test.js

Der Ordner `test` enthält außerdem einen Jellyfin-Mock und einen Browser-Test (`e2e.js`, braucht Playwright).

## Aufbau

- `main.js` Fenster und Spotify-Import
- `preload.js` Brücke zwischen Fenster und App
- `src/app.js` Oberfläche und Logik
- `src/jellyfin.js` Jellyfin-API
- `src/audio.js` Player und Equalizer
- `src/lib.js` Helfer (CSV, Titel-Abgleich)
