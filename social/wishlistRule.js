// Zwei Stände derselben Wunschliste: Soll der neu geschickte den gespeicherten ersetzen?
// Der neuere gewinnt, aber ein leerer nie: Eine versehentlich geleerte Liste soll keine gute überschreiben.
// stored:   { at, items } wie am Server abgelegt, oder null, solange es noch keinen gibt
// incoming: { at, items } vom Gerät; at ist der Zeitpunkt (Millisekunden), zu dem der Stand dort entstand
// items:    [{ title, artist, album, id }], id ist null, solange der Titel in der Bibliothek fehlt
export function replacesStored(stored, incoming) {
  return incoming.items.length > 0 && (!stored || incoming.at > stored.at);
}
