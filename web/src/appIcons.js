// Farben des App-Icons. Gelesen von den Einstellungen, vom Programmfenster (main.js) und von
// scripts/make-icon.cjs, das je Farbe die Bilddateien erzeugt. Neue Farbe: hier eintragen, `npm run icon`,
// dazu in Android ein <activity-alias>, ein Hintergrund in res/drawable und eine Zeile in AppIconPlugin.java.
export const APP_ICONS = [
  { id: 'orange', name: 'Orange', background: '#d97757', bars: '#faf9f5' },
  // Blau und Weiß wie beim Browser Helium (helium.computer/brand)
  { id: 'blau', name: 'Blau', background: '#3450d1', bars: '#fbfcff' },
];

const DEFAULT = APP_ICONS[0].id;

// Unbekanntes oder Fehlendes wird zum ersten Icon
export const appIconId = (value) => (APP_ICONS.some((icon) => icon.id === value) ? value : DEFAULT);

// Dateiname in build/ ohne Endung: Das erste Icon heißt wie bisher "icon"
export const appIconName = (value) => (appIconId(value) === DEFAULT ? 'icon' : `icon-${appIconId(value)}`);
