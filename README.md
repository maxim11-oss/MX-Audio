# MX Audio

Früher „Musikapp“. Datenordner, Programmdatei, Kennung und Repos heißen weiter `musikapp`, damit Updates und
Anmeldungen beim Umbenennen erhalten bleiben.

Desktop-Musikplayer für deinen Jellyfin-Server: ein eigenes Programm mit eingebautem Server-Teil, ohne Browser.

## Starten

Unter Windows: Doppelklick auf `start.bat`. Beim ersten Mal installiert und baut es alles automatisch.

Oder von Hand (Node.js 20.12 oder neuer):

    npm install
    npm run build
    npm start

Beim ersten Start: Benutzername und Passwort eingeben. Den Jellyfin-Server im Heimnetz findet die App selbst;
sonst trägst du seine Adresse ein. Die App merkt sich nur
den Zugangsschlüssel, den Jellyfin ausstellt, nicht das Passwort.

Als Programm bauen (Windows-Installer): `npm run dist`

## Updates

Die installierte App holt neue Versionen selbst: Sie sucht beim Start und alle paar Stunden im öffentlichen
Download-Repo [maxim11-oss/musikapp-releases](https://github.com/maxim11-oss/musikapp-releases), lädt im Hintergrund
und spielt das Update beim nächsten Beenden ein. Der Stand steht unter Einstellungen → Programm.

Eine neue Version veröffentlichen: Versionsnummer in `package.json` erhöhen, dann `npm run release`. Das baut den
Installer und lädt ihn als Release hoch. Im Download-Repo liegen nur die Installer; der Quellcode steht hier.

## Linux

Im selben Release liegt `MX-Audio-<Version>.AppImage` samt `latest-linux.yml`. Das AppImage unter einem Namen ohne
Versionsnummer ablegen (etwa `~/Applications/MX-Audio.AppImage`) und ausführbar machen; Updates ersetzen dann genau
diese Datei, ein Eintrag im Startmenü bleibt gültig. Braucht FUSE 2.

`npm run release` (Windows) nimmt die AppImage aus GitHub Actions („Linux-App“) mit. Nachreichen zu einem vorhandenen
Release: `npm run release:linux` (unter Linux wird dafür lokal gebaut). Nur bauen: `npm run dist:linux`.

Unter Linux gibt es keinen Autostart-Schalter und keine Taskleisten-Knöpfe; die Fensterleiste kommt vom System. Ob
Spotify spielt, ist ungeprüft (die castLabs-Unterschrift gibt es dort nicht).

## Was drin ist

- **Entdecken**: fertige Mixe, zuletzt Gehörtes, neue Alben und „Neu von deinen Künstlern“: Alben der Künstler in
  deiner Bibliothek, die in den letzten 60 Tagen auf den Server kamen (wie Spotifys Release Radar, `web/src/newReleases.js`)
- **Private Sitzung** (Kontomenü am PC, Seitenmenü am Handy): Sechs Stunden lang sehen Freunde nicht, was du hörst,
  und Discord zeigt nichts. Dafür schaltet die App „Hört gerade zeigen“ und „Zuletzt gehört zeigen“ aus und danach
  wieder auf den alten Stand (`web/src/privateSession.js`). Die eigene Statistik zählt weiter.
- **Smart Shuffle** (Menü einer Playlist): spielt sie gemischt und streut nach je drei Titeln und am Ende eine
  passende Empfehlung von Jellyfin ein, die noch nicht in der Playlist steht; in der Warteschlange steht „Empfohlen“
  dabei (`web/src/smartShuffle.js`)
- **Jam** (MX Connect): mit Freunden gemeinsam hören. Wer eine Jam startet, ist Gastgeber; Freunde sehen sie in
  MX Connect und treten bei. Alle wünschen Titel über „Zur Jam hinzufügen“ im Titelmenü, die Wünsche landen beim
  Gastgeber hinter dem laufenden Titel („· von Bob“). Die Gäste hören auf ihrem eigenen Gerät dasselbe an derselben
  Stelle mit. Die Jam steht nur im Arbeitsspeicher des Dienstes (`social/jam.js`, `web/src/jam.js`, `web/src/Jam.jsx`)
- **Bibliothek**: Alben, Künstler, Playlists, Favoriten, Playlist-Ordner („Neuer Ordner“ im Plus-Menü, Playlists
  über „In Ordner verschieben …“; die Ordner wandern mit der Bibliothek über den Dienst, `web/src/libraryFolders.js`)
- **Statistik**: was und wann du hörst (braucht das Jellyfin-Plugin „Playback Reporting") und wahlweise dein
  Last.fm-Profil mit Empfehlungen
- **Freunde** (in der Statistik): alle Konten deines Jellyfin-Servers im Vergleich – Rangliste nach Hörzeit,
  gemeinsamer Geschmack in Prozent mit den Künstlern und Titeln, die ihr beide hört, und was bei den anderen
  gerade läuft. Ein Admin-Konto sieht das sofort; für alle anderen muss am Server einmal der kleine
  Vergleichsdienst laufen: [social/README.md](social/README.md)
- **Anfragen**: fehlende Musik bei Lidarr bestellen. Adresse und API-Schlüssel trägt man einmal im Reiter ein –
  oder einmal für alle Konten im Vergleichsdienst am Server ([social/README.md](social/README.md)).
- Mitlaufender Songtext (aus Jellyfin, sonst von LrcLib), Radio, Warteschlange, Schlaf-Timer
- **Musikvideos** (PC und Handy): Gibt es zum Titel ein Video auf YouTube, erscheint in „Läuft gerade“ und im
  großen Player der Umschalter „Song / Video“. Eingeschaltet spielt das Video mit seinem eigenen Ton über den
  eingebetteten YouTube-Player (nichts wird heruntergeladen); der Titel wird trotzdem an Jellyfin gemeldet und
  damit gescrobbelt. Gesucht wird zuerst das offizielle Video, sonst ein Lyric-Video oder Visualizer, nie ein
  Live-Auftritt (`server/videos.js`, ohne API-Schlüssel über die YouTube-Suchseite; Ergebnisse in `videos.json`).
  Am PC läuft die App unter 127.0.0.1, von dort verweigert YouTube Einbettungen; der Player steckt deshalb in
  `web/public/video.html`, die unter „localhost“ geladen wird. Klangregler und Überblenden wirken auf Videos nicht.
- Klangregler, der den Pegel automatisch absenkt, damit angehobene Bänder nicht übersteuern
- Lautstärke angleichen (in den Einstellungen, von Haus aus aus): senkt laute Titel ab, damit alle ähnlich laut
  klingen; nutzt Jellyfins Messwerte
- **Spotify** (nur am PC, braucht Premium): eigene Playlists, Lieblingssongs und die Suche im ganzen Katalog,
  abgespielt direkt in der App und in derselben Warteschlange wie die eigene Musik. Einrichten: siehe unten.
- **Playlist-Import**: aus Spotify-Link, Datei (CSV, M3U, Text) oder eingefügtem Text
- Bedienung wie gewohnt: Rechtsklick auf einen Titel öffnet sein Menü, der Play-Knopf auf einem Albumcover spielt
  es direkt ab, die Zurück-Taste der Maus und Alt+Pfeil links gehen eine Ebene zurück, und eine Playlist-Datei
  lässt sich zum Importieren einfach auf das Fenster ziehen
- Warteschlange per Ziehen umsortieren; ganze Alben und Playlists als Nächstes spielen, anhängen oder in eine
  Playlist legen; Playlists umbenennen und löschen
- **Einstellungen** (Zahnrad oben rechts oder Strg+Komma): Wiedergabe, Darstellung, Programm und Konten an einem Ort
- Das Menü daneben (drei Punkte) führt zu Schnellsuche, Playlist-Import und Tastenkürzeln
- **Profilbild**: im Menü oben rechts oder in den Einstellungen unter Konto wählen (wird auf 256 Pixel verkleinert und
  bei Jellyfin am Konto gespeichert, so erscheint es auf jedem Gerät)
- **Schnellsuche**: Strg+K steuert die Musik, durchsucht die Bibliothek und wechselt das Farbschema
- **Im Hintergrund**: Schließt du das Fenster, während Musik läuft, spielt die App weiter. Das Symbol neben der
  Uhr öffnet sie wieder, steuert die Wiedergabe und beendet sie; dort lässt sich das Weiterspielen auch abschalten.
  Im selben Menü: „Mit Windows starten" (nur im installierten Programm).
- Zurück, Wiedergabe/Pause und Weiter sitzen auch in der Vorschau über dem Taskleisten-Symbol.

Abgespielt wird die Originaldatei, ohne Umrechnen. Die App meldet Jellyfin, was läuft, sodass die Last.fm- und
ListenBrainz-Plugins wie gewohnt mitschreiben.

## Android

MX Audio gibt es auch fürs Handy. Es ist dieselbe Oberfläche, verpackt mit [Capacitor](https://capacitorjs.com).
Der Server-Teil läuft dort in der App selbst mit (`web/src/native/`), Bilder und Musik kommen direkt von Jellyfin.

### Android Auto (`AutoBrowserService.java`, `AutoPlugin.java`, `web/src/native/auto.js`, `web/src/autoTree.js`)

Im Auto erscheint MX Audio als Medien-App: „Zuletzt gehört“, „Lieblingssongs“, „Playlists“ und „Alben“ zum Blättern,
ein Tipp spielt die Liste ab dieser Stelle, „Hey Google, spiel … auf MX Audio“ spielt die besten Suchtreffer. Titel,
Cover und Stand kommen aus derselben Quelle wie die Benachrichtigung; Weiter, Zurück, Pause und Spulen gehen denselben
Weg wie deren Knöpfe (auch an ein anderes Gerät über MX Connect). Die Musik spielt in der WebView: Ist die App auf dem
Handy ganz geschlossen, zeigt das Auto „Öffne MX Audio auf dem Handy“.

Geprüft wird ohne Auto im Emulator, mit einem Gerätetest, der sich wie das Auto mit dem Dienst verbindet
(`android/app/src/androidTest/java/local/musikapp/AutoBrowserServiceTest.java`):

    cd android
    ./gradlew :app:assembleDebug :app:assembleDebugAndroidTest
    adb install -r app/build/outputs/apk/debug/app-debug.apk
    adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
    adb shell am instrument -w -e class local.musikapp.AutoBrowserServiceTest local.musikapp.test/androidx.test.runner.AndroidJUnitRunner

Der Test „Playlist blättern und abspielen“ läuft nur, wenn die App im Emulator angemeldet ist (etwa am
Test-Jellyfin aus `test/ui/fakeJellyfin.mjs` über `http://10.0.2.2:<port>`), sonst überspringt er sich.

### Widgets (Startbildschirm, `StatsWidget*.java`, `web/src/native/statsWidget.js`)

Zwei Widgets mit 2 × 2 Feldern zeigen die Minuten der laufenden Woche und den Top-Song: „Woche mit Cover“ und „Woche mit
Tagen“ (ein Balken je Tag). Antippen öffnet die Statistik. Die Widgets fragen nie selbst bei Jellyfin nach, sie zeigen
den Stand, den die App zuletzt hingelegt hat (beim Start, nach jedem gehörten Titel, beim Verlassen). Stammt er aus einer
früheren Woche, steht das dabei.

### Offline (Handy, am PC nach Einschalten, `web/src/offline.js`)

Am PC ist Herunterladen erst da, wenn man in den Einstellungen unter „Offline und Speicher“ den Schalter
„Herunterladen am PC“ einschaltet (für den Laptop unterwegs). Dort lädt nichts von selbst, bis man es will.

- **Herunterladen**: Pfeil-Knopf auf Alben, Playlists und Favoriten. Dazu lädt die App Favoriten und angeheftete
  Alben und Playlists von selbst (abschaltbar, wahlweise nur im WLAN). Qualität in den Einstellungen unter
  „Offline“: Klein (MP3 256 kbit/s, Jellyfin rechnet beim Laden um) oder Original.
- Musik und Cover liegen im Cache Storage der Oberfläche, die Liste dazu in localStorage. Abgespielt wird immer die
  lokale Kopie, wenn es eine gibt. Ein Titel gilt erst als heruntergeladen, wenn auch die Liste gespeichert ist;
  kurz nach dem Start gleicht die App Liste und Dateien ab (verwaiste Dateien löschen, fehlende neu laden). „Heruntergeladen“ steht in der Bibliothek ganz oben.
- **Ohne Heimnetz**: Ein kurzer Blick (2,5 Sekunden) prüft, ob Jellyfin erreichbar ist. Wenn nicht, zeigt die App
  oben „Offline“, Listen und Seiten kommen sofort aus dem Zwischenspeicher (jede Jellyfin-Antwort wird gemerkt,
  `api.js`), und nur Heruntergeladenes spielt. Offline zu Ende Gehörtes meldet die App nach, sobald Jellyfin wieder
  da ist; dann scrobbeln die Jellyfin-Plugins es.
- Auch online stehen besuchte Seiten sofort mit dem gespeicherten Stand da und werden dann aufgefrischt.
- In Playlists mit fehlenden Titeln fragt „Alle fehlenden anfragen“ die Alben dazu bei Lidarr an (Album über die
  öffentliche Suche von Apple Music, siehe `server/requests.js`, Route `/track`).
- Am Handy keine View Transitions (zu teuer): Seiten blenden schlicht ein, der große Player gleitet von unten
  herein (`web/src/phone.css`).

### Lokale Musik (nur PC, `server/localMusic.js`, `web/src/localMusic.js`)

- In den Einstellungen unter „Offline und Speicher“ → „Musikordner auf diesem PC“ Ordner wählen. Der eingebaute
  Server liest sie ein (Tags mit `music-metadata`, sonst aus dem Pfad `Künstler/Album/NN. Titel`), merkt sich das
  Gelesene in `local-music.json` im Datenordner und schaut alle 15 Minuten nach Neuem.
- In der Bibliothek steht dann „Lokale Musik“ mit allen Titeln. Sie spielen über `/api/local/file/<Kennung>`; Cover
  kommen aus der Datei oder aus `cover.jpg`/`folder.jpg` daneben.
- Jellyfin kennt diese Titel nicht: keine Favoriten, kein Radio, keine Playlists, kein Umziehen auf andere Geräte,
  keine Meldung an Jellyfin oder Last.fm. Apple Lossless (ALAC) spielt Chromium nicht, solche Titel werden gezählt,
  aber nicht gelistet.

**App bekommen:** Im Download-Repo [musikapp-releases](https://github.com/maxim11-oss/musikapp-releases/releases)
unter „Android-App" die Datei `Musikapp.apk` aufs Handy laden und öffnen. Android fragt einmal, ob Apps aus
dieser Quelle installiert werden dürfen. Zum Testen liegt jede gebaute APK auch unter Actions → „Android-App" →
Artifacts.

**Updates:** Die App sucht beim Start und alle sechs Stunden nach einer neuen Version. Gibt es eine, zeigt sie
oben einen Hinweis mit „Installieren"; danach fragt Android noch einmal, ob es installieren darf. Von Hand geht es
unter Einstellungen → Programm.

Eine neue Version veröffentlichen wie bisher: Versionsnummer in `package.json` erhöhen, auf GitHub bringen, dann
`npm run release`. Das wartet, bis GitHub die Android-App gebaut hat, und legt sie neben den Windows-Installer ins
Download-Repo (Vorabversion „android"; die Windows-Updates bemerken sie nicht). Nur die Android-App:
`npm run release:android`.

**Was anders ist als am PC:**

- Musik läuft im Hintergrund und bei ausgeschaltetem Bildschirm weiter. Die Benachrichtigung und der
  Sperrbildschirm zeigen Titel und Cover, mit Zurück, Pause und Weiter.
- Die Zurück-Taste des Handys schließt offene Fenster und geht eine Ebene zurück. Ganz oben legt sie die App
  in den Hintergrund, ohne die Musik zu stoppen.
- Den Jellyfin-Server findet die App nicht selbst; seine Adresse trägst du beim ersten Start ein.
- Spotify-Wiedergabe gibt es nur am PC.
- Der Spotify-Link-Import geht nur am PC. Datei und Text gehen auch auf dem Handy.
- Unten stehen die Bereiche Entdecken, Bibliothek, Statistik und Anfragen in einer Leiste.
- Jellyfin muss Anfragen von anderen Adressen erlauben (CORS). Das ist die Voreinstellung von Jellyfin.

**Schlüssel:** Android installiert ein Update nur mit derselben Unterschrift wie die installierte App. Der
Schlüssel gehört nicht ins Repository: Er liegt als Actions-Secret im Repo auf Gitea (`MXAUDIO_KEYSTORE_BASE64`
und `MXAUDIO_KEYSTORE_PASSWORD`), lokal über die Umgebungsvariablen `MXAUDIO_KEYSTORE` (Pfad) und
`MXAUDIO_KEYSTORE_PASSWORD` (die alten Namen `MUSIKAPP_KEYSTORE*` gehen weiter). Fehlt er (zum Beispiel in einem Fork), baut Actions nur Test-Apps (Artifact
`…-android-test`), und `npm run release` nimmt sie nicht. Wer einen Fork baut, erzeugt sich einen eigenen
Schlüssel mit `keytool -genkeypair -keystore musikapp.keystore -alias musikapp -keyalg RSA -keysize 4096 -validity 36500`.
Wer noch eine App mit der alten Unterschrift hat, löscht sie einmal und installiert die aus dem Download-Repo.

Die Versionsnummer kommt aus `package.json`, wie beim Programm für Windows.

**Selbst bauen** (braucht Android Studio oder das Android SDK und Java 21):

    npm run android:sync
    cd android
    ./gradlew assembleRelease

Oder `npx cap open android` öffnet das Projekt in Android Studio.

## Freunde, Chat und Profil

Oberfläche in `web/src/pages/Social.jsx`, `Chat.jsx`, `Profile.jsx` und `web/src/ShareSheet.jsx`, Daten über `web/src/social.js` und den Dienst in `social/` (ab Version 6). Ohne diesen Dienst (oder bei einem älteren) fehlen alle Einstiege, ohne Fehlermeldung.

- PC und Tablet: Eintrag „Freunde“ unten in der Seitenleiste mit Zähler; links Freunde, Anfragen und Suche, rechts Chat oder Profil. Handy und Tablet im Hochformat: Liste, darüber Chat und Profil als Ebene (Zurück schließt zuerst die oberste).
- Chat nur mit bestätigten Freunden, Klartext auf dem Server; beim ersten Öffnen ein Hinweis, einmal je Konto zu bestätigen. Songs und Playlists erscheinen als Karten.
- „Mit Freund teilen“ im Titel- und im Playlist-Menü. Playlists werden live und nur lesend freigegeben; der Eigentümer beendet die Freigabe in der Karte im Chat.
- Im Profil eines Freundes: „Was wir gemeinsam hören“ (bis zu drei Künstler und Songs, die ihr beide hört, je mit beiden Wiedergaben, und „Tipp von …“: ein Song, den der Freund oft hört und du nie). Gilt für alles, was der Dienst hat; sichtbar nur, wenn der Freund seine Top-Listen zeigt. Fehlt etwas Gemeinsames oder kennt der Dienst die Route noch nicht, bleibt der Abschnitt weg.
- Einstellungen, Konten: „Hört gerade zeigen“ (an) und „Zuletzt gehört zeigen“ (aus).
- Prüfliste als Oberflächentests: `npm run test:ui` (kopfloses Chromium gegen einen eigenen Wegwerf-Teststand mit nachgebautem Jellyfin, Dienst und Geräten; rund fünf Minuten). Was nur am echten Gerät geht, steht dort nicht drin.
- Oberfläche testen: `node test/ui/stack.mjs <Ordner>` startet Mock-Jellyfin, Dienst, zwei App-Server (Alice 4392, Bob 4393) und zwei Vite-Server (5181, 5182); beenden mit einer Datei `STOP` im Ordner.

## Tasten

Leertaste: Pause. Pfeil links/rechts: 10 Sekunden spulen. N/P: nächster/vorheriger Titel. M: stumm. F: Favorit.
`/`: Suche. Strg+K: Schnellsuche. Die Medientasten der Tastatur funktionieren ebenfalls.
Strg+Pfeil hoch/runter oder das Mausrad über dem Regler ändert die Lautstärke. Strg+Plus/Minus/0 ändert die Größe, F11 schaltet Vollbild. Die Liste steht auch in der App (Menü oben rechts → Tastenkürzel).

## Playlist-Import

Im Reiter Bibliothek → Playlists oder im Menü oben rechts. Die App liest nur Titel und Künstler und sucht sie in
deiner Jellyfin-Bibliothek. Danach zeigt sie jeden Titel als „Gefunden", „Ähnlich" oder „Fehlt":

- **Ähnlich** heißt: derselbe Künstler, der Titel weicht leicht ab (etwa „Pt. 2" statt „Part 2"). Darunter steht,
  welcher Titel aus der Bibliothek gemeint ist; mit dem Haken nimmst du ihn heraus.
- Fehlende Titel bleiben in der Playlist sichtbar: ausgegraut als „Nicht vorhanden", an ihrem Platz in der
  ursprünglichen Reihenfolge. Jellyfin selbst kennt sie nicht; die App merkt sich die Liste im Datenordner.
- „Fehlende erneut suchen" in der Playlist ergänzt, was inzwischen in der Bibliothek liegt.
- Fehlende Titel lassen sich beim Import auch als Liste kopieren.

**Datei:** CSV mit Kopfzeile (Komma, Semikolon oder Tabulator; etwa von exportify.net), M3U-Playlist oder Textdatei.

**Text:** Liste einfügen, ein Titel je Zeile, am besten als „Künstler - Titel". Die umgekehrte Reihenfolge und
vorangestellte Nummern erkennt die App auch.

**Spotify-Link:**
1. Auf developer.spotify.com/dashboard eine App anlegen.
2. Redirect-URI eintragen: `http://127.0.0.1:8888/callback`
3. Link und Client-ID im Import-Fenster eintragen. Die Client-ID merkt sich die App.
4. Beim Import öffnet sich der Browser zum Spotify-Login.

Spotify ändert seine Schnittstelle manchmal. Wenn der Link-Import nicht klappt, nimm eine Datei.

Tests für das Einlesen und den Abgleich: `npm test`

## Spotify

Im Bereich „Spotify“ der Seitenleiste steht, wie man verbindet: im
[Spotify-Dashboard](https://developer.spotify.com/dashboard) eine App anlegen, als Redirect URI
`http://127.0.0.1:8888/callback` eintragen, „Web API“ und „Web Playback SDK“ ankreuzen und die Client-ID einfügen.
Spotify erlaubt solchen Apps nur wenige eingetragene Konten und die Wiedergabe nur mit Premium.

Was Spotify nicht hergibt: Die Titel fremder Playlists (nur eigene und gemeinsame), mehr als zehn Suchtreffer je
Art und den Ton selbst. Klangregler, Anzeige und „Lautstärke angleichen“ wirken deshalb nur auf die eigene Musik, und
in der Jellyfin-Statistik tauchen Spotify-Titel nicht auf.

**Technik:** Spotify spielt nur in einem Programm mit Widevine. Deshalb läuft MX Audio auf dem Electron von
[castLabs](https://github.com/castlabs/electron-releases), und der Installer wird beim Bauen bei castLabs
unterschrieben (`scripts/vmp-sign.cjs`). Einmal einrichten (kostenlos, braucht Python):

    python -m pip install --upgrade castlabs-evs
    python -m castlabs_evs.account signup

Die Anmeldung läuft etwa monatlich ab; dann `python -m castlabs_evs.account reauth`. Zum Entwickeln mit `npm start`
unterschreibt man einmal das Electron im Projekt: `python -m castlabs_evs.vmp sign-pkg node_modules/electron/dist`.

## Aufbau

```
main.js        Fenster; startet den eingebauten Server
server/        Express-Server, lauscht nur auf 127.0.0.1 (Port 4310)
  music.js     Jellyfin-Anmeldung und Durchreiche
  credits.js   Gastkünstler aus MusicBrainz
  lastfm.js    Statistik und Empfehlungen aus Last.fm
  requests.js  Musik bei Lidarr anfragen
  spotify.js   Spotify: Anmeldung für die Wiedergabe und Playlist-Import
web/           Oberfläche (React + Vite), fertiger Build in web/dist
  src/native/  nur für Android: der Server-Teil in der App, Zurück-Taste, Benachrichtigung
android/       Android-Projekt (Capacitor); die Oberfläche kopiert `npm run android:sync` hinein
build/         App-Icon: Vorlage icon.svg, daraus icon.png und icon.ico (`npm run icon`)
```

`server/` und `web/src/` stammen aus dem Ultimate Hub (`hub/server`, `hub/web/src`). Angepasst sind die Anmeldung
(fragt nach der Server-Adresse), `App.jsx` (nur der Musikbereich), und die Schnellsuche; neu sind
`server/index.js`, `server/config.js`, `server/spotify.js`, `web/src/pages/Import.jsx`, `web/src/importLib.js`, `web/src/eqMath.js`
und `web/src/app.css`.

Die Anmeldung und die Einstellungen liegen im Datenordner der App (`%APPDATA%\musikapp`).

Für die Arbeit an der Oberfläche: `npm run server` und in einem zweiten Terminal `npm run dev` (Vite auf Port 5174).

## Lizenz

MIT, siehe [LICENSE](LICENSE).
