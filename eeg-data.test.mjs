import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseProcessedCsv, buildMapping, lapBounds, segmentIndexAt, segmentize, LAPS,
  halfWidthFor, archHeightFor, roofGapFor, speedFactorAt, sampleAt, MAPPING,
} from './eeg-data.js';

const csv = readFileSync(new URL('./eeg_processed.csv', import.meta.url), 'utf8');
const rows = parseProcessedCsv(csv);
const map = buildMapping(rows);

test('işlenmiş veri okunur: 95 pencere × 3 sn, yorum satırları atlanır', () => {
  assert.equal(rows.length, 95);
  assert.equal(rows[0].t, 0);
  assert.equal(rows[94].t, 282);
});

test('kronometre turları ≈ 284 sn, saniye → koku', () => {
  const b = lapBounds(LAPS);
  assert.ok(Math.abs(b[b.length - 1] - 284.03) < 0.01);
  assert.equal(segmentIndexAt(0), 0);
  assert.equal(segmentIndexAt(222), 5);
  assert.equal(segmentIndexAt(285), -1);
  assert.equal(segmentize(rows).length, 7);
});

test('açıklık ve enerji 0–1 aralığında, uçlara ulaşıyor', () => {
  for (const arr of [map.O, map.E]) {
    assert.ok(arr.every((v) => v >= 0 && v <= 1));
    assert.equal(Math.min(...arr), 0);
    assert.equal(Math.max(...arr), 1);
  }
});

test('zirveler eşik kuralına uyuyor', () => {
  assert.equal(map.attentionPeaks.length, rows.filter((r) => r.attention >= 60).length);
  assert.equal(map.calmPeaks.length, rows.filter((r) => r.meditation >= 60).length);
  assert.equal(map.attentionPeaks.length, 9);
  assert.equal(map.calmPeaks.length, 11);
});

test('kesit kuralları: kapalı = 0,9 m dar tünel, açık = geniş ve tavanı açık', () => {
  assert.ok(Math.abs(halfWidthFor(0) * 2 - 0.9) < 1e-9);
  assert.ok(halfWidthFor(1) * 2 > 16);
  assert.equal(archHeightFor(0), MAPPING.minArchHeight);
  assert.equal(roofGapFor(0), 0);
  assert.ok(roofGapFor(1) > 1.5);
});

test('rahat anlarda yürüme yavaşlar, diğer yerlerde normal', () => {
  const strongest = map.calmPeaks.reduce((a, b) => (map.M[b] > map.M[a] ? b : a));
  assert.ok(speedFactorAt(strongest, map) < 0.5);
  assert.ok(map.calmPeaks.every((i) => speedFactorAt(i, map) < 0.7));
  let minF = 1;
  for (let fi = 0; fi < map.N; fi += 0.5) minF = Math.min(minF, speedFactorAt(fi, map));
  assert.ok(minF >= 1 - MAPPING.calmSlowdown - 1e-9);
  const far = map.A.findIndex((_, i) => map.calmPeaks.every((c) => Math.abs(c - i) > 4));
  assert.ok(speedFactorAt(far, map) > 0.95);
});

test('sampleAt doğrusal okur ve sınırlarda kırpar', () => {
  assert.equal(sampleAt([0, 10], 0.5), 5);
  assert.equal(sampleAt([0, 10], -3), 0);
  assert.equal(sampleAt([0, 10], 9), 10);
});
