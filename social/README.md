# Vergleichsdienst von MX Audio

Damit alle Konten eines Jellyfin-Servers ihre Hörstatistik sehen und sich vergleichen können (Statistik → Freunde).

Jellyfin gibt die Hördaten des Plugins „Playback Reporting" nur an Admin-Konten heraus. Dieser kleine Dienst läuft
neben Jellyfin, fragt mit einem API-Schlüssel und reicht nur fertige Auswertungen weiter. Wer fragt, weist sich mit
seinem eigenen Jellyfin-Zugang aus; ohne Konto auf dem Server gibt es keine Antwort. Der API-Schlüssel verlässt den
Server nie.

Ohne den Dienst sieht nur ein Admin-Konto Statistik und Vergleich.

## Einrichten

1. In Jellyfin: Dashboard → API-Schlüssel → neuen Schlüssel anlegen (Name etwa „MX Audio").
2. Diesen Ordner (`social`) auf den Rechner kopieren, auf dem Jellyfin läuft.
3. `.env.example` zu `.env` kopieren und Adresse und Schlüssel eintragen.
4. Starten:

       docker compose up -d --build

   Oder ohne Docker (Node.js 20.12 oder neuer): `node --env-file=.env service.js`

5. Im Reverse Proxy den Pfad `/musikapp-social/` der Jellyfin-Adresse auf Port 4320 leiten.

   Caddy, im Block der Jellyfin-Adresse:

       handle /musikapp-social/* {
           reverse_proxy localhost:4320
       }

   nginx (auch Nginx Proxy Manager → Custom Location), im `server`-Block von Jellyfin:

       location /musikapp-social/ {
           proxy_pass http://127.0.0.1:4320;
       }

6. Prüfen: `https://DEINE-JELLYFIN-ADRESSE/musikapp-social/health` zeigt `{"service":"musikapp-social",…}`.

**Sicherheit:** Die App schickt den Jellyfin-Zugang des Kontos an den Dienst. Am besten läuft der Dienst nur im
Heimnetz oder hinter dem Reverse Proxy mit HTTPS: Port 4320 nicht ins Internet weiterleiten und im Router/Firewall nur
für das LAN offen lassen. Die App bevorzugt den Weg über die Jellyfin-Adresse (`/musikapp-social`); den direkten Weg
über Port 4320 nutzt sie nur am selben Rechner und nur, wenn die Jellyfin-Adresse `http://` ist oder im Heimnetz liegt.
Bei einer öffentlichen `https://`-Adresse gibt es keinen Rückfall auf Klartext.

Die App findet den Dienst danach von selbst – unter der Jellyfin-Adresse mit diesem Pfad, im Heimnetz auch direkt
auf Port 4320. In der App muss niemand etwas eintragen.

## Lidarr für alle (freiwillig)

Damit jedes Konto auf dem Server in der App Musik anfragen kann, ohne Adresse und Schlüssel von Lidarr zu kennen:

1. In `.env` zusätzlich eintragen (den Schlüssel gibt es in Lidarr unter Einstellungen → Allgemein):

       LIDARR_URL=http://192.168.1.60:8686
       LIDARR_API_KEY=dein-lidarr-schlüssel

2. Den Dienst neu bauen und starten: `docker compose up -d --build`

3. Prüfen: `/musikapp-social/health` zeigt jetzt `"lidarr":true`.

Danach ist der Reiter „Anfragen" in jeder App sofort bereit. Wer in seiner App selbst Lidarr eingetragen hat, fragt
weiter direkt dort an. Über den Dienst darf die App nur suchen, Künstler und Alben anfragen und die Warteschlange
ansehen; gescheiterte Downloads räumt der Dienst selbst auf.

## Last.fm je Konto

Ist in einer App Last.fm verbunden, legt die App Benutzername und API-Schlüssel hier für das angemeldete
Jellyfin-Konto ab (`data/lastfm.json`, nur für den Dienst lesbar). Jedes andere Gerät, auf dem man sich mit
demselben Konto anmeldet, übernimmt sie von hier. Jedes Konto sieht nur seinen eigenen Eintrag. Trennen in
der App löscht den Eintrag auch hier.

## Was der Dienst herausgibt

- `/stats`: die eigene Statistik des fragenden Kontos. `range`: Tage (`7` bis `365`), `all`, `month`, `year`, `lastWeek`,
  `lastMonth`, `lastYear`. Unbekanntes wird zu `30`; das Feld `range` der Antwort sagt, was gerechnet wurde
- `/compare`: alle Konten nebeneinander – Hörzeit, Wiedergaben, meistgehörte Künstler, gemeinsamer Geschmack und
  was gerade läuft
- `/lidarr/…`: Suchen und Anfragen bei Lidarr, wenn es oben eingetragen ist. Neue Künstler nur in Musikordner und mit
  Profilen, die Lidarr selbst führt; „nicht mehr beobachten“ geht nicht
- `/lastfm-account`: Last.fm des fragenden Kontos (lesen, ablegen, löschen)
- `/pins`: angeheftete Alben, Playlists und Künstler des fragenden Kontos (GET liefert `{ user, pins, updatedAt }`,
  PUT ersetzt die Liste, wer zuletzt schreibt, gilt). Die App gleicht damit die Bibliothek zwischen allen Geräten
  ab. Gemerkt wird das in `data/pins.json`.
- `/sharing`: Wer seine Hördaten nicht teilen will, schaltet das in der App ab (Statistik → Freunde, ganz unten)
  und taucht bei den anderen nicht mehr auf. Gemerkt wird das in `data/sharing.json`.
- **Gedächtnis der Empfehlungen** (`/taste`, `taste.js`): was ein Konto früh überspringt und welche Wiedergaben aus Jams
  und privaten Sitzungen nicht zählen sollen, über alle Geräte mit MX Audio. Jedes Konto sieht nur seinen Stand. Gemerkt
  wird das in `data/taste.json`. Ältere Dienste kennen die Route nicht, die App merkt es sich dann nur am Gerät.

Nach einem Update der App, das die Auswertung ändert, den Ordner erneut kopieren und den Dienst neu bauen.

## Freunde, Chat und Profil (Version 6)

Ab Version 6 meldet `/health` zusätzlich `"social":true`. Alles Neue liegt unter `/v1` (auch mit der Vorsilbe
`/musikapp-social/v1`); die alten Routen bleiben unverändert. Wer fragt, kommt immer aus dem Jellyfin-Zugang
(`/Users/Me`), nie aus Feldern im Body. Nicht erlaubter Zugriff antwortet einheitlich mit 404.

- Freund kann nur sein, wer ein aktives Jellyfin-Konto hat. Anfrage, Annahme (oder Gegenanfrage), Entfernen und
  Blockieren. Höchstens 100 Freunde und 20 offene Anfragen.
- `/v1/me`, `/v1/users?q=` (ab 2 Zeichen, höchstens 8), `/v1/friends`, `/v1/friends/requests`,
  `/v1/blocks/:id`, `/v1/profiles/:id`, `/recent`, `/top` und `/common`, `/v1/threads`, `/v1/unread`, `/v1/shares`.
- Chat mit Text, Songs und Playlists. Nachrichten liegen im Klartext in `data/chat/<idA>_<idB>.jsonl` und werden
  nie automatisch gelöscht; ein Thread verschwindet nur, wenn die Freundschaft endet oder jemand blockiert.
  Long-Poll auf `/v1/threads/:id/wait` (25 Sekunden, bis zu acht Geräte je Konto nebeneinander). Neuere Apps geben
  jeder Nachricht eine Kennung mit (`cid`, 8 bis 40 Zeichen aus Buchstaben, Ziffern und `-`): Dieselbe Kennung ein zweites Mal
  liefert die schon gespeicherte Nachricht, statt sie doppelt anzulegen. Ohne `cid` bleibt alles wie vorher.
- `/compare` bleibt serverweit für alle Konten. Wer `showNow=false` eingestellt hat, hat dort kein `now`-Feld, bei
  `showTop=false` sind Top-Künstler und Top-Titel leer. Nach einer Blockierung sehen sich die beiden Konten in
  `/compare`, `/plays/who`, `/plays/in` und den Wiedergaben aller Konten gegenseitig nicht mehr.
  `showRecent` ist standardmäßig aus.
- Limits je Konto: 120 Anfragen/min, 20 Nachrichten/min, 10 Freundschaftsanfragen/h, 5 Freigaben/h (429 mit
  `Retry-After`). Falsche Anmeldungen zählen zusätzlich je Adresse (20 in 10 Minuten, danach 429).

### Anzeigename (`displayName` in `/v1/me`, `names.js`)

Ein Konto kann sich für seine Freunde einen Namen geben (`PUT /v1/me` mit `displayName`, leer heißt Kontoname). Freunde
sehen ihn in allen Antworten im gewohnten Feld `name`, auch mit älteren Apps; wer kein Freund ist, sieht den Jellyfin-Namen.
Suche und Anfragen laufen über den Kontonamen, Zuordnungen und Rechte über die Kennung (`UPLOAD_USERS` über Kontonamen).
Höchstens 32 Zeichen, ohne Steuer-, unsichtbare und Schreibrichtungszeichen (400). Wer so heißt oder fast so aussieht wie
ein anderes Konto oder dessen Anzeigename, bekommt 409. Entsteht später ein Konto mit diesem Namen, gilt wieder der
Kontoname. `/health` meldet `"names":true`, `/v1/me` nennt zusätzlich `accountName`; fehlt das, blendet die App das Feld aus.

### „Was wir gemeinsam hören“ (`/v1/profiles/:id/common`)

Im Profil eines Freundes: bis zu 3 Songs und Künstler (die App zeigt drei, der Dienst liefert 6 Künstler, damit
Sammelnamen wie „A & B“ dort aussortiert werden können), die beide gehört haben, nach dem kleineren der beiden Werte
sortiert, je mit beiden Wiedergaben. Dazu `tip`: der meistgehörte Song des Freundes mit mindestens 3 Wiedergaben, den
man selbst nie hörte (über alle Versionen), sonst `null`. Gerechnet wird über alles, was der Dienst hat (wie „Alles“ in
der Statistik) nach derselben Hörregel; Single und Album derselben Aufnahme zählen als ein Song (`gemeinsam.js`).
Zugriff wie `/top`: nur Freunde (sonst 404, auch für das eigene Profil), und nur, wenn der Freund Top-Listen zeigt
(`showTop`) und seine Hördaten teilt, sonst `{ visible: false, … }`. Es kommen nur Zahlen der beiden Konten heraus.
Ältere Dienste kennen die Route nicht (404): Die App blendet den Abschnitt dann aus. Neue Datei `gemeinsam.js` im
Dockerfile, also den Dienst neu bauen.

### Geteilte Playlists (live über Jellyfin)

Eine Freigabe setzt mit dem Zugang des Eigentümers Lesezugriff auf die echte Playlist (`CanEdit=false`, nie Bearbeiten):

- `GET /Playlists/{id}/Users`: Eigentümer ist, wer die Liste lesen darf und selbst nicht darin steht
- `POST /Playlists/{id}/Users/{userId}` mit `{"CanEdit":false}`: Zugriff setzen
- `DELETE /Playlists/{id}/Users/{userId}`: Zugriff entziehen

Beim Entfernen, Blockieren oder Zurückziehen wird der Zugriff entzogen. Beim Entfernen und Blockieren besitzt der
Aufrufer nicht zwingend die Playlist. Eigene entzieht er sofort, fremde versucht der Dienst mit dem API-Schlüssel. Schlägt das fehl, bleibt der
Eintrag in `data/shares.json` mit `revokePending` stehen (für den Freund sofort unsichtbar) und wird beim Start und
stündlich erneut versucht, außerdem mit dem Zugang des Eigentümers bei dessen nächster Anfrage. Die Jellyfin-Aufrufe sind aus dem OpenAPI-Dokument des Servers abgelesen, mit einem echten
API-Schlüssel nicht ausprobiert: Meldet Jellyfin beim Entzug mit dem Schlüssel 403, bleibt die Freigabe offen, bis sich der Eigentümer meldet, und der
Dienst meldet das im Log („konnten in Jellyfin noch nicht entzogen werden").

### Anfragen mit Stand

`GET /requests` liefert, was dieses Konto bei Lidarr angefragt hat, je Eintrag mit `state`: `requested`, `loading` (mit
`progress`), `importing`, `here` (mit `itemId` des Albums) oder `problem` (Erklärung in `text`). „here“ heißt: in der
Bibliothek von Jellyfin gefunden. Antwortet Lidarrs Warteschlange nicht, bleibt es bei `requested`. Die App trägt jede
Anfrage mit `POST /requests` (`{ requests: [{ id, kind, title, artist, image, track, release, at }] }`) ein, meldet mit
`POST /requests/seen` (`{ ids }`), was angezeigt wurde, und nimmt mit `DELETE /requests/{id}` eine aus der Liste (in Lidarr
ändert das nichts). Jedes Konto sieht nur seine. Gemerkt wird das in `data/requests.json`.

### Öffentliche Links (`/v1/links` und `/l/…`)

Songs, Alben und Playlists für Leute ohne Konto. `POST /v1/links` mit `{ type, id, address }` legt einen Link an (`type`:
`track`, `album` oder `playlist`), `GET /v1/links` listet die eigenen, `DELETE /v1/links/:id` zieht einen zurück (nur der
Ersteller). Angelegt wird mit dem Zugang des Kontos, also nur, was es selbst sehen darf.

- `/musikapp-social/l/<Kennung>` ist der **einzige Inhalt des Dienstes ohne Anmeldung** (neben `/health`): Cover, Titel, Künstler,
  Titelliste und Suchlinks zu YouTube, Spotify und Apple Music. Musik liefert der Dienst dort nie aus.
- Gezeigt wird ein fester Auszug (`data/links.json`, Cover in `data/links/`). Ein Aufruf fragt Jellyfin nie, spätere Änderungen
  erscheinen erst nach erneutem Teilen. Keine tägliche Kopie, damit Zurückgezogenes nicht wiederkommt.
- Der Link enthält die öffentliche Jellyfin-Adresse. Die App nennt ihre eigene, aber nie eine aus dem Heimnetz. Mit `PUBLIC_URL` in
  der `.env` gilt immer diese, dann klappt Teilen auch, wenn die App über die Heimnetz-Adresse angemeldet ist.
- Grenzen: 30 neue Links je Stunde, 200 je Konto, 300 Titel je Link, 1 MB je Cover, 120 Aufrufe je Minute und Adresse. Hinter einem
  Proxy muss dafür `TRUSTED_PROXY` stimmen, sonst teilen sich alle Besucher diese Grenze.

### Wunschlisten (fehlende Titel)

`GET` und `PUT /wishlists/{playlistId}` halten je Playlist die Titelliste des Imports, auch die fehlenden Titel.
Lesen darf, wer in Jellyfin die Titel der Playlist sehen darf; schreiben nur, wer auch ihre Nutzerliste lesen darf
(Eigentümer und Bearbeiter). Gemerkt wird das in `data/wishlists.json`.

### Speicher

`data/social.json` (Profile, Beziehungen, Zähler), `data/shares.json` und `data/chat/`. Geschrieben wird in eine
tmp-Datei und dann umbenannt. Täglich entsteht eine Kopie in `data/backup/` (sieben bleiben, höchstens alle fünf
Minuten aktualisiert). Ist eine Hauptdatei beschädigt oder weg, nimmt der Dienst das neueste Backup und legt die
kaputte Datei als `*.defekt-<Zeit>` daneben. Die Chatdateien selbst werden nicht kopiert.

Dasselbe gilt für `pins.json`, `library.json`, `wishlists.json` und `sharing.json`; `lastfm.json` bekommt keine Kopie (ein
gelöschter Zugang soll nicht im Backup weiterleben). Nur bei `sharing.json` startet der Dienst ohne lesbaren Stand und ohne
Backup nicht, denn leer anzufangen hieße, ausgeblendete Konten wieder zu zeigen. `data/lengths.json` merkt sich die
Längen der gehörten Titel; die Datei darf gelöscht werden, sie entsteht neu.

### Wenn Jellyfin kurz ausfällt

Meldet Jellyfin 5xx oder antwortet es nicht, gilt eine bestätigte Anmeldung noch 15 Minuten weiter (Chat, Pins und Connect
laufen), Statistik und Vergleich zeigen bis zu 30 Minuten den letzten Stand („läuft gerade“ zwei Minuten) und
versuchen es frühestens alle 10 Sekunden neu. Eine Ablehnung (401) gilt sofort.

### Hinter einem Reverse Proxy

`X-Forwarded-For` gilt nur, wenn die direkte Gegenstelle die Adresse aus `TRUSTED_PROXY` ist (Adresse des Nginx Proxy
Managers, als `TRUSTED_PROXY=<Adresse>` in der `.env`). Ohne den Eintrag zählt die direkte Gegenstelle, und alle
Konten hinter dem Proxy teilen sich eine Adresse; der Dienst warnt im Protokoll, wenn er `X-Forwarded-For` sieht, aber
`TRUSTED_PROXY` fehlt.

Falsche Anmeldungen zählen je Adresse und Zugang (nur Zugänge in gültiger Form, die Jellyfin ablehnt); ein von Jellyfin
bestätigter Zugang wird nie gesperrt, und die Sperre eines falschen Zugangs trifft keine anderen Konten hinter derselben
Adresse.

### Container

Das Image läuft als Benutzer `node` (uid 1000), nicht als root, und hat einen `HEALTHCHECK` auf `/health`. Ein
vorhandener `data/`-Ordner (vorher als root angelegt) muss ihm gehören: `sudo chown -R 1000:1000 data`.

**Uploads und der Musikordner.** Als normaler Benutzer kann der Dienst den Besitzer neuer Ordner und Dateien nicht mehr
angleichen (das ging nur als root). Der Musikordner (`UPLOAD_DIR`) muss deshalb dem Benutzer gehören, unter dem der
Dienst läuft, sonst scheitern Uploads mit der Meldung „Der Server darf im Musikordner nicht schreiben“ (der Dienst
schreibt beim Start und im Protokoll dasselbe). Am einfachsten läuft der Container unter dem Besitzer des Musikordners:

1. `ls -ln <Musikordner>` zeigt uid und gid des Besitzers, zum Beispiel `1001 1001`.
2. In `.env` eintragen: `SOCIAL_USER=1001:1001` (ohne den Eintrag gilt `1000:1000`).
3. `data/` muss demselben Benutzer gehören: `sudo chown -R 1001:1001 data`.
4. `docker compose up -d --build`.

Neue Dateien gehören dann dem Musikordner-Besitzer, Lidarr und Jellyfin kommen heran. Ohne Docker (zum Beispiel als
systemd-Dienst unter root) ändert sich nichts: Der Dienst gleicht den Besitzer wie bisher an. Mehr Rechte braucht der
Container nicht.

### Grenzen

Verlauf je Chat: die letzten 2000 Nachrichten, ältere fallen heraus. `social.json` wird gebündelt (höchstens alle
200 ms) geschrieben und beim Beenden (SIGTERM/SIGINT) sofort. Uploads dürfen bis zu 20 Minuten dauern; Kopfzeilen
müssen binnen 30 Sekunden ankommen. Alle Routen außer `/v1` haben eine Obergrenze je Konto (600 Anfragen/Minute),
`fresh=1` bei `/plays` höchstens 10 je Minute (darüber gibt es die gespeicherte Antwort).

Gegen Verbindungen, die den Dienst ohne Anmeldung besetzt halten: Eine ganze Anfrage muss binnen 60 Sekunden da sein,
Kopfzeilen binnen 30 Sekunden. Nur der Upload eines angemeldeten Kontos darf bis zu 20 Minuten dauern (und höchstens
60 Sekunden stillstehen). Nach einer frühen Antwort (401, 403, 413, 429) wird der ungelesene Rest nur kurz weiter
gelesen, dann die Verbindung getrennt. Je Adresse sind höchstens 100 Verbindungen gleichzeitig offen (Long-Polls
zählen mit; eine App hält je Gerät ein paar, mehrere Geräte hinter einer Adresse haben Platz). Die Adresse des
`TRUSTED_PROXY` ist davon ausgenommen. Immer neue, von Jellyfin abgelehnte Zugänge sind je Adresse auf 60 in
10 Minuten begrenzt; ein von Jellyfin bestätigter Zugang wird nie gesperrt.

Weitere Einstellungen, nur für Tests gedacht: `WAIT_MS`, `REVOKE_RETRY_MS`, `LOGIN_FAIL_MAX`, `UNKNOWN_TOKEN_MAX`, `BACKUP_REFRESH_MS`, `SAVE_DELAY_MS`, `REQUEST_TIMEOUT_MS`, `SESSION_MS`, `UPLOAD_TIMEOUT_MS`, `UPLOAD_IDLE_MS`, `REJECT_GRACE_MS`, `HEADERS_TIMEOUT_MS`, `MAX_CONN_PER_IP`.

### Tests

`npm test` startet einen Mock-Jellyfin und den Dienst auf freien Ports mit temporärem Datenordner (`test/social/`).
Der echte Server, das echte Konto und `%APPDATA%\musikapp` werden nie berührt.
