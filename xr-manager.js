// xr-manager.js
// immersive-vr oturumunu başlatır/bitirir, referans uzayı için fallback uygular
// ve hand-tracking özelliğinin gerçekten açılıp açılmadığını raporlar.

export class XRManager extends EventTarget {
  constructor(renderer) {
    super();
    this.renderer = renderer;
    this.session = null;
    this.supported = false;
    this.refType = null;               // 'local-floor' | 'local'
    this.handTrackingEnabled = null;   // true | false | null (tarayıcı bildirmiyorsa)
    this._onEnd = this._onEnd.bind(this);
  }

  async checkSupport() {
    if (!window.isSecureContext) {
      return { supported: false, reason: 'WebXR requires HTTPS (GitHub Pages uses HTTPS).' };
    }
    if (!('xr' in navigator)) {
      return { supported: false, reason: 'WebXR is not available in this browser. Open it in Quest 3 Browser.' };
    }
    try {
      this.supported = await navigator.xr.isSessionSupported('immersive-vr');
    } catch (e) {
      this.supported = false;
      return { supported: false, reason: 'Could not check immersive-vr: ' + e.message };
    }
    return this.supported
      ? { supported: true }
      : { supported: false, reason: 'This device does not support immersive-vr (desktop mode is available).' };
  }

  get presenting() {
    return this.session !== null;
  }

  async enter() {
    if (this.session) return;
    const session = await navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    });

    // local-floor yoksa 'local'e düş. 'local'de orijin başın ilk konumudur,
    // bu fark main.js'te rig yüksekliği ile telafi edilir.
    let refType = 'local-floor';
    try {
      await session.requestReferenceSpace('local-floor');
    } catch {
      refType = 'local';
    }
    // three.js oturum başlamadan ÖNCE referans uzayı türünü bilmeli.
    this.renderer.xr.setReferenceSpaceType(refType);

    try {
      await this.renderer.xr.setSession(session);
    } catch (e) {
      await session.end().catch(() => {});
      throw e;
    }

    this.session = session;
    this.refType = refType;
    const ef = session.enabledFeatures;
    this.handTrackingEnabled = Array.isArray(ef) ? ef.includes('hand-tracking') : null;
    session.addEventListener('end', this._onEnd);
    this.dispatchEvent(new CustomEvent('start', {
      detail: { refType, handTrackingEnabled: this.handTrackingEnabled },
    }));
  }

  async exit() {
    if (this.session) await this.session.end();
  }

  _onEnd() {
    if (this.session) this.session.removeEventListener('end', this._onEnd);
    this.session = null;
    this.refType = null;
    this.handTrackingEnabled = null;
    this.dispatchEvent(new Event('end'));
  }
}
