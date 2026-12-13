# ffmpeg.wasm – kod źródłowy

Pliki w tym folderze to **niezmienione** pliki z pakietów npm:

- [@ffmpeg/ffmpeg 0.12.15](https://www.npmjs.com/package/@ffmpeg/ffmpeg/v/0.12.15) (MIT) – `dist/esm/*.js`
- [@ffmpeg/core 0.12.10](https://www.npmjs.com/package/@ffmpeg/core/v/0.12.10) (GPL-2.0-or-later) – `dist/esm/ffmpeg-core.js` i `ffmpeg-core.wasm` (w `core/`)

To **jednowątkowa** wersja rdzenia: nie potrzebuje `SharedArrayBuffer` ani nagłówków COOP/COEP, więc działa na GitHub Pages.
TrimReel ładuje ją osobno i tylko wtedy, gdy przeglądarka nie umie sama (WebCodecs) odczytać albo zakodować pliku.
Kod źródłowy: https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v0.12.10 · FFmpeg: https://ffmpeg.org/ · x264: https://www.videolan.org/developers/x264.html
Licencja GPL: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
