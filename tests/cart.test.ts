import { describe, expect, it } from 'vitest';
import { addItems, changeLine, decodeCart, emptyCart, encodeCart, lineKey, updateCart } from '../src/runner/cart';
import { BASE, cookieOf, get, postJson, runner, sampleVariant, store, variantOf } from './helpers';

const board = variantOf('datum-65', 'Bone', 'Linear', 'Workstation').id;
const switches = sampleVariant('ferrule-linear');

describe('cookie cart', () => {
  it('round-trips through the cookie and ignores garbage', () => {
    const { state } = addItems(emptyCart(), [{ id: board, quantity: 2, properties: { Note: 'Desk build' } }], store);
    const decoded = decodeCart(encodeCart(state));
    expect(decoded?.lines).toEqual(state.lines);
    expect(decodeCart('not-base64-json')).toBeNull();
    expect(decodeCart(undefined)).toBeNull();
  });

  it('merges identical lines and keeps lines with different properties apart', () => {
    let { state } = addItems(emptyCart(), [{ id: board }], store);
    ({ state } = addItems(state, [{ id: board, quantity: 2 }], store));
    ({ state } = addItems(state, [{ id: board, properties: { Note: 'Gift', _build: 'a' } }], store));
    expect(state.lines).toHaveLength(2);
    expect(state.lines[0].quantity).toBe(3);
    expect(lineKey(state.lines[0])).not.toBe(lineKey(state.lines[1]));
  });

  it('changes and removes lines by line number or key', () => {
    let { state } = addItems(emptyCart(), [{ id: board }, { id: switches }], store);
    state = changeLine(state, { line: 2, quantity: 4 });
    expect(state.lines[1].quantity).toBe(4);
    state = changeLine(state, { id: lineKey(state.lines[0]), quantity: 0 });
    expect(state.lines.map((line) => line.variantId)).toEqual([switches]);
    expect(() => changeLine(state, { line: 9, quantity: 1 })).toThrow();
  });

  it('updates quantities, the note and attributes', () => {
    let { state } = addItems(emptyCart(), [{ id: board }], store);
    state = updateCart(state, { updates: { [board]: 5 }, note: 'Office order', attributes: { gift: 'yes' } }, store);
    expect(state.lines[0].quantity).toBe(5);
    expect(state.note).toBe('Office order');
    expect(state.attributes.gift).toBe('yes');
  });

  it('rejects unknown and sold-out variants with Shopify-shaped errors', () => {
    expect(() => addItems(emptyCart(), [{ id: 1 }], store)).toThrow(/no longer available/);
    const soldOut = variantOf('datum-65', 'Bone', 'Clicky', 'Signal');
    expect(soldOut.available).toBe(false);
    expect(() => addItems(emptyCart(), [{ id: soldOut.id }], store)).toThrow();
  });
});

describe('AJAX Cart API', () => {
  it('adds, reads, changes and clears through the endpoints', async () => {
    const added = await postJson('/cart/add.js', { items: [{ id: board, quantity: 2 }] });
    expect(added.status).toBe(200);
    expect(added.headers.get('cache-control')).toContain('no-store');
    const body = (await added.json()) as { items: Array<{ variant_id: number; quantity: number; line_price: number }> };
    expect(body.items[0]).toMatchObject({ variant_id: board, quantity: 2, line_price: 2 * 21900 });
    const cookie = cookieOf(added);
    expect(cookie).toMatch(/^cart=/);

    const read = (await (await get('/cart.js', cookie)).json()) as { item_count: number; total_price: number };
    expect(read.item_count).toBe(2);
    expect(read.total_price).toBe(body.items[0].line_price);

    const changed = await postJson('/cart/change.js', { line: 1, quantity: 1 }, cookie);
    expect(((await changed.json()) as { item_count: number }).item_count).toBe(1);

    const cleared = await postJson('/cart/clear.js', {}, cookieOf(changed));
    expect(((await cleared.json()) as { item_count: number }).item_count).toBe(0);
  });

  it('changes lines by key through /cart/change.js, so a removal can not move a later change (QA B1)', async () => {
    const items = [sampleVariant('puller-pair'), sampleVariant('switch-tester-9'), sampleVariant('stabilizer-set')].map((id) => ({ id, quantity: 1 }));
    const added = await postJson('/cart/add.js', { items });
    const keys = ((await added.json()) as { items: Array<{ key: string }> }).items.map((item) => item.key);
    const removed = await postJson('/cart/change.js', { id: keys[0], quantity: 0 }, cookieOf(added));
    const changed = await postJson('/cart/change.js', { id: keys[1], quantity: 2 }, cookieOf(removed));
    const body = (await changed.json()) as { items: Array<{ handle: string; quantity: number }> };
    expect(body.items.map((item) => `${item.handle} x${item.quantity}`)).toEqual(['switch-tester-9 x2', 'stabilizer-set x1']);
    // A change to a line that is gone is a 400, as on Shopify.
    expect((await postJson('/cart/change.js', { id: keys[0], quantity: 2 }, cookieOf(changed))).status).toBe(400);
  });

  it('adds a whole desk setup in one request and renders the requested sections', async () => {
    const items = [
      { id: board, quantity: 1 },
      { id: switches, quantity: 1 },
      { id: sampleVariant('gridline-deskmat'), quantity: 1, properties: { Note: 'Left-handed mouse side', _source: 'bundle' } },
    ];
    const response = await postJson('/cart/add.js', { items, sections: 'cart-drawer,cart-icon-bubble', sections_url: '/' });
    const body = (await response.json()) as { items: unknown[]; sections: Record<string, string> };
    expect(body.items).toHaveLength(3);
    expect(body.sections['cart-icon-bubble']).toContain('cart-count');
    expect(body.sections['cart-drawer']).toContain('Datum 65');
    expect(body.sections['cart-drawer']).toContain('Note: Left-handed mouse side');
    // Properties that start with an underscore stay hidden, as on Shopify.
    expect(body.sections['cart-drawer']).not.toContain('_source');
  });

  it('answers 422/404 JSON errors like Shopify', async () => {
    const response = await postJson('/cart/add.js', { id: 12345, quantity: 1 });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ message: 'Cart Error' });
  });

  it('redirects form posts to the cart page', async () => {
    const response = await runner.handle(
      new Request(`${BASE}/cart/add`, { method: 'POST', body: new URLSearchParams({ id: String(board), quantity: '1' }) }),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/cart');
  });
});
