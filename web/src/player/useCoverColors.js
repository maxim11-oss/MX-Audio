// Cover des laufenden Titels: Ersatz aus öffentlichen Katalogen, Farben für die Oberfläche, Vorwärmen der Bilder
import { useEffect, useMemo, useState, useRef } from 'react';
import { warmCover } from '../CoverSwap.jsx';
import { api, isNative, cover } from '../api.js';
import { useSteered } from '../devices.js';
import { coverColorsOn } from '../theme.js';
import { measureCover } from '../tint.js';

export function usePublicCover(track) {
  // Hat ein Titel aus Jellyfin kein Cover, sucht der eingebaute Server dasselbe Album in öffentlichen Katalogen
  // (Spotify, Apple Music). Gezeigt wird es überall, wo der laufende Titel erscheint; die Warteschlange behält
  // den Titel, wie er war.
  const [publicCovers, setPublicCovers] = useState({});
  const coverKey = track && !track.imageId && !track.spotify && !isNative ? `${track.artist}|${track.album || track.name}` : null;
  useEffect(() => {
    if (!coverKey || coverKey in publicCovers) return;
    const query = new URLSearchParams({ artist: track.artist, album: track.album, title: track.name });
    api(`/covers/find?${query}`)
      .then((data) => setPublicCovers((known) => ({ ...known, [coverKey]: data?.url || null })))
      .catch(() => setPublicCovers((known) => ({ ...known, [coverKey]: null })));
  }, [coverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (coverKey && publicCovers[coverKey] ? { ...track, imageId: publicCovers[coverKey] } : track), [track, coverKey, publicCovers]);
  return shown;
}

// Bilder, die schon im Hintergrund angefordert wurden
const warmed = new Set();

export function useCoverColors(p) {
  const { shown, queue, index } = p;
  // Die Farbe des geladenen Titels: Flächen und Schrift (Farbton), Akzent (Knöpfe, Markierungen, Regler) und
  // Stimmung (Schein im Hintergrund). Wie bei Spotify bleibt die App schwarz: Die Werte liegen nur als --cover-…
  // bereit (siehe app.css). Der große Player rechnet daraus seine Flächen, am PC färbt sich außerdem der obere Rand
  // des Inhalts. Ohne Titel oder Cover und wenn die Cover-Farben in den Einstellungen aus sind, gilt das Farbschema.
  // Zeigen Leiste und großer Player ein anderes Gerät (MX Connect, RemotePlayer.jsx), gilt dessen Cover: Sonst bliebe
  // die Farbe beim Titelwechsel am PC auf dem Titel stehen, der zuletzt am Handy lief. '' heißt: Titel dort ohne Cover.
  const steeredImage = useSteered((device) => (device.track ? device.track.imageId || '' : undefined));
  const coverImage = steeredImage !== undefined ? steeredImage || null : shown?.imageId || null;
  const [coverColors, setCoverColors] = useState(coverColorsOn);
  const coverApplied = useRef({ state: null });
  const coverFrame = useRef(0);
  useEffect(() => {
    const changed = (event) => setCoverColors(event.detail);
    window.addEventListener('app:cover-colors', changed);
    return () => window.removeEventListener('app:cover-colors', changed);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    const names = ['ambient', 'accent', 'hue', 'sat'];
    // Zuletzt gesetzte Werte: Ein Titelwechsel mit gleicher Farbe (Album) berührt :root nicht und löst keine neue
    // Stilberechnung für die ganze Seite aus. Geschrieben wird gebündelt im nächsten Frame.
    const applied = coverApplied.current;
    const paint = (fn) => {
      cancelAnimationFrame(coverFrame.current);
      coverFrame.current = requestAnimationFrame(fn);
    };
    const neutral = () =>
      paint(() => {
        if (applied.state === 'neutral') return;
        applied.state = 'neutral';
        for (const name of names) {
          root.style.removeProperty(`--${name}`);
          root.style.removeProperty(`--cover-${name}`);
        }
      });
    if (!coverColors || !coverImage) {
      neutral();
      return undefined;
    }
    let alive = true;
    measureCover(coverImage).then((found) => {
      if (!alive) return;
      if (!found) return neutral();
      const { color, accent, hue, tone } = found;
      const values = { ambient: color, accent, hue, sat: tone };
      paint(() => {
        for (const name of names) {
          if (applied.state === 'set' && applied[name] === values[name]) continue;
          root.style.setProperty(`--cover-${name}`, values[name]);
          root.style.removeProperty(`--${name}`);
          applied[name] = values[name];
        }
        applied.state = 'set';
      });
    });
    return () => {
      alive = false;
    };
  }, [coverImage, coverColors]); // eslint-disable-line react-hooks/exhaustive-deps

  // Das große Cover (und das des nächsten Titels) lädt schon beim Titelwechsel im Hintergrund: Der große Player
  // fordert es in 700 Pixeln an, ein anderes Bild als das kleine der Leiste, und stünde sonst erst nach dem Öffnen da
  const upcomingImage = queue[index + 1]?.imageId;
  useEffect(() => {
    const timer = setTimeout(() => {
      // 700 für großen Player und „Läuft gerade“, 120 für die Leiste: fertig dekodiert, damit der Wechsel
      // ohne Wartezeit überblendet (CoverSwap.jsx)
      for (const id of [shown?.imageId, upcomingImage]) {
        for (const size of [700, 120]) {
          const src = id && cover(id, size);
          if (src && !warmed.has(src)) {
            warmed.add(src);
            warmCover(id, size);
          }
        }
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [shown?.imageId, upcomingImage]);
}
