/**
 * Seeds a real Shopify store with the demo brand "Tilde Works", so the Actuate theme renders there
 * the way the Vercel demo does. It reads the same data as the runner: data/catalog.json (expanded by
 * src/catalog/load.ts), data/content.json, the renders in media/renders and the GLBs in media/models.
 *
 * Re-runnable: everything is matched by handle (or exact filename) and updated, never duplicated.
 * Nothing is deleted except what productSet replaces inside a product (its variants, media list,
 * metafields and collection membership are set to the demo's).
 *
 *   npm run seed:store -- --store <shop>.myshopify.com [--only products,menus] [--api-version 2026-01]
 *
 * Steps, in order: definitions, files, collections, products, pairs, order, publish, pages, blog, menus.
 * It calls `shopify store execute`, so it needs `shopify store auth --store <shop> --scopes
 * write_products,write_files,write_publications,write_inventory,write_online_store_navigation,write_content`
 * first. The CLI keeps the token; this script never sees it.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildCatalog, type AuthoredCatalog, type RenderManifest } from '../src/catalog/load.ts';
import type { CatalogProduct, MetafieldValue } from '../src/catalog/types.ts';
import { modelSizes } from '../src/runner/disk.ts';
import { Store, type Content, type MenuLink } from '../src/runner/store.ts';

const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const readJson = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), 'utf8')) as T;

const STEPS = ['definitions', 'files', 'collections', 'products', 'pairs', 'order', 'publish', 'pages', 'blog', 'menus'] as const;
type Step = (typeof STEPS)[number];
const NAMESPACE = 'keeb';

function parseArgs(argv: string[]) {
  const value = (name: string) => {
    const index = argv.findIndex((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
    if (index === -1) return undefined;
    const arg = argv[index];
    return arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[index + 1];
  };
  const store = value('store');
  if (!store || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(store)) {
    console.error('Usage: npm run seed:store -- --store <shop>.myshopify.com [--only step,step] [--api-version 2026-01]');
    console.error(`Steps: ${STEPS.join(', ')}`);
    process.exit(2);
  }
  const only = value('only')?.split(',').map((step) => step.trim()) ?? [...STEPS];
  const unknown = only.filter((step) => !(STEPS as readonly string[]).includes(step));
  if (unknown.length) {
    console.error(`Unknown step(s): ${unknown.join(', ')}. Steps: ${STEPS.join(', ')}`);
    process.exit(2);
  }
  return { store, version: value('api-version') ?? '2026-01', only: new Set(only as Step[]) };
}

const args = parseArgs(process.argv.slice(2));
const work = mkdtempSync(join(tmpdir(), 'actuate-seed-'));
let calls = 0;

/** One Admin GraphQL operation through the Shopify CLI. Retries when Shopify throttles. */
async function gql<T = Record<string, unknown>>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const id = ++calls;
  const queryFile = join(work, `${id}.graphql`);
  const variableFile = join(work, `${id}.vars.json`);
  const outputFile = join(work, `${id}.out.json`);
  writeFileSync(queryFile, query);
  writeFileSync(variableFile, JSON.stringify(variables));
  const cli = ['store', 'execute', '--store', args.store, '--version', args.version, '--json', '--no-color'];
  cli.push('--query-file', queryFile, '--variable-file', variableFile, '--output-file', outputFile);
  if (/^\s*mutation\b/.test(query)) cli.push('--allow-mutations');
  for (let attempt = 1; ; attempt++) {
    try {
      await run('shopify', cli, { maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1' } });
      return JSON.parse(readFileSync(outputFile, 'utf8')) as T;
    } catch (error) {
      const stderr = String((error as { stderr?: string }).stderr ?? error);
      const message = stderr
        .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g'), '')
        .split('\n')
        .map((line) => line.replace(/^[\s│╭╰─]+|[\s│╮╯─]+$/g, ''))
        .filter((line) => line && !/^(Loading stored store auth|Executing GraphQL operation)/.test(line))
        .join('\n');
      if (attempt < 6 && /throttl|429|timed? ?out|ECONNRESET|503|502/i.test(message)) {
        await sleep(2000 * attempt);
        continue;
      }
      throw new Error(`GraphQL operation ${id} failed:\n${message}`, { cause: error });
    }
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type UserError = { field?: string[] | null; message: string; code?: string };
function check(label: string, payload: { userErrors?: UserError[] } | null | undefined) {
  const errors = payload?.userErrors ?? [];
  if (errors.length) throw new Error(`${label}: ${errors.map((e) => `${(e.field ?? []).join('.')} ${e.message}`.trim()).join('; ')}`);
}

const chunk = <T>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, index * size + size));

const log = (message: string) => console.log(message);

// ---------------------------------------------------------------------------------------------
// Source data, built exactly as the demo runner builds it
// ---------------------------------------------------------------------------------------------
const authored = readJson<AuthoredCatalog>('data/catalog.json');
const manifest = readJson<RenderManifest>('media/renders/manifest.json');
const catalog = buildCatalog(authored, new Date().toISOString(), modelSizes(authored), manifest);
const content = readJson<Content>('data/content.json');
/**
 * The demo's collections plus its /collections/all, which the runner builds as "All products" (every
 * product, in catalog order). On Shopify a collection with the handle "all" replaces the built-in
 * one, so the seed creates it like any other.
 */
const collections = [...catalog.collections, new Store(catalog, content).collection('all')!];
const collectionsOf = (product: CatalogProduct) =>
  collections.filter((collection) => collection.products.includes(product.handle)).map((collection) => collection.handle);
/** "/cdn/shop/files/datum-65-top.webp" → "datum-65-top". */
const renderName = (src: string) => src.split('/').pop()!.replace(/\.webp$/, '');

/** Human names for the keeb.* definitions. Types come from the data (README "Install on a store"). */
const DEFINITION_NAMES: Record<string, { name: string; description: string }> = {
  layout: { name: 'Layout', description: '65%, 75% or TKL. Used by the layout filter and the 3D model.' },
  key_count: { name: 'Key count', description: 'Number of keys on the board.' },
  mount: { name: 'Mount', description: 'How the plate sits in the case, for example Gasket.' },
  weight_g: { name: 'Weight (g)', description: 'Built weight in grams.' },
  connectivity: { name: 'Connectivity', description: 'Wired and wireless connections.' },
  case_material: { name: 'Case material', description: 'Case metal and finish.' },
  plate: { name: 'Plate', description: 'Plate material. Sets the plate colour in the 3D model.' },
  hot_swap: { name: 'Hot-swap', description: 'Whether switches can be changed without soldering.' },
  typing_angle: { name: 'Typing angle (°)', description: 'Case angle in degrees.' },
  model_code: { name: '3D model code', description: 'Which procedural model the theme draws for this board.' },
  pairs_with: { name: 'Pairs with', description: 'Products to suggest with this one.' },
  profile: { name: 'Keycap profile', description: 'Keycap profile, for example Cherry.' },
  material: { name: 'Material', description: 'Keycap or desk mat material.' },
  legends: { name: 'Legends', description: 'How the legends are made.' },
  set_code: { name: 'Keycap set code', description: 'Which keycap colours the 3D model uses.' },
  fits: { name: 'Fits', description: 'Layouts the set covers.' },
  switch_type: { name: 'Switch type', description: 'Linear, Tactile or Clicky. Used by the switch filter and the type test.' },
  travel_mm: { name: 'Total travel (mm)', description: 'Full key travel in millimetres.' },
  actuation_mm: { name: 'Actuation point (mm)', description: 'Where the switch registers, in millimetres.' },
  actuation_force_g: { name: 'Actuation force (g)', description: 'Force at the actuation point, in grams.' },
  bottom_out_g: { name: 'Bottom-out force (g)', description: 'Force at full travel, in grams.' },
  bump_mm: { name: 'Bump position (mm)', description: 'Where the tactile bump peaks; 0 for linear switches.' },
  sound_profile: { name: 'Sound profile', description: 'How the switch sounds, in a few words.' },
  pins: { name: 'Pins', description: 'Pin count and mounting.' },
  spring: { name: 'Spring', description: 'Spring type.' },
};

function definitionTypes(): Map<string, string> {
  const types = new Map<string, string>();
  for (const product of catalog.products) {
    for (const [key, field] of Object.entries(product.metafields[NAMESPACE] ?? {})) {
      const known = types.get(key);
      if (known && known !== field.type) throw new Error(`${NAMESPACE}.${key} has two types in the data: ${known} and ${field.type}`);
      types.set(key, field.type);
    }
  }
  return types;
}

function metafieldValue(field: MetafieldValue, ids: Map<string, string>): string | null {
  if (field.type === 'list.product_reference') {
    const handles = field.value as string[];
    const resolved = handles.map((handle) => ids.get(handle));
    return resolved.every(Boolean) ? JSON.stringify(resolved) : null;
  }
  if (field.type.startsWith('list.') || field.type === 'json') return JSON.stringify(field.value);
  return String(field.value);
}

/** shopify://shop_images/<name> references in the theme's JSON templates and section groups. */
function shopImages(): string[] {
  const names = new Set<string>();
  for (const dir of ['theme/templates', 'theme/sections', 'theme/config']) {
    for (const file of readdirSync(join(root, dir)).filter((entry) => entry.endsWith('.json'))) {
      for (const match of readFileSync(join(root, dir, file), 'utf8').matchAll(/shopify:\/\/shop_images\/([^"\s]+)/g)) names.add(match[1]);
    }
  }
  return [...names].sort();
}

/** Every file the store needs, by stored filename: renders (.webp) and models (.glb). */
function wantedFiles(): Map<string, { path: string; alt: string; kind: 'IMAGE' | 'MODEL_3D' }> {
  const files = new Map<string, { path: string; alt: string; kind: 'IMAGE' | 'MODEL_3D' }>();
  const image = (name: string, alt?: string) => {
    const path = join(root, 'media/renders', `${name}.webp`);
    if (!existsSync(path)) throw new Error(`render ${name}.webp is missing; run npm run assets:3d`);
    if (!files.has(`${name}.webp`)) files.set(`${name}.webp`, { path, alt: alt ?? manifest[name]?.alt ?? '', kind: 'IMAGE' });
  };
  for (const product of catalog.products) {
    for (const entry of product.images) image(renderName(entry.src), entry.alt);
    for (const model of product.models) {
      const name = renderName(model.src.replace(/\.glb$/, '.webp'));
      const path = join(root, 'media/models', `${name}.glb`);
      if (!existsSync(path)) throw new Error(`model ${name}.glb is missing; run npm run assets:3d`);
      files.set(`${name}.glb`, { path, alt: model.alt, kind: 'MODEL_3D' });
    }
  }
  for (const collection of catalog.collections) if (collection.image) image(renderName(collection.image.src), collection.image.alt);
  for (const blog of Object.values(content.blogs)) for (const article of blog.articles) if (article.image) image(article.image);
  for (const name of shopImages()) image(name.replace(/\.webp$/, ''));
  return files;
}

// ---------------------------------------------------------------------------------------------
// Store state
// ---------------------------------------------------------------------------------------------
type StoreFile = { id: string; name: string; status: string; url: string | null };
const basename = (url: string) => new URL(url).pathname.split('/').pop() ?? '';

/** Every image and 3D model in the store's Files, by stored filename. */
async function storeFiles(): Promise<Map<string, StoreFile>> {
  type Node = { id: string; fileStatus: string; image?: { url: string } | null; filename?: string; originalSource?: { url: string } | null };
  const found = new Map<string, StoreFile>();
  let after: string | null = null;
  do {
    const data: { files: { nodes: Node[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await gql(
      `query($after: String) { files(first: 250, after: $after) { nodes { id fileStatus
        ... on MediaImage { image { url } }
        ... on Model3d { filename originalSource { url } } }
        pageInfo { hasNextPage endCursor } } }`,
      { after },
    );
    for (const node of data.files.nodes) {
      const url = node.image?.url ?? node.originalSource?.url ?? null;
      const name = node.filename ?? (url ? basename(url) : '');
      if (name && !found.has(name)) found.set(name, { id: node.id, name, status: node.fileStatus, url });
    }
    after = data.files.pageInfo.hasNextPage ? data.files.pageInfo.endCursor : null;
  } while (after);
  return found;
}

type StoreProduct = {
  id: string;
  handle: string;
  variants: { nodes: Array<{ id: string; selectedOptions: Array<{ name: string; value: string }> }> };
};
const PRODUCT_FIELDS = `id handle variants(first: 100) { nodes { id selectedOptions { name value } } }`;

async function storeProducts(): Promise<Map<string, StoreProduct>> {
  const found = new Map<string, StoreProduct>();
  let after: string | null = null;
  do {
    const data: { products: { nodes: StoreProduct[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await gql(
      `query($after: String) { products(first: 100, after: $after) { nodes { ${PRODUCT_FIELDS} } pageInfo { hasNextPage endCursor } } }`,
      { after },
    );
    for (const node of data.products.nodes) found.set(node.handle, node);
    after = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null;
  } while (after);
  return found;
}

type StoreCollection = { id: string; handle: string; title: string; sortOrder: string; image: { url: string } | null };
async function storeCollections(): Promise<Map<string, StoreCollection>> {
  const data = await gql<{ collections: { nodes: StoreCollection[] } }>(
    `{ collections(first: 250) { nodes { id handle title sortOrder image { url } } } }`,
  );
  return new Map(data.collections.nodes.map((node) => [node.handle, node]));
}

async function onlineStorePublication(): Promise<string> {
  // Publication.name is deprecated but still the plain channel name; the catalog title ends "for Online Store".
  const data = await gql<{ publications: { nodes: Array<{ id: string; name: string | null; catalog: { title: string } | null }> } }>(
    `{ publications(first: 25) { nodes { id name catalog { title } } } }`,
  );
  const publication = data.publications.nodes.find(
    (node) => node.name === 'Online Store' || /\bfor Online Store$/.test(node.catalog?.title ?? ''),
  );
  if (!publication) throw new Error('No "Online Store" publication on this store.');
  return publication.id;
}

/** The files step's result, for the steps that point at files. Fails if a file is not there yet. */
async function readyFiles(): Promise<Map<string, StoreFile>> {
  const found = await storeFiles();
  const missing = [...wantedFiles().keys()].filter((name) => found.get(name)?.status !== 'READY');
  if (missing.length) throw new Error(`files not ready on the store: ${missing.join(', ')}; run --only files first`);
  return found;
}

// ---------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------
async function seedDefinitions() {
  const wanted = definitionTypes();
  const data = await gql<{ metafieldDefinitions: { nodes: Array<{ id: string; key: string; name: string; type: { name: string } }> } }>(
    `{ metafieldDefinitions(first: 100, ownerType: PRODUCT, namespace: "${NAMESPACE}") { nodes { id key name type { name } } } }`,
  );
  const existing = new Map(data.metafieldDefinitions.nodes.map((node) => [node.key, node]));
  const creates: Array<Record<string, unknown>> = [];
  for (const [key, type] of wanted) {
    const meta = DEFINITION_NAMES[key] ?? { name: key, description: '' };
    const found = existing.get(key);
    if (found) {
      if (found.type.name !== type) console.warn(`  ! ${NAMESPACE}.${key} exists as ${found.type.name}, the data wants ${type}; left as is.`);
      continue;
    }
    creates.push({ namespace: NAMESPACE, key, type, name: meta.name, description: meta.description, ownerType: 'PRODUCT' });
  }
  for (const batch of chunk(creates, 10)) {
    const fields = batch
      .map((_, index) => `d${index}: metafieldDefinitionCreate(definition: $d${index}) { createdDefinition { id key } userErrors { field message code } }`)
      .join('\n');
    const vars = Object.fromEntries(batch.map((definition, index) => [`d${index}`, definition]));
    const decl = batch.map((_, index) => `$d${index}: MetafieldDefinitionInput!`).join(', ');
    const result = await gql<Record<string, { userErrors: UserError[] }>>(`mutation(${decl}) {\n${fields}\n}`, vars);
    batch.forEach((definition, index) => check(`definition ${NAMESPACE}.${definition.key}`, result[`d${index}`]));
  }
  log(`definitions: ${wanted.size} wanted, ${creates.length} created, ${wanted.size - creates.length} already there`);
}

/**
 * Renders and GLBs go up once as Files with their exact names, through staged uploads (3D models
 * require one). Products, collections, articles and the theme's shopify://shop_images/ settings all
 * point at these files, so a re-run finds them by name and uploads nothing twice.
 */
async function seedFiles() {
  const wanted = wantedFiles();
  const existing = await storeFiles();
  const created: string[] = [];
  for (const [name, file] of wanted) {
    if (existing.has(name)) continue;
    await uploadFile(name, file.path, file.alt, file.kind);
    created.push(name);
    process.stdout.write('.');
  }
  if (created.length) process.stdout.write('\n');
  for (let attempt = 0; created.length; attempt++) {
    const found = await storeFiles();
    const states = created.map((name) => [name, found.get(name)?.status ?? 'MISSING'] as const);
    const failed = states.filter(([, status]) => status === 'FAILED');
    if (failed.length) throw new Error(`files failed: ${failed.map(([name]) => name).join(', ')}`);
    // A file stored under another name (Shopify renames to the real type) would show as MISSING forever.
    if (states.every(([, status]) => status === 'READY')) break;
    if (attempt > 40) throw new Error(`files still processing: ${states.filter(([, s]) => s !== 'READY').map(([n, s]) => `${n} ${s}`).join(', ')}`);
    await sleep(4000);
  }
  log(`files: ${wanted.size} wanted, ${created.length} uploaded, ${wanted.size - created.length} already there`);
}

async function uploadFile(name: string, path: string, alt: string, kind: 'IMAGE' | 'MODEL_3D'): Promise<void> {
  const bytes = readFileSync(path);
  const mimeType = kind === 'MODEL_3D' ? 'model/gltf-binary' : 'image/webp';
  const staged = await gql<{
    stagedUploadsCreate: {
      stagedTargets: Array<{ url: string; resourceUrl: string; parameters: Array<{ name: string; value: string }> }>;
      userErrors: UserError[];
    };
  }>(
    `mutation($input: [StagedUploadInput!]!) { stagedUploadsCreate(input: $input) { stagedTargets { url resourceUrl parameters { name value } } userErrors { field message } } }`,
    { input: [{ filename: name, mimeType, resource: kind, httpMethod: 'POST', fileSize: String(statSync(path).size) }] },
  );
  check(`staged upload ${name}`, staged.stagedUploadsCreate);
  const target = staged.stagedUploadsCreate.stagedTargets[0];
  const form = new FormData();
  for (const parameter of target.parameters) form.append(parameter.name, parameter.value);
  form.append('file', new Blob([new Uint8Array(bytes)], { type: mimeType }), name);
  const upload = await fetch(target.url, { method: 'POST', body: form });
  if (!upload.ok) throw new Error(`file ${name}: staged upload failed (${upload.status})`);
  const created = await gql<{ fileCreate: { files: Array<{ id: string }>; userErrors: UserError[] } }>(
    `mutation($files: [FileCreateInput!]!) { fileCreate(files: $files) { files { id } userErrors { field message code } } }`,
    // Shopify refuses RAISE_ERROR for MODEL_3D; a model keeps its name anyway, since only new names are sent.
    { files: [{ originalSource: target.resourceUrl, filename: name, alt, contentType: kind, ...(kind === 'IMAGE' ? { duplicateResolutionMode: 'RAISE_ERROR' } : {}) }] },
  );
  check(`file ${name}`, created.fileCreate);
}

async function seedCollections() {
  const existing = await storeCollections();
  const files = await readyFiles();
  let created = 0;
  let updated = 0;
  for (const collection of collections) {
    const found = existing.get(collection.handle);
    const base = { title: collection.title, handle: collection.handle, descriptionHtml: collection.description_html, sortOrder: 'MANUAL' };
    const cover = collection.image ? files.get(`${renderName(collection.image.src)}.webp`) : undefined;
    const image = cover?.url ? { src: cover.url, altText: collection.image!.alt } : undefined;
    if (!found) {
      const result = await gql<{ collectionCreate: { userErrors: UserError[] } }>(
        `mutation($c: CollectionInput!) { collectionCreate(input: $c) { collection { id handle } userErrors { field message } } }`,
        { c: { ...base, ...(image ? { image } : {}) } },
      );
      check(`collection ${collection.handle}`, result.collectionCreate);
      created++;
    } else {
      const result = await gql<{ collectionUpdate: { userErrors: UserError[] } }>(
        `mutation($c: CollectionInput!) { collectionUpdate(input: $c) { collection { id } userErrors { field message } } }`,
        { c: { id: found.id, ...base, ...(image && !found.image ? { image } : {}) } },
      );
      check(`collection ${collection.handle}`, result.collectionUpdate);
      updated++;
    }
  }
  log(`collections: ${created} created, ${updated} updated`);
}

/** Media in the runner's order: the first image, then the 3D model, then the other images. */
function mediaFiles(product: CatalogProduct, files: Map<string, StoreFile>) {
  const id = (name: string) => {
    const file = files.get(name);
    if (!file) throw new Error(`product ${product.handle}: file ${name} is missing; run --only files first`);
    return file.id;
  };
  const [first, ...rest] = product.images;
  return [
    ...(first ? [{ id: id(`${renderName(first.src)}.webp`), alt: first.alt }] : []),
    ...product.models.map((model) => ({ id: id(`${renderName(model.src.replace(/\.glb$/, '.webp'))}.glb`), alt: model.alt })),
    ...rest.map((image) => ({ id: id(`${renderName(image.src)}.webp`), alt: image.alt })),
  ];
}

function productInput(
  product: CatalogProduct,
  found: StoreProduct | undefined,
  ids: Map<string, string>,
  collectionIds: string[],
  files: Map<string, StoreFile>,
) {
  const variantId = (values: string[]) =>
    found?.variants.nodes.find((variant) =>
      product.options.every((option, index) => variant.selectedOptions.find((s) => s.name === option.name)?.value === values[index]),
    )?.id;
  const metafields = Object.entries(product.metafields[NAMESPACE] ?? {}).flatMap(([key, field]) => {
    const value = metafieldValue(field, ids);
    return value === null ? [] : [{ namespace: NAMESPACE, key, type: field.type, value }];
  });
  return {
    handle: product.handle,
    title: product.title,
    descriptionHtml: product.description_html,
    vendor: product.vendor,
    productType: product.type,
    tags: product.tags,
    status: 'ACTIVE',
    collections: collectionIds,
    productOptions: product.options.map((option, index) => ({
      name: option.name,
      position: index + 1,
      values: option.values.map((name) => ({ name })),
    })),
    variants: product.variants.map((variant, index) => {
      const id = variantId(variant.options);
      return {
        ...(id ? { id } : {}),
        optionValues: product.options.map((option, optionIndex) => ({ optionName: option.name, name: variant.options[optionIndex] })),
        price: (variant.price / 100).toFixed(2),
        compareAtPrice: variant.compare_at_price ? (variant.compare_at_price / 100).toFixed(2) : null,
        sku: variant.sku,
        position: index + 1,
        taxable: true,
        inventoryPolicy: 'DENY',
        // In stock: untracked, nothing to count. Sold out (the demo's sold_out combos): tracked, and a
        // tracked variant starts at 0, so it shows as sold out without needing a location id.
        inventoryItem: { tracked: !variant.available, requiresShipping: true },
      };
    }),
    files: mediaFiles(product, files),
    metafields,
  };
}

async function seedProducts() {
  const existing = await storeProducts();
  const onStore = await storeCollections();
  const files = await readyFiles();
  const ids = new Map([...existing].map(([handle, product]) => [handle, product.id]));
  let created = 0;
  let updated = 0;
  // Newest first in the demo ("Date, new to old" starts with the first product), so create in reverse.
  for (const product of [...catalog.products].reverse()) {
    const found = existing.get(product.handle);
    const collectionIds = collectionsOf(product).map((handle) => {
      const collection = onStore.get(handle);
      if (!collection) throw new Error(`product ${product.handle}: collection ${handle} is missing; run the collections step first`);
      return collection.id;
    });
    const result = await gql<{ productSet: { product: StoreProduct | null; userErrors: UserError[] } }>(
      `mutation($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
        productSet(input: $input, identifier: $identifier, synchronous: true) {
          product { ${PRODUCT_FIELDS} }
          userErrors { field message code }
        }
      }`,
      { input: productInput(product, found, ids, collectionIds, files), identifier: { handle: product.handle } },
    );
    check(`product ${product.handle}`, result.productSet);
    const saved = result.productSet.product!;
    ids.set(product.handle, saved.id);
    await linkVariantImages(product, saved, files);
    if (found) updated++;
    else created++;
    process.stdout.write('.');
  }
  process.stdout.write('\n');
  log(`products: ${created} created, ${updated} updated`);
  await reportInventory();
}

/** Each board variant shows the render of its case finish and keycaps (image `match` in the data). */
async function linkVariantImages(product: CatalogProduct, saved: StoreProduct, files: Map<string, StoreFile>) {
  const imageFile = new Map(product.images.map((image) => [image.id, files.get(`${renderName(image.src)}.webp`)?.id]));
  const variants = product.variants.flatMap((variant) => {
    const mediaId = variant.image_id ? imageFile.get(variant.image_id) : undefined;
    const id = saved.variants.nodes.find((node) =>
      product.options.every((option, index) => node.selectedOptions.find((s) => s.name === option.name)?.value === variant.options[index]),
    )?.id;
    return mediaId && id ? [{ id, mediaId }] : [];
  });
  if (!variants.length) return;
  const result = await gql<{ productVariantsBulkUpdate: { userErrors: UserError[] } }>(
    `mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $productId, variants: $variants) { productVariants { id } userErrors { field message } } }`,
    { productId: saved.id, variants },
  );
  check(`variant images ${product.handle}`, result.productVariantsBulkUpdate);
}

/** Says which variants the store sells as sold out, so a mismatch with the demo is visible. */
async function reportInventory() {
  const handles = catalog.products.filter((product) => product.variants.some((variant) => !variant.available)).map((product) => product.handle);
  for (const handle of handles) {
    const data = await gql<{ productByIdentifier: { variants: { nodes: Array<{ title: string; availableForSale: boolean }> } } | null }>(
      `query($handle: String!) { productByIdentifier(identifier: { handle: $handle }) { variants(first: 100) { nodes { title availableForSale } } } }`,
      { handle },
    );
    const soldOut = (data.productByIdentifier?.variants.nodes ?? []).filter((node) => !node.availableForSale).map((node) => node.title);
    const wanted = catalog.products.find((product) => product.handle === handle)!.variants.filter((v) => !v.available).map((v) => v.title);
    const same = soldOut.length === wanted.length && wanted.every((title) => soldOut.includes(title));
    log(`inventory: ${handle} sold out ${same ? 'as in the demo' : `on the store: ${soldOut.join(', ') || 'none'}; demo: ${wanted.join(', ')}`}`);
  }
}

async function seedPairs() {
  const products = await storeProducts();
  const ids = new Map([...products].map(([handle, product]) => [handle, product.id]));
  const sets = catalog.products.flatMap((product) => {
    const field = product.metafields[NAMESPACE]?.pairs_with;
    const ownerId = ids.get(product.handle);
    if (!field || !ownerId) return [];
    const value = metafieldValue(field, ids);
    if (value === null) throw new Error(`pairs_with for ${product.handle} names a product the store doesn't have`);
    return [{ ownerId, namespace: NAMESPACE, key: 'pairs_with', type: field.type, value }];
  });
  for (const batch of chunk(sets, 25)) {
    const result = await gql<{ metafieldsSet: { userErrors: UserError[] } }>(
      `mutation($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { metafields { id } userErrors { field message code } } }`,
      { m: batch },
    );
    check('pairs_with', result.metafieldsSet);
  }
  log(`pairs: pairs_with set on ${sets.length} products`);
}

async function seedOrder() {
  const onStore = await storeCollections();
  for (const collection of collections) {
    const found = onStore.get(collection.handle);
    if (!found) throw new Error(`collection ${collection.handle} is missing`);
    const current = await collectionProducts(found.id);
    const missing = collection.products.filter((handle) => !current.some((entry) => entry.handle === handle));
    if (missing.length) throw new Error(`collection ${collection.handle} lacks ${missing.join(', ')}`);
    const extra = current.filter((entry) => !collection.products.includes(entry.handle)).map((entry) => entry.handle);
    if (extra.length) console.warn(`  ! ${collection.handle} also holds ${extra.join(', ')} (not in the demo; left alone)`);
    const wanted = collection.products.map((handle) => current.find((entry) => entry.handle === handle)!);
    if (wanted.every((entry, index) => current[index]?.id === entry.id)) {
      log(`order: ${collection.handle} already in demo order`);
      continue;
    }
    const result = await gql<{ collectionReorderProducts: { job: { id: string } | null; userErrors: UserError[] } }>(
      `mutation($id: ID!, $moves: [MoveInput!]!) { collectionReorderProducts(id: $id, moves: $moves) { job { id done } userErrors { field message } } }`,
      { id: found.id, moves: wanted.map((entry, index) => ({ id: entry.id, newPosition: String(index) })) },
    );
    check(`order ${collection.handle}`, result.collectionReorderProducts);
    const job = result.collectionReorderProducts.job;
    for (let attempt = 0; job && attempt < 30; attempt++) {
      const status = await gql<{ job: { done: boolean } | null }>(`query($id: ID!) { job(id: $id) { done } }`, { id: job.id });
      if (!status.job || status.job.done) break;
      await sleep(2000);
    }
    const after = await collectionProducts(found.id);
    const ok = wanted.every((entry, index) => after[index]?.id === entry.id);
    log(`order: ${collection.handle} ${ok ? 'reordered to the demo order' : 'reorder sent, not yet applied (re-run --only order)'}`);
  }
}

async function collectionProducts(id: string): Promise<Array<{ id: string; handle: string }>> {
  const data = await gql<{ collection: { products: { nodes: Array<{ id: string; handle: string }> } } }>(
    `query($id: ID!) { collection(id: $id) { products(first: 250, sortKey: COLLECTION_DEFAULT) { nodes { id handle } } } }`,
    { id },
  );
  return data.collection.products.nodes;
}

async function seedPublish() {
  const publicationId = await onlineStorePublication();
  const products = await storeProducts();
  const onStore = await storeCollections();
  const targets = [
    ...catalog.products.map((product) => products.get(product.handle)?.id),
    ...collections.map((collection) => onStore.get(collection.handle)?.id),
  ].filter((id): id is string => Boolean(id));
  const status = await gql<{ nodes: Array<{ id: string; publishedOnPublication: boolean } | null> }>(
    `query($ids: [ID!]!, $pub: ID!) { nodes(ids: $ids) { id ... on Product { publishedOnPublication(publicationId: $pub) } ... on Collection { publishedOnPublication(publicationId: $pub) } } }`,
    { ids: targets, pub: publicationId },
  );
  const unpublished = status.nodes.filter((node) => node && !node.publishedOnPublication).map((node) => node!.id);
  for (const batch of chunk(unpublished, 10)) {
    const fields = batch
      .map((_, index) => `p${index}: publishablePublish(id: $id${index}, input: [{ publicationId: $pub }]) { userErrors { field message } }`)
      .join('\n');
    const decl = [...batch.map((_, index) => `$id${index}: ID!`), '$pub: ID!'].join(', ');
    const vars = { pub: publicationId, ...Object.fromEntries(batch.map((id, index) => [`id${index}`, id])) };
    const result = await gql<Record<string, { userErrors: UserError[] }>>(`mutation(${decl}) {\n${fields}\n}`, vars);
    batch.forEach((id, index) => check(`publish ${id}`, result[`p${index}`]));
  }
  log(`publish: ${targets.length} products and collections on the Online Store, ${unpublished.length} newly published`);

  // A new store comes with an empty "Home page" collection (handle frontpage) on the Online Store, so
  // /collections would list it next to the demo's four. Take it off the channel; never delete it.
  const frontpage = onStore.get('frontpage');
  if (frontpage && !collections.some((collection) => collection.handle === 'frontpage')) {
    const state = await gql<{ collection: { productsCount: { count: number }; publishedOnPublication: boolean } }>(
      `query($id: ID!, $pub: ID!) { collection(id: $id) { productsCount { count } publishedOnPublication(publicationId: $pub) } }`,
      { id: frontpage.id, pub: publicationId },
    );
    if (state.collection.publishedOnPublication && state.collection.productsCount.count === 0) {
      const result = await gql<{ publishableUnpublish: { userErrors: UserError[] } }>(
        `mutation($id: ID!, $pub: ID!) { publishableUnpublish(id: $id, input: [{ publicationId: $pub }]) { userErrors { field message } } }`,
        { id: frontpage.id, pub: publicationId },
      );
      check('unpublish frontpage', result.publishableUnpublish);
      log('publish: the empty default "Home page" collection is off the Online Store');
    }
  }
}

async function storePages() {
  const data = await gql<{ pages: { nodes: Array<{ id: string; handle: string }> } }>(`{ pages(first: 250) { nodes { id handle } } }`);
  return new Map(data.pages.nodes.map((node) => [node.handle, node.id]));
}

async function seedPages() {
  const existing = await storePages();
  let created = 0;
  let updated = 0;
  for (const page of content.pages) {
    const input = { title: page.title, handle: page.handle, body: page.content_html, templateSuffix: page.template_suffix || null, isPublished: true };
    const id = existing.get(page.handle);
    if (id) {
      const result = await gql<{ pageUpdate: { userErrors: UserError[] } }>(
        `mutation($id: ID!, $page: PageUpdateInput!) { pageUpdate(id: $id, page: $page) { page { id } userErrors { field message code } } }`,
        { id, page: input },
      );
      check(`page ${page.handle}`, result.pageUpdate);
      updated++;
    } else {
      const result = await gql<{ pageCreate: { userErrors: UserError[] } }>(
        `mutation($page: PageCreateInput!) { pageCreate(page: $page) { page { id } userErrors { field message code } } }`,
        { page: input },
      );
      check(`page ${page.handle}`, result.pageCreate);
      created++;
    }
  }
  log(`pages: ${created} created, ${updated} updated`);
}

async function storeBlogs() {
  const data = await gql<{ blogs: { nodes: Array<{ id: string; handle: string }> } }>(`{ blogs(first: 50) { nodes { id handle } } }`);
  return new Map(data.blogs.nodes.map((node) => [node.handle, node.id]));
}

async function seedBlog() {
  const blogs = await storeBlogs();
  const files = await readyFiles();
  for (const [handle, blog] of Object.entries(content.blogs)) {
    let blogId = blogs.get(handle);
    if (!blogId) {
      const result = await gql<{ blogCreate: { blog: { id: string } | null; userErrors: UserError[] } }>(
        `mutation($blog: BlogCreateInput!) { blogCreate(blog: $blog) { blog { id } userErrors { field message code } } }`,
        { blog: { title: blog.title, handle, commentPolicy: 'CLOSED' } },
      );
      check(`blog ${handle}`, result.blogCreate);
      blogId = result.blogCreate.blog!.id;
      log(`blog: ${handle} created`);
    } else {
      const result = await gql<{ blogUpdate: { userErrors: UserError[] } }>(
        `mutation($id: ID!, $blog: BlogUpdateInput!) { blogUpdate(id: $id, blog: $blog) { blog { id } userErrors { field message code } } }`,
        { id: blogId, blog: { title: blog.title, commentPolicy: 'CLOSED' } },
      );
      check(`blog ${handle}`, result.blogUpdate);
    }
    const data = await gql<{ blog: { articles: { nodes: Array<{ id: string; handle: string; image: { url: string } | null }> } } }>(
      `query($id: ID!) { blog(id: $id) { articles(first: 250) { nodes { id handle image { url } } } } }`,
      { id: blogId },
    );
    const articles = new Map(data.blog.articles.nodes.map((node) => [node.handle, node]));
    let created = 0;
    let updated = 0;
    for (const article of blog.articles) {
      const photo = article.image ? files.get(`${article.image}.webp`) : undefined;
      const found = articles.get(article.handle);
      const input = {
        title: article.title,
        handle: article.handle,
        body: article.content_html,
        summary: `<p>${article.excerpt}</p>`,
        author: { name: article.author },
        tags: article.tags,
        isPublished: true,
        publishDate: article.published_at,
        ...(photo?.url && !found?.image ? { image: { url: photo.url, altText: manifest[article.image!]?.alt ?? article.title } } : {}),
      };
      if (found) {
        const result = await gql<{ articleUpdate: { userErrors: UserError[] } }>(
          `mutation($id: ID!, $article: ArticleUpdateInput!) { articleUpdate(id: $id, article: $article) { article { id } userErrors { field message code } } }`,
          { id: found.id, article: input },
        );
        check(`article ${article.handle}`, result.articleUpdate);
        updated++;
      } else {
        const result = await gql<{ articleCreate: { userErrors: UserError[] } }>(
          `mutation($article: ArticleCreateInput!) { articleCreate(article: $article) { article { id } userErrors { field message code } } }`,
          { article: { ...input, blogId } },
        );
        check(`article ${article.handle}`, result.articleCreate);
        created++;
      }
    }
    log(`blog: ${handle} has ${blog.articles.length} demo articles (${created} created, ${updated} updated)`);
  }
}

type MenuItem = { title: string; type: string; resourceId?: string; url?: string; items: MenuItem[] };
type StoreMenuItem = { title: string; type: string; resourceId: string | null; url: string | null; items?: StoreMenuItem[] };

async function seedMenus() {
  const collections = await storeCollections();
  const products = await storeProducts();
  const pages = await storePages();
  const blogs = await storeBlogs();
  const toItem = (link: MenuLink): MenuItem => {
    const items = (link.links ?? []).map(toItem);
    const url = new URL(link.url, 'https://store.invalid');
    const [, kind, handle] = url.pathname.split('/');
    const plain = !url.search && !url.hash;
    if (url.pathname === '/' && plain) return { title: link.title, type: 'FRONTPAGE', items };
    if (url.pathname === '/collections/all' && plain) return { title: link.title, type: 'CATALOG', items };
    if (url.pathname === '/search' && plain) return { title: link.title, type: 'SEARCH', items };
    const lookup: Record<string, [string, Map<string, string>]> = {
      collections: ['COLLECTION', new Map([...collections].map(([key, value]) => [key, value.id]))],
      products: ['PRODUCT', new Map([...products].map(([key, value]) => [key, value.id]))],
      pages: ['PAGE', pages],
      blogs: ['BLOG', blogs],
    };
    const target = lookup[kind];
    const resourceId = target?.[1].get(handle ?? '');
    if (plain && target && resourceId && url.pathname.split('/').length === 3) return { title: link.title, type: target[0], resourceId, items };
    if (plain && target && !resourceId) throw new Error(`menu link "${link.title}" points at ${link.url}, which the store doesn't have`);
    return { title: link.title, type: 'HTTP', url: link.url, items };
  };
  const data = await gql<{ menus: { nodes: Array<{ id: string; handle: string; title: string; items: StoreMenuItem[] }> } }>(
    `{ menus(first: 50) { nodes { id handle title items { title type resourceId url items { title type resourceId url items { title type resourceId url } } } } } }`,
  );
  const existing = new Map(data.menus.nodes.map((node) => [node.handle, node]));
  const same = (a: MenuItem[], b: StoreMenuItem[] = []): boolean =>
    a.length === b.length &&
    a.every((item, index) => {
      const other = b[index];
      return (
        item.title === other.title &&
        item.type === other.type &&
        (item.resourceId ?? null) === (other.resourceId ?? null) &&
        (item.type !== 'HTTP' || item.url === other.url) &&
        same(item.items, other.items)
      );
    });
  for (const [handle, menu] of Object.entries(content.menus)) {
    const items = menu.links.map(toItem);
    const found = existing.get(handle);
    if (found && found.title === menu.title && same(items, found.items)) {
      log(`menus: ${handle} already matches`);
      continue;
    }
    if (found) {
      const result = await gql<{ menuUpdate: { userErrors: UserError[] } }>(
        `mutation($id: ID!, $title: String!, $handle: String, $items: [MenuItemUpdateInput!]!) { menuUpdate(id: $id, title: $title, handle: $handle, items: $items) { menu { id } userErrors { field message code } } }`,
        { id: found.id, title: menu.title, handle, items },
      );
      check(`menu ${handle}`, result.menuUpdate);
      log(`menus: ${handle} updated`);
    } else {
      const result = await gql<{ menuCreate: { userErrors: UserError[] } }>(
        `mutation($title: String!, $handle: String!, $items: [MenuItemCreateInput!]!) { menuCreate(title: $title, handle: $handle, items: $items) { menu { id } userErrors { field message code } } }`,
        { title: menu.title, handle, items },
      );
      check(`menu ${handle}`, result.menuCreate);
      log(`menus: ${handle} created`);
    }
  }
}

// ---------------------------------------------------------------------------------------------
const steps: Record<Step, () => Promise<void>> = {
  definitions: seedDefinitions,
  files: seedFiles,
  collections: seedCollections,
  products: seedProducts,
  pairs: seedPairs,
  order: seedOrder,
  publish: seedPublish,
  pages: seedPages,
  blog: seedBlog,
  menus: seedMenus,
};

try {
  log(`Seeding ${args.store} (Admin API ${args.version}): ${catalog.products.length} products, ${collections.length} collections`);
  for (const step of STEPS) if (args.only.has(step)) await steps[step]();
  log(`Done in ${calls} API calls.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
