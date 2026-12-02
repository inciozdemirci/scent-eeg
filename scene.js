// scene.js
// Student_A koku deneyi EEG verisinden üretilen nokta bulutu tünel.
//
// Eşleme (ayrıntılar: eeg-data.js → MAPPING, README):
//   meditasyon (yumuşatılmış)  → tünelin açıklığı: dar kapalı tünel ↔ geniş, tavanı açık alan
//   dikkat (yumuşatılmış)       → yüzeylerin kızıl enerjisi
//   dikkat ≥ 60                 → kırmızı, dönen tel kafes kristal
//   meditasyon ≥ 60             → yükselen beyaz ışık parçacıkları + yürüme yavaşlar
//   zaman                       → tünel boyunca mesafe (3 sn = 1 m)
//
// Koku katmanı (kavramsal, ölçülmüş değil — ayrıntı: body.js → volatilityAt):
//   her koku bölümünde molekül bulutu: baş notalar (küçük, hızlı yükselir), orta notalar (asılı),
//   baz notalar (ağır, zemine çöker). Bölüm ilerledikçe burun alışır → bulut söner.
//   eğilmek → baz notalar öne çıkar · sol elle yelpazelemek → yakındaki moleküller yüze akar
//   ve o kokunun EEG kaydı "geri çağrılır": etrafında bir nokta bulutu kaydı 5 kat hızlı yeniden oynar
//   (dikkat = nokta sayısı ve kızıllık, meditasyon = bulutun yayılması, sakin an = beyaz, yükselen noktalar). VR koku veremez;
//   kokuyu değil, kokuya verilen kaydedilmiş tepkiyi gösterir.
//
// Tüm geometri gerçek metre ile hesaplanır, sonra MAKET birimine (÷70) çevrilip modelRoot'a konur.
// worldRoot.scale (scale.js) maketi insan gözü ya da masa üstü görünüme taşır.

import * as THREE from 'three';
import { SCALE_DENOMINATOR, ViewMode, worldScaleFor } from './scale.js';
import { volatilityAt } from './body.js';
import {
  parseProcessedCsv, buildMapping, sampleAt, segmentize, segmentIndexAt, lapBounds,
  halfWidthFor, archHeightFor, roofGapFor, calmStrengthAt, speedFactorAt, MAPPING, LAPS, SCENT_NAMES,
} from './eeg-data.js';

const R = (m) => m / SCALE_DENOMINATOR; // gerçek metre → maket birimi
const STEP = MAPPING.metersPerWindow;
const WIN = MAPPING.windowSeconds;
const Z_ENTRY = 5;           // giriş alanı (tünelin önü)
const X_FIELD = 24;          // tünel dışındaki zeminin yarı genişliği
const BG = 0x050505;

// Nokta boyutları (sizeAttenuation açık; nesne ölçeği etkilemez, bu yüzden görünüme göre ayarlanır)
const SIZE = {
  [ViewMode.HUMAN]: { cloud: 0.03, dust: 0.06, sun: 0.07, crystal: 0.025, rise: 0.05, mol: [0.04, 0.06, 0.09] },
  [ViewMode.MAQUETTE]: { cloud: 0.0022, dust: 0.003, sun: 0.004, crystal: 0.002, rise: 0.003, mol: [0.0025, 0.0035, 0.005] },
};

function makeLabel(lines, widthM, heightM, { align = 'left' } = {}) {
  const W = 1024;
  const H = Math.round((W * heightM) / widthM);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  let y = 40;
  for (const l of lines) {
    const size = l.size ?? 36;
    ctx.font = `${l.bold ? 600 : 400} ${size}px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`;
    ctx.fillStyle = l.color ?? 'rgba(235,232,225,0.92)';
    ctx.textBaseline = 'top';
    ctx.textAlign = align;
    ctx.fillText(l.text, align === 'center' ? W / 2 : 40, y, W - 80);
    y += size * 1.4;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  return new THREE.Mesh(new THREE.PlaneGeometry(R(widthM), R(heightM)), mat);
}

export async function buildWorld(scene, { csvUrl = './eeg_processed.csv' } = {}) {
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.FogExp2(BG, 0.05);

  const worldRoot = new THREE.Group();
  worldRoot.name = 'worldRoot';
  scene.add(worldRoot);
  const modelRoot = new THREE.Group(); // maket uzayı
  modelRoot.name = 'modelRoot';
  worldRoot.add(modelRoot);
  const demoRoot = new THREE.Group();
  demoRoot.name = 'eegTunnel';
  modelRoot.add(demoRoot);

  // Maket görünümü için gerçek ölçekli koyu masa (worldRoot dışında)
  const env = new THREE.Group();
  const TABLE_TOP = 0.75;
  const table = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, TABLE_TOP, 2.0),
    new THREE.MeshBasicMaterial({ color: 0x161616 }),
  );
  table.position.set(0, TABLE_TOP / 2, -1.4);
  env.add(table);
  const envGrid = new THREE.GridHelper(20, 40, 0x2a2a2a, 0x1a1a1a);
  env.add(envGrid);
  scene.add(env);

  // --- veri ---
  let rows = [];
  let dataError = null;
  try {
    const res = await fetch(csvUrl);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    rows = parseProcessedCsv(await res.text());
    if (!rows.length) throw new Error('empty file');
  } catch (e) {
    dataError = `Could not load EEG data (${csvUrl}): ${e.message}`;
    console.warn(dataError);
    rows = [{ t: 0, attention: 50, meditation: 50, valid: 1 }, { t: 3, attention: 50, meditation: 50, valid: 1 }];
  }
  const map = buildMapping(rows);
  const segs = segmentize(rows, LAPS, SCENT_NAMES);
  const N = map.N;
  const LEN = N * STEP;
  const Z_END = -LEN - 10;
  const duration = rows[rows.length - 1].t + WIN;

  const fiOfZ = (z) => -z / STEP;                 // gerçek z → kesirli pencere indeksi
  const zOfFi = (fi) => -fi * STEP;
  const openAt = (z) => sampleAt(map.O, fiOfZ(z));
  const energyAt = (z) => sampleAt(map.E, fiOfZ(z));

  // --- nokta bulutu tünel ---
  const COUNT = 90000;
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  let c = 0;
  const put = (x, y, z, g, e) => {
    pos[c * 3] = R(x); pos[c * 3 + 1] = R(y); pos[c * 3 + 2] = R(z);
    col[c * 3] = Math.min(1, g * (1 + 0.9 * e));
    col[c * 3 + 1] = g * (1 - 0.55 * e);
    col[c * 3 + 2] = g * (1 - 0.6 * e);
    c++;
  };
  let guard = 0;
  while (c < COUNT && guard++ < COUNT * 20) {
    const z = Z_ENTRY + Math.random() * (Z_END - Z_ENTRY);
    const o = openAt(z);
    const e = Math.pow(Math.max(0, energyAt(z) - 0.55) / 0.45, 1.3);
    const w = halfWidthFor(o);
    const h = archHeightFor(o);
    const r = Math.random();
    const inTunnel = z <= 0;
    if (r < 0.68 && inTunnel) {
      const th = Math.random() * Math.PI;
      if (Math.abs(th - Math.PI / 2) < roofGapFor(o)) continue;
      const j = (Math.random() - 0.5) * 0.04;
      put(Math.cos(th) * (w + j), Math.sin(th) * h + j, z,
        0.3 + 0.7 * Math.pow(Math.random(), 0.6) * (0.55 + 0.45 * Math.sin(th)), e);
    } else if (r < 0.82) {
      put((Math.random() * 2 - 1) * (inTunnel ? w : 6), 0.005, z, 0.12 + 0.35 * Math.random(), inTunnel ? e * 0.5 : 0);
    } else {
      const x = (Math.random() < 0.5 ? -1 : 1) * ((inTunnel ? w : 0) + Math.random() * X_FIELD);
      put(x, 0.005 + 0.05 * Math.sin(x * 0.7 + z), z, 0.1 + 0.3 * Math.random() * (inTunnel ? o : 0.6), 0);
    }
  }
  const cloudGeo = new THREE.BufferGeometry();
  cloudGeo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, c * 3), 3));
  cloudGeo.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, c * 3), 3));
  const cloudMat = new THREE.PointsMaterial({ size: SIZE.human.cloud, vertexColors: true });
  const cloud = new THREE.Points(cloudGeo, cloudMat);
  cloud.frustumCulled = false;
  demoRoot.add(cloud);

  // --- toz ve ufuktaki ışık ---
  const DUST = 2500;
  const dust = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    dust[i * 3] = R((Math.random() - 0.5) * 50);
    dust[i * 3 + 1] = R(3 + Math.random() * 30);
    dust[i * 3 + 2] = R(Z_ENTRY - Math.random() * (Z_ENTRY - Z_END + 30));
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xcfcfcf, size: SIZE.human.dust, transparent: true, opacity: 0.45 });
  const dustPts = new THREE.Points(dustGeo, dustMat);
  dustPts.frustumCulled = false;
  demoRoot.add(dustPts);

  const SUN = 8000;
  const sun = new Float32Array(SUN * 3);
  const SZ = Z_END - 6;
  for (let i = 0; i < SUN; i++) {
    let x; let y; let z;
    if (i < 1300) {
      const ang = (Math.floor(Math.random() * 14) / 14) * Math.PI * 2;
      const r = 1 + Math.pow(Math.random(), 2) * 5;
      x = Math.cos(ang) * r; y = 4 + Math.sin(ang) * r; z = SZ;
    } else {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const r = Math.pow(Math.random(), 2.2) * 2.4;
      x = r * Math.sin(ph) * Math.cos(th); y = 4 + r * Math.cos(ph); z = SZ + r * Math.sin(ph) * Math.sin(th);
    }
    sun[i * 3] = R(x); sun[i * 3 + 1] = R(y); sun[i * 3 + 2] = R(z);
  }
  const sunGeo = new THREE.BufferGeometry();
  sunGeo.setAttribute('position', new THREE.BufferAttribute(sun, 3));
  const sunMat = new THREE.PointsMaterial({ color: 0xffffff, size: SIZE.human.sun, transparent: true, opacity: 0.9, fog: false });
  const sunPts = new THREE.Points(sunGeo, sunMat);
  sunPts.frustumCulled = false;
  demoRoot.add(sunPts);

  // --- koku katmanı: molekül bulutları (baş / orta / baz nota) ---
  const segBounds = lapBounds(LAPS);
  const MOL_PER = 500;
  const MOL_COLORS = [[0.75, 0.95, 1.0], [1.0, 0.8, 0.45], [0.85, 0.33, 0.22]];
  const molClasses = MOL_COLORS.map((rgb, cls) => {
    const n = segs.length * MOL_PER;
    const arr = new Float32Array(n * 3);
    const colA = new Float32Array(n * 3);
    const home = new Float32Array(n * 2);
    const ph = new Float32Array(n);
    const sp = new Float32Array(n);
    const hn = new Float32Array(n);
    const segOf = new Uint8Array(n);
    segs.forEach((sg, si) => {
      const z0 = zOfFi(segBounds[si] / WIN), z1 = zOfFi((segBounds[si + 1] ?? duration) / WIN);
      for (let k = 0; k < MOL_PER; k++) {
        const i = si * MOL_PER + k;
        const z = z0 + Math.random() * (z1 - z0);
        const w = halfWidthFor(openAt(z));
        home[i * 2] = (Math.random() * 2 - 1) * Math.max(0.4, w * 0.85);
        home[i * 2 + 1] = z;
        ph[i] = Math.random() * Math.PI * 2;
        sp[i] = cls === 0 ? 0.35 + Math.random() * 0.6 : cls === 1 ? 0.2 + Math.random() * 0.3 : 0.05 + Math.random() * 0.08;
        hn[i] = Math.random();
        segOf[i] = si;
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colA, 3));
    const mat = new THREE.PointsMaterial({
      size: SIZE.human.mol[cls], vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    demoRoot.add(pts);
    return { cls, rgb, n, arr, colA, home, ph, sp, hn, segOf, geo, mat };
  });
  const segRange = segs.map((sg, si) => [segBounds[si], segBounds[si + 1] ?? duration]);

  // --- geri çağırma (recall): yelpazeleyince o kokunun kaydı etrafında yeniden oynar ---
  const echoN = 3200;
  const echoPos = new Float32Array(echoN * 3);
  const echoCol = new Float32Array(echoN * 3);
  const echoDir = new Float32Array(echoN * 3); // birim yön (yukarı ağırlıklı)
  const echoR = new Float32Array(echoN);       // 0.25–1 arası uzaklık oranı
  const echoS = new Float32Array(echoN);       // görünme sırası: dikkat arttıkça daha fazla nokta yanar
  const echoPh = new Float32Array(echoN);
  for (let i = 0; i < echoN; i++) {
    let x; let y; let z; let l;
    do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; l = Math.hypot(x, y, z); } while (l > 1 || l < 0.05);
    echoDir[i * 3] = x / l; echoDir[i * 3 + 1] = (y / l) * 0.7 + 0.15; echoDir[i * 3 + 2] = z / l;
    echoR[i] = 0.45 + 0.55 * Math.cbrt(Math.random());
    echoS[i] = Math.random();
    echoPh[i] = Math.random() * Math.PI * 2;
  }
  const echoGeo = new THREE.BufferGeometry();
  echoGeo.setAttribute('position', new THREE.BufferAttribute(echoPos, 3));
  echoGeo.setAttribute('color', new THREE.BufferAttribute(echoCol, 3));
  const echoMat = new THREE.PointsMaterial({
    size: SIZE.human.rise, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const echo = new THREE.Points(echoGeo, echoMat);
  echo.frustumCulled = false;
  echo.visible = false;
  demoRoot.add(echo);
  const RECALL_SPEED = 5; // kayıt 5 kat hızlı yeniden oynar (~40 sn → ~8 sn)
  let recall = null;      // { seg, t, alpha, done }

  // beden ve sol el durumu (main.js'ten)
  let body = { crouch: 0 };
  let waftLevel = 0;    // 0…1 sol elle yelpazeleme
  let T = 0;            // molekül saati
  const nose = new THREE.Vector3();
  let scentInfo = { seg: -1, f: 0, top: 0, middle: 0, base: 0, adapt: 1, layer: 'top' };

  // --- dikkat zirveleri: kırmızı kristaller ---
  const crystals = [];
  const crystalLineMat = new THREE.LineBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.9 });
  const crystalPtsMat = new THREE.PointsMaterial({ color: 0xff5a48, size: SIZE.human.crystal });
  for (const i of map.attentionPeaks) {
    const r = 0.22 + ((map.A[i] - MAPPING.attentionPeak) / 100) * 1.1;
    const g = new THREE.Group();
    g.add(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(R(r), 1)), crystalLineMat));
    const cp = new Float32Array(400 * 3);
    const v = new THREE.Vector3();
    for (let k = 0; k < 400; k++) {
      v.randomDirection().multiplyScalar(R(r * (0.4 + Math.random() * 0.9)));
      cp[k * 3] = v.x; cp[k * 3 + 1] = v.y; cp[k * 3 + 2] = v.z;
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(cp, 3));
    g.add(new THREE.Points(cg, crystalPtsMat));
    const o = map.O[i];
    g.position.set(0, R(Math.min(archHeightFor(o) - 0.5, 1.95 + o * 3)), R(zOfFi(i + 0.5)));
    g.userData = { spin: 0.2 + Math.random() * 0.3, index: i };
    demoRoot.add(g);
    crystals.push(g);
  }

  // --- meditasyon zirveleri: yükselen ışık ---
  const PER = 600;
  const rise = [];
  for (const i of map.calmPeaks) {
    const o = map.O[i];
    const w = Math.max(0.5, halfWidthFor(o) * 0.85);
    const top = Math.max(4, archHeightFor(o) + 6);
    const arr = new Float32Array(PER * 3);
    const spd = new Float32Array(PER);
    for (let k = 0; k < PER; k++) {
      arr[k * 3] = R((Math.random() * 2 - 1) * w);
      arr[k * 3 + 1] = R(Math.random() * top);
      arr[k * 3 + 2] = R(zOfFi(i + 0.5) + (Math.random() - 0.5) * 2.6);
      spd[k] = R(0.25 + Math.random() * 0.6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.PointsMaterial({ color: 0xdff4ff, size: SIZE.human.rise, transparent: true, opacity: 0.3, depthWrite: false });
    const p = new THREE.Points(g, mat);
    p.frustumCulled = false;
    demoRoot.add(p);
    rise.push({ p, arr, spd, top: R(top), i });
  }

  // --- kayıt oynatma çizgisi (kesit) ---
  const SEG = 120;
  const scanArr = new Float32Array(SEG * 2 * 3);
  const scanGeo = new THREE.BufferGeometry();
  scanGeo.setAttribute('position', new THREE.BufferAttribute(scanArr, 3));
  const scan = new THREE.LineSegments(scanGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
  scan.frustumCulled = false;
  demoRoot.add(scan);
  function setScan(z) {
    const o = openAt(z);
    const w = halfWidthFor(o);
    const h = archHeightFor(o);
    const gp = roofGapFor(o);
    let n = 0;
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI;
      const b = ((i + 1) / SEG) * Math.PI;
      if (Math.abs((a + b) / 2 - Math.PI / 2) < gp) continue;
      scanArr.set([R(Math.cos(a) * w), R(Math.sin(a) * h), R(z), R(Math.cos(b) * w), R(Math.sin(b) * h), R(z)], n * 6);
      n++;
    }
    scanGeo.setDrawRange(0, n * 2);
    scanGeo.attributes.position.needsUpdate = true;
  }

  // --- yazılar ---
  const intro = makeLabel([
    { text: 'SCENT EXPERIMENT · EEG', size: 58, bold: true },
    { text: 'Student_A · 4 min 44 s · 7 scents', size: 30, color: 'rgba(200,196,188,0.85)' },
    { text: 'The tunnel opens as I relax and closes as I tense.', size: 34 },
    { text: 'Red crystal: attention peak · Rising light: calm moment', size: 30 },
    { text: 'Scent clouds: light top notes rise, heavy base notes sink.', size: 30 },
    { text: 'Right hand walks · Left hand wafts the scent to your face', size: 28, color: 'rgba(200,196,188,0.85)' },
    { text: 'Crouch for the heavy base notes', size: 28, color: 'rgba(200,196,188,0.85)' },
  ], 3.2, 1.45);
  intro.position.set(R(-1.9), R(1.75), R(2.6));
  intro.rotation.y = 0.55;
  demoRoot.add(intro);

  const bounds = segBounds;
  for (const s of segs) {
    const lab = makeLabel([
      { text: s.name.toUpperCase(), size: 64, bold: true },
      { text: `${Math.round(s.start)}–${Math.round(s.end)} s · scent identity to be documented`, size: 30, color: 'rgba(200,196,188,0.8)' },
    ], 2.2, 0.5, { align: 'center' });
    lab.rotation.x = -Math.PI / 2;
    lab.position.set(0, R(0.02), R(zOfFi(bounds[s.index] / WIN) - 0.4));
    demoRoot.add(lab);
  }

  if (dataError) {
    const err = makeLabel([{ text: 'Could not load EEG data', size: 56, bold: true, color: '#ff8a80' }], 3, 0.4);
    err.position.set(0, R(1.6), R(3));
    demoRoot.add(err);
  }

  // --- görünüm ---
  let mode = ViewMode.HUMAN;
  function applySizes() {
    const sz = SIZE[mode];
    cloudMat.size = sz.cloud; crystalPtsMat.size = sz.crystal;
    for (const r of rise) r.p.material.size = sz.rise;
    for (const m of molClasses) m.mat.size = sz.mol[m.cls] * (m.cls === 2 ? 1 + 0.6 * body.crouch : 1);
    echoMat.size = sz.rise * 1.1;
  }
  function setMode(next) {
    mode = next;
    const s = worldScaleFor(mode);
    worldRoot.scale.setScalar(s);
    const sz = SIZE[mode];
    cloudMat.size = sz.cloud; dustMat.size = sz.dust; sunMat.size = sz.sun;
    crystalPtsMat.size = sz.crystal;
    for (const r of rise) r.p.material.size = sz.rise;
    applySizes();
    if (mode === ViewMode.HUMAN) {
      worldRoot.position.set(0, 0, 0);
      worldRoot.rotation.set(0, 0, 0);
      scene.fog.density = 0.05;
      env.visible = false;
    } else {
      // Maket masanın üstünde, uzun ekseni ileri doğru (-Z) uzanır.
      worldRoot.rotation.set(0, 0, 0);
      const centerZ = R((Z_ENTRY + Z_END) / 2);
      worldRoot.position.set(0, TABLE_TOP + 0.002, table.position.z - centerZ);
      scene.fog.density = 0.0;
      env.visible = true;
    }
    worldRoot.updateMatrixWorld(true);
  }

  function spawn(m = mode) {
    if (m === ViewMode.HUMAN) {
      const p = new THREE.Vector3(0, 0, R(Z_ENTRY - 1));
      worldRoot.updateMatrixWorld(true);
      modelRoot.localToWorld(p);
      return { x: p.x, z: p.z, yaw: 0, pitch: 0 };
    }
    return { x: 0, z: 0.4, yaw: 0, pitch: -0.5 };
  }

  const _p = new THREE.Vector3();
  /** Dünya konumunu gerçek tünel koordinatına çevirir. */
  function toReal(worldPos) {
    _p.copy(worldPos);
    modelRoot.worldToLocal(_p);
    return { x: _p.x * SCALE_DENOMINATOR, z: _p.z * SCALE_DENOMINATOR };
  }

  /** Bulunduğun noktadaki an (tünel dışında null). */
  function momentAt(worldPos) {
    const { x, z } = toReal(worldPos);
    if (Math.abs(x) > X_FIELD || z > Z_ENTRY || z < -LEN) return null;
    if (z > 0) return { entrance: true };
    const fi = fiOfZ(z);
    const i = Math.min(N - 1, Math.floor(fi));
    const t = fi * WIN;
    const segIndex = segmentIndexAt(t);
    return {
      entrance: false, fi, t, segIndex,
      seg: segIndex >= 0 ? segs[segIndex] : null,
      attention: map.A[i], meditation: map.M[i],
      openness: openAt(z), calm: calmStrengthAt(fi, map),
      width: halfWidthFor(openAt(z)) * 2,
      roofOpen: roofGapFor(openAt(z)) > 0.15,
    };
  }

  /** main.js uyumluluğu: oda indeksi (-1: giriş, null: dışarıda). */
  function roomAt(worldPos) {
    const m = momentAt(worldPos);
    if (!m) return null;
    if (m.entrance || m.segIndex < 0) return -1;
    return m.segIndex;
  }

  /** Rahat anlarda yürüme yavaşlar (1 = normal). */
  function speedFactorAtPos(worldPos) {
    const m = momentAt(worldPos);
    if (!m || m.entrance) return 1;
    return speedFactorAt(m.fi, map);
  }

  // --- oynatma ve animasyon (zaman main.js'teki tek zaman çubuğundan gelir) ---
  let playT = 0;
  /** @param t kayıt zamanı (sn), ana zaman çubuğu */
  function update(dt, viewerWorldPos, t = playT) {
    playT = Math.max(0, Math.min(duration, t));
    setScan(zOfFi(playT / WIN));
    for (const g of crystals) {
      g.rotation.y += dt * g.userData.spin;
      g.rotation.x += dt * g.userData.spin * 0.5;
    }
    const m = viewerWorldPos ? momentAt(viewerWorldPos) : null;
    const viewerFi = m && !m.entrance ? m.fi : -10;
    updateScent(dt, viewerWorldPos);
    updateRecall(dt, viewerWorldPos);
    for (const r of rise) {
      const d = Math.abs(viewerFi - r.i);
      r.p.material.opacity = 0.18 + 0.75 * Math.exp(-(d * d) / 8);
      const a = r.arr;
      for (let k = 0; k < PER; k++) {
        let y = a[k * 3 + 1] + r.spd[k] * dt;
        if (y > r.top) y = 0;
        a[k * 3 + 1] = y;
      }
      r.p.geometry.attributes.position.needsUpdate = true;
    }
  }

  /** Beden: { crouch } (main.js her karede verir). */
  function setBody(v) { body = v; }
  /** Yelpazeleme: düzey 0…1; yakındaki moleküller yüze (burun noktasına) akar. head/look dünya uzayında. */
  function setWaft(level, headWorld, look) {
    waftLevel = level;
    if (level <= 0 || !headWorld) return;
    nose.set(headWorld.x + look.x * 0.15, headWorld.y - 0.05, headWorld.z + look.z * 0.15);
    modelRoot.worldToLocal(nose);
    nose.multiplyScalar(SCALE_DENOMINATOR); // gerçek metre
  }
  const _v = new THREE.Vector3();
  function updateScent(dt, viewerWorldPos) {
    const e = 0;
    const crouch = body.crouch || 0;
    T += dt;
    let vz = 0;
    if (viewerWorldPos) { _v.copy(viewerWorldPos); modelRoot.worldToLocal(_v); vz = _v.z * SCALE_DENOMINATOR; }
    const sniffAmt = Math.min(0.9, waftLevel * 0.95);
    // her bölümün uçuculuk durumu (oynatılan zamana göre)
    const states = segRange.map(([s0, s1]) => volatilityAt((playT - s0) / Math.max(1, s1 - s0)));
    const cur = segmentIndexAt(playT);
    const layerMul = [1 - 0.65 * crouch, 1 - 0.2 * crouch, 1 + 1.4 * crouch];
    for (const M of molClasses) {
      const { arr, colA, home, ph, sp, hn, segOf, rgb, cls, n } = M;
      const key = cls === 0 ? 'top' : cls === 1 ? 'middle' : 'base';
      for (let i = 0; i < n; i++) {
        const si = segOf[i];
        const hx = home[i * 2], hz = home[i * 2 + 1];
        if (Math.abs(hz - vz) > 45) { colA[i * 3] = colA[i * 3 + 1] = colA[i * 3 + 2] = 0; continue; }
        const st = states[si];
        const b = Math.min(1.6, st[key] * st.adapt * layerMul[cls]);
        let x; let y; let z;
        const p = ph[i];
        if (cls === 0) {
          y = (hn[i] * 5 + sp[i] * T) % 5;
          x = hx + Math.sin(T * 0.9 + p) * 0.25 * (1 + 2 * e);
          z = hz + Math.cos(T * 0.7 + p) * 0.25 * (1 + 2 * e);
        } else if (cls === 1) {
          y = 0.9 + 1.2 * hn[i] + 0.35 * Math.sin(T * 0.5 + p);
          x = hx + Math.sin(T * 0.35 + p) * 0.6 * (1 + 2 * e);
          z = hz + Math.cos(T * 0.3 + p) * 0.6 * (1 + 2 * e);
        } else {
          const cyc = (hn[i] + (sp[i] * T) / 1.6) % 1;
          y = Math.max(0.04, 1.5 * (1 - cyc * 1.45));
          x = hx + Math.sin(p + T * 0.1) * 0.08;
          z = hz + Math.cos(p + T * 0.1) * 0.08;
        }
        if (e > 0.02) {
          x += e * 0.6 * Math.sin(T * 3.1 + p * 5);
          y += e * 0.4 * Math.sin(T * 2.3 + p * 3);
        }
        if (sniffAmt > 0) {
          const dx = nose.x - x, dy = nose.y - y, dz = nose.z - z;
          const k = sniffAmt * Math.exp(-(dx * dx + dy * dy + dz * dz) / 6);
          x += dx * k; y += dy * k; z += dz * k;
        }
        arr[i * 3] = R(x); arr[i * 3 + 1] = R(y); arr[i * 3 + 2] = R(z);
        colA[i * 3] = rgb[0] * b; colA[i * 3 + 1] = rgb[1] * b; colA[i * 3 + 2] = rgb[2] * b;
      }
      M.geo.attributes.position.needsUpdate = true;
      M.geo.attributes.color.needsUpdate = true;
    }
    applySizes();
    const st = cur >= 0 ? states[cur] : { top: 0, middle: 0, base: 0, adapt: 1 };
    const f = cur >= 0 ? (playT - segRange[cur][0]) / Math.max(1, segRange[cur][1] - segRange[cur][0]) : 0;
    scentInfo = {
      seg: cur, f, top: st.top, middle: st.middle, base: st.base, adapt: st.adapt,
      layer: crouch > 0.5 ? 'base' : crouch > 0.2 ? 'middle' : 'top',
      wafting: sniffAmt > 0.05,
    };
  }
  const scentState = () => scentInfo;

  /** Bulunulan kokunun kaydını geri çağır (yeniden oynat). */
  function startRecall(segIndex) {
    if (segIndex < 0 || segIndex >= segRange.length) return false;
    if (recall && !recall.done && recall.seg === segIndex) return false;
    recall = { seg: segIndex, t: segRange[segIndex][0], alpha: recall ? recall.alpha : 0, done: false };
    return true;
  }
  function updateRecall(dt, viewerWorldPos) {
    if (!recall) { echo.visible = false; return; }
    const [t0, t1] = segRange[recall.seg];
    if (!recall.done) {
      recall.t += dt * RECALL_SPEED;
      if (recall.t >= t1) { recall.t = t1; recall.done = true; }
    }
    const target = recall.done ? 0 : 1;
    recall.alpha += (target - recall.alpha) * (1 - Math.exp(-dt * (recall.done ? 1.2 : 4)));
    if (recall.done && recall.alpha < 0.02) { recall = null; echo.visible = false; return; }
    echo.visible = true;
    const fi = recall.t / WIN;
    const o = sampleAt(map.O, fi);
    const en = sampleAt(map.E, fi);
    const calm = calmStrengthAt(fi, map);
    // gerçek metre cinsinden baş konumu (bulutun merkezi)
    let cx = 0, cy = 1.4, cz = 0;
    if (viewerWorldPos) { _v.copy(viewerWorldPos); modelRoot.worldToLocal(_v); cx = _v.x * SCALE_DENOMINATOR; cy = Math.max(0.6, _v.y * SCALE_DENOMINATOR - 0.1); cz = _v.z * SCALE_DENOMINATOR; }
    const spread = 1.0 + 4.5 * o;               // meditasyon → yayılma (m)
    const lit = 0.12 + 0.88 * Math.pow(en, 1.2); // dikkat → yanan nokta oranı
    const red = Math.pow(Math.max(0, en - 0.45) / 0.55, 1.2);
    const tsec = recall.t;
    for (let i = 0; i < echoN; i++) {
      const on = echoS[i] < lit ? 1 : Math.max(0, 1 - (echoS[i] - lit) * 12); // yumuşak eşik
      const b = recall.alpha * on * (0.55 + 0.45 * Math.sin(tsec * 2 + echoPh[i]) ** 2) * (0.8 + 0.5 * calm);
      const r = echoR[i] * spread;
      const rise = calm * ((tsec * 0.6 + echoPh[i]) % 2.5); // sakin anda yukarı süzülür
      echoPos[i * 3] = R(cx + echoDir[i * 3] * r);
      echoPos[i * 3 + 1] = R(Math.max(0.05, cy + echoDir[i * 3 + 1] * r + rise));
      echoPos[i * 3 + 2] = R(cz + echoDir[i * 3 + 2] * r);
      const wr = calm; // sakin an: beyaza çek
      echoCol[i * 3] = b * ((0.65 + 0.35 * red) * (1 - wr) + wr);
      echoCol[i * 3 + 1] = b * ((0.9 - 0.65 * red) * (1 - wr) + wr);
      echoCol[i * 3 + 2] = b * ((1.0 - 0.75 * red) * (1 - wr) + wr);
    }
    echoGeo.attributes.position.needsUpdate = true;
    echoGeo.attributes.color.needsUpdate = true;
  }
  /** Geri çağırma durumu: { active, seg, t, t0, t1, meditation, attention } ya da null */
  function recallState() {
    if (!recall || recall.done) return null;
    const i = Math.min(N - 1, Math.floor(recall.t / WIN));
    const [t0, t1] = segRange[recall.seg];
    return { active: true, seg: recall.seg, t: recall.t, t0, t1, meditation: map.M[i], attention: map.A[i], progress: (recall.t - t0) / Math.max(1, t1 - t0) };
  }

  function playback() {
    const i = Math.min(N - 1, Math.floor(playT / WIN));
    const segIndex = segmentIndexAt(playT);
    return { t: playT, duration, seg: segIndex >= 0 ? segs[segIndex] : null, row: map.rows[i] };
  }

  /** Kayıttaki bir saniyenin tünel eksenindeki dünya konumu (kamera bu noktaya gider). */
  const _w = new THREE.Vector3();
  function worldPointAtTime(t, back = 1.2) {
    worldRoot.updateMatrixWorld(true);
    _w.set(0, 0, R(zOfFi(t / WIN) + back));
    modelRoot.localToWorld(_w);
    return { x: _w.x, y: _w.y, z: _w.z };
  }

  /** Görünüm noktaları için ölçek: maket uzayındaki 1 gerçek metrenin dünya uzunluğu. */
  const metersToWorld = () => worldScaleFor(mode) / SCALE_DENOMINATOR;

  // Tepki testi anları (pencere indeksleri → saniye)
  const argmin = (arr) => arr.indexOf(Math.min(...arr));
  const argmax = (arr) => arr.indexOf(Math.max(...arr));
  const moments = {
    tight: argmin(map.O) * WIN,
    calm: argmax(map.O) * WIN,
    peak: argmax(map.A) * WIN,
  };

  /** .glb/.gltf modeli maket uzayına yükler. units: 'model' (zaten 1:70) | 'real' (gerçek metre). */
  async function loadModel(url, { units = 'real', hideDemo = false } = {}) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(url);
    const obj = gltf.scene;
    if (units === 'real') obj.scale.setScalar(1 / SCALE_DENOMINATOR);
    modelRoot.add(obj);
    if (hideDemo) demoRoot.visible = false;
    return obj;
  }

  setMode(mode);

  return {
    worldRoot, modelRoot, demoRoot, segs, map, dataError, duration, moments, bounds,
    setMode, spawn, roomAt, momentAt, speedFactorAt: speedFactorAtPos, update, playback, loadModel,
    setBody, setWaft, scentState, startRecall, recallState,
    worldPointAtTime, metersToWorld,
    get mode() { return mode; },
  };
}
