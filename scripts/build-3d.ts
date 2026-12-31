/**
 * Bundles the 3D code with esbuild:
 * - theme/assets/actuate-3d.js: our storefront scenes, readable (not minified). The Theme Store
 *   allows minified files only for third-party libraries, so three.js ships on its own.
 * - theme/assets/three.min.js: the parts of three.js (and its addons) the scenes use, minified.
 *   The layout's import map names it `@theme/three`, and the scenes import it by that name.
 * - .studio/studio.js: the photo studio used by scripts/make-media.ts (not shipped).
 */
import { build, type Plugin } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const VENDOR = '@theme/three';
const threeVersion = (JSON.parse(readFileSync(`${root}node_modules/three/package.json`, 'utf8')) as { version: string }).version;

/* 1. Our scenes, with every `three` and `three/addons/...` import pointed at the vendor file. */
const addons = new Set<string>();
const external: Plugin = {
  name: 'three-external',
  setup(context) {
    context.onResolve({ filter: /^three(\/.*)?$/ }, (args) => {
      if (args.path !== 'three') addons.add(args.path);
      return { path: VENDOR, external: true };
    });
  },
};
const scenes = await build({
  entryPoints: ['src/three/theme.ts'],
  outfile: 'theme/assets/actuate-3d.js',
  bundle: true,
  format: 'esm',
  target: 'es2020',
  minify: false,
  legalComments: 'inline',
  banner: { js: `/* Actuate 3D scenes: the procedural boards, keycaps and switches. three.js comes from ${VENDOR} (three.min.js). */` },
  plugins: [external],
  metafile: true,
  logLevel: 'warning',
});

/* 2. Which three.js names the scenes use: named imports plus namespace members (THREE.Mesh). */
const code = readFileSync(`${root}theme/assets/actuate-3d.js`, 'utf8');
const used = new Set<string>();
const vendorImports = [...code.matchAll(/import\s*(\*\s*as\s*(\w+)|\{([^}]*)\})\s*from\s*"@theme\/three"/g)];
const namespaces = vendorImports.flatMap((match) => (match[2] ? [match[2]] : []));
for (const match of vendorImports) {
  for (const part of (match[3] ?? '').split(',')) {
    const name = part.trim().split(/\s+as\s+/)[0];
    if (name) used.add(name);
  }
}
for (const namespace of namespaces) {
  for (const match of code.matchAll(new RegExp(`\\b${namespace}\\.([A-Za-z_$][\\w$]*)`, 'g'))) used.add(match[1]);
}

/* 3. Map each name to the module that exports it, and build the vendor file from exactly those. */
const modules = new Map<string, Record<string, unknown>>([['three', await import('three')]]);
for (const addon of addons) modules.set(addon, (await import(addon)) as Record<string, unknown>);
const bySource = new Map<string, string[]>();
for (const name of [...used].sort()) {
  const source = [...modules].find(([, exports]) => name in exports)?.[0];
  if (!source) throw new Error(`build-3d: "${name}" is used by the scenes but no three.js module exports it`);
  bySource.set(source, [...(bySource.get(source) ?? []), name]);
}
const entry = [...bySource].map(([source, names]) => `export { ${names.join(', ')} } from '${source}';`).join('\n');
const vendor = await build({
  stdin: { contents: entry, resolveDir: root, loader: 'js', sourcefile: 'three-vendor.js' },
  outfile: 'theme/assets/three.min.js',
  bundle: true,
  format: 'esm',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  banner: {
    js: `/*! @license three.js r${threeVersion.split('.')[1]} (${threeVersion}), MIT License, Copyright © 2010-2026 three.js authors, https://threejs.org/. Only the parts Actuate uses. */`,
  },
  metafile: true,
  logLevel: 'warning',
});

/* 4. Check the pair links: bundle the scenes against the vendor file and fail on any missing export. */
const check = await build({
  entryPoints: ['theme/assets/actuate-3d.js'],
  bundle: true,
  format: 'esm',
  write: false,
  alias: { [VENDOR]: `${root}theme/assets/three.min.js` },
  logLevel: 'silent',
});
if (check.errors.length || check.warnings.length) {
  for (const message of [...check.errors, ...check.warnings]) console.error(message.text);
  throw new Error('build-3d: the scenes and three.min.js do not link');
}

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
for (const [name, meta] of [['scenes', scenes.metafile], ['three', vendor.metafile], ['studio', studio.metafile]] as const) {
  for (const [file, out] of Object.entries(meta.outputs)) console.log(`${name}: ${file} ${(out.bytes / 1024).toFixed(1)} KB`);
}
console.log(`three: ${used.size} names from ${bySource.size} modules`);
