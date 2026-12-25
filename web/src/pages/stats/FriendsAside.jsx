import { useLayoutEffect, useState } from 'react';
import { FriendActivity } from '../../FriendActivity.jsx';
import { Icon } from '../../icons.jsx';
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
      // Innenabstand oben und unten: von der Spalte selbst und von der Seite darin
      const pads = [column, node.closest('.page')].filter(Boolean).map((box) => getComputedStyle(box));
      const above = pads.reduce((sum, pad) => sum + parseFloat(pad.paddingTop), 0);
      const below = pads.reduce((sum, pad) => sum + parseFloat(pad.paddingBottom), 0);
      node.style.setProperty('--sx-above', `${above}px`);
      node.style.setProperty('--sx-below', `${below}px`);
      node.style.setProperty('--sx-view', `${column.clientHeight}px`);
      node.style.setProperty('--sx-room', `${column.clientHeight - above - below}px`);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    if (column) watch.observe(column);
    return () => watch.disconnect();
  }, [root]);
  return wide;
}

// Eingeklappt bleibt nur ein schmaler Streifen mit den Profilbildern; die Wahl gilt auch nach einem Neustart
const FOLDED = 'musikapp.friendsFolded';
export function useFolded() {
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(FOLDED) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setFolded(!folded);
    try {
      localStorage.setItem(FOLDED, folded ? '0' : '1');
    } catch {
      // Ohne Speicher gilt die Wahl nur bis zum nächsten Start
    }
  };
  return [folded, toggle];
}

// Rechte Spalte am PC: was die Freunde hören, darunter die letzten Nachrichten. Sie bleibt beim Scrollen stehen.
// Eingeklappt stehen bei den Nachrichten nur die ungelesenen, sonst käme jedes Gesicht doppelt
export function FriendsAside({ open, folded, onFold }) {
  const { friends } = useFriends();
  const { threads } = useThreads();
  const unread = useUnread();
  const chats = byLastMessage(friends, threads).filter(({ friend, thread }) => thread?.last && (!folded || unread.byFriend[friend.id] > 0)).slice(0, 5);
  return (
    <aside className={folded ? 'sx-aside folded' : 'sx-aside'} aria-label="Freunde">
      <div className="sx-aside-in">
      <button className="icon-btn sx-fold" onClick={onFold} aria-expanded={!folded} aria-label={folded ? 'Freunde ausklappen' : 'Freunde einklappen'} title={folded ? 'Freunde ausklappen' : 'Freunde einklappen'}>
        <Icon name="sidebar" size={20} />
      </button>
      <FriendActivity Frame={PlaylistSheet} open={open} title="Was deine Freunde hören" look="list" />
      {chats.length > 0 && (
        <section>
          <h2 className="section-title">Nachrichten</h2>
          <ul>
            {chats.map(({ friend, thread }) => {
              const count = unread.byFriend[friend.id] || 0;
              return (
                <li key={friend.id}>
                  <button className={count > 0 ? 'aside-chat unread' : 'aside-chat'} onClick={() => showChat(friend.id)} title={folded ? `Chat mit ${friend.name}` : undefined}>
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
      </div>
    </aside>
  );
}
