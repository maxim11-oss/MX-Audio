import { useCallback, useMemo, useState } from 'react';
import { isNative } from './api.js';
import { PlayerContexts, useHub } from './player/contexts.jsx';
import { createProgress } from './player/progress.js';
import { usePlayerSettings } from './player/useSettings.js';
import { usePlayerRefs } from './player/refs.js';
import { useQueueActions, useQueueState } from './player/useQueue.js';
import { useFavorites } from './player/useFavorites.js';
import { useCoverColors, usePublicCover } from './player/useCoverColors.js';
import { useVideoPlayback, useVideoSearch } from './player/useVideo.js';
import { useSpotifyEvents, useSpotifyStart } from './player/useSpotify.js';
import { useAudioControls, useDecks, useGapless } from './player/useAudioChain.js';
import { useProgressReports, useReporting } from './player/useReporting.js';
import { useTrackLoad } from './player/useTrackLoad.js';
import { useSession } from './player/useSession.js';
import { moreOrigin } from './weiterspielen.js';
import { useContinue } from './player/useContinue.js';
import { useTransport } from './player/useTransport.js';
import { useSleepTimer } from './player/useSleepTimer.js';
import { useRemote } from './player/useRemote.js';
import { useMediaSession } from './player/useMediaSession.js';
import { useKeyboard } from './player/useKeyboard.js';
import { usePresence } from './player/usePresence.js';
import { useTrouble } from './player/useTrouble.js';
import { useAudioEvents } from './player/useAudioEvents.js';
import { useNetworkSwitch } from './unterwegs/useNetworkSwitch.js';

// Die nach außen sichtbare API des Players bleibt hier an einer Stelle: Kontexte und Hooks (player/contexts.jsx),
// Titel-Umwandlung (player/track.js), Klangregler und Überblendzeiten (player/audioConfig.js)
export { usePlayer, usePlayerValue, usePlayerActions, useProgress, useProgressStore, PlayerMirror, MirrorProgress, REPEAT_NEXT, REPEAT_LABEL } from './player/contexts.jsx';
export { castTrack, toTrack } from './player/track.js';
export { EQ_BANDS, EQ_PRESETS, CROSSFADE_CHOICES } from './player/audioConfig.js';

// PlayerProvider steckt nur zusammen. Die Teile liegen in player/*: Jeder Hook bekommt die gemeinsamen Refs (R, aus
// player/refs.js) und, was er sonst braucht, als Parameter. Die Reihenfolge der Aufrufe ist die Reihenfolge der Effekte
// (React führt sie in Deklarationsreihenfolge aus): Sie ist hier mit Absicht so wie früher, als alles in einer Funktion stand.
export function PlayerProvider({ children }) {
  const { volume, setVolume, repeat, setRepeat, shuffle, setShuffle, normalize, setNormalize, crossfade, setCrossfade, similar, setSimilar, eq, setEqState } = usePlayerSettings();
  const R = usePlayerRefs({ volume, eq });
  const { audioRef, deckA, deckB, analyserRef, endedRef, sleepRef } = R;

  const [playing, setPlaying] = useState(false);
  // Die Stelle läuft an React vorbei (progress.js): Sie ändert sich viermal pro Sekunde, und hier braucht sie niemand
  const [progress] = useState(createProgress);
  const setPosition = useCallback((position) => progress.set({ position }), [progress]);
  const [duration, setDurationState] = useState(0);
  const setDuration = useCallback(
    (value) => {
      progress.set({ duration: value });
      setDurationState(value);
    },
    [progress]
  );
  // Zählt Sprünge im Titel, damit der Discord-Status die Restzeit neu setzt
  const [jumps, setJumps] = useState(0);
  const [error, setError] = useState(null);

  const { queue, setQueue, index, setIndex, setState: setQueueState, live, origin: queueOrigin, setOrigin, orderRef, track, again } = useQueueState(R);
  // Angehängte ähnliche Titel (useContinue.js) zeigen „Radio zu …“, solange sie laufen; gemerkt wird nur die Herkunft der Reihe
  const origin = useMemo(() => moreOrigin(track) || queueOrigin, [track, queueOrigin]);
  const { isFavorite, toggleFavorite, markFavorite } = useFavorites({ setError });
  const shown = usePublicCover(track);
  const upcoming = queue[index + 1] || null;
  const { videoMode, setVideoMode, videoFor, videoWanted, setVideoSkips } = useVideoSearch(track, upcoming);
  const videoActive = Boolean(videoWanted);

  const startSpotify = useSpotifyStart(R, { setError, setPlaying });
  const { spareDeck, emptyDeck, fadeDecks, stopFading, ensureAnalyser } = useDecks(R);
  const { report, closeSession } = useReporting(R);
  useTrackLoad(R, { track, again, report, startSpotify, stopFading, setError, setDuration, setPlaying, setPosition });
  useSpotifyEvents(R, { playing, track, setPlaying, setError, setPosition, setDuration });
  useVideoPlayback(R, { track, videoWanted, stopFading, report, closeSession, setVideoSkips, setPosition, setDuration, setPlaying, setError });
  useSession(R, { queue, index, origin: queueOrigin });
  useCoverColors({ shown, queue, index });
  const { setEq, toggleMute } = useAudioControls(R, { volume, setVolume, normalize, shuffle, queue, index, track, setEqState });

  const { goOn } = useContinue(R, { queue, index, repeat, similar, playing, setQueue, setIndex, orderRef });
  const { restart, next, seek, previous, pauseNow, reload, toggle } = useTransport(R, {
    track, repeat, live, goOn, startSpotify, report, stopFading, setIndex, setPlaying, setError, setJumps, setPosition,
  });
  const { playTracks, addJamTracks, toggleShuffle, addToQueueHere, addToQueue, playNextHere, playNext, jumpTo, removeFromQueue, moveInQueue, clearUpcoming, clearQueue, startRadio } = useQueueActions(R, {
    queue, index, shuffle, setShuffle, setState: setQueueState, setOrigin, setError, restart, orderRef,
  });
  const { sleep, setSleep, sleepIn } = useSleepTimer(R, { pauseNow });
  useRemote(R, {
    toggle, next, previous, seek, pauseNow, closeSession, isFavorite, toggleShuffle, setRepeat, toggleMute, setVolume, startRadio, sleepIn,
    playNextHere, addToQueueHere, removeFromQueue, moveInQueue, clearUpcoming, jumpTo, queue, index, track, shown, playing, duration, volume, shuffle,
    repeat, origin, queueOrigin, setOrigin, setQueue, setIndex, orderRef,
  });
  useProgressReports({ playing, track, report });
  const reportNative = useMediaSession(R, { shown, track, toggle, previous, next, seek, playing, duration, playTracks });
  useKeyboard(R, { track, toggle, seek, next, previous, toggleMute, toggleFavorite, setVolume });
  useGapless(R, { playing, track, index, queue, repeat, sleep, crossfade, fadeDecks, videoActive, normalize, shuffle, spareDeck, emptyDeck, report, setIndex, setPlaying, setError });
  usePresence(R, { shown, track, playing, jumps, duration });

  endedRef.current = () => {
    if (sleepRef.current?.endOfTrack) return setSleep(null);
    next(true);
  };

  const { watchStall, troubled } = useTrouble(R, { playing, setPlaying, setError, setIndex, queue, index, repeat, next, reload });
  useNetworkSwitch(R, { spareDeck, emptyDeck, reload });
  const audioEvents = useAudioEvents(R, { track, setPlaying, setPosition, setDuration, setError, ensureAnalyser, report, closeSession, reportNative, watchStall, troubled });

  const value = useMemo(
    () => ({
      queue, index, track: shown, playing, volume, repeat, shuffle, sleep, error, eq, analyser: analyserRef, normalize, setNormalize, crossfade, setCrossfade, similar, setSimilar,
      setEq, setVolume, setRepeat, toggle, next, previous, seek, playTracks, addJamTracks, playNext, addToQueue, jumpTo, removeFromQueue, moveInQueue,
      clearUpcoming, clearQueue, toggleShuffle, startRadio, isFavorite, toggleFavorite, markFavorite, sleepIn, toggleMute, origin,
      // Musikvideo: video ist das gefundene Video zum Titel (oder null), videoActive ob es gerade statt der Datei läuft
      video: videoFor, videoActive, videoMode, setVideoMode,
    }),
    [
      queue, index, shown, playing, volume, repeat, shuffle, sleep, error, eq, setEq, normalize, crossfade, similar,
      toggle, next, previous, seek, playTracks, addJamTracks, playNext, addToQueue, jumpTo, removeFromQueue, moveInQueue,
      clearUpcoming, clearQueue, toggleShuffle, startRadio, isFavorite, toggleFavorite, markFavorite, sleepIn, toggleMute, origin,
      videoFor, videoActive, videoMode, setVideoMode,
    ]
  );

  const [hub, actions] = useHub(value);

  return (
    <>
      <PlayerContexts value={value} progress={progress} hub={hub} actions={actions}>
        {children}
      </PlayerContexts>
      {/* In der App kommt die Musik direkt von Jellyfin; der Klangregler braucht dafür CORS */}
      <audio
        ref={(deck) => {
          deckA.current = deck;
          if (deck && !audioRef.current) audioRef.current = deck;
        }}
        preload="metadata"
        crossOrigin={isNative ? 'anonymous' : undefined}
        {...audioEvents}
      />
      <audio ref={deckB} preload="none" crossOrigin={isNative ? 'anonymous' : undefined} {...audioEvents} />
    </>
  );
}
