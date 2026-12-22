// Welches Cover trägt welcher Mix auf der Startseite? Reine Rechnung (test/mixCovers.test.js), gemerkt wird in Home.jsx.

// Das Album-Cover eines Titels, oder null
const coverIdOf = (item) => (item?.AlbumId && item.AlbumPrimaryImageTag ? item.AlbumId : null);

// Aus den Titeln eines Mixes das erste Cover, das noch kein anderer Mix trägt; sonst das erste überhaupt.
// taken: Cover der anderen Mixe
export function pickMixCover(items, taken = []) {
  const covers = (items || []).map(coverIdOf).filter(Boolean);
  return covers.find((id) => !taken.includes(id)) || covers[0] || null;
}

// Der Tag in Ortszeit („2026-12-21“): Die Cover der Mixe wechseln einmal am Tag, nicht bei jedem Öffnen
export function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
