import { loadStoreFromDisk, loadThemeFromDisk } from '../src/runner/disk';
import { Runner } from '../src/runner/runner';

export const BASE = 'https://actuate.test';
export const store = loadStoreFromDisk();
export const runner = new Runner({ bundle: loadThemeFromDisk(), store, site: BASE });

export function get(path: string, cookie?: string) {
  return runner.handle(new Request(`${BASE}${path}`, { headers: cookie ? { cookie } : {} }));
}

export function postJson(path: string, body: unknown, cookie?: string) {
  return runner.handle(
    new Request(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    }),
  );
}

/** The `cart=...` pair from a response's Set-Cookie header. */
export function cookieOf(response: Response): string {
  return (response.headers.get('set-cookie') ?? '').split(';')[0];
}

export const sampleVariant = (handle: string) => store.product(handle)!.variants[0].id;

/** The variant of a product with exactly these option values, in option order. */
export function variantOf(handle: string, ...values: string[]) {
  const variant = store.product(handle)!.variants.find((candidate) => values.every((value, i) => candidate.options[i] === value));
  if (!variant) throw new Error(`${handle} has no variant ${values.join(' / ')}`);
  return variant;
}
