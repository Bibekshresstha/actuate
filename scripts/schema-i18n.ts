/**
 * Moves English text out of section schemas into locales/en.default.schema.json and
 * replaces it with t: keys (the theme editor translates schema labels from that file).
 * Write schemas in plain English, then run: npx tsx scripts/schema-i18n.ts
 * Idempotent: strings that are already t: keys are left alone.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const THEME = new URL('../theme/', import.meta.url);
const localePath = new URL('locales/en.default.schema.json', THEME);
type Tree = Record<string, unknown>;
const locale: Tree = JSON.parse(readFileSync(localePath, 'utf8') || '{}');

function setKey(path: string, value: string): void {
  const parts = path.split('.');
  let node = locale;
  for (const part of parts.slice(0, -1)) node = (node[part] ??= {}) as Tree;
  node[parts[parts.length - 1]] = value;
}

const safe = (value: string) => value.replace(/[^a-z0-9_]+/gi, '_').toLowerCase();

function translate(holder: Record<string, unknown>, field: string, key: string): void {
  const value = holder[field];
  if (typeof value !== 'string' || value.startsWith('t:') || value === '') return;
  setKey(key, value);
  holder[field] = `t:${key}`;
}

type Setting = Record<string, unknown> & { type: string; id?: string; options?: Array<Record<string, unknown>> };

function settings(list: Setting[] | undefined, prefix: string): void {
  const counters: Record<string, number> = {};
  for (const setting of list ?? []) {
    const id = setting.id ? safe(setting.id) : `${setting.type}__${(counters[setting.type] = (counters[setting.type] ?? 0) + 1)}`;
    const base = `${prefix}.settings.${id}`;
    translate(setting, 'label', `${base}.label`);
    translate(setting, 'info', `${base}.info`);
    translate(setting, 'placeholder', `${base}.placeholder`);
    translate(setting, 'content', `${base}.content`);
    setting.options?.forEach((option, index) => translate(option, 'label', `${base}.options__${index + 1}.label`));
  }
}

const schemaPattern = /({%-?\s*schema\s*-?%})([\s\S]*?)({%-?\s*endschema\s*-?%})/;
let changed = 0;
for (const file of readdirSync(new URL('sections/', THEME)).filter((name) => name.endsWith('.liquid'))) {
  const url = new URL(`sections/${file}`, THEME);
  const source = readFileSync(url, 'utf8');
  const match = schemaPattern.exec(source);
  if (!match) continue;
  const schema = JSON.parse(match[2]) as Tree & { settings?: Setting[]; blocks?: Array<Tree & { settings?: Setting[] }>; presets?: Tree[] };
  const prefix = `sections.${safe(file.replace(/\.liquid$/, ''))}`;
  translate(schema, 'name', `${prefix}.name`);
  settings(schema.settings, prefix);
  for (const block of schema.blocks ?? []) {
    if (typeof block.type !== 'string' || block.type.startsWith('@')) continue;
    const blockPrefix = `${prefix}.blocks.${safe(block.type)}`;
    translate(block, 'name', `${blockPrefix}.name`);
    settings(block.settings, blockPrefix);
  }
  schema.presets?.forEach((preset, index) => translate(preset, 'name', `${prefix}.presets${index ? `__${index + 1}` : ''}.name`));
  const next = source.replace(schemaPattern, `$1\n${JSON.stringify(schema, null, 2)}\n$3`);
  if (next !== source) {
    writeFileSync(url, next);
    changed += 1;
  }
}
writeFileSync(localePath, `${JSON.stringify(locale, null, 2)}\n`);
console.log(`Translated schema text in ${changed} section files.`);
