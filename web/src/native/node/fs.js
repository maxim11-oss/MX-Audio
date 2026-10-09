import { readFile, removeFile, writeFile } from '../files.js';

// Ersatz für node:fs auf dem Handy: nur das, was der Server-Teil benutzt
const missing = (file) => Object.assign(new Error(`ENOENT: ${file}`), { code: 'ENOENT' });

export function readFileSync(file) {
  const text = readFile(file);
  if (text == null) throw missing(file);
  return text;
}

export function writeFileSync(file, text) {
  writeFile(file, String(text));
}

export function renameSync(from, to) {
  const text = readFile(from);
  if (text == null) throw missing(from);
  writeFile(to, text);
  removeFile(from);
}

export function existsSync(file) {
  return readFile(file) != null;
}

export function mkdirSync() {}

export default { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync };
