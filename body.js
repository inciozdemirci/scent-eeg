// body.js
// Hocanın sorusu: "How do we smell?" — ziyaretçi kokuyu bedeniyle alır.
// Saf JavaScript (three.js yok), Node ile test edilir.
//
//  1. Waft (yelpazeleme) — SOL EL kokuyu yüze doğru yelpazeler (sağ el yürür).
//       Laboratuvarda ve parfümcülükte kokular doğrudan koklanmaz, elle buruna yelpazelenir.
//       VR: el kokunun içinden yüze doğru hızla yaklaşınca bir "vuruş" sayılır.
//       Webcam: derinlik güvenilir olmadığı için elin ileri-geri sallanması vuruş sayılır.
//       Her vuruş yelpazeleme düzeyini artırır, düzey zamanla söner.
//
//  2. BodySense — eğilmek (baş yüksekliği düşer) → crouch 0…1
//       Sahnede: ağır baz nota molekülleri öne çıkar, hafif baş notalar söner.
//
//  3. volatilityAt — bir koku bölümünde uçuculuk ve burnun alışması (kavramsal model).

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const WAFT_DEFAULTS = Object.freeze({
  nearDist: 0.65,      // VR: el başa bu mesafeden yakınken yaklaşma sayılır (m)
  approachSpeed: 0.35, // VR: yüze doğru bu hızla (m/s) gelen el = vuruş
  shakeSpeed: 0.4,     // webcam: el bu hızla yön değiştirirse = vuruş
  gain: 0.34,          // vuruş başına artış
  decay: 0.45,         // saniyede sönme
  cooldown: 0.22,      // iki vuruş arası en az süre (sn)
});

export class Waft {
  constructor(opts = {}) {
    this.opts = { ...WAFT_DEFAULTS, ...opts };
    this.level = 0;
    this.strokes = 0;
    this.prevDist = null;
    this.prevAnchor = null;
    this.prevV = [0, 0, 0];
    this.acc = 0;
    this.armed = true;
    this.cool = 0;
  }

  /** Masaüstü tuşu ya da düğme: bir yelpaze darbesi gibi. */
  pulse(amount = 0.6) { this.level = clamp(this.level + amount, 0, 1); this.strokes++; }

  /**
   * @param {{dist?: number|null, anchor?: [number, number]|null}} input
   *   dist: VR'da sol elin başa uzaklığı (m)
   *   anchor: webcam'de elin konumu [sağa +, yukarı +, kameraya yakınlık] — üçüncü değer elin görüntüdeki
   *   büyüklüğünden gelir; ele doğru/yüze doğru sallama çoğunlukla bu eksende olur.
   * @returns {{level: number, stroke: boolean}}
   */
  update({ dist = null, anchor = null } = {}, dt = 0) {
    const o = this.opts;
    let stroke = false;
    this.cool = Math.max(0, this.cool - dt);
    if (dt > 0 && dist !== null && Number.isFinite(dist)) {
      if (this.prevDist !== null) {
        const approach = (this.prevDist - dist) / dt; // yüze doğru +
        if (approach < -0.1) this.armed = true;       // el geri gitti: yeni vuruşa hazır
        if (this.armed && this.cool === 0 && dist < o.nearDist && approach > o.approachSpeed) {
          stroke = true; this.armed = false;
        }
      }
      this.prevDist = dist;
    } else this.prevDist = null;

    if (dt > 0 && anchor && dist === null) {
      // webcam karesi render karesinden seyrek gelir: aynı konum tekrar ederse süreyi biriktir
      const same = this.prevAnchor && anchor.every((v, k) => v === this.prevAnchor[k]);
      if (same) this.acc += dt;
      else {
        if (this.prevAnchor) {
          const T = this.acc + dt;
          const v = anchor.map((x, k) => (x - (this.prevAnchor[k] ?? x)) / T);
          // en hızlı eksen; o eksende hızlı hareket yön değiştirince (sallama) = vuruş
          let ax = 0;
          for (let k = 1; k < v.length; k++) if (Math.abs(v[k]) > Math.abs(v[ax])) ax = k;
          const pv = this.prevV[ax] ?? 0;
          if (this.cool === 0 && Math.abs(v[ax]) > o.shakeSpeed && pv !== 0 && Math.sign(v[ax]) !== Math.sign(pv)) stroke = true;
          for (let k = 0; k < v.length; k++) if (Math.abs(v[k]) > o.shakeSpeed * 0.5) this.prevV[k] = v[k];
        }
        this.prevAnchor = anchor.slice();
        this.acc = 0;
      }
    } else if (!anchor) { this.prevAnchor = null; this.prevV = [0, 0, 0]; this.acc = 0; }

    if (stroke) { this.level = clamp(this.level + o.gain, 0, 1); this.strokes++; this.cool = o.cooldown; }
    this.level = Math.max(0, this.level - o.decay * dt);
    return { level: this.level, stroke };
  }
}

export const BODY_DEFAULTS = Object.freeze({
  standHeight: 1.6,   // başlangıç tahmini (m)
  minStand: 1.2,
  crouchStart: 0.12,  // ayakta duruştan bu kadar aşağısı hâlâ "ayakta"
  crouchRange: 0.55,  // bunun kadar daha aşağısı tam eğilme
});

export class BodySense {
  constructor(opts = {}) {
    this.opts = { ...BODY_DEFAULTS, ...opts };
    this.stand = this.opts.standHeight;
    this.crouch = 0;
  }

  /** @param {{head: [number, number, number]}} input  takip uzayında baş konumu (m) */
  update({ head }, dt) {
    const o = this.opts;
    if (!head || !(dt > 0)) return { crouch: this.crouch, stand: this.stand };
    // ayakta boy: en yüksek baş konumunu izler, çok yavaşça unutur
    this.stand = Math.max(o.minStand, Math.max(head[1], this.stand - 0.01 * dt));
    this.crouch = clamp((this.stand - head[1] - o.crouchStart) / o.crouchRange, 0, 1);
    return { crouch: this.crouch, stand: this.stand };
  }
}

/**
 * Bir koku bölümü içindeki uçuculuk ve alışma eğrisi (kavramsal model, ölçülmüş değil).
 * f: bölüm içindeki konum (0 = koku verildi, 1 = bölüm bitti; <0 henüz verilmedi, >1 geçti)
 * Baş notalar hemen yükselip söner, orta notalar ortada, baz notalar geç gelip kalır.
 * Alışma: burnun algıladığı toplam yoğunluk önce hızlı, sonra yavaş düşer.
 */
export function volatilityAt(f) {
  if (f < 0) return { top: 0.06, middle: 0.06, base: 0.06, adapt: 1 };
  if (f > 1) return { top: 0, middle: 0.05, base: 0.3, adapt: 0.35 };
  const adapt = 0.35 + 0.65 * Math.exp(-f * 2.5);
  return {
    top: Math.exp(-3 * f),
    middle: Math.exp(-((f - 0.45) ** 2) / 0.08),
    base: f < 0.2 ? 0 : Math.min(1, ((f - 0.2) / 0.8) ** 0.8),
    adapt,
  };
}

/**
 * Bir koku bölümünde KAYDEDİLMİŞ tepki: bölümün ilk ve son pencerelerinin ortalaması.
 * Canlı ölçüm değildir; deneyde o koku verilirken ne kaydedildiğini özetler.
 * @param {number[]} values pencere değerleri (meditasyon ya da dikkat)
 * @param {number} i0 bölümün ilk penceresi · @param {number} i1 son penceresi (dahil)
 */
export function segmentChange(values, i0, i1, edge = 3) {
  const a = Math.max(0, Math.floor(i0));
  const b = Math.min(values.length - 1, Math.floor(i1));
  if (!(b >= a)) return null;
  const k = Math.max(1, Math.min(edge, Math.floor((b - a + 1) / 2)));
  const mean = (s, e) => { let t = 0; for (let i = s; i <= e; i++) t += values[i]; return t / (e - s + 1); };
  const start = mean(a, a + k - 1);
  const end = mean(b - k + 1, b);
  return { start, end, delta: end - start };
}
