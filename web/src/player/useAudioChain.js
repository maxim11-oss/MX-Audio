// Audiokette: zwei Decks, Überblenden und lückenloser Übergang, Pegel, Klangregler, Begrenzer, Lautstärke
import { useCallback, useEffect } from 'react';
import { isNative } from '../api.js';
import { afterFirstScreenIn } from '../startGate.js';
import { deckReady, handoverStep, preloadFailed } from '../gapless.js';
import { levelFactor, albumInOrder } from '../level.js';
import { isDownloaded, localAudio } from '../offline.js';
import { EQ_BANDS, EQ_Q, eqHeadroom, limiterCurve, fadeCurve, rampTo, PRELOAD_PHONE_SECONDS, PRELOAD_RETRY_MS, PRELOAD_SECONDS } from './audioConfig.js';
import { store } from './storage.js';
import * as spotify from '../spotify.js';
import * as youtube from '../youtube.js';
import { blockedHint } from './useTrackLoad.js';
import { onPhone, playsLocal, sourceFor } from '../unterwegs/stream.js';

export function useDecks(R) {
  const { audioRef, deckA, deckB, deckGains, fading, fadeTimer, analyserRef, contextRef, gainRef, filtersRef, headroomRef, deckLevels, levelValue, eqRef, volumeRef } = R;
  const spareDeck = () => (audioRef.current === deckA.current ? deckB.current : deckA.current);
  // Ein Deck leeren, damit es nichts mehr lädt oder spielt
  const emptyDeck = (deck) => {
    deck.pause();
    deck.removeAttribute('src');
    deck.load();
    delete deck.dataset.track;
    delete deck.dataset.turn;
  };
  // Die Lautstärke der beiden Decks: von from nach to überblenden, über seconds Sekunden (0: sofort umschalten)
  const fadeDecks = useCallback((from, to, seconds) => {
    const context = contextRef.current;
    const out = deckGains.current.get(from)?.gain;
    const into = deckGains.current.get(to)?.gain;
    if (!context || !out || !into) return;
    const now = context.currentTime;
    out.cancelScheduledValues(now);
    into.cancelScheduledValues(now);
    if (seconds > 0) {
      out.setValueCurveAtTime(fadeCurve(false), now, seconds);
      into.setValueCurveAtTime(fadeCurve(true), now, seconds);
    } else {
      into.setValueAtTime(1, now);
    }
  }, []);
  // Ein Wechsel von Hand (Klick, Weiter, Zurück) beendet ein laufendes Überblenden sofort
  const stopFading = useCallback(() => {
    clearTimeout(fadeTimer.current);
    const old = fading.current;
    fading.current = null;
    if (old) emptyDeck(old);
    const spare = spareDeck();
    if (spare && !spare.paused) emptyDeck(spare);
    const context = contextRef.current;
    for (const [deck, gain] of deckGains.current) {
      gain.gain.cancelScheduledValues(context.currentTime);
      gain.gain.setValueAtTime(deck === audioRef.current ? 1 : 0, context.currentTime);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Der Analyser für die Anzeige im Vollbild-Player entsteht beim ersten Abspielen (braucht eine Nutzeraktion)
  const ensureAnalyser = useCallback(() => {
    try {
      if (!contextRef.current) {
        // latencyHint 'playback': größere Ausgabepuffer. Der Standard ('interactive') ist auf kleinste Verzögerung
        // getrimmt und knackt auf Android, sobald die App im Hintergrund nur noch gedrosselte CPU-Zeit bekommt.
        const context = new AudioContext({ latencyHint: 'playback' });
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.82;
        const gain = context.createGain();
        gain.gain.value = volumeRef.current;
        const filters = EQ_BANDS.map((band, i) => {
          const filter = context.createBiquadFilter();
          filter.type = band.type;
          filter.frequency.value = band.hz;
          filter.Q.value = EQ_Q;
          filter.gain.value = eqRef.current[i];
          return filter;
        });
        const headroom = context.createGain();
        headroom.gain.value = eqHeadroom(eqRef.current, context.sampleRate);
        // Jedes Deck → eigenes Angleichen → eigener Regler fürs Überblenden → Pegelabsenkung → Klangregler → Anzeige → Lautstärke
        for (const deck of [deckA.current, deckB.current]) {
          const level = context.createGain();
          level.gain.value = deck === audioRef.current ? levelValue.current : 1;
          const fade = context.createGain();
          fade.gain.value = deck === audioRef.current ? 1 : 0;
          context.createMediaElementSource(deck).connect(level);
          level.connect(fade);
          fade.connect(headroom);
          deckLevels.current.set(deck, level);
          deckGains.current.set(deck, fade);
          deck.volume = 1;
        }
        [headroom, ...filters, analyser].reduce((from, to) => (from.connect(to), to));
        filtersRef.current = filters;
        headroomRef.current = headroom;
        // Anzeige → Begrenzer → Lautstärke (der Regler liegt hinter dem Begrenzer: Er senkt nur noch)
        const preLimit = context.createGain();
        preLimit.gain.value = 0.5;
        const limiter = context.createWaveShaper();
        limiter.curve = limiterCurve();
        limiter.oversample = '2x';
        analyser.connect(preLimit);
        preLimit.connect(limiter);
        limiter.connect(gain);
        gain.connect(context.destination);
        // Hält die App im Hintergrund oder nach einer Unterbrechung (Anruf, anderer Player) den Kontext an,
        // läuft er mit der Wiedergabe wieder an; sonst bliebe das Deck hörbar stumm oder ruckelte
        const wake = () => {
          if (context.state !== 'running' && audioRef.current && !audioRef.current.paused) context.resume().catch(() => {});
        };
        context.onstatechange = wake;
        document.addEventListener('visibilitychange', wake);
        contextRef.current = context;
        analyserRef.current = analyser;
        gainRef.current = gain;
      }
      // Auch „interrupted“ (das System hat die Ausgabe kurz weggenommen) muss geweckt werden, sonst steht die Zeit
      const state = contextRef.current.state;
      if (state !== 'running' && state !== 'closed') contextRef.current.resume().catch(() => {});
    } catch {
      // Ohne Web Audio läuft die Musik trotzdem, nur ohne Anzeige
    }
  }, []);

  // Am PC entsteht die Kette schon nach dem ersten Bildschirm statt beim ersten Abspielen: Ihr Aufbau (rund 30 ms) hielt
  // sonst den Start des ersten Songs auf. Bis etwas spielt, ruht der Kontext (suspend), damit kein stiller Tonstrom das
  // Ausgabegerät offen hält; onPlay weckt ihn über ensureAnalyser.
  useEffect(() => {
    if (isNative) return undefined;
    return afterFirstScreenIn(1500, () => {
      if (contextRef.current) return;
      ensureAnalyser();
      const context = contextRef.current;
      if (context && audioRef.current?.paused !== false && context.state === 'running') context.suspend().catch(() => {});
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { spareDeck, emptyDeck, fadeDecks, stopFading, ensureAnalyser };
}

export function useAudioControls(R, p) {
  const { audioRef, deckA, deckB, contextRef, gainRef, filtersRef, headroomRef, deckLevels, levelValue, albumModeRef, eqRef, volumeRef, lastVolume } = R;
  const { volume, setVolume, normalize, shuffle, queue, index, track, setEqState } = p;
  useEffect(() => {
    volumeRef.current = volume;
    if (volume > 0) lastVolume.current = volume;
    if (gainRef.current) rampTo(gainRef.current.gain, volume, contextRef.current);
    else for (const deck of [deckA.current, deckB.current]) deck.volume = volume;
    youtube.setVolume(volume);
    spotify.setVolume(volume);
    store('musikapp.volume', volume);
  }, [volume]);
  // Beim Titelwechsel gilt der neue Pegel sofort, damit der Anfang nicht zu laut kommt, aber nur für das Deck, das ihn
  // spielt. Beim Überblenden ist das schon das neue (audioRef zeigt vor dem Titelwechsel um); das auslaufende Deck behält
  // seinen Pegel. Ob Album- oder Titelwert gilt, wird nur beim Titelwechsel entschieden: Ein Wechsel mitten im Titel
  // wäre ein hörbarer Sprung.
  useEffect(() => {
    albumModeRef.current = albumInOrder(queue, index, shuffle);
    levelValue.current = levelFactor(track, normalize, albumModeRef.current);
    const level = deckLevels.current.get(audioRef.current);
    if (level) rampTo(level.gain, levelValue.current, contextRef.current, 0.01);
    store('musikapp.normalize', normalize);
  }, [track, normalize]); // eslint-disable-line react-hooks/exhaustive-deps
  const setEq = useCallback((values) => {
    eqRef.current = values;
    const context = contextRef.current;
    if (context) filtersRef.current.forEach((filter, i) => rampTo(filter.gain, values[i], context, 0.03));
    if (headroomRef.current) rampTo(headroomRef.current.gain, eqHeadroom(values, context.sampleRate), context, 0.03);
    setEqState(values);
    store('musikapp.eq', values);
  }, []);

  const toggleMute = useCallback(() => setVolume((v) => (v > 0 ? 0 : lastVolume.current)), []);
  return { setEq, toggleMute };
}

export function useGapless(R, p) {
  const { audioRef, handoff, fading, fadeTimer, contextRef, deckLevels, playStamp, startLead, reported, srcTurn, trouble, vid } = R;
  const { playing, track, index, queue, repeat, sleep, crossfade, fadeDecks, videoActive, normalize, shuffle, spareDeck, emptyDeck, report, setIndex, setPlaying, setError } = p;
  // Gegen Ende eines Titels aus der eigenen Bibliothek: den nächsten im zweiten Deck vorladen und rechtzeitig
  // starten. Titel desselben Albums laufen immer lückenlos ineinander, sonst gilt die eingestellte Überblendzeit.
  // Spotify-Titel, "diesen Titel wiederholen" und "Schlummern bis Titelende" enden wie gewohnt.
  // Läuft ein Musikvideo, endet der Titel mit dem Video; dann gibt es nichts vorzuladen.
  useEffect(() => {
    if (!playing || !track || track.spotify || videoActive) return undefined;
    const following = index + 1 < queue.length ? queue[index + 1] : repeat === 'all' && queue.length > 1 ? queue[0] : null;
    if (!following || following.spotify || repeat === 'one' || sleep?.endOfTrack) return undefined;
    const together = Boolean(following.albumId) && following.albumId === track.albumId;
    const seconds = together || !contextRef.current ? 0 : crossfade;
    const followIndex = index + 1 < queue.length ? index + 1 : 0;
    let timer;
    let retryAt = 0;
    const check = () => {
      // Der Vorlauf folgt der gemessenen Startverzögerung dieses Geräts (gapless.js)
      const lead = Math.max(seconds, startLead.current);
      const audio = audioRef.current;
      const spare = spareDeck();
      // pending: Im Deck steckt noch der alte Titel, sein Ende geht diesen Übergang nichts an
      if (!Number.isFinite(audio.duration) || audio.paused || trouble.current.pending) {
        timer = setTimeout(check, 250);
        return;
      }
      const left = audio.duration - audio.currentTime;
      // Vorladen gescheitert (kurz kein Netz, Datei kaputt): alle paar Sekunden neu, solange der laufende Titel noch Zeit
      // lässt. Danach gibt es keine Übergabe, sonst stünde der nächste stumm als laufend da (sein Fehler ist schon gemeldet,
      // onError gilt nur dem spielenden Deck). Der alte Titel läuft zu Ende, der Wechsel danach lädt neu (useTrouble).
      let again = false;
      if (preloadFailed(spare, following.id)) {
        if (left <= lead + 1) {
          timer = setTimeout(check, 250);
          return;
        }
        again = performance.now() >= retryAt;
        if (again) {
          retryAt = performance.now() + PRELOAD_RETRY_MS;
          delete spare.dataset.track;
        }
      }
      if (left <= seconds + (onPhone() ? PRELOAD_PHONE_SECONDS : PRELOAD_SECONDS) && spare.dataset.track !== following.id) {
        spare.dataset.track = following.id;
        // Eine Marke von einem früheren Übergang gilt für dieses Vorladen nicht
        delete spare.dataset.turn;
        // Das Deck ist noch stumm: Es bekommt jetzt den Pegel seines Titels, hart, ohne dass das auslaufende Deck davon etwas hört
        const spareLevel = deckLevels.current.get(spare);
        if (spareLevel && contextRef.current) {
          spareLevel.gain.cancelScheduledValues(contextRef.current.currentTime);
          spareLevel.gain.setValueAtTime(levelFactor(following, normalize, albumInOrder(queue, followIndex, shuffle)), contextRef.current.currentTime);
        }
        const fill = (src) => {
          if (spare.dataset.track !== following.id) return;
          // Hat das Deck schon übernommen und kam danach ein anderer Titel, gehört es nicht mehr diesem Vorladen
          if (spare.dataset.turn && spare.dataset.turn !== String(srcTurn.current)) return;
          spare.src = src;
          spare.preload = 'auto';
          spare.load();
          // Die Quelle kam erst nach dem Übergang: jetzt anspielen (load() hat das wartende play() abgebrochen)
          if (spare.dataset.turn && audioRef.current === spare && trouble.current.wants && !vid.current.owns) spare.play().catch(() => {});
        };
        // Neuer Versuch mit frischer Adresse, damit Chromium nicht die gescheiterte Antwort wiederverwendet
        const remote = () => sourceFor(following, spare, { eager: true, fresh: again });
        if (isDownloaded(following.id)) {
          playsLocal(following.id);
          localAudio(following.id).then((url) => url || remote(), remote).then(fill);
        } else {
          const src = remote();
          if (typeof src === 'string') fill(src);
          else src.then(fill);
        }
      }
      if (left > lead) {
        timer = setTimeout(check, left - lead < 1.5 ? 15 : 250);
        return;
      }
      // Hat das nächste Deck noch nicht genug geladen, wartet die Übergabe, solange der alte Titel noch läuft: sonst käme
      // Stille, bis es geladen ist. Erst die letzten 0,1 Sekunden übergeben auch ein Deck, das nicht bereit meldet
      // (manche Browser laden ein pausiertes Element nie weiter), dann wie bisher.
      if ((!deckReady(spare) || spare.dataset.track !== following.id) && left > 0.1) {
        timer = setTimeout(check, 50);
        return;
      }
      // Übergabe: das andere Deck startet, das laufende klingt aus. Jellyfin erfährt das Ende des alten Titels
      // jetzt, solange audioRef noch auf ihn zeigt; sonst ginge die Stelle des neuen (0:00) mit, und Last.fm
      // zählte ihn nicht
      if (reported.current) report('stop', reported.current, false, true);
      reported.current = null;
      spare.currentTime = 0;
      fadeDecks(audio, spare, seconds);
      handoff.current = following.id;
      audioRef.current = spare;
      fading.current = audio;
      // Eine neue Absicht: Späte Antworten älterer Ladungen (useTrackLoad) setzen jetzt keine Quelle mehr
      const turn = (srcTurn.current += 1);
      spare.dataset.turn = String(turn);
      // Messen, wie lange es bis zum ersten Ton dauert (onPlaying)
      playStamp.current = performance.now();
      // Klappt das Anspielen nicht, bleibt der neue Titel nicht stumm stehen, als liefe er (gapless.js, handoverStep)
      let tries = 0;
      const start = () =>
        spare.play().catch((error) => {
          const step = handoverStep({
            error,
            current: audioRef.current === spare && turn === srcTurn.current && !vid.current.owns,
            wants: trouble.current.wants,
            paused: spare.paused,
            mediaError: Boolean(spare.error),
            hasSrc: Boolean(spare.getAttribute('src')),
            tries,
          });
          if (step === 'nothing') return;
          console.warn(`[Wiedergabe] Übergang zu „${following.name}“: ${error?.name || error} → ${step}`);
          if (step === 'retry') {
            tries += 1;
            start();
            return;
          }
          trouble.current.wants = false;
          setPlaying(false);
          if (step === 'blocked') blockedHint(error);
          else setError(`„${following.name}“ ließ sich nicht starten. Drück auf Abspielen.`);
        });
      start();
      clearTimeout(fadeTimer.current);
      fadeTimer.current = setTimeout(() => {
        if (fading.current !== audio) return;
        fading.current = null;
        emptyDeck(audio);
      }, seconds * 1000 + 500);
      setIndex(followIndex);
    };
    check();
    return () => clearTimeout(timer);
  }, [playing, track, index, queue, repeat, sleep, crossfade, fadeDecks, videoActive, normalize, shuffle]); // eslint-disable-line react-hooks/exhaustive-deps
}
