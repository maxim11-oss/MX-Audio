// Führt einen Hook wie React aus, für Tests, bei denen Abhängigkeiten und Neuzeichnen zählen (hooks.mjs rechnet ohne beides):
// useState, useRef, useMemo, useEffect und useSyncExternalStore behalten ihren Stand zwischen zwei Läufen.
//   const { useX } = await loadWith('datei.js', { react: REACT, … });
//   const lauf = runHook((props) => useX(props));
//   lauf.render(props); lauf.value; lauf.renders; lauf.stop();
export const REACT = `
const run = () => globalThis.__hookRun;
const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
export const useRef = (value) => run().slot(() => ({ current: value }));
export const useMemo = (fn, deps) => {
  const cell = run().slot(() => ({}));
  if (!same(cell.deps, deps)) Object.assign(cell, { deps, value: fn() });
  return cell.value;
};
export const useCallback = (fn, deps) => useMemo(() => fn, deps);
export const useEffect = (fn, deps) => {
  const cell = run().slot(() => ({}));
  if (same(cell.deps, deps)) return;
  cell.deps = deps;
  run().effects.push({ cell, fn });
};
export const useLayoutEffect = useEffect;
export const useState = (start) => {
  const now = run();
  const cell = now.slot(() => ({ value: typeof start === 'function' ? start() : start }));
  cell.set ||= (next) => {
    const value = typeof next === 'function' ? next(cell.value) : next;
    if (Object.is(value, cell.value)) return;
    cell.value = value;
    now.again();
  };
  return [cell.value, cell.set];
};
export const useSyncExternalStore = (subscribe, get) => {
  const now = run();
  const cell = now.slot(() => ({}));
  cell.get = get;
  cell.value = get();
  useEffect(() => {
    const check = () => !Object.is(cell.value, cell.get()) && now.again();
    const off = subscribe(check);
    check();
    return off;
  }, [subscribe]);
  return cell.value;
};
export const createContext = (value) => ({ value });
export const useContext = (context) => context.value;
export default {};
`;

export function runHook(hook) {
  const slots = [];
  let at = 0;
  let busy = false;
  let dirty = false;
  const run = {
    effects: [],
    renders: 0,
    value: undefined,
    slot(make) {
      if (at === slots.length) slots.push(make());
      return slots[at++];
    },
    again() {
      dirty = true;
      if (busy) return;
      busy = true;
      while (dirty) {
        dirty = false;
        at = 0;
        globalThis.__hookRun = run;
        run.renders++;
        run.value = hook(run.props);
        // Wie React: erst alles Alte aufräumen, dann alles Neue starten
        const due = run.effects.splice(0);
        for (const { cell } of due) cell.stop?.();
        for (const { cell, fn } of due) cell.stop = fn();
      }
      busy = false;
    },
    render(props) {
      run.props = props;
      run.again();
      return run.value;
    },
    stop: () => slots.forEach((cell) => cell.stop?.()),
  };
  return run;
}
