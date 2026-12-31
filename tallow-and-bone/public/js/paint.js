// The finish on every cast piece: vertex paint, metal flakes, glowing parts and soft shadow in the
// recesses, all read from the attributes sculpt.js writes.
import * as THREE from '../vendor/three.module.min.js';

export function geometry(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.norm, 4, true));
  g.setAttribute('paint', new THREE.BufferAttribute(m.col, 4, true));
  g.setAttribute('finish', new THREE.BufferAttribute(m.fin, 4, true));
  g.setIndex(new THREE.BufferAttribute(m.idx, 1));
  g.computeBoundingSphere();
  return g;
}
// glow: how strongly painted lights shine. The board blooms them, so it asks for more.
export function paintMat(o = {}, glow = 0.95) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, ...o });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 paint; attribute vec4 finish; varying vec3 vPaint0; varying vec4 vFin0;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint0 = pow(paint.rgb, vec3(2.2)); vFin0 = finish;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPaint0; varying vec4 vFin0; vec3 vPaint; vec4 vFin;')
      // Anti-aliasing can read these a little past the edge of a triangle, so hold them in range.
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nvPaint = clamp(vPaint0, 0.0, 1.0); vFin = clamp(vFin0, 0.0, 1.0);')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vPaint;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = max(0.08, vFin.x);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFin.y;')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vPaint * vFin.z * ${glow.toFixed(2)};`)
      .replace('#include <aomap_fragment>', `float ao = vFin.w; reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao; reflectedLight.directDiffuse *= mix(1.0, ao, 0.45); reflectedLight.directSpecular *= ao;
        float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0); reflectedLight.indirectDiffuse += diffuseColor.rgb * rim * 0.35 * ao;`);
  };
  m.customProgramCacheKey = () => 'paint' + glow;
  return m;
}
// A small lit studio, blurred into an environment map, so metal and varnish have something to reflect.
export function studio(gl) {
  const s = new THREE.Scene(), box = (c, i, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 12), new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: '#3a3038' })));
  s.add(Object.assign(new THREE.Mesh(new THREE.CircleGeometry(20, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#3a2417' })), {}).translateY(-4));
  box('#fff0d8', 7, 9, 6, -7, 9, 5); box('#b9d2ff', 3, 7, 8, 11, 5, -4); box('#ffb36a', 5, 3, 3, 6, 1.5, 9); box('#ffb36a', 5, 3, 3, -10, 1, -6); box('#ffffff', 2, 10, 2, 0, 12, -2);
  const p = new THREE.PMREMGenerator(gl), t = p.fromScene(s, 0.03).texture;
  p.dispose();
  return t;
}
