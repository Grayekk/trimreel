/*
  WaveCut engine – limiter.js: limiter szczytów z wyprzedzeniem (look-ahead, brick-wall), strumieniowy.
  Czysty JavaScript – działa w Web Workerze i w Node.

  Gwarancja: żadna próbka wyjściowa nie przekroczy progu (ceiling). Jak to działa:
  1. dla każdej próbki liczymy wymagane wzmocnienie g = min(1, próg / |najgłośniejszy kanał|),
  2. minimum kroczące g z okna wyprzedzenia L próbek,
  3. średnia krocząca tego minimum z L próbek – płynne ściszenie zaczyna się L próbek przed szczytem
     i w samym szczycie jest ≤ wymaganego (każdy składnik średniej obejmuje ten szczyt),
  4. powolny powrót (release) – wzmocnienie nigdy nie rośnie szybciej niż pozwala release ani ponad wartość z kroku 3.
  Sygnał jest opóźniony o L-1 próbek wewnątrz limitera; process() i flush() razem zwracają dokładnie tyle próbek, ile weszło.
*/

export class Limiter {
  /**
   * @param {number} channels
   * @param {number} sampleRate
   * @param {{ceilingDb?:number, lookaheadMs?:number, releaseMs?:number}} [o]
   */
  constructor(channels, sampleRate, o = {}) {
    this.nch = channels;
    this.ceil = Math.pow(10, (o.ceilingDb ?? -1) / 20);
    const L = this.L = Math.max(2, Math.round(sampleRate * (o.lookaheadMs ?? 5) / 1000));
    this.rel = 1 - Math.exp(-1 / (sampleRate * (o.releaseMs ?? 80) / 1000));
    // monotoniczna kolejka (minimum kroczące): indeksy i wartości w buforze cyklicznym
    this.qi = new Float64Array(L + 1); this.qv = new Float64Array(L + 1);
    this.qh = 0; this.qt = 0; this.qn = 0;
    // średnia krocząca minimum
    this.box = new Float64Array(L).fill(1); this.bi = 0; this.bsum = L;
    // linia opóźniająca dźwięku
    this.dl = Array.from({ length: channels }, () => new Float32Array(L));
    this.t = 0;            // indeks kolejnej próbki wejściowej
    this.env = 1;
    this.minGain = 1;      // najmocniejsze ściszenie (do raportu)
  }

  _step(gReq, frame, out, o) {
    const { L, qi, qv } = this, cap = L + 1, t = this.t;
    // minimum kroczące z okna [t-L+1, t]
    while (this.qn && qv[(this.qt - 1 + cap) % cap] >= gReq) { this.qt = (this.qt - 1 + cap) % cap; this.qn--; }
    qi[this.qt] = t; qv[this.qt] = gReq; this.qt = (this.qt + 1) % cap; this.qn++;
    while (qi[this.qh] <= t - L) { this.qh = (this.qh + 1) % cap; this.qn--; }
    const mm = qv[this.qh];
    // średnia z ostatnich L minimów
    this.bsum += mm - this.box[this.bi]; this.box[this.bi] = mm; this.bi = (this.bi + 1) % L;
    let s = this.bsum / L;
    if (s > 1) s = 1;
    // powrót
    let env = this.env + (1 - this.env) * this.rel;
    if (s < env) env = s;
    this.env = env;
    if (env < this.minGain) this.minGain = env;
    // bieżącą próbkę zapisujemy na pozycji t % L; próbka sprzed L-1 kroków leży na (t+1) % L (przy L ≥ 2 to inne miejsce)
    const slot = t % L, rd = (t + 1) % L, c = this.ceil;
    const emit = t >= L - 1;
    for (let ch = 0; ch < this.nch; ch++) {
      const d = this.dl[ch];
      d[slot] = frame ? frame[ch] : 0;
      if (emit) {
        let y = d[rd] * env;
        if (y > c) y = c; else if (y < -c) y = -c;   // zabezpieczenie przed błędem zaokrągleń
        out[ch][o] = y;
      }
    }
    this.t++;
    return emit;
  }

  /**
   * Przetwarza fragment. @param {Float32Array[]} input – po jednej tablicy na kanał.
   * @returns {Float32Array[]} wyjście (na początku strumienia krótsze o L-1 próbek – resztę oddaje flush()).
   */
  process(input) {
    const n = input[0].length, nch = this.nch, c = this.ceil;
    const avail = Math.max(0, Math.min(n, this.t + n - (this.L - 1)));
    const out = Array.from({ length: nch }, () => new Float32Array(avail));
    const frame = new Float32Array(nch);
    let o = 0;
    for (let i = 0; i < n; i++) {
      let pk = 0;
      for (let ch = 0; ch < nch; ch++) { const v = (input[ch] || input[0])[i]; frame[ch] = v; const a = v < 0 ? -v : v; if (a > pk) pk = a; }
      const g = pk > c ? c / pk : 1;
      if (this._step(g, frame, out, o)) o++;
    }
    return out;
  }

  /** Oddaje ostatnie L-1 próbek z linii opóźniającej. */
  flush() {
    const k = Math.min(this.L - 1, this.t);
    const out = Array.from({ length: this.nch }, () => new Float32Array(k));
    const pending = this.t < this.L - 1 ? this.t : this.L - 1;
    // dopychamy ciszę, żeby wypchnąć zaległe próbki (cisza nie wymaga ściszenia)
    const tmp = Array.from({ length: this.nch }, () => new Float32Array(1));
    let o = 0;
    for (let i = 0; i < this.L - 1 && o < pending; i++) {
      if (this._step(1, null, tmp, 0)) { for (let ch = 0; ch < this.nch; ch++) out[ch][o] = tmp[ch][0]; o++; }
    }
    return out.map(a => a.subarray(0, o));
  }
}
