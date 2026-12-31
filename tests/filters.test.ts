import { describe, expect, it } from 'vitest';
import { applyFilters, buildFilters, parseFilters, sortProducts } from '../src/runner/listing';
import { get, store } from './helpers';

const inCollection = (handle: string) => store.collection(handle)!.products.map((product) => store.product(product)!);
const boards = inCollection('keyboards');
const everything = store.allCollection.products.map((handle) => store.product(handle)!);
const handles = (list: Array<{ handle: string }>) => list.map((product) => product.handle).sort();

describe('storefront filters', () => {
  it('parses Shopify filter params, prices in currency units', () => {
    const filters = parseFilters(new URLSearchParams('filter.p.m.keeb.layout=65%25&filter.p.m.keeb.layout=TKL&filter.v.price.gte=200&filter.v.price.lte=260.50'));
    expect(filters.lists['filter.p.m.keeb.layout']).toEqual(['65%', 'TKL']);
    expect(filters.priceMin).toBe(20000);
    expect(filters.priceMax).toBe(26050);
  });

  it('ORs values inside a filter and ANDs across filters', () => {
    const smallOrFull = applyFilters(boards, parseFilters(new URLSearchParams('filter.p.m.keeb.layout=65%25&filter.p.m.keeb.layout=TKL')));
    expect(handles(smallOrFull)).toEqual(['caliper-tkl', 'datum-65']);
    const tactileSwitches = applyFilters(
      everything,
      parseFilters(new URLSearchParams('filter.p.product_type=Switches&filter.p.m.keeb.switch_type=Tactile')),
    );
    expect(handles(tactileSwitches)).toEqual(['detent-tactile']);
  });

  it('matches a product when any variant is inside the price range', () => {
    // Datum 65 starts at $219; Vernier 75 tops out at $274 with the Graphite case and Signal caps.
    expect(handles(applyFilters(boards, parseFilters(new URLSearchParams('filter.v.price.lte=230'))))).toEqual(['datum-65']);
    expect(handles(applyFilters(boards, parseFilters(new URLSearchParams('filter.v.price.gte=280'))))).toEqual(['caliper-tkl']);
  });

  it('builds collection.filters with counts that ignore the filter itself', () => {
    const params = new URLSearchParams('filter.p.m.keeb.layout=65%25');
    const filters = buildFilters(boards, parseFilters(params), '/collections/keyboards', params);
    const layout = filters.find((filter) => filter.param_name === 'filter.p.m.keeb.layout')!;
    expect(layout.values.map((value) => [value.value, value.count])).toEqual([
      ['65%', 1],
      ['75%', 1],
      ['TKL', 1],
    ]);
    expect(layout.active_values.map((value) => value.value)).toEqual(['65%']);
    expect(layout.values.find((value) => value.value === '65%')?.url_to_remove).toBe('/collections/keyboards');
    const price = filters.find((filter) => filter.type === 'price_range')!;
    expect(price.range_max).toBe(28900 + 1500 + 1000);
  });

  it('sorts like Shopify', () => {
    expect(sortProducts(everything, 'price-ascending')[0].handle).toBe('puller-pair');
    expect(sortProducts(everything, 'title-descending')[0].title).toBe('Workstation keycap set');
  });

  it('serves filtered collection pages and section renders', async () => {
    const page = await (await get('/collections/keyboards?filter.p.m.keeb.layout=TKL')).text();
    expect(page).toContain('card__title"><a href="/products/caliper-tkl">Caliper TKL');
    expect(page).not.toContain('card__title"><a href="/products/datum-65">');
    const section = await get('/collections/keyboards?filter.v.price.lte=230&section_id=' + encodeURIComponent(sectionId(page)));
    const html = await section.text();
    expect(html.startsWith('<section id="shopify-section-template--')).toBe(true);
    expect(html).not.toContain('<html');
    expect(html).toContain('card__title"><a href="/products/datum-65">Datum 65');
    expect(section.headers.get('vercel-cdn-cache-control')).toContain('s-maxage');
  });
});

function sectionId(html: string): string {
  return /id="shopify-section-(template--\d+__main)"/.exec(html)![1];
}
