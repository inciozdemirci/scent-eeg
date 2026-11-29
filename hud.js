// hud.js
// Masaüstü: teknik durum paneli + sahnedeki iki dilli durum bandı + an kartı (DOM).
// VR: görüşün alt ortasında aynı iki dilli bant + an kartı (kameraya bağlı, görüşü kapatmaz).

import * as THREE from 'three';

const DOM_INTERVAL = 100; // ms
const FONT = '-apple-system, "Segoe UI", Helvetica, Arial, sans-serif';
const KIND_COLOR = { go: '#ffc23a', calm: '#dff4ff', idle: '#ffffff', warn: '#ffb4a6' };

function canvasPlane(w, h, widthM, z, y, tilt, order) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(widthM, (widthM * h) / w),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }),
  );
  mesh.position.set(0, y, z);
  mesh.rotation.x = tilt;
  mesh.renderOrder = order;
  mesh.visible = false;
  return { canvas, ctx: canvas.getContext('2d'), tex, mesh };
}

export class Hud {
  constructor(camera) {
    this.el = Object.fromEntries([...document.querySelectorAll('[data-dbg]')].map((n) => [n.dataset.dbg, n]));
    this._last = 0;
    this.domBanner = document.getElementById('banner');
    this.domBannerSub = document.getElementById('banner-sub');
    this.domBannerMain = document.getElementById('banner-main');
    this.domMoment = document.getElementById('moment');

    // VR durum bandı (örnek projelerdeki gibi: üstte proje · ölçek, altta komut / Türkçesi)
    this.band = canvasPlane(1024, 210, 0.42, -0.78, -0.2, -0.26, 999);
    camera.add(this.band.mesh);
    this._bandKey = '';

    // VR an kartı
    this.card = canvasPlane(640, 220, 0.42, -1.0, 0.06, 0, 998);
    this.card.mesh.material.opacity = 0;
    camera.add(this.card.mesh);
    this._cardKey = '';
    this._cardAlpha = 0;
  }

  set(key, value) {
    const n = this.el[key];
    if (n && n.textContent !== value) n.textContent = value;
  }

  /** s = { presenting, dom:{key:text}, band:{sub, main, kind, warn}, moment:{title, lines}|null } */
  update(nowMs, s) {
    if (nowMs - this._last >= DOM_INTERVAL) {
      this._last = nowMs;
      for (const [k, v] of Object.entries(s.dom)) this.set(k, v);
    }
    this._band(s.band, s.presenting);
    this._moment(s.moment, s.presenting);
  }

  _band(b, presenting) {
    // DOM
    if (this.domBanner) {
      if (this.domBannerSub.textContent !== b.sub) this.domBannerSub.textContent = b.sub;
      if (this.domBannerMain.textContent !== b.main) this.domBannerMain.textContent = b.main;
      this.domBanner.className = `banner ${b.kind}`;
      this.domBanner.style.display = presenting ? 'none' : '';
    }
    // VR
    this.band.mesh.visible = presenting;
    if (!presenting) return;
    const key = `${b.sub}|${b.main}|${b.kind}|${b.warn}`;
    if (key === this._bandKey) return;
    this._bandKey = key;
    const { ctx, canvas, tex } = this.band;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(4,14,18,0.9)';
    ctx.fillRect(6, 6, W - 12, b.warn ? H - 12 : 150);
    ctx.strokeStyle = '#2fd3d0';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, W - 12, b.warn ? H - 12 : 150);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#9fe9e8';
    ctx.font = `600 30px ${FONT}`;
    ctx.fillText(b.sub, W / 2, 46, W - 60);
    ctx.fillStyle = KIND_COLOR[b.kind] ?? '#fff';
    ctx.font = `700 54px ${FONT}`;
    ctx.fillText(b.main, W / 2, 106, W - 60);
    if (b.warn) {
      ctx.fillStyle = KIND_COLOR.warn;
      ctx.font = `400 28px ${FONT}`;
      ctx.fillText(b.warn, W / 2, 178, W - 60);
    }
    tex.needsUpdate = true;
  }

  _moment(m, presenting) {
    this._cardAlpha += ((m ? 1 : 0) - this._cardAlpha) * 0.12;
    if (m) {
      const key = m.title + m.lines.join('|');
      if (key !== this._cardKey) {
        this._cardKey = key;
        const { ctx, canvas, tex } = this.card;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = 'rgba(10,10,10,0.8)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#fff';
        ctx.font = `600 38px ${FONT}`;
        ctx.fillText(m.title, 30, 46, canvas.width - 60);
        ctx.font = `400 28px ${FONT}`;
        m.lines.filter(Boolean).forEach((l, i) => {
          ctx.fillStyle = i === 2 ? '#dff4ff' : '#d8d4cc';
          ctx.fillText(l, 30, 104 + i * 46, canvas.width - 60);
        });
        tex.needsUpdate = true;
        if (this.domMoment) {
          this.domMoment.innerHTML = `<b>${m.title}</b>${m.lines.filter(Boolean).map((l) => `<span>${l}</span>`).join('')}`;
        }
      }
    }
    this.card.mesh.material.opacity = presenting ? this._cardAlpha : 0;
    this.card.mesh.visible = presenting && this._cardAlpha > 0.02;
    if (this.domMoment) this.domMoment.style.opacity = presenting ? 0 : this._cardAlpha.toFixed(2);
  }
}
