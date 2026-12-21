import { useEffect, useMemo, useState } from 'react';
import { isNative } from '../api.js';
import Dialog from '../Dialog.jsx';
import { Icon } from '../icons.jsx';
import { saveImage } from '../native/shareImage.js';
import { Avatar } from '../ShareSheet.jsx';
import { sendWrapped, useFriends, useSocialAvailable, watchLists } from '../social.js';
import { CARD_FONTS, drawYear } from '../statCards.js';
import { recapForFriend } from '../pages/stats/statsMath.js';
import './card-share.css';

function chatImage(canvas) {
  const small = document.createElement('canvas');
  small.width = 540;
  small.height = 960;
  small.getContext('2d').drawImage(canvas, 0, 0, 540, 960);
  for (const quality of [.86, .76, .64, .48, .32]) {
    const data = small.toDataURL('image/jpeg', quality).split(',')[1];
    if (data.length <= 180_000) return data;
  }
  throw new Error('Bild zu groß');
}

export default function CardShare({ card, onClose }) {
  const [src] = useState(() => card.canvas.toDataURL('image/png'));
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Jahresrückblick: im Chat geht standardmäßig der ganze Rückblick mit (der Freund spielt ihn ab), sonst nur diese Karte
  const [whole, setWhole] = useState(Boolean(card.recap));
  // Was beim ganzen Rückblick im Chat zu sehen ist: das Poster „Mein Jahr in Musik“ (Vorschau zeigt, was ankommt)
  const [poster, setPoster] = useState(null);
  useEffect(() => {
    if (!card.recap) return undefined;
    let active = true;
    Promise.allSettled(CARD_FONTS.map((font) => document.fonts.load(font))).then(() => {
      if (active) setPoster(drawYear(document.createElement('canvas'), card.recap));
    });
    return () => {
      active = false;
    };
  }, [card.recap]);
  const posterSrc = useMemo(() => poster?.toDataURL('image/jpeg', 0.9) || null, [poster]);
  const showPoster = picking && whole && posterSrc;
  const { friends, loaded } = useFriends();
  const available = useSocialAvailable();
  const [height, setHeight] = useState(window.visualViewport?.height);
  useEffect(() => {
    const viewport = window.visualViewport;
    const resize = () => setHeight(viewport.height);
    viewport?.addEventListener('resize', resize);
    return () => viewport?.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    if (picking) return watchLists();
  }, [picking]);

  const back = () => {
    if (busy) return;
    setError('');
    if (picking) setPicking(false);
    else onClose();
  };
  const save = async () => {
    setBusy(true);
    try {
      if (isNative) {
        const blob = await new Promise((resolve) => card.canvas.toBlob(resolve));
        if (!blob) throw new Error();
        await saveImage(blob, card.name);
      } else {
        const link = Object.assign(document.createElement('a'), { href: src, download: card.name });
        document.body.append(link);
        link.click();
        link.remove();
      }
      onClose();
    } catch {
      setError('Speichern hat nicht geklappt.');
      setBusy(false);
    }
  };
  const recipients = friends.filter((f) => selected.includes(f.id));
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      let image;
      let recap = null;
      if (whole && card.recap) {
        // Vorschau im Chat: das Poster „Mein Jahr in Musik“; dazu die Zahlen zum Abspielen
        await Promise.allSettled(CARD_FONTS.map((font) => document.fonts.load(font)));
        image = chatImage(poster || drawYear(document.createElement('canvas'), card.recap));
        recap = recapForFriend(card.recap);
      } else image = chatImage(card.canvas);
      const failed = [];
      for (const friend of recipients) {
        try {
          await sendWrapped(friend.id, image, text.trim(), recap);
        } catch {
          failed.push(friend);
        }
      }
      if (!failed.length) return onClose();
      setSelected(failed.map((f) => f.id));
      setError('Nicht gesendet an ' + failed.map((f) => f.name).join(', ') + '. Bitte erneut versuchen.');
    } catch {
      setError('Die Karte konnte nicht vorbereitet werden.');
    }
    setBusy(false);
  };

  return (
    <Dialog className="wrapped-share" label="Karte teilen" onClose={back} closeOnBackdrop focusSelf>
      <div className="ws-body" data-picking={picking} style={{ maxHeight: height }}>
        <div className="ws-head">
          {picking ? 'In MX Audio senden' : 'Karte teilen'}
          <button onClick={back} aria-label={picking ? 'Zurück' : 'Schließen'} disabled={busy}><Icon name="chevron-down" /></button>
        </div>
        <div className="ws-preview"><img key={showPoster ? 'poster' : 'card'} src={showPoster ? posterSrc : src} alt={showPoster ? 'Dein ganzer Rückblick' : 'Deine Rückblick-Karte'} /></div>
        {error && <div role="alert">{error}</div>}
        {picking ? (
          <div className="ws-compose">
            {card.recap && (
              <div className="ws-what" role="group" aria-label="Was senden">
                <button aria-pressed={whole} disabled={busy} onClick={() => setWhole(true)}>Ganzer Rückblick</button>
                <button aria-pressed={!whole} disabled={busy} onClick={() => setWhole(false)}>Nur diese Karte</button>
              </div>
            )}
            <strong>An wen?</strong>
            <div className="ws-people">
              {available === false ? 'Freunde sind gerade nicht verfügbar.' : !loaded ? 'Freunde werden geladen …' : !friends.length ? 'Du hast noch keine Freunde in MX Audio.' :
                friends.map(({ id, name }) => {
                  const picked = selected.includes(id);
                  return <button key={id} disabled={busy} aria-pressed={picked} title={name}
                    onClick={() => setSelected(picked ? selected.filter((item) => item !== id) : [...selected, id])}>
                    <Avatar id={id} name={name} /><span>{name}</span>
                  </button>;
                })}
            </div>
            <textarea rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)}
              placeholder="Nachricht hinzufügen …" aria-label="Nachricht hinzufügen" disabled={busy} />
            <button className="ws-send" disabled={busy || !recipients.length || available === false} onClick={send}>
              <Icon name="send" />{busy ? 'Wird gesendet …' : recipients.length > 1 ? `An ${recipients.length} senden` : 'Senden'}
            </button>
          </div>
        ) : (
          <div className="ws-actions">
            <button disabled={busy} onClick={save}><Icon name="rdt" />Speichern</button>
            <button className="ws-send" disabled={busy} onClick={() => { setError(''); setPicking(true); }}><Icon name="send" />An Freunde</button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
