/*
  TrimReel – app.js: interfejs. Wczytywanie, podgląd, oś czasu, „Zmieść w limicie”, „Tylko przytnij”, „Zaawansowane”, eksport.
  Wideo przetwarza silnik z js/engine/ (Mediabunny + WebCodecs w Web Workerze, zapasowo ffmpeg.wasm). Nic nie jest wysyłane do sieci.
*/
import { EN, M } from './i18n.js';
import * as E from './engine/index.js';
import { Timeline } from './timeline.js';
import { Player } from './player.js';
import { fmtTime, parseTime } from './util.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PARAMS = new URLSearchParams(location.search);

/* ================= język ================= */
// ?lang=pl|en w adresie, potem zapamiętany wybór, potem język przeglądarki
function storeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function storeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* tryb prywatny / zablokowane */ } }
let LANG = (() => {
  const u = PARAMS.get('lang');
  if (u === 'pl' || u === 'en') { storeSet('trimreel-lang', u); return u; }
  const s = storeGet('trimreel-lang');
  if (s === 'pl' || s === 'en') return s;
  return /^pl\b/i.test(navigator.language || '') ? 'pl' : 'en';
})();

export function t(key, vars) {
  const m = M[key];
  let s = m ? m[LANG === 'en' ? 1 : 0] : key;
  if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
  return s;
}
const PLTXT = new WeakMap();
function applyLang() {
  document.documentElement.lang = LANG;
  for (const el of $$('[data-i18n],[data-i18n-al],[data-i18n-title],[data-i18n-ph]')) {
    if (!PLTXT.has(el)) PLTXT.set(el, { html: el.innerHTML, al: el.getAttribute('aria-label'), title: el.getAttribute('title'), ph: el.getAttribute('placeholder') });
    const pl = PLTXT.get(el), en = LANG === 'en';
    if (el.dataset.i18n) el.innerHTML = en ? (EN[el.dataset.i18n] ?? pl.html) : pl.html;
    if (el.dataset.i18nAl) el.setAttribute('aria-label', en ? (EN[el.dataset.i18nAl] ?? pl.al) : pl.al);
    if (el.dataset.i18nTitle) el.setAttribute('title', en ? (EN[el.dataset.i18nTitle] ?? pl.title) : pl.title);
    if (el.dataset.i18nPh) el.setAttribute('placeholder', en ? (EN[el.dataset.i18nPh] ?? pl.ph) : pl.ph);
  }
  if (!PLTXT.has(document)) PLTXT.set(document, { title: document.title, desc: $('meta[name=description]').content });
  const d = PLTXT.get(document);
  document.title = LANG === 'en' ? EN.title : d.title;
  $('meta[name=description]').content = LANG === 'en' ? EN.desc : d.desc;
  $$('.lang a').forEach(a => { if (a.dataset.l === LANG) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  for (const el of $$('[data-mb]')) el.textContent = nf(E.LIMITS[el.dataset.mb].mb) + ' MB';
  renderAll();
}
$$('.lang a').forEach(a => a.addEventListener('click', e => {
  e.preventDefault();
  LANG = a.dataset.l;
  storeSet('trimreel-lang', LANG);
  const u = new URL(location.href);
  u.searchParams.set('lang', LANG);
  history.replaceState(null, '', u);
  applyLang();
}));

/* ================= formatowanie ================= */
const nf = (n, d = 0) => new Intl.NumberFormat(LANG === 'en' ? 'en-US' : 'pl-PL', { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
// megabajty dziesiętne – tak jak limity (1 MB = 1 000 000 B)
function fmtBytes(b) {
  if (b == null) return '–';
  if (b < 1000) return nf(b) + ' B';
  if (b < 1e6) return nf(b / 1e3) + ' kB';
  if (b < 1e9) return nf(b / 1e6, b < 1e8 ? 2 : 1) + ' MB';
  return nf(b / 1e9, 2) + ' GB';
}
const fmtBps = b => (b >= 1e6 ? nf(b / 1e6, b >= 1e7 ? 1 : 2) + ' Mb/s' : nf(b / 1e3) + ' kb/s');
const fmtFps = f => nf(f, Math.abs(f - Math.round(f)) > 0.01 ? 2 : 0);
const fmtLen = s => (s >= 60 ? fmtTime(s, false) : nf(s, s < 10 ? 1 : 0) + ' s');
const fmtEta = s => (s >= 60 ? Math.floor(s / 60) + ' min ' + String(Math.round(s % 60)).padStart(2, '0') + ' s' : Math.max(1, Math.round(s)) + ' s');
const CODECS = { avc: 'H.264', hevc: 'HEVC (H.265)', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', aac: 'AAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', flac: 'FLAC', ac3: 'AC-3', eac3: 'E-AC-3', mpeg4: 'MPEG-4 Part 2', h264: 'H.264', pcm_s16le: 'PCM' };
const codecName = (c, internal) => {
  if (c) return CODECS[c] || String(c).toUpperCase();
  const i = String(internal || '');
  if (/MPEG4\/ISO\/(ASP|SP)|^mp4v|xvid|divx|FMP4/i.test(i)) return 'MPEG-4 Part 2';
  if (/MPEG2|mpg2/i.test(i)) return 'MPEG-2';
  return i ? i.replace(/^V_/, '') : '?';
};
const vCodec = () => S.info ? codecName(S.info.video.codec, S.info.video.internal) : '?';

let toastT = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 4200);
}
const note = (cls, icon, html) => `<p class="note ${cls}"><svg aria-hidden="true"><use href="#i-${icon}"/></svg><span>${html}</span></p>`;

/* ================= stan ================= */
const S = {
  file: null, name: '', info: null, dur: 0, fps: 30,
  a: 0, b: 0, cur: 0,
  mode: 'fit', limit: E.DEFAULT_LIMIT, customMb: 20,
  mute: false, vol: 1,
  adv: { res: 'src', fps: 'src', q: 'medium', kbps: 2500, abr: 128000 },
  key: null, keyFor: null,
  busy: false, ctrl: null, resultUrl: null, playerMode: 'none',
  thumbsCtrl: null, caps: null
};
const storedLimit = storeGet('trimreel-limit');
if (storedLimit && (E.LIMITS[storedLimit] || storedLimit === 'custom')) S.limit = storedLimit;
const storedMb = parseFloat(storeGet('trimreel-custom-mb'));
if (storedMb > 0) S.customMb = storedMb;

/* ================= podgląd i oś czasu ================= */
const player = new Player($('#video'), $('#frame'), {
  onTime: tt => { S.cur = tt; timeline.setTime(tt); renderClock(); },
  onState: p => { $('#play').classList.toggle('on', p); $('#play').setAttribute('aria-label', t(p ? 'pause' : 'play')); },
  onMode: m => { S.playerMode = m; renderStage(); }
});
const timeline = new Timeline($('#tl'), $('#tl-ruler'), {
  onSeek: (tt) => { player.pause(); player.seek(tt); },
  onRange: (a, b, which, final) => {
    setRange(a, b, { from: 'timeline' });
    player.pause();
    player.seek(which === 'a' ? a : Math.max(a, b - 1 / S.fps));
    if (final) $('#tl-' + which).setAttribute('aria-valuetext', fmtTime(which === 'a' ? a : b));
  }
});

function renderClock() {
  $('#clock').innerHTML = esc(fmtTime(S.cur)) + ' <small>/ ' + esc(fmtTime(S.dur)) + '</small>';
}
function renderStage() {
  const m = S.playerMode, msg = $('#stage-msg'), badge = $('#stage-badge');
  msg.hidden = m !== 'none';
  badge.hidden = m !== 'frames';
  if (m === 'none') $('#stage-msg-t').textContent = t('stageNone', { codec: vCodec() });
  if (m === 'frames') badge.textContent = t('stageFrames');
  $('#play').disabled = m === 'none';
}

/** Ustawia zaznaczenie (z ograniczeniem do długości filmu i minimalnej długości). */
function setRange(a, b, o = {}) {
  const min = Math.min(S.dur, Math.max(1 / S.fps, 0.1));
  a = Math.max(0, Math.min(a, S.dur - min));
  b = Math.min(S.dur, Math.max(b, a + min));
  S.a = a; S.b = b;
  if (o.from !== 'timeline') timeline.setRange(a, b);
  renderFields();
  scheduleRender();
}
function renderFields() {
  for (const [id, v] of [['#t-a', S.a], ['#t-b', S.b], ['#t-len', S.b - S.a]]) {
    const el = $(id);
    if (document.activeElement !== el) { el.value = fmtTime(v); el.classList.remove('bad'); }
  }
}
for (const [id, apply] of [
  ['#t-a', v => setRange(v, S.b)],
  ['#t-b', v => setRange(S.a, v)],
  ['#t-len', v => setRange(S.a, S.a + v)]
]) {
  const el = $(id);
  const commit = () => {
    const v = parseTime(el.value);
    if (!Number.isFinite(v) || v < 0) { el.classList.add('bad'); toast(t('badTime')); return; }
    el.classList.remove('bad');
    apply(v);
    el.value = fmtTime(id === '#t-a' ? S.a : id === '#t-b' ? S.b : S.b - S.a);
    if (id !== '#t-len') player.seek(id === '#t-a' ? S.a : Math.max(S.a, S.b - 1 / S.fps));
  };
  el.addEventListener('change', commit);
  el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(); el.select(); } });
}

/* ================= sterowanie ================= */
function togglePlay() {
  if (!S.info || S.playerMode === 'none') return;
  if (player.playing) { player.pause(); return; }
  // w zaznaczeniu – odtwarzamy do jego końca; poza nim – swobodnie
  let from = S.cur;
  if (from >= S.b - 0.02 && from <= S.b + 0.02) from = S.a;
  const inside = from >= S.a - 0.001 && from < S.b;
  if (Math.abs(from - S.cur) > 0.001) player.seek(from);
  player.play(inside ? S.b : null);
}
function step(dir, big) {
  if (!S.info) return;
  player.pause();
  const d = big ? 1 : 1 / S.fps;
  // przy krokach o klatkę celujemy w środek klatki – bez zaokrągleń do poprzedniej
  const frame = Math.round(S.cur * S.fps);
  const target = big ? S.cur + dir * d : (frame + dir) / S.fps;
  player.seek(Math.max(0, Math.min(S.dur, target)));
}
function setA() { if (!S.info) return; setRange(Math.min(S.cur, S.b - 1 / S.fps), S.b); toast(t('setADone', { t: fmtTime(S.a) })); }
function setB() { if (!S.info) return; setRange(S.a, Math.max(S.cur, S.a + 1 / S.fps)); toast(t('setBDone', { t: fmtTime(S.b) })); }
function selAll() { if (!S.info) return; setRange(0, S.dur); }

$('#play').addEventListener('click', togglePlay);
$('#f-prev').addEventListener('click', e => step(-1, e.shiftKey));
$('#f-next').addEventListener('click', e => step(1, e.shiftKey));
$('#set-a').addEventListener('click', setA);
$('#set-b').addEventListener('click', setB);
$('#sel-all').addEventListener('click', selAll);
$('#video').addEventListener('click', togglePlay);

document.addEventListener('keydown', e => {
  if (!S.info || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea' || e.target.isContentEditable) return;
  if (e.target.closest && e.target.closest('[role=tablist]') && /Arrow/.test(e.key)) return;
  const k = e.key;
  if (k === ' ' || k === 'Spacebar' || k === 'k' || k === 'K') { if (tag === 'button' && k === ' ') return; e.preventDefault(); togglePlay(); }
  else if (k === 'i' || k === 'I') { e.preventDefault(); setA(); }
  else if (k === 'o' || k === 'O') { e.preventDefault(); setB(); }
  else if (k === 'ArrowLeft') { e.preventDefault(); step(-1, e.shiftKey); }
  else if (k === 'ArrowRight') { e.preventDefault(); step(1, e.shiftKey); }
  else if (k === 'a' || k === 'A') { e.preventDefault(); selAll(); }
  else if (k === 'Home') { e.preventDefault(); player.pause(); player.seek(S.a); }
  else if (k === 'End') { e.preventDefault(); player.pause(); player.seek(S.b); }
});

/* ================= tryby (zakładki) ================= */
const TABS = ['fit', 'quick', 'adv'];
function setMode(m, focus) {
  S.mode = m;
  for (const k of TABS) {
    const tab = $('#tab-' + k), on = k === m;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $('#pane-' + k).hidden = !on;
    if (on && focus) tab.focus();
  }
  clearResult();
  renderAll();
}
TABS.forEach((k, i) => {
  const tab = $('#tab-' + k);
  tab.addEventListener('click', () => setMode(k));
  tab.addEventListener('keydown', e => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    setMode(TABS[(i + d + TABS.length) % TABS.length], true);
  });
});

/* ================= ustawienia ================= */
$$('input[name=limit]').forEach(r => {
  r.checked = r.value === S.limit;
  r.addEventListener('change', () => { S.limit = r.value; storeSet('trimreel-limit', S.limit); clearResult(); renderAll(); });
});
$('#custom-mb').value = S.customMb;
$('#custom-mb').addEventListener('input', () => {
  const v = parseFloat($('#custom-mb').value);
  if (v > 0) { S.customMb = v; storeSet('trimreel-custom-mb', String(v)); }
  clearResult(); renderAll();
});
$('#mute').addEventListener('change', () => { S.mute = $('#mute').checked; clearResult(); renderAll(); });
$('#vol').addEventListener('input', () => { S.vol = +$('#vol').value / 100; clearResult(); renderAll(); });
$('#vol-0').addEventListener('click', () => { $('#vol').value = 100; S.vol = 1; renderAll(); });
$('#a-res').addEventListener('change', () => { S.adv.res = $('#a-res').value; renderAll(); });
$('#a-fps').addEventListener('change', () => { S.adv.fps = $('#a-fps').value; renderAll(); });
$('#a-abr').addEventListener('change', () => { S.adv.abr = +$('#a-abr').value; renderAll(); });
$$('input[name=aq]').forEach(r => r.addEventListener('change', () => { S.adv.q = r.value; renderAll(); }));
$('#a-kbps').addEventListener('input', () => { const v = +$('#a-kbps').value; if (v > 0) S.adv.kbps = v; renderAll(); });

const limitBytes = () => (S.limit === 'custom' ? S.customMb : E.LIMITS[S.limit].mb) * E.MB;
const limitLabel = () => (S.limit === 'custom' ? nf(S.customMb, S.customMb % 1 ? 1 : 0) + ' MB' : (S.limit === 'mail' ? t('mail') : E.LIMITS[S.limit].name) + ' ' + nf(E.LIMITS[S.limit].mb) + ' MB');
const hasAudio = () => !!(S.info && S.info.audio);
const baseName = () => S.name.replace(/\.[^.]+$/, '') || 'video';
const suffix = () => (S.mode === 'fit' && S.limit !== 'custom' ? E.LIMITS[S.limit].suffix : '_cut');

/* ================= plan i opisy ================= */
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; renderAll(); });
}

function fitPlan() {
  const v = S.info.video;
  return E.planFit({
    duration: S.b - S.a, width: v.width, height: v.height, fps: S.fps, limitBytes: limitBytes(),
    hasAudio: hasAudio(), mute: S.mute, srcVideoBps: v.bitrate, srcCodec: v.codec
  });
}
const QLABEL = { great: 'qGreat', good: 'qGood', ok: 'qOk', low: 'qLowL' };

function renderFit() {
  const p = fitPlan(), len = S.b - S.a;
  const reasons = p.reasons.map(r => {
    if (r.type === 'fps') return t('rFps', { from: fmtFps(r.from), to: fmtFps(r.to) });
    if (r.type === 'res') return t('rRes', { from: r.from, to: r.to, bps: fmtBps(p.videoBps), bpp: nf(r.bppFrom, 3) });
    if (r.type === 'audioLo') return t('rAudio', { kbps: r.kbps });
    if (r.type === 'cap') return t('rCap', { bps: fmtBps(p.videoBps) });
    return '';
  }).filter(Boolean);
  if (!reasons.length) reasons.push(t('rNone'));
  const q = p.quality;
  $('#plan').innerHTML = `
    <div class="plan-top"><span class="plan-res">${p.width}×${p.height} <small>· ${fmtFps(p.fps)} ${esc(t('fpsU'))}</small></span>
      <span class="q ${q === 'great' || q === 'good' ? '' : q}">${esc(t(QLABEL[q]))}</span></div>
    <div class="plan-nums">
      <div><span>${esc(t('pVideo'))}</span><b>${fmtBps(p.videoBps)}</b></div>
      <div><span>${esc(t('pAudio'))}</span><b>${p.audioBps ? fmtBps(p.audioBps) : esc(t(hasAudio() ? 'pMuted' : 'pNone'))}</b></div>
      <div><span>${esc(t('pSize'))}</span><b>≤ ${fmtBytes(Math.min(p.estBytes, limitBytes()))}</b></div>
    </div>
    <ul>${reasons.map(r => '<li>' + r + '</li>').join('')}</ul>`;
  let notes = '';
  const sug = p.suggestSec;
  const cut = sug ? `<br><button type="button" class="btn small" data-shorten="${sug}">${esc(t('shortenBtn', { len: fmtLen(sug) }))}</button>` : '';
  if (p.status === 'low') notes += note('', 'warn', t('fitLow', { len: fmtLen(sug), limit: esc(limitLabel()) }) + cut);
  if (p.status === 'tooLong') notes += note('bad', 'warn', t('fitTooLong', { cur: fmtLen(len), limit: esc(limitLabel()), len: fmtLen(sug) }) + cut);
  if (p.status === 'impossible') notes += note('bad', 'warn', t('fitImpossible', { cur: fmtLen(len), limit: esc(limitLabel()), len: fmtLen(sug) }) + cut);
  if (S.info.engine === 'ffmpeg' || !S.info.video.canDecode) notes += note('info', 'info', t('willFfmpeg', { codec: vCodec() }));
  $('#fit-notes').innerHTML = notes;
  return p;
}

let keyTimer = 0;
function renderQuick() {
  let notes = '';
  const est = S.file.size * (S.b - (S.key != null && S.keyFor === S.a ? S.key : S.a)) / Math.max(0.01, S.dur);
  if (S.info.engine !== 'mediabunny') notes += note('info', 'info', t('quickFfmpeg'));
  else if (S.keyFor !== S.a) {
    notes += note('info', 'info', t('quickKeyWait'));
    clearTimeout(keyTimer);
    const want = S.a;
    keyTimer = setTimeout(async () => {
      const k = await E.keyframeBefore(S.file, S.info, want);
      if (S.a !== want) return;
      S.key = k; S.keyFor = want; renderAll();
    }, 120);
  } else if (S.key != null) {
    const diff = S.a - S.key;
    notes += diff < 0.5 / S.fps
      ? note('good', 'check', t('quickKeyExact', { t: fmtTime(S.a) }))
      : note('', 'info', t('quickKeyShift', { want: fmtTime(S.a), key: fmtTime(S.key), diff: fmtLen(diff) }));
  }
  const ext = /\.(webm)$/i.test(S.name) ? 'WebM' : /\.(mkv)$/i.test(S.name) && !/^(avc|hevc)$/.test(S.info.video.codec) ? 'MKV' : 'MP4';
  notes += note('info', 'film', t('quickSize', { size: fmtBytes(est), fmt: ext }));
  $('#quick-notes').innerHTML = notes;
}

const RES_STEPS = [2160, 1440, 1080, 720, 480, 360];
function fillAdvanced() {
  const v = S.info.video, short = Math.min(v.width, v.height);
  const res = [`<option value="src">${esc(t('optSrc'))} (${v.width}×${v.height})</option>`];
  for (const h of RES_STEPS) if (h < short) { const d = E.scaleTo(v.width, v.height, h); res.push(`<option value="${h}">${h}p (${d.width}×${d.height})</option>`); }
  $('#a-res').innerHTML = res.join('');
  if (![...$('#a-res').options].some(o => o.value === S.adv.res)) S.adv.res = 'src';
  $('#a-res').value = S.adv.res;
  const fps = [`<option value="src">${esc(t('optSrc'))} (${fmtFps(S.fps)})</option>`];
  for (const f of [60, 30, 25, 24]) if (f < S.fps - 0.5) fps.push(`<option value="${f}">${f}</option>`);
  $('#a-fps').innerHTML = fps.join('');
  if (![...$('#a-fps').options].some(o => o.value === S.adv.fps)) S.adv.fps = 'src';
  $('#a-fps').value = S.adv.fps;
  $$('input[name=aq]').forEach(r => { r.checked = r.value === S.adv.q; });
}
function advJob() {
  const v = S.info.video;
  const d = S.adv.res === 'src' ? E.scaleTo(v.width, v.height, Math.min(v.width, v.height)) : E.scaleTo(v.width, v.height, +S.adv.res);
  const fps = S.adv.fps === 'src' ? null : +S.adv.fps;
  const f = fps || S.fps;
  const videoBps = S.adv.q === 'custom' ? S.adv.kbps * 1000 : E.bpsForQuality(S.adv.q, d.width, d.height, f);
  const audioBps = hasAudio() && !S.mute ? S.adv.abr : 0;
  return { mode: 'encode', start: S.a, end: S.b, width: d.width, height: d.height, fps, videoBps, audioBps, bitrateMode: 'variable' };
}
function renderAdv() {
  $('#a-kbps-row').hidden = S.adv.q !== 'custom';
  const j = advJob();
  const est = E.estimateBytes({ duration: S.b - S.a, videoBps: j.videoBps, audioBps: j.audioBps });
  $('#adv-est').innerHTML = t('advEst', { size: fmtBytes(est), w: j.width, h: j.height, fps: fmtFps(j.fps || S.fps), bps: fmtBps(j.videoBps) });
}

function renderAudio() {
  const ha = hasAudio();
  $('#audio-box').hidden = !ha;
  $('#no-audio').hidden = ha;
  const quick = S.mode === 'quick';
  $('#vol').disabled = quick || S.mute;
  $('#vol-0').disabled = quick || S.mute;
  $('.field.vol').classList.toggle('off', quick || S.mute);
  $('#vol-o').textContent = nf(Math.round(S.vol * 100)) + '%';
  $('#vol').style.setProperty('--p', (S.vol / 2 * 100) + '%');
  $('#vol-hint').textContent = quick ? t('volQuick') : S.vol > 1 && !S.mute ? t('volBoost') : '';
}

function renderExportBtn() {
  const label = S.mode === 'fit' ? t('exportFitL', { limit: limitLabel() }) : S.mode === 'quick' ? t('exportQuick') : t('exportAdv');
  $('#export-t').textContent = label;
  let dis = S.busy || !S.info;
  if (S.info && S.mode === 'fit' && fitPlan().status === 'impossible') dis = true;
  $('#export').disabled = dis;
  $('#cancel').hidden = !S.busy;
  if (S.info && !S.busy) $('#sum').textContent = t('outName', { name: baseName() + suffix() + '.' + (S.mode === 'quick' ? quickExt() : 'mp4'), len: fmtLen(S.b - S.a) });
  else if (!S.busy) $('#sum').textContent = '';
}
const quickExt = () => (/\.webm$/i.test(S.name) ? 'webm' : /\.mkv$/i.test(S.name) && !/^(avc|hevc)$/.test(S.info.video.codec) ? 'mkv' : 'mp4');

function renderAll() {
  if (!S.info) { renderExportBtn(); return; }
  $('#custom-row').hidden = S.limit !== 'custom';
  if (S.mode === 'fit') renderFit();
  if (S.mode === 'quick') renderQuick();
  if (S.mode === 'adv') renderAdv();
  renderAudio();
  renderExportBtn();
  renderClock();
  renderStage();
  renderFileMeta();
}

$('#panel').addEventListener('click', e => {
  const b = e.target.closest('[data-shorten]');
  if (!b) return;
  const len = +b.dataset.shorten;
  setRange(S.a, Math.min(S.dur, S.a + len));
  toast(t('shortened', { len: fmtLen(S.b - S.a) }));
});

/* ================= wczytywanie ================= */
const BIG = 2e9;
function renderFileMeta() {
  if (!S.info) return;
  const v = S.info.video, a = S.info.audio;
  const parts = [v.width + '×' + v.height, fmtFps(S.fps) + ' ' + t('fpsU'), fmtTime(S.dur, false), fmtBytes(S.file.size), vCodec() + (a ? ' / ' + codecName(a.codec) : ' / ' + t('noAudioShort'))];
  $('#f-meta').textContent = parts.join(' · ');
}

async function openFile(file) {
  if (!file) return;
  if (S.busy) { toast(t('busyOpen')); return; }
  if (!/\.(mp4|m4v|mov|webm|mkv)$/i.test(file.name) && !/^video\//.test(file.type)) { toast(t('errType', { name: file.name })); return; }
  if (S.thumbsCtrl) S.thumbsCtrl.abort();
  player.unload();
  clearResult();
  $('#loading').hidden = false;
  $('#load-t').textContent = t('loadRead');
  $('#load-s').textContent = file.name + ' · ' + fmtBytes(file.size);
  let info;
  try {
    info = await E.probe(file, {
      onStatus: s => {
        if (s === 'ffmpeg') $('#load-t').textContent = t('loadFfmpeg');
        if (s === 'load') $('#load-s').textContent = t('loadFfmpegS');
      }
    });
    if (!(info.duration > 0)) throw Object.assign(new Error('duration'), { code: 'unsupported' });
  } catch (e) {
    console.warn('TrimReel: probe', e);
    $('#loading').hidden = true;
    toast(e.code === 'novideo' ? t('errNoVideo', { name: file.name }) : t('errOpen', { name: file.name }));
    return;
  }
  if (!S.caps) S.caps = await E.capabilities();
  S.file = file; S.name = file.name; S.info = info;
  S.dur = info.duration; S.fps = info.video.fps > 0 ? Math.min(240, info.video.fps) : 30;
  S.cur = 0; S.key = null; S.keyFor = null;
  document.body.classList.add('has-file');
  $('#loading').hidden = true;
  $('#file-bar').hidden = false; $('#editor').hidden = false; $('#panel').hidden = false;
  $('#f-name').textContent = file.name;
  // ostrzeżenia o pliku
  let fn = '';
  if (file.size > BIG) fn += note('', 'warn', t('bigFile', { size: fmtBytes(file.size) }));
  if (info.video.hdr) fn += note('info', 'info', t('hdr'));
  if (!S.caps.avc) fn += note('info', 'info', t('noAvc'));
  $('#file-notes').innerHTML = fn;
  timeline.setDuration(S.dur, S.fps);
  setRange(0, S.dur);
  fillAdvanced();
  renderAll();
  player.load(file, { duration: S.dur, fps: S.fps, canDecode: info.engine === 'mediabunny' && info.video.canDecode },
    (tt, w) => E.frameAt(file, tt + info.start, w));
  loadThumbs();
  $('#editor').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

async function loadThumbs() {
  if (!S.info || S.info.engine !== 'mediabunny' || !S.info.video.canDecode) return;
  const ctrl = new AbortController();
  S.thumbsCtrl = ctrl;
  const file = S.file, info = S.info;
  const v = info.video;
  const slots = timeline.thumbSlots(v.width / v.height);
  const times = slots.times.map(x => Math.min(x, S.dur - 0.01) + info.start);
  try {
    await E.thumbnails(file, times, slots.width, slots.height, it => {
      if (S.file !== file || ctrl.signal.aborted) { it.bmp.close(); return; }
      timeline.addThumb(it.t - info.start, it.bmp);
    }, ctrl.signal);
  } catch (e) { if (e.name !== 'AbortError') console.warn('TrimReel: thumbnails', e); }
}

$('#pick').addEventListener('click', () => $('#file').click());
$('#pick2').addEventListener('click', () => $('#file').click());
$('#drop').addEventListener('click', e => { if (!e.target.closest('button')) $('#file').click(); });
$('#file').addEventListener('change', () => { const f = $('#file').files[0]; $('#file').value = ''; openFile(f); });

// przeciągnij i upuść – na całą stronę
let dragN = 0;
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dragN++; $('#drop-overlay').hidden = false; });
addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
addEventListener('dragleave', e => { if (!hasFiles(e)) return; dragN = Math.max(0, dragN - 1); if (!dragN) $('#drop-overlay').hidden = true; });
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragN = 0; $('#drop-overlay').hidden = true;
  openFile(e.dataTransfer.files[0]);
});

/* ================= eksport ================= */
function clearResult() {
  if (S.busy) return;
  $('#result').hidden = true;
}
function download(file) {
  if (S.resultUrl) URL.revokeObjectURL(S.resultUrl);
  S.resultUrl = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = S.resultUrl; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
}

const prog = {
  start() { this.t0 = performance.now(); this.passT0 = this.t0; this.rate = null; this.lastEta = 0; $('#prog').hidden = false; this.set(0); $('#prog-eta').textContent = ''; },
  pass() { this.passT0 = performance.now(); this.rate = null; },
  set(p) {
    const pct = Math.max(0, Math.min(100, Math.floor(p * 100)));
    $('#prog-bar').value = pct; $('#prog-p').textContent = pct + '%';
    const el = (performance.now() - this.passT0) / 1000;
    if (p > 0.03 && el > 1) {
      const r = p / el;
      this.rate = this.rate ? this.rate * 0.8 + r * 0.2 : r;
      const eta = (1 - p) / this.rate;
      if (performance.now() - this.lastEta > 500) { this.lastEta = performance.now(); $('#prog-eta').textContent = t('eta', { t: fmtEta(eta) }); }
    }
  },
  text(s) { $('#prog-t').textContent = s; },
  end() { $('#prog').hidden = true; }
};

async function doExport() {
  if (S.busy || !S.info) return;
  player.pause();
  S.busy = true; S.ctrl = new AbortController();
  $('#result').hidden = true;
  renderExportBtn();
  $('#sum').textContent = '';
  prog.start();
  const t0 = performance.now();
  const name = baseName() + suffix();
  const mute = S.mute || !hasAudio();
  let engineNote = '';
  const onStatus = (s, reason) => {
    if (s === 'load') prog.text(t('progLoadFfmpeg'));
    if (s === 'ffmpeg') { engineNote = reason; prog.text(t('progFfmpeg')); }
  };
  let pass = 1;
  try {
    let r;
    if (S.mode === 'fit') {
      r = await E.exportFit(S.file, S.info, { start: S.a, end: S.b, limitBytes: limitBytes(), mute, volume: S.vol, name }, {
        signal: S.ctrl.signal, onStatus,
        onPass: ({ pass: n, plan, prevSize }) => {
          pass = n; prog.pass(); prog.set(0);
          prog.text(n === 1 ? t('progPass1', { w: plan.width, h: plan.height, fps: fmtFps(plan.fps) })
            : t('progPassN', { n, size: fmtBytes(prevSize), limit: fmtBytes(limitBytes()), bps: fmtBps(plan.videoBps) }));
        },
        onProgress: p => prog.set(p)
      });
    } else if (S.mode === 'quick') {
      prog.text(t('progCopy'));
      r = await E.convert(S.file, S.info, { mode: 'copy', start: S.a, end: S.b, mute, name }, { signal: S.ctrl.signal, onStatus, onProgress: p => prog.set(p) });
    } else {
      const j = Object.assign(advJob(), { mute, volume: S.vol, name });
      prog.text(t('progEncode', { w: j.width, h: j.height }));
      r = await E.convert(S.file, S.info, j, { signal: S.ctrl.signal, onStatus, onProgress: p => prog.set(p) });
    }
    prog.set(1);
    download(r.file);
    const secs = (performance.now() - t0) / 1000;
    const eng = r.engine === 'ffmpeg' ? 'FFmpeg' : 'WebCodecs';
    let html = '<b>' + esc(r.file.name) + '</b>';
    if (S.mode === 'fit') html += esc(t('resFit', { size: fmtBytes(r.size), limit: fmtBytes(limitBytes()), passes: r.passes, w: r.plan.width, h: r.plan.height }));
    else html += esc(t('resOther', { size: fmtBytes(r.size) }));
    if (S.mode === 'quick' && r.actualStart != null && S.a - r.actualStart > 0.5 / S.fps) html += '<br>' + esc(t('resKey', { t: fmtTime(r.actualStart) }));
    html += '<br>' + esc(t('resTime', { s: nf(secs, 1), eng }));
    html += ` · <a href="${S.resultUrl}" download="${esc(r.file.name)}">${esc(t('again'))}</a>`;
    $('#result').className = 'result'; $('#result').innerHTML = html; $('#result').hidden = false;
    toast(t('done', { name: r.file.name }));
    if (engineNote) console.info('TrimReel: FFmpeg (' + engineNote + ')');
  } catch (e) {
    if (e.name === 'AbortError') { toast(t('cancelled')); }
    else {
      console.error('TrimReel: export', e);
      const msg = e.code === 'toobig' ? t('errTooBig', { limit: limitLabel() }) : e.code === 'impossible' ? t('errImpossible') : t('errExport') + (e.message ? ' (' + e.message + ')' : '');
      $('#result').className = 'result bad'; $('#result').innerHTML = esc(msg); $('#result').hidden = false;
    }
  } finally {
    S.busy = false; S.ctrl = null;
    prog.end();
    renderAll();
  }
}
$('#export').addEventListener('click', doExport);
$('#cancel').addEventListener('click', () => {
  if (!S.ctrl) return;
  S.ctrl.abort();
  E.cancelJob();
  prog.text(t('cancelling'));
});
addEventListener('beforeunload', e => { if (S.busy) { e.preventDefault(); e.returnValue = ''; } });

/* ================= start ================= */
applyLang();
setMode('fit');
E.cleanup();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
// PWA: plik otwarty z systemu („Otwórz za pomocą”)
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async p => { if (p.files && p.files.length) openFile(await p.files[0].getFile()); });
}

// do testów automatycznych (tools/smoke.mjs)
window.TrimReel = { S, E, player, timeline, EN, M, t, lang: () => LANG, openFile, fitPlan };
