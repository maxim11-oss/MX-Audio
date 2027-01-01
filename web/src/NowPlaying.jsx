import { flushSync } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cover } from './api.js';
import { Cover } from './Cover.jsx';
import Dialog from './Dialog.jsx';
import { Seek } from './nowplaying/Seek.jsx';
import { Visualizer } from './nowplaying/Visualizer.jsx';
import { Lyrics } from './nowplaying/Lyrics.jsx';
import { measureLyrics, openLyrics } from './nowplaying/lyricsMotion.js';
import { LiveLine } from './nowplaying/LiveLine.jsx';
import { QueueActions, Upcoming } from './nowplaying/Upcoming.jsx';
import { useSource } from './nowplaying/source.js';
import { useMobileLine } from './unterwegs/stream.js';
import { Sound } from './nowplaying/Sound.jsx';
import { PhoneTop } from './nowplaying/PhoneTop.jsx';
import { TrackTitle } from './nowplaying/TrackTitle.jsx';
import { Transport } from './nowplaying/Transport.jsx';
import { Extras } from './nowplaying/Extras.jsx';
import { useCloseDrag, useCoverCarousel, useInlineLyrics, useSheetDrag, useWakeLock } from './nowplaying/hooks.js';
import { Icon } from './icons.jsx';
import { openArtistTarget } from './ArtistLinks.jsx';
import { artistsOf } from './artistNames.js';
import { localImage } from './offline.js';
import { MS } from './motion.js';
import Farbfeld, { Schleier } from './konzept/Farbfeld.jsx';
import { useCoverColorsOn } from './konzept/useCoverColorsOn.js';
import { prepareCoverFlight } from './konzept/coverFlight.js';
import { clearMotion, slideIn, slideOut, swipe as fingerSwipe } from './swipe.js';
import { useNarrow } from './narrow.js';
import { handheld, isTablet, useTablet } from './tablet.js';
import './tablet-player.css';
import { tap } from './haptics.js';
import { useQueueSheet } from './queueGestures.js';
import PlayerDepth, { PlayerMiniBar } from './PlayerDepth.jsx';
import VideoSwitch from './VideoSwitch.jsx';
import { Aura, useLive, usePulse } from './live.jsx';
import { CoverFlow } from './CoverFlow.jsx';
import { usePlayer } from './player.jsx';
import './queue-actions.css';
import { calm } from './util.js';
import { WindowButtons } from './TitleBar.jsx';

export default function NowPlaying({ onClose, view: initialView = 'lyrics' }) {
  const p = usePlayer();
  const { track } = p;
  const [view, setView] = useState(initialView);
  // Beim Öffnen wächst das Cover aus der Player-Leiste; erst der nächste Titel steigt wieder von selbst auf
  const opened = useRef(track?.id);
  // Am Handy und am Touch-Tablet gleitet der Player von unten herein. Damit das flüssig bleibt, entsteht beim Öffnen
  // nur der erste Bildschirm; Karten, Farbfeld, Schein und Bass-Puls kommen erst, wenn er oben steht (settled).
  const [settled, setSettled] = useState(() => !handheld() || calm());
  const source = useSource(track?.spotify || track?.local || !settled ? null : track?.id);
  // Fürs Mobilnetz umgewandelt: Dann steht da, was wirklich spielt
  const mobile = useMobileLine(track?.id);
  // Auf dem Handy liegen Songtext, Warteschlange und Klang auf einer eigenen Seite über dem Player
  const narrow = useNarrow();
  const coverColors = useCoverColorsOn();
  // Tablet (PC-Layout mit Finger, tablet.js): behält Cover und Seitenspalte nebeneinander bzw. untereinander, bekommt
  // aber die Gesten des Handys (Herunterziehen, Cover wischen); tablet-player.css regelt die Größen
  const tablet = useTablet() && !narrow;
  const [sheet, setSheet] = useState(false);
  // Lebendiger Player. Handy: Farbfeld im Hintergrund, Schein hinter dem Cover geht mit dem Bass mit (live.jsx).
  // PC mit Maus: das treibende, verwischte Cover als Raum (CoverFlow.jsx). Tablet und Musikvideo: wie bisher.
  const liveWanted = useLive();
  const lively = liveWanted && narrow && settled;
  const flowing = liveWanted && !narrow && !tablet && !p.videoActive && !document.documentElement.classList.contains('touch');
  const coverBox = useRef(null);
  const aura = useRef(null);
  const flowBox = useRef(null);
  // past: Am Handy sind Cover und Bedienelemente nach oben hinausgescrollt; dann ruht auch der Puls
  const [past, setPast] = useState(false);
  usePulse(p.analyser, (lively || flowing) && p.playing && !sheet && !past, [coverBox, flowBox]);
  const [inlineLyrics, toggleLyrics] = useInlineLyrics(coverBox);
  // Wischen neben dem Cover (Titelblock, Songtext): nach links zeigt den Songtext, nach rechts wieder das große Cover
  const area = useRef(null);
  const areaStart = (e) => {
    area.current = narrow && !e.target.closest('.np-cover, input, [role="menu"], .np-queue, .np-sound, .np-depth, .np-mini') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  };
  const areaEnd = (e) => {
    const start = area.current;
    area.current = null;
    if (!start || sheet) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0 === inlineLyrics) return;
    tap();
    toggleLyrics();
  };
  const lyricsFrom = useRef(null);
  const show = (next) => {
    lyricsFrom.current = narrow && !sheet && next === 'lyrics' ? measureLyrics(coverBox.current?.closest('.np')) : null;
    setView(next);
    if (narrow) setSheet(true);
  };
  // Seite (Warteschlange, Songtext, Klang) schließen: per Knopf gleitet sie nach unten hinaus
  const side = useRef(null);
  const head = useRef(null);
  // Songtext im Vollbild: Zeile und Cover fliegen vom Player an ihren Platz (nowplaying/lyricsMotion.js)
  useLayoutEffect(() => {
    const from = lyricsFrom.current;
    if (!sheet || view !== 'lyrics' || !from) return undefined;
    return openLyrics(side.current, from);
  }, [sheet, view]);
  const stage = useRef(null);
  // Am Handy scrollt der Player senkrecht: oben die Bedienelemente, darunter Karten (PlayerDepth.jsx)
  const scroller = useRef(null);
  const controls = useRef(null);
  // Erst abräumen, dann den Zustand sofort umschalten, damit die Seite nicht noch einmal aufblitzt
  const dropSheet = () => {
    flushSync(() => setSheet(false));
    if (side.current) clearMotion(side.current);
  };
  // Warteschlange am Handy: Bottom-Sheet mit zwei Rastpunkten (halbe Höhe, Vollbild; queueSheet in queueGestures.js)
  // statt der Vollbild-Seite. Kommt man vom Songtext oder Klang dorthin, steht die Seite schon oben und bleibt es.
  const queueMode = narrow && sheet && view === 'queue';
  const sheetBefore = useRef(false);
  useEffect(() => {
    sheetBefore.current = sheet;
  });
  const scrim = useRef(null);
  const queueSheetCtl = useQueueSheet({
    active: queueMode,
    sheetRef: side,
    scrimRef: scrim,
    scroller: '.np-queue',
    head: '.queue-handle, .np-sheet-head, .tabs, .queue-bar',
    snap: sheetBefore.current ? 'full' : 'half',
    animateIn: !sheetBefore.current,
    onClose: () => dropSheet(),
  });
  const closeSheet = () => (queueMode ? queueSheetCtl.dismiss() : slideOut(side.current, () => dropSheet()));
  // Zurück und Esc schließen zuerst diese Seite, dann den Player
  const close = sheet ? closeSheet : onClose;

  // Ziehen auf dem Handy: Der Player folgt dem Finger nach unten und schließt oder federt zurück (swipe.js).
  // Nach oben öffnet die Warteschlange. Im Songtext, auf dem Regler und in Listen bleibt das Wischen beim
  // Scrollen und Spulen. Die Handler holen sich den aktuellen Stand aus live, damit der Effekt nicht neu startet.
  const live = useRef({});
  live.current = { sheet, show, onClose, dropSheet, queueMode };
  const hasTrack = Boolean(track);
  useCloseDrag({ narrow, tablet, hasTrack, stage, scroller, live });
  const { strip, ghost, swipeTo } = useCoverCarousel({ track, index: p.index, inlineLyrics, stage });
  // Songtext, Warteschlange, Klang: Die Seite gleitet genauso herein, erst wenn sie gezeichnet ist
  useLayoutEffect(() => {
    // Die Warteschlange gleitet selbst herein (queueSheet), und zwar nur bis zur halben Höhe
    // Der Songtext gleitet nicht herein, er wächst aus dem Player (oben, lyricsFrom)
    if (!narrow || !sheet || view === 'queue' || lyricsFrom.current) return undefined;
    return slideIn(side.current, MS.slow);
  }, [narrow, sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  // Hereingleiten am Handy (slideIn in swipe.js): startet erst, wenn der Player einmal gezeichnet ist
  useLayoutEffect(() => {
    if (settled) return undefined;
    const node = stage.current?.closest('.np');
    if (!node) {
      setSettled(true);
      return undefined;
    }
    // Am Handy fliegt dabei das Cover aus der Leiste an seinen Platz (konzept/coverFlight.js)
    const flight = narrow ? prepareCoverFlight(node) : null;
    const stop = slideIn(node, MS.slow, flight?.start);
    const timer = setTimeout(() => setSettled(true), MS.slow + 60);
    return () => {
      stop();
      flight?.cancel();
      clearTimeout(timer);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Kopfzeile erst zeigen, wenn die Knöpfe oben aus dem Bild gescrollt sind
  useEffect(() => {
    const box = scroller.current;
    const node = controls.current;
    if (!narrow || !box || !node) {
      setPast(false);
      return undefined;
    }
    const watch = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting && entry.boundingClientRect.bottom < entry.rootBounds.top + 8), { root: box });
    watch.observe(node);
    return () => watch.disconnect();
  }, [narrow, hasTrack]);
  // Neuer Titel: wieder nach oben, damit man die Bedienelemente sieht
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [track?.id]);
  useSheetDrag({ narrow, sheet, side, live });

  useEffect(() => {
    if (!track) onClose();
  }, [track, onClose]);
  // Songtext im Vollbild: Der Bildschirm bleibt an, solange Musik läuft (sonst dimmt das Handy beim Mitlesen)
  const reading = narrow && sheet && view === 'lyrics' && p.playing;
  useWakeLock(reading);
  // Auf Touch-Geräten soll kein Knopf nach dem Öffnen markiert sein (das Fenster fokussiert sonst den Zurück-Pfeil)
  useEffect(() => {
    if (!window.matchMedia('(max-width: 760px) and (hover: none)').matches && !isTablet()) return;
    const active = document.activeElement;
    if (active?.matches?.('.np button')) active.blur();
  }, []);
  if (!track) return null;

  // Hintergrund: das Cover, stark verschwommen. Ein kleines Bild reicht dafür und kostet beim Weichzeichnen
  // kaum etwas; heruntergeladen kommt es aus dem Speicher, sonst von Jellyfin
  const backdrop = localImage(track.imageId, 96) || cover(track.imageId, 96);
  // Der treibende Hintergrund am PC braucht etwas mehr Bild als 96 px, sonst zeigt die Unschärfe Kanten
  const flowSrc = track.imageId ? localImage(track.imageId, 300) || cover(track.imageId, 300) : backdrop;
  // Plätze des Karussells: voriger, laufender, nächster Titel. Der Schlüssel hängt am Platz in der Warteschlange,
  // damit ein Cover beim Titelwechsel dasselbe Element bleibt und nur seinen Platz tauscht. Nachbarn gibt es
  // erst, wenn der Player oben steht, und nicht beim kleinen Cover mit Songtext.
  const neighbours = settled && !inlineLyrics;
  const before = p.queue[p.index - 1];
  const after = p.queue[p.index + 1];
  const slots = [
    neighbours && (ghost?.dir === 1 ? { key: 'ghost', place: 'prev', imageId: ghost.imageId } : before && { key: `${before.id}:${p.index - 1}`, place: 'prev', imageId: before.imageId }),
    { key: `${track.id}:${p.index}`, place: 'now', imageId: track.imageId },
    neighbours && (ghost?.dir === -1 ? { key: 'ghost', place: 'next', imageId: ghost.imageId } : after && { key: `${after.id}:${p.index + 1}`, place: 'next', imageId: after.imageId }),
  ].filter(Boolean);
  const favorite = p.isFavorite(track);
  const go = (target) => {
    openArtistTarget(target);
    onClose();
  };
  const artists = artistsOf(track);

  return (
    // Läuft am PC ein Musikvideo: Kino-Ansicht, das Video so groß wie möglich (siehe video.css)
    <Dialog className={p.videoActive && !narrow ? 'np np-kino' : lively ? 'np live' : flowing ? 'np flow' : 'np'} label="Aktueller Titel" onClose={close}>
      {/* Handy: alle Farben des Covers hinter dem Player, nicht nur eine (konzept/licht.css) */}
      {narrow && coverColors && track.imageId && <Farbfeld className="np-feld" imageId={track.imageId} />}
      {lively && <Aura innerRef={aura} playing={p.playing && !sheet} />}
      {flowing && <CoverFlow innerRef={flowBox} src={flowSrc} playing={p.playing} />}
      {flowing && <Schleier imageId={track.imageId} />}
      {backdrop && !narrow && !flowing && <img className="np-backdrop" src={backdrop} alt="" key={track.imageId} onError={(e) => (e.currentTarget.hidden = true)} />}
      <button className="icon-btn np-close" onClick={onClose} aria-label="Schließen">
        <Icon name="close" size={22} />
      </button>
      {/* Der große Player liegt als modales Fenster über allem, auch über den Fensterknöpfen der App: hier noch einmal */}
      <WindowButtons />

      <div className="np-main" ref={scroller}>
        <section className="np-stage" ref={stage} onTouchStart={areaStart} onTouchEnd={areaEnd}>
          {narrow && <PlayerMiniBar track={track} past={past && !sheet} scroller={scroller} />}
          <div className="np-first">
          {narrow && (
            <PhoneTop track={track} p={p} artists={artists} go={go} onClose={onClose} />
          )}
          {/* Am Handy bleibt dieser Platz über Titelwechsel hinweg stehen (das Karussell bewegt sich darin); am PC
              entsteht er mit jedem Titel neu und steigt auf */}
          <div
            ref={coverBox}
            className={['np-cover', p.playing && 'playing', (narrow || track.id === opened.current) && 'arrived', narrow && inlineLyrics && 'small', p.videoActive && 'np-video'].filter(Boolean).join(' ')}
            key={narrow ? 'phone' : track.id}
            {...(narrow
              ? {
                  onClick: () => {
                    tap();
                    p.toggle();
                  },
                }
              : !p.videoActive
                ? {
                    // Tablet und PC wie am Handy: Antippen oder Klicken hält an und spielt weiter
                    onClick: () => {
                      tap();
                      p.toggle();
                    },
                    // Tablet: Cover nach links oder rechts wischen = Weiter oder Zurück (Cover gleitet hinaus, das neue steigt auf)
                    ...(tablet
                      ? fingerSwipe({
                          exit: true,
                          onLeft: () => {
                            tap();
                            p.next();
                          },
                          onRight: () => {
                            tap();
                            p.previous();
                          },
                        })
                      : {}),
                  }
                : {})}
          >
            {/* Läuft das Musikvideo, liegt es über diesem Platz (VideoLayer.jsx) */}
            {p.videoActive ? (
              <div className="video-slot" data-video-slot />
            ) : narrow ? (
              <div className="np-strip" ref={strip} {...fingerSwipe({ onLeft: swipeTo(() => p.next()), onRight: swipeTo(() => p.previous()), exit: 'handoff' })}>
                {slots.map((slot) => (
                  <span key={slot.key} className={`np-slot ${slot.place}`}>
                    <Cover id={slot.imageId} size={700} eager sync />
                  </span>
                ))}
              </div>
            ) : (
              <Cover id={track.imageId} size={700} eager />
            )}
          </div>
          {/* Am Handy keine Musikvideos, also auch kein Umschalter unter dem Cover */}
          {/* Am Tablet steht er als Text in der unteren Reihe; nur neben einem laufenden Video bleibt er hier */}
          {p.video && !narrow && (!tablet || p.videoActive) && <VideoSwitch className="video-switch np-video-switch" />}
          {narrow && inlineLyrics && (
            <div className="np-inline-lyrics">
              <Lyrics track={track} key={track.id} />
            </div>
          )}

          {/* Handy: die gerade gesungene Zeile über dem Titel; mit dem Songtext unter dem Cover wäre sie doppelt */}
          {narrow && !inlineLyrics && <LiveLine track={track} key={track.id} onOpen={() => show('lyrics')} />}

          <TrackTitle track={track} p={p} artists={artists} go={go} favorite={favorite} narrow={narrow} tablet={tablet} source={source} mobile={mobile} fresh={track.id === opened.current} />

          {/* Auf dem Handy ist die Anzeige ausgeblendet; sie liefe sonst unsichtbar mit 60 Bildern pro Sekunde */}
          {!narrow && !tablet && <Visualizer />}
          <Seek />

          <Transport p={p} narrow={narrow} controls={controls} />

          <Extras p={p} track={track} narrow={narrow} tablet={tablet} inlineLyrics={inlineLyrics} toggleLyrics={toggleLyrics} show={show} />
          </div>
          {narrow && settled && <PlayerDepth track={track} source={mobile || source} show={show} go={go} />}
        </section>

        {queueMode && <div ref={scrim} className="queue-scrim" onClick={queueSheetCtl.dismiss} aria-hidden="true" />}
        <section ref={side} className={sheet && narrow ? (view === 'lyrics' ? 'np-side open lyrics-full' : queueMode ? 'np-side open queue-sheet' : 'np-side open') : 'np-side'}>
          {queueMode && (
            <button type="button" className="queue-handle" onClick={queueSheetCtl.toggle} aria-label="Warteschlange vergrößern oder verkleinern">
              <span aria-hidden="true" />
            </button>
          )}
          {/* Songtext im Vollbild: Griff wie beim Warteschlangen-Sheet; Ziehen am Griff oder Kopf schließt (useSheetDrag) */}
          {sheet && narrow && view === 'lyrics' && (
            <div className="lyrics-grip" aria-hidden="true">
              <span />
            </div>
          )}
          {sheet && narrow && (
            <header className="np-sheet-head" ref={head}>
              {/* Im Songtext dasselbe Bild wie im Player: Es fliegt groß los und soll dabei scharf sein */}
              <Cover id={track.imageId} size={view === 'lyrics' ? 700 : 96} eager={view === 'lyrics'} sync={view === 'lyrics'} />
              <p>
                <strong>{track.name}</strong>
                <small>{track.artist}</small>
              </p>
              <button className="icon-btn" onClick={closeSheet} aria-label="Zurück zum Player">
                <Icon name="close" size={22} />
              </button>
            </header>
          )}
          {queueMode ? (
            // Warteschlange am Handy: eine schmale Zeile, links die Überschrift, rechts die Knöpfe (Songtext hat sein eigenes Vollbild)
            <div className="queue-bar">
              <h2>Als Nächstes</h2>
              {/* Knöpfe rechts als eigene, leisere Gruppe: Sie sind Aktionen, keine Reiter */}
              <div className="queue-bar-actions">
                <QueueActions short />
                <button type="button" className="link" onClick={() => show('sound')} data-local-only>
                  Klang
                </button>
              </div>
            </div>
          ) : (
            <div className="tabs" role="group" aria-label="Ansicht">
              <button aria-pressed={(!narrow || sheet) && view === 'lyrics'} onClick={() => show('lyrics')}>
                Songtext
              </button>
              <button aria-pressed={(!narrow || sheet) && view === 'queue'} onClick={() => show('queue')}>
                Als Nächstes
              </button>
              <button aria-pressed={(!narrow || sheet) && view === 'sound'} onClick={() => show('sound')} data-local-only>
                Klang
              </button>
            </div>
          )}
          {(!narrow || sheet) && (view === 'lyrics' ? <Lyrics track={track} key={track.id} fill={!narrow} go={go} anchor={narrow ? 0.52 : 0.4} /> : view === 'queue' ? <Upcoming go={go} bare={queueMode} /> : <Sound track={track} source={mobile || source} />)}
          {sheet && narrow && (
            // Im Songtext steht über den Knöpfen auch der Regler, damit man beim Mitlesen spulen kann
            <footer className="np-sheet-foot">
            {view === 'lyrics' && <Seek />}
            <div className="np-sheet-controls">
              <button className="icon-btn" onClick={p.previous} aria-label="Zurück">
                <Icon name="previous" size={24} />
              </button>
              <button className="play-btn" onClick={() => {
 tap();
 p.toggle();
 }} aria-label={p.playing ? 'Pause' : 'Abspielen'}>
                <Icon name={p.playing ? 'pause' : 'play'} size={24} />
              </button>
              <button className="icon-btn" onClick={() => p.next()} aria-label="Weiter">
                <Icon name="next" size={24} />
              </button>
            </div>
            </footer>
          )}
        </section>
      </div>
    </Dialog>
  );
}

// Der Songtext der rechten Spalte kommt mit derselben Datei (PlayerBar.jsx, loadNow)
export { Lyrics } from './nowplaying/Lyrics.jsx';
