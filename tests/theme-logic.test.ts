import { describe, expect, it } from 'vitest';
import { STEPS, formatMoney, nicePrice, priceScale } from '../theme/assets/price-scale.js';
import authored from '../data/catalog.json' with { type: 'json' };
import { actuate } from '../src/three/board';
import { layout, layoutId } from '../src/three/layouts';
import { FINISHES, KEYCAPS, slug, switchKind } from '../src/three/palette';

describe('price scale (range-slider price filter)', () => {
  const scale = priceScale(0, 7800);

  it('maps the ends exactly, so an end means "no limit"', () => {
    expect(scale.toPrice(0)).toBe(0);
    expect(scale.toPrice(STEPS)).toBe(7800);
    expect(scale.toPosition(0)).toBe(0);
    expect(scale.toPosition(7800)).toBe(STEPS);
  });

  it('gives low prices more room on a track that starts at 0', () => {
    expect(scale.mode).toBe('square');
    expect(scale.toPrice(STEPS / 2)).toBeLessThan(7800 / 2);
  });

  it('is monotonic and snaps to round amounts inside the ends', () => {
    let last = -1;
    for (let position = 1; position < STEPS; position += 1) {
      const price = scale.toPrice(position);
      expect(price).toBeGreaterThanOrEqual(last);
      expect(price % 50).toBe(0);
      last = price;
    }
  });

  it('uses a log scale when the low end is above 0 and the spread is wide', () => {
    expect(priceScale(500, 20000).mode).toBe('log');
    expect(nicePrice(1234)).toBe(1200);
    expect(nicePrice(23456)).toBe(23000);
    expect(formatMoney(1750)).toBe('$17.50');
    expect(formatMoney(2000)).toBe('$20');
  });
});

describe('keyboard layouts', () => {
  const boards = authored.products.filter((product) => product.type === 'Keyboard');

  it('has as many keys as each board lists in its key_count metafield', () => {
    expect(boards).toHaveLength(3);
    for (const board of boards) {
      const keeb = board.metafields.keeb as Record<string, { value: unknown }>;
      const keys = layout(layoutId(String(keeb.layout.value))).keys;
      expect(keys.length, board.handle).toBe(keeb.key_count.value);
    }
  });

  it('gives every key a unique KeyboardEvent.code and no overlaps inside a row', () => {
    for (const id of ['65', '75', 'tkl'] as const) {
      const { keys } = layout(id);
      expect(new Set(keys.map((key) => key.code)).size, id).toBe(keys.length);
      const rows = new Map<number, typeof keys>();
      for (const key of keys) rows.set(key.y, [...(rows.get(key.y) ?? []), key]);
      for (const row of rows.values()) {
        const sorted = [...row].sort((a, b) => a.x - b.x);
        sorted.slice(1).forEach((key, i) => expect(key.x, `${id} ${key.code}`).toBeGreaterThanOrEqual(sorted[i].x + sorted[i].w - 1e-9));
      }
    }
  });

  it('maps the layout metafield to a layout id, defaulting to 65%', () => {
    expect(layoutId('65%')).toBe('65');
    expect(layoutId('75%')).toBe('75');
    expect(layoutId('TKL')).toBe('tkl');
    expect(layoutId(undefined)).toBe('65');
  });
});

describe('configurator palette', () => {
  it('has a 3D colour for every case finish and keycap option the catalog sells', () => {
    for (const product of authored.products) {
      for (const option of product.options ?? []) {
        if (option.name === 'Case finish') for (const value of option.values) expect(FINISHES[slug(value)], value).toBeDefined();
        if (option.name === 'Keycaps') for (const value of option.values) expect(KEYCAPS[slug(value)], value).toBeDefined();
      }
    }
  });

  it('reads the switch option as a switch kind', () => {
    expect(switchKind('Tactile')).toBe('tactile');
    expect(switchKind('Clicky')).toBe('clicky');
    expect(switchKind('Linear')).toBe('linear');
    expect(switchKind(null)).toBe('linear');
  });
});

describe('actuation easing', () => {
  it('starts and ends exactly, overshoots a little and settles', () => {
    expect(actuate(0)).toBe(0);
    expect(actuate(1)).toBe(1);
    const samples = Array.from({ length: 101 }, (_, i) => actuate(i / 100));
    const peak = Math.max(...samples);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan(1.08);
    // The spring loads first, so it starts gentler than a plain back-out ease.
    const backOut = (t: number) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2;
    for (const t of [0.1, 0.2, 0.3]) expect(actuate(t)).toBeLessThan(backOut(t));
  });
});

describe('locale strings', () => {
  it('never hard-code a currency: prices come from the money filters in the store currency', async () => {
    // A store in another currency (the Tilde Works dev store sells in NPR) printed "$0" from this file.
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(new URL('../theme/locales/en.default.json', import.meta.url), 'utf8');
    expect(text.match(/[$€£¥₹]\s?\d/g)).toBeNull();
  });
});
