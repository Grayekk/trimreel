// Zrzuty ekranu (docs/zrzut.png – komputer, docs/zrzut-telefon.png – telefon, ciemny motyw). Wymaga: npm run fixtures
// Użycie: npm run shots [-- katalog lang]   (domyślnie docs/, pl)
import { chromium } from 'playwright-core';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { serve, ROOT } from './serve.mjs';
const OUT = process.argv[2] ? join(ROOT, process.argv[2]) : join(ROOT, 'docs');
const LANG = process.argv[3] || 'pl';
await mkdir(OUT, { recursive: true });
const { server, url } = await serve();
let browser;
for (const channel of ['chrome', 'msedge']) { try { browser = await chromium.launch({ channel }); break; } catch (e) { /* */ } }
async function shot(file, opts, fixture, a, b, scheme = 'dark') {
  const ctx = await browser.newContext(Object.assign({ serviceWorkers: 'block', colorScheme: scheme }, opts));
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('   [' + m.type() + '] ' + m.text()); });
  page.on('pageerror', e => console.log('   [pageerror] ' + e.message));
  await page.goto(url + '?lang=' + LANG);
  await page.setInputFiles('#file', join(ROOT, 'test/output/fixtures', fixture));
  await page.waitForFunction(() => window.TrimReel.S.info && window.TrimReel.timeline.thumbs.length >= 3, null, { timeout: 60000 });
  await page.evaluate(([a, b]) => {
    for (const [id, v] of [['#t-a', a], ['#t-b', b]]) { const el = document.querySelector(id); el.value = v; el.dispatchEvent(new Event('change')); }
    window.TrimReel.player.seek(14.2);
  }, [a, b]);
  await page.waitForTimeout(1200);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: join(OUT, file), fullPage: !!opts.full });
  await ctx.close();
  console.log('  ' + join(OUT, file));
}
await shot('zrzut.png', { viewport: { width: 1280, height: 860 } }, 'p1080x60.mp4', '0:08.000', '0:38.000');
await shot('zrzut-telefon.png', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'vertical.mp4', '0:01.000', '0:08.500');
if (process.argv[4] === 'all') {
  await shot('zrzut-jasny.png', { viewport: { width: 1280, height: 860 } }, 'p1080x60.mp4', '0:00.000', '1:00.000', 'light');
  await shot('zrzut-telefon-cala.png', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, full: true }, 'p720.mp4', '0:01.000', '0:08.500');
}
await browser.close(); server.close();
