import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const shim = (file) => fileURLToPath(new URL(`src/native/node/${file}`, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  // Auf dem Handy läuft der Server-Teil (server/) in der Oberfläche; dafür stehen kleine Gegenstücke
  // für Express und die Node-Bausteine bereit (siehe src/native). Am PC lädt die Oberfläche diesen Teil nie.
  resolve: {
    alias: {
      express: shim('express.js'),
      'node:fs': shim('fs.js'),
      'node:path': shim('path.js'),
      'node:crypto': shim('crypto.js'),
      'node:dgram': shim('stubs.js'),
      'node:os': shim('stubs.js'),
      'node:stream': shim('stubs.js'),
      'node:http': shim('stubs.js'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // React und React DOM ändern sich fast nie: eigene Datei, die parallel zum Hauptchunk lädt und von allen
        // nachgeladenen Seiten geteilt wird. Pfade bleiben wie bisher (assets/, von der Basis aus), für Capacitor ändert sich nichts.
        codeSplitting: {
          groups: [{ name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 10 }],
        },
      },
    },
  },
  server: {
    port: 5174,
    // MX_API: anderer Server-Teil, etwa ein zweiter zum Testen, während die installierte App 4310 belegt
    proxy: { '/api': process.env.MX_API || 'http://127.0.0.1:4310' },
  },
});
