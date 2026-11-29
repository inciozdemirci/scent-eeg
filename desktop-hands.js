// desktop-hands.js
// Masaüstü: webcam + MediaPipe Hand Landmarker. Algılama ana render döngüsünden
// (renderer.setAnimationLoop) çağrılır; ayrı bir döngü yoktur.
// Jest hesabı için worldLandmarks (metre cinsinden, elin merkezine göre) kullanılır,
// böylece VR'daki WebXR verisiyle aynı ölçekte çalışır.

import { landmarksFromMediaPipe, Gesture } from './gestures.js';

const VISION_VERSION = '0.10.14';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// 21 noktalı el iskeleti bağlantıları
const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
const TIP_INDEX = { index: 8, middle: 12, ring: 16, pinky: 20 };
const STALE_MS = 300;

export class DesktopHands {
  constructor({ video, overlay }) {
    this.video = video;
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d');
    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.paused = false;
    this.lastVideoTime = -1;
    this.lastTs = 0;
    this.lastUpdate = 0;
    this._hands = { left: null, right: null };
    this._drawn = []; // [{side, points}]
    this.delegate = null;
  }

  async start(onProgress = () => {}) {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser does not support camera access (HTTPS required).');
    }
    onProgress('Opening camera…');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
    } catch (e) {
      if (e.name === 'NotAllowedError') throw new Error('Camera permission denied. Allow it from the address bar and try again.');
      if (e.name === 'NotFoundError') throw new Error('No camera found.');
      if (e.name === 'NotReadableError') throw new Error('The camera is being used by another application.');
      throw new Error('Could not open the camera: ' + e.message);
    }
    this.video.srcObject = this.stream;
    await this.video.play();

    if (!this.landmarker) {
      onProgress('Loading hand tracking model…');
      await this._load();
    }
    this.lastVideoTime = -1;
    this.running = true;
    this.paused = false;
    onProgress(`Hand tracking active (${this.delegate}).`);
  }

  async _load() {
    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const make = (delegate) => HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      this.landmarker = await make('GPU');
      this.delegate = 'GPU';
    } catch (e) {
      console.warn('GPU delegate unavailable, using CPU:', e);
      this.landmarker = await make('CPU');
      this.delegate = 'CPU';
    }
  }

  stop() {
    this.running = false;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.video.srcObject = null;
    this._hands = { left: null, right: null };
    this._drawn = [];
    this.ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
  }

  /** VR oturumu sırasında çakışmayı önlemek için algılamayı durdurur. */
  pause() { this.paused = true; this._hands = { left: null, right: null }; }
  resume() { this.paused = false; this.lastVideoTime = -1; }

  get active() { return this.running && !this.paused; }

  /** Ana döngüden her karede çağrılır; yeni video karesi varsa algılama yapar. */
  process(nowMs) {
    if (!this.active || !this.landmarker) return;
    const v = this.video;
    if (v.readyState < 2 || v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;
    const ts = Math.max(nowMs, this.lastTs + 1); // MediaPipe artan zaman damgası ister
    this.lastTs = ts;

    let res;
    try {
      res = this.landmarker.detectForVideo(v, ts);
    } catch (e) {
      console.warn('detectForVideo error:', e);
      return;
    }

    const hands = { left: null, right: null };
    const drawn = [];
    const n = res.landmarks?.length ?? 0;
    for (let i = 0; i < n; i++) {
      // MediaPipe el tarafını aynalanmış görüntüye göre verir; webcam görüntüsü
      // aynalanmadan işlendiği için etiketi tersine çeviriyoruz.
      const label = res.handednesses?.[i]?.[0]?.categoryName ?? res.handedness?.[i]?.[0]?.categoryName;
      let side = label === 'Left' ? 'right' : label === 'Right' ? 'left' : (i === 0 ? 'right' : 'left');
      if (hands[side]) side = side === 'left' ? 'right' : 'left';
      const world = res.worldLandmarks?.[i];
      hands[side] = landmarksFromMediaPipe(world && world.length ? world : res.landmarks[i]);
      drawn.push({ side, points: res.landmarks[i] });
    }
    this._hands = hands;
    this._drawn = drawn;
    this.lastUpdate = nowMs;
  }

  /** Son algılanan eller (eskiyse boş). Eller kameradan çıkınca null döner → hareket durur. */
  hands(nowMs) {
    if (!this.active || nowMs - this.lastUpdate > STALE_MS) return { left: null, right: null };
    return this._hands;
  }

  get handCount() {
    return (this._hands.left ? 1 : 0) + (this._hands.right ? 1 : 0);
  }

  /** Landmark'ları video önizlemesinin üstüne çizer; aktif pinch parmaklarını vurgular. */
  draw(gestureResult) {
    const c = this.overlay;
    const v = this.video;
    if (!this.active) return;
    if (c.width !== v.videoWidth && v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, c.width, c.height);
    for (const { side, points } of this._drawn) {
      const state = gestureResult?.[side];
      const activeTip = state?.finger ? TIP_INDEX[state.finger] : null;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      for (const [a, b] of CONNECTIONS) {
        ctx.moveTo(points[a].x * c.width, points[a].y * c.height);
        ctx.lineTo(points[b].x * c.width, points[b].y * c.height);
      }
      ctx.stroke();
      for (let i = 0; i < points.length; i++) {
        const hot = activeTip !== null && (i === activeTip || i === 4);
        ctx.fillStyle = hot ? '#ffc23a' : (side === 'left' ? '#2b7a8c' : '#d0582c');
        ctx.beginPath();
        ctx.arc(points[i].x * c.width, points[i].y * c.height, hot ? 8 : 4, 0, Math.PI * 2);
        ctx.fill();
      }
      if (state?.gesture && state.gesture !== Gesture.NONE) {
        if (activeTip !== null) {
          // pinch çizgisi
          ctx.strokeStyle = '#ffc23a';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(points[4].x * c.width, points[4].y * c.height);
          ctx.lineTo(points[activeTip].x * c.width, points[activeTip].y * c.height);
          ctx.stroke();
        }
      }
    }
  }
}
