// main.js
// Uygulamayı kurar ve TEK render döngüsünü (renderer.setAnimationLoop) yönetir.
// Döngü her karede: el verisi → ortak jest motoru → hareket / zaman çubuğu → sahne → panel → render.
//
// Zaman ile mekân birbirine bağlı: tünelde 3 sn = 1 m.
//  - Zaman çubuğu oynatılınca (masaüstü, insan görünümü) kamera tünelde kayıtla birlikte ilerler.
//  - Kullanıcı kendisi yürüyünce zaman çubuğu bulunduğu ana gelir.
//  - Tepki testi / koku düğmeleri o ana ışınlar (VR'da da).

import * as THREE from 'three';
import { XRManager } from './xr-manager.js';
import { XRHandTracker } from './hand-tracking.js';
import { GestureEngine, GESTURE_LABEL, Gesture } from './gestures.js';
import { stepLocomotion, LOCOMOTION_DEFAULTS } from './locomotion.js';
import { DesktopHands } from './desktop-hands.js';
import { ViewMode, scaleLabel, trackingToModel, REF_EYE_HEIGHT, SCALE_DENOMINATOR } from './scale.js';
import { sampleAt, halfWidthFor, roofGapFor, calmStrengthAt, speedFactorAt, segmentIndexAt, MAPPING } from './eeg-data.js';
import { buildWorld } from './scene.js';
import { Hud } from './hud.js';
import { Waft, BodySense, segmentChange } from './body.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const viewport = $('viewport');

function showMessage(text, kind = 'info') {
  const box = $('msg');
  box.textContent = text;
  box.dataset.kind = kind;
  box.hidden = !text;
}

// --- renderer, sahne, kamera, rig ---------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.xr.enabled = true;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.02, 400);
camera.rotation.order = 'YXZ';
// rig: kullanıcının sanal konumu. VR'da XR referans uzayı = rig'in yerel uzayı;
// Quest'in gerçek baş pozu kameraya rig içinde, ÖLÇEKLENMEDEN uygulanır.
const rig = new THREE.Group();
rig.name = 'rig';
rig.add(camera);
scene.add(rig);

const hud = new Hud(camera);
const xr = new XRManager(renderer);
const xrHands = new XRHandTracker(rig);
// Sağ el yürür (ileri / dön), sol el kokuyu yüze yelpazeler (body.js → Waft).
const engine = new GestureEngine({ ...readGestureParams(), walkHand: 'right' });
// Webcam derinliği gürültülü: parmaklar değdiğinde oran Quest'teki kadar düşmüyor ve orta parmak
// da başparmağa yaklaşıyor. Masaüstünde eşikleri gevşetiyoruz (URL ?pinch= / ?release= yine geçerli).
const WEBCAM_GESTURE = { pressRatio: 0.45, releaseRatio: 0.6, ambiguityMargin: 0.03, ...readGestureParams() };
const XR_GESTURE = { pressRatio: 0.30, releaseRatio: 0.45, ambiguityMargin: 0.08, ...readGestureParams() };
let gestureProfile = '';
function useGestureProfile(name) {
  if (gestureProfile === name) return;
  gestureProfile = name;
  engine.setOptions(name === 'xr' ? XR_GESTURE : WEBCAM_GESTURE);
}
const waft = new Waft();
const bodySense = new BodySense();
const desktopHands = new DesktopHands({ video: $('cam-video'), overlay: $('cam-overlay') });

function readGestureParams() {
  const o = {};
  const p = parseFloat(params.get('pinch'));
  const r = parseFloat(params.get('release'));
  if (Number.isFinite(p)) o.pressRatio = p;
  if (Number.isFinite(r)) o.releaseRatio = r;
  return o;
}

function onResize() {
  if (xr.presenting) return;
  const w = Math.max(1, viewport.clientWidth);
  const h = Math.max(1, viewport.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (chartReady) drawChartBase();
}
let chartReady = false;
new ResizeObserver(onResize).observe(viewport);

showMessage('Loading scene…');
const world = await buildWorld(scene, { csvUrl: './eeg_processed.csv' });
if (world.dataError) showMessage(world.dataError, 'error');
else showMessage('');
const map = world.map;
const WIN = MAPPING.windowSeconds;

const modelParam = params.get('model');
if (modelParam) {
  world.loadModel(modelParam, {
    units: params.get('units') === 'model' ? 'model' : 'real',
    hideDemo: params.get('demo') === '0',
  }).then(() => showMessage(`Model loaded: ${modelParam}`))
    .catch((e) => showMessage(`Could not load model: ${e.message}`, 'error'));
}

// --- zaman çubuğu durumu --------------------------------------------------------
const DURATION = Math.min(world.duration, world.bounds[world.bounds.length - 1]);
let playT = 0;
let playing = false;
let speed = 1;

// --- görünüm ve konum ------------------------------------------------------------
let mode = params.get('view') === 'maket' ? ViewMode.MAQUETTE : ViewMode.HUMAN;
let viewMode = 'eye'; // eye | persp | plan | section (yalnızca masaüstü, insan ölçeği)
let pitch = 0;
let orbitYaw = 0;

function rigBaseY() {
  // 'local' referans uzayında orijin başın kendisidir → zemin için göz yüksekliği kadar yukarı.
  return xr.presenting && xr.refType === 'local' ? REF_EYE_HEIGHT : 0;
}

function resetDesktopCamera() {
  camera.position.set(0, REF_EYE_HEIGHT, 0);
  pitch = 0;
  camera.rotation.set(0, 0, 0);
}

function resetPosition() {
  const s = world.spawn(mode);
  rig.position.set(s.x, rigBaseY(), s.z);
  rig.rotation.set(0, s.yaw, 0);
  if (!xr.presenting) {
    resetDesktopCamera();
    pitch = s.pitch ?? 0;
    camera.rotation.x = pitch;
  }
  playT = 0;
  playing = false;
  engine.reset();
}

/** Kaydın bir anına git: zamanı ayarla, insan ölçeğinde kullanıcıyı tünelde o noktaya taşı. */
function jumpTo(t, { lookUp = 0 } = {}) {
  playT = Math.max(0, Math.min(DURATION, t));
  if (mode === ViewMode.HUMAN) {
    const p = world.worldPointAtTime(playT);
    rig.position.x = p.x;
    rig.position.z = p.z;
    rig.rotation.y = 0;
    if (!xr.presenting && viewMode === 'eye') {
      pitch = lookUp;
      camera.rotation.x = pitch;
    }
  }
  stillTime = 0;
}

function setView(v) {
  if (mode !== ViewMode.HUMAN) v = 'eye';
  const was = viewMode;
  viewMode = v;
  orbitYaw = 0;
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  if (v === 'eye' && was !== 'eye') {
    resetDesktopCamera();
    jumpTo(playT);
  }
}

function applyMode(next) {
  mode = next;
  world.setMode(mode);
  $('btn-view').textContent = mode === ViewMode.HUMAN ? 'Human 1:1 → Model 1:70' : 'Model 1:70 → Human 1:1';
  $('scale-chip').textContent = mode === ViewMode.HUMAN ? 'HUMAN 1:1' : 'MODEL 1:70';
  document.querySelectorAll('[data-view]').forEach((b) => { b.disabled = mode !== ViewMode.HUMAN; });
  setView('eye');
  resetPosition();
}
applyMode(mode);

// --- XR oturumu -------------------------------------------------------------------
let xrStartTime = 0;

xr.addEventListener('start', (e) => {
  desktopHands.pause(); // VR'da webcam işleyicisi çalışmaz
  setView('eye');
  rig.position.y = rigBaseY();
  engine.reset();
  xrStartTime = performance.now();
  $('btn-vr').textContent = 'Exit VR';
  if (e.detail.handTrackingEnabled === false) {
    showMessage('Hand tracking could not start. Enable hand tracking in Quest settings and put the controllers down.', 'error');
  }
});

xr.addEventListener('end', () => {
  xrHands.hide();
  engine.reset();
  rig.position.y = 0;
  resetDesktopCamera();
  desktopHands.resume();
  $('btn-vr').textContent = 'Enter VR';
  onResize();
});

const vrBtn = $('btn-vr');
xr.checkSupport().then(({ supported, reason }) => {
  vrBtn.disabled = !supported;
  vrBtn.title = supported ? '' : reason;
  if (!supported) {
    vrBtn.textContent = 'VR not supported';
    $('vr-note').textContent = reason;
  }
});
vrBtn.addEventListener('click', async () => {
  try {
    if (xr.presenting) await xr.exit();
    else await xr.enter();
  } catch (e) {
    showMessage('Could not start VR: ' + e.message, 'error');
  }
});

// --- masaüstü kamera ----------------------------------------------------------------
const dialog = $('cam-consent');
$('btn-cam-start').addEventListener('click', () => {
  if (desktopHands.running) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else startCamera();
});
$('cam-accept').addEventListener('click', () => { dialog.close(); startCamera(); });
$('cam-cancel').addEventListener('click', () => dialog.close());

async function startCamera() {
  $('cam-box').hidden = false;
  try {
    await desktopHands.start((m) => showMessage(m));
    if (xr.presenting) desktopHands.pause();
  } catch (e) {
    desktopHands.stop();
    $('cam-box').hidden = true;
    showMessage(e.message, 'error');
  }
}
$('btn-cam-stop').addEventListener('click', () => {
  desktopHands.stop();
  $('cam-box').hidden = true;
  showMessage('Camera stopped.');
});
$('btn-reset').addEventListener('click', resetPosition);
$('btn-view').addEventListener('click', () => {
  applyMode(mode === ViewMode.HUMAN ? ViewMode.MAQUETTE : ViewMode.HUMAN);
});
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

// --- zaman paneli ------------------------------------------------------------------
const playBtn = $('btn-play');
const scrub = $('scrub');
scrub.max = String(DURATION);
function setPlaying(p) {
  playing = p;
  if (playing && playT >= DURATION - 0.1) jumpTo(0);
  playBtn.textContent = playing ? '❚❚' : '▶';
  playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
}
playBtn.addEventListener('click', () => setPlaying(!playing));
scrub.addEventListener('input', () => { setPlaying(false); jumpTo(parseFloat(scrub.value)); });
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => {
  speed = parseFloat(b.dataset.speed);
  document.querySelectorAll('[data-speed]').forEach((x) => x.classList.toggle('on', x === b));
}));
document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
  setPlaying(false);
  jumpTo(world.moments[b.dataset.jump] + 1, { lookUp: 0.3 });
}));
const scentBox = $('scent-buttons');
world.segs.forEach((s) => {
  const b = document.createElement('button');
  b.textContent = `Scent ${s.index + 1}`;
  b.title = `${s.name} · ${Math.round(s.start)}–${Math.round(s.end)} s`;
  b.addEventListener('click', () => { setPlaying(false); jumpTo(s.start + 0.5); });
  scentBox.appendChild(b);
});

// --- grafik ----------------------------------------------------------------------
const chart = $('chart');
const chartCtx = chart.getContext('2d');
const chartBase = document.createElement('canvas');
const CH = { l: 26, r: 6, t: 14, b: 16 };
function chartX(t) { return CH.l + (t / DURATION) * (chart.width - CH.l - CH.r); }
function chartY(v) { return CH.t + (1 - v / 100) * (chart.height - CH.t - CH.b); }
function drawChartBase() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(200, Math.round(chart.clientWidth * dpr));
  const h = Math.round(150 * dpr);
  chart.width = w; chart.height = h;
  chartBase.width = w; chartBase.height = h;
  const c = chartBase.getContext('2d');
  c.clearRect(0, 0, w, h);
  c.font = `${10 * dpr}px -apple-system, Segoe UI, sans-serif`;
  // koku bantları
  world.segs.forEach((s, i) => {
    const x0 = chartX(s.start);
    const x1 = chartX(Math.min(s.end, DURATION));
    c.fillStyle = i % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.06)';
    c.fillRect(x0, CH.t, x1 - x0, h - CH.t - CH.b);
    c.fillStyle = '#7d828a';
    c.textAlign = 'center';
    c.fillText(String(i + 1), (x0 + x1) / 2, h - 4 * dpr);
  });
  // eksen ve 60 eşiği
  c.strokeStyle = '#3a3f47';
  c.lineWidth = dpr;
  c.setLineDash([4 * dpr, 4 * dpr]);
  c.beginPath(); c.moveTo(CH.l, chartY(60)); c.lineTo(w - CH.r, chartY(60)); c.stroke();
  c.setLineDash([]);
  c.fillStyle = '#7d828a';
  c.textAlign = 'right';
  for (const v of [0, 60, 100]) c.fillText(String(v), CH.l - 4 * dpr, chartY(v) + 3 * dpr);
  // seriler
  const line = (arr, color) => {
    c.strokeStyle = color; c.lineWidth = 1.6 * dpr; c.beginPath();
    arr.forEach((v, i) => { const x = chartX(i * WIN + WIN / 2); const y = chartY(v); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    c.stroke();
  };
  line(map.A, '#ff4a3d');
  line(map.M, '#6fd6e8');
  // zirveler
  c.fillStyle = '#ff4a3d';
  for (const i of map.attentionPeaks) { c.beginPath(); c.arc(chartX(i * WIN + WIN / 2), chartY(map.A[i]), 2.6 * dpr, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = '#dff4ff';
  for (const i of map.calmPeaks) { c.beginPath(); c.arc(chartX(i * WIN + WIN / 2), chartY(map.M[i]), 2.6 * dpr, 0, Math.PI * 2); c.fill(); }
}
function drawChart() {
  chartCtx.clearRect(0, 0, chart.width, chart.height);
  chartCtx.drawImage(chartBase, 0, 0);
  const x = chartX(playT);
  chartCtx.strokeStyle = '#ffffff';
  chartCtx.lineWidth = 1.5;
  chartCtx.beginPath(); chartCtx.moveTo(x, CH.t - 6); chartCtx.lineTo(x, chart.height - CH.b); chartCtx.stroke();
}
let chartDrag = false;
const chartJump = (e) => {
  const r = chart.getBoundingClientRect();
  const px = ((e.clientX - r.left) / r.width) * chart.width;
  const t = ((px - CH.l) / (chart.width - CH.l - CH.r)) * DURATION;
  setPlaying(false);
  jumpTo(t);
};
chart.addEventListener('pointerdown', (e) => { chartDrag = true; chart.setPointerCapture(e.pointerId); chartJump(e); });
chart.addEventListener('pointermove', (e) => { if (chartDrag) chartJump(e); });
chart.addEventListener('pointerup', () => { chartDrag = false; });
// --- beden ve sol el paneli --------------------------------------------------------
$('btn-waft').addEventListener('click', () => waft.pulse());

/** Bir koku bölümünde KAYDEDİLMİŞ tepki (bölüm başı → sonu). Canlı ölçüm değildir. */
const recorded = world.segs.map((sg) => ({
  med: segmentChange(map.M, sg.start / WIN, sg.end / WIN - 1),
  att: segmentChange(map.A, sg.start / WIN, sg.end / WIN - 1),
}));
const arrow = (c) => (c ? `${Math.round(c.start)} → ${Math.round(c.end)}` : '—');

chartReady = true;
drawChartBase();
onResize();

// --- klavye + fare (masaüstü) --------------------------------------------------------
const keys = new Set();

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); return; }
  if (e.code === 'KeyS' && !e.repeat) waft.pulse();
  keys.add(e.code);
  if (e.code === 'KeyR') resetPosition();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

let dragging = false;
let lastX = 0;
let lastY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true; lastX = e.clientX; lastY = e.clientY;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointerup', () => { dragging = false; });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging || xr.presenting) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  if (viewMode === 'eye') {
    rig.rotation.y -= dx * 0.004;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.004, -1.3, 1.3);
    camera.rotation.x = pitch;
  } else {
    orbitYaw -= dx * 0.005; // diğer görünümlerde sürüklemek etrafında döndürür
  }
});

function keyboardCommand() {
  const fwd = keys.has('KeyW') || keys.has('ArrowUp');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  return { forward: fwd, turn: right && !left ? 1 : left && !right ? -1 : 0 };
}

// Masaüstü görünüm noktaları (gerçek metre, tünel ekseninde oynatılan ana göre)
const VIEW_OFFSETS = {
  persp: new THREE.Vector3(11, 9, 12),
  plan: new THREE.Vector3(0, 46, 0.01),
  section: new THREE.Vector3(20, 3, 0),
};
const _target = new THREE.Vector3();
const _off = new THREE.Vector3();

// --- ana döngü ----------------------------------------------------------------------
const headLocal = new THREE.Vector3();
const headWorld = new THREE.Vector3();
const headQuat = new THREE.Quaternion();
const lookDir = new THREE.Vector3();
const lookLocal = new THREE.Vector3();
let waftWasHigh = false;
const _mid = new THREE.Vector3();
let middleWas = false;
let rideZ = null;
let lastNow = performance.now();
let stillTime = 0;
let fps = 0;
let fpsFrames = 0;
let fpsStart = lastNow;

const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const fmtTR = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const ratioText = (r) => (r ? `i ${fmt(r.index)} · o ${fmt(r.middle)} · y ${fmt(r.ring)} · s ${fmt(r.pinky)}` : '—');
const setText = (id, v) => { const n = $(id); if (n.textContent !== v) n.textContent = v; };
let uiLast = 0;

renderer.setAnimationLoop((time, frame) => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastNow) / 1000); // frame-rate bağımsız
  lastNow = now;
  fpsFrames++;
  if (now - fpsStart >= 500) { fps = (fpsFrames * 1000) / (now - fpsStart); fpsFrames = 0; fpsStart = now; }

  const presenting = renderer.xr.isPresenting && !!frame;
  rig.updateMatrixWorld(true);

  // 1) El verisi + baş pozu
  let hands = { left: null, right: null };
  let handCount = 0;
  let source = 'yok';
  let headOk = true;
  if (presenting) {
    const ref = renderer.xr.getReferenceSpace();
    const read = xrHands.read(frame, ref, frame.session);
    hands = read;
    handCount = read.count;
    source = 'WebXR hand tracking';
    const vp = frame.getViewerPose(ref);
    if (vp) {
      const { position: p, orientation: o } = vp.transform;
      headLocal.set(p.x, p.y, p.z);
      headWorld.copy(headLocal);
      rig.localToWorld(headWorld);
      lookLocal.set(0, 0, -1).applyQuaternion(headQuat.set(o.x, o.y, o.z, o.w));
      headQuat.premultiply(rig.quaternion);
      lookDir.set(0, 0, -1).applyQuaternion(headQuat);
    } else {
      headOk = false;
    }
  } else {
    xrHands.hide();
    if (desktopHands.active) {
      desktopHands.process(now);
      hands = desktopHands.hands(now);
      handCount = desktopHands.handCount;
      source = 'Webcam (MediaPipe)';
    }
    // C basılıyken eğil (göz yüksekliği yavaşça iner)
    if (viewMode === 'eye' && mode === ViewMode.HUMAN) {
      const want = keys.has('KeyC') ? 0.95 : REF_EYE_HEIGHT;
      camera.position.y += (want - camera.position.y) * (1 - Math.exp(-dt * 6));
    }
    camera.getWorldPosition(headWorld);
    camera.getWorldDirection(lookDir);
  }

  // 2) Ortak jest motoru
  useGestureProfile(presenting ? 'xr' : 'webcam');
  const g = engine.update(hands, dt);
  xrHands.highlight(g);
  if (!presenting) desktopHands.draw(g);

  // 2b) Sol el: kokuyu yüze yelpazele
  let waftIn = {};
  if (hands.left) {
    if (presenting) {
      // avuç ortası (bilek ile orta parmak kökü arası) ile baş arasındaki uzaklık
      const lm = hands.left;
      _mid.set((lm.wrist[0] + lm.middleMCP[0]) / 2, (lm.wrist[1] + lm.middleMCP[1]) / 2, (lm.wrist[2] + lm.middleMCP[2]) / 2);
      waftIn = { dist: _mid.distanceTo(headLocal) };
    } else waftIn = { anchor: hands.left.anchor ?? null };
  }
  const wf = waft.update(waftIn, dt);
  desktopHands.waftLevel = wf.level;
  world.setWaft(wf.level, headWorld, lookDir);
  // Yeterince yelpazelenince bulunduğun kokunun kaydı geri çağrılır (VR koku veremez; kayıtlı tepki geri gelir).
  if (wf.level > 0.45 && !waftWasHigh) {
    const segNow = segmentIndexAt(playT);
    if (segNow >= 0) world.startRecall(segNow);
  }
  waftWasHigh = wf.level > 0.3 ? (waftWasHigh || wf.level > 0.45) : false;
  const rc = world.recallState();

  // 2c) Beden: eğilmek
  const bd = bodySense.update({ head: presenting ? [headLocal.x, headLocal.y + rigBaseY(), headLocal.z] : [0, camera.position.y, 0] }, dt);
  world.setBody({ crouch: bd.crouch });

  // 2d) VR'da sağ el başparmak + orta parmak: kaydı oynat / durdur (yürümeden ilerlemek için)
  const middleNow = g.right.finger === 'middle';
  if (presenting && middleNow && !middleWas) setPlaying(!playing);
  middleWas = middleNow;

  // 3) Hareket: elle/klavyeyle yürüme. Rahat anlarda (meditasyon zirveleri) yürüme yavaşlar.
  const kb = presenting ? { forward: false, turn: 0 } : keyboardCommand();
  // Elle hareket başlarsa ve masaüstünde EYE dışındaysak, otomatik olarak EYE görünümüne geç.
  if (!presenting && viewMode !== 'eye' && mode === ViewMode.HUMAN && (g.forward || g.turn)) {
    setView('eye');
    showMessage('Switched to EYE view to walk with your hands.');
  }
  const canWalk = headOk && (presenting || viewMode === 'eye');
  const cmd = canWalk ? { forward: g.forward || kb.forward, turn: g.turn || kb.turn } : { forward: false, turn: 0 };
  const slowHere = world.speedFactorAt(headWorld);
  const baseWalk = mode === ViewMode.HUMAN ? LOCOMOTION_DEFAULTS.walkSpeed : 0.5;
  const step = stepLocomotion(
    { x: rig.position.x, z: rig.position.z, yaw: rig.rotation.y },
    { x: headWorld.x, z: headWorld.z, dir: [lookDir.x, lookDir.y, lookDir.z] },
    cmd, dt, { walkSpeed: baseWalk * slowHere, turnSpeed: LOCOMOTION_DEFAULTS.turnSpeed },
  );
  rig.position.x = step.rig.x;
  rig.position.z = step.rig.z;
  rig.rotation.y = step.rig.yaw;
  const walked = step.speed > 0;
  stillTime = !walked && step.turnRate === 0 ? stillTime + dt : 0;

  // 4) Zaman ↔ mekân senkronu
  const mom = world.momentAt(headWorld);
  if (walked) {
    if (playing) setPlaying(false);
    if (mom && !mom.entrance && mode === ViewMode.HUMAN) playT = Math.min(DURATION, mom.t);
  } else if (playing) {
    // Kayıt oynuyor: rahat anlarda zaman da yavaşlar (aynı kural).
    playT += dt * speed * speedFactorAt(playT / WIN, map);
    if (playT >= DURATION) { playT = DURATION; setPlaying(false); }
    if (!presenting && mode === ViewMode.HUMAN && viewMode === 'eye') {
      const p = world.worldPointAtTime(playT);
      rig.position.x = p.x;
      rig.position.z = p.z;
    }
  }
  // VR'da kayıt oynarken kullanıcıyı yürütmeden taşı: yerinde durup eğilebilir, koklayabilir, dans edebilir.
  if (presenting && playing && mode === ViewMode.HUMAN) {
    const p = world.worldPointAtTime(playT);
    if (rideZ !== null) rig.position.z += p.z - rideZ;
    rideZ = p.z;
  } else rideZ = null;

  // Masaüstü görünüm noktaları
  if (!presenting && viewMode !== 'eye') {
    const p = world.worldPointAtTime(playT, 0);
    _target.set(p.x, p.y + 1.6 * world.metersToWorld(), p.z);
    _off.copy(VIEW_OFFSETS[viewMode]).applyAxisAngle(THREE.Object3D.DEFAULT_UP, orbitYaw);
    rig.position.set(_target.x, 0, _target.z);
    rig.rotation.set(0, 0, 0);
    camera.position.copy(_off).add(new THREE.Vector3(0, _target.y, 0));
    camera.lookAt(_target);
  }

  // 5) Sahne
  world.update(dt, headWorld, playT);

  // 6) Panel ve bantlar
  const fi = playT / WIN;
  const i = Math.min(map.N - 1, Math.floor(fi));
  const o = sampleAt(map.O, fi);
  const calm = calmStrengthAt(fi, map);
  const segI = segmentIndexAt(playT);
  if (now - uiLast > 60) {
    uiLast = now;
    if (document.activeElement !== scrub) scrub.value = String(playT);
    setText('time-label', clock(playT));
    setText('v-seg', segI >= 0 ? world.segs[segI].name : '—');
    setText('v-sec', `${Math.floor(playT)} s`);
    setText('v-med', fmt(map.M[i], 0));
    setText('v-att', fmt(map.A[i], 0));
    setText('v-width', `${fmtTR(halfWidthFor(o) * 2)} m`);
    setText('v-roof', roofGapFor(o) > 0.15 ? 'open' : 'closed');
    setText('v-state', calm > 0.35 ? 'Calm moment · slowing' : o < 0.33 ? 'Compression' : o > 0.66 ? 'Release' : 'Transition');
    $('v-meter').style.left = `${(o * 100).toFixed(1)}%`;
    const sst = world.scentState();
    const dom = sst.seg >= 0 ? (sst.top >= sst.middle && sst.top >= sst.base ? 'top' : sst.middle >= sst.base ? 'middle' : 'base') : null;
    setText('v-layer', ({ top: 'Top notes · light, rising', middle: 'Middle notes · hovering', base: 'Base notes · heavy, sinking' })[sst.layer]);
    setText('v-phase', dom ? `${dom} notes strongest · nose at ${Math.round(sst.adapt * 100)}%` : 'between scents');
    $('m-crouch').style.width = `${(bd.crouch * 100).toFixed(0)}%`;
    $('m-waft').style.width = `${(wf.level * 100).toFixed(0)}%`;
    const rec = sst.seg >= 0 ? recorded[sst.seg] : null;
    setText('v-recorded', rec ? `meditation ${arrow(rec.med)} · attention ${arrow(rec.att)}` : '—');
    drawChart();
  }

  const eyeReal = presenting ? headLocal.y + rigBaseY() : camera.position.y;
  const handsText = presenting
    ? (handCount ? `${handCount} hand(s) detected` : 'no hands')
    : (desktopHands.active ? (handCount ? `${handCount} hand(s) detected` : 'no hands (show them to the camera)') : 'camera off');
  const roomText = !mom ? 'outside the tunnel' : mom.entrance ? 'entrance' : (mom.seg ? mom.seg.name : 'end of recording');

  const moving = g.forward || kb.forward;
  const turning = g.turn || kb.turn;
  const handsMissing = presenting && !g.anyTracked;
  let main = 'READY';
  let kind = 'idle';
  if (handsMissing) main = 'SHOW HANDS';
  if (moving) { main = 'PINCH WALK'; kind = 'go'; }
  else if (turning === 1) { main = 'TURN RIGHT'; kind = 'go'; }
  else if (turning === -1) { main = 'TURN LEFT'; kind = 'go'; }
  else if (playing) { main = 'PLAYBACK'; kind = 'go'; }
  if ((moving || playing) && (slowHere < 0.8 || calm > 0.35)) { main = 'CALM MOMENT · SLOWING'; kind = 'calm'; }
  const wafting = wf.level > 0.12;
  if (!moving && !turning) {
    if (rc) { main = `RECALLING ${world.segs[rc.seg].name.toUpperCase()} · ${Math.floor(rc.t)} S`; kind = 'calm'; }
    else if (wafting) { main = 'WAFTING · KEEP WAVING'; kind = 'calm'; }
    else if (bd.crouch > 0.5) { main = 'CROUCH · BASE NOTES'; kind = 'calm'; }
  }
  const sub = `SCENT EEG · ${mode === ViewMode.HUMAN ? 'HUMAN 1:1' : 'MODEL 1:70'}${segI >= 0 ? ` · ${world.segs[segI].name.toUpperCase()} · ${Math.floor(playT)} S` : ''}`;
  const noHandsLong = handsMissing && now - xrStartTime > 4000;

  const showMoment = stillTime > 1.2 && viewMode === 'eye' && mom && !mom.entrance && !playing;

  hud.update(now, {
    presenting,
    dom: {
      xr: presenting ? `active (${xr.refType})` : (xr.supported ? 'ready (Enter VR)' : 'not supported'),
      hands: `${source} · ${handsText}`,
      hand: g.activeHand,
      pinch: g.activeGesture === Gesture.NONE ? 'none' : g.activeGesture.split(' + ').map((k) => GESTURE_LABEL[k]).join(' + '),
      ratios: `left: ${ratioText(g.left.ratios)} | right: ${ratioText(g.right.ratios)}`,
      speed: `${fmt(step.speed, 2)} m/s${slowHere < 0.99 ? ` (×${fmt(slowHere, 2)})` : ''}`,
      rot: `${fmt(THREE.MathUtils.radToDeg(step.turnRate), 0)} °/s`,
      scale: scaleLabel(mode),
      eye: `${fmt(eyeReal, 2)} m real → ${fmt(trackingToModel(eyeReal, mode), 5)} model units (1/${SCALE_DENOMINATOR})`,
      room: mom && !mom.entrance ? `${roomText} · ${Math.floor(mom.t)} s` : roomText,
      space: mom && !mom.entrance ? `width ${fmtTR(mom.width)} m · roof ${mom.roofOpen ? 'open' : 'closed'}` : '—',
      fps: fmt(fps, 0),
    },
    band: { sub, main, kind, warn: noHandsLong ? 'Put the controllers down and raise your hands into view' : '' },
    moment: rc ? {
      title: `Recalling ${world.segs[rc.seg].name} · ${Math.floor(rc.t)} s`,
      lines: [
        `Meditation ${fmt(rc.meditation, 0)} · Attention ${fmt(rc.attention, 0)}`,
        `Recorded: meditation ${arrow(recorded[rc.seg].med)} · attention ${arrow(recorded[rc.seg].att)}`,
        'VR cannot carry the scent. This is what it did to me.',
      ],
    } : wafting ? (() => {
      const st = world.scentState();
      if (st.seg < 0) return { title: 'Wafting', lines: ['Walk into a scent cloud and waft it to your face', '', ''] };
      const rec = recorded[st.seg];
      const notes = st.top >= st.middle && st.top >= st.base ? 'top notes · small, fast molecules'
        : st.middle >= st.base ? 'middle notes · hovering molecules' : 'base notes · heavy, slow molecules';
      return {
        title: `Wafting ${world.segs[st.seg].name}`,
        lines: [
          `Recorded here: meditation ${arrow(rec.med)} · attention ${arrow(rec.att)}`,
          `Reaching you now: ${notes}`,
          `Nose adapted to ${Math.round(st.adapt * 100)}% · recorded response, not live`,
        ],
      };
    })() : showMoment ? {
      title: `${roomText} · second ${Math.floor(mom.t)}`,
      lines: [
        `Meditation ${fmt(mom.meditation, 0)} · Attention ${fmt(mom.attention, 0)}`,
        `Roof ${mom.roofOpen ? 'open' : 'closed'} · width ${fmtTR(mom.width)} m`,
        mom.meditation >= 60 ? 'Calm moment: time slows down here'
          : mom.attention >= 60 ? 'Attention peak: red crystal' : '',
      ],
    } : null,
  });

  // XR kamerasını render'dan önce güncelle: kameraya bağlı bant bir kare geride kalmasın.
  if (presenting) renderer.xr.updateCamera(camera);
  renderer.render(scene, camera);
});

// Konsoldan deneme için
window.app = { renderer, scene, camera, rig, world, engine, xr, desktopHands, resetPosition, applyMode, jumpTo, setView };
