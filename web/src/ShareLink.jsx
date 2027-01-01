import './share-link.css';
import { useState } from 'react';
import { createLink, removeLink, useLinks } from './links.js';
import { shareUrl } from './native/shareImage.js';
import { ConfirmButton } from './settings/parts.jsx';
import { socialErrorText } from './social.js';
import { Icon } from './icons.jsx';
import { notice } from './toast.js';

// Öffentliche Links in der Oberfläche: die Zeile „Link teilen“ im Teilen-Blatt und die Liste in den Einstellungen.

// Lässt sich der Link weder teilen noch kopieren (Browser ohne Zwischenablage), steht er zum Markieren da
const LinkField = ({ url }) => <input className="share-link-url" readOnly value={url} aria-label="Link" onFocus={(e) => e.target.select()} />;

async function handOver(link) {
  const how = await shareUrl(link.url, link.title);
  if (how === 'copied') notice('Link kopiert', 2200);
  return how !== 'failed';
}

export function ShareLinkRow({ target, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [url, setUrl] = useState(null);
  const share = async () => {
    setBusy(true);
    setError(null);
    try {
      const link = await createLink(target);
      if (await handOver(link)) return onDone();
      setUrl(link.url);
    } catch (err) {
      setError(err?.status === 404 ? 'Das lässt sich nicht teilen, du kannst es auf dem Server nicht mehr sehen.' : socialErrorText(err));
    }
    setBusy(false);
  };
  return (
    <div className="share-link">
      <button className="pm-pick-row" onClick={share} disabled={busy}>
        <span className="share-link-icon" aria-hidden="true">
          <Icon name="link" size={20} />
        </span>
        <span className="pm-pick-text">
          <strong>Link teilen</strong>
          <small>{busy ? 'Link wird angelegt …' : 'Für alle, auch ohne Konto'}</small>
        </span>
      </button>
      {url && <LinkField url={url} />}
      {error && (
        <p className="error soc-error" role="alert">
          {error}
        </p>
      )}
      <p className="soc-note">
        {target.type === 'playlist' ? 'Zeigt Cover und Titel, wie sie jetzt sind.' : 'Zeigt Cover und Titel.'} Der Link enthält die Adresse deines Servers. Zurückziehen kannst du ihn in den Einstellungen unter „Freunde“.
      </p>
    </div>
  );
}

const KIND = { track: 'Song', album: 'Album', playlist: 'Playlist' };

export function SharedLinks() {
  const { links } = useLinks();
  const [shown, setShown] = useState(null);
  if (!links.length) return <p className="widget-note">Du hast gerade nichts per Link geteilt.</p>;
  const copy = async (link) => setShown((await handOver(link)) ? null : link.id);
  const remove = (link) =>
    removeLink(link.id)
      .then(() => notice('Link zurückgezogen', 2200))
      .catch((err) => notice(socialErrorText(err), 3000));
  return (
    <ul className="share-links">
      {links.map((link) => (
        <li key={link.id}>
          <span className="share-links-text">
            <strong>{link.title}</strong>
            <small>{[KIND[link.type], link.artist, new Date(link.createdAt).toLocaleDateString('de-DE')].filter(Boolean).join(' · ')}</small>
          </span>
          <span className="share-links-actions">
            <button className="ghost" onClick={() => copy(link)} aria-label={`Link zu ${link.title} teilen`}>
              Teilen
            </button>
            <ConfirmButton label="Zurückziehen" confirmLabel="Wirklich zurückziehen" onConfirm={() => remove(link)} />
          </span>
          {shown === link.id && <LinkField url={link.url} />}
        </li>
      ))}
    </ul>
  );
}
