// Test w prawdziwej przeglądarce (Chrome/Edge z systemu przez playwright-core) – lista kontrolna TrimReel.
// Wszystko przez interfejs, a pliki wynikowe sprawdza zewnętrzny ffmpeg (ffmpeg-static): kodeki, wymiary, obrót, długość, dekodowanie bez błędów.
// Serwer testowy daje zwykłe nagłówki, bez COOP/COEP – tak jak GitHub Pages.
// Wymaga plików testowych: npm run fixtures. Użycie: npm run smoke [-- nazwa-testu …]
import { chromium } from 'playwright-core';
import { readFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { serve, ROOT } from './serve.mjs';

const FF = createRequire(import.meta.url)('ffmpeg-static');
const FIX = join(ROOT, 'test/output/fixtures');
const OUT = join(ROOT, 'test/output/smoke');
await mkdir(OUT, { recursive: true });
const only = process.argv.slice(2);
const want = n => !only.length || only.includes(n);

let failed = 0, passed = 0;
const ok = (cond, msg, extra) => { console.log((cond ? '  ✔ ' : '  ✖ ') + msg + (extra !== undefined ? '  [' + extra + ']' : '')); if (cond) passed++; else failed++; };

let browser;
for (const channel of ['chrome', 'msedge']) { try { browser = await chromium.launch({ channel }); console.log('przeglądarka: ' + channel + ' ' + browser.version()); break; } catch (e) { /* następna */ } }
if (!browser) browser = await chromium.launch();
const { server, url } = await serve();
const consoleErrors = [], external = [];

async function newPage(opts = {}, sw = 'block', query = '?lang=pl') {
  const ctx = await browser.newContext(Object.assign({ acceptDownloads: true, serviceWorkers: sw, viewport: { width: 1280, height: 900 } }, opts));
  const page = await ctx.newPage();
  page.on('console', m => {
    const tx = m.text();
    if ((m.type() === 'error' || m.type() === 'warning') && !/blocked by Playwright|WebCodecs → FFmpeg|Failed to load resource: net::ERR_INTERNET_DISCONNECTED/.test(tx)) consoleErrors.push(m.type() + ': ' + tx);
  });
  page.on('pageerror', e => consoleErrors.push('pageerror: ' + e.message));
  page.on('request', r => { const u = r.url(); if (!u.startsWith(url) && !/^(data|blob):/.test(u)) external.push(u); });
  if (query !== null) await page.goto(url + query);
  return { ctx, page };
}
async function open(page, name) {
  await page.setInputFiles('#file', join(FIX, name));
  return page.waitForFunction(n => {
    const S = window.TrimReel && window.TrimReel.S;
    if (S && S.info && S.name === n && document.querySelector('#loading').hidden) return { dur: S.dur, fps: S.fps, w: S.info.video.width, h: S.info.video.height, engine: S.info.engine };
    if (document.querySelector('#loading').hidden && document.querySelector('#toast').classList.contains('show') && (!S.info || S.name !== n)) return { error: document.querySelector('#toast').textContent };
    return false;
  }, name, { timeout: 180000, polling: 100 }).then(h => h.jsonValue());
}
async function setTimes(page, a, b) {
  await page.fill('#t-a', a); await page.press('#t-a', 'Enter');
  await page.fill('#t-b', b); await page.press('#t-b', 'Enter');
}
const notBusy = (page, ms = 600000) => page.waitForFunction(() => !window.TrimReel.S.busy, null, { timeout: ms, polling: 100 });
async function exportFile(page) {
  const t0 = Date.now();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 600000 }), page.click('#export')]);
  const name = dl.suggestedFilename();
  const path = join(OUT, name);
  await dl.saveAs(path);
  await notBusy(page);
  return { name, path, size: (await stat(path)).size, secs: (Date.now() - t0) / 1000 };
}
/** ffmpeg -i: strumienie, wymiary, obrót, długość + pełne dekodowanie (liczba błędów). */
function probe(path) {
  const info = spawnSync(FF, ['-hide_banner', '-i', path], { encoding: 'utf8' }).stderr;
  const dec = spawnSync(FF, ['-v', 'error', '-i', path, '-f', 'null', '-'], { encoding: 'utf8' }).stderr.trim();
  const v = /Stream #\d+:\d+[^:]*: Video: (\w+)[^\n]*?, (\d{2,5})x(\d{2,5})[^\n]*?, ([\d.]+) fps/.exec(info);
  const a = /Stream #\d+:\d+[^:]*: Audio: (\w+)[^\n]*?(\d+) Hz/.exec(info);
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(info);
  const rot = /rotation of (-?[\d.]+)/.exec(info);
  return {
    vcodec: v && v[1], w: v && +v[2], h: v && +v[3], fps: v && +v[4], acodec: a && a[1], rotation: rot ? +rot[1] : 0,
    dur: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, decodeErrors: dec ? dec.split('\n').length : 0, decodeMsg: dec.slice(0, 200)
  };
}
function firstFrameKey(path) {
  const r = spawnSync(FF, ['-hide_banner', '-i', path, '-vf', 'showinfo', '-frames:v', '1', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  return /iskey:1/.test(r);
}
const plan = page => page.evaluate(() => { const p = window.TrimReel.fitPlan(); return { w: p.width, h: p.height, fps: p.fps, status: p.status, sug: p.suggestSec, v: p.videoBps }; });

/* ============ 1. nazwa TrimReel ============ */
if (want('name')) {
  console.log('\n1. Nazwa „TrimReel” wszędzie');
  const { ctx, page } = await newPage();
  for (const lang of ['pl', 'en']) {
    await page.goto(url + '?lang=' + lang);
    const r = await page.evaluate(() => ({ title: document.title, wm: [...document.querySelectorAll('.wm')].map(e => e.textContent), alt: document.querySelector('.brand').getAttribute('aria-label'), og: document.querySelector('meta[property="og:site_name"]').content, lang: document.documentElement.lang }));
    ok(r.lang === lang && /^TrimReel /.test(r.title) && r.wm.every(x => x === 'TrimReel') && /^TrimReel /.test(r.alt) && r.og === 'TrimReel', `tytuł karty, logo, aria-label (${lang})`, r.title);
  }
  const man = JSON.parse(await readFile(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  ok(man.name === 'TrimReel' && man.short_name === 'TrimReel' && man.start_url === '/trimreel/' && man.scope === '/trimreel/', 'manifest: name, short_name, start_url, scope');
  const readme = await readFile(join(ROOT, 'README.md'), 'utf8').catch(() => '');
  ok(/^# TrimReel/m.test(readme) && !/Trimreel|TRIMREEL|Trim Reel/.test(readme.replace(/github\.com\/Grayekk\/trimreel|grayekk\.github\.io\/trimreel|\/trimreel\//g, '')), 'README: tytuł i pisownia');
  const all = (await Promise.all(['index.html', 'js/i18n.js', 'js/app.js', 'sw.js', 'logo.svg'].map(f => readFile(join(ROOT, f), 'utf8')))).join('\n');
  ok(!/Trimreel|TRIMREEL|Trim Reel|trimReel/.test(all), 'brak błędnej pisowni w plikach strony');
  await ctx.close();
}

/* ============ 2. 1080p60 60 s → ≤ 10 MB ============ */
if (want('fit')) {
  console.log('\n2. 1080p60, 60 s → Discord 10 MB');
  const { ctx, page } = await newPage();
  const o = await open(page, 'p1080x60.mp4');
  ok(o.w === 1920 && o.h === 1080 && Math.round(o.fps) === 60 && Math.round(o.dur) === 60, 'odczyt: 1920×1080, 60 kl./s, 60 s', JSON.stringify(o));
  const meta = await page.textContent('#f-meta');
  ok(/1920×1080/.test(meta) && /60 kl\./.test(meta) && /H\.264/.test(meta) && /MB/.test(meta) && /1:00/.test(meta), 'pokazuje rozdzielczość, FPS, długość, wagę i kodek', meta);
  const p = await plan(page);
  const planTxt = await page.textContent('#plan');
  ok(p.status === 'ok' && p.h <= 720, 'plan obniża rozdzielczość / FPS i mówi dlaczego', `${p.w}x${p.h}@${p.fps} · ${planTxt.replace(/\s+/g, ' ').slice(0, 140)}`);
  const r = await exportFile(page);
  const pr = probe(r.path);
  ok(r.name === 'p1080x60_discord.mp4', 'nazwa pliku: oryginał + _discord', r.name);
  ok(r.size <= 10e6, 'waga ≤ 10 MB', r.size + ' B, ' + r.secs.toFixed(1) + ' s');
  ok(pr.vcodec === 'h264' && pr.acodec === 'aac' && pr.decodeErrors === 0, 'MP4 H.264 + AAC, dekoduje się bez błędów', JSON.stringify(pr));
  ok(Math.abs(pr.dur - 60) < 0.2, 'długość 60 s', pr.dur);
  const res = await page.textContent('#result');
  ok(/✔/.test(res) && /limit/.test(res), 'komunikat o wyniku z wagą i limitem', res.replace(/\s+/g, ' ').slice(0, 120));
  await ctx.close();
}

/* ============ 3. za długi → propozycja skrócenia ============ */
if (want('long')) {
  console.log('\n3. Klip za długi na 10 MB');
  const { ctx, page } = await newPage();
  await open(page, 'long240.mp4');
  const p = await plan(page);
  const notes = await page.textContent('#fit-notes');
  ok(p.status === 'tooLong' && /za długi/.test(notes) && /Skróć do/.test(notes), 'komunikat „za długi” z przyciskiem skrócenia', notes.replace(/\s+/g, ' ').slice(0, 160));
  await page.click('[data-shorten]');
  const p2 = await plan(page);
  const len = await page.evaluate(() => window.TrimReel.S.b - window.TrimReel.S.a);
  ok(p2.status === 'ok' && Math.abs(len - p.sug) < 0.5, 'po kliknięciu „Skróć do ~X” plan jest w porządku', `${len.toFixed(1)} s, ${p2.w}x${p2.h}`);
  await ctx.close();
}

/* ============ 4. waga nigdy powyżej limitu – wymuszone drugie przejście ============ */
if (want('pass2')) {
  console.log('\n4. Drugie przejście, gdy plik wyjdzie za duży');
  const { ctx, page } = await newPage();
  await open(page, 'p1080x60.mp4');
  await setTimes(page, '0:00', '0:30');
  // planer celuje 25% ponad limit → pierwsze przejście musi wyjść za duże
  await page.evaluate(() => { window.TrimReel.E.TUNING.reserve = -0.25; });
  const passes = [];
  await page.exposeFunction('logPass', s => passes.push(s));
  await page.evaluate(() => {
    const el = document.querySelector('#prog-t');
    new MutationObserver(() => window.logPass(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
  });
  const r = await exportFile(page);
  const n = await page.evaluate(() => document.querySelector('#result').textContent);
  ok(r.size <= 10e6, 'waga ≤ 10 MB mimo celowo za dużego pierwszego przejścia', r.size + ' B');
  ok(passes.some(s => /Przejście 2/.test(s)), 'drugie przejście z niższym bitrate (komunikat)', passes.filter(s => /Przejście/.test(s))[0]);
  ok(/przejścia: [2-4]/.test(n), 'wynik podaje liczbę przejść', n.replace(/\s+/g, ' ').slice(0, 120));
  await page.evaluate(() => { window.TrimReel.E.TUNING.reserve = 0.04; });
  // inne presety
  for (const [lim, mb] of [['whatsapp', 16], ['mail', 25]]) {
    await page.check(`input[name=limit][value=${lim}]`);
    const r2 = await exportFile(page);
    ok(r2.size <= mb * 1e6, `preset ${lim}: ≤ ${mb} MB`, r2.size + ' B');
  }
  await page.check('input[name=limit][value=custom]');
  await page.fill('#custom-mb', '3'); await page.dispatchEvent('#custom-mb', 'input');
  const r3 = await exportFile(page);
  ok(r3.size <= 3e6 && r3.name === 'p1080x60_cut.mp4', 'własny limit 3 MB i nazwa _cut', r3.size + ' B, ' + r3.name);
  await page.check('input[name=limit][value=discord]');
  await ctx.close();
}

/* ============ 5–6. pion, MOV z iPhone’a, WebM/MKV z OBS ============ */
if (want('formats')) {
  console.log('\n5–6. Pionowe wideo i formaty');
  const { ctx, page } = await newPage();
  for (const [name, vertical] of [['vertical.mp4', true], ['iphone_hevc.mov', true], ['iphone_h264.mov', true], ['obs.webm', false], ['obs.mkv', false]]) {
    const o = await open(page, name);
    if (o.error) { ok(false, name + ': otwiera się', o.error); continue; }
    ok(vertical ? o.h > o.w : o.w > o.h, `${name}: otwiera się (${o.w}×${o.h}, ${Math.round(o.fps)} kl./s)`);
    const r = await exportFile(page);
    const pr = probe(r.path);
    const dispVertical = (Math.abs(pr.rotation) % 180 === 90) ? pr.w > pr.h : pr.h > pr.w;
    ok(r.size <= 10e6 && pr.vcodec === 'h264' && pr.acodec === 'aac' && pr.decodeErrors === 0 && (vertical ? dispVertical : !dispVertical),
      `${name} → MP4 ${pr.w}×${pr.h}${pr.rotation ? ' obrót ' + pr.rotation : ''}, ${vertical ? 'pion zachowany' : 'poziom'}`, `${(r.size / 1e6).toFixed(2)} MB, ${r.secs.toFixed(1)} s`);
  }
  // pion w trybie bez kodowania – metadana obrotu zostaje
  await open(page, 'vertical.mp4');
  await page.click('#tab-quick');
  const r = await exportFile(page);
  const pr = probe(r.path);
  ok(Math.abs(pr.rotation) === 90 && pr.w === 1920 && pr.h === 1080, '„Tylko przytnij” na pionowym: metadana obrotu zachowana (wyświetla się pionowo)', JSON.stringify({ w: pr.w, h: pr.h, rot: pr.rotation }));
  await ctx.close();
}

/* ============ 7. tylko przytnij ============ */
if (want('quick')) {
  console.log('\n7. „Tylko przytnij” bez ponownego kodowania');
  const { ctx, page } = await newPage();
  await open(page, 'p1080x60.mp4');
  await page.click('#tab-quick');
  await setTimes(page, '0:10.500', '0:40');
  await page.waitForFunction(() => /klatk/.test(document.querySelector('#quick-notes').textContent) && !/Szukanie/.test(document.querySelector('#quick-notes').textContent));
  const notes = await page.textContent('#quick-notes');
  ok(/Początek przesunie się|wypada na klatce kluczowej/.test(notes), 'informuje o klatce kluczowej', notes.replace(/\s+/g, ' ').slice(0, 150));
  const r = await exportFile(page);
  const pr = probe(r.path), src = probe(join(FIX, 'p1080x60.mp4'));
  ok(r.secs < 5, 'szybko', r.secs.toFixed(2) + ' s');
  ok(pr.vcodec === 'h264' && pr.w === 1920 && pr.fps === 60 && pr.decodeErrors === 0 && firstFrameKey(r.path), 'te same kodeki i parametry, pierwsza klatka kluczowa, bez błędów', JSON.stringify(pr));
  const bpsOut = r.size * 8 / pr.dur, bpsSrc = (await stat(join(FIX, 'p1080x60.mp4'))).size * 8 / src.dur;
  ok(Math.abs(bpsOut / bpsSrc - 1) < 0.1, 'bitrate jak w oryginale (bez ponownego kodowania)', (bpsOut / 1e6).toFixed(1) + ' vs ' + (bpsSrc / 1e6).toFixed(1) + ' Mb/s');
  ok(pr.dur >= 29.4 && pr.dur <= 32, 'długość od klatki kluczowej do końca', pr.dur);
  ok(r.name === 'p1080x60_cut.mp4', 'nazwa _cut', r.name);
  // WebM zostaje WebM
  await open(page, 'obs.webm');
  await setTimes(page, '0:02', '0:07');
  const r2 = await exportFile(page);
  const p2 = probe(r2.path);
  ok(/\.webm$/.test(r2.name) && p2.vcodec === 'vp9' && p2.decodeErrors === 0, 'WebM (VP9 + Opus) → WebM bez kodowania', r2.name);
  await ctx.close();
}

/* ============ 8. anulowanie ============ */
if (want('cancel')) {
  console.log('\n8. Anulowanie w trakcie');
  const { ctx, page } = await newPage();
  await open(page, 'p1080x60.mp4');
  await page.click('#tab-adv');
  await page.check('input[name=aq][value=high]');
  await page.click('#export');
  await page.waitForFunction(() => document.querySelector('#prog-bar').value >= 10, null, { timeout: 60000, polling: 50 });
  const t0 = Date.now();
  await page.click('#cancel');
  await notBusy(page, 5000);
  const dt = Date.now() - t0;
  const ping = Date.now(); await page.evaluate(() => 1 + 1); const pingMs = Date.now() - ping;
  const st = await page.evaluate(() => ({ cancelHidden: document.querySelector('#cancel').hidden, exportEnabled: !document.querySelector('#export').disabled, prog: document.querySelector('#prog').hidden, toast: document.querySelector('#toast').textContent }));
  ok(dt < 3000 && pingMs < 500 && st.cancelHidden && st.exportEnabled && st.prog, 'anulowanie kończy pracę od razu, karta odpowiada', `${dt} ms, ping ${pingMs} ms, ${st.toast}`);
  // po anulowaniu kolejny eksport działa
  await page.click('#tab-fit');
  await setTimes(page, '0:00', '0:15');
  const r = await exportFile(page);
  ok(r.size <= 10e6 && probe(r.path).decodeErrors === 0, 'po anulowaniu kolejny eksport działa', r.size + ' B');
  // anulowanie FFmpeg
  await open(page, 'xvid.mkv');
  await page.click('#export');
  await page.waitForFunction(() => /FFmpeg/.test(document.querySelector('#prog-t').textContent), null, { timeout: 60000 });
  await page.click('#cancel');
  await notBusy(page, 5000);
  ok(true, 'anulowanie w trakcie FFmpeg też kończy pracę');
  await ctx.close();
}

/* ============ 9. FFmpeg na „GitHub Pages” ============ */
if (want('ffmpeg')) {
  console.log('\n9. Zapasowy ffmpeg.wasm (nagłówki jak na GitHub Pages: bez COOP/COEP)');
  const { ctx, page } = await newPage();
  const iso = await page.evaluate(() => ({ coi: self.crossOriginIsolated, sab: typeof SharedArrayBuffer !== 'undefined' }));
  ok(iso.coi === false, 'strona NIE jest cross-origin isolated (jak GitHub Pages)', JSON.stringify(iso));
  const o = await open(page, 'xvid.mkv');
  const stage = await page.textContent('#stage-msg-t');
  ok(!o.error, 'MKV z Xvid (MPEG-4 Part 2) się otwiera', JSON.stringify(o) + ' · ' + stage);
  const notes = await page.textContent('#fit-notes');
  ok(/FFmpeg/.test(notes), 'uprzedza, że eksport zrobi FFmpeg', notes.slice(0, 100));
  const r = await exportFile(page);
  const pr = probe(r.path);
  const res = await page.textContent('#result');
  ok(r.size <= 10e6 && pr.vcodec === 'h264' && pr.acodec === 'aac' && pr.decodeErrors === 0 && /FFmpeg/.test(res), 'eksport przez FFmpeg → MP4 H.264 + AAC', `${r.size} B, ${r.secs.toFixed(1)} s`);
  await page.click('#tab-quick');
  const r2 = await exportFile(page);
  ok(probe(r2.path).decodeErrors === 0 && /\.mkv$/.test(r2.name), '„Tylko przytnij” przez FFmpeg', r2.name);
  await ctx.close();
}

/* ============ 10. PL/EN ============ */
if (want('lang')) {
  console.log('\n10. PL/EN');
  const { ctx, page } = await newPage({}, 'block', '?lang=en');
  const keys = await page.evaluate(() => {
    const { EN, M } = window.TrimReel;
    const missing = [...document.querySelectorAll('[data-i18n],[data-i18n-al],[data-i18n-title]')].flatMap(el => [el.dataset.i18n, el.dataset.i18nAl, el.dataset.i18nTitle]).filter(k => k && !(k in EN));
    const badM = Object.entries(M).filter(([, v]) => !Array.isArray(v) || v.length !== 2 || !v[0] || !v[1]).map(([k]) => k);
    return { missing: [...new Set(missing)], badM };
  });
  ok(!keys.missing.length && !keys.badM.length, 'każdy tekst ma tłumaczenie EN, każdy komunikat ma PL i EN', JSON.stringify(keys));
  const PL = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]|\b(się|jest|plik|klatk|wycisz|dźwięk|Początek|Koniec)\b/;
  const visibleText = () => page.evaluate(() => {
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const n = w.currentNode, el = n.parentElement;
      if (!n.textContent.trim() || el.closest('[hidden],noscript,script,#toast,#f-name,.result b') || el.closest('[hidden]')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      out.push(n.textContent.trim());
    }
    for (const el of document.querySelectorAll('[aria-label],[title]')) { if (el.getAttribute('aria-label')) out.push(el.getAttribute('aria-label')); if (el.getAttribute('title')) out.push(el.getAttribute('title')); }
    out.push(document.title);
    return out.join(' | ');
  });
  let txt = await visibleText();
  { const m0 = PL.exec(txt); ok(!m0, 'strona startowa po angielsku', m0 ? '„' + m0[0] + '” w: ' + txt.slice(Math.max(0, m0.index - 60), m0.index + 40) : ''); }
  await open(page, 'p1080x60.mp4');
  for (const tab of ['fit', 'quick', 'adv']) {
    await page.click('#tab-' + tab);
    await page.waitForTimeout(400);
    txt = await visibleText();
    const m = PL.exec(txt.replace(/p1080x60[^ |]*/g, ''));
    ok(!m, `zakładka ${tab} po angielsku`, m ? '„' + m[0] + '” w: ' + txt.slice(Math.max(0, m.index - 60), m.index + 40) : '');
  }
  await open(page, 'long240.mp4');
  await page.click('#tab-fit');
  txt = await visibleText();
  { const m1 = PL.exec(txt.replace(/long240[^ |]*/g, '')); ok(!m1 && /too long/.test(txt), 'komunikat „za długi” po angielsku', m1 ? m1[0] : /too long/.test(txt) ? '' : 'brak komunikatu'); }
  // przełącznik i zapamiętanie wyboru
  await page.click('.lang a[data-l=pl]');
  const plTitle = await page.title();
  await page.goto(url);
  const remembered = await page.evaluate(() => document.documentElement.lang);
  ok(/^TrimReel – przytnij/.test(plTitle) && remembered === 'pl', 'przełącznik PL/EN działa i wybór jest zapamiętany', remembered);
  await ctx.close();
}

/* ============ skróty, uchwyty, telefon ============ */
if (want('ui')) {
  console.log('\n11. Skróty klawiszowe, uchwyty osi czasu, telefon');
  const { ctx, page } = await newPage();
  await open(page, 'p720.mp4');
  const S = () => page.evaluate(() => ({ a: window.TrimReel.S.a, b: window.TrimReel.S.b, cur: window.TrimReel.S.cur, playing: window.TrimReel.player.playing }));
  await page.click('#stage'); // fokus poza polami (kliknięcie w wideo = odtwórz)
  await page.waitForTimeout(500);
  let s = await S();
  ok(s.playing, 'kliknięcie w podgląd odtwarza');
  await page.keyboard.press('Space'); await page.waitForTimeout(150);
  s = await S();
  ok(!s.playing, 'spacja – pauza');
  await page.evaluate(() => window.TrimReel.player.seek(2));
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200);
  s = await S();
  ok(Math.abs(s.cur - (2 + 1 / 30)) < 0.002, '→ = +1 klatka', s.cur.toFixed(4));
  await page.keyboard.press('Shift+ArrowRight'); await page.waitForTimeout(200);
  s = await S();
  ok(Math.abs(s.cur - (3 + 1 / 30)) < 0.002, 'Shift+→ = +1 s', s.cur.toFixed(4));
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(200);
  await page.keyboard.press('i'); await page.waitForTimeout(100);
  s = await S();
  ok(Math.abs(s.a - 3) < 0.002, 'I – początek w miejscu kursora', s.a.toFixed(3));
  await page.evaluate(() => window.TrimReel.player.seek(9.5)); await page.waitForTimeout(200);
  await page.keyboard.press('o'); await page.waitForTimeout(100);
  s = await S();
  ok(Math.abs(s.b - 9.5) < 0.002, 'O – koniec w miejscu kursora', s.b.toFixed(3));
  // odtwarzanie zaznaczenia zatrzymuje się na końcu
  await page.evaluate(() => window.TrimReel.player.seek(8.8)); await page.waitForTimeout(200);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.TrimReel.player.playing, null, { timeout: 3000 });
  await page.waitForFunction(() => !window.TrimReel.player.playing, null, { timeout: 5000 });
  s = await S();
  ok(Math.abs(s.cur - 9.5) < 0.05, 'odtwarzanie w zaznaczeniu kończy się na końcu zaznaczenia', s.cur.toFixed(3));
  // pola czasu
  await setTimes(page, '1.25', '0:07.5');
  s = await S();
  ok(Math.abs(s.a - 1.25) < 1e-6 && Math.abs(s.b - 7.5) < 1e-6, 'pola czasu do wpisania ręcznie (65.25 i m:ss.ms)');
  await page.fill('#t-len', '3'); await page.press('#t-len', 'Enter');
  s = await S();
  ok(Math.abs(s.b - 4.25) < 1e-6, 'pole „Długość”');
  // uchwyty myszą
  const box = await page.locator('#tl').boundingBox();
  const hb = await page.locator('#tl-b').boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.75, hb.y + 10, { steps: 5 }); await page.mouse.up();
  s = await S();
  ok(Math.abs(s.b - 9) < 0.15, 'przeciąganie uchwytu końca', s.b.toFixed(3));
  await page.focus('#tl-a'); await page.keyboard.press('ArrowRight');
  const a2 = (await S()).a;
  ok(Math.abs(a2 - (1.25 + 1 / 30)) < 0.01, 'uchwyt z klawiatury: → = +1 klatka', a2.toFixed(3));
  await ctx.close();

  // telefon: dotyk, 390 px
  const m = await newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await open(m.page, 'vertical.mp4');
  const overflow = await m.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(overflow <= 0, 'telefon 390 px: bez poziomego przewijania', overflow);
  const hb2 = await m.page.locator('#tl-b').boundingBox();
  ok(hb2.width >= 40, 'uchwyty pod palec (≥ 40 px)', hb2.width);
  const tb = await m.page.locator('#tl').boundingBox();
  const cdp = await m.ctx.newCDPSession(m.page);
  const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await tp('touchStart', hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
  for (let i = 1; i <= 5; i++) await tp('touchMove', hb2.x + hb2.width / 2 - i * (tb.width * 0.5) / 5, hb2.y + hb2.height / 2);
  await tp('touchEnd');
  const sb = await m.page.evaluate(() => window.TrimReel.S.b);
  ok(sb < 6.5, 'przeciąganie uchwytu palcem', sb.toFixed(2));
  const r = await exportFile(m.page);
  ok(r.size <= 10e6 && probe(r.path).h > probe(r.path).w, 'telefon: przycięcie i zmieszczenie w limicie', (r.size / 1e6).toFixed(2) + ' MB');
  await m.ctx.close();
}

/* ============ offline (Service Worker) ============ */
if (want('offline')) {
  console.log('\n12. Offline / PWA');
  const { ctx, page } = await newPage({}, 'allow');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  await ctx.setOffline(true);
  await page.reload();
  const title = await page.title();
  ok(/TrimReel/.test(title), 'strona otwiera się bez sieci', title);
  await open(page, 'p720.mp4');
  await setTimes(page, '0:01', '0:05');
  const r = await exportFile(page);
  ok(r.size > 0 && r.size <= 10e6 && probe(r.path).decodeErrors === 0, 'eksport bez sieci', r.size + ' B');
  await ctx.setOffline(false);
  await ctx.close();
}

console.log('\nZapytania poza stronę: ' + (external.length ? external.join(', ') : 'brak'));
ok(external.length === 0, 'Network: żadnych zapytań poza pliki aplikacji');
console.log('Błędy / ostrzeżenia konsoli: ' + (consoleErrors.length ? '\n   ' + [...new Set(consoleErrors)].join('\n   ') : 'brak'));
ok(consoleErrors.length === 0, 'konsola bez błędów');
console.log(`\n${passed} ✔  ${failed} ✖`);
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
