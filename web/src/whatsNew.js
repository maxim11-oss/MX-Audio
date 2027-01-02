// Was ist neu: die Neuerungen jeder Version in Alltagssprache, die neueste oben. Die Einstellungen zeigen sie unter
// „Updates und Neues“, nur bis zur installierten Version. Beim Veröffentlichen schreibt scripts/release-notes.mjs den
// Eintrag der Version aus package.json nach build/release-notes.md; electron-builder legt ihn in latest.yml, und die
// schon installierten Apps zeigen damit vor dem Neustart, was das Update bringt (server/releaseNotes.js).
// Vor jedem Release: Eintrag mit genau der Versionsnummer aus package.json anlegen (test/whatsNew.test.js prüft das).
// Ohne Abhängigkeiten, damit das Release-Skript die Datei unter Node laden kann.

export const NEWS = [
  {
    version: '0.10.35',
    date: '2027-01-02',
    items: [
      'Die Spotify-Spiegelung fasst deine eigenen Playlists nicht mehr an, auch wenn sie genauso heißen wie eine Spotify-Liste. Findet sie keinen Titel, leert sie nichts.',
      'Heftest du auf einem Gerät etwas an, überschreibt ein anderes Gerät nicht mehr deine Bibliothek mit einem alten Stand.',
      'Die private Sitzung beginnt erst, wenn du für Freunde wirklich verborgen bist. Klappt das nicht, sagt die App es dir.',
      'Offline gehörte Titel landen nach einem Kontowechsel nicht mehr beim falschen Konto.',
      'Anmelden im Internet geht ohne vorangestelltes http:// nur noch verschlüsselt.',
    ],
  },
  {
    version: '0.10.34',
    date: '2027-01-02',
    items: [
      'Handy: Hinter „Start“, „Suche“ und „Bibliothek“ scheint keine Schrift der Seite mehr durch. Hinweise wie „hinzugefügt“ stehen in voller Breite direkt über der Leiste oder dem Mini-Player.',
      'Ordner in der Bibliothek öffnen immer oben, und danach stehst du wieder an der alten Stelle. Am Handy bleiben dabei Titel, Lupe und Plus sichtbar.',
      'Handy: Beim Scrollen im Profil steht oben ein Streifen mit dem Namen. Titel und Playlists hängst du im Chat über ein Blatt von unten an.',
      'Handy: Die Akzentfarben in den Einstellungen stehen wieder nebeneinander.',
    ],
  },
  {
    version: '0.10.33',
    date: '2027-01-01',
    items: [
      'Android: Im Mobilnetz spielt die App jetzt sparsamer, im WLAN weiter in voller Qualität. Die Stufe stellst du in den Einstellungen ein. Ist der Server nicht erreichbar, startet die App mit deiner Offline-Musik.',
      'Songs, Alben und Playlists lassen sich als Link teilen, auch mit Leuten ohne Konto. Die Seite zeigt Cover und Titel und führt zu YouTube, Spotify und Apple Music. Zurückziehen kannst du Links in den Einstellungen unter „Freunde“.',
      'PC: Unten auf der Startseite stehen neue Alben und ähnliche Künstler, die es auf dem Server noch nicht gibt. Ein Klick fragt sie an.',
      '„Deine Anfragen“ zeigt, wie weit ein Wunsch ist, und die App sagt Bescheid, sobald die Musik da ist.',
      'Empfehlungen lernen mit: Was du früh überspringst, kommt seltener. Musik aus einem Jam oder einer privaten Sitzung zählt dabei nicht. Neu auf der Startseite: „Lernen“, „Autofahrt“ und „Party“.',
      'Den Rückblick gibt es jetzt auch für den letzten Monat und das letzte Jahr.',
      'Schriftgrößen, Ecken und Knöpfe sehen überall gleich aus.',
    ],
  },
  {
    version: '0.10.32',
    date: '2027-01-01',
    items: [
      'Der Rückblick für Woche, Monat und Jahr ist komplett neu: bewegte Farbfelder, große Schrift, Hüllenstapel und Sammelkarten. Dazu kommen fünf eigene Szenen wie „Dein Revier“, „Gipfeltreffen“ und „Unser Server“.',
      'MX Connect: Titel von einem anderen Gerät holen oder auf eins schicken klappt jetzt auch nach einem Wechsel zwischen WLAN und mobilem Netz. Läuft die Musik am PC, steuert die Benachrichtigung am Handy sie zuverlässig.',
      'Handy: In Suche und Bibliothek steht oben kein schwarzer Kasten mehr. In der Bibliothek bleibt beim Scrollen nur dein Profilbild stehen.',
      'Handy: Die Bibliothek lädt nicht mehr bei jedem Start komplett neu, die App ist dadurch schneller bereit.',
    ],
  },
  {
    version: '0.10.31',
    date: '2026-12-29',
    items: [
      'Am Handy reagieren Mini-Player, Cover und Warteschlange flüssiger aufs Wischen. Beim Titelwechsel gleitet der Mini-Player in Wischrichtung weiter.',
      'Der große Player und die Warteschlange bleiben beim erneuten Greifen an ihrer aktuellen Position. Auch die Android-Zurückgeste braucht weniger Arbeit pro Bewegung.',
    ],
  },
  {
    version: '0.10.30',
    date: '2026-12-27',
    items: [
      'Geänderte Albumcover aus Jellyfin erscheinen jetzt beim Laden der aktuellen Albumdaten, auch wenn das alte Cover schon gespeichert war.',
    ],
  },
  {
    version: '0.10.29',
    date: '2026-12-25',
    items: [
      'PC: In der Statistik lässt sich die Spalte mit deinen Freunden bis auf die Profilbilder einklappen. Sie bleibt jetzt auch beim Scrollen stehen.',
      'Statistik „Freunde“: Künstler, die zusammen auf einem Titel sind, stehen einzeln da und jeder nur noch einmal.',
      'Hörzeit pro Tag: Die Skala reicht jetzt über den stärksten Tag hinaus, kommende Tage bleiben leer.',
      'PC: Auf der Seite „Freunde“ ist das zweite Cover nicht mehr angeschnitten.',
    ],
  },
  {
    version: '0.10.28',
    date: '2026-12-25',
    items: [
      'Handy: Beim Öffnen von Alben, Playlists und Favoriten blitzt nichts anderes mehr auf. Das Cover bleibt stehen, bis alles geladen ist.',
      'Handy: Favoriten zeigen oben jetzt dasselbe Herz wie in der Bibliothek.',
    ],
  },
  {
    version: '0.10.27',
    date: '2026-12-25',
    items: [
      'Statistik neu: Vorn stehen deine Minuten, Top-Titel, Top-Künstler und Top-Alben. „Alle anzeigen“ öffnet die ganze Rangliste, die du auch gleich abspielen kannst.',
      'Statistik „Freunde“: eure Minuten zusammen, eine Rangliste und was ihr gemeinsam am meisten hört.',
      'Freunde neu: Große Cover zeigen, was gerade läuft, und spielen es mit einem Tipp ab. Darunter stehen eure Nachrichten.',
      'Android: Beim Zurückgehen bewegt sich die Seite mit. Ab Android 14 folgt sie beim Wischen deinem Finger.',
      'PC: Die Bibliothek links hat mehr Luft und weniger Symbole.',
    ],
  },
  {
    version: '0.10.26',
    date: '2026-12-24',
    items: [
      'Rückblick am PC: Woche, Monat und Jahr füllen jetzt im Querformat das ganze Fenster. Auch die gespeicherten Bilder sind dann quer.',
      'Handy: Der Titelwechsel im großen Player läuft flüssiger.',
      'Große Playlists und die Bibliothek öffnen schneller.',
      'Android: Beim Wischen nutzt die App bis zu 120 Hz, wenn dein Handy das kann. In Ruhe bleibt es sparsam.',
    ],
  },
  {
    version: '0.10.25',
    date: '2026-12-23',
    items: [
      'Songtext öffnen: Die laufende Zeile wächst an ihren Platz, die anderen klappen von ihr aus auf. Sie hebt sich jetzt auch klar vom Rest ab.',
      'Handy: Die Leiste unten ist durchsichtig und klappt beim Herunterscrollen ein.',
      'Handy: Playlists und Bibliothek sind aufgeräumt. Bearbeiten, Titel hinzufügen und fehlende Titel stehen im Menü mit den drei Punkten.',
      'Handy: Bei großer Schrift wird die Songtextzeile über dem Titel nicht mehr abgeschnitten.',
      'Das tiefe Schwarz ist zurück.',
      'Radio und Smart Shuffle wählen Titel, die besser zur Musik passen, statt nur nach Genre.',
      'Android: Bildschirmfotos aus der App landen auf Wunsch in einem eigenen Ordner (Einstellungen, App).',
      'Android: In der Benachrichtigung sind wieder alle Knöpfe da, und der Fortschritt stimmt.',
      'Profil: Du kannst dir einen eigenen Anzeigenamen geben, sobald der Vergleichsdienst eures Servers aktualisiert ist.',
    ],
  },
  {
    version: '0.10.24',
    date: '2026-12-22',
    items: [
      'Neue Oberfläche: Startseite, Bibliothek, Alben, Künstler, Statistik, Rückblick und Freunde feiner gestaltet, mit ruhigeren Übergängen.',
      'Playlists am PC mit Spalten: wer einen Titel wann hinzugefügt hat, Album, Erscheinungsdatum und Wiedergaben.',
      'Wiedergabe: Nach kurzen Aussetzern geht es von selbst weiter, zweimal schnell „Weiter“ springt auch zwei Titel.',
      'Nach dem Ende einer Playlist oder eines Albums kommen Titel, die dazu passen: dieselben und verwandte Künstler statt nur dasselbe Genre. Verwandte Künstler nennt Deezer, dorthin geht nur der Künstlername.',
      'Große Bibliotheken scrollen als Kacheln am Handy flüssiger.',
      'MX Connect nimmt Zufall und Wiederholen auf das andere Gerät mit.',
      'Jam: Alle hören genauer gleichzeitig, und nach einer Unterbrechung geht dieselbe Jam weiter.',
      'Downloads: Abgebrochene Titel werden von selbst nachgeladen, Abbrechen stoppt sofort.',
      'Smart Shuffle wiederholt Künstler seltener und schlägt keine andere Fassung eines Titels vor, den du schon hast.',
      'Fenster und Menüs am Handy schließen ohne Sprung, ein Doppeltipp löst nichts Falsches aus.',
      'Anmeldung, Musikwünsche und Import sagen klarer, was schiefging und was du tun kannst.',
      'Android: Das Cover im Widget bleibt nicht mehr hängen. Android Auto erklärt, wenn etwas nicht geht.',
      'Wen du blockierst, der sieht deine Hörzeit und Top-Titel nicht mehr. Abmelden macht die Anmeldung auf dem Server ungültig.',
      'PC: Das Fenster merkt sich seinen Platz besser, und nach einem Update startet die App unter Linux wieder von selbst.',
    ],
  },
  {
    version: '0.10.23',
    date: '2026-12-22',
    items: ['Statistik: Der Monatsrückblick öffnet nach dem Wechsel auf „Monat“ zuverlässig.'],
  },
  {
    version: '0.10.22',
    date: '2026-12-21',
    items: [
      'Einstellungen am PC neu: Bereiche mit kurzer Beschreibung, Gruppen statt langer Liste, Suche links und alles zu Updates an einem Ort.',
      'Jam: mit Freunden gemeinsam hören.',
      'Playlist-Ordner: Playlists in Ordnern sortieren.',
      'Android Auto: Bibliothek und Steuerung im Auto.',
      'MX Connect reagiert fast sofort, ein pausiertes Gerät bleibt sichtbar. Ein Tipp auf den Gerätenamen öffnet die Geräte.',
      'Den ganzen Jahresrückblick an Freunde schicken, sie sehen ihn mit allen Animationen.',
      'Statistik mit ruhigerem Kopf, der Jahresrückblick öffnet zuverlässig.',
      'Neu von deinen Künstlern: neue Alben und Singles auf der Startseite.',
      'Private Sitzung: sechs Stunden hören, ohne dass Freunde es sehen.',
      'Smart Shuffle mischt passende Empfehlungen in eine Playlist.',
      'Warteschlange: Derselbe Titel darf mehrmals drinstehen, ohne dass etwas durcheinanderkommt.',
      'Start ohne Nachrutschen, der große Player öffnet ohne Zucken.',
    ],
  },
  {
    version: '0.10.21',
    date: '2026-12-20',
    items: [
      'Die Suche findet Titel und Künstler auch mit Tippfehlern.',
      'Statistik: Monat und Jahr zählen ab dem Ersten des Monats und ab dem 1. Januar.',
      'Android: Liedzeile und Übergänge im Player überarbeitet, spürbares Feedback beim Tippen.',
      'Titeltabelle mit mehr Platz für kompakte Zeilen.',
    ],
  },
  {
    version: '0.10.20',
    date: '2026-12-19',
    items: ['Überall „Titel“ statt gemischter Wörter, Etiketten weg, Abstände und Größen aufgeräumt.', 'Einstellungen: Zeilen mit Schalter so groß wie die übrigen.'],
  },
  {
    version: '0.10.19',
    date: '2026-12-19',
    items: ['Handy aufgeräumt: Liedzeile, Warteschlange, Künstlerkopf, Sortierung und Suche.', 'Wischen klappt auch mit dem Stift.'],
  },
  {
    version: '0.10.18',
    date: '2026-12-18',
    items: [
      'Gemeinsame Playlists mit Freunden.',
      'Freunde im Menü, Freundesprofile laden schneller.',
      'Laufende Liedzeile im großen Player.',
      'MX Connect: Die Lautstärketasten wirken auch bei geschlossener App.',
    ],
  },
  {
    version: '0.10.17',
    date: '2026-12-18',
    items: ['Das Herz bleibt grün, bis Jellyfin es bestätigt.', 'Maus zurück und vor blättern durch die Seiten.', 'Android: Zurück schließt erst das offene Fenster.'],
  },
  {
    version: '0.10.16',
    date: '2026-12-18',
    items: ['Ruhigere Animationen.', 'Empfehlungen lassen sich direkt abspielen.'],
  },
  {
    version: '0.10.15',
    date: '2026-12-17',
    items: ['Kein stummer Titel mehr beim Übergang.', 'MX Connect steuert das Handy auch im Hintergrund, jeder Befehl wird bestätigt.'],
  },
];

// Versionsnummern vergleichen: 0.10.9 < 0.10.21 < 1.0.0
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

// Die Einträge bis zur installierten Version (ohne bekannte Version: alle)
export function newsUpTo(version, list = NEWS) {
  return version ? list.filter((entry) => compareVersions(entry.version, version) <= 0) : list;
}

// Datum als „20. Dezember 2026“ (leer, solange die Version nicht draußen ist)
export function newsDate(date) {
  if (!date) return '';
  const day = new Date(`${date}T12:00:00`);
  return Number.isNaN(day.getTime()) ? '' : day.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
}

// Text für build/release-notes.md: eine Zeile je Neuerung
export function releaseNotesText(version, list = NEWS) {
  const entry = list.find((item) => item.version === version);
  return entry ? entry.items.map((item) => `- ${item}`).join('\n') + '\n' : null;
}
