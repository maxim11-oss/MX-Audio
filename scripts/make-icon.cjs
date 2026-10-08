// Erzeugt aus build/icon.svg die Dateien build/icon.png (512 px) und build/icon.ico (16 bis 256 px).
// Aufruf: npm run icon
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'build');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

// .ico mit PNG-Bildern: Kopf, ein Verzeichniseintrag je Größe, dann die Bilddaten
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * SIZES.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(SIZES.length, 4);
  let offset = head.length;
  SIZES.forEach((size, i) => {
    const entry = 6 + 16 * i;
    head.writeUInt8(size === 256 ? 0 : size, entry);
    head.writeUInt8(size === 256 ? 0 : size, entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(pngs[i].length, entry + 8);
    head.writeUInt32LE(offset, entry + 12);
    offset += pngs[i].length;
  });
  return Buffer.concat([head, ...pngs]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8').replace('<svg ', '<svg width="512" height="512" style="display:block" ');
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;background:transparent;overflow:hidden">${svg}</body>`));
  await new Promise((done) => setTimeout(done, 500));
  let image = await win.webContents.capturePage();
  // Auf Bildschirmen mit Skalierung kommt das Bild größer zurück
  if (image.getSize().width !== 512) image = image.resize({ width: 512, height: 512, quality: 'best' });
  fs.writeFileSync(path.join(dir, 'icon.png'), image.toPNG());
  fs.writeFileSync(path.join(dir, 'icon.ico'), ico(SIZES.map((size) => image.resize({ width: size, height: size, quality: 'best' }).toPNG())));
  console.log('build/icon.png und build/icon.ico geschrieben.');
  app.quit();
});
