import { useLayoutEffect, useState } from 'react';
import { FriendActivity } from '../../FriendActivity.jsx';
import { Avatar } from '../../ShareSheet.jsx';
import { showChat, useFriends, useThreads, useUnread } from '../../social.js';
import { byLastMessage, previewOf } from '../../threadText.js';
import { PlaylistSheet } from '../music/PlaylistDialogs.jsx';

// Ab dieser Breite des Inhalts passt die Spalte der Freunde neben die drei Ranglisten (px)
const ROOM = 1060;
export function useRoomBeside(root) {
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const node = root.current;
    const column = node.closest('.page-wrap');
    const measure = () => {
      // Breite 0: Die Seite ist gerade verdeckt, dann bleibt es, wie es war
      if (!node.offsetWidth) return;
      setWide(node.offsetWidth >= ROOM);
      if (!column) return;
      // Auch neben einer kurzen Liste reicht die Spalte bis an den unteren Rand (stats-tops.css)
      const { paddingTop, paddingBottom } = getComputedStyle(column);
      node.style.setProperty('--sx-below', paddingBottom);
      node.style.setProperty('--sx-room', `${column.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)}px`);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    if (column) watch.observe(column);
    return () => watch.disconnect();
  }, [root]);
  return wide;
}

// Rechte Spalte am PC: was die Freunde hören, darunter die letzten Nachrichten
export function FriendsAside({ open }) {
  const { friends } = useFriends();
  const { threads } = useThreads();
  const unread = useUnread();
  const chats = byLastMessage(friends, threads).filter(({ thread }) => thread?.last).slice(0, 5);
  return (
    <aside className="sx-aside" aria-label="Freunde">
      <FriendActivity Frame={PlaylistSheet} open={open} title="Was deine Freunde hören" look="list" />
      {chats.length > 0 && (
        <section>
          <h2 className="section-title">Nachrichten</h2>
          <ul>
            {chats.map(({ friend, thread }) => {
              const count = unread.byFriend[friend.id] || 0;
              return (
                <li key={friend.id}>
                  <button className={count > 0 ? 'aside-chat unread' : 'aside-chat'} onClick={() => showChat(friend.id)}>
                    <Avatar id={friend.id} name={friend.name} />
                    <span className="top-text">
                      <strong>{friend.name}</strong>
                      <small>{previewOf(thread)}</small>
                    </span>
                    {count > 0 && (
                      <b className="soc-count" aria-label={`${count} ungelesen`}>
                        {count > 99 ? '99+' : count}
                      </b>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </aside>
  );
}
