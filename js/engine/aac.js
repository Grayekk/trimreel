/*
  TrimReel engine – aac.js: koder AAC-LC (z silnika WaveCut, js/engine/aac.js – wykrywanie AAC w WebCodecs).

  WaveCut składał M4A sam (mp4-muxer + lista edycji). W TrimReel kontener MP4 zapisuje Mediabunny, więc z WaveCut zostało
  wykrywanie kodera, a doszedł koder zapasowy:
  - przeglądarka ma AAC w WebCodecs (Chrome, Edge, Safari) → koder systemowy (szybko),
  - nie ma (np. Firefox) → @mediabunny/aac-encoder: koder AAC z FFmpeg w WebAssembly (~1 MB, z vendor/, w osobnym workerze).
*/
export const AAC_CODEC = 'mp4a.40.2';
const VENDOR = new URL('../../vendor/mediabunny-aac/', import.meta.url);

/** Czy przeglądarka umie zakodować AAC przez WebCodecs w tej konfiguracji (jak w WaveCut). */
export async function aacSupported(sampleRate = 48000, channels = 2, bitrate = 128000) {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false;
  try {
    const r = await AudioEncoder.isConfigSupported({ codec: AAC_CODEC, sampleRate, numberOfChannels: channels, bitrate });
    return !!r.supported;
  } catch (e) { return false; }
}

let ensured = null;
/** Zapewnia koder AAC dla Mediabunny. → 'native' | 'wasm' | false */
export function ensureAac() {
  if (!ensured) {
    ensured = (async () => {
      if (await aacSupported()) return 'native';
      try {
        // koder pracuje we własnym workerze – wskazujemy plik z tej samej strony (CSP nie pozwala na workery z blob:)
        globalThis[Symbol.for('@mediabunny/aac-encoder:workerUrl')] = new URL('mediabunny-aac-encoder.worker.js', VENDOR).href;
        const { registerAacEncoder } = await import(new URL('mediabunny-aac-encoder.min.mjs', VENDOR).href);
        registerAacEncoder();
        return 'wasm';
      } catch (e) { return false; }
    })();
  }
  return ensured;
}
