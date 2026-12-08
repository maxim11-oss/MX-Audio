// Musikvideos von YouTube statt der Datei: Suche zum Titel, Übernahme der Wiedergabe, Meldungen des Videos
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, isNative } from '../api.js';
import { stored, store } from './storage.js';
import { PAUSE_STOP_MS } from './useReporting.js';
import * as youtube from '../youtube.js';

export function useVideoSearch(track, upcoming) {
  // Musikvideos: Ist der Schalter an und gibt es zum Titel ein Video, spielt das Video mit seinem eigenen Ton
  // statt der Datei. Gesucht wird für den laufenden und schon für den nächsten Titel (server/videos.js);
  // videos[Titel-Id] ist eine Liste (leer: keins gefunden), fehlt der Eintrag, läuft die Suche noch.
  // Lässt YouTube ein Video nicht eingebettet zu, kommt das nächste der Liste dran (videoSkips).
  const [videoMode, setVideoModeState] = useState(() => stored('musikapp.video', false));
  const setVideoMode = useCallback((on) => {
    setVideoModeState(on);
    store('musikapp.video', on);
  }, []);
  const [videos, setVideos] = useState({});
  const [videoSkips, setVideoSkips] = useState({});
  const asked = useRef(new Set());
  useEffect(() => {
    // In der Handy-App gibt es keine Musikvideos (Maxims Wahl): dort wird gar nicht erst gesucht
    if (isNative) return;
    // Den nächsten Titel nur vorab suchen, wenn Videos an sind; sonst nur den laufenden (für den Umschalter)
    for (const item of videoMode ? [track, upcoming] : [track]) {
      if (!item || item.spotify || asked.current.has(item.id)) continue;
      asked.current.add(item.id);
      const query = new URLSearchParams({ artist: item.mainArtist || item.artist, title: item.name, length: String(Math.round((item.durationMs || 0) / 1000)) });
      api(`/videos/find?${query}`)
        .then((data) => setVideos((known) => ({ ...known, [item.id]: data?.videos || [] })))
        .catch(() => {
          // Beim nächsten Mal neu versuchen (YouTube nicht erreichbar)
          asked.current.delete(item.id);
          setVideos((known) => ({ ...known, [item.id]: [] }));
        });
    }
  }, [track?.id, upcoming?.id, videoMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const videoFor = track && !track.spotify && !isNative ? videos[track.id]?.[videoSkips[track.id] || 0] || null : null;
  const videoWanted = videoMode ? videoFor : null;
  return { videoMode, setVideoMode, videoFor, videoWanted, setVideoSkips };
}

export function useVideoPlayback(R, p) {
  const { audioRef, vid, startWanted, positionRef, trackRef, endedRef, volumeRef, reported, listen, pauseTimer } = R;
  const { track, videoWanted, stopFading, report, closeSession, setVideoSkips, setPosition, setDuration, setPlaying, setError } = p;
  // Video an oder aus: Das Video übernimmt den Titel von der Datei (an der entsprechenden Stelle) oder gibt ihn
  // zurück. Läuft dieser Effekt nach einem Titelwechsel, hat der Wechsel die Datei schon gestartet oder bewusst
  // nicht (nach dem Neustart der App); daran erkennt das Video, ob es gleich abspielen soll.
  useEffect(() => {
    const audio = audioRef.current;
    const v = vid.current;
    const item = trackRef.current;
    const fileLength = (item?.durationMs || 0) / 1000;
    if (videoWanted && item && !item.spotify) {
      if (v.owns && v.trackId === item.id && v.videoId === videoWanted.id) return;
      let start = 0;
      let autoplay;
      if (v.owns && v.trackId === item.id) autoplay = v.intent;
      else {
        autoplay = !audio.paused || startWanted.current;
        // Mitten im Titel eingeschaltet: im Video an der entsprechenden Stelle weiter
        if (!v.owns && audio.currentTime > 5 && fileLength) start = (audio.currentTime / fileLength) * videoWanted.seconds;
      }
      Object.assign(v, { owns: true, trackId: item.id, videoId: videoWanted.id, at: start, length: videoWanted.seconds, paused: !autoplay, intent: autoplay });
      stopFading();
      audio.pause();
      positionRef.current = start;
      setPosition(start);
      setDuration(videoWanted.seconds);
      setPlaying(autoplay);
      youtube.load(videoWanted.id, start, autoplay, volumeRef.current);
      return;
    }
    if (!v.owns) return;
    const back = Boolean(item && !item.spotify && v.trackId === item.id);
    const at = back && v.length ? (Math.min(v.at, v.length) / v.length) * fileLength : 0;
    const resume = back && v.intent;
    Object.assign(v, { owns: false, trackId: null, videoId: null, paused: true, intent: false });
    youtube.stop();
    // Ein neuer Titel ohne Video läuft schon über die Datei; derselbe Titel geht dort weiter, wo das Video war
    if (!back) return;
    audio.currentTime = at;
    positionRef.current = at;
    setPosition(at);
    setDuration(fileLength);
    if (resume) audio.play().catch(() => {});
    else setPlaying(false);
  }, [track?.id, videoWanted?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Was der Player von YouTube meldet: Stelle, Länge, Abspielen, Pause, Ende, Fehler
  useEffect(
    () =>
      youtube.onState(({ state, time, duration: length, error: problem }) => {
        const v = vid.current;
        if (!v.owns) return;
        const item = trackRef.current;
        if (problem !== undefined) {
          // Dieses Video darf nicht eingebettet werden oder ist weg: das nächste zum Titel, sonst wieder die Datei
          const id = v.trackId;
          setVideoSkips((skips) => ({ ...skips, [id]: (skips[id] || 0) + 1 }));
          return;
        }
        if (Number.isFinite(time)) {
          v.at = time;
          positionRef.current = time;
          setPosition(time);
          // Gehörte Zeit, umgerechnet auf die Länge der Datei wie bei der Meldung
          const now = listen.current;
          if (item && state === 'playing' && now?.id === item.id && reported.current?.id === item.id && v.length && item.durationMs) {
            now.listened.tick((time / v.length) * (item.durationMs / 1000), performance.now());
          }
        }
        if (length) {
          v.length = length;
          setDuration(length);
        }
        if (state === 'playing') {
          Object.assign(v, { paused: false, intent: true });
          setPlaying(true);
          setError(null);
          clearTimeout(pauseTimer.current);
          if (!item) return;
          if (reported.current?.id === item.id) report('progress', item, false);
          else {
            if (reported.current) report('stop', reported.current);
            reported.current = item;
            report('start', item);
          }
        } else if (state === 'paused') {
          v.paused = true;
          setPlaying(false);
          listen.current?.listened.jump();
          if (item && reported.current?.id === item.id) {
            report('progress', item, true);
            clearTimeout(pauseTimer.current);
            pauseTimer.current = setTimeout(() => closeSession(true), PAUSE_STOP_MS);
          }
        } else if (state === 'ended') {
          v.paused = true;
          v.at = v.length;
          endedRef.current();
        }
      }),
    [report, closeSession]
  );
}
