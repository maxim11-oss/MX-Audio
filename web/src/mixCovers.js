// Welches Cover trägt welcher Mix auf der Startseite? Reine Rechnung (test/mixCovers.test.js), gemerkt wird in Home.jsx.

// Das Album-Cover eines Titels, oder null
const coverIdOf = (item) => (item?.AlbumId && item.AlbumPrimaryImageTag ? item.AlbumId : null);

// Aus den Titeln eines Mixes das erste Cover, das noch kein anderer Mix trägt; sonst das erste überhaupt.
// taken: Cover der anderen Mixe
export function pickMixCover(items, taken = []) {
  const covers = (items || []).map(coverIdOf).filter(Boolean);
  return covers.find((id) => !taken.includes(id)) || covers[0] || null;
}
