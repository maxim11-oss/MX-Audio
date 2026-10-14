import crypto from 'node:crypto';
import net from 'node:net';

// Discord-Status ("Hört Musikapp"): spricht mit der laufenden Discord-App über ihre lokale Schnittstelle
// (eine Named Pipe unter Windows). Jedes Paket: Art (4 Byte), Länge (4 Byte), dann JSON.
// Nötig ist die Application-ID einer eigenen Discord-Anwendung; ihr Name steht dann im Profil.
const HANDSHAKE = 0;
const FRAME = 1;
const CLOSE = 2;
const RETRY_MS = 20000;

const pipe = (n) => (process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${n}` : `${process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp'}/discord-ipc-${n}`);
// Discord verlangt mindestens zwei und höchstens 128 Zeichen je Text
const text = (value) => {
  const clean = String(value || '').trim().slice(0, 128);
  return clean.length === 1 ? `${clean} ` : clean || undefined;
};

export function createPresence() {
  let clientId = null;
  let socket = null;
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
    if (clientId && status !== 'invalid') timer = setTimeout(() => connect(), RETRY_MS);
  };
  const drop = () => {
    const old = socket;
    socket = null;
    ready = false;
    old?.destroy();
  };

  // Discord öffnet je nach Installation discord-ipc-0 bis -9; die erste, die antwortet, gilt
  function connect(n = 0) {
    if (!clientId || socket || n > 9) {
      if (n > 9) {
        status = 'waiting';
        later();
      }
      return;
    }
    const attempt = net.createConnection(pipe(n));
    let buffer = Buffer.alloc(0);
    attempt.once('error', () => {
      attempt.destroy();
      if (socket === attempt) {
        drop();
        status = 'waiting';
        later();
      } else connect(n + 1);
    });
    attempt.once('connect', () => {
      socket = attempt;
      send(HANDSHAKE, { v: 1, client_id: clientId });
    });
    attempt.on('data', (chunk) => {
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
    attempt.once('close', () => {
      if (socket !== attempt) return;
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
      else if (clientId && !socket) connect();
    },
  };
}
