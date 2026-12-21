import './dna.css';
import './dna/net.css';

// SongDNA: Graph aus Songs und Personen der eigenen Bibliothek. Song-Seite, Person-Seite und Paar-Seite liegen als
// Ebenen auf dem Navigationsstapel in pages/Music.jsx; von jeder geht es zu den Nachbarn weiter. Dazu die Karte im
// großen Player (DnaCard). Daten kommen vom Server (/music/dna/…), Styles: dna.css.
// Aufgeteilt in dna/data.js (Abfragen, Ansichten), dna/Net.jsx (Netz), dna/parts.jsx (Bausteine) und dna/panes.jsx
// (Seiten, Karte), dazu MiniNet.jsx (kleine Helix), flight.js (Bilder wandern beim Seitenwechsel) und net.css; diese Datei bleibt der Eingang für alle anderen.

export { songView, personView, pairView, useDnaPrefetch } from './dna/data.js';
export { DnaSongPane, DnaPersonPane, DnaPairPane, DnaCard } from './dna/panes.jsx';
