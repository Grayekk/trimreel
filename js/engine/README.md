# Silnik TrimReel (`js/engine/`)

Samodzielny silnik wideo do przeglądarki: odczyt, miniatury, przycinanie, kodowanie H.264 + AAC do MP4 i dopasowanie do limitu wagi. Nie zależy od interfejsu TrimReel. Wyrósł z silnika audio [WaveCut](https://github.com/Grayekk/wavecut) (`js/engine/`): ten sam protokół workera i przerywanie, leniwy FFmpeg, limiter i wykrywanie AAC.

Czyste moduły ES, bez kroku budowania. Ciężka praca dzieje się w Web Workerze. Nic nie jest wysyłane do sieci.

## Pliki

| Plik | Co robi | Pochodzenie |
|---|---|---|
| `index.js` | **publiczne API** (niżej), dwa kanały workera (`ui` i `job` – „Anuluj” zamyka tylko eksport), wybór silnika z fallbackiem, pętla „Zmieść w limicie” | protokół z WaveCut, reszta nowa |
| `worker.js` | Mediabunny + WebCodecs: probe, miniatury, klatki, klatka kluczowa, konwersja (`encode` / `copy`), głośność | nowy (głośność przez limiter WaveCut) |
| `planner.js` | `LIMITS` (presety w jednym miejscu), `TUNING`, `planFit()`, `nextPassBps()` – czysty JS, testowany w Node | nowy |
| `target.js` | zapis wyniku: OPFS (pozycyjnie, na dysk), zapasowo pamięć w stronach po 8 MiB | nowy |
| `limiter.js` | limiter szczytów z wyprzedzeniem (głośność > 100% bez przesterowania) | **WaveCut, bez zmian** |
| `aac.js` | wykrywanie AAC w WebCodecs + rejestracja zapasowego kodera `@mediabunny/aac-encoder` | z WaveCut (`aacSupported`), rozbudowany |
| `ffmpeg.js` | ffmpeg.wasm (jednowątkowy, leniwie, ~32 MB): probe, transkodowanie H.264/AAC, kopiowanie, wejście przez WORKERFS | z WaveCut, rozbudowany o wideo |

Zależności (ścieżki względne): `../../vendor/mediabunny/`, `../../vendor/mediabunny-aac/`, `../../vendor/ffmpeg/`.

## API

```js
import * as E from './js/engine/index.js';

const info = await E.probe(file);            // { engine: 'mediabunny'|'ffmpeg', format, duration, start, video: {codec, width, height (po obrocie), rotation, fps, bitrate, canDecode}, audio }
await E.thumbnails(file, times, w, h, ({ i, t, bmp }) => {}, signal);   // ImageBitmap – zamyka odbiorca
const { bmp } = await E.frameAt(file, t, width);
const key = await E.keyframeBefore(file, info, t);                       // klatka kluczowa ≤ t (oś interfejsu)

// „Zmieść w limicie”: plan → eksport → sprawdzenie wagi → kolejne przejścia. Zwraca plik TYLKO ≤ limitBytes, inaczej błąd code 'toobig'.
const r = await E.exportFit(file, info, { start, end, limitBytes: E.LIMITS.discord.mb * E.MB, mute: false, volume: 1, name: 'klip_discord' },
  { onProgress: p => {}, onPass: ({ pass, plan, prevSize }) => {}, onStatus: (s, reason) => {}, signal });
// → { file: File, size, ext, mime, engine: 'webcodecs'|'ffmpeg', plan, passes }

// Dowolna konwersja: mode 'encode' (H.264 + AAC, MP4) albo 'copy' (bez kodowania, od klatki kluczowej)
await E.convert(file, info, { mode: 'encode', start, end, width, height, fps: null, videoBps, audioBps, mute, volume, name }, { onProgress, signal });

E.planFit({ duration, width, height, fps, limitBytes, hasAudio, mute, srcVideoBps, srcCodec });  // plan bez kodowania (do podglądu w UI)
E.cancelJob();   // przerywa eksport (zamyka worker / FFmpeg)
```

Czasy w API są na osi interfejsu (0 = początek filmu). Przesunięcie pierwszego znacznika czasu pliku (`info.start`) silnik dolicza sam.

## Gwarancje (sprawdzane testami: `npm test`, `npm run smoke`)

- `exportFit` nigdy nie zwraca pliku większego od limitu (test wymusza za duże pierwsze przejście i sprawdza drugie).
- 1080p60, 60 s → ≤ 10 MB, H.264 + AAC, dekoduje się bez błędów (ffmpeg).
- Pion z telefonu (macierz obrotu 90°) → 1080×1920 z obrotem wpalonym w klatki. W trybie `copy` metadana obrotu zostaje.
- Tryb `copy`: pierwsza klatka jest kluczowa, bitrate i parametry jak w źródle.
- Anulowanie zamyka worker natychmiast. Kolejny eksport działa normalnie.
