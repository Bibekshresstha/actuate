/**
 * Build for Vercel (and the typecheck step):
 *  1. catalog: data/catalog.json expanded into the Liquid-shaped catalog, plus content.json
 *  2. theme bundle: every text file of theme/ for the runner function
 *  3. theme assets copied to public/cdn/assets (served by the CDN, cached immutably)
 *  4. renders (media/renders/*.webp) written at every LOCAL_WIDTHS size to public/cdn/shop/files,
 *     GLBs (media/models) copied to public/cdn/shop/3d
 *  5. public/actuate-theme.zip: the installable theme
 * Flags: --data-only (steps 1–2 only).
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import sharp from 'sharp';
import { buildCatalog, type AuthoredCatalog, type RenderManifest } from '../src/catalog/load';
import { modelSizes } from '../src/runner/disk';
import { readThemeBundle } from '../src/runner/theme-disk';
import { LOCAL_WIDTHS } from '../src/shim/filters';

const root = fileURLToPath(new URL('..', import.meta.url));
const dataOnly = process.argv.includes('--data-only');
const read = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), 'utf8')) as T;
const generated = join(root, 'src/generated');
mkdirSync(generated, { recursive: true });

// 1. Catalog
const authored = read<AuthoredCatalog>('data/catalog.json');
const manifestPath = join(root, 'media/renders/manifest.json');
const manifest: RenderManifest = existsSync(manifestPath) ? read<RenderManifest>('media/renders/manifest.json') : {};
const catalog = buildCatalog(authored, statSync(join(root, 'data/catalog.json')).mtime.toISOString(), modelSizes(authored), manifest);
writeFileSync(join(generated, 'catalog.json'), JSON.stringify(catalog));
writeFileSync(join(generated, 'content.json'), readFileSync(join(root, 'data/content.json')));
const variants = catalog.products.reduce((sum, product) => sum + product.variants.length, 0);
console.log(`catalog: ${catalog.products.length} products, ${variants} variants, ${catalog.collections.length} collections`);

// 2. Theme bundle
const bundle = readThemeBundle(join(root, 'theme'));
writeFileSync(join(generated, 'theme.json'), JSON.stringify(bundle));
console.log(`theme: ${Object.keys(bundle.files).length} files, ${Object.keys(bundle.assets).length} assets`);

if (!dataOnly) {
  // 3. Theme assets for the CDN
  const assetsOut = join(root, 'public/cdn/assets');
  rmSync(assetsOut, { recursive: true, force: true });
  mkdirSync(assetsOut, { recursive: true });
  cpSync(join(root, 'theme/assets'), assetsOut, { recursive: true });

  // 4. Renders at every width (skipped when already newer than the master), GLBs
  const filesOut = join(root, 'public/cdn/shop/files');
  mkdirSync(filesOut, { recursive: true });
  let written = 0;
  for (const [name, size] of Object.entries(manifest)) {
    const master = join(root, `media/renders/${name}.webp`);
    if (!existsSync(master)) throw new Error(`manifest lists ${name} but media/renders/${name}.webp is missing`);
    const masterTime = statSync(master).mtimeMs;
    const jobs: Array<{ out: string; width: number | null }> = [{ out: join(filesOut, `${name}.webp`), width: null }];
    for (const width of LOCAL_WIDTHS) if (width < size.width) jobs.push({ out: join(filesOut, `${name}-${width}.webp`), width });
    for (const job of jobs) {
      if (existsSync(job.out) && statSync(job.out).mtimeMs >= masterTime) continue;
      if (job.width === null) cpSync(master, job.out);
      else await sharp(master).resize({ width: job.width }).webp({ quality: 80, effort: 5 }).toFile(job.out);
      written += 1;
    }
  }
  const modelsOut = join(root, 'public/cdn/shop/3d');
  mkdirSync(modelsOut, { recursive: true });
  if (existsSync(join(root, 'media/models'))) cpSync(join(root, 'media/models'), modelsOut, { recursive: true });
  console.log(`renders: ${Object.keys(manifest).length} images (${written} sized files written)`);

  // 5. Theme zip (folders at the root, as Shopify's theme upload expects)
  const files: Record<string, Uint8Array> = {};
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (!entry.startsWith('.') && !entry.endsWith('.helper.json')) files[relative(join(root, 'theme'), path).split('\\').join('/')] = readFileSync(path);
    }
  };
  walk(join(root, 'theme'));
  const zip = zipSync(files, { level: 9, mtime: new Date('2026-12-31T00:00:00Z') });
  writeFileSync(join(root, 'public/actuate-theme.zip'), zip);
  console.log(`zip: ${Object.keys(files).length} files, ${(zip.length / 1024).toFixed(0)} KB`);
}
