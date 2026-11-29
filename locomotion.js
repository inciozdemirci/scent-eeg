// locomotion.js
// Yürüme ve dönme matematiği. Saf fonksiyonlardır (three.js'e bağımlı değil),
// Node ile test edilebilir. Tüm hızlar saniye başınadır → frame-rate bağımsız.
//
// Koordinatlar three.js dünya koordinatlarıdır (Y yukarı, kullanıcı başlangıçta -Z'ye bakar).
// "rig", kamerayı (ve VR'da XR referans uzayını) taşıyan gruptur. Quest'in gerçek
// baş pozisyonu rig'in İÇİNDE uygulanır; biz yalnızca rig'i hareket ettiririz.

export const LOCOMOTION_DEFAULTS = Object.freeze({
  walkSpeed: 1.4,            // m/sn (gerçek dünya metresi, normal yürüyüş)
  turnSpeed: Math.PI / 3,    // rad/sn (60°/sn, yumuşak sürekli dönüş)
});

/** Bakış yönünün yatay (XZ) bileşenini birim vektör olarak döndürür. Dikey bakış etkisizdir. */
export function horizontalForward(dir) {
  const l = Math.hypot(dir[0], dir[2]);
  if (l < 1e-4) return null; // tam yukarı/aşağı bakılıyorsa yön belirsiz → yürüme
  return [dir[0] / l, dir[2] / l];
}

/**
 * (px, pz) noktasını (cx, cz) merkezi etrafında Y ekseninde döndürür.
 * three.js kuralı: pozitif açı = yukarıdan bakınca saat yönünün tersi = SOLA dönüş.
 */
export function rotateAboutPoint(px, pz, cx, cz, angle) {
  const dx = px - cx;
  const dz = pz - cz;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [cx + dx * c + dz * s, cz - dx * s + dz * c];
}

/**
 * Bir adım hareket hesaplar.
 * @param {{x:number, z:number, yaw:number}} rig  rig'in dünya konumu ve Y rotasyonu
 * @param {{x:number, z:number, dir:number[]}} head  başın dünya konumu ve bakış yönü
 * @param {{forward:boolean, turn:number}} cmd  turn: +1 sağa, -1 sola, 0 yok
 * @param {number} dt saniye
 * @param {{walkSpeed:number, turnSpeed:number}} params
 */
export function stepLocomotion(rig, head, cmd, dt, params = LOCOMOTION_DEFAULTS) {
  const out = { x: rig.x, z: rig.z, yaw: rig.yaw };
  let speed = 0;
  let turnRate = 0;

  if (cmd.forward) {
    const f = horizontalForward(head.dir);
    if (f) {
      const d = params.walkSpeed * dt;
      out.x += f[0] * d;
      out.z += f[1] * d;
      speed = params.walkSpeed;
    }
  }

  if (cmd.turn) {
    // Dönüş, rig'in merkezi etrafında değil KULLANICININ BAŞI etrafında yapılır;
    // böylece oda ölçekli VR'da kullanıcı fiziksel olarak kenarda dursa bile yerinde döner.
    const angle = -cmd.turn * params.turnSpeed * dt;
    const hx = head.x + (out.x - rig.x);
    const hz = head.z + (out.z - rig.z);
    [out.x, out.z] = rotateAboutPoint(out.x, out.z, hx, hz, angle);
    out.yaw += angle;
    turnRate = cmd.turn * params.turnSpeed;
  }

  return { rig: out, speed, turnRate };
}
