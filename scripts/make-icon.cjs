// Erzeugt aus build/icon.svg die Dateien build/icon.png (512 px) und build/icon.ico (16 bis 256 px),
// außerdem die Knopf-Symbole für die Taskleisten-Vorschau (build/thumb-*.png).
// Aufruf: npm run icon
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'build');
const SIZES = [16, 24, 32, 48, 64, 128, 256];
// Weiße Zeichen auf durchsichtigem Grund, wie Windows sie in der Vorschau erwartet
const THUMBS = {
  prev: '<path d="M6 5h2.4v14H6zM19 5.6v12.8a.8.8 0 0 1-1.25.66L9.1 12.66a.8.8 0 0 1 0-1.32l8.65-6.4A.8.8 0 0 1 19 5.6z"/>',
  next: '<path d="M18 5h-2.4v14H18zM5 5.6v12.8a.8.8 0 0 0 1.25.66l8.65-6.4a.8.8 0 0 0 0-1.32L6.25 4.94A.8.8 0 0 0 5 5.6z"/>',
  play: '<path d="M7.5 5.2v13.6a.9.9 0 0 0 1.37.77l11-6.8a.9.9 0 0 0 0-1.54l-11-6.8a.9.9 0 0 0-1.37.77z"/>',
  pause: '<path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/>',
};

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
  for (const [name, shape] of Object.entries(THUMBS)) {
    const glyph = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="#fff" style="display:block">${shape}</svg>`;
    await win.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;background:transparent;overflow:hidden">${glyph}</body>`));
    await new Promise((done) => setTimeout(done, 200));
    const shot = await win.webContents.capturePage({ x: 0, y: 0, width: 64, height: 64 });
    fs.writeFileSync(path.join(dir, `thumb-${name}.png`), shot.resize({ width: 32, height: 32, quality: 'best' }).toPNG());
  }
  console.log('build/icon.png, build/icon.ico und build/thumb-*.png geschrieben.');
  app.quit();
});
