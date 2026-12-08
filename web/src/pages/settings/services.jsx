import { api, isNative } from '../../api.js';
import { LASTFM_SHOWN } from '../../lastfmShown.js';
import { disconnectSpotify } from '../Spotify.jsx';
import { ConfirmButton, Row, Switch, mirrorHint } from '../../settings/parts.jsx';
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
  add(
    'services',
    'lidarr',
    'Lidarr',
    lidarrHint,
    <Row title="Lidarr" hint={lidarrHint}>
      {lidarr?.configured && !lidarr.shared && <ConfirmButton onConfirm={() => disconnectFrom('/requests/disconnect')} />}
    </Row>,
    { words: 'anfragen alben wünschen' }
  );
  const lastfmHint = !lastfm ? 'Wird geprüft …' : lastfm.failed ? 'Nicht abrufbar' : lastfm.connected ? `Verbunden als ${lastfm.username}` : 'Nicht verbunden';
  if (LASTFM_SHOWN) add(
    'services',
    'lastfm',
    'Last.fm',
    lastfmHint,
    <Row title="Last.fm" hint={lastfmHint}>
      {lastfm?.connected && <ConfirmButton onConfirm={() => disconnectFrom('/lastfm/disconnect')} />}
    </Row>,
    { words: 'scrobbeln statistik' }
  );
  if (spotify?.available) {
    const hint = spotify.connected ? `Verbunden${spotify.name ? ` als ${spotify.name}` : ''}` : 'Nicht verbunden';
    add(
      'services',
      'spotify',
      'Spotify',
      hint,
      <Row title="Spotify" hint={hint}>
        {spotify.connected && <ConfirmButton onConfirm={disconnectSpotify} />}
      </Row>,
      { words: 'premium konto' }
    );
  }
  if (mirror?.available) {
    const hint = mirrorHint(mirror);
    add(
      'services',
      'mirror',
      'Spotify spiegeln',
      hint,
      <Row title="Spotify spiegeln" hint={hint}>
        <Switch checked={mirror.on} onChange={(on) => mirrorAct(api('/import/mirror', { method: 'PUT', body: { on } }))} label="Spotify spiegeln" />
      </Row>,
      { words: 'playlists lieblingssongs abgleich' }
    );
    if (mirror.on) {
      const runHint = mirrorError || 'Sonst alle drei Stunden.';
      add(
        'services',
        'mirror-run',
        'Jetzt abgleichen',
        runHint,
        <Row title="Jetzt abgleichen" hint={runHint}>
          <button className="secondary" disabled={mirror.running} onClick={() => mirrorAct(api('/import/mirror/run', { method: 'POST' }))}>
            {mirror.running ? 'Läuft …' : 'Abgleichen'}
          </button>
        </Row>,
        { words: 'spotify spiegeln' }
      );
    }
  }
  if (!isNative && desktop?.discord) {
    add('services', 'discord', 'Discord-Status', 'Zeigt in Discord, was du hörst.', <Discord discord={desktop.discord} onChange={(discord) => chooseDesktop({ discord })} />, {
      words: 'application id rich presence',
    });
  }
}
