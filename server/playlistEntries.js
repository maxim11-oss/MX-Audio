// Wann und von wem ein Titel in eine Playlist kam (Spalten „Hinzugefügt am“ und „Hinzugefügt von“). Jellyfin speichert
// beides nicht. Der Dienst (social/shares.js, entries) merkt es sich, sobald MX Audio einen Titel hinzufügt. Für ältere
// Einträge steht nur fest, was sich herleiten lässt:
//  - Datum: frühestens, als es sowohl den Titel in der Bibliothek als auch die Playlist gab (exact: false)
//  - Person: der Eigentümer, solange niemand sonst etwas beigetragen haben kann (solo), sonst offen
// Ergebnis: { [Titel-Id]: { at: Millisekunden oder null, exact, by: Konto-Id oder null } }
const time = (value) => Date.parse(value || '') || 0;

export function entryFacts({ items, listCreated, known }) {
  const out = {};
  for (const item of items) {
    const entry = known.entries?.[item.Id];
    if (entry) out[item.Id] = { at: entry[0], exact: true, by: entry[1] };
    else out[item.Id] = { at: time(item.DateCreated) ? Math.max(time(item.DateCreated), time(listCreated)) : null, exact: false, by: known.solo ? known.owner?.id || null : null };
  }
  return out;
}
