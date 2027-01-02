import { expect, test, type Page, type Request } from '@playwright/test';

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
});
test.afterEach(() => {
  expect(errors, 'console errors').toEqual([]);
});

/** Turns WebGL off before any page script runs, like a browser with it disabled. */
const NO_WEBGL = `(() => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    if (/webgl/.test(String(type))) return null;
    return original.call(this, type, ...rest);
  };
})()`;

const WEBGL2 = `Boolean(document.createElement('canvas').getContext('webgl2'))`;

/** Picks a value inside one option group (Keycaps also has a "Graphite"). */
async function choose(page: Page, option: string, value: string) {
  const group = page.locator('.product__info variant-picker').getByRole('group', { name: new RegExp(`^${option}`) });
  await group.locator('label', { hasText: value }).click();
}

function threeRequests(page: Page) {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (/actuate-3d\.js|three\.min\.js|\.glb(\?|$)/.test(request.url())) urls.push(request.url());
  });
  return urls;
}

test('home → product → configure → add to cart → cart', async ({ page }) => {
  await page.goto('/');
  await page.locator('.card__title a', { hasText: 'Datum 65' }).first().click();
  await expect(page).toHaveURL(/\/products\/datum-65/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Datum 65');

  // Configure: real radio groups, so labels click like any form.
  const info = page.locator('.product__info');
  const picker = info.locator('variant-picker');
  await choose(page, 'Case finish', 'Graphite');
  await choose(page, 'Switches', 'Tactile');
  await choose(page, 'Keycaps', 'Signal');
  await expect(info.locator('[data-product-price]')).toContainText('$244.00');
  await expect(picker.locator('[data-variant-live]')).toContainText('Graphite');
  await expect(page).toHaveURL(/variant=\d+/);

  await info.locator('product-form').getByRole('button', { name: 'Add to cart' }).click();
  const drawer = page.locator('#CartDrawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.cart-line')).toHaveCount(1);
  await expect(drawer.locator('.cart-line')).toContainText('Graphite');
  await expect(drawer.locator('.cart-line')).toContainText('Tactile');
  await page.waitForLoadState('networkidle');

  await page.goto('/cart');
  const line = page.locator('main .cart-line').first();
  await expect(line).toContainText('Datum 65');
  await expect(line).toContainText('Signal');
  await expect(line.locator('.cart-line__price')).toHaveText('$244.00');
  await expect(page.getByRole('button', { name: /Check out/i })).toBeVisible();
});

test('a build that shares its picture with another still shows that picture', async ({ page }) => {
  // The variant data writes each picture once; Bone + Clicky + Signal points at Bone + Linear + Signal.
  await page.goto('/products/datum-65');
  const poster = page.locator('.product__media img.variant-poster').first();
  await choose(page, 'Case finish', 'Bone');
  await choose(page, 'Switches', 'Clicky');
  await choose(page, 'Keycaps', 'Signal');
  await expect(poster).toHaveAttribute('src', /datum-65-bone-signal/);
  await expect(poster).toHaveAttribute('srcset', /datum-65-bone-signal.*\d+w/);
  await choose(page, 'Case finish', 'Graphite');
  await expect(poster).toHaveAttribute('src', /datum-65-graphite-signal/);
});

test('a sold-out build says so and cannot be added', async ({ page }) => {
  await page.goto('/products/datum-65');
  const info = page.locator('.product__info');
  await choose(page, 'Case finish', 'Bone');
  await choose(page, 'Switches', 'Clicky');
  await choose(page, 'Keycaps', 'Signal');
  const add = info.locator('product-form [data-add-button]');
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  await expect(add).toHaveText('Sold out');
});

test('the sticky bar appears once the buy buttons are passed, even by a jump, and adds the build', async ({ page }) => {
  await page.goto('/products/vernier-75');
  const bar = page.locator('sticky-add');
  await expect(bar).not.toHaveClass(/is-visible/);
  // A jump straight past the buttons (fling, anchor link) never shows them on screen.
  await page.evaluate(`window.scrollTo(0, document.querySelector('[data-sticky-source]').getBoundingClientRect().bottom + scrollY + 600)`);
  await expect(bar).toHaveClass(/is-visible/);
  await bar.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.locator('#CartDrawer .cart-line')).toHaveCount(1);
  await expect(page.locator('#CartDrawer .cart-line')).toContainText('Vernier 75');
  await page.evaluate('window.scrollTo(0, 0)');
  await expect(bar).not.toHaveClass(/is-visible/);
  await page.waitForLoadState('networkidle');
});

/** What a shopper sees on the first screen of a product page; the sticky bar's room doesn't count. */
async function firstScreen(page: Page, addIn: 'form' | 'form or bar') {
  return page.evaluate((addIn) => {
    const bar = document.querySelector('sticky-add') as HTMLElement & { inert: boolean };
    const barUp = bar.classList.contains('is-visible') && !bar.inert;
    const floor = barUp ? innerHeight - bar.offsetHeight : innerHeight;
    const within = (selector: string) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      return Boolean(box) && box!.top >= 0 && box!.bottom <= floor + 0.5 && box!.left >= 0 && box!.right <= innerWidth + 0.5;
    };
    return {
      name: within('h1.product__title'),
      price: within('[data-product-price]'),
      addToCart: within('[data-add-button]') || (addIn === 'form or bar' && barUp),
      sideways: document.documentElement.scrollWidth > innerWidth,
    };
  }, addIn);
}

/**
 * Keeps count of the pictures a page is downloading. arrived() waits for a quiet network with none
 * still on its way, so the next page.goto or resize never cuts one off midway (Firefox logs a
 * cut-off picture as "Image corrupt or truncated.").
 */
function watchPictures(page: Page) {
  const loading = new Set<Request>();
  page.on('request', (request) => {
    if (request.resourceType() === 'image') loading.add(request);
  });
  page.on('requestfinished', (request) => loading.delete(request));
  page.on('requestfailed', (request) => loading.delete(request));
  return {
    async arrived() {
      await page.waitForLoadState('networkidle');
      await expect.poll(() => [...loading].map((request) => request.url())).toEqual([]);
    },
  };
}

const firstScreens = [
  [750, 342, 'iPhone 13 on its side', 'form or bar'],
  [863, 360, 'Pixel 7 on its side', 'form or bar'],
  [989, 700, 'a small laptop window', 'form'],
  [810, 1080, 'iPad upright', 'form'],
  [768, 1024, 'iPad mini upright', 'form'],
] as const;

for (const [width, height, label, addIn] of firstScreens) {
  test(`at ${width}×${height} (${label}) the name, price and Add to cart are on a product's first screen @engines`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const pictures = watchPictures(page);
    for (const handle of ['datum-65', 'detent-tactile', 'workstation-keycaps', 'puller-pair']) {
      await page.goto(`/products/${handle}`);
      await expect.poll(() => firstScreen(page, addIn), { message: handle }).toEqual({ name: true, price: true, addToCart: true, sideways: false });
      // The lazy "more views" tiles start just after load on tall screens; let them land before leaving.
      await pictures.arrived();
    }
  });
}

/**
 * Each picture's sizes must give its shown width (up to 10% over, never under), so a screen
 * fetches the file it shows. With w descriptors a loaded picture's naturalWidth is the width its
 * sizes attribute gave. WebGL is off here: the scroll wakes the 3D stages, and the test browser's
 * software WebGL then stops frames for up to 10 s (Pixel 7 project at 1024 to 1920 px). Lazy
 * pictures can't start or finish without frames. On a real GPU the tiles landed within 0.75 s.
 * Without 3D each picture keeps the same box and sizes (checked at these five widths); the
 * stages have their own tests. The load wait is 15 s because this checks sizes, not speed: a cold
 * Vercel file on a busy machine took up to 2.8 s. A timeout names the pictures still loading.
 */
async function expectPicturesSizedToFit(page: Page, path: string, selector: string, count: number) {
  await page.addInitScript(NO_WEBGL);
  const pictures = watchPictures(page);
  await page.goto(path);
  const images = page.locator(selector);
  await expect(images).toHaveCount(count);
  for (let index = 0; index < count; index++) await images.nth(index).scrollIntoViewIfNeeded();
  await expect
    .poll(
      () =>
        images.evaluateAll((list) =>
          (list as HTMLImageElement[])
            .filter((image) => !(image.complete && image.naturalWidth > 0))
            .map((image) => `${(image.currentSrc || image.src).split('/').pop()} complete=${image.complete} naturalWidth=${image.naturalWidth}`),
        ),
      { message: 'pictures still loading', timeout: 15_000 },
    )
    .toEqual([]);
  const measured = await images.evaluateAll((list) =>
    (list as HTMLImageElement[]).map((image) => ({ sizes: image.naturalWidth, shown: image.getBoundingClientRect().width })),
  );
  for (const { sizes, shown } of measured) {
    expect(sizes, `sizes gave ${sizes}px for a ${shown.toFixed(1)}px picture`).toBeGreaterThanOrEqual(shown - 1);
    expect(sizes, `sizes gave ${sizes}px for a ${shown.toFixed(1)}px picture`).toBeLessThanOrEqual(shown * 1.1);
  }
  await pictures.arrived();
}

for (const [width, height] of [
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1366, 900],
  [1920, 1080],
] as const) {
  test(`at ${width} px the "more views" tiles fetch a picture sized for the tile, not for a phone row @engines`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await expectPicturesSizedToFit(page, '/products/datum-65', '.product__views-list img', 3);
  });

  test(`at ${width} px the featured product's photo and side tile fetch pictures sized for what they show @engines`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await expectPicturesSizedToFit(page, '/', '.featured-product__gallery img', 2);
  });
}

test('on a phone on its side the add bar is up from the start, follows the picker and adds the build @engines', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/products/datum-65');
  const bar = page.locator('sticky-add');
  await expect(bar).not.toHaveClass(/is-visible/);
  await page.setViewportSize({ width: 750, height: 342 }); // turned on its side
  await expect(bar).toHaveClass(/is-visible/);
  await expect(bar).toBeInViewport({ ratio: 1 });
  await expect(bar.locator('.sticky-add__title')).toHaveText('Datum 65');
  await expect(bar.locator('[data-sticky-variant]')).toHaveText('Warm Grey / Linear / Workstation');
  await expect(bar.locator('[data-sticky-price]')).toHaveText('$219.00');
  await choose(page, 'Switches', 'Tactile');
  await expect(bar.locator('[data-sticky-variant]')).toHaveText('Warm Grey / Tactile / Workstation');
  // The bar steps aside while the form's own Add to cart is wholly on screen, and comes back after.
  await page.locator('[data-add-button]').scrollIntoViewIfNeeded();
  await expect(bar).not.toHaveClass(/is-visible/);
  await page.evaluate('window.scrollTo(0, 0)');
  await expect(bar).toHaveClass(/is-visible/);
  await bar.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.locator('#CartDrawer .cart-line')).toHaveCount(1);
  await expect(page.locator('#CartDrawer .cart-line')).toContainText('Tactile');
  await page.waitForLoadState('networkidle');
});

test('a product with no options shows no variant line in the add bar', async ({ page }) => {
  await page.setViewportSize({ width: 750, height: 342 });
  await page.goto('/products/switch-tester-9');
  const bar = page.locator('sticky-add');
  await expect(bar.locator('.sticky-add__title')).toHaveText('Switch Tester 9');
  await expect(bar.locator('[data-sticky-variant]')).toHaveCount(0);
});

for (const [width, height, mode] of [
  [1366, 900, 'shown below the buttons'],
  [750, 342, 'up from the start on a phone on its side'],
] as const) {
  test(`the add bar (${mode}) follows the last of several moves a busy phone reports at once`, async ({ page }) => {
    // A busy main thread hands an observer several entries in one call; only the last is current.
    await page.addInitScript(() => {
      const Native = window.IntersectionObserver;
      window.IntersectionObserver = class extends Native {
        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          let held: IntersectionObserverEntry[] = [];
          super((entries, observer) => {
            if (!held.length) {
              setTimeout(() => {
                const all = held;
                held = [];
                callback(all, observer);
              }, 150);
            }
            held.push(...entries);
          }, options);
        }
      };
    });
    await page.setViewportSize({ width, height });
    await page.goto('/products/vernier-75');
    const bar = page.locator('sticky-add');
    const short = width === 750;
    // Where the bar should be up, and where the form's own buttons are in full view.
    const away = short ? 0 : await page.evaluate<number>(`document.querySelector('[data-sticky-source]').getBoundingClientRect().bottom + scrollY + 600`);
    const atButtons = await page.evaluate<number>(`document.querySelector('[data-add-button]').getBoundingClientRect().top + scrollY - 120`);
    await page.evaluate((y) => window.scrollTo(0, y), away);
    await expect(bar).toHaveClass(/is-visible/);
    await page.evaluate(
      async ([there, back]) => {
        const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        window.scrollTo(0, there);
        await frames();
        window.scrollTo(0, back);
        await frames();
      },
      [atButtons, away],
    );
    await page.waitForTimeout(500);
    expect(await bar.getAttribute('class')).toMatch(/is-visible/);
  });
}

test('type-to-test answers each key with its name', async ({ page }) => {
  await page.goto('/products/detent-tactile');
  const test = page.locator('type-test');
  await test.scrollIntoViewIfNeeded();
  await expect(test.locator('input[value="tactile"]')).toBeChecked();
  const field = test.getByRole('textbox');
  await field.click();
  await field.press('KeyQ');
  await expect(test.locator('[data-readout]')).toHaveText('Q');
  await field.press('Space');
  await expect(test.locator('[data-readout]')).toHaveText('Space');
});

/** Holds keeb.js and three.js like a slow network until `release()`; the page itself is not held. */
async function holdTypeTestModules(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => /\/(keeb|actuate-3d|three\.min)\.js$/.test(url.pathname),
    async (route) => {
      await held;
      await route.continue().catch(() => undefined);
    },
  );
  const defined = () => page.evaluate(() => Boolean(customElements.get('type-test')));
  return { release, defined };
}

test('type-to-test answers keys at once on a slow network, before its module arrives', async ({ page }) => {
  const modules = await holdTypeTestModules(page);
  await page.goto('/products/detent-tactile');
  const test = page.locator('type-test');
  await test.scrollIntoViewIfNeeded();
  const field = test.getByRole('textbox');
  await field.click();
  await field.press('KeyQ');
  await expect(test.locator('[data-readout]')).toHaveText('Q');
  await field.press('Space');
  await expect(test.locator('[data-readout]')).toHaveText('Space');
  expect(await modules.defined()).toBe(false);
  modules.release();
  await expect.poll(modules.defined).toBe(true);
  await field.press('KeyW');
  await expect(test.locator('[data-readout]')).toHaveText('W');
});

test('on a board, a switch picked in the type test before its module arrives reaches the form', async ({ page }) => {
  const modules = await holdTypeTestModules(page);
  // keeb.js is a module script on board pages, so DOMContentLoaded waits for it: don't wait either.
  await page.goto('/products/datum-65', { waitUntil: 'commit' });
  const test = page.locator('type-test');
  const field = test.getByRole('textbox');
  await field.scrollIntoViewIfNeeded();
  await field.click();
  await field.press('KeyA');
  await expect(test.locator('[data-readout]')).toHaveText('A');
  await test.locator('label', { hasText: 'Tactile' }).click();
  await expect(test.locator('input[value="tactile"]')).toBeChecked();
  expect(await modules.defined()).toBe(false);
  modules.release();
  await expect.poll(modules.defined).toBe(true);
  await expect(test.locator('input[value="tactile"]')).toBeChecked();
  await expect(page.locator('.product__info variant-picker [data-option-current="2"]')).toHaveText('Tactile');
});

test('filters by price with the range slider', async ({ page, isMobile }) => {
  await page.goto('/collections/all');
  const filter = page.getByRole('button', { name: /^Filter/ });
  if (await filter.isVisible()) await filter.click();
  const range = page.locator('price-range[data-ready]').first();
  await expect(range).toBeVisible();
  const max = range.getByRole('slider', { name: 'Highest price' });
  const label = range.locator('[data-tag="hi"]');
  await expect(label).toHaveText('$314');

  if (isMobile) {
    // Touch drags can't be scripted; the keyboard path is the same native range input.
    await max.focus();
    for (let i = 0; i < 60; i += 1) await max.press('ArrowLeft');
  } else {
    // Drag the top thumb left; its price label follows it while dragging.
    const box = (await range.locator('.price-range__slider').boundingBox())!;
    await page.mouse.move(box.x + box.width - 12, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 8 });
    expect(await label.textContent()).not.toBe('$314');
    await page.mouse.up();
  }

  await expect(page).toHaveURL(/filter\.v\.price\.lte=/);
  const value = Number(new URL(page.url()).searchParams.get('filter.v.price.lte'));
  expect(value).toBeGreaterThan(10);
  expect(value).toBeLessThan(200);
  await expect(max).toHaveAttribute('aria-valuetext', /^\$\d/);
  // Every board costs $219 or more, so a lower ceiling leaves only parts.
  await expect(page.locator('.card__title', { hasText: 'Datum 65' })).toHaveCount(0);
  await expect(page.locator('.card__title').first()).toBeVisible();
});

test('predictive search suggests parts as you type', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Search the shop' }).click();
  const input = page.getByRole('combobox', { name: 'Search' });
  await expect(input).toBeFocused();
  await input.pressSequentially('tact', { delay: 40 });
  const results = page.locator('#PredictiveResults');
  await expect(results.getByText('Detent Tactile')).toBeVisible();
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', /PredictiveOption-/);
});

test('reduced motion keeps the posters and never loads three.js', async ({ page }) => {
  const loaded = threeRequests(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const hero = page.locator('exploded-view');
  await expect(hero).toHaveClass(/is-static/);
  await page.mouse.wheel(0, 1800);
  await page.locator('board-stage').first().scrollIntoViewIfNeeded();
  await expect(page.locator('board-stage').first()).toHaveClass(/is-static/);
  await expect(hero.locator('img').first()).toBeVisible();
  await page.waitForTimeout(600);
  expect(loaded).toEqual([]);
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('without WebGL every stage stays a picture with its text', async ({ page }) => {
  const loaded = threeRequests(page);
  await page.addInitScript(NO_WEBGL);
  await page.goto('/products/datum-65');
  const stage = page.locator('board-stage').first();
  await expect(stage).toHaveClass(/is-static/);
  await expect(stage.locator('img').first()).toBeVisible();
  await page.locator('type-test').scrollIntoViewIfNeeded();
  await expect(page.locator('type-test')).toHaveClass(/is-static/);
  await page.waitForTimeout(600);
  expect(loaded).toEqual([]);
});

test('with WebGL the board mounts in 3D once someone interacts, and follows the picker', async ({ page }) => {
  const loaded = threeRequests(page);
  await page.goto('/products/datum-65');
  const gl = await page.evaluate(`Boolean(document.createElement('canvas').getContext('webgl2'))`);
  test.skip(!gl, 'this browser has no WebGL');
  const stage = page.locator('.product__media board-stage');
  // Nobody has touched the page yet, so it is still the poster and three.js has not loaded.
  await page.waitForTimeout(800);
  expect(loaded).toEqual([]);
  await expect(stage).not.toHaveClass(/is-live/);
  await page.mouse.move(200, 300);
  await expect(stage).toHaveClass(/is-live/, { timeout: 15_000 });
  await expect(stage.locator('canvas')).toHaveCount(1);
  expect(loaded.some((url) => url.includes('actuate-3d.js'))).toBe(true);
  expect(loaded.some((url) => url.includes('three.min.js'))).toBe(true);
  await choose(page, 'Case finish', 'Graphite');
  await expect(stage).toHaveClass(/is-live/);
});

test("Shopify's model viewer controls wait for their stylesheet, and stay off if it fails", async ({ page }) => {
  // On Shopify, Shopify.ModelViewerUI adds fullscreen and zoom buttons whose styles ship separately.
  // Unstyled, each button was the size of the model and covered it (seen on the dev store).
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/model-viewer-ui.css', async (route) => {
    await held;
    await route.fulfill({ contentType: 'text/css', body: '.shopify-model-viewer-ui{position:relative}' });
  });
  await page.goto('/products/datum-65');
  test.skip(!(await page.evaluate(WEBGL2)), 'this browser has no WebGL 2');
  await page.evaluate(() => {
    const w = window as unknown as { Shopify: Record<string, unknown>; built?: number };
    w.Shopify.ModelViewerUI = function (this: { play: () => void }) {
      w.built = (w.built ?? 0) + 1;
      this.play = () => ((w as { played?: number }).played = ((w as { played?: number }).played ?? 0) + 1);
    };
  });
  const model = page.locator('.product__views product-model');
  // model-viewer can take seconds to start on a busy phone, so wait for the UI to ask for its styles.
  const asked = page.waitForRequest('**/model-viewer-ui.css');
  await model.getByRole('button', { name: /3D/ }).click();
  await expect(model.locator('model-viewer')).toHaveCount(1);
  await asked;
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { built?: number }).built ?? 0)).toBe(0);
  release();
  await expect.poll(() => page.evaluate(() => (window as unknown as { built?: number }).built ?? 0), { timeout: 15_000 }).toBe(1);
  // Shopify's UI starts paused behind its own poster button; the tap already asked for the model.
  expect(await page.evaluate(() => (window as unknown as { played?: number }).played ?? 0)).toBe(1);

  await page.unroute('**/model-viewer-ui.css');
  await page.route('**/model-viewer-ui.css', (route) => route.abort());
  await page.goto('/products/datum-65');
  await page.evaluate(() => {
    const w = window as unknown as { Shopify: Record<string, unknown>; built?: number };
    w.Shopify.ModelViewerUI = function (this: { play: () => void }) {
      w.built = (w.built ?? 0) + 1;
      this.play = () => ((w as { played?: number }).played = ((w as { played?: number }).played ?? 0) + 1);
    };
  });
  const refused = page.waitForEvent('requestfailed', (request) => request.url().includes('model-viewer-ui.css'));
  await model.getByRole('button', { name: /3D/ }).click();
  await expect(model.locator('model-viewer')).toHaveCount(1);
  await refused;
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as unknown as { built?: number }).built ?? 0)).toBe(0);
  // The refused stylesheet is this test's own doing, not a page error.
  errors.splice(0, errors.length, ...errors.filter((message) => !/Failed to load resource/.test(message)));
});

const modelTiles = [
  ['/', 'Vernier 75', '.featured-product product-model'],
  ['/products/datum-65', 'Datum 65', '.product__views product-model'],
] as const;

for (const [path, name, tile] of modelTiles) {
  test(`without WebGL the ${name} 3D tile keeps its photo and says 3D isn't available @engines`, async ({ page }) => {
    await page.addInitScript(NO_WEBGL);
    const viewer: string[] = [];
    page.on('request', (request) => request.url().includes('model-viewer') && viewer.push(request.url()));
    await page.goto(path);
    const model = page.locator(tile);
    await model.scrollIntoViewIfNeeded();
    await expect(model.getByText("3D isn't available on this device")).toBeVisible();
    await expect(model.getByRole('button', { name: /Rotate in 3D/ })).toHaveCount(0);
    await expect(model.locator('img')).toBeVisible();
    // The photo is named for what it shows, not for the 3D model that can't open here.
    await expect(model.locator('img')).toHaveAttribute('alt', name);
    await expect(model.locator('model-viewer')).toHaveCount(0);
    expect(viewer).toEqual([]);
    if (path !== '/') {
      // The jump link would lead to the photo; AR keeps its own check (Shopify XR reveals it where it works).
      await expect(page.getByRole('link', { name: 'Open the 3D model' })).toHaveCount(0);
      await expect(page.locator('main button[data-shopify-xr]')).toHaveCount(1);
    }
  });
}

test('WebGL gone by the time of the tap: the photo stays and the note takes the button\'s place @engines', async ({ page }) => {
  await page.goto('/products/datum-65');
  test.skip(!(await page.evaluate(WEBGL2)), 'this browser has no WebGL 2');
  const model = page.locator('.product__views product-model');
  const button = model.getByRole('button', { name: /Rotate in 3D/ });
  await model.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700); // the tile's own check has run, and found WebGL
  await expect(button).toBeVisible();
  await page.evaluate(NO_WEBGL);
  await button.click();
  const note = model.getByText("3D isn't available on this device");
  await expect(note).toBeVisible();
  await expect(note).toBeFocused();
  await expect(model.locator('img')).toBeVisible();
  await expect(model.locator('img')).toHaveAttribute('alt', 'Datum 65');
  await expect(model.locator('model-viewer')).toHaveCount(0);
});

test('no WebGL context once the model viewer has loaded: the photo comes back with the note', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/model-viewer.min.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/products/datum-65');
  test.skip(!(await page.evaluate(WEBGL2)), 'this browser has no WebGL 2');
  const model = page.locator('.product__views product-model');
  await model.getByRole('button', { name: /Rotate in 3D/ }).click();
  await expect(model.locator('model-viewer')).toHaveCount(1);
  await page.evaluate(NO_WEBGL); // the GPU goes away while the viewer is on its way
  release();
  await expect(model.getByText("3D isn't available on this device")).toBeVisible();
  await expect(model.locator('model-viewer')).toHaveCount(0);
  await expect(model.locator('img')).toBeVisible();
  await expect(model.locator('img')).toHaveAttribute('alt', 'Datum 65');
  // three.js reports the failed context itself; that is the case under test, not a page error.
  errors.splice(0, errors.length, ...errors.filter((message) => !/WebGL/.test(message)));
});

/** A 3D tile's outline, or that of the control focused inside its model viewer, next to the
    theme's text colour (the colour of every other focus ring in the theme). */
async function tileRing(page: Page, tile: string, inViewer: boolean) {
  return page.evaluate(
    ([selector, inside]) => {
      const host = document.querySelector(selector) as HTMLElement;
      const focused = inside ? host.querySelector('model-viewer')?.shadowRoot?.activeElement : document.activeElement === host ? host : null;
      if (!focused) return null;
      const probe = host.appendChild(document.createElement('span'));
      probe.style.color = 'var(--color-text)';
      const theme = getComputedStyle(probe).color;
      probe.remove();
      const { outlineStyle, outlineWidth, outlineColor, outlineOffset } = getComputedStyle(focused);
      // A ring drawn inside the tile: the gallery row and the tile's own edge clip anything outside.
      return { style: outlineStyle, width: outlineWidth, color: outlineColor, theme, inside: parseFloat(outlineOffset) <= -parseFloat(outlineWidth) };
    },
    [tile, inViewer] as const,
  );
}

for (const [path, name, tile] of modelTiles) {
  test(`Rotate in 3D by keyboard puts the theme's focus ring on the ${name} model, and a mouse click doesn't @engines`, async ({ page }) => {
    test.setTimeout(120_000);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/model-viewer.min.js', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(path);
    test.skip(!(await page.evaluate(WEBGL2)), 'this browser has no WebGL 2');
    const model = page.locator(tile);
    await model.getByRole('button', { name: /Rotate in 3D/ }).focus();
    await page.keyboard.press('Enter');
    // While the model loads, the tile holds the focus and shows the ring.
    await expect.poll(() => tileRing(page, tile, false)).not.toBeNull();
    const loading = (await tileRing(page, tile, false))!;
    expect(loading).toMatchObject({ style: 'solid', width: '2px', color: loading.theme, inside: true });
    release();
    // Then model-viewer's own control (in its shadow root) takes the focus, where the arrow keys turn the model.
    await expect.poll(() => tileRing(page, tile, true), { timeout: 60_000 }).not.toBeNull();
    const shown = (await tileRing(page, tile, true))!;
    expect(shown).toMatchObject({ style: 'solid', width: '2px', color: shown.theme, inside: true });

    // By mouse: no ring, after the button nor after a click on the model itself.
    await page.unroute('**/model-viewer.min.js');
    await page.goto(path);
    await model.getByRole('button', { name: /Rotate in 3D/ }).click();
    const loaded = () => page.evaluate((selector) => Boolean((document.querySelector(`${selector} model-viewer`) as { loaded?: boolean } | null)?.loaded), tile);
    await expect.poll(loaded, { timeout: 60_000 }).toBe(true);
    // Off centre: the phone layout keeps model-viewer's pan-target dot in the middle, outside its control.
    await model.locator('model-viewer').click({ position: { x: 40, y: 40 } });
    await expect.poll(() => tileRing(page, tile, true)).not.toBeNull();
    expect((await tileRing(page, tile, true))!.style).toBe('none');
  });
}

test('cached pages pick up the cart from the cookie', async ({ page }) => {
  await page.goto('/products/ferrule-linear');
  await page.locator('.product__info product-form').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.locator('#CartDrawer .cart-line')).toHaveCount(1);
  // Like a shopper, let the page settle before leaving: WebKit logs module scripts
  // that a navigation cuts off mid-download, which no page can catch.
  await page.waitForLoadState('networkidle');
  await page.goto('/collections/keycaps');
  await expect(page.locator('.header .cart-count')).toHaveText('1');
  await page.locator('#CartLink').click();
  await expect(page.locator('#CartDrawer').getByRole('link', { name: 'Ferrule Linear', exact: true })).toBeVisible();
});

test('a cached page shows the cart count at once and a loading drawer until the cart arrives', async ({ page }) => {
  await page.request.post('/cart/add.js', { data: { id: 41000000, quantity: 2 } });
  // Hold the cart refresh, like a slow network, to see the page before it lands.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => url.searchParams.has('sections'),
    async (route) => {
      await held;
      await route.continue();
    },
  );
  await page.goto('/collections/keyboards');
  await expect(page.locator('.header .cart-count')).toHaveText('2');
  await expect(page.locator('#CartLink')).toContainText('2 items in your cart');
  await page.locator('#CartLink').click();
  const drawer = page.locator('#CartDrawer');
  await expect(drawer.getByRole('status')).toHaveText('Loading your cart…');
  await expect(drawer.locator('.cart-empty')).toBeHidden();
  release();
  await expect(drawer.getByRole('link', { name: 'Datum 65', exact: true })).toBeVisible();
  await expect(drawer.locator('.demo-cart-loading')).toHaveCount(0);
});

test('the type test follows the board form both ways; only the product page keeps ?variant= in the URL', async ({ page }) => {
  await page.goto('/');
  const featured = page.locator('.section-featured-product variant-picker');
  await featured.scrollIntoViewIfNeeded();
  await featured.locator('label', { hasText: 'Clicky' }).click();
  await expect(featured.locator('[data-option-current="2"]')).toHaveText('Clicky');
  expect(new URL(page.url()).search).toBe('');

  await page.goto('/products/datum-65');
  const test = page.locator('type-test');
  await choose(page, 'Switches', 'Clicky');
  await expect(test.locator('input[value="clicky"]')).toBeChecked();
  await test.scrollIntoViewIfNeeded();
  await test.locator('label', { hasText: 'Tactile' }).click();
  await expect(page.locator('.product__info variant-picker [data-option-current="2"]')).toHaveText('Tactile');
  await expect(page).toHaveURL(/[?&]variant=\d+/);
  const variant = new URL(page.url()).searchParams.get('variant');
  await page.reload();
  await expect(page.locator('.product__info variant-picker [data-option-current="2"]')).toHaveText('Tactile');
  await expect(page.locator('type-test input[value="tactile"]')).toBeChecked();
  expect(new URL(page.url()).searchParams.get('variant')).toBe(variant);
});

test('search results can be sorted by price', async ({ page }) => {
  await page.goto('/search?q=board');
  await expect(page.getByRole('status').filter({ hasText: /results?/ }).first()).toBeVisible();
  await page.getByLabel('Sort by').selectOption('price-ascending');
  await expect(page).toHaveURL(/sort_by=price-ascending/);
  await expect(page).toHaveURL(/q=board/);
  const titles = page.locator('[data-product-grid] .card__title a');
  await expect(titles.first()).toHaveText('Plate Stabilizer Set');
  await page.getByLabel('Sort by').selectOption('relevance');
  await expect(page).not.toHaveURL(/sort_by=/);
});

for (const [path, first] of [
  ['/search?q=board', 'Plate Stabilizer Set'],
  ['/collections/keycaps', 'Graphite keycap set'],
] as const) {
  test(`on ${path} a sort picked while the filters script is still loading is applied once it arrives @engines`, async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      (url) => /\/facets\.js$/.test(url.pathname),
      async (route) => {
        await held;
        await route.continue().catch(() => undefined);
      },
    );
    // Some engines hold the load event for the module, so don't wait for it.
    await page.goto(path, { waitUntil: 'commit' });
    await page.getByLabel('Sort by').selectOption('price-ascending');
    expect(page.url()).not.toMatch(/sort_by=/);
    release();
    await expect(page).toHaveURL(/sort_by=price-ascending/);
    await expect(page.locator('[data-product-grid] .card__title a').first()).toHaveText(first);
    await expect(page.getByLabel('Sort by')).toHaveValue('price-ascending');
  });
}

test('a page opened with its sort already in the address is not sent again', async ({ page }) => {
  const sections: string[] = [];
  page.on('request', (request) => request.url().includes('section_id=') && sections.push(request.url()));
  await page.goto('/collections/keycaps?sort_by=price-descending');
  await expect(page.getByLabel('Sort by')).toHaveValue('price-descending');
  await page.waitForLoadState('networkidle');
  expect(sections).toEqual([]);
  await expect(page).toHaveURL(/sort_by=price-descending/);
});

test('the gift card page shows the code, the QR code and the balance', async ({ page }) => {
  await page.goto('/gift_cards/demo');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/gift card for/);
  await expect(page.getByLabel('Gift card code')).toHaveValue('TILD E7Q4 M2XW 8K3R');
  const qr = page.getByRole('img', { name: /QR code/ });
  await expect(qr).toBeVisible();
  const box = await qr.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(120);
  await expect(page.getByRole('button', { name: 'Copy code' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();
  await expect(page.getByText('$65.00')).toBeVisible();
});

/* ---------- Cart drawer: quick changes (QA B1, B2) ---------- */

/** Puts the three small parts QA used in the cart, then opens the drawer from the header like a shopper. */
async function drawerWithParts(page: Page) {
  const ids = await Promise.all(
    ['puller-pair', 'switch-tester-9', 'stabilizer-set'].map(async (handle) => {
      const product = (await (await page.request.get(`/products/${handle}.js`)).json()) as { variants: Array<{ id: number }> };
      return product.variants[0].id;
    }),
  );
  await page.request.post('/cart/add.js', { data: { items: ids.map((id) => ({ id, quantity: 1 })) } });
  await page.goto('/collections/keycaps');
  await expect(page.locator('.header .cart-count')).toHaveText('3');
  await page.locator('#CartLink').click();
  const drawer = page.getByRole('dialog', { name: 'Your cart' });
  await expect(drawer.locator('.cart-line')).toHaveCount(3);
  return drawer;
}

/** The cart as the server has it. */
async function serverCart(page: Page) {
  const cart = (await (await page.request.get('/cart.js')).json()) as { items: Array<{ product_title: string; quantity: number }> };
  return cart.items.map((item) => `${item.product_title} x${item.quantity}`);
}

test('+ on one line, then Remove on another right away, changes the lines that were tapped', async ({ page }) => {
  const drawer = await drawerWithParts(page);
  await drawer.getByRole('button', { name: 'One more Switch Tester 9' }).click();
  await drawer.getByRole('link', { name: 'Remove Puller Pair', exact: true }).click();
  await expect(drawer.locator('.cart-line')).toHaveCount(2);
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Switch Tester 9/ })).toHaveValue('2');
  await expect.poll(() => serverCart(page)).toEqual(['Switch Tester 9 x2', 'Plate Stabilizer Set x1']);
});

test('+ then Remove on the same line removes it without a failed request', async ({ page }) => {
  const drawer = await drawerWithParts(page);
  const failed: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
  });
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await drawer.getByRole('link', { name: 'Remove Puller Pair', exact: true }).click();
  await expect(drawer.locator('.cart-line')).toHaveCount(2);
  // Focus moves to the next line instead of falling to the page.
  await expect(drawer.getByRole('link', { name: 'Switch Tester 9', exact: true })).toBeFocused();
  await page.waitForTimeout(600); // past the stepper's wait: nothing else is sent
  await expect.poll(() => serverCart(page)).toEqual(['Switch Tester 9 x1', 'Plate Stabilizer Set x1']);
  expect(failed).toEqual([]);
});

test('+ then View cart straight away shows the new amount', async ({ page }) => {
  const drawer = await drawerWithParts(page);
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await drawer.getByRole('link', { name: 'View cart' }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByRole('main').getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('2');
  expect(await serverCart(page)).toContain('Puller Pair x2');
});

test('+ then Check out straight away checks out the new amount', async ({ page }) => {
  const drawer = await drawerWithParts(page);
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await drawer.getByRole('button', { name: 'Check out' }).click();
  await expect(page).toHaveURL(/\/pages\/demo-checkout/);
  expect(await serverCart(page)).toContain('Puller Pair x2');
});

test('+ then Close and reload keeps the new amount', async ({ page }) => {
  const drawer = await drawerWithParts(page);
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await drawer.getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect.poll(() => serverCart(page)).toContain('Puller Pair x2');
  await page.locator('#CartLink').click();
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('2');
});

test('+ then Close and reload keeps the new amount even when the change lands after the next page renders', async ({ page }) => {
  const drawer = await drawerWithParts(page);
  // On the live demo each request can reach another server instance: the change sent by the page
  // that leaves can land after the next page has drawn its cart from the old cookie. Here the next
  // page takes 200 ms to arrive (as over a real network, so the old page is still running when its
  // change goes out), and the old page's cart requests are held until the new page has drawn its
  // cart, then let through.
  await page.route('**/collections/keycaps', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    await route.continue().catch(() => undefined);
  });
  let oldPage = true;
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) oldPage = false;
  });
  await page.route(/\/cart\/(change|update)\.js$/, async (route) => {
    if (oldPage) await released;
    await route.continue().catch(() => undefined);
  });
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await drawer.getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect(page.locator('#CartDrawer .cart-line')).toHaveCount(3); // the new page has drawn its cart
  release();
  await page.locator('#CartLink').click();
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('2');
  await expect(page.locator('.header .cart-count')).toHaveText('4');
  await expect.poll(() => serverCart(page)).toContain('Puller Pair x2');
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('actuate:cart-pending'))).toBeNull();
});

test('+ then Close and reload keeps the new amount when the old page’s requests never land', async ({ page }) => {
  const drawer = await drawerWithParts(page);
  // The reload cancels the change still in flight (a network error, which can come before
  // pagehide), and the keepalive request sent while leaving goes nowhere. Only the copy the old
  // page kept can carry the change over. (Playwright can't hold a keepalive request, so the
  // page's own fetch drops it.)
  let oldPage = true;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) oldPage = false;
  });
  await page.route(/\/cart\/change\.js$/, async (route) => {
    if (!oldPage) await route.continue().catch(() => undefined); // the old page's never answers
  });
  await page.evaluate(() => {
    const send = window.fetch;
    window.fetch = (input, init) =>
      init?.keepalive && String(input).endsWith('cart/update.js') ? new Promise<Response>(() => {}) : send(input, init);
  });
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await drawer.getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await page.locator('#CartLink').click();
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('2');
  await expect(page.locator('.header .cart-count')).toHaveText('4');
  expect(await serverCart(page)).toContain('Puller Pair x2');
});

test('a change that got no answer is kept: a reload after the error still applies it', async ({ page }) => {
  const drawer = await drawerWithParts(page);
  // The first try fails like a dropped connection, and the shopper stays on the page longer than
  // the moment in which a failure could still turn out to be the page leaving.
  await page.evaluate(() => {
    const send = window.fetch;
    let first = true;
    window.fetch = (input, init) => {
      if (first && String(input).endsWith('cart/change.js')) {
        first = false;
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return send(input, init);
    };
  });
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await expect(drawer.locator('[data-toast]')).toHaveText(/did not go through/);
  await expect(drawer.locator('[data-toast]')).toHaveClass(/is-visible/);
  await page.waitForTimeout(3500);
  expect(await serverCart(page)).toContain('Puller Pair x1');
  await page.reload();
  await expect.poll(() => serverCart(page)).toContain('Puller Pair x2');
  await page.locator('#CartLink').click();
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('2');
  await expect(page.locator('.header .cart-count')).toHaveText('4');
});

const OFFLINE_KEPT = "No connection right now. Your change is saved and will be sent when you're back online.";

test('offline, a change in the drawer is kept and sent when the connection is back, on the same page @engines', async ({ page, context }) => {
  const drawer = await drawerWithParts(page);
  await page.evaluate(() => ((window as { samePage?: boolean }).samePage = true));
  await context.setOffline(true);
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  // Shown on the drawer itself: a note from the page behind a modal dialog is hidden and not read out.
  await expect(drawer.locator('[data-toast]')).toHaveText(OFFLINE_KEPT);
  await expect(drawer.locator('[data-toast]')).toHaveClass(/is-visible/);
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('2');
  // The outage outlasts the window in which the next page would still apply the change.
  await page.evaluate(() => {
    const saved = JSON.parse(sessionStorage.getItem('actuate:cart-pending') || 'null');
    if (saved) sessionStorage.setItem('actuate:cart-pending', JSON.stringify({ ...saved, at: Date.now() - 60_000 }));
  });
  expect(await serverCart(page)).toContain('Puller Pair x1');
  await context.setOffline(false);
  await expect.poll(() => serverCart(page)).toContain('Puller Pair x2');
  await expect(page.locator('.header .cart-count')).toHaveText('4');
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('2');
  expect(await page.evaluate(() => (window as { samePage?: boolean }).samePage)).toBe(true);
  // Sent once it landed: going offline and back again sends nothing more.
  await page.waitForLoadState('networkidle');
  const changes: string[] = [];
  page.on('request', (request) => /cart\/(change|update)\.js/.test(request.url()) && changes.push(request.url()));
  await context.setOffline(true);
  await context.setOffline(false);
  await page.waitForTimeout(500);
  expect(changes).toEqual([]);
  // The browser reports each request made offline; that is the case under test, not a page error.
  errors.splice(0, errors.length, ...errors.filter((message) => !/Failed to load resource/.test(message)));
});

test('offline, Add to cart says so in our words, not the browser\'s @engines', async ({ page, context }) => {
  await page.goto('/products/puller-pair');
  await context.setOffline(true);
  await page.locator('.product__info').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.locator('body > [data-toast]')).toHaveText("No connection right now. Add it again when you're back online.");
  await context.setOffline(false);
  expect(await serverCart(page)).toEqual([]);
  errors.splice(0, errors.length, ...errors.filter((message) => !/Failed to load resource/.test(message)));
});

test('taps in the drawer before its script has loaded all count (slow network) @engines', async ({ page }) => {
  // cart-items.js arrives 2 s after the drawer opens, as on a slow phone connection.
  await page.route(/\/cart-items\.js(\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue().catch(() => undefined);
  });
  const drawer = await drawerWithParts(page);
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('3'); // shown at once
  await drawer.getByRole('link', { name: 'Remove Plate Stabilizer Set', exact: true }).click();
  await expect(page).toHaveURL(/\/collections\/keycaps$/); // Remove stays in the drawer
  await expect.poll(async () => (await serverCart(page)).sort(), { timeout: 10_000 }).toEqual(['Puller Pair x3', 'Switch Tester 9 x1']);
  await expect(drawer.locator('.cart-line')).toHaveCount(2);
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('3');
  await expect(page.locator('.header .cart-count')).toHaveText('4');
});

for (const [width, height, label] of [
  [750, 342, 'a phone on its side'],
  [863, 360, 'a small laptop window'],
  [683, 400, '1366×800 at 200 % zoom'],
] as const) {
  test(`on a short screen (${width}×${height}, ${label}) every line and Check out can be reached`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const drawer = await drawerWithParts(page);
    const parts = [];
    for (const line of await drawer.locator('.cart-line').all()) {
      parts.push(
        line.locator('.cart-line__title'),
        line.getByRole('spinbutton'),
        line.getByRole('button', { name: /^One more/ }),
        line.locator('.cart-line__price'),
        line.getByRole('link', { name: /^Remove/ }),
      );
    }
    parts.push(drawer.locator('.cart-total'), drawer.getByRole('button', { name: 'Check out' }));
    for (const part of parts) {
      await part.scrollIntoViewIfNeeded();
      await expect(part).toBeInViewport({ ratio: 0.9 }); // all of it, give or take a subpixel edge
    }
    // and by keyboard: focus brings Check out on screen
    const checkout = drawer.getByRole('button', { name: 'Check out' });
    await checkout.focus();
    await expect(checkout).toBeInViewport({ ratio: 1 });
  });
}

test('two variants of one product get controls with different names', async ({ page }) => {
  const product = (await (await page.request.get('/products/detent-tactile.js')).json()) as { variants: Array<{ id: number; title: string }> };
  const [first, second] = product.variants;
  await page.request.post('/cart/add.js', { data: { items: [first, second].map(({ id }) => ({ id, quantity: 1 })) } });
  await page.goto('/collections/keycaps');
  await expect(page.locator('.header .cart-count')).toHaveText('2');
  await page.locator('#CartLink').click();
  const drawer = page.getByRole('dialog', { name: 'Your cart' });
  await expect(drawer.locator('.cart-line')).toHaveCount(2);
  for (const { title } of [first, second]) {
    const name = `Detent Tactile (${title})`;
    await expect(drawer.getByRole('button', { name: `One more ${name}`, exact: true })).toHaveCount(1);
    await expect(drawer.getByRole('button', { name: `One fewer ${name}`, exact: true })).toHaveCount(1);
    await expect(drawer.getByRole('spinbutton', { name: `Quantity of ${name}`, exact: true })).toHaveCount(1);
    await expect(drawer.getByRole('link', { name: `Remove ${name}`, exact: true })).toHaveCount(1);
  }
  await drawer.getByRole('button', { name: `One more Detent Tactile (${second.title})`, exact: true }).click();
  await expect
    .poll(async () => {
      const cart = (await (await page.request.get('/cart.js')).json()) as { items: Array<{ variant_title: string; quantity: number }> };
      return cart.items.map((item) => `${item.variant_title} x${item.quantity}`);
    })
    .toEqual(expect.arrayContaining([`${first.title} x1`, `${second.title} x2`]));
});

/** Holds cart-items.js for 2 s, as on a slow phone connection. */
async function slowCartScript(page: Page) {
  await page.route(/\/cart-items\.js(\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue().catch(() => undefined);
  });
}

/** Holds a theme script back 2 s, as on a slow phone connection. */
async function lateScript(page: Page, name: 'global' | 'cart-items') {
  await page.route(new RegExp(`/${name}\\.js(\\?|$)`), async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue().catch(() => undefined);
  });
}

async function cartWithTwoPullers(page: Page) {
  const product = (await (await page.request.get('/products/puller-pair.js')).json()) as { variants: Array<{ id: number }> };
  await page.request.post('/cart/add.js', { data: { id: product.variants[0].id, quantity: 2 } });
}

type Scope = ReturnType<Page['getByRole']>;
const earlyActs = [
  ['+', (scope: Scope) => scope.getByRole('button', { name: 'One more Puller Pair' }).click(), 3],
  ['−', (scope: Scope) => scope.getByRole('button', { name: 'One fewer Puller Pair' }).click(), 1],
  [
    'a typed amount',
    async (scope: Scope) => {
      const box = scope.getByRole('spinbutton', { name: /Quantity of Puller Pair/ });
      await box.fill('4');
      await box.press('Tab');
    },
    4,
  ],
] as const;

for (const late of ['global', 'cart-items'] as const) {
  for (const [how, act, quantity] of earlyActs) {
    test(`on the cart page, ${how} before ${late}.js has run counts @engines`, async ({ page }) => {
      await cartWithTwoPullers(page);
      await lateScript(page, late);
      await page.goto('/cart', { waitUntil: 'commit' });
      const main = page.getByRole('main');
      await act(main);
      await expect(main.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue(String(quantity));
      await expect.poll(() => serverCart(page), { timeout: 10_000 }).toEqual([`Puller Pair x${quantity}`]);
      await expect(page.locator('.header .cart-count')).toHaveText(String(quantity));
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.reload();
      await expect(main.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue(String(quantity));
    });
  }
}

test('the Cart link tapped before global.js has run, then +, counts (drawer or cart page) @engines', async ({ page }) => {
  await cartWithTwoPullers(page);
  await lateScript(page, 'global');
  await page.goto('/products/detent-tactile', { waitUntil: 'commit' });
  await page.locator('#CartLink').click(); // before global.js: a plain link to /cart
  const drawer = page.getByRole('dialog', { name: 'Your cart' });
  const scope = (await drawer.isVisible()) ? drawer : page.getByRole('main');
  await scope.getByRole('button', { name: 'One more Puller Pair' }).click();
  await expect.poll(() => serverCart(page), { timeout: 10_000 }).toEqual(['Puller Pair x3']);
  await expect(page.locator('.header .cart-count')).toHaveText('3');
});

test('in the drawer, an amount typed before cart-items.js has run counts @engines', async ({ page }) => {
  await lateScript(page, 'cart-items');
  const drawer = await drawerWithParts(page);
  const box = drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ });
  await box.fill('4');
  await box.press('Tab');
  await expect.poll(async () => (await serverCart(page)).sort(), { timeout: 10_000 }).toEqual(['Plate Stabilizer Set x1', 'Puller Pair x4', 'Switch Tester 9 x1']);
  await expect(page.locator('.header .cart-count')).toHaveText('6');
  await expect(box).toHaveValue('4');
});

test('+ tapped at once in the drawer that Add to cart opened counts, with the cart script still on its way @engines', async ({ page }) => {
  await slowCartScript(page);
  await page.goto('/products/puller-pair');
  await page.locator('.product__info product-form').getByRole('button', { name: 'Add to cart' }).click();
  const drawer = page.getByRole('dialog', { name: 'Your cart' });
  await drawer.getByRole('button', { name: 'One more Puller Pair' }).click();
  await expect(drawer.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('2');
  await expect.poll(() => serverCart(page), { timeout: 10_000 }).toEqual(['Puller Pair x2']);
  await expect(page.locator('.header .cart-count')).toHaveText('2');
});

test('+ tapped at once on the cart page counts, with the cart script still on its way @engines', async ({ page }) => {
  const product = (await (await page.request.get('/products/puller-pair.js')).json()) as { variants: Array<{ id: number }> };
  await page.request.post('/cart/add.js', { data: { id: product.variants[0].id, quantity: 1 } });
  await slowCartScript(page);
  await page.goto('/cart');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'One more Puller Pair' }).click();
  await expect(main.getByRole('spinbutton', { name: /Quantity of Puller Pair/ })).toHaveValue('2');
  await expect.poll(() => serverCart(page), { timeout: 10_000 }).toEqual(['Puller Pair x2']);
  await expect(page.locator('.header .cart-count')).toHaveText('2');
});

test('the item count above the cart page heading follows + − and Remove', async ({ page }) => {
  const product = (await (await page.request.get('/products/puller-pair.js')).json()) as { variants: Array<{ id: number }> };
  await page.request.post('/cart/add.js', { data: { id: product.variants[0].id, quantity: 1 } });
  await page.goto('/cart');
  const main = page.getByRole('main');
  const count = main.locator('.section-head', { has: page.locator('#CartPageTitle') }).locator('.section-head__meta');
  await expect(count).toHaveText('1 item in your cart');
  await main.getByRole('button', { name: 'One more Puller Pair' }).click();
  await main.getByRole('button', { name: 'One more Puller Pair' }).click();
  await expect(count).toHaveText('3 items in your cart');
  await main.getByRole('button', { name: 'One fewer Puller Pair' }).click();
  await expect(count).toHaveText('2 items in your cart');
  await expect.poll(() => serverCart(page)).toEqual(['Puller Pair x2']);
  await main.getByRole('link', { name: 'Remove Puller Pair', exact: true }).click();
  await expect(main.getByText('Your cart is empty')).toBeVisible();
  await expect(count).toBeHidden();
});
