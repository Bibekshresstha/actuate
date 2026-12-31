/** Loads everything the runner needs straight from the repo (dev server and tests). */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildCatalog, type AuthoredCatalog, type RenderManifest } from '../catalog/load.js';
import { Store, type Content } from './store.js';
import { readThemeBundle } from './theme-disk.js';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const THEME_DIR = `${ROOT}theme`;

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(`${ROOT}${path}`, 'utf8')) as T;
}

/** GLB byte sizes from media/models (what the seed script uploads). */
export function modelSizes(authored: AuthoredCatalog): Record<string, number> {
  const sizes: Record<string, number> = {};
  for (const product of authored.products) {
    if (!product.model) continue;
    const path = `${ROOT}media/models/${product.model.name}.glb`;
    sizes[product.model.name] = existsSync(path) ? statSync(path).size : 0;
  }
  return sizes;
}

export function loadStoreFromDisk(): Store {
  const authored = readJson<AuthoredCatalog>('data/catalog.json');
  const content = readJson<Content>('data/content.json');
  const manifest = existsSync(`${ROOT}media/renders/manifest.json`) ? readJson<RenderManifest>('media/renders/manifest.json') : {};
  return new Store(buildCatalog(authored, '2026-12-31T00:00:00.000Z', modelSizes(authored), manifest), content);
}

export function loadThemeFromDisk() {
  return readThemeBundle(THEME_DIR);
}
