// Bewegung in JS (Web Animations, Wischen): dieselben Zeiten und Kurven wie die CSS-Tokens in styles.css (--m-…)
export const MS = { fast: 120, base: 200, slow: 300, slower: 450 };
export const EASE = {
  out: 'cubic-bezier(0.2, 0, 0, 1)',
  in: 'cubic-bezier(0.3, 0, 1, 1)',
  emph: 'cubic-bezier(0.16, 1, 0.3, 1)',
  // Rückweg eines Elements an seinen Platz (z. B. großes Cover zurück in den Kopf): weich los und weich an
  inOut: 'cubic-bezier(0.4, 0, 0.2, 1)',
};
