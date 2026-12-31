/**
 * Renders public/og.png (1200x630) with the theme's own fonts and a render of our own procedural
 * Datum 65 (media/renders, made by npm run assets:3d). Run when the design changes:
 *   npx tsx scripts/og-image.ts
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const root = fileURLToPath(new URL('..', import.meta.url));
const font = (name: string) => `data:font/woff2;base64,${readFileSync(`${root}public/fonts/${name}`).toString('base64')}`;
const photo = await sharp(`${root}media/renders/datum-65-exploded.webp`).resize(600, 630, { fit: 'contain', background: '#E4E0D6' }).png().toBuffer();

const html = `<!doctype html><html><head><style>
@font-face{font-family:Archivo;src:url(${font('archivo-latin-wght.woff2')});font-weight:100 900}
@font-face{font-family:Mono;src:url(${font('azeret-mono-latin-wght.woff2')});font-weight:100 900}
html,body{margin:0;width:1200px;height:630px;background:#F1EEE7;color:#1B1712;font-family:Archivo}
.wrap{display:grid;grid-template-columns:1fr 600px;height:630px}
.copy{padding:60px 56px;display:flex;flex-direction:column;justify-content:space-between;border-right:1px solid #CDC8BD}
.top,.foot{font-family:Mono;font-size:19px;letter-spacing:.06em;text-transform:uppercase;color:#57524A;display:flex;justify-content:space-between}
.top{border-top:2px solid #1B1712;padding-top:14px}
h1{font-weight:700;font-size:132px;line-height:.9;letter-spacing:-.03em;margin:0}
h1 span{color:#E8590C}
p{font-size:36px;line-height:1.2;margin:24px 0 0;font-weight:500}
.foot{gap:24px;justify-content:flex-start;font-size:16px;white-space:nowrap}
.foot span+span{border-left:1px solid #CDC8BD;padding-left:24px}
img{width:600px;height:630px;display:block;background:#E4E0D6}
</style></head><body><div class="wrap"><div class="copy">
<div class="top"><span>Shopify theme</span><span>OS 2.0 / 3D</span></div>
<div><h1>Actuate<span>.</span></h1><p>Mechanical keyboard shops,<br>in real 3D.</p></div>
<div class="foot"><span>Demo: Tilde Works</span><span>by Bibek Shrestha</span></div>
</div><img src="data:image/png;base64,${photo.toString('base64')}" alt=""></div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'networkidle' });
const shot = await page.screenshot();
await sharp(shot).png({ palette: true, quality: 90, compressionLevel: 9 }).toFile(`${root}public/og.png`);
await browser.close();
console.log('public/og.png written');
