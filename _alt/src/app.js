(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const { fmt, bestMatch, tracksFromCSV, hashHue, searchTracks, albumKey, groupAlbums, artistKey, groupArtists } = window.Lib;

  const ICON_PLAY = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  const ICON_PAUSE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
  const ICON_X = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const ICON_EXPAND = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';

  const ICON_NOTE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>';

  const PRESETS = [
    { name: 'Flat', v: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { name: 'Bass', v: [8, 7, 5, 2, 0, 0, 0, 0, 0, 0] },
    { name: 'Stimme', v: [-2, -2, -1, 1, 4, 5, 4, 2, 0, -1] },
    { name: 'Höhen', v: [0, 0, 0, 0, 0, 1, 3, 5, 7, 8] },
    { name: 'Rock', v: [5, 4, 2, -1, -2, 0, 3, 5, 6, 5] }
  ];
  const BAND_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

  // ---------- Einstellungen ----------
  const CFG_KEY = 'musikapp.cfg';
  function loadCfg() {
    try {
      return JSON.parse(localStorage.getItem(CFG_KEY)) || {};
    } catch (e) {
      return {};
    }
  }
  function saveCfg() {
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(S.cfg));
    } catch (e) {}
  }

  const S = {
    cfg: loadCfg(),
    jf: null,
    songs: [],
    albums: [],
    artists: [],
    playlists: [],
    view: { type: 'albums', id: 'all', name: 'Alben', tracks: [], loading: true },
    q: '',
    queue: [],
    qi: -1,
    playing: false,
    shuffle: false,
    repeat: false,
    panel: 'queue',
    eq: Array(10).fill(0),
    preset: 'Flat',
    lyrics: null, // null = keine, 'loading' = laedt, {synced, lines}
    lyricsFor: null,
    activeLine: -2,
    big: false,
    seeking: false,
    imp: null,
    playError: ''
  };

  const engine = new window.Engine();
  const cur = () => S.queue[S.qi] || null;

  if (Array.isArray(S.cfg.eq) && S.cfg.eq.length === 10) S.eq = S.cfg.eq;
  if (S.cfg.preset) S.preset = S.cfg.preset;
  engine.setAll(S.eq);
  setVolume(typeof S.cfg.volume === 'number' ? S.cfg.volume : 80);

  function setVolume(v) {
    v = Math.min(100, Math.max(0, v));
    engine.setVolume(v / 100);
    $('#vol').value = v;
    setRange($('#vol'), v, 100, '#fff');
    S.cfg.volume = v;
  }

  function setRange(input, val, max, fill) {
    input.style.setProperty('--p', (val / max) * 100 + '%');
    if (fill) input.style.setProperty('--fill', fill);
  }

  // ---------- Hilfen ----------
  function coverStyle(t, w) {
    if (!S.jf || !t || !t.imgId) return '';
    return `background-image:url('${S.jf.imageUrl(t.imgId, w || 200)}'),linear-gradient(135deg,hsl(var(--h) 34% 50%),hsl(var(--h) 30% 20%))`;
  }

  function coverHue(t) {
    const key = (t.album || t.title || '') + (t.artist || '');
    return new Promise((resolve) => {
      if (!S.jf || !t.imgId) return resolve(hashHue(key));
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = c.height = 16;
          const x = c.getContext('2d');
          x.drawImage(img, 0, 0, 16, 16);
          const d = x.getImageData(0, 0, 16, 16).data;
          let sx = 0, sy = 0, w = 0;
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
            const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
            const l = (mx + mn) / 2;
            const dl = mx - mn;
            if (dl < 0.05) continue;
            const s = dl / (1 - Math.abs(2 * l - 1) + 1e-6);
            let h;
            if (mx === r) h = ((g - b) / dl) % 6;
            else if (mx === g) h = (b - r) / dl + 2;
            else h = (r - g) / dl + 4;
            h *= 60;
            const wt = s * (1 - Math.abs(2 * l - 1));
            sx += Math.cos((h * Math.PI) / 180) * wt;
            sy += Math.sin((h * Math.PI) / 180) * wt;
            w += wt;
          }
          if (w < 0.6) return resolve(hashHue(key));
          let hue = (Math.atan2(sy, sx) * 180) / Math.PI;
          if (hue < 0) hue += 360;
          resolve(Math.round(hue));
        } catch (e) {
          resolve(hashHue(key));
        }
      };
      img.onerror = () => resolve(hashHue(key));
      img.src = S.jf.imageUrl(t.imgId, 64);
    });
  }

  function setHue(h) {
    document.documentElement.style.setProperty('--h', h);
  }

  // Blendet das Cover weich als Hintergrund ein (zwei Ebenen im Wechsel)
  let bdUrl = '';
  let bdTop = 0;
  function setBackdrop(t) {
    const url = S.jf && t && t.imgId ? S.jf.imageUrl(t.imgId, 100) : '';
    if (url === bdUrl) return;
    bdUrl = url;
    const layers = $$('.bd');
    if (!url) return layers.forEach((l) => l.classList.remove('on'));
    const img = new Image();
    img.onload = () => {
      if (bdUrl !== url) return;
      layers[bdTop].classList.remove('on');
      bdTop = 1 - bdTop;
      layers[bdTop].style.backgroundImage = `url('${url}')`;
      layers[bdTop].classList.add('on');
    };
    img.src = url;
  }

  // Die Bibliothek zeigt Alben; "tracks" bleibt die ganze Bibliothek, damit Play alles abspielt
  function libView(loading) {
    return { type: 'albums', id: 'all', name: 'Alben', tracks: S.songs, loading: !!loading };
  }
  const albumName = (a) => a.name || 'Ohne Album';

  // ---------- Rendering ----------
  function renderSidebar() {
    $('#plList').innerHTML = S.playlists
      .map(
        (p) =>
          `<button class="plbtn ${S.view.id === p.id ? 'on' : ''}" data-a="openList" data-id="${esc(p.id)}"><span class="plthumb" style="--ph:${hashHue(p.name)}">${ICON_NOTE}</span><span class="t"><b>${esc(p.name)}</b><small>${p.count} Titel</small></span></button>`
      )
      .join('');
    // Ein Album gehoert zu dem Bereich, aus dem es geoeffnet wurde
    let top = S.view;
    while (top.from) top = top.from;
    $('#navAlbums').classList.toggle('on', top.type === 'albums');
    $('#navArtists').classList.toggle('on', top.type === 'artists');
    const st = $('.status');
    st.classList.toggle('on', !!S.jf);
    $('#stName').textContent = S.jf ? 'Jellyfin verbunden' : 'Nicht verbunden';
    $('#stServer').textContent = S.jf ? S.jf.server.replace(/^https?:\/\//, '') : '';
  }

  function renderMain() {
    $('#main').scrollTop = 0;
    $('#main').innerHTML =
      `<div class="head" id="head"></div>` +
      `<div class="actions"><button class="bigplay" data-a="playView" aria-label="Abspielen">${ICON_PLAY.replace('width="20" height="20"', 'width="22" height="22"')}</button>` +
      `<label for="q" class="eyebrow" style="position:absolute;left:-9999px">Suche</label>` +
      `<input class="search" id="q" type="text" placeholder="In der Bibliothek suchen" value="${esc(S.q)}"></div>` +
      `<div id="listWrap"></div>`;
    renderHead();
    renderList();
  }

  function renderHead() {
    const v = S.view;
    const first = v.tracks[0];
    const secs = v.tracks.reduce((a, t) => a + t.dur, 0);
    const kind = v.type === 'search' ? 'Suche' : v.type === 'albums' || v.type === 'artists' ? 'Bibliothek' : 'Wiedergabeliste';
    const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    let meta = v.tracks.length + ' Titel · ' + Math.round(secs / 60) + ' Min.';
    if (v.type === 'albums') meta = S.albums.length + ' Alben · ' + v.tracks.length + ' Titel';
    if (v.type === 'artists') meta = S.artists.length + ' Künstler';
    if (v.type === 'artist') meta = count(v.artist.albums.length, 'Album', 'Alben') + ' · ' + v.tracks.length + ' Titel';
    if (v.type === 'album') meta = esc(v.album.artist) + (v.album.year ? ' · ' + v.album.year : '') + ' · ' + meta;
    const cover = v.type === 'artist' ? `<div class="bigcover round"${artistImages(v.artist, 400)}></div>` : `<div class="bigcover" style="${coverStyle(first, 400)}"></div>`;
    $('#head').innerHTML =
      cover +
      `<div class="col">${v.from ? `<button class="eyebrow backlink" data-a="back">‹ ${esc(v.from.name)}</button>` : `<span class="eyebrow">${kind}</span>`}<h1>${esc(v.name)}</h1><span class="meta">${v.loading ? 'Lade …' : meta}</span></div>`;
  }

  // Die Liste haelt nur die sichtbaren Zeilen im DOM, sonst wird sie bei
  // grossen Bibliotheken (tausende Titel, jedes mit Cover) zaeh.
  const ROW_H = 58; // 56 Zeile + 2 Abstand, passend zu .row und .win in style.css
  const WIN_STEP = 10;
  let winFirst = -1;

  function renderList() {
    const v = S.view;
    let html;
    if (v.loading) html = '<div class="empty">Lade Titel …</div>';
    else if (v.type === 'albums' && v.tracks.length) html = albumsHTML(S.albums);
    else if (v.type === 'artist') html = albumsHTML(v.artist.albums);
    else if (v.type === 'artists' && v.tracks.length) html = artistsHTML();
    else if (!v.tracks.length)
      html = `<div class="empty">${v.type === 'search' ? 'Nichts gefunden.' : S.jf ? 'Hier sind noch keine Titel. Lege Musikdateien in deine Jellyfin-Bibliothek und lass sie neu einlesen.' : 'Verbinde zuerst deinen Jellyfin-Server.'}</div>`;
    else
      html =
        `<div class="list"><div class="colhead"><span>#</span><span>Titel</span><span>Album</span><span class="right">Dauer</span></div>` +
        `<div class="rows" id="rows" style="height:${v.tracks.length * ROW_H - 2}px"><div class="win" id="win"></div></div></div>`;
    $('#listWrap').innerHTML = html;
    renderWindow(true);
  }

  function albumsHTML(albums) {
    return (
      '<div class="albums">' +
      albums
        .map((a) => {
          const img = S.jf && a.imgId ? `<img loading="lazy" alt="" src="${S.jf.imageUrl(a.imgId, 300)}" onerror="this.remove()">` : '';
          return `<div class="album" role="button" tabindex="0" data-a="openAlbum" data-k="${esc(a.key)}"><span class="acov">${img}<button class="aplay" data-a="playAlbum" data-k="${esc(a.key)}" aria-label="${esc(albumName(a))} abspielen">${ICON_PLAY}</button></span><b>${esc(albumName(a))}</b><small>${esc(a.artist)}${a.year ? ' · ' + a.year : ''}</small></div>`;
        })
        .join('') +
      '</div>'
    );
  }

  // Kuenstlerbild aus Jellyfin; fehlt es, scheint das Cover seines ersten Albums durch
  function artistImages(a, w) {
    if (!S.jf) return '';
    const imgs = [a.artistId, a.imgId].filter(Boolean).map((id) => `url('${S.jf.imageUrl(id, w)}')`);
    return imgs.length ? ` style="background-image:${imgs.join(',')}"` : '';
  }

  function artistsHTML() {
    return (
      '<div class="albums">' +
      S.artists
        .map(
          (a) =>
            `<div class="album artist" role="button" tabindex="0" data-a="openArtist" data-k="${esc(a.key)}"><span class="acov"${artistImages(a, 300)}><button class="aplay" data-a="playArtist" data-k="${esc(a.key)}" aria-label="${esc(a.name)} abspielen">${ICON_PLAY}</button></span><b>${esc(a.name)}</b><small>${a.albums.length === 1 ? '1 Album' : a.albums.length + ' Alben'}</small></div>`
        )
        .join('') +
      '</div>'
    );
  }

  // Hebt im Raster das Album bzw. den Kuenstler des laufenden Titels hervor
  function markAlbum() {
    const c = cur();
    $$('.album').forEach((el) => el.classList.toggle('cur', !!c && el.dataset.k === (el.classList.contains('artist') ? artistKey(c) : albumKey(c))));
  }

  function renderWindow(force) {
    const rows = $('#rows');
    if (!rows) return markAlbum();
    const main = $('#main');
    const tracks = S.view.tracks;
    const above = main.getBoundingClientRect().top - rows.getBoundingClientRect().top;
    let first = Math.floor((above / ROW_H - WIN_STEP) / WIN_STEP) * WIN_STEP;
    first = Math.max(0, Math.min(first, tracks.length - 1));
    if (!force && first === winFirst) return;
    winFirst = first;
    const last = Math.min(tracks.length, first + Math.ceil(main.clientHeight / ROW_H) + 3 * WIN_STEP);
    const c = cur();
    let html = '';
    for (let i = first; i < last; i++) {
      const t = tracks[i];
      const on = c && c.id === t.id;
      html += `<button class="row ${on ? 'cur' : ''}" data-a="playRow" data-i="${i}"><span class="num">${on && S.playing ? '<span class="bars"><i></i><i></i><i></i></span>' : i + 1}</span><span class="rcell"><span class="cover" style="${coverStyle(t, 100)}"></span><span class="rtext"><span class="rt">${esc(t.title)}</span><span class="ra">${esc(t.artist)}</span></span></span><span class="dimcell">${esc(t.album)}</span><span class="dimcell right">${fmt(t.dur)}</span></button>`;
    }
    const win = $('#win');
    win.style.transform = `translateY(${first * ROW_H}px)`;
    win.innerHTML = html;
  }

  function lyricsHTML() {
    const L = S.lyrics;
    if (L === 'loading') return '<div class="nolyr"><span>Lade Songtexte …</span></div>';
    if (!L) return '<div class="nolyr"><b>Keine Songtexte gefunden</b><span>Für diesen Titel hat Jellyfin keine Lyrics hinterlegt.</span></div>';
    if (!L.synced) return `<div class="lyr-plain scroll">${esc(L.lines.map((l) => l.text).join('\n'))}</div>`;
    return `<div class="lyr"><div class="lyr-track">${L.lines.map((l) => `<button class="ly" data-a="seekLine" data-t="${l.t}">${esc(l.text)}</button>`).join('')}</div></div>`;
  }

  function eqPaths() {
    const W = 280, H = 80;
    const pts = S.eq.map((v, i) => [(i * W) / 9, H / 2 - (v * (H / 2 - 8)) / 12]);
    let line = 'M' + pts[0][0] + ',' + pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const mx = (pts[i - 1][0] + pts[i][0]) / 2;
      line += ` C${mx},${pts[i - 1][1]} ${mx},${pts[i][1]} ${pts[i][0]},${pts[i][1]}`;
    }
    return { line, fill: line + ` L${W},${H} L0,${H} Z` };
  }

  function renderRight() {
    const tabs = [['queue', 'Warteschlange'], ['lyrics', 'Songtexte'], ['eq', 'Equalizer']]
      .map(([k, l]) => `<button class="tab ${S.panel === k ? 'on' : ''}" data-a="panel" data-p="${k}">${l}</button>`)
      .join('');
    let body = '';
    const c = cur();
    if (S.panel === 'queue') {
      const up = S.queue.slice(S.qi + 1);
      body =
        `<div class="panel"><div class="eyebrow panel-label">Läuft gerade</div>` +
        (c
          ? `<div class="qnow"><span class="cover" style="${coverStyle(c, 100)}"></span><span class="rtext"><b>${esc(c.title)}</b><span class="ra">${esc(c.artist)}</span></span></div>`
          : '<div class="empty">Starte einen Titel aus der Liste.</div>') +
        `<div class="eyebrow panel-label" style="padding-top:14px">Als Nächstes</div>` +
        up
          .map(
            (t, k) =>
              `<div class="qrow"><button class="qjump" data-a="qjump" data-i="${S.qi + 1 + k}"><span class="cover" style="${coverStyle(t, 100)}"></span><span class="rtext"><span class="rt">${esc(t.title)}</span><span class="ra">${esc(t.artist)}</span></span></button><button class="iconbtn" data-a="qremove" data-i="${S.qi + 1 + k}" aria-label="Aus Warteschlange entfernen">${ICON_X}</button></div>`
          )
          .join('') +
        (c && !up.length ? '<div class="empty">Die Warteschlange ist leer.</div>' : '') +
        '</div>';
    } else if (S.panel === 'lyrics') {
      body = `<div class="panel" style="overflow:hidden"><div style="display:flex;align-items:center;justify-content:space-between;padding:0 4px 0 8px"><span class="eyebrow">Live-Lyrics</span><button class="iconbtn" data-a="openBig" aria-label="Songtexte im Vollbild">${ICON_EXPAND}</button></div><div style="display:flex;flex-direction:column;flex:1;min-height:0" id="lyrHost">${lyricsHTML()}</div></div>`;
    } else {
      const p = eqPaths();
      body =
        `<div style="display:flex;flex-direction:column;gap:16px;flex:1;min-height:0">` +
        `<div class="chips">${PRESETS.map((x) => `<button class="chip ${S.preset === x.name ? 'on' : ''}" data-a="preset" data-n="${x.name}">${x.name}</button>`).join('')}</div>` +
        `<div class="curve"><svg viewBox="0 0 280 80" preserveAspectRatio="none" aria-hidden="true"><path id="eqFill" d="${p.fill}" fill="hsl(var(--h) 80% 70%)" fill-opacity=".18"/><path id="eqLine" d="${p.line}" fill="none" stroke="hsl(var(--h) 80% 70%)" stroke-width="2.5" stroke-linecap="round"/></svg></div>` +
        `<div class="bands">${S.eq.map((v, i) => `<div class="band"><input class="v" type="range" min="-12" max="12" step="1" value="${v}" data-band="${i}" aria-label="${BAND_LABELS[i]} Hertz"><span>${BAND_LABELS[i]}</span></div>`).join('')}</div>` +
        `<span class="hint">Frequenz in Hz · Regler in dB</span></div>`;
    }
    $('#rightp').innerHTML = `<div class="tabs">${tabs}</div>${body}`;
    $('#btnQueue').classList.toggle('on', S.panel === 'queue');
    $('#btnLyrics').classList.toggle('on', S.panel === 'lyrics');
    $('#btnEq').classList.toggle('on', S.panel === 'eq');
    S.activeLine = -2;
    updateLyrics(true);
  }

  function renderBig() {
    const big = $('#big');
    big.hidden = !S.big;
    if (!S.big) return;
    const c = cur();
    big.innerHTML =
      `<div class="bglow"></div>` +
      `<div class="side"><div class="cover" style="${coverStyle(c, 600)}"></div><div style="display:flex;flex-direction:column;gap:4px"><b>${esc(c ? c.title : '')}</b><span>${esc(c ? c.artist : '')}</span></div></div>` +
      `<div class="lyr-wrap">${lyricsHTML()}</div>` +
      `<button class="iconbtn close" data-a="closeBig" aria-label="Vollbild schließen">${ICON_X}</button>`;
    S.activeLine = -2;
    updateLyrics(true);
  }

  function renderPlayer() {
    const c = cur();
    $('#npTitle').textContent = c ? c.title : 'Nichts ausgewählt';
    $('#npArtist').textContent = S.playError || (c ? c.artist : '');
    $('#npCover').style.cssText = 'width:56px;height:56px;' + coverStyle(c, 150);
    $('#npCover').className = 'cover';
    $('#tTot').textContent = fmt(c ? c.dur : 0);
    $('#btnPlay').innerHTML = S.playing ? ICON_PAUSE : ICON_PLAY;
    $('#btnShuffle').classList.toggle('on', S.shuffle);
    $('#btnRepeat').classList.toggle('on', S.repeat);
  }

  function updateProgress() {
    if (S.seeking) return;
    const c = cur();
    const t = engine.el.currentTime || 0;
    const dur = isFinite(engine.el.duration) && engine.el.duration > 0 ? engine.el.duration : c ? c.dur : 0;
    const sk = $('#seek');
    sk.max = dur || 100;
    sk.value = t;
    setRange(sk, t, dur || 100);
    $('#tCur').textContent = fmt(t);
    if (dur) $('#tTot').textContent = fmt(dur);
    updateLyrics(false);
  }

  function updateLyrics(force) {
    const L = S.lyrics;
    const tracks = $$('.lyr-track');
    if (!L || L === 'loading' || !L.synced || !tracks.length) return;
    const t = (engine.el.currentTime || 0) + 0.25;
    let idx = -1;
    for (let i = 0; i < L.lines.length; i++) {
      if (L.lines[i].t <= t) idx = i;
      else break;
    }
    if (idx < 0) idx = 0;
    if (!force && idx === S.activeLine) return;
    S.activeLine = idx;
    const accent = 'hsl(var(--h) 80% 70%)';
    tracks.forEach((track) => {
      const big = !!track.closest('.big');
      const first = track.firstElementChild;
      const lh = first ? first.offsetHeight || (big ? 112 : 76) : 76;
      track.style.transform = `translateY(${-(idx + 0.5) * lh}px)`;
      Array.from(track.children).forEach((el, i) => {
        const d = Math.abs(i - idx);
        el.style.opacity = d === 0 ? 1 : Math.max(0.14, 0.62 - d * 0.18);
        el.style.filter = d === 0 ? 'none' : `blur(${Math.min(d * 1.4, 5)}px)`;
        el.style.transform = d === 0 ? 'scale(1)' : 'scale(.88)';
        el.style.textShadow = d === 0 ? `0 0 ${big ? 44 : 26}px ${accent}` : '0 0 0 transparent';
      });
    });
  }

  // ---------- Wiedergabe ----------
  let reported = null; // Titel, den Jellyfin gerade als laufend kennt
  function reportStop() {
    if (reported && S.jf) S.jf.reportStop(reported, engine.el.currentTime || 0);
    reported = null;
  }

  async function startCurrent() {
    const c = cur();
    if (!c || !S.jf) return;
    reportStop();
    S.playError = '';
    renderPlayer();
    try {
      await engine.load(S.jf.streamUrl(c.id));
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      S.playError = 'Konnte nicht abgespielt werden';
      S.playing = false;
      renderPlayer();
      return;
    }
    S.playing = true;
    reported = c.id;
    S.jf.reportStart(c.id);
    afterTrackChange(c);
  }

  function afterTrackChange(c) {
    renderPlayer();
    renderWindow(true);
    if (S.panel === 'queue') renderRight();
    document.title = c.title + ' · ' + c.artist;
    setBackdrop(c);
    coverHue(c).then((h) => {
      if (cur() && cur().id === c.id) setHue(h);
    });
    S.lyrics = 'loading';
    S.lyricsFor = c.id;
    refreshLyricsViews();
    S.jf.lyrics(c.id).then((l) => {
      if (S.lyricsFor !== c.id) return;
      S.lyrics = l;
      refreshLyricsViews();
    });
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: c.title,
          artist: c.artist,
          album: c.album,
          artwork: c.imgId ? [{ src: S.jf.imageUrl(c.imgId, 300), sizes: '300x300' }] : []
        });
      } catch (e) {}
    }
  }

  function refreshLyricsViews() {
    if (S.panel === 'lyrics') {
      const host = $('#lyrHost');
      if (host) host.innerHTML = lyricsHTML();
      else renderRight();
    }
    if (S.big) renderBig();
    S.activeLine = -2;
    updateLyrics(true);
  }

  function playFrom(tracks, i) {
    S.queue = tracks.slice();
    S.qi = i;
    if (S.shuffle) shuffleRest();
    startCurrent();
  }

  function shuffleRest() {
    const head = S.queue.slice(0, S.qi + 1);
    const rest = S.queue.slice(S.qi + 1);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    S.queue = head.concat(rest);
  }

  function next() {
    if (S.qi < S.queue.length - 1) {
      S.qi++;
      startCurrent();
    } else if (S.repeat && S.queue.length) {
      S.qi = 0;
      startCurrent();
    } else {
      reportStop();
      engine.pause();
      engine.seek(0);
      S.playing = false;
      renderPlayer();
    }
  }

  function prev() {
    if (engine.el.currentTime > 3 || S.qi <= 0) engine.seek(0);
    else {
      S.qi--;
      startCurrent();
    }
  }

  function toggle() {
    if (!cur()) {
      if (S.view.tracks.length) playFrom(S.view.tracks, 0);
      return;
    }
    if (engine.el.paused) engine.play();
    else engine.pause();
  }

  engine.el.addEventListener('timeupdate', updateProgress);
  engine.el.addEventListener('loadedmetadata', updateProgress);
  engine.el.addEventListener('play', () => {
    S.playing = true;
    $('#btnPlay').innerHTML = ICON_PAUSE;
    renderWindow(true);
  });
  engine.el.addEventListener('pause', () => {
    S.playing = false;
    $('#btnPlay').innerHTML = ICON_PLAY;
    renderWindow(true);
  });
  engine.el.addEventListener('ended', next);
  engine.el.addEventListener('error', () => {
    if (!engine.el.src) return;
    S.playError = 'Konnte nicht geladen werden';
    S.playing = false;
    renderPlayer();
  });

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => engine.play());
      navigator.mediaSession.setActionHandler('pause', () => engine.pause());
      navigator.mediaSession.setActionHandler('previoustrack', prev);
      navigator.mediaSession.setActionHandler('nexttrack', next);
    } catch (e) {}
  }

  // ---------- Bibliothek ----------
  async function connect() {
    S.jf = new window.Jellyfin(S.cfg.server, S.cfg.token, S.cfg.userId);
    S.view = libView(true);
    renderSidebar();
    renderMain();
    renderRight();
    renderPlayer();
    try {
      const [songs, pls] = await Promise.all([S.jf.songs(), S.jf.playlists()]);
      S.songs = songs;
      S.albums = groupAlbums(songs);
      S.artists = groupArtists(songs, S.albums);
      S.playlists = pls;
      S.view = libView();
    } catch (e) {
      if (e.status === 401) return logout('Die Anmeldung ist abgelaufen. Bitte melde dich neu an.');
      S.view = libView();
      showLogin('Server nicht erreichbar. Prüfe die Adresse.');
      return;
    }
    renderSidebar();
    renderMain();
  }

  async function openList(id) {
    S.q = '';
    if (id === 'all') {
      S.view = libView();
    } else {
      const p = S.playlists.find((x) => x.id === id);
      S.view = { type: 'playlist', id, name: p ? p.name : 'Wiedergabeliste', tracks: [], loading: true };
      renderSidebar();
      renderMain();
      try {
        S.view.tracks = await S.jf.playlistItems(id);
      } catch (e) {
        S.view.tracks = [];
      }
      S.view.loading = false;
    }
    renderSidebar();
    renderMain();
  }

  // Oeffnet eine Unteransicht und merkt sich, woher man kam (fuer "Zurueck")
  function pushView(v) {
    S.view.scroll = $('#main').scrollTop;
    v.from = S.view;
    S.q = '';
    showView(v);
  }
  function showView(v) {
    S.view = v;
    renderSidebar();
    renderMain();
    $('#main').scrollTop = v.scroll || 0;
  }

  function openAlbum(key) {
    const a = S.albums.find((x) => x.key === key);
    if (a) pushView({ type: 'album', id: 'album:' + key, name: albumName(a), album: a, tracks: a.tracks, loading: false });
  }
  function openArtist(key) {
    const a = S.artists.find((x) => x.key === key);
    if (a) pushView({ type: 'artist', id: 'artist:' + key, name: a.name, artist: a, tracks: a.tracks, loading: false });
  }
  function goArtists() {
    S.q = '';
    showView({ type: 'artists', id: 'artists', name: 'Künstler', tracks: S.songs, loading: false });
  }

  // Sucht in der schon geladenen Bibliothek: sofort, und findet auch Kuenstler und Alben.
  let searchTimer = null;
  function onSearch(term) {
    S.q = term;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      term = term.trim();
      if (S.view.type !== 'search') S.preSearch = S.view.loading ? null : S.view;
      if (!term) S.view = S.preSearch || libView();
      else S.view = { type: 'search', id: 'search', name: 'Suche: ' + term, tracks: searchTracks(term, S.songs), loading: false };
      $('#main').scrollTop = 0;
      renderSidebar();
      renderHead();
      renderList();
    }, 120);
  }

  // ---------- Dialoge ----------
  function showModal(html) {
    const m = $('#modal');
    m.innerHTML = `<section class="dialog" role="dialog" aria-modal="true">${html}</section>`;
    m.hidden = false;
    const first = $('input', m);
    if (first && first.type !== 'file') first.focus();
  }
  function closeModal() {
    $('#modal').hidden = true;
    $('#modal').innerHTML = '';
    S.imp = null;
  }

  function showLogin(error) {
    showModal(
      `<div><h2>Mit Jellyfin verbinden</h2></div><p>Gib die Adresse deines Jellyfin-Servers und dein Login ein.</p>` +
        `<div class="field"><label for="lgServer">Server-Adresse</label><input id="lgServer" type="url" placeholder="http://192.168.1.50:8096" value="${esc(S.cfg.server || '')}"></div>` +
        `<div class="field"><label for="lgUser">Benutzername</label><input id="lgUser" type="text" autocomplete="username" value="${esc(S.cfg.userName || '')}"></div>` +
        `<div class="field"><label for="lgPass">Passwort</label><input id="lgPass" type="password" autocomplete="current-password"></div>` +
        (error ? `<div class="err" id="lgErr">${esc(error)}</div>` : '<div class="err" id="lgErr"></div>') +
        `<div class="btns"><button class="btn primary" data-a="doLogin" id="lgBtn">Verbinden</button></div>`
    );
  }

  async function doLogin() {
    const server = $('#lgServer').value.trim();
    const user = $('#lgUser').value.trim();
    const pass = $('#lgPass').value;
    const err = $('#lgErr');
    if (!server || !user) {
      err.textContent = 'Bitte Server-Adresse und Benutzername eintragen.';
      return;
    }
    const btn = $('#lgBtn');
    btn.disabled = true;
    btn.textContent = 'Verbinde …';
    try {
      const r = await window.Jellyfin.login(server, user, pass);
      Object.assign(S.cfg, { server: r.server, token: r.token, userId: r.userId, userName: r.userName });
      saveCfg();
      closeModal();
      connect();
    } catch (e) {
      err.textContent = e.message;
      btn.disabled = false;
      btn.textContent = 'Verbinden';
    }
  }

  function logout(msg) {
    reportStop();
    engine.pause();
    S.cfg.token = null;
    S.cfg.userId = null;
    saveCfg();
    S.jf = null;
    S.songs = [];
    S.albums = [];
    S.artists = [];
    S.preSearch = null;
    S.playlists = [];
    S.queue = [];
    S.qi = -1;
    setBackdrop(null);
    renderSidebar();
    renderPlayer();
    S.view = libView();
    renderMain();
    renderRight();
    showLogin(typeof msg === 'string' ? msg : '');
  }

  function showSettings() {
    showModal(
      `<div><h2>Einstellungen</h2></div>` +
        `<p>Verbunden mit <b>${esc(S.jf ? S.jf.server : '')}</b> als <b>${esc(S.cfg.userName || '')}</b>.</p>` +
        `<div class="field"><label for="stClient">Spotify Client-ID (für den Playlist-Import)</label><input id="stClient" type="text" value="${esc(S.cfg.spotifyClientId || '')}" placeholder="z. B. 3f9a…"><small>Lege auf developer.spotify.com eine App an und trage dort als Redirect-URI <b>http://127.0.0.1:8888/callback</b> ein. Die Client-ID ist kein Geheimnis.</small></div>` +
        `<div class="btns"><button class="btn" data-a="logout">Abmelden</button><button class="btn primary" data-a="saveSettings">Speichern</button></div>`
    );
  }

  // ---------- Import ----------
  function openImport() {
    if (!S.jf) return showLogin('');
    S.imp = { tab: window.desktop ? 'spotify' : 'csv', step: 'input', error: '', name: '', items: [], link: '' };
    renderImport();
  }

  function renderImport() {
    const I = S.imp;
    if (!I) return;
    if (I.step === 'busy') {
      return showModal(`<div><h2>Playlist importieren</h2></div><p>${esc(I.busyText || 'Einen Moment …')}</p>`);
    }
    if (I.step === 'result') {
      const found = I.items.filter((x) => x.found).length;
      const miss = I.items.length - found;
      return showModal(
        `<div><h2>Import prüfen</h2></div><p>${found} gefunden · ${miss} nicht vorhanden</p>` +
          `<div class="field"><label for="impName">Name der Playlist</label><input id="impName" type="text" value="${esc(I.name)}"></div>` +
          `<div class="res-list">${I.items
            .map(
              (x) =>
                `<div class="res"><span class="rtext"><span class="rt">${esc(x.title)}</span><span class="ra">${esc(x.artist)}</span></span><span class="chipstat ${x.found ? 'ok' : ''}">${x.found ? 'Gefunden' : 'Nicht vorhanden'}</span></div>`
            )
            .join('')}</div>` +
          (miss ? '<p style="font-size:13px">Fehlende Titel kannst du später in deine Jellyfin-Bibliothek legen und den Import wiederholen.</p>' : '') +
          (I.error ? `<div class="err">${esc(I.error)}</div>` : '') +
          `<div class="btns"><button class="btn" data-a="impBack">Zurück</button><button class="btn primary" data-a="impCreate" ${found ? '' : 'disabled'}>Playlist anlegen (${found} Titel)</button></div>`
      );
    }
    const spot = I.tab === 'spotify';
    showModal(
      `<div><h2>Playlist importieren</h2></div><p>Die App liest nur Titel und Künstler. Abgespielt wird aus deiner Jellyfin-Bibliothek, ohne Werbung.</p>` +
        `<div class="tabs2"><button class="tab ${spot ? 'on' : ''}" data-a="impTab" data-t="spotify">Spotify-Link</button><button class="tab ${spot ? '' : 'on'}" data-a="impTab" data-t="csv">CSV-Datei</button></div>` +
        (spot
          ? window.desktop
            ? `<div class="field"><label for="impLink">Spotify-Link</label><input id="impLink" type="text" placeholder="https://open.spotify.com/playlist/…" value="${esc(I.link)}"><small>Beim ersten Mal öffnet sich der Browser zum Spotify-Login. Die Client-ID trägst du in den Einstellungen ein.</small></div>`
            : `<div class="err">Der Spotify-Login geht nur in der Desktop-App. Nimm hier die CSV-Datei.</div>`
          : `<div class="field"><label for="impFile">CSV-Datei (zum Beispiel von Exportify)</label><input id="impFile" type="file" accept=".csv,text/csv"><small>Die Datei braucht eine Spalte für den Titel und eine für den Künstler.</small></div>`) +
        (I.error ? `<div class="err">${esc(I.error)}</div>` : '') +
        `<div class="btns"><button class="btn" data-a="closeModal">Abbrechen</button>${spot ? `<button class="btn primary" data-a="impRun" ${window.desktop ? '' : 'disabled'}>Importieren</button>` : ''}</div>`
    );
  }

  function matchAll(wants) {
    return wants.map((w) => ({ title: w.title, artist: w.artist, found: bestMatch(w, S.songs) }));
  }

  async function impRun() {
    const I = S.imp;
    const link = $('#impLink') ? $('#impLink').value.trim() : '';
    I.link = link;
    if (!S.cfg.spotifyClientId) {
      I.error = 'Trage zuerst deine Spotify Client-ID in den Einstellungen ein (Zahnrad unten links: Klick auf den Server).';
      return renderImport();
    }
    I.step = 'busy';
    I.busyText = 'Warte auf den Spotify-Login im Browser …';
    renderImport();
    const r = await window.desktop.spotifyImport({ clientId: S.cfg.spotifyClientId, link });
    if (!r.ok) {
      I.step = 'input';
      I.error = r.error;
      return renderImport();
    }
    I.name = r.data.name;
    I.items = matchAll(r.data.tracks);
    I.error = '';
    I.step = 'result';
    renderImport();
  }

  async function impFile(file) {
    const I = S.imp;
    const text = await file.text();
    const tracks = tracksFromCSV(text);
    if (!tracks.length) {
      I.error = 'In der Datei wurden keine Titel gefunden. Brauchst du eine Spalte "Track Name" und "Artist Name(s)"?';
      return renderImport();
    }
    I.name = file.name.replace(/\.csv$/i, '') || 'Spotify-Import';
    I.items = matchAll(tracks);
    I.error = '';
    I.step = 'result';
    renderImport();
  }

  async function impCreate() {
    const I = S.imp;
    const name = ($('#impName').value || '').trim() || 'Spotify-Import';
    const ids = I.items.filter((x) => x.found).map((x) => x.found.id);
    try {
      const res = await S.jf.createPlaylist(name, ids);
      S.playlists = await S.jf.playlists();
      closeModal();
      await openList(res.Id);
    } catch (e) {
      I.error = e.message;
      renderImport();
    }
  }

  // ---------- Events ----------
  const actions = {
    goAll: () => openList('all'),
    goArtists,
    back: () => showView(S.view.from || libView()),
    openAlbum: (el) => openAlbum(el.dataset.k),
    openArtist: (el) => openArtist(el.dataset.k),
    playArtist: (el) => {
      const a = S.artists.find((x) => x.key === el.dataset.k);
      if (a) playFrom(a.tracks, 0);
    },
    playAlbum: (el) => {
      const a = S.albums.find((x) => x.key === el.dataset.k);
      if (a) playFrom(a.tracks, 0);
    },
    focusSearch: () => $('#q') && $('#q').focus(),
    openList: (el) => openList(el.dataset.id),
    playRow: (el) => playFrom(S.view.tracks, +el.dataset.i),
    playView: () => S.view.tracks.length && playFrom(S.view.tracks, 0),
    toggle,
    next,
    prev,
    shuffle: () => {
      S.shuffle = !S.shuffle;
      if (S.shuffle && S.qi >= 0) {
        shuffleRest();
        if (S.panel === 'queue') renderRight();
      }
      renderPlayer();
    },
    repeat: () => {
      S.repeat = !S.repeat;
      renderPlayer();
    },
    panel: (el) => {
      S.panel = el.dataset.p;
      renderRight();
    },
    panelQueue: () => ((S.panel = 'queue'), renderRight()),
    panelLyrics: () => ((S.panel = 'lyrics'), renderRight()),
    panelEq: () => ((S.panel = 'eq'), renderRight()),
    qjump: (el) => {
      S.qi = +el.dataset.i;
      startCurrent();
    },
    qremove: (el) => {
      S.queue.splice(+el.dataset.i, 1);
      renderRight();
    },
    preset: (el) => {
      const p = PRESETS.find((x) => x.name === el.dataset.n);
      S.eq = p.v.slice();
      S.preset = p.name;
      engine.setAll(S.eq);
      S.cfg.eq = S.eq;
      S.cfg.preset = S.preset;
      saveCfg();
      renderRight();
    },
    seekLine: (el) => engine.seek(+el.dataset.t),
    openBig: () => ((S.big = true), renderBig()),
    closeBig: () => ((S.big = false), renderBig()),
    openImport,
    openSettings: () => (S.jf ? showSettings() : showLogin('')),
    doLogin,
    logout: () => (closeModal(), logout('')),
    saveSettings: () => {
      S.cfg.spotifyClientId = $('#stClient').value.trim();
      saveCfg();
      closeModal();
    },
    closeModal,
    impTab: (el) => {
      S.imp.tab = el.dataset.t;
      S.imp.error = '';
      renderImport();
    },
    impRun,
    impBack: () => {
      S.imp.step = 'input';
      renderImport();
    },
    impCreate
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.a];
    if (fn) fn(el, e);
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'q') return onSearch(t.value);
    if (t.id === 'vol') {
      setVolume(+t.value);
      saveCfg();
      return;
    }
    if (t.id === 'seek') {
      S.seeking = true;
      setRange(t, +t.value, +t.max || 100);
      $('#tCur').textContent = fmt(+t.value);
      return;
    }
    if (t.dataset && t.dataset.band != null) {
      const i = +t.dataset.band;
      S.eq[i] = +t.value;
      engine.setBand(i, S.eq[i]);
      S.preset = 'Eigene';
      S.cfg.eq = S.eq;
      S.cfg.preset = 'Eigene';
      saveCfg();
      const p = eqPaths();
      $('#eqLine').setAttribute('d', p.line);
      $('#eqFill').setAttribute('d', p.fill);
      $$('.chip').forEach((c) => c.classList.remove('on'));
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'seek') {
      engine.seek(+t.value);
      S.seeking = false;
    }
    if (t.id === 'impFile' && t.files[0]) impFile(t.files[0]);
  });

  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (e.key === 'Enter' && e.target.closest && e.target.closest('#modal') && S.imp == null && $('#lgBtn')) {
      e.preventDefault();
      return doLogin();
    }
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('album')) return e.target.click();
    if (e.key === ' ' && tag !== 'input' && tag !== 'button' && tag !== 'textarea') {
      e.preventDefault();
      toggle();
    }
    if (e.key === 'Escape') {
      if (S.big) actions.closeBig();
      else if (!$('#modal').hidden && S.jf) closeModal();
    }
    if (!$('#modal').hidden) return;
    if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.key === '/' && tag !== 'input')) {
      e.preventDefault();
      if (S.big) actions.closeBig();
      actions.focusSearch();
      return;
    }
    if (tag === 'input' || tag === 'textarea' || e.altKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      if (e.ctrlKey) dir > 0 ? next() : prev();
      else if (cur()) engine.seek(Math.max(0, engine.el.currentTime + dir * 5));
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      setVolume(+$('#vol').value + (e.key === 'ArrowUp' ? 5 : -5));
      saveCfg();
    }
  });

  let winFrame = 0;
  function onViewport() {
    if (winFrame) return;
    winFrame = requestAnimationFrame(() => {
      winFrame = 0;
      renderWindow(false);
    });
  }
  $('#main').addEventListener('scroll', onViewport, { passive: true });
  window.addEventListener('resize', () => {
    winFirst = -1;
    onViewport();
  });
  window.addEventListener('pagehide', reportStop);

  // ---------- Start ----------
  renderSidebar();
  renderPlayer();
  renderMain();
  renderRight();
  if (S.cfg.token && S.cfg.server) connect();
  else showLogin('');

  // fuer Tests
  window.__app = { S, engine };
})();
