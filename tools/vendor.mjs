// Składa folder vendor/ – biblioteki strony z przypiętymi wersjami (package.json) i plikami licencji.
// Użycie: npm install && npm run vendor
// Strona nie pobiera bibliotek z żadnego CDN – wszystko leży w vendor/.
import { mkdir, copyFile, rm, writeFile, readFile, readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NM = join(ROOT, 'node_modules');
const V = join(ROOT, 'vendor');
const ver = p => createRequire(import.meta.url)(join(NM, p, 'package.json')).version;

async function cp(from, to) { await mkdir(dirname(to), { recursive: true }); await copyFile(from, to); }

await rm(V, { recursive: true, force: true });

/* ---------- Mediabunny (MPL-2.0): demuxing, muxing i konwersja przez WebCodecs ---------- */
const mb = ver('mediabunny');
await cp(join(NM, 'mediabunny/dist/bundles/mediabunny.min.mjs'), join(V, 'mediabunny/mediabunny.min.mjs'));
await cp(join(NM, 'mediabunny/dist/bundles/mediabunny.worker.js'), join(V, 'mediabunny/mediabunny.worker.js'));
await cp(join(NM, 'mediabunny/LICENSE'), join(V, 'mediabunny/LICENSE'));
await writeFile(join(V, 'mediabunny/SOURCE.md'), `# Mediabunny – kod źródłowy (MPL-2.0)

Pliki w tym folderze to **niezmienione** pliki z pakietu npm [mediabunny ${mb}](https://www.npmjs.com/package/mediabunny/v/${mb}):

- \`mediabunny.min.mjs\` ← \`dist/bundles/mediabunny.min.mjs\`
- \`mediabunny.worker.js\` ← \`dist/bundles/mediabunny.worker.js\` (pomocniczy worker; TrimReel wskazuje go przez
  \`globalThis[Symbol.for('mediabunny:workerUrl')]\`, żeby nie tworzyć workerów z adresów \`blob:\`)

Kod źródłowy: https://github.com/Vanilagy/mediabunny/tree/v${mb} · Licencja: https://mozilla.org/MPL/2.0/
`);

/* ---------- @mediabunny/aac-encoder (MPL-2.0 + koder AAC z FFmpeg, LGPL-2.1) – AAC tam, gdzie WebCodecs go nie ma ---------- */
const ae = ver('@mediabunny/aac-encoder');
const src = await readFile(join(NM, '@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.min.mjs'), 'utf8');
// Jedyna zmiana: ścieżka importu („mediabunny” → plik obok), bo przeglądarka nie rozwiązuje gołych nazw pakietów
// (a mapy importów nie działają w Web Workerach).
const patched = src.replace(/from\s*"mediabunny"/g, 'from"../mediabunny/mediabunny.min.mjs"');
if (patched === src) throw new Error('aac-encoder: nie znaleziono importu "mediabunny"');
await mkdir(join(V, 'mediabunny-aac'), { recursive: true });
await writeFile(join(V, 'mediabunny-aac/mediabunny-aac-encoder.min.mjs'), patched);
await cp(join(NM, '@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.worker.js'), join(V, 'mediabunny-aac/mediabunny-aac-encoder.worker.js'));
await cp(join(NM, '@mediabunny/aac-encoder/LICENSE'), join(V, 'mediabunny-aac/LICENSE'));
for (const f of await readdir(join(NM, '@mediabunny/aac-encoder/licenses/ffmpeg'))) {
  await cp(join(NM, '@mediabunny/aac-encoder/licenses/ffmpeg', f), join(V, 'mediabunny-aac/licenses/ffmpeg', f));
}
await writeFile(join(V, 'mediabunny-aac/SOURCE.md'), `# @mediabunny/aac-encoder – kod źródłowy (MPL-2.0, koder FFmpeg AAC: LGPL-2.1)

Pliki z pakietu npm [@mediabunny/aac-encoder ${ae}](https://www.npmjs.com/package/@mediabunny/aac-encoder/v/${ae}):

- \`mediabunny-aac-encoder.min.mjs\` ← \`dist/bundles/mediabunny-aac-encoder.min.mjs\`. **Jedyna zmiana:** import
  \`from "mediabunny"\` zamieniony na \`from "../mediabunny/mediabunny.min.mjs"\` (przeglądarka nie rozwiązuje gołych nazw
  pakietów, a w Web Workerze nie działają mapy importów). Zmianę wykonuje \`tools/vendor.mjs\`.
- \`mediabunny-aac-encoder.worker.js\` ← \`dist/bundles/mediabunny-aac-encoder.worker.js\` (niezmieniony; zawiera koder AAC
  z FFmpeg skompilowany do WebAssembly)
- \`licenses/ffmpeg/\` – licencja FFmpeg (LGPL-2.1)

TrimReel ładuje ten koder tylko w przeglądarkach bez AAC w WebCodecs (np. Firefox).
Kod źródłowy: https://github.com/Vanilagy/mediabunny/tree/v${ae}/packages/aac-encoder · FFmpeg: https://ffmpeg.org/
`);

/* ---------- ffmpeg.wasm (jednowątkowy) – ścieżka zapasowa, ładowana leniwie ---------- */
// @ffmpeg/ffmpeg (MIT) – mała nakładka z workerem; @ffmpeg/core (GPL-2.0-or-later) – FFmpeg (z libx264) w WebAssembly.
for (const f of ['classes.js', 'const.js', 'errors.js', 'index.js', 'types.js', 'utils.js', 'worker.js']) {
  await cp(join(NM, '@ffmpeg/ffmpeg/dist/esm', f), join(V, 'ffmpeg', f));
}
await cp(join(NM, '@ffmpeg/core/dist/esm/ffmpeg-core.js'), join(V, 'ffmpeg/core/ffmpeg-core.js'));
await cp(join(NM, '@ffmpeg/core/dist/esm/ffmpeg-core.wasm'), join(V, 'ffmpeg/core/ffmpeg-core.wasm'));
const ff = ver('@ffmpeg/ffmpeg'), fc = ver('@ffmpeg/core');
await writeFile(join(V, 'ffmpeg/SOURCE.md'), `# ffmpeg.wasm – kod źródłowy

Pliki w tym folderze to **niezmienione** pliki z pakietów npm:

- [@ffmpeg/ffmpeg ${ff}](https://www.npmjs.com/package/@ffmpeg/ffmpeg/v/${ff}) (MIT) – \`dist/esm/*.js\`
- [@ffmpeg/core ${fc}](https://www.npmjs.com/package/@ffmpeg/core/v/${fc}) (GPL-2.0-or-later) – \`dist/esm/ffmpeg-core.js\` i \`ffmpeg-core.wasm\` (w \`core/\`)

To **jednowątkowa** wersja rdzenia: nie potrzebuje \`SharedArrayBuffer\` ani nagłówków COOP/COEP, więc działa na GitHub Pages.
TrimReel ładuje ją osobno i tylko wtedy, gdy przeglądarka nie umie sama (WebCodecs) odczytać albo zakodować pliku.
Kod źródłowy: https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v${fc} · FFmpeg: https://ffmpeg.org/ · x264: https://www.videolan.org/developers/x264.html
Licencja GPL: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
`);

console.log(`vendor/: mediabunny ${mb}, @mediabunny/aac-encoder ${ae}, @ffmpeg/ffmpeg ${ff}, @ffmpeg/core ${fc}`);
