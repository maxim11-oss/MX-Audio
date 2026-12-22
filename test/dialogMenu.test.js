import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'rolldown/utils';
import { markOpened } from '../web/src/topDialog.js';

// JSX aus dem Produktcode ausführen. Hooks sammeln Effekte bis zum Einhängen der Refs.
function render(file, stubs) {
  const effects = [];
  const useEffect = (effect) => effects.push(effect);
  const source = readFileSync(new URL(`../web/src/${file}`, import.meta.url), 'utf8');
  const { code } = transformSync(file, source.replace(/^import .*;$/gm, '').replace(/^export (default )?/gm, ''), {
    jsx: { runtime: 'classic' },
  });
  const component = runInNewContext(`${code}\n${file.replace('.jsx', '')}`, {
    Promise,
    React: { createElement: (type, props, ...children) => ({ type, props, children }) },
    useRef: (current) => ({ current }),
    useState: (initial) => [initial, () => {}],
    useCallback: (callback) => callback,
    useEffect,
    useLayoutEffect: useEffect,
    ...stubs,
  });
  return { component, effects };
}

test('Dialog gibt den Fokus über ein entferntes Menü an dessen Knopf zurück', () => {
  const body = {};
  const document = { body };
  const more = { isConnected: true, focus: () => { document.activeElement = more; } };
  const { component: Dialog, effects } = render('Dialog.jsx', { document, markOpened, rescueNotice() {} });
  function mount(item) {
    const node = {
      contains: (child) => child === item,
      classList: { contains: () => false },
      showModal: () => { document.activeElement = item; },
      close: () => { document.activeElement = body; },
    };
    Dialog({}).props.ref.current = node;
    return { node, close: effects.shift()() };
  }

  document.activeElement = more;
  const item = { isConnected: true, closest: () => menu.node };
  const menu = mount(item);
  const next = mount({});
  menu.close();
  item.isConnected = false;
  next.close();
  assert.equal(document.activeElement, more);
});

function sheet({ onClose = () => {}, animations = [], opener, items = [] } = {}) {
  const body = {};
  const document = { body, activeElement: body };
  const window = new EventTarget();
  let gesture;
  const frames = [];
  const { component: Menu, effects } = render('Menu.jsx', {
    window, document, Dialog() {}, Icon() {},
    useNarrow: () => true,
    useState: () => [true, () => {}],
    createPortal: (element) => element,
    dragToClose: (node, options) => { gesture = options; },
    requestAnimationFrame: (callback) => frames.push(callback),
    getComputedStyle: () => ({ opacity: '0.2' }),
  });
  if (opener) {
    const event = Object.assign(new Event('pointerdown'), opener);
    Object.defineProperty(event, 'timeStamp', { value: 1000 });
    window.dispatchEvent(event);
  }
  const portal = Menu({}).type({}).children[1];
  const wrapper = portal.type({ onClose });
  const surface = wrapper.children[0].children[0];
  const list = surface.children.at(-1);
  const dialog = { style: { setProperty() {} }, getAnimations: () => animations };
  surface.props.ref.current = { closest: () => dialog };
  list.props.ref.current = {
    querySelectorAll: (selector) => items.filter((item) => !item.expands || selector.includes('button[aria-expanded]')),
    contains: (item) => items.includes(item),
  };
  effects.shift()();
  return { wrapper, list, document, gesture, frames };
}

test('Schlummern ist per Pfeil erreichbar und gibt den Fokus an seine erste Zeit weiter', () => {
  const row = { expands: true, closest: (selector) => selector === '[aria-expanded]' ? row : null };
  const items = [{}, row, {}];
  const { list, document, frames } = sheet({ items });
  for (const item of items) {
    item.getClientRects = () => [{}];
    item.focus = () => { document.activeElement = item; };
  }
  document.activeElement = items[0];
  list.props.onKeyDown({ key: 'ArrowDown', preventDefault() {}, stopPropagation() {} });
  assert.equal(document.activeElement, row);

  list.props.onClick({ target: row });
  const firstTime = { getClientRects: row.getClientRects, focus: () => { document.activeElement = firstTime; } };
  items.splice(1, 1, firstTime);
  document.activeElement = document.body;
  frames.shift()();
  assert.equal(document.activeElement, firstTime);
});

test('Wischen wartet nach dem Herausgleiten auf die Abdunkelung', async () => {
  const fade = Promise.withResolvers();
  let closed = false;
  const { gesture } = sheet({
    animations: [{ animationName: 'sheet-fade-out', finished: fade.promise }],
    onClose: () => { closed = true; },
  });
  gesture.onLeave();
  gesture.onClose();
  await Promise.resolve();
  assert.equal(closed, false);

  fade.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(closed, true);
});

test('Sheet fängt den zweiten Tipp ab und lässt den nächsten eigenständigen Tipp durch', () => {
  const opener = { clientX: 100, clientY: 200, pointerType: 'touch' };
  const { wrapper } = sheet({ opener });
  const pointer = { ...opener, timeStamp: 1100 };
  let stopped = 0;
  const click = { detail: 1, stopPropagation: () => { stopped += 1; } };
  wrapper.props.onPointerDownCapture?.(pointer);
  wrapper.props.onClickCapture?.(click);
  assert.equal(stopped, 1);
  wrapper.props.onClickCapture?.({ ...click, detail: 0 });
  assert.equal(stopped, 1);
  wrapper.props.onPointerDownCapture?.({ ...pointer, timeStamp: pointer.timeStamp + 400 });
  wrapper.props.onClickCapture?.(click);
  assert.equal(stopped, 1);
});
