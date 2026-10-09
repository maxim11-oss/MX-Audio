// Ersatz für node:crypto auf dem Handy. Der Spotify-Login (der Rest davon) läuft nur am PC.
export const randomUUID = () => globalThis.crypto.randomUUID();
const unavailable = () => {
  throw new Error('Das geht nur am PC.');
};
export const randomBytes = unavailable;
export const createHash = unavailable;

export default { randomUUID, randomBytes, createHash };
