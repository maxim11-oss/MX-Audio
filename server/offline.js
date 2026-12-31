// Kam von dort gar keine Antwort (Frist abgelaufen, keine Verbindung)? Node nennt den Grund in cause, im WebView der
// Handy-App gibt es das nicht, dort steht nur „Failed to fetch“.
export const offline = (err) => Boolean(err.name === 'TimeoutError' || err.cause || (err instanceof TypeError && /fetch/i.test(err.message)));
