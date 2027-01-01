// Bild speichern oder teilen, Link teilen (shareUrl). Ob App (android/.../ShareImagePlugin.java: Galerie, Teilen-Menü) oder Browser
// (Download-Link, navigator.share), entscheidet nur diese Datei; was danach dasteht, sagt der Aufrufer.
import { registerPlugin } from '@capacitor/core';
import { isNative } from '../api.js';
import { base64 } from './base64.js';

const ShareImage = registerPlugin('ShareImage');

export async function saveImage(blob, name) {
  if (isNative) {
    await ShareImage.save({ data: await base64(blob), name });
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// Bricht jemand im Browser ab, scheitert es mit AbortError
export async function shareImage(blob, name, title) {
  if (isNative) await ShareImage.share({ data: await base64(blob), name, title });
  else await navigator.share({ files: [pngFile(blob, name)], title });
}

// Kann dieses Gerät Bilder direkt teilen? Am PC im Browser meist nicht, dann bleibt Speichern
let shares;
export const canShareImages = () => (shares ??= isNative || Boolean(navigator.canShare?.({ files: [pngFile('x', 'x.png')] })));

// Eine Adresse weitergeben: in der App über das Teilen-Menü von Android, sonst in die Zwischenablage.
// Ergebnis: 'shared', 'copied' oder 'failed' (Zwischenablage gesperrt, etwa im Browser ohne https)
export async function shareUrl(url, title) {
  try {
    if (isNative) await ShareImage.shareUrl({ url, title });
    else await navigator.clipboard.writeText(url);
    return isNative ? 'shared' : 'copied';
  } catch {
    return 'failed';
  }
}

const pngFile = (data, name) => new File([data], name, { type: 'image/png' });
