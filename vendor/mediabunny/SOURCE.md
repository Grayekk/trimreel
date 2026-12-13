# Mediabunny – kod źródłowy (MPL-2.0)

Pliki w tym folderze to **niezmienione** pliki z pakietu npm [mediabunny 1.66.7](https://www.npmjs.com/package/mediabunny/v/1.66.7):

- `mediabunny.min.mjs` ← `dist/bundles/mediabunny.min.mjs`
- `mediabunny.worker.js` ← `dist/bundles/mediabunny.worker.js` (pomocniczy worker; TrimReel wskazuje go przez
  `globalThis[Symbol.for('mediabunny:workerUrl')]`, żeby nie tworzyć workerów z adresów `blob:`)

Kod źródłowy: https://github.com/Vanilagy/mediabunny/tree/v1.66.7 · Licencja: https://mozilla.org/MPL/2.0/
