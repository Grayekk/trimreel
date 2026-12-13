/*
  TrimReel engine – planner.js: planowanie eksportu „Zmieść w limicie” (czysty JavaScript, działa też w Node).

  LIMITS – JEDYNE miejsce z wartościami presetów. Gdy Discord (albo ktoś inny) zmieni limity, wystarczy zmienić liczby tutaj.
  Megabajt liczymy dziesiętnie (1 MB = 1 000 000 bajtów) – to ostrzejsza z dwóch możliwych interpretacji (10 MB < 10 MiB),
  więc plik zmieści się niezależnie od tego, jak serwis liczy megabajty.
*/
export const MB = 1000 * 1000;

export const LIMITS = {
  discord:    { mb: 10,  name: 'Discord',             suffix: '_discord' },
  nitroBasic: { mb: 50,  name: 'Discord Nitro Basic', suffix: '_discord' },
  nitro:      { mb: 500, name: 'Discord Nitro',       suffix: '_discord' },
  whatsapp:   { mb: 16,  name: 'WhatsApp',            suffix: '_cut' },
  mail:       { mb: 25,  name: 'E-mail',              suffix: '_cut' }
};
export const DEFAULT_LIMIT = 'discord';

export const TUNING = {
  reserve: 0.04,          // 4% budżetu na kontener MP4 (tabele próbek, nagłówki) i margines bezpieczeństwa
  audioHi: 128000,        // dźwięk AAC, gdy budżet pozwala
  audioLo: 96000,         // dźwięk AAC przy ciasnym budżecie
  audioHiFromVideo: 1.5e6,// 128 kb/s dopiero, gdy na obraz zostaje co najmniej tyle
  good: 0.04,             // bity na piksel (b/(szer·wys·fps)), od których H.264 wygląda przyzwoicie
  min: 0.03,              // poniżej tego nawet przy 480p/30 jakość jest za niska → propozycja skrócenia
  maxBpp: 0.14,           // powyżej tego więcej bitów nic nie daje – nie wypełniamy dużych limitów na siłę
  maxBps: 40e6,           // górna granica bitrate dla koderów sprzętowych
  floorBps: 80000,        // poniżej tego obraz nie ma sensu – nie eksportujemy
  ladder: [2160, 1440, 1080, 720, 480], // krótszy bok
  lowest: 480
};

const even = n => Math.max(2, Math.round(n / 2) * 2);

/** Wymiary po zmianie krótszego boku na `short` (zachowuje proporcje, parzyste). */
export function scaleTo(w, h, short) {
  const s0 = Math.min(w, h);
  if (short >= s0) return { width: even(w), height: even(h) };
  const k = short / s0;
  return w <= h ? { width: even(short), height: even(h * k) } : { width: even(w * k), height: even(short) };
}

/** Etykieta rozdzielczości: „1080p”, „720p”… według krótszego boku. */
export const resLabel = (w, h) => Math.min(w, h) + 'p';

/** bity na piksel */
export const bpp = (bps, w, h, fps) => bps / (w * h * fps);

/** Ocena jakości z bitów na piksel. */
export function qualityOf(b) {
  if (b >= 0.09) return 'great';
  if (b >= TUNING.good) return 'good';
  if (b >= TUNING.min) return 'ok';
  return 'low';
}

/** Połowa liczby klatek dla 50/59,94/60 fps itd. (dokładnie, bez dryfu); 30 dla nietypowych. */
export function halfFps(fps) {
  if (fps > 45) return fps / 2;
  return Math.min(fps, 30);
}

/** Bitrate obrazu (bez dźwięku) dla limitu bajtów i długości. */
export function videoBudget(limitBytes, dur, audioBps) {
  const total = limitBytes * 8 * (1 - TUNING.reserve) / dur;
  return total - audioBps;
}

/**
 * Plan „Zmieść w limicie”.
 * @param {{duration:number, width:number, height:number, fps:number, limitBytes:number, hasAudio?:boolean, mute?:boolean,
 *          srcVideoBps?:number|null, srcCodec?:string|null, videoBpsOverride?:number}} p
 *   width/height – wymiary wyświetlane (po obrocie), fps – źródłowe.
 *   videoBpsOverride – do drugiego przejścia: wymuszony (niższy) bitrate obrazu.
 * @returns {{width:number,height:number,fps:number,fpsChanged:boolean,videoBps:number,audioBps:number,bpp:number,
 *            quality:'great'|'good'|'ok'|'low', status:'ok'|'low'|'tooLong'|'impossible', reasons:object[],
 *            suggestSec:number|null, estBytes:number}}
 */
export function planFit(p) {
  const T = TUNING;
  const dur = Math.max(0.05, p.duration);
  const withAudio = p.hasAudio !== false && !p.mute;
  const srcFps = p.fps > 0 ? Math.min(p.fps, 120) : 30;
  const reasons = [];

  let audioBps = 0;
  if (withAudio) {
    audioBps = videoBudget(p.limitBytes, dur, T.audioHi) >= T.audioHiFromVideo ? T.audioHi : T.audioLo;
    if (audioBps === T.audioLo) reasons.push({ type: 'audioLo', kbps: T.audioLo / 1000 });
  }
  let budget = videoBudget(p.limitBytes, dur, audioBps);
  if (p.videoBpsOverride) budget = Math.min(budget, p.videoBpsOverride);

  const srcShort = Math.min(p.width, p.height);
  let heights = T.ladder.filter(h => h < srcShort);
  heights.unshift(srcShort);
  heights = heights.filter(h => h >= Math.min(T.lowest, srcShort));
  // powyżej 60 fps (np. 120) i tak schodzimy do 60 – Discord, telefony i przeglądarki dobrze grają do 60
  const topFps = srcFps > 61 ? srcFps / Math.round(srcFps / 60) : srcFps;
  const fpsList = topFps > 31 ? [topFps, halfFps(topFps)] : [topFps];

  let pick = null;
  for (const h of heights) {
    // na najniższym szczeblu budżet jest ciasny – najpierw 30 fps
    const order = h === heights[heights.length - 1] && heights.length > 1 ? [...fpsList].reverse() : fpsList;
    for (const f of order) {
      const d = scaleTo(p.width, p.height, h);
      if (bpp(budget, d.width, d.height, f) >= T.good) { pick = { ...d, fps: f }; break; }
    }
    if (pick) break;
  }
  let status = 'ok', suggestSec = null;
  if (!pick) {
    const d = scaleTo(p.width, p.height, heights[heights.length - 1]);
    pick = { ...d, fps: fpsList[fpsList.length - 1] };
    const b = bpp(budget, pick.width, pick.height, pick.fps);
    // propozycja: długość, przy której najniższy szczebel ma przyzwoitą jakość
    const needV = T.good * pick.width * pick.height * pick.fps;
    suggestSec = Math.floor(p.limitBytes * 8 * (1 - T.reserve) / (needV + audioBps));
    status = budget < T.floorBps ? 'impossible' : b >= T.min ? 'low' : 'tooLong';
  }

  // nie wypełniamy dużego limitu ponad potrzebę
  let videoBps = budget;
  const cap = Math.min(T.maxBps, T.maxBpp * pick.width * pick.height * pick.fps,
    p.srcVideoBps ? p.srcVideoBps * (/^(hevc|av1|vp9)$/.test(p.srcCodec || '') ? 1.6 : 1.15) : Infinity);
  if (videoBps > cap) { videoBps = cap; reasons.push({ type: 'cap' }); }
  videoBps = Math.max(0, Math.floor(videoBps));

  if (pick.height !== p.height || pick.width !== p.width) {
    const from = resLabel(p.width, p.height), to = resLabel(pick.width, pick.height);
    reasons.unshift({ type: 'res', from, to, bppFrom: bpp(budget, p.width, p.height, pick.fps) });
  }
  const fpsChanged = Math.abs(pick.fps - srcFps) > 0.01;
  if (fpsChanged) reasons.unshift({ type: 'fps', from: srcFps, to: pick.fps });

  const b = bpp(videoBps, pick.width, pick.height, pick.fps);
  return {
    width: pick.width, height: pick.height, fps: pick.fps, fpsChanged,
    videoBps, audioBps, bpp: b, quality: qualityOf(b), status, reasons, suggestSec,
    estBytes: Math.round((videoBps + audioBps) * dur / 8 / (1 - T.reserve / 2))
  };
}

/**
 * Bitrate obrazu do kolejnego przejścia, gdy plik wyszedł za duży.
 * Część „nie-obrazową” (dźwięk + kontener) liczymy z planu; obraz skalujemy tak, żeby trafić w 96% limitu.
 */
export function nextPassBps({ limitBytes, actualBytes, duration, videoBps, audioBps }) {
  const audioBytes = audioBps * duration / 8;
  const videoActual = Math.max(1, actualBytes - audioBytes);
  const videoTarget = limitBytes * 0.96 - audioBytes * 1.02;
  const k = Math.min(0.97, videoTarget / videoActual);
  return Math.max(TUNING.floorBps, Math.floor(videoBps * k * 0.98));
}

/** Szacowany rozmiar przy ręcznych ustawieniach. */
export function estimateBytes({ duration, videoBps, audioBps }) {
  return Math.round((videoBps + audioBps) * duration / 8 * 1.015 + 40000);
}

/** Bitrate z jakości (bity na piksel) dla ręcznych ustawień. */
export const QUALITY_BPP = { high: 0.1, medium: 0.06, low: 0.035 };
export function bpsForQuality(q, w, h, fps) {
  return Math.round(Math.min(TUNING.maxBps, QUALITY_BPP[q] * w * h * fps));
}
