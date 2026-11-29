// scale.js
// 1:70 ölçek sistemi. Ayrıntılı açıklama README.md → "1:70 ölçek nasıl çalışıyor?"
//
// Üç ayrı uzay vardır ve birbirine karıştırılmaz:
//  1. MAKET uzayı   : 1 birim = fiziksel maketin 1 metresi (1:70 küçültülmüş model).
//                     Sahne ve yüklenen .glb modeller bu birimde tutulur (modelRoot).
//  2. DÜNYA uzayı   : three.js sahnesi, 1 birim = 1 gerçek metre.
//                     worldRoot.scale, maketi dünyaya taşır.
//  3. TAKİP uzayı   : Quest 3'ün baş/el takibi, her zaman gerçek metre.
//                     Bu veri ASLA ölçeklenmez; rig içinde olduğu gibi uygulanır.
//
// "İnsan" görünümünde worldRoot.scale = 70 → maket gerçek boyuta büyür,
// kullanıcının gerçek 1.60 m göz yüksekliği maket içinde 1.60/70 ≈ 0.02286 birime
// karşılık gelir: tam olarak 1:70 maketin içinde duran bir insanın gözü.
// "Maket" görünümünde worldRoot.scale = 1 → maket masa üstünde gerçek boyutuyla durur.

export const SCALE_DENOMINATOR = 70;
export const MODEL_SCALE = 1 / SCALE_DENOMINATOR;
export const REF_HEIGHT = 1.70;     // referans insan boyu (m)
export const REF_EYE_HEIGHT = 1.60; // referans göz yüksekliği (m)
export const SCALED_EYE_HEIGHT = REF_EYE_HEIGHT / SCALE_DENOMINATOR; // ≈ 0.02286 maket birimi

export const ViewMode = Object.freeze({ HUMAN: 'human', MAQUETTE: 'maquette' });

/** worldRoot'a uygulanacak ölçek: maket birimi → dünya metresi */
export function worldScaleFor(mode) {
  return mode === ViewMode.HUMAN ? SCALE_DENOMINATOR : 1;
}

/** Gerçek binadaki metre → maket birimi */
export function realToModel(meters) {
  return meters / SCALE_DENOMINATOR;
}

/** Maket birimi → gerçek binadaki metre */
export function modelToReal(units) {
  return units * SCALE_DENOMINATOR;
}

/** Takip uzayındaki (gerçek) bir yükseklik, maket içinde kaç birime denk gelir */
export function trackingToModel(trackingMeters, mode) {
  return trackingMeters / worldScaleFor(mode);
}

export function scaleLabel(mode) {
  return mode === ViewMode.HUMAN
    ? `1:${SCALE_DENOMINATOR} model · human eye (model ×${SCALE_DENOMINATOR})`
    : `1:${SCALE_DENOMINATOR} model · tabletop (×1)`;
}
