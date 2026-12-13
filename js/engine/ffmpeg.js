/*
  TrimReel engine – ffmpeg.js: zapasowa ścieżka przez ffmpeg.wasm (z silnika WaveCut, rozbudowana o wideo).
  Ładowana leniwie (~32 MB, raz, z tej samej strony – vendor/ffmpeg/), tylko gdy WebCodecs nie umie odczytać albo
  zakodować pliku (np. MKV z Xvid/MPEG-4 Part 2, przeglądarka bez kodera H.264).

  Wersja JEDNOWĄTKOWA (@ffmpeg/core): nie wymaga SharedArrayBuffer ani nagłówków COOP/COEP, więc działa na GitHub Pages
  bez coi-serviceworker. Jest wolniejsza od wielowątkowej, ale to tylko plan B.

  Plik wejściowy jest montowany przez WORKERFS – FFmpeg czyta go kawałkami z dysku, bez kopiowania całości do pamięci WASM.
  Wynik (z definicji mały – zmieszczony w limicie) jest czytany z pamięci FFmpeg.
*/
const VENDOR = new URL('../../vendor/ffmpeg/', import.meta.url);
let loading = null, current = null;

/** Ładuje FFmpeg (raz). onStatus('load') przed pobraniem. */
export function loadFfmpeg(onStatus) {
  if (!loading) {
    loading = (async () => {
      onStatus && onStatus('load');
      const { FFmpeg } = await import(new URL('index.js', VENDOR).href);
      const ff = new FFmpeg();
      await ff.load({
        coreURL: new URL('core/ffmpeg-core.js', VENDOR).href,
        wasmURL: new URL('core/ffmpeg-core.wasm', VENDOR).href
      });
      current = ff;
      return ff;
    })().catch(e => { loading = null; throw e; });
  }
  return loading;
}

/** Przerywa bieżącą pracę (zamyka worker FFmpeg; następne wywołanie wczyta go ponownie – z pamięci podręcznej). */
export function terminateFfmpeg() {
  if (current) { try { current.terminate(); } catch (e) { /* */ } }
  current = null; loading = null;
}

const safeName = name => (name || 'input').replace(/[^\w.\-]+/g, '_').slice(-80) || 'input';

/** Udostępnia plik FFmpegowi: WORKERFS (bez kopiowania), a gdy się nie da – kopia w pamięci. */
async function mountInput(ff, file) {
  const dir = '/in' + Date.now();
  try {
    await ff.createDir(dir);
    if (await ff.mount('WORKERFS', { files: [file] }, dir)) {
      return { path: dir + '/' + file.name, release: async () => { try { await ff.unmount(dir); await ff.deleteDir(dir); } catch (e) { /* */ } } };
    }
  } catch (e) { /* brak WORKERFS */ }
  const p = '/' + Date.now() + '_' + safeName(file.name);
  await ff.writeFile(p, new Uint8Array(await file.arrayBuffer()));
  return { path: p, release: async () => { try { await ff.deleteFile(p); } catch (e) { /* */ } } };
}

/* ---------------- odczyt informacji ---------------- */
function parseProbe(log) {
  const dm = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  const vl = /Stream #\d+:\d+[^:]*: Video: ([^\n]+)/.exec(log);
  const al = /Stream #\d+:\d+[^:]*: Audio: ([^\n]+)/.exec(log);
  if (!vl) return null;
  const v = vl[1];
  const wh = /(\d{2,5})x(\d{2,5})/.exec(v);
  const fps = /([\d.]+) fps/.exec(v) || /([\d.]+) tbr/.exec(v);
  const rot = /rotation of (-?[\d.]+) degrees/.exec(log.slice(vl.index));
  let rotation = rot ? ((Math.round(-parseFloat(rot[1])) % 360) + 360) % 360 : 0;
  const cw = wh ? +wh[1] : 0, chh = wh ? +wh[2] : 0;
  const swap = rotation === 90 || rotation === 270;
  const kbps = /(\d+) kb\/s/.exec(v);
  const audio = al ? {
    codec: al[1].split(/[ ,(]/)[0], channels: /\bmono\b/.test(al[1]) ? 1 : /5\.1|6 channels/.test(al[1]) ? 6 : 2,
    sampleRate: +((/(\d+) Hz/.exec(al[1]) || [0, 48000])[1]), bitrate: (+((/(\d+) kb\/s/.exec(al[1]) || [0, 0])[1]) * 1000) || null, canDecode: true
  } : null;
  return {
    engine: 'ffmpeg', format: (/Input #0, ([^,\n]+)/.exec(log) || [0, ''])[1], mime: '',
    duration: dm ? +dm[1] * 3600 + +dm[2] * 60 + parseFloat(dm[3]) : 0, start: 0,
    video: {
      codec: v.split(/[ ,(]/)[0], codecString: null, width: swap ? chh : cw, height: swap ? cw : chh, codedWidth: cw, codedHeight: chh,
      rotation, fps: fps ? parseFloat(fps[1]) : null, bitrate: kbps ? +kbps[1] * 1000 : null, canDecode: false, hdr: false
    },
    audio
  };
}

/** Informacje o pliku, którego Mediabunny nie umie odczytać. */
export async function ffProbe(file, { onStatus } = {}) {
  const ff = await loadFfmpeg(onStatus);
  let log = '';
  const onLog = ({ message }) => { log += message + '\n'; };
  ff.on('log', onLog);
  const inp = await mountInput(ff, file);
  try {
    await ff.exec(['-hide_banner', '-i', inp.path]); // bez wyjścia – kod ≠ 0 jest tu normalny
  } finally {
    ff.off('log', onLog);
    await inp.release();
  }
  const r = parseProbe(log);
  if (!r) throw Object.assign(new Error('ffprobe: ' + log.slice(-300)), { code: 'unsupported' });
  return r;
}

/* ---------------- konwersja ---------------- */
/**
 * Ta sama umowa co worker.js convert(): job = { mode: 'encode'|'copy', start, end, width, height, fps, videoBps, audioBps, mute, volume, name }
 * @returns {Promise<{file: File, size: number, ext: string, mime: string}>}
 */
export async function ffConvert(file, job, { onProgress, onStatus, signal, srcExt = 'mp4', hasAudio = true } = {}) {
  const ff = await loadFfmpeg(onStatus);
  if (signal && signal.aborted) throw abortError();
  const onAbort = () => terminateFfmpeg();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  const dur = Math.max(0.05, job.end - job.start);
  const onP = ({ time }) => { if (onProgress && time > 0) onProgress(Math.min(0.999, time / 1e6 / dur)); };
  ff.on('progress', onP);
  onStatus && onStatus('ffmpeg');
  const inp = await mountInput(ff, file);
  let ext = 'mp4', mime = 'video/mp4';
  const args = ['-hide_banner', '-ss', job.start.toFixed(3), '-i', inp.path, '-t', dur.toFixed(3), '-map', '0:v:0'];
  if (!job.mute && hasAudio) args.push('-map', '0:a:0?');
  else args.push('-an');
  if (job.mode === 'copy') {
    if (!/^(mp4|mov|m4v)$/i.test(srcExt)) { ext = /^webm$/i.test(srcExt) ? 'webm' : 'mkv'; mime = ext === 'webm' ? 'video/webm' : 'video/x-matroska'; }
    args.push('-c', 'copy', '-avoid_negative_ts', 'make_zero');
  } else {
    const vf = ['scale=' + job.width + ':' + job.height + ':flags=bicubic'];
    if (job.fps) vf.push('fps=' + (+job.fps).toFixed(3));
    vf.push('format=yuv420p');
    const v = Math.round(job.videoBps), fps = job.fps || 30;
    args.push('-vf', vf.join(','), '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high',
      '-b:v', String(v), '-maxrate', String(Math.round(v * 1.15)), '-bufsize', String(Math.round(v * 2)), '-g', String(Math.round(fps * 3)));
    if (!job.mute && hasAudio) {
      args.push('-c:a', 'aac', '-b:a', String(job.audioBps || 128000), '-ac', '2');
      const g = job.volume == null ? 1 : job.volume;
      if (Math.abs(g - 1) > 0.001) args.push('-af', 'volume=' + g.toFixed(3) + (g > 1 ? ',alimiter=limit=0.891:level=0' : ''));
    }
    args.push('-movflags', '+faststart');
  }
  const out = '/out_' + Date.now() + '.' + ext;
  args.push('-map_metadata', '-1', '-y', out);
  try {
    const code = await ff.exec(args);
    if (signal && signal.aborted) throw abortError();
    if (code !== 0) throw new Error('ffmpeg exit ' + code);
    const bytes = await ff.readFile(out);
    try { await ff.deleteFile(out); } catch (e) { /* */ }
    onProgress && onProgress(1);
    const f = new File([bytes], (job.name || 'video') + '.' + ext, { type: mime });
    return { file: f, size: f.size, ext, mime };
  } catch (e) {
    if (signal && signal.aborted) throw abortError();
    throw e;
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    if (current === ff) { ff.off('progress', onP); await inp.release(); }
  }
}

const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
