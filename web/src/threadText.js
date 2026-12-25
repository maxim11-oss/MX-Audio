// Zeile zu einem Chat, gleich auf der Seite „Freunde“ und in der Spalte neben der Statistik
export const clock = (at) => {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Gestern';
  return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', ...(date.getFullYear() !== today.getFullYear() ? { year: '2-digit' } : {}) });
};

export function previewOf(thread) {
  if (!thread?.last) return 'Noch keine Nachrichten';
  const { type, from } = thread.last;
  const text = thread.last.preview || 'Nachricht';
  const body = type === 'track' ? `Titel: ${text}` : type === 'playlist' ? `Playlist: ${text}` : text;
  return `${from === thread.friendId ? '' : 'Du: '}${body}`;
}

// Freunde mit ihrem Chat, der jüngste zuerst, danach nach Namen
export function byLastMessage(friends, threads) {
  const last = new Map(threads.map((thread) => [thread.friendId, thread]));
  return friends
    .map((friend) => ({ friend, thread: last.get(friend.id) }))
    .sort((a, b) => (b.thread?.last?.at || 0) - (a.thread?.last?.at || 0) || a.friend.name.localeCompare(b.friend.name));
}
