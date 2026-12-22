// Hilfe für Tests von Hooks und Modulen, die React, Netz oder Browser brauchen: packt eine Datei aus web/src mit
// nachgebauten Nachbarn. stubs: { 'api.js': "export const …" }, Schlüssel ist das Ende des Importpfads. React ist nachgebaut:
// useCallback und useMemo rechnen jedes Mal neu, useEffect sammelt in globalThis.__effects.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const REACT = `
export const useRef = (value) => ({ current: value });
export const useCallback = (fn) => fn;
export const useMemo = (fn) => fn();
export const useState = (value) => [typeof value === 'function' ? value() : value, () => {}];
export const useSyncExternalStore = (subscribe, get) => get();
export const useEffect = (fn) => (globalThis.__effects ||= []).push(fn);
export const useLayoutEffect = useEffect;
export const createContext = (value) => ({ value });
export const useContext = (context) => context.value;
export default {};
`;

export async function loadWith(file, stubs = {}) {
  const entry = fileURLToPath(new URL(`../web/src/${file}`, import.meta.url));
  const all = { react: REACT, ...stubs };
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [{
      name: 'nachbau',
      enforce: 'pre',
      resolveId(source, importer) {
        if (!importer) return null;
        const key = Object.keys(all).find((name) => source === name || source.endsWith(`/${name}`));
        return key ? `\0nachbau:${key}` : null;
      },
      load: (id) => (id.startsWith('\0nachbau:') ? { code: all[id.slice(9)], moduleType: 'js' } : null),
    }],
    build: { write: false, minify: false, target: 'esnext', lib: { entry, formats: ['es'], fileName: 'modul' } },
  });
  const { code } = [result].flat()[0].output[0];
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}
