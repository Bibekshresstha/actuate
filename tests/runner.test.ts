import { describe, expect, it } from 'vitest';
import { BASE, cookieOf, get, postJson, runner, sampleVariant, store, variantOf } from './helpers';

describe('rendering the theme', () => {
  it('renders the home page with every section, the demo bar and CDN caching', async () => {
    const response = await get('/');
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('vercel-cdn-cache-control')).toContain('s-maxage=3600');
    expect(html).toContain('Theme demo rendered outside Shopify');
    expect(html).toContain('https://github.com/Bibekshresstha/actuate');
    expect(html).toContain('Actuate is a Shopify theme by <a href="https://sthbibek.com.np">Bibek Shrestha</a>');
    for (const section of ['hero-exploded', 'configurator', 'type-test', 'switch-cutaway', 'sound-test', 'layout-picker', 'featured-product', 'spec-compare', 'keycap-profiles', 'reviews', 'faq']) {
      expect(html, section).toContain(`section-${section}.css`);
    }
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).not.toMatch(/Translation missing|Liquid error/);
    // The hero poster is the first paint, so it is preloaded.
    expect(html).toContain('rel="preload" as="image"');
  });

  it('prints the 3D model viewer with a poster URL, like model_viewer_tag on Shopify', async () => {
    const html = await (await get('/products/datum-65')).text();
    const tag = html.match(/<model-viewer [^>]*>/)?.[0] ?? '';
    expect(tag).toContain('src="/cdn/shop/3d/datum-65.glb"');
    expect(tag).toMatch(/poster="[^"]+\.(png|webp|jpg)[^"]*"/);
    expect(tag).not.toContain('[object Object]');
  });

  it('renders the featured product on the home page with its 3D model, options and buy form', async () => {
    const html = await (await get('/')).text();
    const start = html.indexOf('class="shopify-section section-featured-product"');
    expect(start).toBeGreaterThan(-1);
    const section = html.slice(start, html.indexOf('</section>', start));
    const tag = section.match(/<model-viewer [^>]*>/)?.[0] ?? '';
    expect(tag).toContain('src="/cdn/shop/3d/vernier-75.glb"');
    expect(tag).toMatch(/poster="[^"]+\.(png|webp|jpg)[^"]*"/);
    expect(tag).not.toContain('[object Object]');
    expect(section).toContain('data-model-load');
    expect(section).toMatch(/<img [^>]*class="variant-poster"/);
    // Without JavaScript each option group posts the chosen variant to the product page.
    expect(section.match(/<form class="options__group" action="\/products\/vernier-75" method="get">/g)).toHaveLength(3);
    expect(section.match(/<input[^>]*name="variant"[^>]*checked/g)).toHaveLength(3);
    expect(section).toContain('action="/cart/add"');
    expect(section).toContain('product__dynamic-checkout');
  });

  it('renders a board with the selected variant, its spec sheet and JSON-LD', async () => {
    const graphite = variantOf('datum-65', 'Graphite', 'Tactile', 'Signal');
    const html = await (await get(`/products/datum-65?variant=${graphite.id}`)).text();
    expect(html).toContain(`name="id" value="${graphite.id}"`);
    expect(html).toContain('$244.00');
    expect(html).toContain('65%, 68 keys');
    expect(html).toContain('1480 g');
    expect(html).toContain('"@type": "Product"');
    // The configurator radios are checked for the selected variant without JavaScript.
    expect(html).toMatch(/value="Graphite"[^>]*checked|checked[^>]*value="Graphite"/);
  });

  it('prints decimal switch metafields without a trailing .0', async () => {
    const html = await (await get('/products/ferrule-linear')).text();
    expect(html).toContain('4 mm');
    expect(html).not.toContain('4.0 mm');
  });

  it('shows the type test on boards and switches only', async () => {
    expect(await (await get('/products/datum-65')).text()).toContain('<type-test');
    expect(await (await get('/products/detent-tactile')).text()).toContain('<type-test');
    expect(await (await get('/products/gridline-deskmat')).text()).not.toContain('<type-test');
  });

  it('renders form classes like Shopify: a class parameter replaces the default', async () => {
    const contact = await (await get('/pages/contact')).text();
    expect(contact).toMatch(/<form[^>]*id="ContactForm"[^>]*class="contact-form"/);
    expect(contact).toMatch(/<form[^>]*id="Newsletter-[^"]*"[^>]*class="newsletter__form"/);
    const product = await (await get('/products/datum-65')).text();
    expect(product).toMatch(/<form[^>]*class="shopify-product-form"/);
  });

  it('serves 404s with the 404 template', async () => {
    const response = await get('/products/not-a-board');
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('This key isn&#39;t mapped');
  });

  it('answers the Section Rendering API with several sections as JSON', async () => {
    const response = await get('/?sections=cart-icon-bubble,predictive-search,nope');
    const json = (await response.json()) as Record<string, string | null>;
    expect(json['cart-icon-bubble']).toContain('shopify-section-cart-icon-bubble');
    expect(json.nope).toBeNull();
  });

  it('renders the Custom Liquid section from its defaults', async () => {
    const json = (await (await get('/?sections=custom-liquid')).json()) as Record<string, string | null>;
    expect(json['custom-liquid']).toContain('class="section custom-liquid color-scheme-1"');
  });

  it('renders the gift card template on its own, without the theme layout', async () => {
    const html = await (await get('/gift_cards/demo')).text();
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('value="TILD E7Q4 M2XW 8K3R"');
    expect(html).toContain('data-identifier="demo-gift-card"');
    expect(html).toContain('src="/vendor/shopify/vendor/qrcode.js" defer');
    expect(html).toContain('Your $100 gift card for Tilde Works');
    expect(html).not.toContain('<header class="header');
    expect(html).not.toMatch(/Translation missing|Liquid error/);
  });

  it('sorts search results like Shopify and keeps the query in the forms', async () => {
    const html = await (await get('/search?q=board&sort_by=price-ascending')).text();
    const titles = [...html.matchAll(/card__title"><a href="\/products\/([^"]+)"/g)].map((match) => match[1]);
    expect(titles.slice(0, 3)).toEqual(['stabilizer-set', 'signal-keycaps', 'datum-65']);
    expect(html).toMatch(/<option value="price-ascending"[^>]*selected/);
    expect(html).toContain('<input type="hidden" name="q" value="board">');
  });

  it('renders cart sections with the real cart, privately', async () => {
    const added = await postJson('/cart/add.js', { id: sampleVariant('puller-pair'), quantity: 1 });
    const response = await get('/?sections=cart-drawer', cookieOf(added));
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(((await response.json()) as Record<string, string>)['cart-drawer']).toContain('Puller Pair');
    const page = await get('/', cookieOf(added));
    expect(await page.text()).not.toContain('class="cart-count"');
  });

  it('serves predictive search as a section and as JSON', async () => {
    const html = await (await get('/search/suggest?q=tact&section_id=predictive-search')).text();
    expect(html).toContain('Detent <mark class="highlight">Tact</mark>ile');
    const json = (await (await get('/search/suggest.json?q=keycap&resources[limit]=2')).json()) as {
      resources: { results: { products: Array<{ title: string }>; queries: Array<{ text: string }> } };
    };
    expect(json.resources.results.products).toHaveLength(2);
  });

  it('fills product recommendations in the product template context', async () => {
    const product = store.product('datum-65')!;
    const page = await (await get('/products/datum-65')).text();
    const id = /id="shopify-section-(template--\d+__similar)"/.exec(page)![1];
    const html = await (await get(`/recommendations/products?product_id=${product.id}&limit=4&intent=related&section_id=${id}`)).text();
    expect(html).toContain('data-loaded');
    expect(html).toContain('Vernier 75');
  });

  it('confirms newsletter sign-ups like Shopify (customer_posted)', async () => {
    const response = await runner.handle(
      new Request(`${BASE}/contact`, {
        method: 'POST',
        headers: { referer: `${BASE}/pages/about` },
        body: new URLSearchParams({ form_type: 'customer', 'contact[email]': ['reader', 'example.com'].join('@') }),
      }),
    );
    expect(response.headers.get('location')).toBe('/pages/about?customer_posted=true');
    const html = await (await get('/pages/about?customer_posted=true')).text();
    expect(html).toContain('The next letter goes out with the next production run');
  });

  it('publishes a sitemap and robots.txt', async () => {
    const sitemap = await (await get('/sitemap.xml')).text();
    expect(sitemap).toContain(`${BASE}/products/datum-65`);
    expect(sitemap).not.toContain('demo-checkout');
    expect(await (await get('/robots.txt')).text()).toContain(`Sitemap: ${BASE}/sitemap.xml`);
  });
});
