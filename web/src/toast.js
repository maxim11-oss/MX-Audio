// Kurzer Hinweis unten über der Player-Leiste (1,5 s), ohne React: ein einzelnes Element, das neu beschriftet wird.
let element = null;
let timer = 0;

function show(ms) {
  // Ein offener modaler Dialog (großer Player, Blätter) liegt in der obersten Ebene über allem, was an <body>
  // hängt. Der Hinweis zieht deshalb in den obersten offenen Dialog um, sonst bliebe er dahinter unsichtbar.
  const host = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).pop() || document.body;
  if (element.parentNode !== host) host.append(element);
  // Neu einblenden, auch wenn der Hinweis gerade noch steht
  element.classList.remove('show');
  void element.offsetWidth;
  element.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => element.classList.remove('show'), ms);
}

function make() {
  if (!element) {
    element = document.createElement('div');
    element.className = 'notice-toast';
    element.setAttribute('role', 'status');
    element.setAttribute('aria-live', 'polite');
    document.body.append(element);
  }
}

export function notice(text, ms = 1500) {
  make();
  element.classList.remove('has-action');
  element.textContent = text;
  show(ms);
}

// Hinweis mit einem Knopf (etwa "Rückgängig"). Der Knopf ruft onAction einmal auf und blendet den Hinweis aus.
export function noticeAction(text, actionLabel, onAction, ms = 4000) {
  make();
  element.classList.add('has-action');
  element.textContent = '';
  const label = document.createElement('span');
  label.textContent = text;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'notice-action';
  button.textContent = actionLabel;
  button.addEventListener(
    'click',
    () => {
      clearTimeout(timer);
      element.classList.remove('show');
      onAction();
    },
    { once: true }
  );
  element.append(label, button);
  show(ms);
}
