# Actuate

**A Shopify Online Store 2.0 theme for mechanical keyboard shops, with real 3D: a scroll-driven exploded view, a build-your-board configurator, type-to-test keys, and Shopify's own 3D product media with AR.**

Live demo (demo store "Tilde Works"): https://actuate-sthbibek.vercel.app · Download the theme: [`/actuate-theme.zip`](https://actuate-sthbibek.vercel.app/actuate-theme.zip)

![Actuate: the exploded-view hero on desktop and a product page on a phone](docs/actuate.webp)

The demo is the real `theme/` folder rendered outside Shopify by a small Liquid runner. The same folder installs on any Shopify store and passes Theme Check.

> **Portfolio demo.** Tilde Works is a made-up shop. Its boards, prices, specs and reviews show how the theme lays out real data; nothing is for sale and the reviews say so on the page.

## What it is

- A complete theme: `layout/`, JSON templates for every storefront page, a `gift_card.liquid` page with the code, a QR code and Apple Wallet, header and footer section groups, 34 sections (including Featured product and Custom Liquid), 26 snippets, `en.default.json` plus schema translations, four colour schemes and three font settings from Shopify's font library.
- Keyboard data comes from product metafields in the `keeb` namespace (layout, key count, mount, plate, case, weight, typing angle, connectivity, hot-swap; keycap profile and material; switch type, travel, actuation point and force, bottom-out force, bump position, sound profile). Every section falls back cleanly when a product has none, so desk mats, cables and tools look right too.
- Real 3D, and only where it helps. Every board, keycap set and switch is a procedural model written in TypeScript (`src/three/`). The same code renders the product photos, so the poster a shopper sees first and the live scene behind it are the same camera and the same look.
- Real OS 2.0 patterns: Section Rendering API for the cart drawer, the header count and the filters; `{% form 'product' %}`; `collection.filters` with Shopify filter URLs; predictive search through `/search/suggest`; `selected_or_first_available_variant`; product recommendations; `model_viewer_tag` and Shopify XR for 3D product media and AR.
- No jQuery, no GSAP and no storefront libraries. Interactive pieces are small custom elements. The 3D is two ES modules built by esbuild: our scenes (`actuate-3d.js`, readable, 13 KB gzipped) and only the parts of three.js they use (`three.min.js`, 149 KB gzipped, named `@theme/three` in an import map). Both load in parallel by dynamic import, and only after the first scroll, touch or key press, near a stage.

## Sections

| Section | What it does |
| --- | --- |
| Exploded-view hero | Scroll to take a board apart: keycaps, switches, plate, gaskets and foam, PCB and case separate, with floating labels from tablet width up and the layer list pinned under the board on phones. Scrubbed by scroll position, never scroll-jacked |
| Build your board | Case finish, switches and keycaps as real radio groups. The 3D board, price, stock and URL follow each choice, and a live text summary says what changed. Without JavaScript each group is a GET form that reloads on the chosen variant |
| Type to test | Type on your own keyboard and each key goes down on the 3D board, with the switch you pick; the last key is read out by name |
| Inside the switch | Drag the stem through its travel; the force curve comes from the switch's metafields and marks where it actuates and bottoms out |
| Sound test | Linear, tactile and clicky sounds synthesised in the browser with WebAudio, only when asked for, and labelled as synthesised, not recordings |
| Layout sizes | 60%, 65%, 75% and TKL drawn to scale with key counts, linked to the board that has that layout |
| Compare boards | A real table: layout, mount, plate, case, weight, typing angle, connectivity, hot-swap and price |
| Keycap profiles | Cherry, SA and XDA side views row by row |
| Build guide | Numbered steps; the step on screen lights its layer on the board |
| Product information | Gallery with 3D model media ("Rotate in 3D", "View in your space" where AR works), option swatches, accelerated checkout buttons, spec sheet from metafields, pairs-with products, app and Custom Liquid blocks, sticky add bar |
| Featured product | One product anywhere on the store: its photo padded on a plate, the 3D model beside it ("Rotate in 3D", AR where it works), price, option swatches that also work without JavaScript, the buy buttons with accelerated checkout, app and Custom Liquid blocks |
| Product grid and search results | Filters (availability, price slider, layout, switch type, product type), sort, grid/list, chips, pagination, all without reloads, on collections and on search |
| Cart drawer, cart page | Free-shipping progress, cart note, quantity steppers, "small things people add"; accelerated checkout on the cart page |
| Predictive search | Combobox with keyboard navigation: suggestions, products, pages and articles |
| Gift card | Balance and expiry, the code with a copy button, Shopify's QR code at 120 px, Apple Wallet when there is a pass, print |
| Custom Liquid | A section and a block for merchants' own Liquid, like an app block |
| Also | Featured collection, reviews (with a demo note), FAQ (with FAQPage data), rich text, newsletter, announcement bar, recommendations, search, blog, article, page, contact, 404, collections list, password |

### The 3D rules

- **The poster is the LCP.** Each stage ships a responsive WebP render of the same model from the same camera. three.js replaces it only after someone has interacted and the stage is near the screen, so it never competes with the first paint or the main thread. On a product page this took Total Blocking Time from 2.8 s to 0 ms.
- **It stays a picture** with reduced motion, without WebGL, or with Save-Data. All the text (layer list, spec sheet, options) is in the HTML either way.
- Scenes pause off screen, cap the pixel ratio at 2, dispose of everything on `shopify:section:unload` and start again on `shopify:section:load`.
- The six GLBs used as product media are made by the same code and checked with the glTF validator (no errors or warnings): Datum 65 0.96 MB, Vernier 75 1.16 MB, Caliper TKL 1.20 MB, each switch about 95 KB.

## The demo runner

```mermaid
flowchart LR
  B[Browser] -->|pages| CDN[Vercel CDN<br/>s-maxage 1 h]
  CDN -->|miss| F[Hono function]
  B -->|/cart.js, /cart/*.js<br/>?sections=, /search/suggest| F
  B -->|/cdn/assets, /cdn/shop, /fonts,<br/>/vendor, zip, og.png| S[Static files on the CDN]
  F --> R[Router] --> X[Context: Liquid drops<br/>product, collection, cart, search...]
  X --> L[LiquidJS + Shopify shim<br/>tags, filters, objects]
  L --> T[theme/ bundle]
  X --> D[Tilde Works catalog<br/>data/catalog.json]
  M[npm run assets:3d] -->|procedural models| G[GLBs + WebP renders<br/>media/]
  G --> D
```

- **Runtime: Hono on Vercel**, one catch-all route around a pure router. The runner returns HTML strings and JSON; `Runner.handle(Request)` is easy to test.
- **Caching.** Pages don't depend on the visitor, so they render with an empty cart and the CDN keeps them. When the `cart` cookie holds items, the runner's `content_for_header` dispatches the theme's public `cart:refresh` event and the theme re-renders its cart sections through the Section Rendering API. The cart page and section renders that carry a cart are `private, no-store`.
- **Cookie cart.** The whole cart lives in the `cart` cookie, so any function instance can answer `/cart.js`, `/cart/add.js`, `/cart/change.js`, `/cart/update.js` and `/cart/clear.js` with Shopify's JSON shapes.
- **Data.** `data/catalog.json` is the Tilde Works catalog: 15 products, 105 variants, 4 collections and the `keeb.*` metafields. `npm run assets:3d` builds the models, renders every product photo in headless Chromium and exports the GLBs, so every picture in the demo comes from our own models. `data/content.json` holds menus, pages and the `build-notes` blog.
- **Shopify behaviour emulated**: Section Rendering API, filter URLs with counts and `range_max`, sort options, `paginate`, predictive search, recommendations, `form` tags, `model_viewer_tag`, `/products/handle.js`, sitemap, robots and per-page meta with an OG image.

### Where the shim differs from Shopify

- No theme editor: `request.design_mode` is always false and settings come from the JSON files.
- `Shopify.loadFeatures` is a stand-in. On Shopify, `model-viewer-ui` and `shopify-xr` come from Shopify; the runner loads Google's `<model-viewer>` from `/vendor/` and has no AR, so the "View in your space" button stays hidden, as it does on desktop Shopify.
- `{% stylesheet %}` and `{% javascript %}` print nothing (the theme ships asset files instead). `{% section %}`, `{% sections %}`, `{% form %}`, `{% paginate %}`, `{% style %}` and `{% layout %}` are implemented; theme blocks (`content_for`) are not, and the theme uses section blocks.
- Fonts: only Archivo and Azeret Mono are bundled, as variable fonts pinned to weights 400–700; other `font_picker` choices fall back to the generic family.
- Filters, search relevance and recommendations are simple stand-ins for Search & Discovery and Shopify's recommendation engine.
- No checkout, customer accounts, discounts or shipping rates. "Check out" lands on a page that says so, and `payment_button` and `content_for_additional_checkout_buttons` print nothing, as on a store with no accelerated payment methods.
- The gift card lives at `/gift_cards/demo` with a demo card. `shopify_asset_url` points at `/vendor/shopify/`, where a stand-in `vendor/qrcode.js` draws a labelled 120 px box instead of a real QR code.

## Install on a store

1. Download `actuate-theme.zip` from the demo, or `shopify theme push --path theme --unpublished`.
2. Create product metafield definitions in the `keeb` namespace:
   - single line text: `layout` (`65%`, `75%` or `TKL`), `mount`, `connectivity`, `case_material`, `plate`, `model_code`, `profile`, `material`, `legends`, `set_code`, `fits`, `switch_type` (`Linear`, `Tactile` or `Clicky`), `sound_profile`, `pins`, `spring`
   - integer: `key_count`, `weight_g`, `actuation_force_g`, `bottom_out_g`
   - decimal: `typing_angle`, `travel_mm`, `actuation_mm`, `bump_mm`
   - true or false: `hot_swap`
   - list of products: `pairs_with`
3. Upload each board's GLB as product media (Shopify shows it with its own 3D viewer and AR). The demo's files are in `media/models/`.
4. In Search & Discovery, add filters for availability, price, product type and the `keeb.layout` and `keeb.switch_type` metafields.
5. Create the menus, a `build-notes` blog, and pages with the `build-guide` and `contact` templates. Section settings that point at the demo's products fall back to placeholders until you choose your own.

`npm run seed:store` does steps 2 to 5 on a development store through `shopify store execute`. It is idempotent, so it can run again after the data changes.

## Run it locally

```sh
npm install
npm run dev            # http://localhost:3104, reloads theme edits
npm test               # Vitest: runner, cart API, filters, section rendering, shim, theme logic
npm run test:e2e       # Playwright, desktop and phone
npm run theme:check    # Shopify CLI 5.2.8 Theme Check
npm run build          # catalog, theme bundle, CDN assets, theme zip
npm run assets:3d      # rebuild the three.js bundle, the product renders and the GLBs
```

No secrets. `.env.example` lists the optional `PORT` and `DEV_HTTPS` (serve the dev runner over https for Lighthouse). Theme schemas are written in English and moved to translation keys with `npm run theme:i18n`.

## Quality

Lighthouse 13.4, mobile, on a local production build served over https, December 2026 (to be re-run on the live demo after deploy):

| Page | Performance | Accessibility | Best practices | SEO | LCP | TBT | CLS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Home | 97 | 100 | 100 | 100 | 2.5 s | 0 ms | 0 |
| Collection | 98 | 100 | 100 | 100 | 2.3 s | 0 ms | 0 |
| Product (board) | 98 | 100 | 100 | 100 | 2.2 s | 0 ms | 0 |
| Product (switch) | 99 | 100 | 100 | 100 | 2.0 s | 0 ms | 0 |
| Build guide | 99 | 100 | 100 | 100 | 2.0 s | 0 ms | 0 |
| Article | 98 | 100 | 100 | 100 | 2.3 s | 0 ms | 0 |

- Cart and search score 98–99/100/100 with SEO 66, only because `robots.txt` keeps crawlers off `/cart` and `/search`, as Shopify's default does. The gift card scores 99/100/100 with SEO 63 because it is `noindex` on purpose.
- Desktop (Lighthouse desktop preset): home, collection and product all 100/100/100/100, CLS 0, TBT 0.
- Every tap target is at least 24 × 24 px at 390 px wide (WCAG 2.5.8), checked on home, collection, product, search, cart, gift card and the build guide.
- Theme Check: no offenses.
- Playwright on desktop Chrome and a Pixel 7: the buy journey, sold-out builds, the sticky add bar, type-to-test, the price slider, predictive search, sorting search results, the gift card, the cookie cart, and three 3D passes (reduced motion never loads three.js, no WebGL keeps every poster, WebGL mounts after the first interaction and follows the picker). Every test fails on any console error.
- No sideways scroll from 320 to 1920 px. Motion only animates transforms and opacity and is off with `prefers-reduced-motion`.
- CI (`.github/workflows/ci.yml`, Node 24): lint, typecheck, unit tests, build, Playwright, and Theme Check on a pinned CLI.

## Decisions and trade-offs

- **Design**: a light, precise industrial-design catalogue. Warm grey and off-white like a 1980s workstation, one signal colour (safety orange, never body text on paper), Azeret Mono for specs and labels, Archivo for display and interface, numbered sections and hairline rules like a spec sheet. Motion is "actuation": things travel, click and settle with mechanical easing. One orchestrated moment (the hero) and motion that explains something (the explode, the stem travel, the build steps); no dark gamer neon, and nothing fades up on scroll.
- **Procedural models instead of photos or downloaded models**: the boards, keycaps and switches are made in code, so every product photo and every GLB matches the live scene, each colourway is one parameter, and there is nothing to license.
- **No GSAP**: the hero is one scroll-progress value fed to the scene, and the other motion is CSS transitions or a few lines of `requestAnimationFrame`.
- **Shopify's own 3D media** on the product page (`model_viewer_tag`, Shopify XR) instead of a custom viewer, so merchants upload a GLB like any other media and get AR on phones.
- **Forms first**: the configurator and the switch picker are native radio groups, so keyboards, screen readers and shoppers without JavaScript all get the same choices.
- **Section CSS files instead of `{% stylesheet %}`**, so a page loads only the CSS of the sections on it.
- **Synthesised switch sounds**, labelled as such, rather than recordings presented as the real switches.

## What I'd do next

Theme blocks (`blocks/`) for the product page, customer account templates, more locales, a Theme Store review pass, real switch recordings with permission, and visual regression tests.

## Credits

Every model, render and GLB is made by this project's code. three.js (MIT, licence banner kept) is bundled in `theme/assets/three.min.js`. The demo runner vendors Google's `<model-viewer>` (Apache 2.0, `public/vendor/`); Shopify loads its own. Fonts: Archivo and Azeret Mono, SIL Open Font License (`public/fonts/`).

MIT licensed. © 2026 Bibek Shrestha. https://sthbibek.com.np
