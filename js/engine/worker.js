/*
  TrimReel engine – worker.js: cała ciężka praca na wideo poza głównym wątkiem (moduł ES w Web Workerze).
  Mediabunny czyta plik strumieniowo (BlobSource – kawałkami z dysku, bez wczytywania całości do RAM),
  dekoduje i koduje przez WebCodecs (sprzętowo, gdy się da) i zapisuje MP4 do OPFS albo pamięci (target.js).

  Protokół (jak w silniku WaveCut): { id, op, ...dane } → { id, progress } … | { id, item } … → { id, ok: true, r } | { id, ok: false, error, code }
*/
import * as MB from '../../vendor/mediabunny/mediabunny.min.mjs';
import { Limiter } from './limiter.js';
import { createTarget, cleanup } from './target.js';
import { ensureAac } from './aac.js';

// pomocniczy worker Mediabunny z tej samej strony (CSP: worker-src 'self', bez blob:)
globalThis[Symbol.for('mediabunny:workerUrl')] = new URL('../../vendor/mediabunny/mediabunny.worker.js', import.meta.url).href;

const fail = (code, msg) => Object.assign(new Error(msg || code), { code });

/* ---------------- otwarte pliki ---------------- */
let cur = null; // { fileId, file, input, vt, at, frameSink }
async function open(fileId, file) {
  if (cur && cur.fileId === fileId) return cur;
  if (cur) { try { cur.input.dispose(); } catch (e) { /* */ } }
  const input = new MB.Input({ source: new MB.BlobSource(file, { maxCacheSize: 32 << 20 }), formats: MB.ALL_FORMATS });
  try { await input.getFormat(); } catch (e) { input.dispose(); throw fail('unsupported', e.message); }
  cur = { fileId, file, input, vt: await input.getPrimaryVideoTrack(), at: await input.getPrimaryAudioTrack(), frameSink: null, frameW: 0 };
  return cur;
}
const newInput = file => new MB.Input({ source: new MB.BlobSource(file, { maxCacheSize: 32 << 20 }), formats: MB.ALL_FORMATS });

async function safe(p, d = null) { try { return await p; } catch (e) { return d; } }

const OPS = {
  /** Informacje o pliku. */
  async probe({ fileId, file }) {
    const f = await open(fileId, file);
    const { input, vt, at } = f;
    const format = await input.getFormat();
    if (!vt) throw fail('novideo');
    const duration = await input.computeDuration();
    const first = await safe(input.getFirstTimestamp(), 0);
    const stats = await safe(vt.computePacketStats(300), null);
    const v = {
      codec: await vt.getCodec(), codecString: await safe(vt.getCodecParameterString()),
      internal: await safe(vt.getInternalCodecId().then(x => (typeof x === 'string' || typeof x === 'number' ? String(x) : null))),
      width: await vt.getDisplayWidth(), height: await vt.getDisplayHeight(),
      codedWidth: await vt.getCodedWidth(), codedHeight: await vt.getCodedHeight(),
      rotation: await safe(vt.getRotation(), 0),
      fps: stats && Number.isFinite(stats.averagePacketRate) ? stats.averagePacketRate : null,
      bitrate: (await safe(vt.getAverageBitrate())) || (stats && Number.isFinite(stats.averageBitrate) ? stats.averageBitrate : null),
      canDecode: await safe(vt.canDecode(), false),
      hdr: await safe(vt.hasHighDynamicRange(), false)
    };
    let a = null;
    if (at) {
      a = {
        codec: await at.getCodec(), channels: await at.getNumberOfChannels(), sampleRate: await at.getSampleRate(),
        bitrate: await safe(at.getAverageBitrate()), canDecode: await safe(at.canDecode(), false)
      };
    }
    return { engine: 'mediabunny', format: format.name, mime: await safe(input.getMimeType(), ''), duration, start: first > 0 && first < 5 ? first : 0, video: v, audio: a };
  },

  /** Co ta przeglądarka umie zakodować. */
  async caps() {
    const avc = await safe(MB.canEncodeVideo('avc', { width: 1280, height: 720 }), false);
    const aac = await ensureAac();
    return { avc, aac };
  },

  /** Miniatury na oś czasu: kolejne { i, bmp } przez emit(). */
  async thumbs({ fileId, file, times, width, height }, progress, emit) {
    const f = await open(fileId, file);
    if (!f.vt || !(await safe(f.vt.canDecode(), false))) throw fail('nodecode');
    const sink = new MB.CanvasSink(f.vt, { width, height, fit: 'cover', poolSize: 2 });
    let i = 0;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      if (wc) { const bmp = await createImageBitmap(wc.canvas); emit({ i, t: wc.timestamp, bmp }, [bmp]); }
      i++;
    }
    return i;
  },

  /** Jedna klatka (podgląd, gdy <video> nie umie odtworzyć pliku). */
  async frame({ fileId, file, t, width }) {
    const f = await open(fileId, file);
    if (!f.frameSink || f.frameW !== width) { f.frameSink = new MB.CanvasSink(f.vt, { width, poolSize: 2 }); f.frameW = width; }
    const wc = await f.frameSink.getCanvas(t);
    if (!wc) return null;
    const bmp = await createImageBitmap(wc.canvas);
    return { bmp, t: wc.timestamp, transfer: [bmp] };
  },

  /** Najbliższa klatka kluczowa ≤ t (cięcie bez ponownego kodowania zaczyna się od niej). */
  async keyframe({ fileId, file, t }) {
    const f = await open(fileId, file);
    const sink = new MB.EncodedPacketSink(f.vt);
    const k = await sink.getKeyPacket(t, { metadataOnly: true });
    const first = await sink.getFirstPacket({ metadataOnly: true });
    return k ? k.timestamp : first ? first.timestamp : 0;
  },

  /** Usuwa pliki tymczasowe z OPFS. */
  async cleanup() { await cleanup(); return true; },

  /**
   * Konwersja. job.mode: 'encode' (H.264 + AAC w MP4) | 'copy' (bez ponownego kodowania, cięcie do klatki kluczowej).
   * job: { start, end, width, height, fps, videoBps, audioBps, bitrateMode, mute, volume, name }
   */
  async convert({ file, job }, progress) {
    await cleanup();
    const input = newInput(file);
    let target = null, conv = null;
    try {
      try { await input.getFormat(); } catch (e) { throw fail('unsupported', e.message); }
      const vt = await input.getPrimaryVideoTrack();
      const at = await input.getPrimaryAudioTrack();
      if (!vt) throw fail('novideo');
      const tmp = 'out-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      target = await createTarget(tmp);
      let format, ext = 'mp4', mime = 'video/mp4';

      if (job.mode === 'copy') {
        const fmtIn = await input.getFormat();
        const vc = await vt.getCodec(), ac = at && !job.mute ? await at.getCodec() : null;
        const mp4 = new MB.Mp4OutputFormat({ fastStart: 'reserve' });
        const okMp4 = mp4.getSupportedVideoCodecs().includes(vc) && (!ac || mp4.getSupportedAudioCodecs().includes(ac));
        const isWebm = fmtIn === MB.WEBM || /webm/i.test(fmtIn.name);
        if (okMp4 && !isWebm && ['avc', 'hevc'].includes(vc)) format = mp4;
        else if (isWebm || ['vp8', 'vp9', 'av1'].includes(vc)) {
          const webm = new MB.WebMOutputFormat();
          if (webm.getSupportedVideoCodecs().includes(vc) && (!ac || webm.getSupportedAudioCodecs().includes(ac))) { format = webm; ext = 'webm'; mime = 'video/webm'; }
        }
        if (!format && okMp4) format = mp4;
        if (!format) { format = new MB.MkvOutputFormat(); ext = 'mkv'; mime = 'video/x-matroska'; }
      } else {
        format = new MB.Mp4OutputFormat({ fastStart: 'reserve' });
        if (!job.mute && at) {
          const aac = await ensureAac();
          if (!aac) throw fail('noaac');
        }
      }

      const output = new MB.Output({ format, target: new MB.StreamTarget(target.writable, { chunked: true, chunkSize: 4 << 20 }) });
      const base = {
        input, output, tracks: 'primary', showWarnings: false,
        trim: { start: job.start, end: job.end },
        tags: () => ({}) // bez metadanych źródła (np. lokalizacji GPS z telefonu)
      };
      let opts;
      let actualStart = job.start;
      if (job.mode === 'copy') {
        // początek dokładnie na klatce kluczowej ≤ start: pierwsza klatka pliku jest kluczowa w każdym odtwarzaczu
        // (bez list edycji ukrywających klatki „rozbiegowe”, których nie respektuje każdy odtwarzacz)
        const sink = new MB.EncodedPacketSink(vt);
        const k = await sink.getKeyPacket(job.start, { metadataOnly: true }) || await sink.getFirstPacket({ metadataOnly: true });
        if (k) { actualStart = Math.max(0, k.timestamp); base.trim.start = actualStart; }
        opts = Object.assign(base, {
          copy: { mode: 'forced', boundaryPolicy: 'expand', shiftTolerance: Infinity },
          audio: job.mute ? { discard: true } : undefined
        });
      } else {
        const ch = at ? Math.min(2, await at.getNumberOfChannels()) : 2;
        const sr = at ? await at.getSampleRate() : 48000;
        opts = Object.assign(base, {
          copy: false,
          video: {
            codec: 'avc', width: job.width, height: job.height, fit: 'fill',
            frameRate: job.fps || undefined,
            quality: new MB.Quality({ bitrate: job.videoBps, bitrateMode: job.bitrateMode || 'variable' }),
            keyFrameInterval: 3, forceTranscode: true,
            allowTransformationMetadata: false // obrót „wpalony” w klatki: pion zostaje pionem w każdym odtwarzaczu
          },
          audio: job.mute ? { discard: true } : {
            codec: 'aac', quality: new MB.Quality({ bitrate: job.audioBps }), numberOfChannels: ch,
            sampleRate: sr === 44100 || sr === 48000 ? sr : 48000, forceTranscode: true,
            process: job.volume != null && Math.abs(job.volume - 1) > 0.001 ? volumeProcessor(job.volume) : undefined
          }
        });
      }
      conv = await MB.Conversion.init(opts);
      const lost = conv.discardedTracks.filter(d => d.reason !== 'discarded_by_user');
      const lostV = lost.find(d => d.track.isVideoTrack());
      const lostA = lost.find(d => d.track.isAudioTrack());
      if (lostV) throw fail('unsupported', 'video: ' + lostV.reason);
      if (lostA && !job.mute) throw fail('unsupported', 'audio: ' + lostA.reason);
      if (!conv.isValid) throw fail('unsupported', 'invalid conversion');
      conv.onProgress = p => progress(Math.min(0.999, p));
      await conv.execute();
      const out = await target.finish(mime, (job.name || 'video') + '.' + ext);
      target = null;
      progress(1);
      return { file: out, size: out.size, ext, mime, actualStart };
    } catch (e) {
      if (target) target.abort();
      throw e;
    } finally {
      try { input.dispose(); } catch (e) { /* */ }
    }
  }
};

/**
 * Głośność dźwięku. Powyżej 100% przez limiter z silnika WaveCut (szczyt -1 dBFS, bez przesterowania).
 * Limiter opóźnia sygnał o 5 ms; znaczniki czasu liczymy od pierwszej próbki wejścia, więc obraz i dźwięk zostają zgrane.
 */
function volumeProcessor(gain) {
  let lim = null, ts0 = null, emitted = 0, sr = 0, nch = 0;
  return sample => {
    if (ts0 === null) {
      sr = sample.sampleRate; nch = sample.numberOfChannels; ts0 = sample.timestamp;
      if (gain > 1) lim = new Limiter(nch, sr, { ceilingDb: -1, lookaheadMs: 5, releaseMs: 120 });
    }
    const n = sample.numberOfFrames;
    const chans = [];
    for (let c = 0; c < nch; c++) {
      const a = new Float32Array(n);
      sample.copyTo(a, { planeIndex: c, format: 'f32-planar' });
      if (gain !== 1) for (let i = 0; i < n; i++) a[i] *= gain;
      chans.push(a);
    }
    const ts = sample.timestamp;
    sample.close();
    const out = lim ? lim.process(chans) : chans;
    const k = out[0].length;
    if (!k) return null;
    const data = new Float32Array(k * nch);
    for (let c = 0; c < nch; c++) data.set(out[c], c * k);
    const s = new MB.AudioSample({ data, format: 'f32-planar', numberOfChannels: nch, sampleRate: sr, timestamp: lim ? ts0 + emitted / sr : ts });
    emitted += k;
    return s;
  };
}

self.onmessage = async ev => {
  const { id, op } = ev.data;
  const progress = p => self.postMessage({ id, progress: p });
  const emit = (item, transfer = []) => self.postMessage({ id, item }, transfer);
  try {
    if (!OPS[op]) throw new Error('op ' + op);
    const r = await OPS[op](ev.data, progress, emit);
    const transfer = r && r.transfer ? r.transfer : [];
    if (r && r.transfer) delete r.transfer;
    self.postMessage({ id, ok: true, r }, transfer);
  } catch (e) {
    self.postMessage({ id, ok: false, error: String(e && e.message || e), code: e && e.code || null, name: e && e.name || null });
  }
};
