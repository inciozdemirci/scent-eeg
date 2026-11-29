import test from 'node:test';
import assert from 'node:assert/strict';
import { stepLocomotion, horizontalForward, rotateAboutPoint } from './locomotion.js';
import { SCALED_EYE_HEIGHT, worldScaleFor, ViewMode, trackingToModel, realToModel, modelToReal } from './scale.js';

const P = { walkSpeed: 1.4, turnSpeed: Math.PI / 3 };
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('ileri yürüme başın baktığı yatay yönde olur', () => {
  const r = stepLocomotion({ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, dir: [1, 0, 0] }, { forward: true, turn: 0 }, 1, P);
  near(r.rig.x, 1.4);
  near(r.rig.z, 0);
});

test('aşağı/yukarı bakmak yürüme hızını değiştirmez', () => {
  const flat = stepLocomotion({ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, dir: [0, 0, -1] }, { forward: true, turn: 0 }, 1, P);
  const d = [0, -0.9, -Math.sqrt(1 - 0.81)];
  const down = stepLocomotion({ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, dir: d }, { forward: true, turn: 0 }, 1, P);
  near(flat.rig.z, -1.4);
  near(down.rig.z, -1.4);
  assert.equal(horizontalForward([0, -1, 0]), null);
});

test('frame-rate bağımsız: 1 adım dt = 2 adım dt/2', () => {
  const head = { x: 0, z: 0, dir: [0.6, 0, -0.8] };
  const a = stepLocomotion({ x: 0, z: 0, yaw: 0 }, head, { forward: true, turn: 0 }, 0.1, P).rig;
  let b = stepLocomotion({ x: 0, z: 0, yaw: 0 }, head, { forward: true, turn: 0 }, 0.05, P).rig;
  b = stepLocomotion(b, head, { forward: true, turn: 0 }, 0.05, P).rig;
  near(a.x, b.x);
  near(a.z, b.z);
});

test('komut yoksa hareket yok', () => {
  const r = stepLocomotion({ x: 3, z: 4, yaw: 1 }, { x: 3, z: 4, dir: [0, 0, -1] }, { forward: false, turn: 0 }, 1, P);
  assert.deepEqual(r.rig, { x: 3, z: 4, yaw: 1 });
  assert.equal(r.speed, 0);
});

test('sağa dönüş yaw değerini azaltır (three.js: + = sola)', () => {
  const r = stepLocomotion({ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, dir: [0, 0, -1] }, { forward: false, turn: 1 }, 1, P);
  near(r.rig.yaw, -Math.PI / 3);
});

test('dönüş kullanıcının başı etrafında yapılır (baş yerinde kalır)', () => {
  // rig orijinde, kullanıcı fiziksel olarak rig içinde (1, 2) noktasında duruyor
  const rig = { x: 0, z: 0, yaw: 0 };
  const head = { x: 1, z: 2, dir: [0, 0, -1] };
  const r = stepLocomotion(rig, head, { forward: false, turn: -1 }, 0.5, P).rig;
  // başın yeni dünya konumu = rig + Ry(yaw) * başın yerel konumu
  const [hx, hz] = rotateAboutPoint(r.x + 1, r.z + 2, r.x, r.z, r.yaw);
  near(hx, 1, 1e-9);
  near(hz, 2, 1e-9);
});

test('1:70 ölçek hesabı', () => {
  near(SCALED_EYE_HEIGHT, 1.6 / 70);
  near(SCALED_EYE_HEIGHT, 0.022857142857, 1e-9);
  assert.equal(worldScaleFor(ViewMode.HUMAN), 70);
  assert.equal(worldScaleFor(ViewMode.MAQUETTE), 1);
  // insan görünümünde gerçek 1.60 m göz = maket içinde 0.02286 birim
  near(trackingToModel(1.6, ViewMode.HUMAN), SCALED_EYE_HEIGHT);
  near(modelToReal(realToModel(12.3)), 12.3);
});
