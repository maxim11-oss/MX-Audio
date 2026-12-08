import { fromAlbum } from './playsFrom.js';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { api, jf } from './api.js';
import { artistParts, singleArtists } from './artistNames.js';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Icon } from './icons.jsx';
import { openInMusic } from './musicNav.js';
import { toTrack, usePlayer } from './player.jsx';
import { THEMES, applyTheme, coverColorsOn, currentTheme, setCoverColors } from './theme.js';

const matches = (text, query) => text.toLowerCase().includes(query.toLowerCase());
const NO_MUSIC = { albums: [], artists: [], songs: [] };

export default function Palette({ onClose }) {
  const player = usePlayer();
  const [query, setQuery] = useState('');
  const [music, setMusic] = useState(NO_MUSIC);
  const [connected, setConnected] = useState(false);
  const [cursor, setCursor] = useState(0);
  const listRef = useRef(null);

  useEffect(() => {
    api('/music/status').then((s) => setConnected(s.connected)).catch(() => {});
  }, []);

  // Musiksuche, leicht verzögert, damit nicht jeder Tastendruck Jellyfin fragt
  useEffect(() => {
    const term = query.trim();
    if (!connected || term.length < 2) {
      setMusic(NO_MUSIC);
      return undefined;
    }
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const [albums, songs, albumArtists, guests] = await Promise.all([
          jf('Items', { searchTerm: term, includeItemTypes: 'MusicAlbum', recursive: true, limit: 4 }),
          jf('Items', { searchTerm: term, includeItemTypes: 'Audio', recursive: true, limit: 5 }),
          jf('Artists/AlbumArtists', { searchTerm: term, limit: 12 }),
          jf('Items', { searchTerm: term, includeItemTypes: 'MusicArtist', recursive: true, limit: 60 }).catch(() => ({ Items: [] })),
        ]);
        // Nie ein Sammeleintrag ("A, B"): nur Einzelkünstler, die zum Suchbegriff passen
        const single = await singleArtists({ term, artists: [...albumArtists.Items, ...guests.Items], songs: songs.Items, lookup: jf, maxSuggestions: 0 })
          .then((r) => r.artists)
          .catch(() => albumArtists.Items.filter((a) => artistParts(a.Name).length < 2));
        if (alive) setMusic({ albums: albums.Items, songs: songs.Items, artists: single.slice(0, 3) });
      } catch {
        // Die Befehle bleiben auch ohne Musiksuche nutzbar
      }
    }, 220);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, connected]);

  const { track, playing, toggle, next, previous, playTracks } = player;
  const items = useMemo(() => {
    const q = query.trim();
    const list = [];

    const commands = [];
    if (track) {
      commands.push({ key: 'c-toggle', icon: playing ? 'pause' : 'play', title: playing ? 'Musik anhalten' : 'Musik fortsetzen', run: toggle });
      commands.push({ key: 'c-next', icon: 'next', title: 'Nächster Titel', run: () => next() });
      commands.push({ key: 'c-prev', icon: 'previous', title: 'Vorheriger Titel', run: previous });
    }
    const fromCover = coverColorsOn();
    commands.push({
      key: 'c-cover-colors',
      icon: 'theme',
      title: fromCover ? 'Farbe vom Cover: ausschalten' : 'Farbe vom Cover: einschalten',
      run: () => setCoverColors(!fromCover),
    });
    const theme = currentTheme();
    for (const [id, name] of THEMES) {
      if (id !== theme) commands.push({ key: `c-theme-${id}`, icon: 'theme', title: `Farbschema: ${name}`, run: () => applyTheme(id) });
    }
    for (const c of commands) if (!q || matches(c.title, q)) list.push({ ...c, group: 'Befehle' });

    for (const artist of music.artists) {
      list.push({
        key: `ar-${artist.Id}`, group: 'Künstler', cover: artist.ImageTags?.Primary ? artist.Id : null, round: true, title: artist.Name, hint: 'Öffnen',
        run: () => openInMusic({ type: 'artist', id: artist.Id, name: artist.Name }),
      });
    }
    for (const album of music.albums) {
      list.push({
        key: `al-${album.Id}`, group: 'Alben', cover: album.ImageTags?.Primary ? album.Id : null, title: album.Name, sub: album.AlbumArtist, hint: 'Abspielen',
        run: async () => {
          const data = await jf('Items', { parentId: album.Id, includeItemTypes: 'Audio', sortBy: 'ParentIndexNumber,IndexNumber,SortName' });
          playTracks(data.Items.map(toTrack), 0, { from: fromAlbum(album.Id, album.Name) });
        },
      });
    }
    for (const song of music.songs) {
      const item = toTrack(song);
      list.push({ key: `so-${song.Id}`, group: 'Titel', cover: item.imageId, title: song.Name, sub: item.artist, hint: 'Abspielen', run: () => playTracks([item]) });
    }
    return list;
  }, [query, music, track, playing, toggle, next, previous, playTracks]);

  useEffect(() => setCursor(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const run = (item) => {
    onClose();
    item.run();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === 'Enter' && items[cursor]) {
      e.preventDefault();
      run(items[cursor]);
    }
  };

  const active = items[cursor];
  return (
    <Dialog className="palette" label="Schnellsuche" onClose={onClose} closeOnBackdrop>
      <div className="palette-body">
        <label className="palette-input">
          <Icon name="search" size={20} />
          <input
            className="bare"
            autoFocus
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="palette-list"
            aria-activedescendant={active ? `palette-${active.key}` : undefined}
            aria-autocomplete="list"
            aria-label="Schnellsuche"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={connected ? 'Befehl oder Musik suchen …' : 'Befehl suchen …'}
          />
          <kbd>Esc</kbd>
        </label>
        {/* Ansage der Trefferzahl für Screenreader, erst wenn etwas getippt wurde */}
        <div className="sr-only" role="status" aria-live="polite">
          {query.trim() ? (items.length === 0 ? 'Nichts gefunden' : `${items.length} Treffer`) : ''}
        </div>
        <ul ref={listRef} id="palette-list" role="listbox" aria-label="Treffer">
          {items.length === 0 && (
            <li className="palette-empty" role="presentation" aria-hidden="true">
              Nichts gefunden.
            </li>
          )}
          {items.map((item, i) => (
            <Fragment key={item.key}>
              {item.group !== items[i - 1]?.group && (
                <li className="palette-group" role="presentation">
                  {item.group}
                </li>
              )}
              <li
                id={`palette-${item.key}`}
                role="option"
                aria-selected={i === cursor}
                className="palette-option"
                onMouseMove={() => i !== cursor && setCursor(i)}
                onClick={() => run(item)}
              >
                {item.icon ? (
                  <span className="palette-icon" style={{ color: item.color }}>
                    <Icon name={item.icon} size={18} />
                  </span>
                ) : (
                  <Cover id={item.cover} size={80} className={item.round ? 'round' : ''} />
                )}
                <span className="palette-text">
                  <strong>{item.title}</strong>
                  {item.sub && <small>{item.sub}</small>}
                </span>
                {item.hint && <span className="palette-hint">{item.hint}</span>}
              </li>
            </Fragment>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
