// Duenner Client fuer die Jellyfin-API.
(function (root) {
  const CLIENT = 'Musikapp';

  function deviceId() {
    let id = null;
    try {
      id = localStorage.getItem('musikapp.deviceId');
      if (!id) {
        id = 'musikapp-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem('musikapp.deviceId', id);
      }
    } catch (e) {
      id = 'musikapp-fallback';
    }
    return id;
  }

  function authHeader(token) {
    let h = `MediaBrowser Client="${CLIENT}", Device="PC", DeviceId="${deviceId()}", Version="0.1.0"`;
    if (token) h += `, Token="${token}"`;
    return h;
  }

  function cleanServer(url) {
    url = String(url || '').trim().replace(/\/+$/, '');
    if (url && !/^https?:\/\//i.test(url)) url = 'http://' + url;
    return url;
  }

  function mapTrack(it) {
    return {
      id: it.Id,
      title: it.Name || 'Unbekannt',
      artist: (it.Artists && it.Artists.length ? it.Artists.join(', ') : it.AlbumArtist) || 'Unbekannt',
      album: it.Album || '',
      albumId: it.AlbumId || null,
      albumArtist: it.AlbumArtist || '',
      albumArtistId: it.AlbumArtists && it.AlbumArtists[0] ? it.AlbumArtists[0].Id : null,
      year: it.ProductionYear || null,
      dur: (it.RunTimeTicks || 0) / 1e7,
      imgId: it.ImageTags && it.ImageTags.Primary ? it.Id : it.AlbumId || null
    };
  }

  class Jellyfin {
    constructor(server, token, userId) {
      this.server = cleanServer(server);
      this.token = token;
      this.userId = userId;
    }

    static async login(server, username, password) {
      server = cleanServer(server);
      let res;
      try {
        res = await fetch(server + '/Users/AuthenticateByName', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Emby-Authorization': authHeader() },
          body: JSON.stringify({ Username: username, Pw: password })
        });
      } catch (e) {
        throw new Error('Server nicht erreichbar. Stimmen Adresse und Port?');
      }
      if (res.status === 401 || res.status === 400) throw new Error('Benutzername oder Passwort falsch.');
      if (!res.ok) throw new Error('Login fehlgeschlagen (Fehler ' + res.status + ').');
      const d = await res.json();
      return { server, token: d.AccessToken, userId: d.User.Id, userName: d.User.Name };
    }

    async get(path, params) {
      const qs = params ? '?' + new URLSearchParams(params) : '';
      const res = await fetch(this.server + path + qs, { headers: { 'X-Emby-Authorization': authHeader(this.token) } });
      if (!res.ok) {
        const err = new Error('Jellyfin-Fehler ' + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json();
    }

    async songs() {
      const d = await this.get(`/Users/${this.userId}/Items`, {
        IncludeItemTypes: 'Audio',
        Recursive: 'true',
        SortBy: 'Album,ParentIndexNumber,IndexNumber,SortName',
        Fields: 'PrimaryImageAspectRatio',
        EnableImageTypes: 'Primary'
      });
      return d.Items.map(mapTrack);
    }

    async search(term) {
      const d = await this.get(`/Users/${this.userId}/Items`, {
        IncludeItemTypes: 'Audio',
        Recursive: 'true',
        SearchTerm: term,
        Limit: '30',
        EnableImageTypes: 'Primary'
      });
      return d.Items.map(mapTrack);
    }

    async playlists() {
      const d = await this.get(`/Users/${this.userId}/Items`, {
        IncludeItemTypes: 'Playlist',
        Recursive: 'true',
        SortBy: 'SortName'
      });
      return d.Items.map((p) => ({ id: p.Id, name: p.Name, count: p.ChildCount || 0 }));
    }

    async playlistItems(id) {
      const d = await this.get(`/Playlists/${id}/Items`, { UserId: this.userId, EnableImageTypes: 'Primary' });
      return d.Items.map(mapTrack);
    }

    async createPlaylist(name, ids) {
      const res = await fetch(this.server + '/Playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Emby-Authorization': authHeader(this.token) },
        body: JSON.stringify({ Name: name, Ids: ids, UserId: this.userId, MediaType: 'Audio' })
      });
      if (!res.ok) throw new Error('Playlist konnte nicht angelegt werden (Fehler ' + res.status + ').');
      return res.json();
    }

    // Meldet Jellyfin, was laeuft (Wiedergabezaehler, "Zuletzt gespielt"). Fehler sind egal.
    post(path, body) {
      return fetch(this.server + path, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', 'X-Emby-Authorization': authHeader(this.token) },
        body: JSON.stringify(body)
      }).catch(() => {});
    }
    reportStart(id) {
      return this.post('/Sessions/Playing', { ItemId: id, PositionTicks: 0, CanSeek: true });
    }
    reportStop(id, sec) {
      return this.post('/Sessions/Playing/Stopped', { ItemId: id, PositionTicks: Math.round((sec || 0) * 1e7) });
    }

    // Songtexte: gibt { synced, lines:[{t, text}] } oder null zurueck
    async lyrics(id) {
      try {
        const d = await this.get(`/Audio/${id}/Lyrics`);
        const lines = (d.Lyrics || []).filter((l) => l.Text && l.Text.trim());
        if (!lines.length) return null;
        const synced = lines.every((l) => typeof l.Start === 'number');
        return { synced, lines: lines.map((l) => ({ t: synced ? l.Start / 1e7 : 0, text: l.Text.trim() })) };
      } catch (e) {
        return null;
      }
    }

    streamUrl(id) {
      const p = new URLSearchParams({
        UserId: this.userId,
        DeviceId: deviceId(),
        api_key: this.token,
        Container: 'opus,webm|opus,mp3,aac,m4a|aac,m4a|alac,m4b|aac,flac,webma,webm|webma,wav,ogg',
        TranscodingContainer: 'mp3',
        TranscodingProtocol: 'http',
        AudioCodec: 'mp3',
        MaxStreamingBitrate: '320000'
      });
      return `${this.server}/Audio/${id}/universal?${p}`;
    }

    imageUrl(imgId, width) {
      if (!imgId) return null;
      return `${this.server}/Items/${imgId}/Images/Primary?maxWidth=${width || 320}&quality=90`;
    }
  }

  root.Jellyfin = Jellyfin;
})(window);
