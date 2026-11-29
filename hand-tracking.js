// hand-tracking.js
// Quest 3 native WebXR Hand Tracking. Her XR frame'inde 25 eklemin pozunu
// XRFrame.getJointPose ile okur, ortak jest formatına çevirir ve
// elleri küçük kürelerle çizer (Quest Browser elleri kendisi çizmez).

import * as THREE from 'three';
import { XR_JOINT_FOR } from './gestures.js';

const FINGERS = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
export const XR_JOINTS = [
  'wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  ...FINGERS.flatMap((f) => [
    `${f}-metacarpal`, `${f}-phalanx-proximal`, `${f}-phalanx-intermediate`,
    `${f}-phalanx-distal`, `${f}-tip`,
  ]),
];
const JOINT_INDEX = Object.fromEntries(XR_JOINTS.map((n, i) => [n, i]));
const KEY_FOR_JOINT = Object.fromEntries(Object.entries(XR_JOINT_FOR).map(([k, j]) => [j, k]));
const TIP_FOR_FINGER = {
  index: JOINT_INDEX['index-finger-tip'],
  middle: JOINT_INDEX['middle-finger-tip'],
  ring: JOINT_INDEX['ring-finger-tip'],
  pinky: JOINT_INDEX['pinky-finger-tip'],
};
const THUMB_TIP = JOINT_INDEX['thumb-tip'];
const HANDS = ['left', 'right'];

const COLOR_JOINT = new THREE.Color(0xe9e4da);
const COLOR_ACTIVE = new THREE.Color(0xffc23a);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class XRHandTracker {
  /** @param {THREE.Object3D} rig Ellerin çizileceği grup (XR referans uzayı = rig uzayı). */
  constructor(rig) {
    const count = XR_JOINTS.length * 2;
    const geo = new THREE.SphereGeometry(1, 10, 8);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff }); // sahnede ışık yok: ışıktan bağımsız malzeme
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'xrHandJoints';
    for (let i = 0; i < count; i++) {
      this.mesh.setMatrixAt(i, ZERO);
      this.mesh.setColorAt(i, COLOR_JOINT);
    }
    rig.add(this.mesh);
    this._m = new THREE.Matrix4();
    this._highlighted = new Set();
    this.visible = false;
  }

  /**
   * @returns {{left: object|null, right: object|null, count: number}}
   *          count = el verisi gelen el sayısı (hand input source sayısı)
   */
  read(frame, refSpace, session) {
    const result = { left: null, right: null, count: 0 };
    const seen = { left: false, right: false };

    for (const src of session.inputSources) {
      if (!src.hand) continue;
      const h = src.handedness;
      if (h !== 'left' && h !== 'right') continue;
      result.count++;
      const base = HANDS.indexOf(h) * XR_JOINTS.length;
      const lm = {};
      let complete = true;

      for (let j = 0; j < XR_JOINTS.length; j++) {
        const name = XR_JOINTS[j];
        const space = src.hand.get(name);
        const pose = space ? frame.getJointPose(space, refSpace) : null;
        const key = KEY_FOR_JOINT[name];
        if (pose) {
          const p = pose.transform.position;
          const r = Math.max(0.004, pose.radius ?? 0.006);
          this._m.makeScale(r, r, r).setPosition(p.x, p.y, p.z);
          this.mesh.setMatrixAt(base + j, this._m);
          if (key) lm[key] = [p.x, p.y, p.z];
        } else {
          this.mesh.setMatrixAt(base + j, ZERO);
          if (key) complete = false;
        }
      }
      seen[h] = true;
      result[h] = complete ? lm : null;
    }

    for (const h of HANDS) {
      if (!seen[h]) this._hideHand(h);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.visible = true;
    return result;
  }

  /** Aktif pinch'in parmak uçlarını sarıya boyar. */
  highlight(gestureResult) {
    const want = new Set();
    for (const h of HANDS) {
      const finger = gestureResult?.[h]?.finger;
      if (finger && TIP_FOR_FINGER[finger] !== undefined) {
        const base = HANDS.indexOf(h) * XR_JOINTS.length;
        want.add(base + TIP_FOR_FINGER[finger]);
        want.add(base + THUMB_TIP);
      }
    }
    let changed = false;
    for (const i of this._highlighted) {
      if (!want.has(i)) { this.mesh.setColorAt(i, COLOR_JOINT); changed = true; }
    }
    for (const i of want) {
      if (!this._highlighted.has(i)) { this.mesh.setColorAt(i, COLOR_ACTIVE); changed = true; }
    }
    this._highlighted = want;
    if (changed) this.mesh.instanceColor.needsUpdate = true;
  }

  hide() {
    if (!this.visible) return;
    for (const h of HANDS) this._hideHand(h);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.visible = false;
  }

  _hideHand(h) {
    const base = HANDS.indexOf(h) * XR_JOINTS.length;
    for (let j = 0; j < XR_JOINTS.length; j++) this.mesh.setMatrixAt(base + j, ZERO);
  }
}
