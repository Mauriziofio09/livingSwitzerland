/**
 * Behaviour check for the opening shot: the camera drifts on its own, stops on the first click,
 * and stays still with prefers-reduced-motion. Also takes a phone screenshot and a German one.
 * Usage: node scripts/check-opening.ts [baseUrl]
 */
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const cam = (p: import('playwright').Page) => p.evaluate(() => window.__ls!.camera!());
const moved = (a: { lon: number; lat: number; height: number }, b: typeof a) =>
  Math.abs(a.lon - b.lon) + Math.abs(a.lat - b.lat) > 1e-5 || Math.abs(a.height - b.height) > 1;
let ok = true;
const check = (name: string, pass: boolean, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${detail}`); ok &&= pass; };

{
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(base);
  await page.waitForFunction(() => !!window.__ls?.camera, undefined, { timeout: 60_000 });
  await page.waitForTimeout(2000);
  const a = await cam(page);
  await page.waitForTimeout(4000);
  const b = await cam(page);
  check('camera drifts by itself', moved(a, b), `height ${a.height.toFixed(0)} → ${b.height.toFixed(0)} m`);
  await page.screenshot({ path: 'data/screenshots/opening-live-6s.png' });
  await page.mouse.click(800, 450);
  await page.waitForTimeout(300);
  const c = await cam(page);
  await page.waitForTimeout(3000);
  const d = await cam(page);
  check('drift stops on click', !moved(c, d));
  const veil = await page.evaluate(() => getComputedStyle(document.getElementById('veil')!).opacity);
  check('veil lifted', Number(veil) < 0.05, `opacity ${veil}`);
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, reducedMotion: 'reduce' });
  await page.goto(base);
  await page.waitForFunction(() => !!window.__ls?.camera, undefined, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const a = await cam(page);
  await page.waitForTimeout(3000);
  check('reduced motion: camera still', !moved(a, await cam(page)));
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await page.addInitScript(() => localStorage.setItem('ls.lang', 'de'));
  await page.goto(`${base}?view=openingEnd`);
  await page.waitForFunction(() => window.__ls?.ready === true, undefined, { timeout: 90_000, polling: 500 });
  await page.waitForTimeout(2500);
  const text = await page.locator('.hud-lang').textContent();
  check('German UI', text === 'English', `language button says "${text}"`);
  await page.screenshot({ path: 'data/screenshots/phone-de.png' });
  await page.close();
}
await browser.close();
process.exit(ok ? 0 : 1);
