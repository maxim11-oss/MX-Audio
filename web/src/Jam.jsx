import { useCallback, useEffect, useRef } from 'react';
import { jf } from './api.js';
import { deviceId, useDevices } from './devices.js';
import { plural } from './format.js';
import { followHere, jamState, joinJam, leaveJam, refreshJam, reportJam, startJam, useJam, wishTrack } from './jam.js';
import { correctionGap, DRIFT_S, expectedSeconds, freshWishes, hostMoved, hostReport, leads, overdue, pace, syncPlan } from './jamSync.js';
import { castTrack, toTrack, usePlayerActions, usePlayerValue } from './player.jsx';
import { tap } from './haptics.js';
import { notice } from './toast.js';

// Jam (gemeinsam hören): der Abschnitt im Fenster MX Connect, der Menüeintrag „Zur Jam hinzufügen“ und JamBridge,
// das den Stand der Jam (jam.js) mit dem Player verbindet. Gastgeber: Wünsche kommen in seine Warteschlange, er meldet,
// was läuft. Gäste: spielen auf ihrem Gerät dasselbe an derselben Stelle.

const HEARTBEAT_MS = 30000;
const HOST_CHECK_MS = 1000;
const GUEST_CHECK_MS = 2000;

async function tracksById(ids) {
  const wanted = ids.filter(Boolean);
  if (!wanted.length) return [];
  const data = await jf('Items', { ids: wanted.join(',') });
  const byId = new Map((data?.Items || []).map((item) => [item.Id, toTrack(item)]));
  return wanted.map((id) => byId.get(id)).filter(Boolean);
}

// Die Stelle im Titel, wie sie gerade ist: useProgress() läuft im Hintergrund bis zu 5 s nach
const livePosition = () => window.musikapp?.state?.()?.position ?? 0;

export function JamBridge() {
  const { jam, here } = useJam();
  const track = usePlayerValue((p) => p.track);
  const playing = usePlayerValue((p) => p.playing);
  const nextTrack = usePlayerValue((p) => p.queue[p.index + 1] || null);
  const live = useRef({});
  live.current = { track, playing, next: nextTrack };
  const lead = leads(jam, deviceId, here);

  // Mehrere Geräte im Konto: Beginnt die Musik hier, läuft vielleicht schon eine Jam (von einem anderen Gerät hergeholt)
  const { others } = useDevices();
  const looked = useRef(0);
  useEffect(() => {
    if (!playing || jam || !others.length || Date.now() - looked.current < 60000) return;
    looked.current = Date.now();
    refreshJam();
  }, [playing, others.length, jam]);

  if (!jam) return null;
  if (jam.isHost) return <HostBridge key={jam.id} jam={jam} lead={lead} live={live} track={track} playing={playing} nextId={nextTrack?.id || null} />;
  return <GuestBridge key={jam.id} jam={jam} here={here} live={live} track={track} playing={playing} />;
}

// ── Gastgeber ──
function HostBridge({ jam, lead, live, track, playing, nextId }) {
  const { addJamTracks } = usePlayerActions();
  const known = useRef(new Set()); // Wünsche, die schon in der Warteschlange stehen oder gerade geholt werden
  const taken = useRef(new Set()); // davon übernommen; gemeldet, bis der Dienst sie nicht mehr führt
  const sent = useRef(null); // letzte Meldung: { now, local } (local = Zeit dieses Geräts)
  const claim = useRef(false);
  const timer = useRef(null);
  const flying = useRef(null);
  const times = useRef([]);
  const leading = useRef(lead);
  leading.current = lead;

  // Gesammelt melden: Der neue Titel und seine Stelle stehen erst einen Augenblick nach dem Wechsel fest, und wer
  // schnell hin und her spult, soll den Dienst nicht überrennen
  const report = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(async () => {
      // Eine nach der anderen, sonst könnte ein älterer Stand zuletzt ankommen
      await flying.current;
      timer.current = null;
      if (!leading.current && !claim.current) return;
      const { track: t, next, playing: p } = live.current;
      const now = hostReport(t, next, p, livePosition());
      const local = Date.now();
      const claimed = claim.current;
      claim.current = false;
      sent.current = { now, local };
      times.current = [...times.current, local].slice(-10);
      if (claimed) followHere();
      flying.current = reportJam(now, [...taken.current], claimed);
      if (await flying.current) return;
      claim.current ||= claimed;
      sent.current = null; // beim nächsten Takt noch einmal
    }, Math.max(80, pace(times.current, Date.now())));
  }, [live]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = null;
    },
    []
  );

  // Dieses Gerät beginnt zu spielen und führt noch nicht: ab jetzt meldet es
  useEffect(() => {
    if (playing && !lead) claim.current = true;
    if (lead || claim.current) report();
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  // Titelwechsel, neuer nächster Titel, Führung übernommen, neue Gäste nach einem Neustart des Dienstes: sofort melden
  const missing = !jam.now;
  useEffect(() => {
    if (lead) report();
  }, [lead, track?.id, nextId, missing && Boolean(track), report]); // eslint-disable-line react-hooks/exhaustive-deps

  // Neue Wünsche einreihen und als übernommen melden
  const adding = useRef(Promise.resolve());
  const takeWishes = useCallback(() => {
    if (!leading.current) return;
    const open = jamState().jam?.queue || [];
    for (const key of taken.current) if (!open.some((wish) => wish.key === key)) taken.current.delete(key);
    const wishes = freshWishes(open, known.current);
    if (!wishes.length) return;
    wishes.forEach((wish) => known.current.add(wish.key));
    // Nacheinander, damit die Reihenfolge der Wünsche bleibt
    adding.current = adding.current.then(async () => {
      let found;
      try {
        found = await tracksById(wishes.map((wish) => wish.track.id));
      } catch {
        // Jellyfin antwortet gerade nicht: Der Wunsch bleibt offen, der nächste Takt versucht es wieder
        wishes.forEach((wish) => known.current.delete(wish.key));
        return;
      }
      const byId = new Map(found.map((t) => [t.id, t]));
      const tracks = wishes.map((wish) => byId.get(wish.track.id) && { ...byId.get(wish.track.id), jamBy: wish.by.name }).filter(Boolean);
      if (tracks.length < wishes.length) notice('Einen Wunsch gibt es in deiner Bibliothek nicht.', 3000);
      // Läuft und wartet hier noch nichts, beginnt die Jam mit dem ersten Wunsch
      if (tracks.length && !live.current.track) window.musikapp?.load?.({ queue: tracks.map(castTrack), index: 0, position: 0, playing: true });
      else if (tracks.length) addJamTracks(tracks);
      wishes.forEach((wish) => taken.current.add(wish.key));
      report();
    });
  }, [addJamTracks, live, report]);
  useEffect(takeWishes, [lead, jam.version, takeWishes]);

  // Sprünge im Titel erkennen und regelmäßig ein Lebenszeichen schicken
  useEffect(() => {
    if (!lead) {
      // Hier spielt es, gemeldet ist aber Pause oder nichts (etwa nach einem Neustart des Dienstes): übernehmen
      if (!playing || jam.now?.playing) return undefined;
      const wait = setTimeout(() => {
        claim.current = true;
        report();
      }, 3000);
      return () => clearTimeout(wait);
    }
    const check = setInterval(() => {
      takeWishes();
      const last = sent.current;
      if (!last || Date.now() - last.local > HEARTBEAT_MS) return report();
      if (!last.now) return;
      const expected = last.now.positionMs / 1000 + (last.now.playing ? (Date.now() - last.local) / 1000 : 0);
      if (Math.abs(expected - livePosition()) > DRIFT_S) report();
    }, HOST_CHECK_MS);
    return () => clearInterval(check);
  }, [lead, report, takeWishes, !lead && playing, !lead && jam.now?.playing]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// ── Gast ──
function GuestBridge({ jam, here, live, track, playing }) {
  const { toggle, seek } = usePlayerActions();
  const held = useRef(false); // selbst angehalten: Dann startet nichts, bis der Gast wieder auf Abspielen drückt
  const wanted = useRef(null); // Titel, der noch geladen werden muss
  const loading = useRef(false);
  const missing = useRef(null); // Titel, den es hier nicht gibt
  const seen = useRef(null); // zuletzt befolgter Stand des Gastgebers
  const fixed = useRef({ at: 0, failed: 0 }); // letztes Nachspringen
  const lead = useRef(0); // so viel später beginnt der Ton nach einem Sprung (Laden, Puffern)
  const active = useRef(here);
  active.current = here;

  const stop = () => {
    if (live.current.playing) toggle({ own: true });
  };

  // Den Titel des Gastgebers laden, gleich an seiner Stelle. Immer auf diesem Gerät, auch wenn ein anderes gewählt ist
  const load = async () => {
    if (loading.current || !wanted.current) return;
    loading.current = true;
    const id = wanted.current;
    try {
      const { now } = jamState().jam || {};
      const tracks = await tracksById([id, now?.next?.id]);
      const { jam: j, offset } = jamState();
      if (!active.current || held.current || j?.now?.track.id !== id || wanted.current !== id) return;
      wanted.current = null;
      if (tracks[0]?.id !== id) {
        missing.current = id;
        stop();
        notice(`„${j.now.track.name}“ kannst du hier nicht hören. Beim nächsten Titel geht es weiter.`, 5000);
        return;
      }
      fixed.current = { at: Date.now(), failed: 0 };
      window.musikapp?.load?.({
        queue: tracks.map(castTrack),
        index: 0,
        position: expectedSeconds(j.now, offset, Date.now()) + (j.now.playing ? lead.current : 0),
        playing: j.now.playing,
        origin: { label: 'Jam', name: `Jam von ${j.host.name}` },
      });
    } catch {
      // Kein Netz: Der Takt versucht es wieder
    } finally {
      loading.current = false;
      if (wanted.current && wanted.current !== id) load();
    }
  };

  // Mit dem Gastgeber gleichziehen
  const sync = () => {
    const { jam: j, offset } = jamState();
    if (!active.current || held.current || !j?.now) return;
    const own = { trackId: live.current.track?.id || null, playing: live.current.playing, position: livePosition() };
    const plan = syncPlan(own, j.now, offset, Date.now());
    if (plan.kind === 'load') {
      if (missing.current === j.now.track.id) return;
      wanted.current = j.now.track.id;
      load();
      return;
    }
    wanted.current = null;
    if (plan.kind === 'seek') {
      fixed.current = { at: Date.now(), failed: fixed.current.failed };
      seek(plan.at + (plan.play ? lead.current : 0));
      if (own.playing !== plan.play) toggle({ own: true });
    } else if (plan.kind === 'play' || plan.kind === 'pause') toggle({ own: true });
  };

  // Der Gastgeber hat etwas getan: mitgehen. Ein neuer Gast oder ein Wunsch ändert an der Wiedergabe nichts
  useEffect(() => {
    if (!here) {
      seen.current = null;
      return;
    }
    const before = seen.current;
    seen.current = jam.now;
    if (!jam.now || !hostMoved(before, jam.now)) return;
    if (missing.current !== jam.now.track.id) missing.current = null;
    sync();
  }, [jam, here]); // eslint-disable-line react-hooks/exhaustive-deps

  // Der Gastgeber hört etwas, das nur sein Gerät spielen kann (Spotify, eigene Datei), oder nichts mehr
  const silent = here && !jam.now;
  useEffect(() => {
    if (!silent) return undefined;
    const timer = setTimeout(() => {
      if (!live.current.playing || !fixed.current.at) return;
      stop();
      notice(`${jam.host.name} spielt gerade nichts, das du mithören kannst.`, 4000);
    }, 4000);
    return () => clearTimeout(timer);
  }, [silent]); // eslint-disable-line react-hooks/exhaustive-deps

  // Neuer nächster Titel beim Gastgeber (etwa ein Wunsch): Er kommt auch hier als Nächstes, ohne Lücke
  const nextId = jam.now?.next?.id || null;
  useEffect(() => {
    if (!here || !nextId) return undefined;
    let off = false;
    const playsJam = () => live.current.track?.id === jamState().jam?.now?.track.id;
    if (!playsJam() || live.current.next?.id === nextId) return undefined;
    tracksById([nextId])
      .then((tracks) => {
        if (off || !tracks.length || !playsJam() || live.current.next?.id === nextId) return;
        window.musikapp?.command('clearQueue');
        window.musikapp?.command('queueNext', { tracks });
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [here, nextId, track?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pause und Weiter des Gastes: Seine Pause bleibt, nach „Weiter“ springt er an die Stelle des Gastgebers.
  // Ein kurzer Aussetzer beim Titelwechsel ist keine Pause, ebenso das Ende eines Titels.
  useEffect(() => {
    if (!here) return undefined;
    if (playing) {
      if (held.current) {
        held.current = false;
        if (jamState().jam?.now?.playing) sync();
      }
      return undefined;
    }
    const timer = setTimeout(() => {
      const { now } = jamState().jam || {};
      const t = live.current.track;
      if (!now?.playing || missing.current === now.track.id || wanted.current) return;
      const atEnd = t?.durationMs && livePosition() > t.durationMs / 1000 - 5;
      if (t && !atEnd) held.current = true;
    }, 1500);
    return () => clearTimeout(timer);
  }, [playing, here]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auseinanderlaufen ausgleichen und Verpasstes nachholen
  useEffect(() => {
    if (!here) return undefined;
    const timer = setInterval(() => {
      if (held.current) return;
      if (wanted.current) return load();
      const { jam: j, offset } = jamState();
      const { track: t, playing: p } = live.current;
      if (!j?.now?.playing || !p || t?.id !== j.now.track.id || overdue(j.now, offset, Date.now())) return;
      const behind = expectedSeconds(j.now, offset, Date.now()) - livePosition();
      const { at, failed } = fixed.current;
      const age = Date.now() - at;
      // Erste Prüfung nach einem Sprung: So viel fehlte dem Ton noch, das nächste Mal gleich einrechnen
      if (at && age > 1500 && !fixed.current.learned) {
        fixed.current.learned = true;
        if (Math.abs(behind) < 4) lead.current = Math.max(0, Math.min(2.5, lead.current + behind));
      }
      if (Math.abs(behind) <= DRIFT_S) {
        if (age > 20000) fixed.current.failed = 0;
        return;
      }
      if (age < correctionGap(failed)) return;
      fixed.current = { at: Date.now(), failed: failed + 1 };
      seek(expectedSeconds(j.now, offset, Date.now()) + lead.current);
    }, GUEST_CHECK_MS);
    return () => clearInterval(timer);
  }, [here]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Menüeintrag für Titel aus Jellyfin, solange man in einer Jam ist
export function JamMenuItem({ track }) {
  const { jam } = useJam();
  if (!jam || !track || track.spotify || track.local) return null;
  return (
    <button role="menuitem" onClick={() => wishTrack(track)}>
      Zur Jam hinzufügen
    </button>
  );
}

const names = (list) => list.map((m) => m.name).join(', ');

// Abschnitt im Fenster MX Connect
export function JamSection() {
  const { available, jam, open, busy, here } = useJam();
  useEffect(() => {
    refreshJam();
    const timer = setInterval(refreshJam, 30000);
    return () => clearInterval(timer);
  }, []);
  if (available !== true) return null;
  const act = (run) => () => {
    tap();
    run();
  };
  if (jam) {
    // Wer außer mir dabei ist (Gäste sehen den Gastgeber und die anderen Gäste)
    const others = jam.members.filter((m) => m.id !== jam.self);
    return (
      <section className="jam-box" aria-label="Jam">
        <div className="jam-text">
          <strong>{jam.isHost ? 'Deine Jam' : `Jam von ${jam.host.name}`}</strong>
          <small>
            {jam.isHost
              ? jam.members.length
                ? `${names(jam.members)} ${jam.members.length === 1 ? 'hört' : 'hören'} mit. Wünsche landen in deiner Warteschlange.`
                : 'Noch niemand dabei. Deine Freunde sehen die Jam in MX Connect.'
              : !here
                ? 'Du bist auf einem anderen Gerät dabei.'
                : `Du hörst mit${others.length ? `, zusammen mit ${names(others)}` : ''}. Wünsche über „Zur Jam hinzufügen“ im Titelmenü.`}
          </small>
          {jam.queue.length > 0 && <small>{plural(jam.queue.length, 'Wunsch wartet', 'Wünsche warten')}</small>}
        </div>
        {!jam.isHost && !here ? (
          <button className="jam-btn" onClick={act(followHere)}>
            Hier mithören
          </button>
        ) : (
          <button className="jam-btn" onClick={act(leaveJam)} disabled={busy}>
            {jam.isHost ? 'Jam beenden' : 'Verlassen'}
          </button>
        )}
      </section>
    );
  }
  return (
    <section className="jam-box" aria-label="Jam">
      <div className="jam-text">
        <strong>Jam</strong>
        <small>Mit Freunden gemeinsam hören. Alle dürfen Titel wünschen.</small>
      </div>
      <button className="jam-btn" onClick={act(startJam)} disabled={busy}>
        Jam starten
      </button>
      {open.length > 0 && (
        <ul className="jam-open">
          {open.map((other) => (
            <li key={other.id}>
              <div className="jam-text">
                <strong>Jam von {other.host.name}</strong>
                <small>
                  {[other.now?.track ? `${other.now.track.name} · ${other.now.track.artist}` : null, other.members ? `${other.members} dabei` : null].filter(Boolean).join(' · ') || 'Gerade gestartet'}
                </small>
              </div>
              <button className="jam-btn" onClick={act(() => joinJam(other.id))} disabled={busy}>
                Beitreten
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
