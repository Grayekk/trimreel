// Szybki test samego silnika w Chrome (bez interfejsu). Użycie: node tools/engine-check.mjs [fixture…]
import { chromium } from 'playwright-core';
import { join } from 'node:path';
import { writeFile, mkdir } from 'node:fs/promises';
import { serve, ROOT } from './serve.mjs';

const FIX = join(ROOT, 'test/output/fixtures');
const OUT = join(ROOT, 'test/output/engine');
await mkdir(OUT, { recursive: true });
const { server, url } = await serve();
let browser;
for (const channel of ['chrome', 'msedge']) { try { browser = await chromium.launch({ channel }); break; } catch (e) { /* */ } }
const page = await browser.newPage();
page.on('console', m => console.log('   [console.' + m.type() + '] ' + m.text()));
page.on('pageerror', e => console.log('   [pageerror] ' + e.message));
await page.goto(url + 'manifest.webmanifest');
await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'f'; document.documentElement.appendChild(i); });

async function load(name) {
  await page.setInputFiles('#f', join(FIX, name));
}
const run = (fn, arg) => page.evaluate(async ([src, arg]) => {
  const E = await import('/js/engine/index.js');
  const file = document.getElementById('f').files[0];
  const fn = new Function('E', 'file', 'arg', 'return (async () => {' + src + '})()');
  return fn(E, file, arg);
}, [fn, arg]);

async function save(name, b64) { await writeFile(join(OUT, name), Buffer.from(b64, 'base64')); }
const toB64 = `const b = new Uint8Array(await r.file.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); r.b64 = btoa(s); delete r.file;`;

const only = process.argv.slice(2);
const want = n => !only.length || only.includes(n);

for (const n of ['p720.mp4', 'p1080x60.mp4', 'vertical.mp4', 'iphone_hevc.mov', 'iphone_h264.mov', 'obs.webm', 'obs.mkv', 'xvid.mkv', 'noaudio.mp4']) {
  if (!want(n) && !want('probe')) continue;
  await load(n);
  const t = Date.now();
  const r = await run(`try { return await E.probe(file); } catch (e) { return { error: e.message, code: e.code }; }`);
  console.log('probe', n, (Date.now() - t) + 'ms', JSON.stringify(r));
}

if (want('fit')) {
  await load('p1080x60.mp4');
  const t = Date.now();
  const r = await run(`const info = await E.probe(file); const passes = [];
    const r = await E.exportFit(file, info, { start: 0, end: info.duration, limitBytes: 10e6, mute: false, volume: 1, name: 'p1080x60_discord' },
      { onPass: p => passes.push({ pass: p.pass, w: p.plan.width, h: p.plan.height, fps: p.plan.fps, v: p.plan.videoBps, prev: p.prevSize }) });
    r.passLog = passes; ${toB64} return r;`);
  console.log('fit 10MB', ((Date.now() - t) / 1000).toFixed(1) + 's', r.size, r.engine, r.passes, JSON.stringify(r.passLog));
  await save('fit.mp4', r.b64);
}
if (want('copy')) {
  await load('p720.mp4');
  const t = Date.now();
  const r = await run(`const info = await E.probe(file); const k = await E.keyframeBefore(file, info, 3.5);
    const r = await E.convert(file, info, { mode: 'copy', start: 3.5, end: 8, name: 'p720_cut' }); r.key = k; ${toB64} return r;`);
  console.log('copy', ((Date.now() - t) / 1000).toFixed(1) + 's', r.size, r.ext, r.engine, 'key', r.key);
  await save('copy.' + r.ext, r.b64);
}
if (want('vertical')) {
  await load('iphone_hevc.mov');
  const r = await run(`const info = await E.probe(file);
    const r = await E.exportFit(file, info, { start: 1, end: 6, limitBytes: 10e6, mute: false, volume: 1.8, name: 'v' }); ${toB64} return r;`);
  console.log('vertical hevc', r.size, r.engine, r.plan.width + 'x' + r.plan.height);
  await save('vertical.mp4', r.b64);
}
if (want('webm')) {
  await load('obs.webm');
  const r = await run(`const info = await E.probe(file);
    const r = await E.exportFit(file, info, { start: 0, end: 10, limitBytes: 10e6, mute: false, volume: 1, name: 'w' }); ${toB64} return r;`);
  console.log('webm', r.size, r.engine);
  await save('webm.mp4', r.b64);
}
if (want('xvid')) {
  await load('xvid.mkv');
  const t = Date.now();
  const r = await run(`const info = await E.probe(file);
    const r = await E.exportFit(file, info, { start: 1, end: 5, limitBytes: 10e6, mute: false, volume: 1, name: 'x' }); ${toB64} return r;`);
  console.log('xvid', ((Date.now() - t) / 1000).toFixed(1) + 's', r.size, r.engine, r.reason);
  await save('xvid.mp4', r.b64);
}
if (want('bars')) {
  await load('bars.mp4');
  const r = await run(`const info = await E.probe(file);
    const r = await E.convert(file, info, { mode: 'encode', start: 0, end: 3, width: 1280, height: 720, fps: null, videoBps: 4e6, audioBps: 0, mute: true, name: 'b' }); ${toB64} return r;`);
  console.log('bars', r.size, r.engine);
  await save('bars.mp4', r.b64);
  const r2 = await run(`const info = await E.probe(file);
    const r = await E.convert(file, info, { mode: 'encode', start: 0, end: 3, width: 1920, height: 1080, fps: null, videoBps: 6e6, audioBps: 0, mute: true, name: 'b' }); ${toB64} return r;`);
  await save('bars-noscale.mp4', r2.b64);

}
await browser.close(); server.close();
