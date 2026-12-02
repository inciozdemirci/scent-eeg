// Jest motoru testleri:  node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Gesture, GestureEngine, HandGestureTracker, classifyPinch, pinchRatios,
  landmarksFromMediaPipe, DEFAULTS,
} from './gestures.js';

// Sentetik el: bilek orijinde, orta parmak kökü 9 cm yukarıda (el boyu = 0.09 m).
// Parmak uçları açık elde başparmaktan ~9–11 cm uzakta.
function hand({ pinch = null, scale = 1, near = null } = {}) {
  const s = scale;
  const h = {
    wrist: [0, 0, 0],
    middleMCP: [0, 0.09 * s, 0],
    thumbTip: [-0.06 * s, 0.07 * s, 0.02 * s],
    indexTip: [-0.03 * s, 0.17 * s, 0],
    middleTip: [0, 0.18 * s, 0],
    ringTip: [0.025 * s, 0.17 * s, 0],
    pinkyTip: [0.05 * s, 0.14 * s, 0],
  };
  const touch = (k, d) => { h[k] = [h.thumbTip[0] + d * s, h.thumbTip[1], h.thumbTip[2]]; };
  if (pinch) touch(pinch + 'Tip', 0.012);
  if (near) touch(near + 'Tip', 0.016); // ikinci parmak da neredeyse değiyor (belirsizlik)
  return h;
}

const run = (engine, frames, makeHands, dt = 1 / 72) => {
  let r;
  for (let i = 0; i < frames; i++) r = engine.update(makeHands(i), dt);
  return r;
};

test('açık elde oranlar yüksek, pinch yok', () => {
  const r = pinchRatios(hand());
  for (const v of Object.values(r)) assert.ok(v > 0.6, `oran ${v}`);
  assert.equal(classifyPinch(r, null, DEFAULTS), null);
});

test('başparmak + işaret = ileri', () => {
  const e = new GestureEngine();
  const r = run(e, 10, () => ({ right: hand({ pinch: 'index' }) }));
  assert.equal(r.forward, true);
  assert.equal(r.turn, 0);
  assert.equal(r.right.gesture, Gesture.FORWARD);
});

test('başparmak + serçe = sağa, başparmak + yüzük = sola', () => {
  const e1 = new GestureEngine();
  assert.equal(run(e1, 10, () => ({ left: hand({ pinch: 'pinky' }) })).turn, 1);
  const e2 = new GestureEngine();
  assert.equal(run(e2, 10, () => ({ left: hand({ pinch: 'ring' }) })).turn, -1);
});

test('el büyüklüğüne göre normalize: küçük ve büyük elde aynı sonuç', () => {
  for (const scale of [0.7, 1, 1.4]) {
    const e = new GestureEngine();
    const r = run(e, 10, () => ({ right: hand({ pinch: 'index', scale }) }));
    assert.equal(r.forward, true, `scale ${scale}`);
  }
});

test('pinch bırakılınca hareket aynı karede durur', () => {
  const e = new GestureEngine();
  run(e, 10, () => ({ right: hand({ pinch: 'index' }) }));
  const r = e.update({ right: hand() }, 1 / 72);
  assert.equal(r.forward, false);
});

test('hysteresis: press ile release arasında pinch korunur, aktif değilse başlamaz', () => {
  const t = new HandGestureTracker({ holdTime: 0 });
  const mid = hand();
  // işaret parmağını oran ~0.38 olacak şekilde yerleştir (press 0.30 < 0.38 < release 0.45)
  mid.indexTip = [mid.thumbTip[0] + 0.09 * 0.38, mid.thumbTip[1], mid.thumbTip[2]];
  assert.equal(t.update(mid, 0.016).gesture, Gesture.NONE, 'aktif değilken başlamamalı');
  t.update(hand({ pinch: 'index' }), 0.016);
  assert.equal(t.update(mid, 0.016).gesture, Gesture.FORWARD, 'aktifken korunmalı');
});

test('iki parmak aynı anda değerse belirsiz → hareket yok', () => {
  const e = new GestureEngine();
  const r = run(e, 10, () => ({ right: hand({ pinch: 'ring', near: 'pinky' }) }));
  assert.equal(r.turn, 0);
  assert.equal(r.forward, false);
});

test('orta parmak pinch hiçbir hareket üretmez', () => {
  const e = new GestureEngine();
  const r = run(e, 10, () => ({ right: hand({ pinch: 'middle' }) }));
  assert.equal(r.forward, false);
  assert.equal(r.turn, 0);
});

test('kısa titreşim (holdTime altında) hareket başlatmaz', () => {
  const e = new GestureEngine();
  const r = e.update({ right: hand({ pinch: 'index' }) }, 0.01);
  assert.equal(r.forward, false);
});

test('el kaybolunca her şey durur ve durum sıfırlanır', () => {
  const e = new GestureEngine();
  run(e, 10, () => ({ right: hand({ pinch: 'index' }) }));
  const r = e.update({ left: null, right: null }, 1 / 72);
  assert.equal(r.forward, false);
  assert.equal(r.anyTracked, false);
  assert.equal(e.trackers.right.active, null);
});

test('iki el: biri ileri biri sağa → yürürken dön; zıt dönüşler birbirini iptal eder', () => {
  const e = new GestureEngine();
  const r = run(e, 10, () => ({ left: hand({ pinch: 'index' }), right: hand({ pinch: 'pinky' }) }));
  assert.equal(r.forward, true);
  assert.equal(r.turn, 1);
  assert.equal(r.activeHand, 'both');
  const e2 = new GestureEngine();
  const r2 = run(e2, 10, () => ({ left: hand({ pinch: 'ring' }), right: hand({ pinch: 'pinky' }) }));
  assert.equal(r2.turn, 0);
});

test('geçersiz / eksik veri hareket üretmez', () => {
  const e = new GestureEngine();
  const bad = hand({ pinch: 'index' });
  bad.indexTip = [NaN, 0, 0];
  assert.equal(run(e, 10, () => ({ right: bad })).forward, false);
});

test('MediaPipe adaptörü 21 noktayı ortak formata çevirir', () => {
  const pts = Array.from({ length: 21 }, (_, i) => ({ x: i, y: i * 2, z: i / 2 }));
  const lm = landmarksFromMediaPipe(pts);
  assert.deepEqual(lm.wrist, [0, 0, 0]);
  assert.deepEqual(lm.thumbTip, [4, 8, 2]);
  assert.deepEqual(lm.middleMCP, [9, 18, 4.5]);
  assert.deepEqual(lm.pinkyTip, [20, 40, 10]);
  assert.equal(landmarksFromMediaPipe(pts.slice(0, 10)), null);
});

test("walkHand 'right': sol el yürütmez, sağ el yürütür", () => {
  const e = new GestureEngine({ walkHand: 'right' });
  const r = run(e, 10, () => ({ left: hand({ pinch: 'index' }) }));
  assert.equal(r.forward, false);
  assert.equal(r.left.finger, 'index'); // sol el pinch'i yine okunur (şekillendirme için)
  const r2 = run(e, 10, () => ({ left: hand({ pinch: 'index' }), right: hand({ pinch: 'index' }) }));
  assert.equal(r2.forward, true);
  assert.equal(r2.activeHand, 'right');
});
