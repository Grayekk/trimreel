/*
  TrimReel engine – target.js: dokąd trafia plik wynikowy (w Web Workerze).

  1. OPFS (Origin Private File System) – prywatny folder strony na dysku, niewidoczny dla innych stron i nigdzie
     niewysyłany. Zapis pozycyjny przez FileSystemSyncAccessHandle, więc nawet duży wynik nie siedzi w pamięci RAM.
     Gotowy plik oddajemy jako File (odczyt z dysku przy pobieraniu).
  2. Gdy OPFS nie działa (np. tryb prywatny Firefoksa) – pamięć podzielona na strony po 8 MiB
     (bez jednego ogromnego bufora i bez podwajania przy powiększaniu).

  Mediabunny pisze przez StreamTarget kawałki { data, position } – także wstecz (np. uzupełnienie nagłówka moov).
*/
const DIR = 'trimreel-tmp';
const PAGE = 8 * 1024 * 1024;

async function opfsDir() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create: true });
}

/** Usuwa stare pliki tymczasowe (oprócz `keep`). Błędy ignorujemy – plik może być akurat otwarty w innej karcie. */
export async function cleanup(keep = null) {
  try {
    const dir = await opfsDir();
    const names = [];
    for await (const [name] of dir.entries()) if (name !== keep) names.push(name);
    for (const n of names) { try { await dir.removeEntry(n); } catch (e) { /* zajęty */ } }
  } catch (e) { /* brak OPFS */ }
}

/**
 * @param {string} name
 * @returns {Promise<{writable: WritableStream, kind: 'opfs'|'memory', finish: (type:string, fileName:string) => Promise<Blob>, abort: () => void}>}
 */
export async function createTarget(name) {
  try {
    if (!(globalThis.navigator && navigator.storage && navigator.storage.getDirectory)) throw new Error('no opfs');
    const dir = await opfsDir();
    const fh = await dir.getFileHandle(name, { create: true });
    const h = await fh.createSyncAccessHandle();
    h.truncate(0);
    let closed = false;
    const close = () => { if (!closed) { closed = true; try { h.flush(); } catch (e) { /* */ } try { h.close(); } catch (e) { /* */ } } };
    return {
      kind: 'opfs',
      writable: new WritableStream({
        write(c) {
          let off = 0;
          // write() może zapisać mniej niż podano – dopisujemy resztę
          while (off < c.data.byteLength) {
            const n = h.write(c.data.subarray(off), { at: c.position + off });
            if (!(n > 0)) throw new Error('OPFS write failed');
            off += n;
          }
        }
      }),
      async finish(type, fileName) {
        close();
        const f = await fh.getFile();
        // nowy File z nazwą i typem, ale te same dane z dysku (bez kopiowania do RAM)
        return new File([f], fileName, { type });
      },
      abort() { close(); dir.removeEntry(name).catch(() => {}); }
    };
  } catch (e) {
    return memoryTarget();
  }
}

function memoryTarget() {
  const pages = [];
  let size = 0;
  const put = (data, pos) => {
    let o = 0;
    while (o < data.byteLength) {
      const p = Math.floor((pos + o) / PAGE), at = (pos + o) % PAGE;
      if (!pages[p]) pages[p] = new Uint8Array(PAGE);
      const n = Math.min(PAGE - at, data.byteLength - o);
      pages[p].set(data.subarray(o, o + n), at);
      o += n;
    }
    size = Math.max(size, pos + data.byteLength);
  };
  return {
    kind: 'memory',
    writable: new WritableStream({ write(c) { put(c.data, c.position); } }),
    async finish(type, fileName) {
      const parts = [];
      for (let i = 0; i * PAGE < size; i++) {
        const pg = pages[i] || new Uint8Array(PAGE);
        parts.push(pg.subarray(0, Math.min(PAGE, size - i * PAGE)));
      }
      pages.length = 0;
      return new File(parts, fileName, { type });
    },
    abort() { pages.length = 0; }
  };
}
