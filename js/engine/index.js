/*
  TrimReel engine – index.js: publiczne API silnika wideo (główny wątek). Opis: js/engine/README.md
  Rozbudowany silnik WaveCut (ten sam protokół workera, przerywanie przez AbortSignal, leniwy FFmpeg) – bez zależności od interfejsu.

    probe(file)                               → informacje o pliku (Mediabunny; zapasowo ffmpeg.wasm)
    thumbnails(file, times, w, h, onThumb)    → miniatury na oś czasu (ImageBitmap)
    frameAt(file, t, width)                   → jedna klatka (gdy <video> nie umie odtworzyć pliku)
    keyframeBefore(file, info, t)             → klatka kluczowa ≤ t (cięcie bez ponownego kodowania)
    convert(file, info, job, o)               → { file, size, ext, mime, engine }   (WebCodecs; zapasowo ffmpeg.wasm)
    exportFit(file, info, fit, o)             → jak convert + plan, liczba przejść; plik ZAWSZE ≤ limitu
    capabilities()                            → { avc, aac }
*/
import { planFit, nextPassBps } from './planner.js';
export * from './planner.js';

/* ---------------- workery ---------------- */
// Dwa kanały: 'ui' (informacje, miniatury, klatki) i 'job' (eksport). „Anuluj” zamyka tylko worker eksportu.
function channel(name) {
  let worker = null, seq = 0;
  const pending = new Map();
  const get = () => {
    if (worker) return worker;
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'trimreel-' + name });
    worker.onmessage = ev => {
      const { id, ok, r, error, code, progress, item } = ev.data;
      const p = pending.get(id);
      if (!p) { if (item && item.bmp) item.bmp.close(); return; }
      if (progress !== undefined) { p.onProgress && p.onProgress(progress); return; }
      if (item !== undefined) { if (p.onItem) p.onItem(item); else if (item.bmp) item.bmp.close(); return; }
      pending.delete(id);
      if (ok) p.resolve(r); else p.reject(Object.assign(new Error(error), { code }));
    };
    worker.onerror = ev => {
      ev.preventDefault && ev.preventDefault();
      const err = Object.assign(new Error('engine worker: ' + (ev.message || 'load error')), { code: 'worker' });
      for (const p of pending.values()) p.reject(err);
      pending.clear();
      try { worker.terminate(); } catch (e) { /* */ }
      worker = null;
    };
    return worker;
  };
  const terminate = () => {
    if (worker) { worker.terminate(); worker = null; }
    for (const p of pending.values()) p.reject(abortError());
    pending.clear();
  };
  const call = (op, data, transfer = [], { onProgress, onItem, signal } = {}) => new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortError());
    const id = ++seq, w = get();
    pending.set(id, { resolve, reject, onProgress, onItem });
    if (signal) signal.addEventListener('abort', () => {
      if (!pending.has(id)) return;
      // przerwanie = zamknięcie workera (dekodery/kodery i odczyt pliku kończą się od razu); następne wywołanie utworzy nowy
      terminate();
    }, { once: true });
    w.postMessage(Object.assign({ id, op }, data), transfer);
  });
  return { call, terminate };
}
const ui = channel('ui'), job = channel('job');
const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
const fail = (code, msg) => Object.assign(new Error(msg || code), { code });

// jeden identyfikator na plik – worker trzyma otwarty tylko bieżący
const ids = new WeakMap();
let idSeq = 0;
const fid = f => { if (!ids.has(f)) ids.set(f, ++idSeq); return ids.get(f); };

/* ---------------- odczyt ---------------- */
/**
 * @param {File} file
 * @param {{onStatus?: (s:'ffmpeg'|'load')=>void}} [o]
 */
export async function probe(file, o = {}) {
  try {
    return await ui.call('probe', { fileId: fid(file), file });
  } catch (e) {
    if (e.code === 'novideo') throw e;
    // Mediabunny nie zna kontenera albo plik jest nietypowy – pytamy FFmpeg
    o.onStatus && o.onStatus('ffmpeg');
    const { ffProbe } = await import('./ffmpeg.js');
    try { return await ffProbe(file, o); }
    catch (e2) { throw fail(e2.code || 'unsupported', e2.message); }
  }
}

/** Miniatury: onThumb({ i, t, bmp }) dla kolejnych czasów (bitmapę zamyka odbiorca). */
export function thumbnails(file, times, width, height, onThumb, signal) {
  return ui.call('thumbs', { fileId: fid(file), file, times, width, height }, [], { onItem: onThumb, signal });
}

/** Klatka w czasie t (s, oś pliku) jako ImageBitmap – albo null. */
export async function frameAt(file, t, width) {
  const r = await ui.call('frame', { fileId: fid(file), file, t, width });
  return r;
}

/** Czas (oś interfejsu) klatki kluczowej ≤ t. */
export async function keyframeBefore(file, info, t) {
  if (info.engine !== 'mediabunny') return null;
  try { return (await ui.call('keyframe', { fileId: fid(file), file, t: t + info.start })) - info.start; }
  catch (e) { return null; }
}

let capsP = null;
/** { avc: boolean, aac: 'native'|'wasm'|false } */
export function capabilities() {
  if (!capsP) capsP = job.call('caps', {}).catch(() => ({ avc: false, aac: false }));
  return capsP;
}

/** Sprzątanie plików tymczasowych (OPFS). */
export function cleanup() { return ui.call('cleanup', {}).catch(() => false); }

/* ---------------- konwersja ---------------- */
const extOf = name => ((/\.([a-z0-9]{1,5})$/i.exec(name || '') || [0, 'mp4'])[1]).toLowerCase();

/**
 * Konwersja. Czasy start/end – na osi interfejsu (0 = początek filmu).
 * job: { mode:'encode'|'copy', start, end, width, height, fps, videoBps, audioBps, bitrateMode, mute, volume, name }
 * @param {{onProgress?:(p:number)=>void, onStatus?:(s:string)=>void, signal?:AbortSignal}} [o]
 */
export async function convert(file, info, jobSpec, o = {}) {
  const hasAudio = !!info.audio;
  const j = Object.assign({}, jobSpec, { mute: jobSpec.mute || !hasAudio });
  let reason = null;
  if (info.engine === 'mediabunny' && info.video.canDecode) {
    let skip = false;
    if (j.mode === 'encode') {
      const c = await capabilities();
      if (!c.avc) { skip = true; reason = 'noavc'; }
      if (!j.mute && !c.aac) { skip = true; reason = 'noaac'; }
      if (!j.mute && info.audio && !info.audio.canDecode) { skip = true; reason = 'audio'; }
    }
    if (!skip) {
      try {
        const mbJob = Object.assign({}, j, { start: j.start + info.start, end: j.end + info.start });
        const r = await job.call('convert', { file, job: mbJob }, [], { onProgress: o.onProgress, signal: o.signal });
        if (r.actualStart != null) r.actualStart -= info.start;
        return Object.assign(r, { engine: 'webcodecs' });
      } catch (e) {
        if (e.name === 'AbortError' || (o.signal && o.signal.aborted)) throw abortError();
        if (e.code === 'novideo') throw e;
        reason = e.code || e.message;
        console.warn('TrimReel: WebCodecs → FFmpeg (' + reason + ')', e.message);
      }
    }
  } else reason = info.engine === 'ffmpeg' ? 'format' : 'decode';
  o.onStatus && o.onStatus('ffmpeg', reason);
  const { ffConvert } = await import('./ffmpeg.js');
  o.onProgress && o.onProgress(0);
  const r = await ffConvert(file, j, { onProgress: o.onProgress, onStatus: o.onStatus, signal: o.signal, srcExt: extOf(file.name), hasAudio });
  return Object.assign(r, { engine: 'ffmpeg', reason });
}

/**
 * „Zmieść w limicie”: plan → eksport → sprawdzenie rzeczywistej wagi → (w razie potrzeby) kolejne przejście z niższym bitrate.
 * Zwraca plik tylko wtedy, gdy waży ≤ limitBytes; inaczej błąd { code: 'toobig' }.
 * fit: { start, end, limitBytes, mute, volume, name }
 * o.onPass({ pass, plan, prevSize }) – przed każdym przejściem.
 */
export async function exportFit(file, info, fit, o = {}) {
  const duration = fit.end - fit.start;
  const base = {
    duration, width: info.video.width, height: info.video.height, fps: info.video.fps || 30,
    limitBytes: fit.limitBytes, hasAudio: !!info.audio, mute: fit.mute,
    srcVideoBps: info.video.bitrate, srcCodec: info.video.codec
  };
  let plan = planFit(base), prevSize = null;
  if (plan.status === 'impossible') throw fail('impossible');
  const MAX = 4;
  for (let pass = 1; pass <= MAX; pass++) {
    o.onPass && o.onPass({ pass, plan, prevSize });
    const r = await convert(file, info, {
      mode: 'encode', start: fit.start, end: fit.end, width: plan.width, height: plan.height,
      fps: plan.fpsChanged ? plan.fps : null, videoBps: plan.videoBps, audioBps: plan.audioBps,
      bitrateMode: 'variable', mute: fit.mute, volume: fit.volume, name: fit.name
    }, o);
    if (r.size <= fit.limitBytes) return Object.assign(r, { plan, passes: pass });
    prevSize = r.size;
    const v = nextPassBps({ limitBytes: fit.limitBytes, actualBytes: r.size, duration, videoBps: plan.videoBps, audioBps: plan.audioBps });
    plan = planFit(Object.assign({}, base, { videoBpsOverride: v }));
    if (plan.status === 'impossible' || plan.videoBps < 30000) break;
  }
  throw fail('toobig');
}

/** Zamyka workery (np. przy zamykaniu strony). */
export function terminate() { ui.terminate(); job.terminate(); }
/** Przerywa tylko bieżący eksport. */
export function cancelJob() { job.terminate(); import('./ffmpeg.js').then(m => m.terminateFfmpeg()).catch(() => {}); }
