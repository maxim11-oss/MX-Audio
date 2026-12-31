// Was als Bild oder Datei über die Brücke zur Android-App geht: Sie nimmt nur Text.
export const dataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// Nur der Inhalt, ohne „data:…,“
export const base64 = async (blob) => (await dataUrl(blob)).split(',')[1] || '';
