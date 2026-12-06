// Last.fm gibt Hördaten seit 1.12.2026 nur noch an API-Schlüssel von Pro-Konten heraus (Fehler 33). Bis dahin ist
// Last.fm in der App ausgeblendet: Statistik, Einstellungen und „Für dich“ auf der Startseite. Eine gespeicherte
// Verbindung bleibt erhalten; mit true ist alles wieder da. Der Teststand schaltet es mit VITE_MX_LASTFM=1 ein,
// damit die Last.fm-Teile weiter getestet werden.
export const LASTFM_SHOWN = false || import.meta.env?.VITE_MX_LASTFM === '1';
