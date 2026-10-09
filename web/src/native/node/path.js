// Ersatz für node:path auf dem Handy
export const join = (...parts) => parts.filter(Boolean).join('/').replace(/\/{2,}/g, '/');
export const resolve = join;
export const dirname = (file) => file.replace(/\/[^/]*$/, '') || '/';

export default { join, resolve, dirname };
