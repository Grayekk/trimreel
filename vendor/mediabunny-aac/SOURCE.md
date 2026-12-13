# @mediabunny/aac-encoder – kod źródłowy (MPL-2.0, koder FFmpeg AAC: LGPL-2.1)

Pliki z pakietu npm [@mediabunny/aac-encoder 1.66.7](https://www.npmjs.com/package/@mediabunny/aac-encoder/v/1.66.7):

- `mediabunny-aac-encoder.min.mjs` ← `dist/bundles/mediabunny-aac-encoder.min.mjs`. **Jedyna zmiana:** import
  `from "mediabunny"` zamieniony na `from "../mediabunny/mediabunny.min.mjs"` (przeglądarka nie rozwiązuje gołych nazw
  pakietów, a w Web Workerze nie działają mapy importów). Zmianę wykonuje `tools/vendor.mjs`.
- `mediabunny-aac-encoder.worker.js` ← `dist/bundles/mediabunny-aac-encoder.worker.js` (niezmieniony; zawiera koder AAC
  z FFmpeg skompilowany do WebAssembly)
- `licenses/ffmpeg/` – licencja FFmpeg (LGPL-2.1)

TrimReel ładuje ten koder tylko w przeglądarkach bez AAC w WebCodecs (np. Firefox).
Kod źródłowy: https://github.com/Vanilagy/mediabunny/tree/v1.66.7/packages/aac-encoder · FFmpeg: https://ffmpeg.org/
