import { topDialog } from './topDialog.js';

// Kurzer Hinweis unten über der Player-Leiste (1,5 s), ohne React: ein einzelnes Element, das neu beschriftet wird.
// Hinweise mit Knopf stehen länger, pausieren bei Maus und Fokus, und ihr Knopf ist nur zu erreichen, solange sie stehen.
let element = null;
let timer = 0;
let clearTimer = 0;
let shownMs = 1500;
// Beschriftung und Aufruf des Knopfes, solange ein Hinweis mit Knopf steht
let action = null;
// Zuletzt fokussiertes Element außerhalb des Hinweises: Dorthin kehrt der Fokus zurück, wenn der Hinweis ihn beim Ausblenden hält
let lastOutside = null;

function hide() {
  clearTimeout(timer);
  element.classList.remove('show');
  const button = element.querySelector('button');
  // Hält der Hinweis den Fokus, vorher zurückgeben, sonst fällt er auf <body>
  if (element.contains(document.activeElement)) {
    const back = lastOutside;
    if (back?.isConnected && !element.contains(back) && !back.closest('[inert]')) back.focus({ preventScroll: true });
  }
  // Unsichtbar heißt nicht fokussierbar: Der Knopf hängt sonst mit alter Beschriftung weiter am Ende der Seite
  if (button) {
    button.tabIndex = -1;
    button.inert = true;
  }
  action = null;
  // Nach dem Ausblenden leeren, damit der nächste Text im Live-Bereich wieder angesagt wird
  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    if (!element.classList.contains('show')) {
      element.textContent = '';
      element.classList.remove('has-action');
    }
  }, 400);
}

function arm(ms) {
  clearTimeout(timer);
  timer = setTimeout(hide, ms);
}

const topHost = (without) => topDialog([...document.querySelectorAll('dialog[open]')].filter((d) => d !== without && d.matches(':modal')), document.activeElement) || document.body;

// Das Fenster geht zu (Dialog.jsx), der Hinweis darin zieht um und steht seine Zeit zu Ende. Ein Menüeintrag wie „Zur
// Bibliothek hinzufügen“ meldet sich, während sein Blatt schon hinausgleitet: Der Hinweis war nach 0,2 s wieder weg.
export function rescueNotice(dialog) {
  if (element && dialog.contains(element)) topHost(dialog).append(element);
}

function show(ms) {
  // Ein offener modaler Dialog (großer Player, Blätter) liegt in der obersten Ebene über allem, was an <body>
  // hängt. Der Hinweis zieht deshalb in den obersten offenen Dialog um, sonst bliebe er dahinter unsichtbar.
  const host = topHost();
  if (element.parentNode !== host) host.append(element);
  clearTimeout(clearTimer);
  // Neu einblenden, auch wenn der Hinweis gerade noch steht
  element.classList.remove('show');
  void element.offsetWidth;
  element.classList.add('show');
  shownMs = ms;
  arm(ms);
}

function make() {
  if (!element) {
    element = document.createElement('div');
    element.className = 'notice-toast';
    element.setAttribute('role', 'status');
    element.setAttribute('aria-live', 'polite');
    // Mit Maus oder Tastaturfokus im Hinweis läuft die Zeit nicht ab
    const pause = () => clearTimeout(timer);
    const resume = () => {
      if (element.classList.contains('show') && !element.matches(':hover, :focus-within')) arm(Math.min(shownMs, 3000));
    };
    element.addEventListener('mouseenter', pause);
    element.addEventListener('mouseleave', resume);
    element.addEventListener('focusin', (e) => {
      pause();
      const from = e.relatedTarget;
      if (from instanceof Element && !element.contains(from)) lastOutside = from;
    });
    element.addEventListener('focusout', resume);
    document.body.append(element);
  }
}

export function notice(text, ms = 1500) {
  make();
  action = null;
  element.classList.remove('has-action');
  element.textContent = text;
  show(ms);
}

// Hinweis mit einem Knopf (etwa "Rückgängig"). Der Knopf ruft onAction einmal auf und blendet den Hinweis aus.
// Mit Knopf steht der Hinweis 8 s.
export function noticeAction(text, actionLabel, onAction, ms = 8000) {
  make();
  element.classList.add('has-action');
  element.textContent = '';
  const label = document.createElement('span');
  label.textContent = text;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'notice-action';
  button.textContent = actionLabel;
  if (actionLabel === 'Rückgängig') button.setAttribute('aria-keyshortcuts', 'Control+Z');
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    hide();
    onAction();
  };
  button.addEventListener('click', run);
  element.append(label, button);
  action = { label: actionLabel, run };
  show(ms);
}

// Strg+Z (useKeyboard.js): führt den Knopf eines stehenden „Rückgängig“-Hinweises aus. true, wenn es einen gab.
export function runUndo() {
  if (!action || action.label !== 'Rückgängig' || !element?.classList.contains('show')) return false;
  action.run();
  return true;
}
