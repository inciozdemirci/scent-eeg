// eeg-data.js
// İşlenmiş EEG verisini okur ve veri → mekân eşleme kurallarını tanımlar.
// Saf JavaScript (three.js yok), Node ile test edilebilir.
//
// Yayınlanan veri: assets/data/eeg_processed.csv
//   3 saniyelik pencere ortalamaları (yalnızca geçerli örnekler). Ham saniyelik kayıt yayınlanmaz.
//
// Kendi deneyine göre DÜZENLE:
//  - LAPS: kronometredeki tur süreleri (sn). Her tur bir koku.
//  - SCENT_NAMES: koku isimleri. Şimdilik bilinmiyor; liste gelince buraya yazılır.

export const LAPS = [60.18, 37.59, 37.94, 36.97, 34.36, 44.92, 32.07];

export const SCENT_NAMES = [
  'Scent 1', 'Scent 2', 'Scent 3', 'Scent 4', 'Scent 5', 'Scent 6', 'Scent 7',
];

// --- Eşleme kuralları (proje önerisindeki diyagramla birebir aynı) -------------
export const MAPPING = Object.freeze({
  windowSeconds: 3,          // 1 veri penceresi = 3 sn
  metersPerWindow: 1.0,      // 1 pencere = tünelde 1 m (284 sn ≈ 95 m)
  opennessSmoothing: 2,      // meditasyon için Gauss yumuşatma (σ = 2 pencere ≈ 6 sn)
  energySmoothing: 1.2,      // dikkat için Gauss yumuşatma (σ ≈ 3,6 sn)
  contrastLow: 0.1,          // normalize meditasyonda alt %10 → tam kapalı
  contrastHigh: 0.9,         // üst %10 → tam açık
  minHalfWidth: 0.45,        // en kapalı: 0,9 m genişlik
  maxExtraHalfWidth: 8.0,    // en açık: ~16,9 m genişlik
  minArchHeight: 2.05,       // en kapalı: 2,05 m tavan
  maxExtraArchHeight: 7.0,   // en açık: ~9 m kemer (tepesi açık)
  roofGapMax: 0.97,          // tavan açıklığı (0–1); 1 = tamamen açık
  attentionPeak: 60,         // dikkat ≥ 60 → kırmızı kristal
  meditationPeak: 60,        // meditasyon ≥ 60 → yükselen ışık + yavaşlama
  calmSlowdown: 0.6,         // rahat anlarda yürüme hızı en fazla %60 azalır
  calmSpread: 0.9,           // yavaşlamanın etki alanı (σ, pencere)
});

export function parseProcessedCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  if (lines.length < 2) return [];
  const head = lines[0].split(',').map((s) => s.trim());
  const iT = head.indexOf('t_start');
  const iA = head.indexOf('attention');
  const iM = head.indexOf('meditation');
  const iV = head.indexOf('valid_fraction');
  if (iT < 0 || iA < 0 || iM < 0) throw new Error('CSV header is missing t_start / attention / meditation');
  const rows = [];
  for (let n = 1; n < lines.length; n++) {
    const c = lines[n].split(',');
    const t = parseFloat(c[iT]);
    const attention = parseFloat(c[iA]);
    const meditation = parseFloat(c[iM]);
    if (![t, attention, meditation].every(Number.isFinite)) continue;
    rows.push({ t, attention, meditation, valid: iV < 0 ? 1 : parseFloat(c[iV]) });
  }
  return rows.sort((a, b) => a.t - b.t);
}

export function gaussianSmooth(arr, sigma, radius = 6) {
  return arr.map((_, i) => {
    let s = 0;
    let w = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = i + k;
      if (j < 0 || j >= arr.length) continue;
      const g = Math.exp(-(k * k) / (2 * sigma * sigma));
      s += arr[j] * g;
      w += g;
    }
    return s / w;
  });
}

export function normalize(arr) {
  const lo = Math.min(...arr);
  const hi = Math.max(...arr);
  const span = hi - lo || 1;
  return arr.map((v) => (v - lo) / span);
}

export function smoothstep(a, b, x) {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** Bir dizide kesirli indeksle doğrusal okuma (sınırlarda kırpılır). */
export function sampleAt(arr, fi) {
  const n = arr.length;
  const f = Math.max(0, Math.min(n - 1, fi));
  const i = Math.floor(f);
  const j = Math.min(n - 1, i + 1);
  const u = f - i;
  return arr[i] * (1 - u) + arr[j] * u;
}

/**
 * Veri → mekân eşlemesinin tamamı.
 *   O (açıklık 0–1)  ← meditasyon: yumuşat, normalize et, kontrastı artır
 *   E (enerji 0–1)   ← dikkat: yumuşat, normalize et
 *   attentionPeaks   ← dikkat ≥ 60 olan pencereler
 *   calmPeaks        ← meditasyon ≥ 60 olan pencereler
 */
export function buildMapping(rows, m = MAPPING) {
  const A = rows.map((r) => r.attention);
  const M = rows.map((r) => r.meditation);
  const O = normalize(gaussianSmooth(M, m.opennessSmoothing))
    .map((v) => smoothstep(m.contrastLow, m.contrastHigh, v));
  const E = normalize(gaussianSmooth(A, m.energySmoothing));
  const attentionPeaks = [];
  const calmPeaks = [];
  rows.forEach((r, i) => {
    if (r.attention >= m.attentionPeak) attentionPeaks.push(i);
    if (r.meditation >= m.meditationPeak) calmPeaks.push(i);
  });
  return { N: rows.length, rows, A, M, O, E, attentionPeaks, calmPeaks };
}

// Açıklık (0–1) → tünel kesiti (gerçek metre)
export const halfWidthFor = (o, m = MAPPING) => m.minHalfWidth + Math.pow(o, 1.4) * m.maxExtraHalfWidth;
export const archHeightFor = (o, m = MAPPING) => m.minArchHeight + o * m.maxExtraArchHeight;
export const roofGapFor = (o, m = MAPPING) => o * (Math.PI / 2) * m.roofGapMax; // açık açı (rad)

/** Rahatlık zirvesine yakınlık (0–1). fi = kesirli pencere indeksi. */
export function calmStrengthAt(fi, map, m = MAPPING) {
  let s = 0;
  for (const i of map.calmPeaks) {
    const d = fi - i;
    const extra = Math.min(1, (map.M[i] - m.meditationPeak) / 13);
    s = Math.max(s, Math.exp(-(d * d) / (2 * m.calmSpread * m.calmSpread)) * (0.6 + 0.4 * extra));
  }
  return s;
}

export function speedFactorAt(fi, map, m = MAPPING) {
  return 1 - m.calmSlowdown * calmStrengthAt(fi, map, m);
}

export function lapBounds(laps = LAPS) {
  const b = [0];
  for (const l of laps) b.push(b[b.length - 1] + l);
  return b;
}

/** Verilen saniyenin hangi kokuya düştüğü (yoksa -1). */
export function segmentIndexAt(t, laps = LAPS) {
  const b = lapBounds(laps);
  for (let i = 0; i < laps.length; i++) if (t >= b[i] && t < b[i + 1]) return i;
  return -1;
}

const round1 = (v) => Math.round(v * 10) / 10;

/** Pencereleri kokulara böler (pencere başlangıç zamanına göre). */
export function segmentize(rows, laps = LAPS, names = SCENT_NAMES) {
  const b = lapBounds(laps);
  return laps.map((_, i) => {
    const seg = rows.filter((r) => r.t >= b[i] && r.t < b[i + 1]);
    const mean = (k) => (seg.length ? round1(seg.reduce((s, r) => s + r[k], 0) / seg.length) : NaN);
    return { index: i, name: names[i] ?? `Scent ${i + 1}`, start: b[i], end: b[i + 1],
      mean: { attention: mean('attention'), meditation: mean('meditation') } };
  });
}
