// Theme components extend HTMLElement; in Node a bare class is enough to import them.
if (typeof globalThis.HTMLElement === 'undefined') {
  (globalThis as Record<string, unknown>).HTMLElement = class {};
}
