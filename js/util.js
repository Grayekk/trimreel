/* TrimReel – util.js: czas (format i odczyt – z WaveCut), drobne pomocniki. */

/** 65.25 → „1:05.250” (z godzinami, gdy trzeba). */
export function fmtTime(t, withMs = true) {
  if (!Number.isFinite(t)) t = 0;
  const neg = t < 0; t = Math.abs(t);
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, r = ms % 1000;
  const ss = String(s).padStart(2, '0');
  const base = (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + ss;
  return (neg ? '-' : '') + (withMs ? base + '.' + String(r).padStart(3, '0') : base);
}

/** „1:05.250”, „65.25”, „1:02:03,5”, „90” → sekundy (NaN, gdy nie da się odczytać). */
export function parseTime(str) {
  const s = String(str).trim().replace(',', '.');
  if (!s) return NaN;
  if (!/^-?\d*(:\d*){0,2}(\.\d*)?$/.test(s)) return NaN;
  const parts = s.split(':');
  let v = 0;
  for (const p of parts) { if (p === '' || p === '.') return NaN; v = v * 60 + parseFloat(p); }
  return Number.isFinite(v) ? v : NaN;
}
