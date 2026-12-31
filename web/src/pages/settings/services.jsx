import { api, isNative } from '../../api.js';
import { LASTFM_SHOWN } from '../../lastfmShown.js';
import { disconnectSpotify } from '../Spotify.jsx';
import { ConfirmButton, mirrorHint, row, toggle } from '../../settings/parts.jsx';
import { Discord } from '../../settings/program.jsx';

// Einträge dieses Bereichs; add() trägt sie in die Liste der Einstellungen ein (siehe Settings.jsx)
export function serviceEntries(add, { desktop, lidarr, lastfm, spotify, mirror, mirrorError, mirrorAct, chooseDesktop, disconnectFrom }) {
  // Verbundene Dienste
  const lidarrHint = !lidarr
    ? 'Wird geprüft …'
    : lidarr.failed
      ? 'Nicht abrufbar'
      : lidarr.configured
        ? `${lidarr.shared ? 'Über deinen Server' : 'Eingerichtet'}${lidarr.error ? `. ${lidarr.error}` : ''}`
        : 'Nicht eingerichtet';
  row(
    add,
    'services',
    'lidarr',
    { title: 'Lidarr', hint: lidarrHint, words: 'anfragen alben wünschen' },
    lidarr?.configured && !lidarr.shared && <ConfirmButton onConfirm={() => disconnectFrom('/requests/disconnect')} />
  );
  const lastfmHint = !lastfm ? 'Wird geprüft …' : lastfm.failed ? 'Nicht abrufbar' : lastfm.connected ? `Verbunden als ${lastfm.username}` : 'Nicht verbunden';
  if (LASTFM_SHOWN) row(
    add,
    'services',
    'lastfm',
    { title: 'Last.fm', hint: lastfmHint, words: 'scrobbeln statistik' },
    lastfm?.connected && <ConfirmButton onConfirm={() => disconnectFrom('/lastfm/disconnect')} />
  );
  if (spotify?.available) {
    const hint = spotify.connected ? `Verbunden${spotify.name ? ` als ${spotify.name}` : ''}` : 'Nicht verbunden';
    row(add, 'services', 'spotify', { title: 'Spotify', hint, words: 'premium konto' }, spotify.connected && <ConfirmButton onConfirm={disconnectSpotify} />);
  }
  if (mirror?.available) {
    toggle(
      add,
      'services',
      'mirror',
      { title: 'Spotify spiegeln', hint: mirrorHint(mirror), words: 'playlists lieblingssongs abgleich' },
      mirror.on,
      (on) => mirrorAct(api('/import/mirror', { method: 'PUT', body: { on } }))
    );
    if (mirror.on) {
      row(
        add,
        'services',
        'mirror-run',
        { title: 'Jetzt abgleichen', hint: mirrorError || 'Sonst alle drei Stunden.', words: 'spotify spiegeln' },
        <button className="secondary" disabled={mirror.running} onClick={() => mirrorAct(api('/import/mirror/run', { method: 'POST' }))}>
          {mirror.running ? 'Läuft …' : 'Abgleichen'}
        </button>
      );
    }
  }
  if (!isNative && desktop?.discord) {
    add('services', 'discord', 'Discord-Status', 'Zeigt in Discord, was du hörst.', <Discord discord={desktop.discord} onChange={(discord) => chooseDesktop({ discord })} />, {
      words: 'application id rich presence',
    });
  }
}
