/*
  TrimReel – player.js: podgląd. Najpierw zwykły <video> (z dźwiękiem, sprzętowo). Gdy przeglądarka nie umie go odtworzyć
  (np. niektóre MKV), a WebCodecs umie zdekodować obraz – podgląd klatka po klatce na <canvas> (bez dźwięku).
  Gdy nie da się ani tak, ani tak – sam komunikat; przycinać można dalej po czasie.
*/
export class Player {
  /**
   * @param {HTMLVideoElement} video
   * @param {HTMLCanvasElement} canvas
   * @param {{onTime?:(t:number)=>void, onState?:(playing:boolean)=>void, onMode?:(mode:'video'|'frames'|'none')=>void}} cb
   */
  constructor(video, canvas, cb = {}) {
    this.v = video; this.c = canvas; this.cb = cb;
    this.mode = 'none'; this.url = null; this.t = 0; this.dur = 0; this.fps = 30;
    this.playing = false; this.stopAt = null; this.raf = 0; this.token = 0;
    this.frameFn = null; this.frameBusy = false; this.frameWant = null;
    video.addEventListener('play', () => this._state(true));
    video.addEventListener('pause', () => this._state(false));
    video.addEventListener('ended', () => this._state(false));
    video.addEventListener('seeked', () => { if (this.mode === 'video' && !this.playing) this._emit(this.v.currentTime); });
  }

  /**
   * @param {File} file
   * @param {{duration:number, fps:number, canDecode:boolean}} meta
   * @param {(t:number, width:number) => Promise<{bmp:ImageBitmap, t:number}|null>} frameFn
   */
  async load(file, meta, frameFn) {
    this.unload();
    const tok = ++this.token;
    this.dur = meta.duration; this.fps = meta.fps || 30; this.frameFn = frameFn; this.t = 0;
    this.url = URL.createObjectURL(file);
    const v = this.v;
    const ok = await new Promise(res => {
      const done = r => { clearTimeout(to); v.removeEventListener('loadeddata', onData); v.removeEventListener('error', onErr); res(r); };
      const onData = () => done(v.videoWidth > 0 && v.videoHeight > 0);
      const onErr = () => done(false);
      const to = setTimeout(() => done(v.readyState >= 2 && v.videoWidth > 0), 8000);
      v.addEventListener('loadeddata', onData);
      v.addEventListener('error', onErr);
      v.src = this.url;
      v.load();
    });
    if (tok !== this.token) return this.mode;
    if (ok) {
      this.mode = 'video';
      v.hidden = false; this.c.hidden = true;
    } else {
      v.removeAttribute('src'); v.load();
      v.hidden = true;
      this.mode = meta.canDecode && frameFn ? 'frames' : 'none';
      this.c.hidden = this.mode !== 'frames';
      if (this.mode === 'frames') this._frame(0);
    }
    this.cb.onMode && this.cb.onMode(this.mode);
    this._emit(0);
    return this.mode;
  }

  unload() {
    this.pause();
    this.token++;
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
    this.v.removeAttribute('src'); try { this.v.load(); } catch (e) { /* */ }
    const g = this.c.getContext('2d'); g && g.clearRect(0, 0, this.c.width, this.c.height);
  }

  get time() { return this.mode === 'video' ? this.v.currentTime : this.t; }

  /** Przejście do czasu t (s). */
  seek(t) {
    t = Math.max(0, Math.min(this.dur, t));
    this.t = t;
    if (this.mode === 'video') {
      // fastSeek przy przeciąganiu byłby szybszy, ale nieprecyzyjny – tu liczy się dokładna klatka
      this.v.currentTime = t;
    } else if (this.mode === 'frames') this._frame(t);
    this._emit(t);
  }

  /** Odtwarzanie od bieżącego miejsca. stopAt – zatrzymaj w tym czasie (koniec zaznaczenia). */
  play(stopAt = null) {
    if (this.playing) return;
    this.stopAt = stopAt;
    if (this.mode === 'video') {
      const p = this.v.play();
      if (p && p.catch) p.catch(() => this._state(false));
      this._loop();
    } else if (this.mode === 'frames') {
      this._state(true);
      let last = performance.now();
      const step = now => {
        if (!this.playing) return;
        this.t = Math.min(this.dur, this.t + (now - last) / 1000); last = now;
        if (this.stopAt != null && this.t >= this.stopAt) { this.t = this.stopAt; this._frame(this.t); this._emit(this.t); this.pause(); return; }
        if (this.t >= this.dur) { this._emit(this.t); this.pause(); return; }
        this._frame(this.t);
        this._emit(this.t);
        this.raf = requestAnimationFrame(step);
      };
      this.raf = requestAnimationFrame(step);
    }
  }
  pause() {
    cancelAnimationFrame(this.raf);
    if (this.mode === 'video') { if (!this.v.paused) this.v.pause(); }
    else if (this.playing) this._state(false);
    this.playing = false;
  }

  _loop() {
    cancelAnimationFrame(this.raf);
    const tick = () => {
      const t = this.v.currentTime;
      if (this.stopAt != null && t >= this.stopAt - 0.0005) {
        this.v.pause(); this.v.currentTime = this.stopAt; this._emit(this.stopAt); return;
      }
      this._emit(t);
      if (!this.v.paused) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  _state(p) {
    this.playing = p;
    if (!p) cancelAnimationFrame(this.raf);
    this.cb.onState && this.cb.onState(p);
  }
  _emit(t) { this.cb.onTime && this.cb.onTime(t); }

  /** Klatka na canvas – tylko jedno żądanie naraz, ostatnie wygrywa. */
  async _frame(t) {
    this.frameWant = t;
    if (this.frameBusy) return;
    this.frameBusy = true;
    const tok = this.token;
    try {
      while (this.frameWant != null && tok === this.token) {
        const want = this.frameWant; this.frameWant = null;
        const w = Math.min(1280, Math.round((this.c.parentElement.clientWidth || 640) * devicePixelRatio));
        let r = null;
        try { r = await this.frameFn(want, w); } catch (e) { r = null; }
        if (tok !== this.token) { r && r.bmp && r.bmp.close(); break; }
        if (r && r.bmp) {
          if (this.c.width !== r.bmp.width || this.c.height !== r.bmp.height) { this.c.width = r.bmp.width; this.c.height = r.bmp.height; }
          this.c.getContext('2d').drawImage(r.bmp, 0, 0);
          r.bmp.close();
        }
      }
    } finally { this.frameBusy = false; }
  }
}
