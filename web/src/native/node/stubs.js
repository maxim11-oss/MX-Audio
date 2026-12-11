// Ersatz für node:dgram, node:os, node:stream und node:http auf dem Handy. Die Suche nach Jellyfin im Heimnetz
// (UDP-Rundruf) und der Spotify-Login brauchen echte Netzwerk-Sockets; beides fällt hier aus.

// dgram: Ein Socket, der sofort mit einem Fehler aufgibt, sodass die Suche leer endet
export function createSocket() {
  const handlers = {};
  const socket = {
    on(event, handler) {
      handlers[event] = handler;
      if (event === 'error') queueMicrotask(() => handler(new Error('Kein UDP auf dem Handy.')));
      return socket;
    },
    bind() {},
    close() {},
    setBroadcast() {},
    send() {},
  };
  return socket;
}

// os
export const networkInterfaces = () => ({});

// stream: wird nur für Bilder und Musik gebraucht, die auf dem Handy direkt von Jellyfin kommen
export const Readable = {
  fromWeb() {
    throw new Error('Auf dem Handy nicht vorgesehen.');
  },
};
// Cover-Entschärfung im Musikstrom (server/mediaHead.js): Auch die läuft nur am PC
export class Transform {
  constructor() {
    throw new Error('Auf dem Handy nicht vorgesehen.');
  }
}
export function pipeline() {
  throw new Error('Auf dem Handy nicht vorgesehen.');
}

// http
export function createServer() {
  throw new Error('Das geht nur am PC.');
}

export default { createSocket, networkInterfaces, Readable, Transform, pipeline, createServer };
