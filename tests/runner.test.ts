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

  it('never lets the CDN share a sections= render, even one made without a cart', async () => {
    // The CDN keys on the URL alone: an empty-cart render cached here would be served to a
    // shopper whose cart has items, so the drawer would show the wrong cart after a reload.
    for (const path of ['/?sections=cart-drawer', '/products/detent-tactile?sections=cart-drawer,cart-icon-bubble']) {
      const response = await get(path);
      expect(response.headers.get('cache-control'), path).toContain('no-store');
      expect(response.headers.get('vercel-cdn-cache-control'), path).toBeNull();
    }
    expect((await get('/products/detent-tactile')).headers.get('vercel-cdn-cache-control')).toContain('s-maxage');
    // Filter and search renders (section_id=) don't read the cart, so they stay shareable.
    const facets = await get('/collections/keycaps?section_id=main-collection');
    expect(facets.status).toBe(200);
    expect(facets.headers.get('vercel-cdn-cache-control')).toContain('s-maxage');
  });

  it('gives cached pages an early cart count and a drawer loading line, but not the cart page', async () => {
    const html = await (await get('/collections/keyboards')).text();
    expect(html).toContain('data-demo-cart');
    // The theme's own count words (general.cart.count), so the early label matches the real one.
    expect(html).toContain('"one":"1 item in your cart"');
    expect(html).toContain('"other":"{{ count }} items in your cart"');
    expect(html).toContain('"loading":"Loading your cart…"');
    expect(html).toContain('#CartDrawer .cart-empty');
    const cart = await (await get('/cart')).text();
    expect(cart).not.toContain('data-demo-cart');
    expect(cart).not.toContain('demo-cart-loading');
  });

  it('lets only the product page picker change ?variant= in the address bar', async () => {
    const product = await (await get('/products/datum-65')).text();
    expect(product.match(/<variant-picker[^>]*data-update-url/g)).toHaveLength(1);
    const home = await (await get('/')).text();
    expect(home).toContain('<variant-picker');
    expect(home).not.toContain('data-update-url');
  });

  it('points the type test at its board and switch option, so it can follow the board form', async () => {
    const home = await (await get('/')).text();
    const test = home.match(/<type-test[^>]*>/)?.[0] ?? '';
    const board = test.match(/data-board="(\d+)"/)?.[1];
    expect(board).toBeTruthy();
    expect(test).toContain('data-switch-option="2"');
    expect(home).toMatch(new RegExp(`<variant-picker[^>]*data-section="[^"]*configurator"[^>]*data-product="${board}"`));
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

describe('image URLs like Shopify (protocol-relative on the shop host)', () => {
  const host = new URL(BASE).host;

  it('prints an absolute og:image on a product', async () => {
    const html = await (await get('/products/datum-65')).text();
    const og = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] ?? '';
    expect(og.startsWith(`https://${host}/`)).toBe(true);
    expect(og).toMatch(/\/cdn\/shop\/files\/[^"]+\.webp/);
    expect(html.match(/<meta property="og:image:secure_url" content="([^"]+)"/)?.[1]).toBe(og);
  });

  it('keeps srcset, preload links and the home share image working', async () => {
    const product = await (await get('/products/datum-65')).text();
    const srcset = product.match(/<img [^>]*srcset="([^"]+)"/)?.[1] ?? '';
    const candidates = srcset.split(',').map((part) => part.trim().split(' ')[0]);
    expect(candidates.length).toBeGreaterThan(1);
    for (const url of candidates) expect(url).toMatch(new RegExp(`^//${host}/cdn/shop/files/[^\\s]+\\.webp`));
    const preload = product.match(/<link rel="preload" as="image"[^>]*>/)?.[0] ?? '';
    expect(preload).toContain(`//${host}/cdn/shop/files/`);
    expect(product).not.toMatch(/https:\/cdn|https:\/\/\/|="\/\/\/|\[object Object\]/);

    const home = await (await get('/')).text();
    expect(home.match(/<meta property="og:image" content="([^"]+)"/)?.[1]).toMatch(new RegExp(`^https://${host}/og\\.png`));
  });

  it('gives absolute image URLs in the Cart API', async () => {
    const added = await postJson('/cart/add.js', { items: [{ id: sampleVariant('puller-pair'), quantity: 1 }] });
    const cart = (await (await get('/cart.js', cookieOf(added))).json()) as { items: Array<{ image: string; url: string }> };
    expect(cart.items[0].image.startsWith(`https://${host}/cdn/shop/files/`)).toBe(true);
  });
});

describe('store policies', () => {
  it('serves the demo privacy, refund, shipping and terms pages in the theme layout', async () => {
    for (const [handle, title] of [
      ['privacy-policy', 'Privacy policy'],
      ['refund-policy', 'Refund policy'],
      ['shipping-policy', 'Shipping policy'],
      ['terms-of-service', 'Terms of service'],
    ]) {
      const response = await get(`/policies/${handle}`);
      const html = await response.text();
      expect(response.status, handle).toBe(200);
      expect(html).toContain(`<div class="shopify-policy__title"><h1>${title}</h1></div>`);
      expect(html).toContain('Tilde Works is a demo shop');
      expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
      expect(html).toContain('id="main"');
      expect(html).toContain(`<link rel="canonical" href="${BASE}/policies/${handle}">`);
    }
    const privacy = await (await get('/policies/privacy-policy')).text();
    expect(privacy).toMatch(/<meta name="description" content="Tilde Works is a demo shop\./);
    expect((await get('/policies/cookie-policy')).status).toBe(404);
  });

  it('lists the policies in the footer and links the privacy policy under the newsletter form', async () => {
    const html = await (await get('/')).text();
    const footer = html.slice(html.indexOf('class="footer__policies"'));
    for (const handle of ['privacy-policy', 'refund-policy', 'shipping-policy', 'terms-of-service']) {
      expect(footer).toContain(`href="/policies/${handle}"`);
    }
    expect(html).toMatch(/<p class="newsletter__note">[^<]*<a href="\/policies\/privacy-policy">Read the privacy policy<\/a>/);
  });
});

describe('cart lines are named by key', () => {
  it('prints line keys on the steppers and remove links, and removes by key without JavaScript', async () => {
    const added = await postJson('/cart/add.js', {
      items: [
        { id: sampleVariant('puller-pair'), quantity: 1 },
        { id: sampleVariant('switch-tester-9'), quantity: 1 },
      ],
    });
    const cookie = cookieOf(added);
    const html = await (await get('/cart', cookie)).text();
    // The drawer and the page both list the lines.
    const keys = [...new Set([...html.matchAll(/<li class="cart-line" data-line-key="([^"]+)"/g)].map((match) => match[1]))];
    expect(keys).toHaveLength(2);
    expect(html).not.toContain('data-line-quantity');
    expect(html).toContain(`data-remove-line="${keys[0]}"`);
    const href = html.match(new RegExp(`<a href="([^"]+)"[^>]*data-remove-line="${keys[0]}"`))?.[1] ?? '';
    expect(href).toBe(`/cart/change?id=${encodeURIComponent(keys[0])}&quantity=0`);
    // Accessible names read naturally: "Remove Puller Pair".
    expect(html).toMatch(/data-remove-line="[^"]+"[^>]*>[^<]*<span class="visually-hidden"> Puller Pair<\/span>/);

    const removed = await get(href, cookie);
    const cart = (await (await get('/cart.js', cookieOf(removed))).json()) as { items: Array<{ handle: string }> };
    expect(cart.items.map((item) => item.handle)).toEqual(['switch-tester-9']);
  });
});
