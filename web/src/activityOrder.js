// Wer in der Reihe der Freunde-Aktivität steht und in welcher Folge (FriendActivity.jsx).
// users: [{ id, name, now: { item, playing, paused, secondsAgo } }], ohne das eigene Konto, jedes mit now.
//   playing     die App dieses Kontos hat gerade einen Titel geladen
//   paused      … und ihn angehalten
//   secondsAgo  wie lange der letzte Titel her ist (0, solange playing)
//
// Wie bei Spotify: wer gerade hört, dann wer pausiert, dann nach dem letzten Titel (der jüngste vorn), bei Gleichstand nach
// Namen. Wer länger als MAX_AGE nichts gehört hat, steht nicht mehr da.
export const MAX_AGE = 30 * 86400;
const rank = ({ now }) => (now.playing ? (now.paused ? 1 : 0) : 2);
export function orderActivity(users) {
  return users
    .filter(({ now }) => now.playing || now.secondsAgo <= MAX_AGE)
    .sort((a, b) => rank(a) - rank(b) || a.now.secondsAgo - b.now.secondsAgo || a.name.localeCompare(b.name, 'de'));
}
