/**
 * Bundles the 3D code with esbuild:
 * - theme/assets/actuate-3d.js: the storefront scenes (ES module, minified; three.js is a
 *   third-party library, so the Theme Store's minification exception applies),
 * - .studio/studio.js: the photo studio used by scripts/make-media.ts (not shipped).
 */
import { build } from 'esbuild';

const banner = '/*! Actuate 3D scenes. Includes three.js (MIT, https://threejs.org/). */';
const theme = await build({
  entryPoints: ['src/three/theme.ts'],
  outfile: 'theme/assets/actuate-3d.js',
  bundle: true,
  format: 'esm',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  banner: { js: banner },
  metafile: true,
  logLevel: 'warning',
});
const studio = await build({
  entryPoints: ['src/three/studio.ts'],
  outfile: '.studio/studio.js',
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: false,
  metafile: true,
  logLevel: 'warning',
});
for (const [name, meta] of [['theme', theme.metafile], ['studio', studio.metafile]] as const) {
  for (const [file, out] of Object.entries(meta.outputs)) console.log(`${name}: ${file} ${(out.bytes / 1024).toFixed(1)} KB`);
}
