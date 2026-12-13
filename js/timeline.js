/*
  TrimReel – timeline.js: oś czasu z miniaturami klatek, uchwytami początku/końca i znacznikiem odtwarzania.
  Mysz i dotyk (Pointer Events, duże pola pod palec), klawiatura na uchwytach (←/→ ±1 klatka, Shift ±1 s, Home/End).
*/
import { fmtTime } from './util.js';

export class Timeline {
  /**
   * @param {HTMLElement} root  .tl
   * @param {HTMLElement} ruler .tl-ruler
   * @param {{onSeek?:(t:number, final:boolean)=>void, onRange?:(a:number, b:number, which:'a'|'b', final:boolean)=>void}} cb
   */
  constructor(root, ruler, cb = {}) {
    this.root = root; this.ruler = ruler; this.cb = cb;
    this.canvas = root.querySelector('.tl-thumbs');
    this.el = {
      a: root.querySelector('.tl-a'), b: root.querySelector('.tl-b'), sel: root.querySelector('.tl-sel'),
      sa: root.querySelector('.tl-shade-a'), sb: root.querySelector('.tl-shade-b'), head: root.querySelector('.tl-head')
    };
    this.dur = 1; this.fps = 30; this.a = 0; this.b = 1; this.t = 0;
    this.thumbs = []; // { t, bmp }
    this.minLen = 0.1;
    this.labels = (k) => k;

    root.addEventListener('pointerdown', e => this._down(e));
    for (const w of ['a', 'b']) this.el[w].addEventListener('keydown', e => this._key(e, w));
    new ResizeObserver(() => { this._drawThumbs(); this._ruler(); }).observe(root);
  }

  setDuration(d, fps) {
    this.dur = Math.max(0.001, d); this.fps = fps > 0 ? fps : 30;
    this.minLen = Math.min(this.dur, Math.max(1 / this.fps, 0.1));
    for (const b of this.thumbs) b.bmp && b.bmp.close();
    this.thumbs = [];
    this._drawThumbs(); this._ruler(); this._render();
  }
  setRange(a, b) { this.a = a; this.b = b; this._render(); }
  setTime(t) { this.t = t; this.el.head.style.left = this._pct(t); }

  /** Liczba miniatur dla bieżącej szerokości i proporcji obrazu. */
  thumbSlots(aspect) {
    const w = this.root.clientWidth, h = this.root.clientHeight;
    const tw = Math.max(24, h * aspect);
    const n = Math.max(1, Math.min(40, Math.ceil(w / tw)));
    return { n, times: Array.from({ length: n }, (_, i) => (i + 0.5) * this.dur / n), width: Math.round(tw * devicePixelRatio), height: Math.round(h * devicePixelRatio) };
  }
  addThumb(t, bmp) { this.thumbs.push({ t, bmp }); this._drawThumbs(); }

  _pct(t) { return (Math.max(0, Math.min(1, t / this.dur)) * 100) + '%'; }
  _render() {
    const { a, b } = this, e = this.el;
    e.a.style.left = this._pct(a); e.b.style.left = this._pct(b);
    e.sel.style.left = this._pct(a); e.sel.style.right = (100 - parseFloat(this._pct(b))) + '%';
    e.sa.style.width = this._pct(a); e.sb.style.width = (100 - parseFloat(this._pct(b))) + '%';
    for (const [w, v, lo, hi] of [['a', a, 0, b], ['b', b, a, this.dur]]) {
      const h = e[w];
      h.setAttribute('aria-valuemin', lo.toFixed(3)); h.setAttribute('aria-valuemax', hi.toFixed(3));
      h.setAttribute('aria-valuenow', v.toFixed(3)); h.setAttribute('aria-valuetext', fmtTime(v));
    }
    e.head.style.left = this._pct(this.t);
  }

  _drawThumbs() {
    const c = this.canvas, W = Math.round(c.clientWidth * devicePixelRatio), H = Math.round(c.clientHeight * devicePixelRatio);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    if (!this.thumbs.length) return;
    const first = this.thumbs[0].bmp;
    const tw = Math.max(8, H * first.width / first.height);
    const n = Math.max(1, Math.ceil(W / tw));
    const slotW = W / n;
    for (let j = 0; j < n; j++) {
      const tc = (j + 0.5) * this.dur / n;
      let best = null, bd = Infinity;
      for (const th of this.thumbs) { const d = Math.abs(th.t - tc); if (d < bd) { bd = d; best = th; } }
      if (!best) continue;
      const bm = best.bmp, k = Math.max(slotW / bm.width, H / bm.height);
      const sw = slotW / k, sh = H / k;
      g.drawImage(bm, (bm.width - sw) / 2, (bm.height - sh) / 2, sw, sh, Math.floor(j * slotW), 0, Math.ceil(slotW), H);
    }
    // cienkie przerwy między klatkami – efekt taśmy
    g.fillStyle = 'rgba(0,0,0,.35)';
    for (let j = 1; j < n; j++) g.fillRect(Math.floor(j * slotW), 0, Math.max(1, devicePixelRatio), H);
  }

  _ruler() {
    const w = this.ruler.clientWidth;
    if (!w) return;
    const target = Math.max(2, Math.floor(w / 90));
    const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
    const step = steps.find(s => this.dur / s <= target) || 3600;
    let html = '';
    for (let t = 0; t <= this.dur + 1e-9; t += step) html += `<span style="left:${this._pct(t)}">${fmtTime(t, step < 1)}</span>`;
    this.ruler.innerHTML = html;
  }

  _t(clientX) {
    const r = this.root.getBoundingClientRect();
    return Math.max(0, Math.min(this.dur, (clientX - r.left) / r.width * this.dur));
  }
  _snap(t) { return Math.round(t * this.fps) / this.fps; }

  _down(e) {
    if (e.button !== undefined && e.button !== 0) return;
    const which = e.target.closest('.tl-a') ? 'a' : e.target.closest('.tl-b') ? 'b' : null;
    e.preventDefault();
    const target = which ? this.el[which] : this.root;
    if (which) this.el[which].focus({ preventScroll: true });
    try { target.setPointerCapture(e.pointerId); } catch (err) { /* */ }
    const move = ev => {
      const t = this._t(ev.clientX);
      if (which === 'a') this._setA(this._snap(t), false);
      else if (which === 'b') this._setB(this._snap(t), false);
      else { this.setTime(t); this.cb.onSeek && this.cb.onSeek(t, false); }
    };
    const up = ev => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      const t = this._t(ev.clientX);
      if (which === 'a') this._setA(this._snap(t), true);
      else if (which === 'b') this._setB(this._snap(t), true);
      else this.cb.onSeek && this.cb.onSeek(t, true);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
    move(e);
  }
  _setA(t, final) {
    const a = Math.max(0, Math.min(t, this.b - this.minLen));
    this.a = a; this._render(); this.cb.onRange && this.cb.onRange(a, this.b, 'a', final);
  }
  _setB(t, final) {
    const b = Math.min(this.dur, Math.max(t, this.a + this.minLen));
    this.b = b; this._render(); this.cb.onRange && this.cb.onRange(this.a, b, 'b', final);
  }
  _key(e, w) {
    const cur = w === 'a' ? this.a : this.b, f = 1 / this.fps;
    let v;
    switch (e.key) {
      case 'ArrowLeft': case 'ArrowDown': v = cur - (e.shiftKey ? 1 : f); break;
      case 'ArrowRight': case 'ArrowUp': v = cur + (e.shiftKey ? 1 : f); break;
      case 'PageDown': v = cur - 10; break;
      case 'PageUp': v = cur + 10; break;
      case 'Home': v = 0; break;
      case 'End': v = this.dur; break;
      default: return;
    }
    e.preventDefault(); e.stopPropagation();
    if (w === 'a') this._setA(v, true); else this._setB(v, true);
  }
}
