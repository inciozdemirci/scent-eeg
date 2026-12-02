// gestures.js
// Ortak jest motoru. Hem Quest 3 (WebXR joint verisi) hem masaüstü (MediaPipe
// world landmark verisi) buraya AYNI formatta el verisi gönderir.
// Saf JavaScript'tir; three.js'e bağımlı değildir, bu yüzden Node ile test edilebilir.

export const Gesture = Object.freeze({
  NONE: 'none',
  FORWARD: 'forward',
  TURN_RIGHT: 'turn-right',
  TURN_LEFT: 'turn-left',
});

// Hangi parmak + başparmak pinch'i hangi harekete karşılık gelir.
// "middle" bilerek eşlenmemiştir: orta parmak pinch'i yanlışlıkla
// işaret ya da yüzük parmağı gibi algılanmasın diye aday listesinde tutulur.
export const FINGER_GESTURE = Object.freeze({
  index: Gesture.FORWARD,
  pinky: Gesture.TURN_RIGHT,
  ring: Gesture.TURN_LEFT,
  middle: Gesture.NONE,
});

export const GESTURE_LABEL = Object.freeze({
  [Gesture.NONE]: 'None',
  [Gesture.FORWARD]: 'Forward (thumb + index)',
  [Gesture.TURN_RIGHT]: 'Turn right (thumb + pinky)',
  [Gesture.TURN_LEFT]: 'Turn left (thumb + ring)',
});

// Ortak el formatı: her anahtar [x, y, z] dizisi (metre).
export const LANDMARK_KEYS = Object.freeze([
  'wrist', 'thumbTip', 'indexTip', 'middleTip', 'ringTip', 'pinkyTip', 'middleMCP',
]);

// Pinch eşikleri, el büyüklüğüne oranla tanımlanır (normalize):
//   oran = |başparmak ucu - parmak ucu| / |bilek - orta parmak kökü|
// Açık elde oran ~0.9–1.3, parmaklar değdiğinde ~0.15–0.3 civarındadır.
export const DEFAULTS = Object.freeze({
  pressRatio: 0.30,      // bunun altına inince pinch başlar
  releaseRatio: 0.45,    // bunun üstüne çıkınca pinch biter (hysteresis)
  ambiguityMargin: 0.08, // iki parmak birbirine bu kadar yakınsa: belirsiz → hareket yok
  holdTime: 0.05,        // yeni bir pinch'in etkinleşmesi için gereken süre (sn)
});

export function dist(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = (a[2] ?? 0) - (b[2] ?? 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function isValidHand(lm) {
  if (!lm) return false;
  for (const k of LANDMARK_KEYS) {
    const p = lm[k];
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2] ?? 0)) return false;
  }
  return true;
}

export function handSize(lm) {
  return dist(lm.wrist, lm.middleMCP);
}

export function pinchRatios(lm) {
  const s = handSize(lm);
  if (!(s > 1e-6)) return null;
  return {
    index: dist(lm.thumbTip, lm.indexTip) / s,
    middle: dist(lm.thumbTip, lm.middleTip) / s,
    ring: dist(lm.thumbTip, lm.ringTip) / s,
    pinky: dist(lm.thumbTip, lm.pinkyTip) / s,
  };
}

/**
 * Hangi parmağın pinch yaptığını seçer.
 * Öncelik kuralları:
 *  1. Zaten aktif bir pinch varsa, release eşiğini geçene kadar korunur (hysteresis).
 *  2. Press eşiğinin altındaki parmaklardan en küçük orana sahip olan kazanır.
 *  3. İlk iki aday arasındaki fark ambiguityMargin'den küçükse sonuç belirsizdir
 *     ve hiçbir hareket üretilmez (yanlış hareketi önlemek için).
 */
export function classifyPinch(ratios, active, opts = DEFAULTS) {
  if (!ratios) return null;
  if (active && ratios[active] < opts.releaseRatio) return active;
  const cands = Object.entries(ratios)
    .filter(([, r]) => r < opts.pressRatio)
    .sort((a, b) => a[1] - b[1]);
  if (cands.length === 0) return null;
  if (cands.length > 1 && cands[1][1] - cands[0][1] < opts.ambiguityMargin) return null;
  return cands[0][0];
}

/** Tek bir el için durumlu jest takibi (hysteresis + kısa bekleme). */
export class HandGestureTracker {
  constructor(opts = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.reset();
  }

  reset() {
    this.active = null;       // aktif parmak adı
    this.candidate = null;    // etkinleşmeyi bekleyen parmak
    this.candidateTime = 0;
    this.ratios = null;
    this.tracked = false;
  }

  update(lm, dt) {
    if (!isValidHand(lm)) {
      this.reset(); // el görünmüyor → tüm hareket durur
      return this.state();
    }
    this.tracked = true;
    const ratios = pinchRatios(lm);
    this.ratios = ratios;
    const finger = classifyPinch(ratios, this.active, this.opts);

    if (finger === this.active) {
      this.candidate = null;
      this.candidateTime = 0;
    } else {
      // Pinch bırakıldı ya da başka parmağa geçildi: hareket ANINDA durur.
      this.active = null;
      if (finger === null) {
        this.candidate = null;
        this.candidateTime = 0;
      } else {
        if (this.candidate === finger) this.candidateTime += dt;
        else { this.candidate = finger; this.candidateTime = dt; }
        if (this.candidateTime >= this.opts.holdTime) {
          this.active = finger;
          this.candidate = null;
          this.candidateTime = 0;
        }
      }
    }
    return this.state();
  }

  state() {
    return {
      tracked: this.tracked,
      finger: this.active,
      gesture: this.active ? FINGER_GESTURE[this.active] : Gesture.NONE,
      ratios: this.ratios,
    };
  }
}

/** İki eli birleştirip tek bir hareket komutu üretir. */
export class GestureEngine {
  /** @param opts.walkHand 'any' (varsayılan): iki el de yürütür · 'right': yalnızca sağ el yürütür, sol el serbest kalır (şekillendirme). */
  constructor(opts = {}) {
    const { walkHand = 'any', ...rest } = opts;
    this.walkHand = walkHand;
    this.trackers = { left: new HandGestureTracker(rest), right: new HandGestureTracker(rest) };
  }

  setOptions(opts) {
    const { walkHand, ...rest } = opts;
    if (walkHand) this.walkHand = walkHand;
    for (const t of Object.values(this.trackers)) t.opts = { ...t.opts, ...rest };
  }

  reset() {
    for (const t of Object.values(this.trackers)) t.reset();
  }

  /**
   * @param {{left: object|null, right: object|null}} hands ortak formatta el verisi
   * @param {number} dt saniye
   * @returns {{forward: boolean, turn: -1|0|1, left: object, right: object,
   *            anyTracked: boolean, activeHand: string, activeGesture: string}}
   *          turn: +1 = sağa, -1 = sola
   */
  update(hands, dt) {
    const L = this.trackers.left.update(hands?.left ?? null, dt);
    const R = this.trackers.right.update(hands?.right ?? null, dt);
    const walkL = this.walkHand === 'right' ? Gesture.NONE : L.gesture;
    const gs = [walkL, R.gesture];
    const forward = gs.includes(Gesture.FORWARD);
    const wantRight = gs.includes(Gesture.TURN_RIGHT);
    const wantLeft = gs.includes(Gesture.TURN_LEFT);
    // İki el zıt yönlere dönmek isterse dönüş iptal edilir.
    const turn = wantRight && !wantLeft ? 1 : wantLeft && !wantRight ? -1 : 0;

    const activeL = walkL !== Gesture.NONE;
    const activeR = R.gesture !== Gesture.NONE;
    let activeHand = '—';
    if (activeL && activeR) activeHand = 'both';
    else if (activeL) activeHand = 'left';
    else if (activeR) activeHand = 'right';

    const parts = [];
    if (forward) parts.push(Gesture.FORWARD);
    if (turn === 1) parts.push(Gesture.TURN_RIGHT);
    if (turn === -1) parts.push(Gesture.TURN_LEFT);

    return {
      forward,
      turn,
      left: L,
      right: R,
      anyTracked: L.tracked || R.tracked,
      activeHand,
      activeGesture: parts.length ? parts.join(' + ') : Gesture.NONE,
    };
  }
}

// --- Kaynak adaptörleri -----------------------------------------------------

// WebXR Hand Input joint adları → ortak format
export const XR_JOINT_FOR = Object.freeze({
  wrist: 'wrist',
  thumbTip: 'thumb-tip',
  indexTip: 'index-finger-tip',
  middleTip: 'middle-finger-tip',
  ringTip: 'ring-finger-tip',
  pinkyTip: 'pinky-finger-tip',
  middleMCP: 'middle-finger-phalanx-proximal', // orta parmak kökü (knuckle)
});

// MediaPipe Hand Landmarker indeksleri → ortak format
export const MP_INDEX_FOR = Object.freeze({
  wrist: 0, thumbTip: 4, indexTip: 8, middleTip: 12, ringTip: 16, pinkyTip: 20, middleMCP: 9,
});

/** MediaPipe worldLandmarks (metre) dizisini ortak formata çevirir. */
export function landmarksFromMediaPipe(arr) {
  if (!arr || arr.length < 21) return null;
  const out = {};
  for (const [key, i] of Object.entries(MP_INDEX_FOR)) {
    const p = arr[i];
    out[key] = [p.x, p.y, p.z ?? 0];
  }
  return out;
}
