// Erzeugt aus build/icon.svg je Farbe aus web/src/appIcons.js die Dateien build/icon[-farbe].png (512 px) und
// .ico (16 bis 256 px), die Symbole der Android-App für ältere Geräte (mipmap-*/ic_launcher*.png)
// und die Knopf-Symbole für die Taskleisten-Vorschau (build/thumb-*.png).
// Die Vorlage liegt in branding/app-icon.svg; neuere Android-Geräte zeichnen das Symbol aus res/drawable.
// Aufruf: npm run icon
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const dir = path.join(__dirname, '..', 'build');
const SIZES = [16, 24, 32, 48, 64, 128, 256];
const MIPMAPS = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const res = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res');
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
  const { APP_ICONS, appIconName } = await import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'appIcons.js')));
  const template = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8').replace('<svg ', '<svg width="512" height="512" style="display:block" ');
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const render = async (body) => {
    await win.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;background:transparent;overflow:hidden">${body}</body>`));
    await new Promise((done) => setTimeout(done, 500));
    const image = await win.webContents.capturePage();
    // Auf Bildschirmen mit Skalierung kommt das Bild größer zurück
    return image.getSize().width === 512 ? image : image.resize({ width: 512, height: 512, quality: 'best' });
  };
  const scaled = (image, size) => image.resize({ width: size, height: size, quality: 'best' }).toPNG();
  for (const { id, background, bars } of APP_ICONS) {
    // Die Vorlage trägt die Farben des ersten Icons
    const svg = template.replace(/#D97757/gi, background).replace(/#FAF9F5/gi, bars);
    const name = appIconName(id);
    const image = await render(svg);
    fs.writeFileSync(path.join(dir, `${name}.png`), image.toPNG());
    fs.writeFileSync(path.join(dir, `${name}.ico`), ico(SIZES.map((size) => scaled(image, size))));
    // Linux-Taskleiste: Die Kachel füllt 79 % der Fläche, so wirkt sie so groß wie die Symbole daneben
    const padded = await render(svg.replace('viewBox="28 28 144 144"', 'viewBox="8.86 8.86 182.28 182.28"'));
    fs.writeFileSync(path.join(dir, `${name}-linux.png`), padded.toPNG());
    // Android: einmal mit den runden Ecken der Vorlage, einmal als Kreis
    const round = await render(`<div style="width:512px;height:512px;border-radius:50%;overflow:hidden">${svg}</div>`);
    const launcher = name.replace('icon', 'ic_launcher').replace('-', '_');
    for (const [density, size] of Object.entries(MIPMAPS)) {
      fs.writeFileSync(path.join(res, `mipmap-${density}`, `${launcher}.png`), scaled(image, size));
      fs.writeFileSync(path.join(res, `mipmap-${density}`, `${launcher}_round.png`), scaled(round, size));
    }
  }
  for (const [name, shape] of Object.entries(THUMBS)) {
    const glyph = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="#fff" style="display:block">${shape}</svg>`;
    await win.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;background:transparent;overflow:hidden">${glyph}</body>`));
    await new Promise((done) => setTimeout(done, 200));
    const shot = await win.webContents.capturePage({ x: 0, y: 0, width: 64, height: 64 });
    fs.writeFileSync(path.join(dir, `thumb-${name}.png`), shot.resize({ width: 32, height: 32, quality: 'best' }).toPNG());
  }
  console.log('build/icon.png, build/icon.ico, die Android-Symbole und build/thumb-*.png geschrieben.');
  app.quit();
});
