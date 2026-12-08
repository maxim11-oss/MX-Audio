import { registerPlugin } from '@capacitor/core';
import { isNative } from '../api.js';
import { quiet } from '../quiet.js';

// Der Ordner "MX Audio" im Gerätespeicher (android/app/src/main/java/local/musikapp/OfflineStorePlugin.java):
// Kopien der Downloads, die das Neuinstallieren überleben. Nur in der Android-App und nur mit dem Zugriff auf alle
// Dateien; sonst melden alle Funktionen "nicht verfügbar" und die App arbeitet wie bisher.
const Store = isNative ? registerPlugin('OfflineStore') : null;
const CHUNK = 1024 * 1024; // durch 3 teilbar ist nicht nötig: jedes Stück wird einzeln kodiert und angehängt

export const storeAvailable = Boolean(Store);

export async function storeStatus() {
  if (!Store) return { granted: false, path: '' };
  try {
    return await Store.status();
  } catch {
    return { granted: false, path: '' };
  }
}

export const storeRequestAccess = () => Store?.requestAccess().catch(quiet('Speicher'));

// Ganze Datei schreiben, in Stücken (die Brücke zum Gerät verträgt keine Dutzende MB am Stück)
export async function storePut(name, blob) {
  if (!Store) return false;
  try {
    for (let at = 0, first = true; at < blob.size || first; at += CHUNK, first = false) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob.slice(at, at + CHUNK));
      });
      await Store.append({ name, data, truncate: first });
    }
    return true;
  } catch {
    await Store.remove({ name }).catch(quiet('Speicher'));
    return false;
  }
}

// Ganze Datei als Blob lesen (oder null)
export async function storeGet(name, type) {
  if (!Store) return null;
  try {
    const parts = [];
    for (let offset = 0, size = Infinity; offset < size; offset += CHUNK) {
      const res = await Store.read({ name, offset, length: CHUNK });
      size = res.size;
      const binary = atob(res.data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      parts.push(bytes);
      if (!bytes.length) break;
    }
    return new Blob(parts, { type });
  } catch {
    return null;
  }
}

export const storePutText = (name, text) => Store?.writeText({ name, text }).then(() => true, () => false) ?? Promise.resolve(false);
export const storeGetText = (name) => Store?.readText({ name }).then((res) => res?.text ?? null, () => null) ?? Promise.resolve(null);
export const storeList = (dir = 'Audio') => Store?.list({ dir }).then((res) => res?.files || [], () => []) ?? Promise.resolve([]);
export const storeRemove = (name) => Store?.remove({ name }).catch(quiet('Speicher'));
export const storeWipe = () => Store?.wipe().catch(quiet('Speicher'));
