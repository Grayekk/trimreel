<p align="center">
  <img src="icons/icon-192.png" width="120" alt="TrimReel">
</p>

# TrimReel

<p align="center"><b>Przytnij klip i zmieść go w limicie Discorda – w całości w przeglądarce.</b><br>
<i>Trim a clip and fit it under Discord’s size limit – entirely in your browser.</i></p>

<p align="center">
  <a href="https://grayekk.github.io/trimreel/?lang=pl"><b>🇵🇱 Otwórz po polsku</b></a>
  &nbsp;·&nbsp;
  <a href="https://grayekk.github.io/trimreel/?lang=en"><b>🇬🇧 Open in English</b></a>
</p>

<p align="center"><a href="#-polski">Polski</a> · <a href="#-english">English</a> · <a href="#dla-programistów--for-developers">Dla programistów / For developers</a></p>

<p align="center">
  <img src="docs/zrzut.png" width="640" alt="TrimReel na komputerze (ciemny motyw): podgląd filmu, oś czasu z miniaturami i uchwytami, plan „Zmieść w limicie” dla Discorda 10 MB">
  &nbsp;
  <img src="docs/zrzut-telefon.png" width="190" alt="TrimReel na telefonie (ciemny motyw): pionowy film i oś czasu z uchwytami pod palec">
</p>

---

## 🇵🇱 Polski

TrimReel to darmowe przycinanie i kompresja wideo, które działa **w 100% w Twojej przeglądarce**. Powstało głównie po to, żeby klip zmieścił się w limicie Discorda. Nie ma konta, reklam ani serwera, a film nie opuszcza urządzenia.

Należy do rodziny darmowych narzędzi [Grayekk](https://grayekk.github.io/): PixTrim, WaveCut, PageDesk, LoopKit, PermaQR, ClearLink i PureAux.

### Co potrafi

- **Wgrywanie**: przeciągnij i upuść albo wybierz plik MP4, MOV, WebM lub MKV. TrimReel pokazuje rozdzielczość, liczbę klatek, długość, wagę i kodeki.
- **Podgląd i oś czasu**: miniatury klatek i przeciągane uchwyty początku i końca (mysz, palec, klawiatura). Czas możesz też wpisać ręcznie (`1:05.250` albo `65.25`).
- **Zmieść w limicie** (główna funkcja):
  - presety **Discord 10 MB**, **Discord Nitro Basic 50 MB**, **Discord Nitro 500 MB**, **WhatsApp 16 MB**, **e-mail 25 MB** albo własna wartość w MB,
  - bitrate liczony z długości zaznaczenia, z rezerwą 4% na kontener i dźwiękiem AAC 96–128 kb/s,
  - gdy na piksel przypada za mało danych, TrimReel sam obniża rozdzielczość (1080p → 720p → 480p) i/lub liczbę klatek (60 → 30), a potem **pokazuje, co wybrał i dlaczego**,
  - jeśli nawet 480p przy 30 kl./s nie da przyzwoitej jakości, pokazuje komunikat z przyciskiem **„Skróć do ~X s”**,
  - **po eksporcie sprawdza rzeczywistą wagę pliku.** Gdy przekracza limit, koduje jeszcze raz z niższym bitrate (do 4 przejść). Plik za duży na limit nigdy nie trafia do pobrania.
- **Tylko przytnij**: cięcie bez ponownego kodowania, które trwa ułamek sekundy i nie traci jakości. Początek przesuwa się do najbliższej wcześniejszej klatki kluczowej, a TrimReel z góry pokazuje, do której.
- **Zaawansowane**: rozdzielczość, liczba klatek, jakość albo własny bitrate, bitrate dźwięku.
- **Dźwięk**: wyciszenie (bez ścieżki dźwiękowej) i głośność 0–200%. Powyżej 100% działa limiter, więc nie ma przesterowania.
- **Postęp**: pasek z procentem, szacowany pozostały czas i przycisk „Anuluj”.
- **Eksport**: MP4 (H.264 + AAC), który odtwarza się w podglądzie Discorda, na iPhonie, Androidzie i w przeglądarkach. Nazwa to oryginał z dopiskiem `_discord` (presety Discorda) albo `_cut`. Pionowe filmy z telefonu zostają pionowe, bo obrót jest „wpalony” w klatki.

| Skrót | Działanie |
|---|---|
| <kbd>Spacja</kbd> | odtwórz / pauza (w zaznaczeniu – do jego końca) |
| <kbd>I</kbd> / <kbd>O</kbd> | początek / koniec zaznaczenia w miejscu kursora |
| <kbd>←</kbd> <kbd>→</kbd> | ±1 klatka (z <kbd>Shift</kbd> – ±1 s) |
| <kbd>A</kbd> | cały film |
| <kbd>Home</kbd> / <kbd>End</kbd> | kursor na początek / koniec zaznaczenia |

### Prywatność

- Filmy nie są nigdzie wysyłane. Odczytuje, koduje i zapisuje je Twoja przeglądarka (WebCodecs w Web Workerze).
- Nie ma serwera, analityki, ciasteczek, kont ani reklam. Polityka bezpieczeństwa strony (CSP) blokuje połączenia z innymi adresami, a biblioteki leżą lokalnie w `vendor/`, bez CDN.
- Z pliku wynikowego znikają metadane źródła, np. lokalizacja GPS z telefonu.
- W przeglądarce zapisuje się tylko wybrany język i ostatni limit (`localStorage`).
- Wynik eksportu trafia tymczasowo do prywatnego folderu strony na dysku (OPFS), żeby duże pliki nie zajmowały pamięci RAM. Jest usuwany przy następnym eksporcie albo przy kolejnym otwarciu strony.

### Obsługiwane przeglądarki

TrimReel koduje obraz przez **WebCodecs** (sprzętowo, gdy to możliwe). Tam, gdzie czegoś brakuje, przełącza się na wolniejszą ścieżkę zapasową.

| Przeglądarka | WebCodecs (H.264) | AAC | Uwagi |
|---|---|---|---|
| Chrome / Edge 94+ (Windows, macOS, Android) | ✅ | ✅ wbudowany | **przetestowane: Chrome 159 i Edge 159 na Windows 11** (cały zestaw testów niżej) |
| Safari 16.4+ (macOS, iOS) | ✅ | ✅ wbudowany od Safari 26, wcześniej koder WASM | MOV z iPhone’a (HEVC) dekoduje się sprzętowo |
| Firefox 130+ (komputer) | ✅ | koder WASM (`@mediabunny/aac-encoder`, ~1 MB) | Firefox nie ma AAC w WebCodecs |
| Starsze / bez WebCodecs | ❌ | – | całość przez ffmpeg.wasm (wolno, ~32 MB do pobrania raz) |

Dekodowanie HEVC (iPhone) zależy od systemu i karty graficznej. Gdy przeglądarka go nie ma, TrimReel używa FFmpeg. Plik, którego `<video>` nie umie odtworzyć, dostaje podgląd klatka po klatce (bez dźwięku) albo sam komunikat, a przycinać według czasu można dalej.

### Na telefonie

Podstawowe przycinanie i „Zmieść w limicie” działają na telefonie: uchwyty mają 44 px, a strona nie przewija się w bok. Wybierz **Dodaj do ekranu głównego** (Safari: Udostępnij, Chrome: menu ⋮). TrimReel uruchomi się jak aplikacja i **działa bez internetu**.

### Uczciwie: ograniczenia

- **Pliki powyżej ~2 GB**: TrimReel czyta wejście kawałkami i zapisuje wynik na dysk (OPFS), ale przeglądarki mają ograniczoną pamięć. Przy bardzo dużych plikach, na telefonie i w trybie FFmpeg eksport może się nie udać. Aplikacja ostrzega przed takim plikiem.
- **ffmpeg.wasm jest jednowątkowy**, więc wolny: kilka do kilkunastu klatek na sekundę dla Full HD. To tylko ścieżka zapasowa (np. MKV z Xvid).
- **„Tylko przytnij”** nie zmniejsza wagi i zaczyna się od klatki kluczowej. Koniec jest dokładny.
- **HDR** jest zapisywany jako SDR, więc kolory mogą się nieco różnić.
- Megabajty liczymy dziesiętnie (1 MB = 1 000 000 B). To ostrzejsza interpretacja, więc plik zmieści się niezależnie od tego, jak serwis liczy limit.

---

## 🇬🇧 English

TrimReel trims and compresses videos **100% in your browser**, mainly so a clip fits under Discord’s upload limit. No account, no ads, no server, and your video never leaves your device.

- **Upload**: drag and drop or pick an MP4, MOV, WebM or MKV file. TrimReel shows the resolution, frame rate, length, size and codecs.
- **Preview and timeline**: frame thumbnails, draggable start/end handles (mouse, touch, keyboard), and times you can type (`1:05.250` or `65.25`). Shortcuts: <kbd>Space</kbd> play/pause, <kbd>I</kbd>/<kbd>O</kbd> set start/end, <kbd>←</kbd><kbd>→</kbd> ±1 frame (<kbd>Shift</kbd>: ±1 s).
- **Fit the limit** (the main feature):
  - presets **Discord 10 MB**, **Nitro Basic 50 MB**, **Nitro 500 MB**, **WhatsApp 16 MB**, **email 25 MB** or a custom size,
  - the bitrate comes from the clip length (4% reserve, AAC audio at 96–128 kb/s),
  - when the bits per pixel are too low, TrimReel lowers the resolution (1080p → 720p → 480p) and/or the frame rate (60 → 30) **and explains why**,
  - if even 480p at 30 fps isn’t decent, it suggests **“Shorten to ~X s”**,
  - **it checks the real size after export** and automatically re-encodes at a lower bitrate if needed. A file over the limit is never offered for download.
- **Trim only**: a cut without re-encoding (instant, lossless). The start snaps to the previous keyframe, and TrimReel tells you which one beforehand.
- **Advanced**: resolution, frame rate, quality or a custom bitrate, audio bitrate. **Sound**: mute, volume 0–200% with a limiter.
- **Progress** with percentage, time left and **Cancel**. **Export**: MP4 (H.264 + AAC) that plays in Discord’s preview, on iPhone, Android and in browsers, named `original_discord.mp4` or `original_cut.mp4`. Vertical phone videos stay vertical.
- **Private**: no uploads, no CDN, no analytics, no cookies. Source metadata (e.g. phone GPS location) is stripped. Works offline as a PWA. Polish/English UI, light and dark theme.

**Browsers:** WebCodecs encoding in Chrome/Edge 94+ (tested: Chrome 159 and Edge 159 on Windows 11), Safari 16.4+ and Firefox 130+. Firefox gets AAC from a small WASM encoder. Without WebCodecs, or for codecs the browser can’t decode (e.g. Xvid in MKV), TrimReel falls back to single-threaded ffmpeg.wasm (~32 MB, loaded once, from this same site).

**Limitations:** files over ~2 GB may fail (browser memory). The ffmpeg.wasm fallback is slow. “Trim only” can’t reduce the size. HDR is saved as SDR. 1 MB = 1,000,000 bytes (the stricter reading of “10 MB”).

---

## Dla programistów / For developers

Czysty HTML, CSS i JavaScript (moduły ES), bez frameworków i **bez kroku budowania**. Biblioteki leżą lokalnie w `vendor/` razem z licencjami. Nic z `node_modules` nie trafia na stronę.

### Uruchomienie lokalne / Running locally

Wystarczy dowolny serwer statyczny. Bezpośrednie otwarcie pliku (`file://`) nie zadziała, bo moduły ES i Web Workery tego wymagają.

```bash
npx serve .                 # albo: python -m http.server 8080
# lub z narzędziami projektu:
npm install && npm run serve   # http://localhost:8080
```

### Pliki / Files

| Plik | Co robi |
|---|---|
| `index.html`, `css/style.css`, `js/i18n.js` | strona, style (spójne z PixTrim i WaveCut), SEO, tłumaczenia PL/EN |
| `js/app.js` | interfejs: wczytywanie, zaznaczenie, tryby, plan, eksport, postęp, skróty, Service Worker |
| `js/timeline.js` | oś czasu z miniaturami, uchwytami (Pointer Events) i obsługą klawiatury |
| `js/player.js` | podgląd: `<video>`, a gdy nie umie – klatki z WebCodecs na `<canvas>` |
| `js/util.js` | format i odczyt czasu |
| **`js/engine/`** | **silnik wideo** (rozbudowany silnik WaveCut). API: [js/engine/README.md](js/engine/README.md) |
| `sw.js`, `manifest.webmanifest` | praca offline, instalacja (PWA) |
| `tools/` | narzędzia deweloperskie: serwer, vendor, fikstury, testy, zrzuty, ikony |

### Silnik: decyzje techniczne / Engine: technical decisions

- **Główna ścieżka: WebCodecs + [Mediabunny](https://mediabunny.dev/).** Mediabunny demuksuje MP4/MOV/WebM/MKV, steruje `VideoDecoder`/`VideoEncoder`/`AudioEncoder` i zapisuje MP4 (z `fastStart`). Działa w **Web Workerze**, czyta plik **strumieniowo** (`BlobSource`, bez wczytywania całości do RAM) i zapisuje wynik **do OPFS** (zapis pozycyjny na dysku). Dopiero gdy OPFS nie działa, używa pamięci podzielonej na strony po 8 MiB. Kodowanie sprzętowe jest wielokrotnie szybsze od ffmpeg.wasm: 60 s 1080p60 → 10 MB w ok. 5 s (RTX 5070, Chrome 159).
- **Ponowne użycie WaveCut:** `js/engine/` wyrósł z silnika audio WaveCut: ten sam protokół workera z przerywaniem przez `AbortSignal` (zamknięcie workera), leniwie ładowany `ffmpeg.js` (rozbudowany o wideo i WORKERFS), `limiter.js` (głośność >100% bez przesterowania), wykrywanie AAC z `aac.js`. Części czysto audio (LUFS, MP3, WAV) zostały w WaveCut.
- **Fallback: ffmpeg.wasm w wersji JEDNOWĄTKOWEJ** (`@ffmpeg/core`), ładowany leniwie tylko wtedy, gdy WebCodecs nie umie zdekodować źródła albo zakodować H.264/AAC. **Dlaczego nie wielowątkowy z `coi-serviceworker`:** wielowątkowy ffmpeg.wasm wymaga `SharedArrayBuffer`, czyli nagłówków COOP/COEP, których GitHub Pages nie ustawia. `coi-serviceworker` obchodzi to przeładowaniem strony przez Service Worker. Komplikuje to jednak własny SW (offline), wymusza `require-corp` na wszystkim i psuje pierwsze otwarcie. Skoro FFmpeg to tylko plan B (główną pracę robi sprzętowy WebCodecs), prostota i niezawodność wygrywają z szybkością. Plik wejściowy jest montowany przez **WORKERFS**, więc FFmpeg czyta go z dysku, bez kopiowania do pamięci WASM. Test `npm run smoke` sprawdza ten fallback na serwerze z nagłówkami jak GitHub Pages (`crossOriginIsolated === false`).
- **„Tylko przytnij”**: Mediabunny w trybie `copy: 'forced'`, z początkiem ustawionym dokładnie na klatce kluczowej ≤ start (`EncodedPacketSink.getKeyPacket`). Pierwsza klatka pliku jest więc kluczowa w każdym odtwarzaczu, bez list edycji. Kontener zostaje zgodny z kodekami: H.264/HEVC → MP4, VP8/VP9/AV1 z WebM → WebM, reszta → MKV.
- **Pion z telefonu:** przy kodowaniu obrót jest „wpalany” w klatki (`allowTransformationMetadata: false`), więc wynik 1080×1920 jest pionowy w każdym odtwarzaczu. W trybie bez kodowania zostaje oryginalna metadana obrotu.
- **Presety limitów** są w jednym obiekcie `LIMITS` w [`js/engine/planner.js`](js/engine/planner.js). Gdy Discord zmieni limity, wystarczy zmienić liczby tam. Tam są też progi (`TUNING`).

### Testy / Tests

```bash
npm install        # narzędzia: mediabunny, ffmpeg.wasm, ffmpeg-static, playwright-core
npm test           # node --test: planer „Zmieść w limicie” (presety, drabinka rozdzielczości/FPS, „skróć do X s”, 2. przejście)
npm run check      # node --check wszystkich plików JS
npm run fixtures   # pliki testowe (ffmpeg-static): 1080p60 60 s, pion 9:16 z obrotem, MOV HEVC/H.264 jak z iPhone’a,
                   # WebM VP9+Opus i MKV jak z OBS, MKV z Xvid (fallback), 4 min (za długi), bez dźwięku
npm run smoke      # test w Chrome/Edge z systemu – lista kontrolna przez interfejs + analiza wyników zewnętrznym ffmpeg
npm run shots      # zrzuty do docs/
npm run assets     # ikony PWA i og.png z logo.svg
npm run vendor     # odtworzenie vendor/ z npm
```

### Licencje / Licenses

Kod TrimReel: **MIT** © Grayekk ([LICENSE](LICENSE)). Biblioteki w `vendor/` mają własne licencje (pliki `LICENSE` i `SOURCE.md` w podfolderach):

| Biblioteka | Licencja | Kiedy jest ładowana |
|---|---|---|
| [Mediabunny](https://github.com/Vanilagy/mediabunny) 1.66.7 | **MPL-2.0** (copyleft na poziomie pliku – pliki niezmienione) | zawsze |
| [@mediabunny/aac-encoder](https://github.com/Vanilagy/mediabunny/tree/main/packages/aac-encoder) 1.66.7 | **MPL-2.0**; zawiera koder AAC z FFmpeg na **LGPL-2.1** | tylko bez AAC w WebCodecs (np. Firefox). Jedyna zmiana: ścieżka importu `mediabunny` (opis w `vendor/mediabunny-aac/SOURCE.md`) |
| [@ffmpeg/ffmpeg](https://github.com/ffmpegwasm/ffmpeg.wasm) 0.12.15 | **MIT** | tylko w trybie zapasowym |
| [@ffmpeg/core](https://github.com/ffmpegwasm/ffmpeg.wasm) 0.12.10 (FFmpeg + **x264**) | **GPL-2.0-or-later** | tylko w trybie zapasowym, jako osobny, niezmieniony plik WASM. Kod źródłowy: link w `vendor/ffmpeg/SOURCE.md` |

Rdzeń ffmpeg.wasm zawiera x264, więc jest na GPL. TrimReel ładuje go jako osobny, niezmieniony program (osobny worker i plik WASM), wskazuje jego źródła i licencję, a sam kod TrimReel zostaje na MIT. Jeśli rozpowszechniasz TrimReel razem z `vendor/ffmpeg/`, rozpowszechniasz też ten program GPL: dołącz informację o licencji i źródłach (są w `vendor/ffmpeg/SOURCE.md`).
