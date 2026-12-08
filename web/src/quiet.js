import { recordError } from './errorLog.js';

// Für Hintergrund-Aufrufe, deren Scheitern den Ablauf nicht stören soll: Der Fehler wirft nicht, steht aber im
// Fehlerprotokoll (Einstellungen, Programm). Netzfehler und Abbrüche filtert recordError ohnehin heraus.
export const quiet = (label) => (error) => {
  recordError(label, error);
};
