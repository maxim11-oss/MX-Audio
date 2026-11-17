// Neuere Browser-Funktionen, die der Server-Teil der App benutzt. Ein älterer System-WebView auf dem Handy oder
// Tablet kennt sie manchmal nicht; ohne Ersatz scheitert dann zum Beispiel die Anmeldung mit "nicht erreichbar",
// obwohl nie eine Anfrage rausging. Die Ersatzfunktionen greifen nur, wenn es die echten nicht gibt.

if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('Zeitüberschreitung', 'TimeoutError')), ms);
    return controller.signal;
  };
}

if (typeof URL !== 'undefined' && typeof URL.canParse !== 'function') {
  URL.canParse = (value, base) => {
    try {
      new URL(value, base);
      return true;
    } catch {
      return false;
    }
  };
}
