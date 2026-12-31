// Kleines React für Tests ohne Browser: zeichnet Komponenten mit echtem Zustand und zählt, wer wie oft gezeichnet wird.
// Nur eine Komponente, deren Zustand sich ändert, zeichnet sich neu, dazu alles unter ihr (wie React ohne memo).
// Benutzung mit hooks.mjs: loadWith('pages/X.jsx', { ...MINI, 'api.js': '…' }), dann mount(<Element>).
const HOOKS = ['useState', 'useRef', 'useMemo', 'useCallback', 'useEffect', 'useLayoutEffect', 'useSyncExternalStore', 'useReducer', 'lazy'];
const JSX = `
export const Fragment = 'fragment';
export const jsx = (type, props, key) => ({ type, props, key });
export const jsxs = jsx;
export const jsxDEV = jsx;
`;
export const MINI = {
  react: `${HOOKS.map((name) => `export const ${name} = (...args) => globalThis.__mini.${name}(...args);`).join('\n')}\nexport const Suspense = 'suspense';\nexport default {};`,
  'react/jsx-runtime': JSX,
  'react/jsx-dev-runtime': JSX,
};

const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

export function createMini() {
  let current = null;
  let at = 0;
  let layout = [];
  let passive = [];
  const dirty = new Set();
  const renders = {};
  const slot = (init) => (current.hooks[at] ||= init()) && current.hooks[at++];
  const effect = (queue) => (fn, deps) => {
    const hook = slot(() => ({}));
    if (same(hook.deps, deps)) return;
    hook.deps = deps;
    queue().push(() => {
      hook.clean?.();
      hook.clean = fn();
    });
  };
  const useReducer = (reduce, first) => {
    const me = current;
    const hook = slot(() => ({ value: first }));
    hook.set ||= (action) => {
      const next = reduce(hook.value, action);
      if (Object.is(next, hook.value)) return;
      hook.value = next;
      dirty.add(me);
    };
    return [hook.value, hook.set];
  };
  const useMemo = (make, deps) => {
    const hook = slot(() => ({}));
    if (!same(hook.deps, deps)) Object.assign(hook, { deps, value: make() });
    return hook.value;
  };
  globalThis.__mini = {
    useReducer,
    useMemo,
    useState: (first) => {
      const fresh = !current.hooks[at];
      return useReducer((old, next) => (typeof next === 'function' ? next(old) : next), fresh && typeof first === 'function' ? first() : first);
    },
    useRef: (value) => slot(() => ({ current: value })),
    useCallback: (fn, deps) => useMemo(() => fn, deps),
    useEffect: effect(() => passive),
    useLayoutEffect: effect(() => layout),
    useSyncExternalStore: (subscribe, get) => {
      const me = current;
      const hook = slot(() => ({}));
      hook.clean ||= subscribe(() => !Object.is(get(), hook.value) && dirty.add(me));
      return (hook.value = get());
    },
    lazy: () => 'lazy',
  };

  const drop = (inst) => {
    inst.gone = true;
    inst.kids.forEach(drop);
    inst.hooks.forEach((hook) => hook.clean?.());
  };
  const paint = (inst) => {
    dirty.delete(inst);
    let children = inst.props.children;
    if (typeof inst.type === 'function') {
      renders[inst.type.name] = (renders[inst.type.name] || 0) + 1;
      [current, at] = [inst, 0];
      children = inst.type(inst.props);
      current = null;
    }
    const before = inst.kids;
    inst.kids = new Map();
    const place = (child, key) => {
      if (Array.isArray(child)) return child.forEach((one, i) => place(one, `${key}.${one?.key ?? i}`));
      if (child === null || child === undefined || typeof child === 'boolean') return undefined;
      const el = typeof child === 'object' ? child : { type: 'text', props: { text: String(child) } };
      const id = `${key}:${el.key ?? ''}`;
      const old = before.get(id);
      const kid = old?.type === el.type ? old : { type: el.type, hooks: [], kids: new Map(), node: null };
      if (kid === old) before.delete(id);
      kid.props = el.props;
      inst.kids.set(id, kid);
      return paint(kid);
    };
    place(children, '');
    before.forEach(drop);
    if (inst.props.ref) inst.props.ref.current = inst.node ||= domNode(inst);
  };
  const settle = () => {
    for (let round = 0; round < 50; round++) {
      const jobs = [...layout, ...passive];
      [layout, passive] = [[], []];
      jobs.forEach((job) => job());
      if (!jobs.length && !dirty.size) return;
      for (const inst of [...dirty]) if (dirty.has(inst) && !inst.gone) paint(inst);
      dirty.clear();
    }
    throw new Error('Das Zeichnen kommt nicht zur Ruhe');
  };
  // Nur was die Komponenten an einem Element anfassen
  const domNode = (inst) => ({
    inst,
    style: {},
    scrollHeight: 20,
    scrollTop: 0,
    clientHeight: 20,
    focus() {
      globalThis.document.activeElement = this;
    },
  });
  return {
    renders,
    settle,
    mount(type, props) {
      const root = { type, props, hooks: [], kids: new Map(), node: null };
      paint(root);
      settle();
      const all = (inst = root) => [inst, ...[...inst.kids.values()].flatMap((kid) => all(kid))];
      return {
        find: (test) => all().find(test),
        text: (inst = root) => all(inst).filter((one) => one.type === 'text').map((one) => one.props.text).join(''),
        unmount: () => drop(root),
      };
    },
  };
}
