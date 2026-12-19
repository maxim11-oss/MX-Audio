// „Zuletzt gesucht“: Einträge, die ohne Namen oder Bild gemerkt wurden (z. B. Album über „Zum Album“ geöffnet, das nur
// die Kennung kennt), werden aus Jellyfin ergänzt. Nur Jellyfin-Kennungen (32 Hex-Zeichen), keine Suchbegriffe.
const JF_ID = /^[0-9a-f]{32}$/;

// Kennungen, für die Name oder Bild fehlt
export function missingIds(list) {
  return list.filter((e) => !e.term && JF_ID.test(String(e.id)) && (!e.name || !e.imageId)).map((e) => e.id);
}

// Liste mit ergänzten Einträgen; items: Jellyfin-Antwort (Id, Name, ImageTags). Unbekannte Einträge ohne Namen
// fliegen raus (gelöscht oder nicht mehr erreichbar), sonst stünde dort weiter eine leere Zeile.
export function fillRecent(list, items) {
  const byId = new Map(items.map((item) => [item.Id, item]));
  const asked = new Set(missingIds(list));
  return list
    .map((e) => {
      const item = byId.get(e.id);
      if (!item) return e;
      return { ...e, name: e.name || item.Name || '', imageId: e.imageId || (item.ImageTags?.Primary ? item.Id : null) };
    })
    .filter((e) => e.term || e.name || !asked.has(e.id));
}
