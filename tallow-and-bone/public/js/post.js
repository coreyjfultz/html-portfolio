// The camera's finish: light that blooms, a shallow tilt-shift blur that makes the board feel small
// enough to touch, a warm grade and a vignette.
import * as THREE from '../vendor/three.module.min.js';

const VS = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const mat = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
const ACES = `vec3 aces(vec3 v){ mat3 A = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777), B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602); v = A * v; v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); return clamp(B * v, 0.0, 1.0); }`;
const T = (v = null) => ({ value: v });

export class Post {
  constructor(gl) {
    this.gl = gl;
    this.tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)).setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)));
    this.tri.frustumCulled = false;
    this.cam = new THREE.Camera();
    this.down = mat(`varying vec2 u; uniform sampler2D t; uniform vec2 px; uniform float cut; void main(){ vec3 c = texture2D(t, u).rgb * 4.0; for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0); c += texture2D(t, u + o * px).rgb; } c /= 8.0; c = min(c, vec3(24.0)); if (cut > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= max(0.0, l - cut) / max(l, 1e-4); } gl_FragColor = vec4(c, 1.0); }`, { t: T(), px: T(new THREE.Vector2()), cut: T(0) });
    this.up = mat(`varying vec2 u; uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec3 c = vec3(0.0); for (int i = -1; i < 2; i++) for (int j = -1; j < 2; j++) c += texture2D(t, u + vec2(float(i), float(j)) * px).rgb * (i == 0 ? 2.0 : 1.0) * (j == 0 ? 2.0 : 1.0); gl_FragColor = vec4(c / 16.0 * k, 1.0); }`, { t: T(), px: T(new THREE.Vector2()), k: T(1) });
    this.up.blending = THREE.CustomBlending; this.up.blendSrc = this.up.blendDst = THREE.OneFactor; this.up.transparent = true;
    this.out = mat(`varying vec2 u; uniform sampler2D t; uniform sampler2D b; uniform sampler2D s; uniform float bloom; uniform float shift; uniform float expo; uniform vec2 c0; uniform float asp; uniform float enc;
      ${ACES}
      void main(){ vec3 c = texture2D(t, u).rgb; float d = abs(u.y - c0.y); c = mix(c, texture2D(s, u).rgb, shift * smoothstep(0.2, 0.52, d)); c += texture2D(b, u).rgb * bloom;
        c = aces(c * expo / 0.6); float l = dot(c, vec3(0.299, 0.587, 0.114)); c = mix(vec3(l), c, 1.1); c = mix(c * vec3(0.93, 0.97, 1.08), c * vec3(1.04, 1.0, 0.95), smoothstep(0.02, 0.45, l));
        vec2 v = (u - c0) * vec2(min(asp, 1.5), 1.0); c *= 1.0 - 0.62 * smoothstep(0.34, 1.0, length(v)); if (enc > 0.0) { gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0); return; } gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`, { t: T(), b: T(), s: T(), bloom: T(0.55), shift: T(0.75), expo: T(1), c0: T(new THREE.Vector2(0.5, 0.5)), asp: T(1), enc: T(0) });
  }
  size(w, h, samples) {
    if (this.w === w && this.h === h && this.samples === samples) return;
    this.w = w; this.h = h; this.samples = samples;
    this.main?.dispose(); this.mips?.forEach((m) => m.dispose()); this.blur?.dispose();
    const o = { type: THREE.HalfFloatType, depthBuffer: false };
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples });
    this.blur = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), o);
    this.mips = Array.from({ length: 5 }, (_, i) => new THREE.WebGLRenderTarget(Math.max(2, w >> (i + 2)), Math.max(2, h >> (i + 2)), o));
  }
  #pass(m, to) { this.tri.material = m; this.gl.setRenderTarget(to); this.gl.render(this.tri, this.cam); }
  render(scene, cam) {
    const { gl, down, up, out, mips } = this;
    gl.setRenderTarget(this.main); gl.clear(); gl.render(scene, cam);
    const step = (from, to, cut) => { down.uniforms.t.value = from.texture; down.uniforms.px.value.set(1 / from.width, 1 / from.height); down.uniforms.cut.value = cut; this.#pass(down, to); };
    step(this.main, this.blur, 0);
    step(this.blur, mips[0], 1.0);
    for (let i = 1; i < mips.length; i++) step(mips[i - 1], mips[i], 0);
    for (let i = mips.length - 1; i > 0; i--) { up.uniforms.t.value = mips[i].texture; up.uniforms.px.value.set(1 / mips[i].width, 1 / mips[i].height); up.uniforms.k.value = 0.85; this.#pass(up, mips[i - 1]); }
    const u = out.uniforms; u.t.value = this.main.texture; u.b.value = mips[0].texture; u.s.value = this.blur.texture; u.asp.value = this.w / this.h;
    this.#pass(out, null);
  }
  // Things that lie over the finished picture (the dice), with edges as smooth as the board's.
  over(scene, cam) {
    const { gl } = this, w = Math.min(this.w, 2048), h = Math.round((w * this.h) / this.w);
    if (this.top?.width !== w || this.top.height !== h) { this.top?.dispose(); this.top = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }); }
    this.lay ||= Object.assign(mat(`varying vec2 u; uniform sampler2D t; ${ACES}
      void main(){ vec4 c = texture2D(t, u); if (c.a < 0.002) discard; gl_FragColor = vec4(aces(c.rgb / c.a * 1.5), 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * c.a, c.a); }`, { t: T() }), { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const a = gl.getClearAlpha(), auto = gl.autoClear;
    gl.setClearAlpha(0); gl.setRenderTarget(this.top); gl.clear(); gl.render(scene, cam); gl.setClearAlpha(a);
    this.lay.uniforms.t.value = this.top.texture;
    gl.autoClear = false; this.#pass(this.lay, null); gl.autoClear = auto;
  }
  // One small picture of another scene, returned as pixels, bottom row first.
  snap(scene, cam, n) {
    const { gl, out } = this, u = out.uniforms, was = [u.bloom.value, u.shift.value, u.c0.value.clone()];
    this.pic ||= [new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, samples: 4 }), new THREE.WebGLRenderTarget(n, n, { depthBuffer: false })];
    gl.setRenderTarget(this.pic[0]); gl.clear(); gl.render(scene, cam);
    u.t.value = u.b.value = u.s.value = this.pic[0].texture; u.asp.value = 1; u.bloom.value = u.shift.value = 0; u.enc.value = 1; u.c0.value.set(0.5, 0.5);
    this.#pass(out, this.pic[1]);
    const px = new Uint8Array(n * n * 4);
    gl.readRenderTargetPixels(this.pic[1], 0, 0, n, n, px);
    [u.bloom.value, u.shift.value] = was; u.c0.value.copy(was[2]); u.enc.value = 0;
    gl.setRenderTarget(null);
    return px;
  }
}
