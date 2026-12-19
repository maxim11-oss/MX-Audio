import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Cover } from '../Cover.jsx';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { useTint } from '../tint.js';
import Waiting from '../Waiting.jsx';
import { plainSize } from '../dnaLayout.js';
import { ask, fromDna, pairView, personView, songPath, songView, useDna, usePlaySongs } from './data.js';
import { Net } from './Net.jsx';
import { Backdrop, Face, PlayAll, SongRows, Stats, groupOf, plural, tintStyle, titleClass } from './parts.jsx';

// SongDNA, die Seiten: Song-Seite, Person-Seite, Paar-Seite und die Karte im Player. Daten: data.js

// ── Song-Seite ──
const rolesText = (roles) => (roles.length > 1 ? `${roles[0]} + ${plural(roles.length - 1, 'Rolle', 'Rollen')}` : roles[0] || '');

export function DnaSongPane({ id, name, imageId, tintId, open }) {
  const { data, waiting, error, retry } = useDna(`/music/dna/song/${encodeURIComponent(id)}`);
  const [pop, setPop] = useState(null);
  const track = data?.track;
  const people = data?.people || [];
  const uses = data?.samples?.uses || [];
  const usedIn = data?.samples?.usedIn || [];
  const from = fromDna(id, track?.name || name);
  const play = usePlaySongs(from);
  const cover = track?.imageId || imageId || tintId;
  const tint = useTint(cover);
  const meta = track ? [track.year, (track.artists || []).join(', ')].filter(Boolean).join(' · ') : '';
  const main = people.find((p) => p.main) || people[0];
  const nodes = main
    ? [main, ...people.filter((p) => p !== main)].map((person) => ({
        key: person.key,
        name: person.name,
        imageId: person.imageId,
        size: person === main ? 128 : (person.roles || []).includes('Mitwirkender Künstler') ? 108 : plainSize(person.key),
        group: person === main ? 1 : groupOf((person.roles || [])[0]),
        lines: [rolesText(person.roles || []), person.songs > 0 ? plural(person.songs, 'Titel', 'Titel') : null].filter(Boolean),
        person,
      }))
    : [];
  return (
    <div className="dna" style={tintStyle(tint)}>
      <Backdrop imageId={cover} />
      <header className="dna-head song">
        <span className="dna-cover">
          <Cover id={track?.imageId || imageId} size={400} />
        </span>
        <div>
          <p className="dna-kind">SongDNA</p>
          <h1 className={titleClass(track?.name || name)}>{track?.name || name}</h1>
          {meta && <p className="dna-meta">{meta}</p>}
          {track && (
            <div className="actions">
              <button className="primary" onClick={() => play([track], 0)}>
                <Icon name="play" size={16} /> <span className="btn-text">Abspielen</span>
              </button>
            </div>
          )}
        </div>
        {data && people.length > 0 && (
          <Stats
            items={[
              [people.length, 'Mitwirkender', 'Mitwirkende'],
              [people.length > 1 ? new Set(nodes.map((n) => n.group)).size : 0, 'Rollengruppe', 'Rollengruppen'],
              [uses.length + usedIn.length, 'Sample', 'Samples'],
            ]}
          />
        )}
      </header>

      {!data && <Waiting error={error} retry={retry}>Mitwirkende werden geladen …</Waiting>}
      {data?.complete === false && (
        <p className="widget-note dna-hint" role="status">
          {waiting ? 'Weitere Mitwirkende werden geladen …' : 'Weitere Mitwirkende kommen beim nächsten Öffnen dazu.'}
        </p>
      )}

      {nodes.length > 0 && (
        <section>
          <h2 className="section-title">Mitwirkende</h2>
          <Net nodes={nodes} label="Mitwirkende" onPick={(node, anchor) => setPop({ person: node.person, anchor })} />
        </section>
      )}

      {(uses.length > 0 || usedIn.length > 0) && (
        <section>
          <h2 className="section-title">Samples</h2>
          <SampleList list={uses} label="Sample" open={open} tintId={cover} />
          <SampleList list={usedIn} label="Gesampelt in" open={open} tintId={cover} />
        </section>
      )}

      {data && !people.length && !uses.length && !usedIn.length && <p className="widget-note">Zu diesem Titel gibt es noch keine Daten.</p>}

      {pop && <PersonPop person={pop.person} anchor={pop.anchor} main={main} tintId={cover} open={open} onClose={() => setPop(null)} />}
    </div>
  );
}

function SampleList({ list, label, open, tintId }) {
  if (!list.length) return null;
  return (
    <ul className="dna-samples">
      {list.map((sample, i) => {
        const body = (
          <>
            <Face imageId={sample.imageId} name={sample.title} round={false} size={96} />
            <span>
              <strong>{sample.title}</strong>
              <small>{sample.artist}</small>
              <small>{label}</small>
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

  // Platz: unter dem Kreis, wenn dort die ganze Karte hinpasst (am Handy bleibt unten die Leiste frei), sonst darüber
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
      const up = !below && above;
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
          <Face imageId={person.imageId} name={person.name} size={160} />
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
export function DnaPersonPane({ keyName, name, imageId, tintId, open }) {
  const { data, error, retry } = useDna(`/music/dna/person?key=${encodeURIComponent(keyName)}`);
  const person = data?.person;
  const songs = data?.songs || [];
  const partners = data?.partners || [];
  const from = fromDna(`person:${keyName}`, person?.name || name);
  const shownName = person?.name || name;
  const shownImage = person ? person.imageId : imageId;
  const tint = useTint(tintId || shownImage);
  const most = Math.max(1, ...partners.map((p) => p.count));
  const nodes = [
    { key: keyName, name: shownName, imageId: shownImage, size: 128, group: 1, lines: [], still: true },
    ...partners.map((p) => ({
      key: p.key,
      name: p.name,
      imageId: p.imageId,
      // Je mehr gemeinsame Songs, desto größer: 80 bis 108 px
      size: most > 1 ? Math.round(80 + (28 * (p.count - 1)) / (most - 1)) : 92,
      group: 1,
      lines: [plural(p.count, 'gemeinsamer Titel', 'gemeinsame Titel')],
      partner: p,
    })),
  ];
  return (
    <div className="dna" style={tintStyle(tint)}>
      <Backdrop imageId={tintId || shownImage} />
      <header className="dna-head person">
        <Face imageId={shownImage} name={shownName} size={400} />
        <div>
          <p className="dna-kind">SongDNA</p>
          <h1 className={titleClass(shownName)}>{shownName}</h1>
          {data && (
            <p className="dna-meta">
              in deiner Bibliothek
            </p>
          )}
          {data && (
            <div className="actions">
              <PlayAll songs={songs} from={from} />
            </div>
          )}
        </div>
        {data && (
          <Stats
            items={[
              [partners.length, 'Mitwirkender', 'Mitwirkende'],
              [songs.length, 'Titel', 'Titel'],
            ]}
          />
        )}
      </header>
      {!data && <Waiting error={error} retry={retry}>Mitwirkende werden geladen …</Waiting>}
      {data && !songs.length && !partners.length && <p className="widget-note">Zu dieser Person gibt es in deiner Bibliothek noch keine Titel.</p>}
      {partners.length > 0 && (
        <section>
          <h2 className="section-title">Mitwirkende</h2>
          <Net nodes={nodes} label="Mitwirkende" onPick={(node) => open(pairView(keyName, node.key, [shownName, node.name], tintId || shownImage))} />
        </section>
      )}
      {songs.length > 0 && (
        <section>
          <h2 className="section-title">Titel</h2>
          <SongRows songs={songs} lines={(song) => (song.roles?.length ? [{ name: shownName, roles: song.roles }] : [])} open={open} from={from} />
        </section>
      )}
    </div>
  );
}

// ── Paar-Seite ──
export function DnaPairPane({ a, b, names = [], tintId, open }) {
  const { data, error, retry } = useDna(`/music/dna/pair?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`);
  const nameA = data?.a?.name || names[0] || a;
  const nameB = data?.b?.name || names[1] || b;
  const songs = data?.songs || [];
  const from = fromDna(`pair:${a}:${b}`, `${nameA} · ${nameB}`);
  const tint = useTint(tintId || data?.a?.imageId);
  return (
    <div className="dna" style={tintStyle(tint)}>
      <Backdrop imageId={tintId || data?.a?.imageId} />
      <header className="dna-head pair">
        <span className="dna-duo">
          <span className="g1">
            <Face imageId={data?.a?.imageId} name={nameA} size={300} />
          </span>
          <svg className="dna-duo-link" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0,20C30,0 70,40 100,20" />
          </svg>
          <span className="g2">
            <Face imageId={data?.b?.imageId} name={nameB} size={300} />
          </span>
        </span>
        <div>
          <p className="dna-kind">SongDNA</p>
          <h1>
            <button className="link dna-pair-a" onClick={() => open(personView(a, nameA, data?.a?.imageId, tintId))}>
              {nameA}
            </button>
            {/* Der Punkt dazwischen hängt per CSS am ersten Namen (dna.css .dna-pair-a::after), damit er beim Umbruch
                nicht die zweite Zeile beginnt */}{' '}
            <button className="link" onClick={() => open(personView(b, nameB, data?.b?.imageId, tintId))}>
              {nameB}
            </button>
          </h1>
          {data && <p className="dna-meta">{plural(songs.length, 'Titel', 'Titel')} gemeinsam</p>}
          {data && (
            <div className="actions">
              <PlayAll songs={songs} from={from} />
            </div>
          )}
        </div>
      </header>
      {!data && <Waiting error={error} retry={retry}>Gemeinsame Titel werden geladen …</Waiting>}
      {data && !songs.length && <p className="widget-note">Die beiden haben keine gemeinsamen Titel in deiner Bibliothek.</p>}
      {songs.length > 0 && (
        <section>
          <h2 className="section-title">Titel</h2>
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
// variant 'depth': großer Player am Handy (Optik von np-card), 'panel': rechte Spalte am PC (Optik von now-panel-card).
// onOpen(view) öffnet die Song-Seite; im großen Player schließt der Aufrufer dabei den Player (go in PlayerDepth.jsx).
export function DnaCard({ track, variant = 'depth', onOpen }) {
  const id = songPath(track) ? track.id : null;
  // Wie die Seite: fehlt MusicBrainz noch, fragt die Karte von selbst nach. Die Karte steht sofort da: Bis die
  // Antwort kommt, zeigt sie den Hauptkünstler aus dem Titel selbst. Nur bei Fehler oder ganz ohne Personen bleibt sie weg.
  const { data, error, retry } = useDna(id ? songPath(track) : null);
  const tint = useTint(id ? track.imageId : null);
  if (!id || (data && !data.people?.length)) return null;
  // Fehler: nicht stumm verschwinden (dann fragt man sich, wo SongDNA geblieben ist), sondern sagen, was los ist
  if (error) {
    const failure = (
      <p className="widget-note failure" role="alert">
        SongDNA lässt sich gerade nicht laden.{' '}
        <button className="link" onClick={retry}>
          Erneut versuchen
        </button>
      </p>
    );
    return variant === 'panel' ? (
      <section className="now-panel-card now-panel-dna" aria-label="SongDNA">
        <h4>SongDNA</h4>
        {failure}
      </section>
    ) : (
      <section className="np-card np-card-dna" aria-label="SongDNA">
        <h2>SongDNA</h2>
        {failure}
      </section>
    );
  }
  const people = data?.people || [{ key: 'main', name: track.mainArtist || track.artist || '', imageId: track.artistId || null, main: true }];
  const main = people.find((p) => p.main) || people[0];
  const others = people.length - 1;
  const samples = (data?.samples?.uses?.length || 0) + (data?.samples?.usedIn?.length || 0);
  const first = data?.samples?.uses?.[0] || data?.samples?.usedIn?.[0];
  const firstLabel = data?.samples?.uses?.[0] ? 'Sample' : 'Gesampelt in';
  const second = !first ? people.find((p) => p !== main) : null;
  const line = data
    ? [plural(people.length, 'Mitwirkender', 'Mitwirkende'), samples ? plural(samples, 'Sample', 'Samples') : null].filter(Boolean).join(' · ')
    : 'Mitwirkende werden geladen …';
  const go = () => onOpen(songView(id, track.name, track.imageId));
  // Karte leicht in der Coverfarbe; ohne Farbe bleibt es bei der Farbe der Karte
  const mix = tint ? `color-mix(in srgb, ${tint} 24%, ${variant === 'panel' ? 'var(--panel)' : '#121212'})` : null;
  const body = (
    <>
      <div className="dna-card-bg" aria-hidden="true">{track.imageId ? <Cover id={track.imageId} size={96} /> : null}</div>
      <div className="dna-card-pair">
        <figure className="g1">
          <Face imageId={main.imageId} name={main.name} size={160} />
          <figcaption>
            <strong>{main.name}</strong>
            <small>{others > 0 ? `Hauptkünstler und ${others} weitere` : 'Hauptkünstler'}</small>
          </figcaption>
        </figure>
        {(first || second) && (
          <svg className="dna-card-link" viewBox="0 0 40 20" aria-hidden="true">
            <path d="M0,10C12,-2 28,22 40,10" />
          </svg>
        )}
        {first && (
          <figure className="g3">
            <Face imageId={first.imageId} name={first.title} round={false} size={160} />
            <figcaption>
              <strong>{first.title}</strong>
              <small>{firstLabel}</small>
            </figcaption>
          </figure>
        )}
        {second && (
          <figure className="g2">
            <Face imageId={second.imageId} name={second.name} size={160} />
            <figcaption>
              <strong>{second.name}</strong>
              <small>{second.roles?.[0] || ''}</small>
            </figcaption>
          </figure>
        )}
      </div>
      <div className="dna-card-foot">
        <div>
          <strong>{track.name}</strong>
          <small aria-live="polite">{line}</small>
        </div>
        <button className="dna-card-go" onClick={go} aria-label={`SongDNA von ${track.name} entdecken`}>
          Entdecken
        </button>
      </div>
    </>
  );
  if (variant === 'panel')
    return (
      <section className="now-panel-card now-panel-dna" aria-label="SongDNA" style={mix ? { background: mix, '--dna-tint': tint } : undefined}>
        <h4>SongDNA</h4>
        {body}
      </section>
    );
  return (
    <section className="np-card np-card-dna" aria-label="SongDNA" style={mix ? { '--card': mix, '--dna-tint': tint } : undefined}>
      <h2>SongDNA</h2>
      {body}
    </section>
  );
}

