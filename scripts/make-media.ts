/**
 * Renders every product photo from our own procedural models and exports the product GLBs.
 * Runs the studio bundle (.studio/studio.js, from scripts/build-3d.ts) in headless Chromium.
 *
 *   npx tsx scripts/make-media.ts [--only name,name] [--force] [--no-glb]
 *
 * Output: media/renders/<name>.webp (+ manifest.json with sizes and alt text) and
 * media/models/<name>.glb (each must stay under 1.5 MB).
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { chromium } from 'playwright';
import type { Shot, Spec } from '../src/three/studio.js';
import { layoutId } from '../src/three/layouts.js';
import { slug, switchKind } from '../src/three/palette.js';

type AuthoredImage = { name: string; alt: string };
type Product = { handle: string; images: AuthoredImage[]; metafields?: { keeb?: Record<string, { value: unknown }> }; model?: { name: string } };
const root = new URL('..', import.meta.url).pathname;
const catalog = JSON.parse(readFileSync(join(root, 'data/catalog.json'), 'utf8')) as { products: Product[] };
const args = process.argv.slice(2);
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null;
const force = args.includes('--force');
const MAX_GLB = 1.5 * 1024 * 1024;
const SUPERSAMPLE = 1.5;

const shots = new Map<string, Shot>();
const models = new Map<string, Spec>();
const W = 1600;
const H = 1200;
for (const product of catalog.products) {
  const keeb = Object.fromEntries(Object.entries(product.metafields?.keeb ?? {}).map(([k, v]) => [k, v.value])) as Record<string, unknown>;
  for (const img of product.images) {
    const name = img.name;
    if (keeb.layout) {
      const layout = layoutId(String(keeb.layout));
      const plate = slug(String(keeb.plate ?? 'polycarbonate'));
      const base = { kind: 'board' as const, layout, plate };
      if (name.endsWith('-top')) shots.set(name, { spec: base, view: 'top', width: W, height: 800, shadow: 0.4 });
      else if (name.endsWith('-exploded')) shots.set(name, { spec: { ...base, explode: 1, stem: 'tactile' }, view: 'exploded', width: W, height: H, shadow: 0.42 });
      else {
        const rest = name.slice(product.handle.length + 1);
        const finish = ['warm-grey', 'bone', 'graphite'].find((f) => rest.startsWith(`${f}-`))!;
        const keycaps = rest.slice(finish.length + 1);
        shots.set(name, { spec: { ...base, finish, keycaps }, view: 'product', width: W, height: H });
      }
    } else if (name.startsWith('keycaps-')) shots.set(name, { spec: { kind: 'keycaps', set: name.slice(8) }, view: 'product', width: W, height: H, shadow: 0.42 });
    else if (name.startsWith('switch-tester')) shots.set(name, { spec: { kind: 'tester' }, view: 'close', width: W, height: H });
    else if (name.startsWith('switch-')) shots.set(name, { spec: { kind: 'switch', type: switchKind(String(keeb.switch_type ?? name.split('-').pop())) }, view: 'close', width: W, height: H });
    else if (name.startsWith('deskmat-')) shots.set(name, { spec: { kind: 'deskmat', color: name.endsWith('graphite') ? 'graphite' : 'warm-grey' }, view: 'product', width: W, height: H, shadow: 0.28 });
    else if (name.startsWith('cable-')) shots.set(name, { spec: { kind: 'cable', color: name.endsWith('bone') ? 'bone' : 'signal-orange' }, view: { dir: [0.15, 1.5, 1], fov: 24, margin: 0.08 }, width: W, height: H });
    else if (name === 'puller-pair') shots.set(name, { spec: { kind: 'pullers' }, view: { dir: [0.3, 1.3, 1], fov: 24, margin: 0.1 }, width: W, height: H });
    else if (name === 'stabilizer-set') shots.set(name, { spec: { kind: 'stabilizers' }, view: 'close', width: W, height: H });
    else throw new Error(`no shot for ${name}`);
  }
  if (product.model) {
    const keebLayout = keeb.layout ? layoutId(String(keeb.layout)) : null;
    models.set(
      product.model.name,
      keebLayout
        ? { kind: 'board', layout: keebLayout, plate: slug(String(keeb.plate ?? 'polycarbonate')) }
        : { kind: 'switch', type: switchKind(product.model.name.split('-').pop()), single: true },
    );
  }
}

const alt = new Map(catalog.products.flatMap((p) => p.images.map((i) => [i.name, i.alt] as const)));
const studioJs = join(root, '.studio/studio.js');
if (!existsSync(studioJs)) throw new Error('run scripts/build-3d.ts first');
const studioTime = statSync(studioJs).mtimeMs;
const fontDir = join(root, 'public/fonts');
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Archivo;src:url(/fonts/archivo-latin-wght.woff2) format("woff2");font-weight:100 900}
@font-face{font-family:"Azeret Mono";src:url(/fonts/azeret-mono-latin-wght.woff2) format("woff2");font-weight:100 900}
html,body{margin:0;background:transparent}canvas{display:block}</style></head>
<body><script src="/studio.js"></script></body></html>`;
const server = createServer((req, res) => {
  const url = req.url ?? '/';
  if (url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(html);
  if (url === '/studio.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(studioJs));
  if (url.startsWith('/fonts/')) return res.writeHead(200, { 'content-type': 'font/woff2' }).end(readFileSync(join(fontDir, url.slice(7))));
  res.writeHead(404).end();
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as { port: number }).port;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => 'studio' in window);
await page.evaluate(() => (window as unknown as { studio: { ready: Promise<boolean> } }).studio.ready);

const renders = join(root, 'media/renders');
const modelsDir = join(root, 'media/models');
mkdirSync(renders, { recursive: true });
mkdirSync(modelsDir, { recursive: true });
const manifestPath = join(renders, 'manifest.json');
const manifest: Record<string, { width: number; height: number; alt?: string }> = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
let made = 0;
for (const [name, shot] of shots) {
  const out = join(renders, `${name}.webp`);
  manifest[name] = { width: shot.width, height: shot.height, alt: alt.get(name) };
  if (only && !only.has(name)) continue;
  if (!force && existsSync(out) && statSync(out).mtimeMs > studioTime) continue;
  const big = { ...shot, width: Math.round(shot.width * SUPERSAMPLE), height: Math.round(shot.height * SUPERSAMPLE) };
  const started = Date.now();
  const dataUrl = await page.evaluate((s) => (window as unknown as { studio: { render(s: Shot): Promise<string> } }).studio.render(s), big);
  const png = Buffer.from(dataUrl.split(',')[1], 'base64');
  await sharp(png).resize(shot.width, shot.height, { kernel: 'lanczos3' }).webp({ quality: 84, effort: 5, alphaQuality: 90 }).toFile(out);
  made++;
  console.log(`render ${name} ${shot.width}x${shot.height} ${(statSync(out).size / 1024).toFixed(0)} KB ${Date.now() - started} ms`);
}
writeFileSync(manifestPath, `${JSON.stringify(Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b))), null, 2)}\n`);

if (!args.includes('--no-glb')) {
  for (const [name, spec] of models) {
    if (only && !only.has(name)) continue;
    const out = join(modelsDir, `${name}.glb`);
    if (!force && existsSync(out) && statSync(out).mtimeMs > studioTime) continue;
    const b64 = await page.evaluate((s) => (window as unknown as { studio: { exportGLB(s: Spec): Promise<string> } }).studio.exportGLB(s), spec);
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length > MAX_GLB) throw new Error(`${name}.glb is ${(bytes.length / 1048576).toFixed(2)} MB, over the 1.5 MB cap`);
    writeFileSync(out, bytes);
    console.log(`model ${name} ${(bytes.length / 1024).toFixed(0)} KB`);
  }
}
await browser.close();
server.close();
console.log(`${made} renders written, manifest has ${Object.keys(manifest).length} entries`);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
