// Holt eine Jellyfin-Liste seitenweise bis zum Ende (TotalRecordCount), statt still bei einer festen Zahl zu
// enden. fetchPage(params) liefert { Items, TotalRecordCount } (in der App: jf mit festem Pfad). Fehlt die
// Gesamtzahl, geht es weiter, solange eine Seite voll ankommt.
export async function fetchAllPages(fetchPage, params = {}, pageSize = 500) {
  const items = [];
  let total = null;
  for (;;) {
    const page = await fetchPage({ ...params, startIndex: items.length, limit: pageSize });
    const got = Array.isArray(page?.Items) ? page.Items : [];
    items.push(...got);
    if (Number.isFinite(page?.TotalRecordCount)) total = page.TotalRecordCount;
    if (got.length === 0 || (total !== null ? items.length >= total : got.length < pageSize)) break;
  }
  return { Items: items, TotalRecordCount: Math.max(total ?? 0, items.length) };
}
