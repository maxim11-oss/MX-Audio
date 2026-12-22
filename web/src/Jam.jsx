import { useEffect, useRef } from 'react';
import { jf } from './api.js';
import { joinJam, leaveJam, refreshJam, reportJam, startJam, useJam, wishTrack } from './jam.js';
import { expectedSeconds, freshWishes, hostReport, syncPlan } from './jamSync.js';
import { toTrack, usePlayerActions, usePlayerValue, useProgressStore, useProgressValue } from './player.jsx';
import { tap } from './haptics.js';

// Jam (gemeinsam hören): der Abschnitt im Fenster MX Connect, der Menüeintrag „Zur Jam hinzufügen“ und JamBridge,
// das den Stand der Jam (jam.js) mit dem Player verbindet. Gastgeber: Wünsche kommen in seine Warteschlange, er meldet,
// was läuft. Gäste: spielen auf ihrem Gerät dasselbe an derselben Stelle, solange der Gastgeber etwas ändert.

const HEARTBEAT_MS = 30000;
const CHECK_MS = 5000;

async function tracksById(ids) {
  const wanted = ids.filter(Boolean);
  if (!wanted.length) return [];
  const data = await jf('Items', { ids: wanted.join(',') });
  const byId = new Map((data?.Items || []).map((item) => [item.Id, toTrack(item)]));
  return wanted.map((id) => byId.get(id)).filter(Boolean);
}

export function JamBridge() {
  const { jam, offset } = useJam();
  const track = usePlayerValue((p) => p.track);
  const playing = usePlayerValue((p) => p.playing);
  const queue = usePlayerValue((p) => p.queue);
  const index = usePlayerValue((p) => p.index);
  const { addJamTracks, playTracks, seek, toggle } = usePlayerActions();
  const progress = useProgressStore();
  const duration = useProgressValue((now) => now.duration);
  const live = useRef({});
  // Die Stelle erst beim Lesen holen: Der Takt des Titels soll diese Brücke nicht neu zeichnen
  live.current = {
    track,
    playing,
    get position() {
      return progress.get().position;
    },
    duration,
    next: queue[index + 1] || null,
    jam,
    offset,
  };

  const isHost = Boolean(jam?.isHost);
  const jamId = jam?.id || null;

  // ── Gastgeber ──
  const known = useRef(new Set());
  const sent = useRef(null); // letzte Meldung: { report, local } (local = Zeit dieses Geräts)
  const report = (taken = []) => {
    const { track: t, next, playing: p, position: at } = live.current;
    const now = hostReport(t, next, p, at);
    sent.current = { now, local: Date.now() };
    reportJam(now, taken);
  };
  useEffect(() => {
    known.current = new Set();
  }, [jamId]);
  // Neue Wünsche einreihen und als übernommen melden
  useEffect(() => {
    if (!isHost || !jam) return;
    const wishes = freshWishes(jam.queue, known.current);
    if (!wishes.length) return;
    wishes.forEach((wish) => known.current.add(wish.key));
    tracksById(wishes.map((wish) => wish.track.id))
      .catch(() => [])
      .then((found) => {
        const byId = new Map(found.map((t) => [t.id, t]));
        const tracks = wishes.map((wish) => byId.get(wish.track.id) && { ...byId.get(wish.track.id), jamBy: wish.by.name }).filter(Boolean);
        if (tracks.length) addJamTracks(tracks);
        // Der neue nächste Titel steht erst nach dem Einreihen fest
        setTimeout(() => report(wishes.map((wish) => wish.key)), 0);
      });
  }, [isHost, jam?.version]);
  // Titelwechsel, Pause, neuer nächster Titel: sofort melden
  const nextId = queue[index + 1]?.id || null;
  useEffect(() => {
    if (isHost) report();
  }, [isHost, jamId, track?.id, playing, nextId]);
  // Sprünge im Titel erkennen und regelmäßig ein Lebenszeichen schicken
  useEffect(() => {
    if (!isHost) return undefined;
    const timer = setInterval(() => {
      const last = sent.current;
      const { position: at, playing: p, track: t } = live.current;
      const age = last ? Date.now() - last.local : Infinity;
      const expected = last?.now ? last.now.positionMs / 1000 + (last.now.playing ? age / 1000 : 0) : null;
      const jumped = t && expected !== null && Math.abs(expected - at) > 3 && p;
      if (age > HEARTBEAT_MS || jumped) report();
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [isHost, jamId]);

  // ── Gast ──
  const pending = useRef(null);
  useEffect(() => {
    if (!jam || isHost || !jam.now) return;
    const own = { trackId: live.current.track?.id || null, playing: live.current.playing, position: live.current.position };
    const plan = syncPlan(own, jam.now, offset, Date.now());
    if (plan.kind === 'load') {
      const want = jam.now;
      tracksById([want.track.id, want.next?.id])
        .then((tracks) => {
          if (!tracks.length || tracks[0].id !== want.track.id) return;
          pending.current = want.track.id;
          playTracks(tracks, 0, { shuffle: false, from: { label: 'Jam', name: `Jam von ${jam.host.name}` } });
        })
        .catch(() => {});
    } else if (plan.kind === 'seek') {
      seek(plan.at);
      if (own.playing !== plan.play) toggle({ own: true });
    } else if (plan.kind === 'play' || plan.kind === 'pause') toggle({ own: true });
  }, [jam?.version, jamId, isHost]);
  // Nach dem Laden an die Stelle des Gastgebers springen
  useEffect(() => {
    const { jam: j, offset: o } = live.current;
    if (!pending.current || track?.id !== pending.current || !duration || !j?.now) return;
    pending.current = null;
    if (j.now.track.id !== track.id) return;
    const at = expectedSeconds(j.now, o, Date.now());
    if (at > 1) seek(at);
    if (!j.now.playing && live.current.playing) toggle({ own: true });
  }, [track?.id, duration]);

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
  const { available, jam, open, busy } = useJam();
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
              : `Du hörst mit${others.length ? `, zusammen mit ${names(others)}` : ''}. Wünsche über „Zur Jam hinzufügen“ im Titelmenü.`}
          </small>
          {jam.queue.length > 0 && <small>{jam.queue.length === 1 ? '1 Wunsch wartet' : `${jam.queue.length} Wünsche warten`}</small>}
        </div>
        <button className="jam-btn" onClick={act(leaveJam)} disabled={busy}>
          {jam.isHost ? 'Jam beenden' : 'Verlassen'}
        </button>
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
