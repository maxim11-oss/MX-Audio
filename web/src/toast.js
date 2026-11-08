// Kurzer Hinweis unten über der Player-Leiste (1,5 s), ohne React: ein einzelnes Element, das neu beschriftet wird.
let element = null;
let timer = 0;

export function notice(text, ms = 1500) {
  if (!element) {
    element = document.createElement('div');
    element.className = 'notice-toast';
    element.setAttribute('role', 'status');
    element.setAttribute('aria-live', 'polite');
    document.body.append(element);
  }
  element.textContent = text;
  // Neu einblenden, auch wenn der Hinweis gerade noch steht
  element.classList.remove('show');
  void element.offsetWidth;
  element.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => element.classList.remove('show'), ms);
}
