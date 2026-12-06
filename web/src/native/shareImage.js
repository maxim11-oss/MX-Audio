// Bild teilen oder in der Galerie speichern, in der Android-App (android/.../ShareImagePlugin.java).
// Am PC und im Browser macht das WeekSleeve.jsx selbst (navigator.share, Download-Link)
import { registerPlugin } from '@capacitor/core';

const ShareImage = registerPlugin('ShareImage');

// Blob → Base64 ohne „data:…,“ (die Brücke zur App nimmt nur Text)
const base64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

export const shareImage = async (blob, name, title) => ShareImage.share({ data: await base64(blob), name, title });
export const saveImage = async (blob, name) => ShareImage.save({ data: await base64(blob), name });
