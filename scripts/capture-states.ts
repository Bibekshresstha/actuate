/**
 * Screenshots of the key states at 390x844 and 1366x900 for review:
 * npx tsx scripts/capture-states.ts   (dev server on :3104)
 */
import { mkdirSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';

const base = process.env.BASE ?? 'http://localhost:3104';
const out = process.env.OUT ?? '.verify/states';
mkdirSync(out, { recursive: true });

type State = { name: string; path: string; run?: (page: Page, phone: boolean) => Promise<void>; full?: boolean };
const into = (selector: string) => async (page: Page) => {
  await page.locator(selector).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
};

const choose = (option: string, value: string) => async (page: Page) => {
  const group = page.locator('.product__info variant-picker').getByRole('group', { name: new RegExp(`^${option}`) });
  await group.locator('label', { hasText: value }).click();
};

const states: State[] = [
  { name: 'home', path: '/', full: true },
  { name: 'hero-exploded', path: '/', run: async (page) => { await page.mouse.wheel(0, 700); await page.waitForTimeout(1200); } },
  {
    name: 'collection-filters',
    path: '/collections/all?filter.p.m.keeb.layout=65%25&filter.p.m.keeb.layout=TKL',
    run: async (page, phone) => {
      if (phone) await page.getByRole('button', { name: /^Filter/ }).click();
      await page.waitForTimeout(500);
    },
  },
  { name: 'product', path: '/products/datum-65', run: async (page) => { await page.waitForTimeout(1500); } },
  {
    name: 'product-configured',
    path: '/products/datum-65',
    run: async (page) => {
      await choose('Case finish', 'Graphite')(page);
      await choose('Keycaps', 'Signal')(page);
      await page.waitForTimeout(1500);
    },
  },
  { name: 'product-full', path: '/products/vernier-75', full: true },
  { name: 'switch', path: '/products/detent-tactile', full: true },
  {
    name: 'cart-drawer',
    path: '/products/ferrule-linear',
    run: async (page) => {
      await page.locator('.product__info product-form').getByRole('button', { name: 'Add to cart' }).click();
      await page.locator('#CartDrawer .cart-line').first().waitFor();
      await page.waitForTimeout(600);
    },
  },
  {
    name: 'type-test',
    path: '/',
    run: async (page) => {
      const test = page.locator('type-test');
      await test.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1200);
      const field = test.getByRole('textbox');
      await field.click();
      await field.press('KeyK');
      await page.waitForTimeout(400);
    },
  },
  { name: 'cutaway', path: '/', run: into('switch-cutaway') },
  { name: 'layouts', path: '/', run: into('[id$="__layouts"]') },
  { name: 'compare', path: '/', run: into('[id$="__compare"]') },
  { name: 'profiles', path: '/', run: into('[id$="__profiles"]') },
  { name: 'build-guide', path: '/pages/build-guide', full: true },
  { name: 'cart', path: '/cart' },
  { name: 'search', path: '/', run: async (page) => { await page.getByRole('link', { name: 'Search the shop' }).click(); await page.getByRole('combobox').pressSequentially('tact', { delay: 30 }); await page.waitForTimeout(800); } },
];

const browser = await chromium.launch();
const errors: string[] = [];
const only = process.argv.slice(2);
for (const state of states.filter((s) => !only.length || only.includes(s.name))) {
  for (const [width, height] of [
    [390, 844],
    [1366, 900],
  ]) {
    const phone = width < 700;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1 });
    page.on('pageerror', (error) => errors.push(`${state.name}@${width}: ${error.message}`));
    page.on('console', (message) => message.type() === 'error' && errors.push(`${state.name}@${width}: ${message.text()}`));
    await page.goto(`${base}${state.path}`, { waitUntil: 'networkidle' });
    if (state.full) {
      for (let y = 0; y < (await page.evaluate(() => document.body.scrollHeight)); y += 600) {
        await page.evaluate((top) => window.scrollTo(0, top), y);
        await page.waitForTimeout(90);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(400);
    }
    await state.run?.(page, phone);
    const file = `${out}/${state.name}-${width}.png`;
    await page.screenshot({ path: file, fullPage: Boolean(state.full) });
    console.log(file);
    await page.close();
  }
}
await browser.close();
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console: no errors');
