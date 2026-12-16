/**
 * Behaviour check for Milestone 2 in a real browser: sample the trains the page shows for a few seconds
 * (at 10× speed) and check that each one only moves forward and never faster than a train can.
 * Usage: node scripts/check-trains.ts [url] [speed]
 */
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173/';
const url = new URL(base);
url.searchParams.set('date', '20261216');
url.searchParams.set('t', '07:05:30');
url.searchParams.set('speed', process.argv[3] ?? '10');
url.searchParams.set('view', 'luzern');

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url.toString());
await page.waitForFunction(() => window.__ls?.ready === true, undefined, { timeout: 90_000, polling: 500 });

interface Sample { t: number; trains: { key: string; d: number; tunnel: boolean }[] }
const samples: Sample[] = [];
for (let i = 0; i < 40; i++) {
  samples.push(await page.evaluate(() => ({
    t: window.__ls!.clock!.now(),
    trains: window.__ls!.trains!().map((v) => ({ key: v.trip.key, d: v.headDist, tunnel: v.inTunnel })),
  })));
  await page.waitForTimeout(150);
}
await browser.close();

let backwards = 0, tooFast = 0, maxKmh = 0;
const seen = new Set<string>(), tunnel = new Set<string>();
for (let i = 1; i < samples.length; i++) {
  const a = samples[i - 1]!, b = samples[i]!;
  const dt = (b.t - a.t) / 1000;
  for (const tb of b.trains) {
    seen.add(tb.key);
    if (tb.tunnel) tunnel.add(tb.key);
    const ta = a.trains.find((x) => x.key === tb.key);
    if (!ta || dt <= 0) continue;
    if (tb.d < ta.d - 1e-6) backwards++;
    const kmh = ((tb.d - ta.d) / dt) * 3.6;
    maxKmh = Math.max(maxKmh, kmh);
    if (kmh > 200) tooFast++;
  }
}
console.log(`${samples.length} samples over ${((samples.at(-1)!.t - samples[0]!.t) / 1000).toFixed(0)} simulated seconds`);
console.log(`${seen.size} trains seen, ${tunnel.size} passed through a tunnel, max speed ${maxKmh.toFixed(0)} km/h`);
console.log(`backwards: ${backwards}, faster than 200 km/h: ${tooFast}, page errors: ${errors.length}`);
for (const e of errors.slice(0, 5)) console.log(`  ${e.slice(0, 200)}`);
process.exitCode = backwards || tooFast || errors.length ? 1 : 0;
