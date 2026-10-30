# Vergleichsdienst der Musikapp

Damit alle Konten eines Jellyfin-Servers ihre Hörstatistik sehen und sich vergleichen können (Statistik → Freunde).

Jellyfin gibt die Hördaten des Plugins „Playback Reporting" nur an Admin-Konten heraus. Dieser kleine Dienst läuft
neben Jellyfin, fragt mit einem API-Schlüssel und reicht nur fertige Auswertungen weiter. Wer fragt, weist sich mit
seinem eigenen Jellyfin-Zugang aus; ohne Konto auf dem Server gibt es keine Antwort. Der API-Schlüssel verlässt den
Server nie.

Ohne den Dienst sieht nur ein Admin-Konto Statistik und Vergleich.

## Einrichten

1. In Jellyfin: Dashboard → API-Schlüssel → neuen Schlüssel anlegen (Name etwa „Musikapp").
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

- `/stats`: die eigene Statistik des fragenden Kontos
- `/compare`: alle Konten nebeneinander – Hörzeit, Wiedergaben, meistgehörte Künstler, gemeinsamer Geschmack und
  was gerade läuft
- `/lidarr/…`: Suchen und Anfragen bei Lidarr, wenn es oben eingetragen ist
- `/lastfm-account`: Last.fm des fragenden Kontos (lesen, ablegen, löschen)
- `/sharing`: Wer seine Hördaten nicht teilen will, schaltet das in der App ab (Statistik → Freunde, ganz unten)
  und taucht bei den anderen nicht mehr auf. Gemerkt wird das in `data/sharing.json`.

Nach einem Update der App, das die Auswertung ändert, den Ordner erneut kopieren und den Dienst neu bauen.
