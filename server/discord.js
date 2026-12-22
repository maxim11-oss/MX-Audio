import crypto from 'node:crypto';
import net from 'node:net';

// Discord-Status ("Hört MX Audio"): spricht mit der laufenden Discord-App über ihre lokale Schnittstelle
// (eine Named Pipe unter Windows). Jedes Paket: Art (4 Byte), Länge (4 Byte), dann JSON.
// Nötig ist die Application-ID einer eigenen Discord-Anwendung; ihr Name steht dann im Profil.
const HANDSHAKE = 0;
const FRAME = 1;
const CLOSE = 2;
const RETRY_MS = 20000;
// So lange darf Discord nach dem Verbinden bis zur Anmeldung brauchen (beim Hochfahren nimmt es an und schweigt)
const READY_MS = 10000;

// Discord öffnet je nach Installation discord-ipc-0 bis -9; unter Linux liegen sie bei Flatpak und Snap in einem
// eigenen Unterordner
export function pipes(platform = process.platform, env = process.env) {
  const folders = platform === 'win32' ? ['\\\\?\\pipe\\'] : ['', 'app/com.discordapp.Discord/', 'snap.discord/'].map((sub) => `${env.XDG_RUNTIME_DIR || env.TMPDIR || '/tmp'}/${sub}`);
  return folders.flatMap((folder) => Array.from({ length: 10 }, (_, n) => `${folder}discord-ipc-${n}`));
}
// Discord verlangt mindestens zwei und höchstens 128 Zeichen je Text
const text = (value) => {
  const clean = String(value || '').trim().slice(0, 128);
  return clean.length === 1 ? `${clean} ` : clean || undefined;
};

export function createPresence({ paths = pipes(), retryMs = RETRY_MS, readyMs = READY_MS } = {}) {
  let clientId = null;
  let socket = null;
  let attempt = null; // Verbindungsversuch, der noch läuft
  let ready = false;
  let wanted = null;
  let timer = null;
  let status = 'off'; // off | waiting | connected | invalid

  const send = (op, payload) => {
    const body = Buffer.from(JSON.stringify(payload));
    const head = Buffer.alloc(8);
    head.writeInt32LE(op, 0);
    head.writeInt32LE(body.length, 4);
    socket.write(Buffer.concat([head, body]));
  };
  const push = () => {
    if (ready) send(FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: wanted }, nonce: crypto.randomUUID() });
  };
  const later = () => {
    clearTimeout(timer);
    if (clientId && status !== 'invalid') timer = setTimeout(() => connect(), retryMs);
  };
  const drop = () => {
    const old = [socket, attempt];
    socket = null;
    attempt = null;
    ready = false;
    for (const one of old) one?.destroy();
  };

  // Die erste Adresse, die antwortet, gilt
  function connect(n = 0) {
    if (!clientId || socket || attempt) return;
    if (n >= paths.length) {
      status = 'waiting';
      later();
      return;
    }
    const own = net.createConnection(paths[n]);
    attempt = own;
    let buffer = Buffer.alloc(0);
    own.on('error', () => {
      own.destroy();
      if (socket === own) {
        drop();
        status = 'waiting';
        later();
      } else if (attempt === own) {
        attempt = null;
        connect(n + 1);
      }
    });
    own.once('connect', () => {
      // Inzwischen aus oder mit anderer ID eingerichtet
      if (attempt !== own) return own.destroy();
      attempt = null;
      socket = own;
      send(HANDSHAKE, { v: 1, client_id: clientId });
      setTimeout(() => {
        if (socket !== own || ready) return;
        drop();
        later();
      }, readyMs).unref();
    });
    own.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 8 && buffer.length >= 8 + buffer.readInt32LE(4)) {
        const op = buffer.readInt32LE(0);
        const length = buffer.readInt32LE(4);
        let message = null;
        try {
          message = JSON.parse(buffer.subarray(8, 8 + length).toString('utf8'));
        } catch {
          // Unlesbares Paket: überspringen
        }
        buffer = buffer.subarray(8 + length);
        if (op === CLOSE) {
          // 4000: Discord kennt die Application-ID nicht
          status = message?.code === 4000 ? 'invalid' : 'waiting';
          drop();
          later();
          return;
        }
        if (message?.evt === 'READY') {
          ready = true;
          status = 'connected';
          push();
        }
      }
    });
    own.once('close', () => {
      if (socket !== own) return;
      drop();
      if (status === 'connected') status = 'waiting';
      later();
    });
  }

  return {
    status: () => status,
    // enabled und clientId aus den Einstellungen; eine neue ID meldet die App neu an
    configure({ enabled, clientId: id } = {}) {
      const next = enabled && /^\d{15,25}$/.test(String(id || '')) ? String(id) : null;
      if (next === clientId) return;
      clearTimeout(timer);
      drop();
      clientId = next;
      status = next ? 'waiting' : 'off';
      if (next) connect();
    },
    // track: { title, artist, album, image, start, end } oder null, wenn nichts läuft
    update(track) {
      wanted = track
        ? {
            type: 2,
            details: text(track.title),
            state: text(track.artist),
            timestamps: track.start && track.end ? { start: Math.round(track.start), end: Math.round(track.end) } : undefined,
            // Ohne Cover zeigt Discord das Symbol der eigenen Discord-Anwendung
            assets: track.image ? { large_image: track.image, large_text: text(track.album) } : undefined,
            instance: false,
          }
        : null;
      if (ready) push();
      else if (clientId && !socket && status !== 'invalid') connect();
    },
  };
}
