# Musikapp

Desktop-Musikplayer für deinen Jellyfin-Server. Es ist der Musikbereich des Ultimate Hub als eigenes Programm:
dieselbe Oberfläche, derselbe Server-Teil, aber ohne Hub-Passwort und ohne Browser.

## Starten

Unter Windows: Doppelklick auf `start.bat`. Beim ersten Mal installiert und baut es alles automatisch.

Oder von Hand (Node.js 20.12 oder neuer):

    npm install
    npm run build
    npm start

Beim ersten Start: Adresse deines Jellyfin-Servers, Benutzername und Passwort eingeben. Die App merkt sich nur
den Zugangsschlüssel, den Jellyfin ausstellt, nicht das Passwort.

Als Programm bauen (Windows-Installer): `npm run dist`

## Was drin ist

- **Entdecken**: fertige Mixe, zuletzt Gehörtes, neue Alben
- **Bibliothek**: Alben, Künstler, Playlists, Favoriten
- **Statistik**: was und wann du hörst (braucht das Jellyfin-Plugin „Playback Reporting") und wahlweise dein
  Last.fm-Profil mit Empfehlungen
- **Anfragen**: fehlende Musik bei Lidarr bestellen (braucht `LIDARR_URL` und `LIDARR_API_KEY`, siehe `.env.example`)
- Mitlaufender Songtext (aus Jellyfin, sonst von LrcLib), Radio, Klangregler, Warteschlange, Schlaf-Timer
- **Playlist-Import**: Spotify-Link oder CSV-Datei, im Reiter Bibliothek → Playlists
- **Schnellsuche**: Strg+K steuert die Musik, durchsucht die Bibliothek und wechselt das Farbschema
- **Ruhemodus**: nach zehn Minuten ohne Eingabe eine ruhige Ansicht mit Uhr und laufender Musik

Abgespielt wird die Originaldatei, ohne Umrechnen. Die App meldet Jellyfin, was läuft, sodass die Last.fm- und
ListenBrainz-Plugins wie gewohnt mitschreiben.

## Tasten

Leertaste: Pause. Pfeil links/rechts: 10 Sekunden spulen. N/P: nächster/vorheriger Titel. M: stumm. F: Favorit.
`/`: Suche. Strg+K: Schnellsuche. Die Medientasten der Tastatur funktionieren ebenfalls.

## Playlist-Import

Die App liest nur Titel und Künstler und sucht sie in deiner Jellyfin-Bibliothek. Titel, die du nicht hast,
werden als „Nicht vorhanden" markiert.

**CSV (am einfachsten):** Playlist mit Exportify (exportify.net) als CSV exportieren und in der App wählen.

**Spotify-Link:**
1. Auf developer.spotify.com/dashboard eine App anlegen.
2. Redirect-URI eintragen: `http://127.0.0.1:8888/callback`
3. Link und Client-ID im Import-Fenster eintragen. Die Client-ID merkt sich die App.
4. Beim Import öffnet sich der Browser zum Spotify-Login.

Spotify ändert seine Schnittstelle manchmal. Wenn der Link-Import nicht klappt, nimm die CSV.

## Aufbau

```
main.js        Fenster; startet den eingebauten Server
server/        Express-Server, lauscht nur auf 127.0.0.1 (Port 4310)
  music.js     Jellyfin-Anmeldung und Durchreiche
  credits.js   Gastkünstler aus MusicBrainz
  lastfm.js    Statistik und Empfehlungen aus Last.fm
  requests.js  Musik bei Lidarr anfragen
  spotify.js   Playlist-Import aus Spotify
web/           Oberfläche (React + Vite), fertiger Build in web/dist
build/         App-Icon: Vorlage icon.svg, daraus icon.png und icon.ico (`npm run icon`)
_alt/          die frühere Musikapp (eigene Oberfläche ohne Server), nur zum Nachschlagen
```

`server/` und `web/src/` stammen aus dem Ultimate Hub (`hub/server`, `hub/web/src`). Angepasst sind die Anmeldung
(fragt nach der Server-Adresse), `App.jsx` (nur der Musikbereich), die Schnellsuche und der Ruhemodus; neu sind
`server/index.js`, `server/config.js`, `server/spotify.js`, `web/src/pages/Import.jsx`, `web/src/importLib.js`
und `web/src/app.css`.

Die Anmeldung und die Einstellungen liegen im Datenordner der App (`%APPDATA%\musikapp`).

Für die Arbeit an der Oberfläche: `npm run server` und in einem zweiten Terminal `npm run dev` (Vite auf Port 5174).
