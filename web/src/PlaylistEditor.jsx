import { useEffect, useRef, useState } from 'react';
import { api, jf } from './api.js';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { tap } from './haptics.js';
import { Icon } from './icons.jsx';
import { loadPlaylist } from './offline.js';
import { toTrack } from './player.jsx';

// Vollbild "Playlist bearbeiten" (am PC ein zentrierter Dialog). Geöffnet über das Ereignis
// app:playlist-edit mit detail { id, name, imageId }. Gespeichert wird erst mit "Speichern".

const MAX_SIDE = 640;
const MAX_BASE64 = 1_400_000;

// Bild mittig quadratisch zuschneiden und als JPEG-Base64 (ohne Kopf) liefern
async function cropToJpeg(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Das Bild lässt sich nicht öffnen.'));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error('Das Bild lässt sich nicht öffnen.');
    const out = Math.min(side, MAX_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    for (const quality of [0.85, 0.7, 0.5]) {
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (data.length <= MAX_BASE64) return data;
    }
    throw new Error('Das Bild ist zu groß.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export default function PlaylistEditor() {
  const [target, setTarget] = useState(null);
  useEffect(() => {
    const open = (e) => e.detail?.id && setTarget({ id: e.detail.id, name: e.detail.name || '', imageId: e.detail.imageId || null });
    window.addEventListener('app:playlist-edit', open);
    return () => window.removeEventListener('app:playlist-edit', open);
  }, []);
  if (!target) return null;
  return <Editor key={target.id} {...target} onClose={() => setTarget(null)} />;
}

function Editor({ id, name: startName, imageId, onClose }) {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState(startName);
  const [text, setText] = useState('');
  const [items, setItems] = useState([]); // Titel in der angezeigten Reihenfolge
  const [hasImage, setHasImage] = useState(Boolean(imageId));
  const [picture, setPicture] = useState(null); // { data (Base64) | null = entfernen, preview }
  const [imageError, setImageError] = useState('');
  const [dragging, setDragging] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const base = useRef({ name: startName, text: '', all: [] }); // Stand auf dem Server
  const done = useRef({ details: false, image: false, remove: false });
  const lift = useRef(null);
  const file = useRef(null);

  useEffect(() => {
    let alive = true;
    Promise.all([loadPlaylist(id), jf(`Items/${id}`).catch(() => null)])
      .then(([list, item]) => {
        if (!alive) return;
        const all = list?.Items || [];
        base.current = { name: item?.Name || startName, text: item?.Overview || '', all };
        setName(item?.Name || startName);
        setText(item?.Overview || '');
        setHasImage(Boolean(item?.ImageTags?.Primary) || Boolean(imageId));
        setItems(all.filter((entry) => entry.Type === 'Audio' && entry.PlaylistItemId));
        setLoaded(true);
      })
      .catch((err) => alive && setLoadError(err.message || 'Die Playlist lässt sich nicht laden.'));
    return () => {
      alive = false;
    };
  }, [id, imageId, startName]);

  const audio = base.current.all.filter((entry) => entry.Type === 'Audio' && entry.PlaylistItemId);
  const keptBase = audio.filter((entry) => items.some((item) => item.PlaylistItemId === entry.PlaylistItemId));
  const reordered = keptBase.some((entry, i) => entry.PlaylistItemId !== items[i]?.PlaylistItemId);
  const removed = audio.filter((entry) => !items.some((item) => item.PlaylistItemId === entry.PlaylistItemId));
  const dirty = loaded && (name.trim() !== base.current.name || text.trim() !== base.current.text || picture || removed.length > 0 || reordered);
  const canSave = dirty && name.trim() && !busy;

  const pick = async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    setImageError('');
    try {
      const data = await cropToJpeg(chosen);
      setPicture({ data, preview: `data:image/jpeg;base64,${data}` });
    } catch (err) {
      setImageError(err.message);
    }
  };

  const move = (from, to) => {
    if (to < 0 || to >= items.length || from === to) return;
    setItems((list) => {
      const next = list.slice();
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });
  };

  // Ziehen am Griff: die gezogene Zeile folgt dem Finger, die übrigen rücken beiseite
  const grip = (i) => ({
    onPointerDown(e) {
      if (e.button > 0) return;
      const row = e.currentTarget.closest('li');
      const list = row.parentElement;
      const scroller = row.closest('.pl-body');
      lift.current = { i, to: i, row, list, scroller, y: e.clientY, scroll: scroller.scrollTop, rects: [...list.children].map((n) => n.getBoundingClientRect()), height: row.offsetHeight };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ohne Zeiger-Erfassung weiter */
      }
      setDragging(i);
      tap(10);
    },
    onPointerMove(e) {
      const g = lift.current;
      if (!g) return;
      const box = g.scroller.getBoundingClientRect();
      if (e.clientY < box.top + 48) g.scroller.scrollTop -= 8;
      else if (e.clientY > box.bottom - 48) g.scroller.scrollTop += 8;
      const dy = e.clientY - g.y + (g.scroller.scrollTop - g.scroll);
      g.row.style.transform = `translate3d(0, ${dy}px, 0)`;
      const rect = g.rects[g.i];
      const middle = rect.top + rect.height / 2 + dy;
      const at = g.rects.findIndex((r) => middle >= r.top && middle < r.bottom);
      const to = at === -1 ? (middle < g.rects[0].top ? 0 : g.rects.length - 1) : at;
      if (to !== g.to) {
        g.to = to;
        tap(6);
      }
      [...g.list.children].forEach((li, k) => {
        if (k === g.i) return;
        const shift = g.i < g.to && k > g.i && k <= g.to ? -g.height : g.i > g.to && k >= g.to && k < g.i ? g.height : 0;
        li.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : '';
      });
    },
    onPointerUp: (e) => release(e, false),
    onPointerCancel: (e) => release(e, true),
    onKeyDown(e) {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
    },
  });
  const release = (e, cancelled) => {
    const g = lift.current;
    if (!g) return;
    lift.current = null;
    [...g.list.children].forEach((li) => {
      li.style.transform = '';
    });
    setDragging(null);
    if (!cancelled && g.to !== g.i) {
      move(g.i, g.to);
      tap(15);
    }
  };

  const save = async () => {
    setBusy('Speichert …');
    setError('');
    try {
      const nextName = name.trim();
      const nextText = text.trim();
      if (!done.current.details && (nextName !== base.current.name || nextText !== base.current.text)) {
        await api(`/music/playlists/${id}/details`, { method: 'POST', body: { name: nextName, description: nextText } });
        done.current.details = true;
      }
      if (!done.current.image && picture) {
        if (picture.data) await api(`/music/playlists/${id}/image`, { method: 'POST', body: { data: picture.data } });
        else await api(`/music/playlists/${id}/image`, { method: 'DELETE' });
        done.current.image = true;
      }
      if (!done.current.remove && removed.length) {
        for (const part of chunks(removed.map((entry) => entry.PlaylistItemId), 100)) {
          await api(`/music/playlists/${id}/items`, { method: 'DELETE', body: { entryIds: part } });
        }
        done.current.remove = true;
      }
      if (reordered) await applyOrder();
      window.dispatchEvent(new CustomEvent('app:playlists-changed', { detail: { id, name: nextName } }));
      onClose();
    } catch (err) {
      setError(err.message || 'Das Speichern hat nicht geklappt.');
      setBusy('');
    }
  };

  // Zielreihenfolge Platz für Platz herstellen. Einträge, die keine Titel sind, bleiben an ihrer Stelle.
  async function applyOrder() {
    const removedIds = new Set(removed.map((entry) => entry.PlaylistItemId));
    const current = base.current.all.filter((entry) => !removedIds.has(entry.PlaylistItemId)).map((entry) => entry.PlaylistItemId);
    const isTrack = new Set(items.map((item) => item.PlaylistItemId));
    const order = items.map((item) => item.PlaylistItemId);
    let next = 0;
    const target = current.map((entryId) => (isTrack.has(entryId) ? order[next++] : entryId));
    for (let at = 0; at < target.length; at++) {
      if (current[at] === target[at]) continue;
      setBusy(`Sortiert ${at + 1} von ${target.length} …`);
      try {
        await api(`/music/playlists/${id}/move`, { method: 'POST', body: { entryId: target[at], index: at } });
      } catch (err) {
        // Stand vom Server neu holen, damit ein zweiter Versuch von der echten Reihenfolge ausgeht
        try {
          const fresh = await loadPlaylist(id);
          base.current = { ...base.current, all: fresh?.Items || base.current.all };
          done.current.remove = true;
        } catch {
          /* Fehler unten melden */
        }
        throw err;
      }
      current.splice(current.indexOf(target[at]), 1);
      current.splice(at, 0, target[at]);
    }
  }

  const remove = async () => {
    setBusy('Löscht …');
    setError('');
    setConfirming(false);
    try {
      await api(`/music/playlists/${id}`, { method: 'DELETE' });
      window.dispatchEvent(new CustomEvent('app:playlists-changed', { detail: { id, deleted: true } }));
      onClose();
    } catch (err) {
      setError(err.message || 'Das Löschen hat nicht geklappt.');
      setBusy('');
    }
  };

  const shown = picture ? picture.preview : null;
  const showRemove = picture ? Boolean(picture.data) : hasImage;
  const fallback = items[0] ? toTrack(items[0]).imageId : null;

  return (
    <Dialog className="pl-sheet pl-edit" label="Playlist bearbeiten" onClose={onClose}>
      <header className="pl-bar">
        <button className="pl-bar-side" onClick={onClose} disabled={Boolean(busy)}>
          Abbrechen
        </button>
        <h2>Bearbeiten</h2>
        <button className="pl-bar-side pl-save" onClick={save} disabled={!canSave}>
          {busy ? 'Speichert …' : 'Speichern'}
        </button>
      </header>
      <div className="pl-body">
        {loadError ? (
          <p className="error" role="alert">{loadError}</p>
        ) : (
          <>
            <div className="pl-art">
              <div className="pl-art-img">
                {shown ? <img className="cover" src={shown} alt="" /> : <Cover id={hasImage ? imageId || id : fallback} size={360} eager />}
              </div>
              <input ref={file} type="file" accept="image/*" hidden onChange={pick} />
              <div className="pl-art-actions">
                <button className="pl-link" onClick={() => file.current?.click()} disabled={Boolean(busy)}>
                  Bild ändern
                </button>
                {showRemove && (
                  <button className="pl-link pl-link-dim" onClick={() => setPicture({ data: null, preview: null })} disabled={Boolean(busy)}>
                    Bild entfernen
                  </button>
                )}
              </div>
              {imageError && <p className="error" role="alert">{imageError}</p>}
              {picture && !picture.data && <p className="dim pl-hint">Das Bild wird beim Speichern entfernt.</p>}
            </div>
            <label className="pl-field">
              <span className="pl-label">Name</span>
              <input className="pl-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Name der Playlist" disabled={Boolean(busy)} />
            </label>
            <label className="pl-field">
              <span className="pl-label">Beschreibung</span>
              <textarea className="pl-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={2} placeholder="Beschreibung hinzufügen" disabled={Boolean(busy)} />
            </label>
            {!loaded ? (
              <p className="dim pl-hint">Lädt …</p>
            ) : (
              <ul className={dragging === null ? 'pl-list' : 'pl-list is-dragging'}>
                {items.map((item, i) => {
                  const track = toTrack(item);
                  return (
                    <li key={item.PlaylistItemId} className={dragging === i ? 'dragging' : ''}>
                      <button
                        className="pl-minus"
                        aria-label={`${track.name} entfernen`}
                        disabled={Boolean(busy)}
                        onClick={() => {
                          tap(10);
                          setItems((list) => list.filter((entry) => entry.PlaylistItemId !== item.PlaylistItemId));
                        }}
                      >
                        <Icon name="minus" size={16} />
                      </button>
                      <span className="pl-thumb">
                        <Cover id={track.imageId} size={96} />
                      </span>
                      <span className="pl-meta">
                        <strong>{track.name}</strong>
                        <small>{track.artist}</small>
                      </span>
                      <button className="pl-grip" aria-label={`${track.name} verschieben (Pfeil hoch oder runter)`} disabled={Boolean(busy)} {...grip(i)}>
                        <Icon name="menu" size={20} />
                      </button>
                    </li>
                  );
                })}
                {!items.length && <li className="pl-empty dim">Keine Titel in dieser Playlist.</li>}
              </ul>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            <button className="pl-delete" onClick={() => setConfirming(true)} disabled={Boolean(busy)}>
              Playlist löschen
            </button>
          </>
        )}
      </div>
      {confirming && (
        <Dialog className="picker pl-confirm" label="Playlist löschen" onClose={() => setConfirming(false)} closeOnBackdrop>
          <div className="picker-body">
            <h2>„{base.current.name || name}“ löschen?</h2>
            <p className="dim">Die Titel bleiben in deiner Bibliothek.</p>
            <button className="secondary danger" onClick={remove}>
              Playlist löschen
            </button>
            <button className="ghost" onClick={() => setConfirming(false)}>
              Abbrechen
            </button>
          </div>
        </Dialog>
      )}
    </Dialog>
  );
}
