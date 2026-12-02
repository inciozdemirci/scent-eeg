// Yelpazeleme, eğilme ve koku modeli testleri: node --test *.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Waft, BodySense, volatilityAt, segmentChange } from './body.js';

test('VR: el yüze doğru hızla gelince yelpaze vuruşu sayılır, durgun el sayılmaz', () => {
  const w = new Waft();
  let r;
  for (let i = 0; i < 20; i++) r = w.update({ dist: 0.5 }, 0.02); // el duruyor
  assert.equal(w.strokes, 0);
  // üç kez: yüze yaklaş (0.6 → 0.3), geri git (0.3 → 0.6)
  for (let rep = 0; rep < 3; rep++) {
    for (let i = 0; i <= 10; i++) r = w.update({ dist: 0.6 - 0.03 * i }, 0.02);
    for (let i = 0; i <= 10; i++) r = w.update({ dist: 0.3 + 0.03 * i }, 0.02);
  }
  assert.equal(w.strokes, 3);
  assert.ok(r.level > 0.35, `level ${r.level}`);
});

test('webcam: el sallanınca vuruş sayılır, düzey zamanla söner', () => {
  const w = new Waft();
  let y = 0.2;
  for (let i = 0; i < 60; i++) { y += (Math.floor(i / 6) % 2 ? -1 : 1) * 0.02; w.update({ anchor: [0.2, y] }, 0.02); }
  assert.ok(w.strokes >= 3, `strokes ${w.strokes}`);
  const lvl = w.level;
  for (let i = 0; i < 100; i++) w.update({ anchor: null }, 0.02);
  assert.ok(w.level < lvl);
});

test('düğme / tuş darbesi düzeyi artırır', () => {
  const w = new Waft();
  w.pulse();
  assert.ok(w.level >= 0.6);
});

test('eğilmek crouch verir', () => {
  const b = new BodySense();
  let r = b.update({ head: [0, 1.65, 0] }, 0.02);
  assert.equal(r.crouch, 0);
  r = b.update({ head: [0, 1.0, 0] }, 1);
  assert.ok(r.crouch > 0.9, `crouch ${r.crouch}`);
});

test('uçuculuk: baş nota önce, baz nota sonra; alışma azalır', () => {
  const a = volatilityAt(0.02); const z = volatilityAt(0.95);
  assert.ok(a.top > 0.9 && a.base === 0);
  assert.ok(z.base > 0.9 && z.top < 0.1);
  assert.ok(z.adapt < a.adapt);
});

test('kaydedilmiş tepki: bölümün başı ve sonu', () => {
  const v = [10, 20, 30, 40, 50, 60, 70, 80];
  const c = segmentChange(v, 0, 7, 2);
  assert.equal(c.start, 15);
  assert.equal(c.end, 75);
  assert.equal(c.delta, 60);
});

test('webcam: ele doğru ileri-geri sallama (yalnızca boy değişir) ve seyrek kareler', () => {
  const w = new Waft();
  // 60 fps render, ~15 fps webcam: her 4 karede bir yeni konum
  let size = 0.8;
  for (let i = 0; i < 240; i++) {
    if (i % 4 === 0) size += (Math.floor(i / 16) % 2 ? -1 : 1) * 0.04;
    w.update({ anchor: [0.2, 0.2, Math.round(size * 1000) / 1000] }, 1 / 60);
  }
  assert.ok(w.strokes >= 4, `strokes ${w.strokes}`);
});
