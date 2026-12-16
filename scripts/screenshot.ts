/**
 * Take screenshots of named views with a real (GPU) Chromium.
 * Usage: node scripts/screenshot.ts [baseUrl] [view ...]
 * Output: data/screenshots/<view>.png (git-ignored; copy good ones to docs/ by hand).
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173/';
const views = process.argv.slice(3).length ? process.argv.slice(3) : ['openingStart', 'openingEnd', 'overview', 'zurich', 'lavaux'];
mkdirSync('data/screenshots', { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`  [${m.type()}] ${m.text().slice(0, 200)}`); });
page.on('pageerror', (e) => console.log(`  [pageerror] ${e.message}`));

for (const view of views) {
  const t0 = Date.now();
  const url = new URL(base);
  url.searchParams.set('view', view);
  await page.goto(url.toString());
  try {
    await page.waitForFunction(() => window.__ls?.ready === true, undefined, { timeout: 90_000, polling: 500 });
  } catch {
    console.log(`  ${view}: not fully loaded after 90 s, taking the picture anyway`);
  }
  await page.waitForTimeout(3000); // let the veil lift and the last tiles settle
  await page.screenshot({ path: `data/screenshots/${view}.png` });
  console.log(`${view}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
await browser.close();
