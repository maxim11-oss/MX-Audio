import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { useTint } from '../tint.js';
import Waiting from '../Waiting.jsx';
import { HUB_SIZE, sizeOf } from '../dnaLayout.js';
import { ask, faceOf, fromDna, pairView, personView, songPath, songView, useDna, usePlaySongs } from './data.js';
import { remember, useFlight } from './flight.js';
import { MiniNet, StrandLink } from './MiniNet.jsx';
import { ghostNet, Net } from './Net.jsx';
import { plural } from '../format.js';
import { Backdrop, Face, PlayAll, SongRows, Title, groupOf, tintStyle, titleClass } from './parts.jsx';

// SongDNA, die Seiten: Song-Seite, Person-Seite, Paar-Seite und die Karte im Player. Daten: data.js, Netz: Net.jsx,
// Wandern der Bilder beim Seitenwechsel: flight.js

// Teile der Metazeile: Der Punkt bleibt beim Umbruch am Ende der Zeile, nicht am Anfang der nächsten
const metaLine = (parts) => parts.filter(Boolean).join('\u00a0· ');

// ── Song-Seite ──
const rolesText = (roles) => (roles.length > 1 ? `${roles[0]} + ${plural(roles.length - 1, 'Rolle', 'Rollen')}` : roles[0] || '');
// Samples im Netz: nur die ersten, die Liste darunter zeigt alle
const NET_SAMPLES = 4;
const GUEST = 'Mitwirkender Künstler';

function songNodes(people, main, uses, usedIn) {
  if (!main) return [];
  const person = (p) => ({
    key: p.key,
    name: p.name,
    imageId: p.imageId,
    fly: `p:${p.key}`,
    // Größe: Hauptperson, dann Gäste, sonst nach Titeln in der eigenen Bibliothek
    size: p === main ? HUB_SIZE : (p.roles || []).includes(GUEST) ? 104 : sizeOf(p.songs),
    group: groupOf((p.roles || [])[0]),
    lines: [rolesText(p.roles || [])].filter(Boolean),
    person: p,
  });
  const sample = (word) => (s, i) => ({
    key: `sample:${word}:${i}:${s.title}`,
    name: s.title,
    imageId: s.imageId,
    fly: s.id ? `s:${s.id}` : undefined,
    square: true,
    size: 84,
    group: 4,
    lines: [word],
    still: !s.id,
    sample: s,
  });
  const others = people.filter((p) => p !== main);
  const guests = others.filter((p) => (p.roles || []).includes(GUEST));
  const samples = [...uses.map(sample('Sample')), ...usedIn.map(sample('Gesampelt in'))].slice(0, NET_SAMPLES);
  // Nah an der Mitte: Gäste, dann Samples, dann alle anderen in der Reihenfolge des Servers
  return [person(main), ...guests.map(person), ...samples, ...others.filter((p) => !guests.includes(p)).map(person)];
}

const EMPTY_NET = ghostNet();
// known: Es gibt echte Kreise. Ohne sie stehen leere Kreise da (net.css .dna-state), bei Fehler und „nichts gefunden“ blass
const stateClass = (known, error) => (known ? undefined : error ? 'dna-state failed' : 'dna-state');

export function DnaSongPane({ id, name, imageId, tintId, open }) {
  const { data, waiting, error, retry } = useDna(`/music/dna/song/${encodeURIComponent(id)}`);
  const [pop, setPop] = useState(null);
  const root = useRef(null);
  useFlight(root);
  const track = data?.track;
  const people = useMemo(() => data?.people || [], [data]);
  const uses = useMemo(() => data?.samples?.uses || [], [data]);
  const usedIn = useMemo(() => data?.samples?.usedIn || [], [data]);
  const from = fromDna(id, track?.name || name);
  const play = usePlaySongs(from);
  const cover = track?.imageId || imageId || tintId;
  const tint = useTint(cover);
  const meta = metaLine(['SongDNA', track?.year, (track?.artists || []).join(', ')]);
  const main = people.find((p) => p.main) || people[0];
  const nodes = useMemo(() => songNodes(people, main, uses, usedIn), [people, main, uses, usedIn]);
  const samples = uses.length + usedIn.length;
  const close = useCallback(() => setPop(null), []);
  const pick = (node, anchor) => (node.sample ? open(songView(node.sample.id, node.sample.title, node.sample.imageId, node.sample.imageId || cover)) : setPop({ person: node.person, anchor }));
  const later = data?.complete === false ? (waiting ? 'weitere werden geladen\u00a0…' : 'weitere kommen beim nächsten Öffnen dazu') : null;
  return (
    <div className="dna" ref={root} style={tintStyle(tint)}>
      <Backdrop imageId={cover} />
      <header className="dna-head song">
        <span className="dna-cover" data-fly={`s:${id}`}>
          <Cover id={track?.imageId || imageId} size={400} />
        </span>
        <div>
          <h1 className={titleClass(track?.name || name)}>{track?.name || name}</h1>
          <p className="dna-meta">{meta}</p>
          <div className="actions">
            <button className="primary" onClick={() => play([track], 0)} disabled={!track}>
              <Icon name="play" size={16} /> <span className="btn-text">Abspielen</span>
            </button>
          </div>
        </div>
      </header>

      {/* Dasselbe Netz beim Laden, bei Fehler und fertig: Aus den leeren Kreisen werden Menschen, nichts springt */}
      <section className={stateClass(main, error)}>
        <Title count={people.length} note={main ? later : null}>
          Mitwirkende
        </Title>
        <Net nodes={main ? nodes : EMPTY_NET} pulse={!main && !error && (!data || waiting)} label="Mitwirkende" picked={pop?.person.key} onPick={pick} />
        {!data && (
          <Waiting error={error} retry={retry}>
            {'Mitwirkende werden geladen\u00a0…'}
          </Waiting>
        )}
        {data && !main && <p className="widget-note">{waiting ? 'Mitwirkende werden geladen\u00a0…' : samples ? 'Zu diesem Titel sind noch keine Mitwirkenden bekannt.' : 'Zu diesem Titel gibt es noch keine Daten.'}</p>}
        {nodes.length === 1 && !later && <p className="widget-note dna-alone">Zu diesem Titel ist nur {main.name} eingetragen.</p>}
      </section>

      {samples > 0 && (
        <section>
          <Title count={samples}>Samples</Title>
          <SampleList list={uses} label="Sample" open={open} tintId={cover} />
          <SampleList list={usedIn} label="Gesampelt in" open={open} tintId={cover} />
        </section>
      )}

      {pop && <PersonPop person={pop.person} anchor={pop.anchor} main={main} tintId={cover} open={open} onClose={close} />}
    </div>
  );
}

// Samples, die nicht in der Bibliothek sind, lassen sich nicht öffnen und sagen das auch
function SampleList({ list, label, open, tintId }) {
  if (!list.length) return null;
  return (
    <ul className="dna-samples">
      {list.map((sample, i) => {
        const body = (
          <>
            <Face imageId={sample.imageId} name={sample.title} round={false} size={120} />
            <span>
              <strong>{sample.title}</strong>
              <small>{sample.artist}</small>
              <small>{sample.id ? label : `${label} · nicht in deiner Bibliothek`}</small>
            </span>
          </>
        );
        return (
          <li key={`${sample.title}-${i}`} className={sample.id ? undefined : 'off'}>
            {sample.id ? (
              <button className="dna-sample-main" onClick={() => open(songView(sample.id, sample.title, sample.imageId, sample.imageId || tintId))}>
                {body}
              </button>
            ) : (
              <div className="dna-sample-main">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// Satz im Fenster unter dem Namen, aus person.songs und person.partners (Zahlen vom Server, können fehlen oder 0 sein).
// Rückgabe: Text oder null (dann fällt die Zeile weg).
function popText(person) {
  const songs = Number(person.songs) || 0;
  const partners = Number(person.partners) || 0;
  // Ohne Zahlen keine Zeile; nur ein Song ist dieser hier
  if (!songs) return null;
  if (songs === 1) return 'Nur auf diesem Titel in deiner Bibliothek';
  if (!partners) return `${plural(songs, 'Titel', 'Titel')} in deiner Bibliothek`;
  return `${plural(songs, 'Titel', 'Titel')} in deiner Bibliothek, mit ${plural(partners, 'Mitwirkendem', 'Mitwirkenden')}`;
}

// Fenster zu einer Person der Song-Seite: ein Kärtchen mit Pfeil direkt am angetippten Kreis (unter ihm, sonst über
// ihm), über der Fläche. Läuft als natives Dialog-Fenster (Dialog.jsx): Esc und Zurück am Handy schließen es, ein Tipp
// daneben auch, und der Fokus geht danach zurück zum Kreis.
function PersonPop({ person, anchor, main, tintId, open, onClose }) {
  const other = main && main.key !== person.key ? main : null;
  const card = useRef(null);
  const [place, setPlace] = useState(null);
  // Wie viele Songs die Person mit dem Hauptkünstler hat, fragt das Fenster erst beim Öffnen
  const [shared, setShared] = useState(null);
  useEffect(() => {
    if (!other) return undefined;
    let alive = true;
    ask(`/music/dna/pair?a=${encodeURIComponent(other.key)}&b=${encodeURIComponent(person.key)}`)
      .then((data) => alive && setShared(data.songs?.length || 0))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [other, person.key]);

  // Platz: auf der Seite, die von der Helix wegzeigt, damit der leuchtende Weg zur Mitte frei bleibt (obere Kreise: über
  // ihnen, untere: darunter); passt die Karte dort nicht hin, auf der anderen. Am Handy bleibt unten die Leiste frei
  useLayoutEffect(() => {
    const measure = () => {
      const el = card.current;
      // Kreis ist weg (Titel gewechselt, Seite neu gezeichnet): sonst bliebe ein unsichtbares Fenster offen
      if (!anchor.isConnected) {
        onClose();
        return;
      }
      if (!el) return;
      const rect = (anchor.querySelector('.dna-face') || anchor).getBoundingClientRect();
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const margin = 12;
      const reserve = innerWidth <= 760 ? 150 : margin;
      const centre = rect.left + rect.width / 2;
      const left = Math.min(Math.max(centre - width / 2, margin), Math.max(margin, innerWidth - width - margin));
      const below = rect.bottom + 12 + height <= innerHeight - reserve;
      const above = rect.top - 12 - height >= margin;
      const up = above && (!below || anchor.classList.contains('up'));
      const top = up ? rect.top - 12 - height : Math.min(rect.bottom + 12, Math.max(margin, innerHeight - reserve - height));
      setPlace({ left, top, arrow: Math.min(Math.max(centre - left, 22), width - 22), up });
    };
    measure();
    // Auch beim Scrollen darunter (Mausrad über dem Fenster, Wischen im Netz) bleibt die Karte am Kreis
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [anchor, shared, onClose]);

  const go = (view) => {
    onClose();
    open(view);
  };
  return (
    <Dialog className="dna-pop" label={person.name} onClose={onClose} closeOnBackdrop focusSelf>
      <div
        ref={card}
        className={place?.up ? 'dna-pop-card up' : 'dna-pop-card'}
        style={place ? { left: place.left, top: place.top, '--arrow': `${place.arrow}px` } : { visibility: 'hidden' }}
      >
        <button className="dna-pop-head" onClick={() => go(personView(person.key, person.name, person.imageId, tintId))}>
          <Face imageId={person.imageId} name={person.name} size={160} fly={`p:${person.key}`} />
          <span>
            <strong>{person.name}</strong>
            <small>{(person.roles || []).join(', ')}</small>
          </span>
          <i aria-hidden="true">›</i>
        </button>
        {popText(person) && <p className="dna-pop-text">{popText(person)}</p>}
        {other && shared > 0 && (
          <button className="dna-pop-pair" onClick={() => go(pairView(other.key, person.key, [other.name, person.name], tintId))}>
            <span className="dna-mini">
              <Face imageId={other.imageId} name={other.name} size={64} />
              <Face imageId={person.imageId} name={person.name} size={64} />
            </span>
            <span>{plural(shared, 'Titel', 'Titel')} gemeinsam ansehen</span>
          </button>
        )}
      </div>
    </Dialog>
  );
}

// ── Person-Seite ──
// Die Person steht im Netz in der Mitte (dorthin wandert der angetippte Kreis), darum kein zweites Bild im Kopf
export function DnaPersonPane({ keyName, name, imageId, tintId, open }) {
  const { data, error, retry } = useDna(`/music/dna/person?key=${encodeURIComponent(keyName)}`);
  const root = useRef(null);
  useFlight(root);
  const person = data?.person;
  const songs = data?.songs || [];
  const partners = useMemo(() => data?.partners || [], [data]);
  const from = fromDna(`person:${keyName}`, person?.name || name);
  const shownName = person?.name || name;
  const shownImage = person ? person.imageId : imageId || faceOf(keyName);
  const tint = useTint(tintId || shownImage);
  const hub = useMemo(() => ({ key: keyName, name: shownName, imageId: shownImage, size: HUB_SIZE, group: 1, lines: [], still: true, bare: true, fly: `p:${keyName}` }), [keyName, shownName, shownImage]);
  const nodes = useMemo(() => {
    if (!data) return ghostNet(hub);
    const most = Math.max(2, ...partners.map((p) => p.count));
    return [
      hub,
      ...partners.map((p) => ({
        key: p.key,
        name: p.name,
        imageId: p.imageId,
        fly: `p:${p.key}`,
        // Je mehr gemeinsame Titel, desto größer: 68 bis 104 px
        size: Math.round(68 + (36 * (p.count - 1)) / (most - 1)),
        group: 1,
        lines: [plural(p.count, 'Titel zusammen', 'Titel zusammen')],
      })),
    ];
  }, [hub, partners, data]);
  const counts = data ? [partners.length ? `mit ${plural(partners.length, 'Person', 'Personen')}` : null, songs.length ? `${plural(songs.length, 'Titel', 'Titel')} in deiner Bibliothek` : null] : [];
  return (
    <div className="dna" ref={root} style={tintStyle(tint)}>
      <Backdrop imageId={tintId || shownImage} />
      <header className="dna-head person">
        <div>
          <h1 className={titleClass(shownName)}>{shownName}</h1>
          <p className="dna-meta">{metaLine(['SongDNA', ...counts])}</p>
          <div className="actions">
            <PlayAll songs={songs} from={from} />
          </div>
        </div>
      </header>
      {/* Dasselbe Netz beim Laden und fertig: Die Person steht sofort in der Mitte, die anderen kommen dazu */}
      <section className={stateClass(data, error)}>
        <Net nodes={nodes} pulse={!data && !error} label="Mitwirkende" onPick={(node) => open(pairView(keyName, node.key, [shownName, node.name], tintId || shownImage))} />
        {!data && (
          <Waiting error={error} retry={retry}>
            {'Mitwirkende werden geladen\u00a0…'}
          </Waiting>
        )}
        {data && !songs.length && !partners.length && <p className="widget-note dna-alone">Zu dieser Person gibt es in deiner Bibliothek noch keine Titel.</p>}
      </section>
      {songs.length > 0 && (
        <section>
          <Title count={songs.length}>Titel</Title>
          <SongRows songs={songs} lines={(song) => (song.roles?.length ? [{ name: shownName, roles: song.roles }] : [])} open={open} from={from} />
        </section>
      )}
    </div>
  );
}

// ── Paar-Seite ──
export function DnaPairPane({ a, b, names = [], tintId, open }) {
  const { data, error, retry } = useDna(`/music/dna/pair?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`);
  const root = useRef(null);
  useFlight(root);
  const nameA = data?.a?.name || names[0] || a;
  const nameB = data?.b?.name || names[1] || b;
  const imageA = data ? data.a?.imageId : faceOf(a);
  const imageB = data ? data.b?.imageId : faceOf(b);
  const songs = data?.songs || [];
  const from = fromDna(`pair:${a}:${b}`, `${nameA} · ${nameB}`);
  const tint = useTint(tintId || imageA);
  return (
    <div className="dna" ref={root} style={tintStyle(tint)}>
      <Backdrop imageId={tintId || imageA} />
      <header className="dna-head pair">
        <span className="dna-duo">
          <Face imageId={imageA} name={nameA} size={300} fly={`p:${a}`} />
          <StrandLink />
          <Face imageId={imageB} name={nameB} size={300} fly={`p:${b}`} />
        </span>
        <div>
          <h1>
            <button className="link dna-pair-a" onClick={() => open(personView(a, nameA, imageA, tintId))}>
              {nameA}
            </button>
            {/* Der Punkt dazwischen hängt per CSS am ersten Namen (dna.css .dna-pair-a::after), damit er beim Umbruch
                nicht die zweite Zeile beginnt */}{' '}
            <button className="link" onClick={() => open(personView(b, nameB, imageB, tintId))}>
              {nameB}
            </button>
          </h1>
          <p className="dna-meta">{metaLine(['SongDNA', data && `${plural(songs.length, 'Titel', 'Titel')} gemeinsam`])}</p>
          <div className="actions">
            <PlayAll songs={songs} from={from} />
          </div>
        </div>
      </header>
      {!data && (
        <Waiting error={error} retry={retry}>
          {'Gemeinsame Titel werden geladen\u00a0…'}
        </Waiting>
      )}
      {data && !songs.length && <p className="widget-note">Die beiden haben keine gemeinsamen Titel in deiner Bibliothek.</p>}
      {songs.length > 0 && (
        <section>
          <Title count={songs.length}>Titel</Title>
          <SongRows
            songs={songs}
            lines={(song) => [song.rolesA?.length && { name: nameA, roles: song.rolesA }, song.rolesB?.length && { name: nameB, roles: song.rolesB }].filter(Boolean)}
            open={open}
            from={from}
          />
        </section>
      )}
    </div>
  );
}

// ── Karte im Player ──
// „mit T-Pain, Bonez MC und 17 weiteren“: zwei Namen, der Rest als Zahl
const NAMED = 2;
function withText(others) {
  if (!others.length) return '';
  const named = others.slice(0, NAMED).map((p) => p.name);
  const rest = others.length - named.length;
  return rest > 0 ? `mit ${named.join(', ')} und ${rest === 1 ? 'einer weiteren Person' : `${rest} weiteren`}` : `mit ${named.join(' und ')}`;
}

// variant 'depth': großer Player am Handy (Optik von np-card), 'panel': rechte Spalte am PC (Optik von now-panel-card).
// onOpen(view) öffnet die Song-Seite; im großen Player schließt der Aufrufer dabei den Player (go in PlayerDepth.jsx).
export function DnaCard({ track, variant = 'depth', onOpen }) {
  const id = songPath(track) ? track.id : null;
  // Wie die Seite: fehlt MusicBrainz noch, fragt die Karte von selbst nach. Die Karte steht sofort da: Bis die
  // Antwort kommt, zeigt sie den Hauptkünstler aus dem Titel selbst. Nur ganz ohne Personen bleibt sie weg.
  const { data, error, retry } = useDna(id ? songPath(track) : null);
  const tint = useTint(id ? track.imageId : null);
  const card = useRef(null);
  if (!id || (data && !data.people?.length)) return null;
  const panel = variant === 'panel';
  const Head = panel ? 'h4' : 'h2';
  // Karte leicht in der Coverfarbe; ohne Farbe bleibt es bei der Farbe der Karte
  const mix = tint && !error ? `color-mix(in srgb, ${tint} 24%, ${panel ? 'var(--panel)' : '#121212'})` : null;
  const frame = (body) => (
    <section ref={card} className={panel ? 'now-panel-card now-panel-dna' : 'np-card np-card-dna'} aria-label="SongDNA" style={mix ? { [panel ? 'background' : '--card']: mix, '--dna-tint': tint } : undefined}>
      <Head>SongDNA</Head>
      {body}
    </section>
  );
  // Fehler: nicht stumm verschwinden (dann fragt man sich, wo SongDNA geblieben ist), sondern sagen, was los ist
  if (error)
    return frame(
      <p className="widget-note failure" role="alert">
        SongDNA lässt sich gerade nicht laden.{' '}
        <button className="link" onClick={retry}>
          Erneut versuchen
        </button>
      </p>
    );
  const people = data?.people || [{ key: 'main', name: track.mainArtist || track.artist || '', imageId: track.artistId || null, main: true }];
  const main = people.find((p) => p.main) || people[0];
  const uses = data?.samples?.uses || [];
  const usedIn = data?.samples?.usedIn || [];
  const others = songNodes(people, main, uses, usedIn).slice(1);
  const samples = uses.length + usedIn.length;
  const go = () => {
    // Die Bilder der Karte wandern auf die Seite; im großen Player schließt sich dabei das Blatt, dort nicht
    if (panel) remember(card.current);
    onOpen(songView(id, track.name, track.imageId));
  };
  return frame(
    <>
      <MiniNet main={main} others={others} pulse={!data} />
      <div className="dna-card-foot">
        <div>
          <strong>{main.name}</strong>
          <small aria-live="polite">{data ? [withText(people.filter((p) => p !== main)), samples ? plural(samples, 'Sample', 'Samples') : null].filter(Boolean).join(' · ') || 'Hauptkünstler' : 'Mitwirkende werden geladen\u00a0…'}</small>
        </div>
        <button className="dna-card-go" onClick={go} aria-label={`SongDNA von ${track.name} entdecken`}>
          Entdecken
        </button>
      </div>
    </>
  );
}
