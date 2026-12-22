// Merkt den letzten echten Like (Klick oder Taste F), damit nur er gefeiert wird (Heart.jsx). Am Herz allein lässt er sich
// nicht erkennen: Es wird auch grün, wenn die Favoritenliste fertig lädt oder der nächste Titel schon ein Favorit ist.
const RECENT_MS = 1000;
let last = { id: null, at: 0 };

export const markLiked = (id, now = Date.now()) => {
  last = { id, at: now };
};
export const justLiked = (id, now = Date.now()) => Boolean(id) && last.id === id && now - last.at < RECENT_MS;
