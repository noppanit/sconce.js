// While nothing moves, the picture keeps getting better: each frame is drawn a fraction of a pixel to the side and all of
// them are averaged (progressive supersampling). Thin edges lose their crawl and jaggedness within about half a second.
// Then the scene is not drawn again until something changes, which also keeps a laptop cool.
import * as THREE from 'three';

export const FRAMES = 32;
const REST = 3; // frames without change before it starts, so that a slow drag does not start and stop it

/** Evenly spread shifts inside a pixel, -0.5 to 0.5 (a Halton sequence). */
export function shift(i) {
  const at = (n, base) => { let f = 1, r = 0; for (n++; n > 0; n = Math.floor(n / base)) { f /= base; r += f * (n % base); } return r - .5; };
  return [at(i, 2), at(i, 3)];
}

/** A number that changes when anything drawn does: what is there, where, and how it is painted. */
export function fingerprint(scene, camera, extra = []) {
  let h = 2166136261;
  const bits = new Float32Array(1), whole = new Uint32Array(bits.buffer);
  const add = v => { bits[0] = v; h = Math.imul(h ^ whole[0], 16777619); h ^= h >>> 13; };
  for (const v of extra) add(v);
  for (const v of camera.matrixWorld.elements) add(v); for (const v of camera.projectionMatrix.elements) add(v);
  const visit = o => {
    if (!o.visible) return;
    add(o.id); for (const v of o.matrixWorld.elements) add(v);
    if (o.geometry) add(o.geometry.id + (o.geometry.attributes.position?.version ?? 0) / 64);
    if (o.intensity !== undefined) add(o.intensity);
    for (const m of o.material ? [o.material].flat() : []) {
      // three.js draws see-through, two-sided things in two goes and raises their version each time, though nothing changed.
      add(m.id); if (!(m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass)) add(m.version); add(m.opacity); add(m.visible ? 1 : 0); if (m.color) { add(m.color.r); add(m.color.g); add(m.color.b); }
      if (m.map) { add(m.map.id); add(m.map.version); } for (const u of Object.values(m.uniforms ?? {})) if (typeof u.value === 'number') add(u.value);
    }
    for (const c of o.children) visit(c);
  };
  visit(scene);
  return h >>> 0;
}

export function createStill({ renderer, scene, frames = FRAMES }) {
  const size = new THREE.Vector2(), eye = new THREE.Camera(), corner = new THREE.Vector2();
  let taken = null, sum = null, page = null, count = 0, rest = 0, last = NaN;
  const paint = (material, to) => {
    page.material = material; const old = renderer.getRenderTarget(), auto = renderer.autoClear;
    const { frame, calls, triangles, points, lines } = renderer.info.render; // what is counted stays the room, not this sheet
    renderer.setRenderTarget(to); renderer.autoClear = false; renderer.render(page, eye); renderer.autoClear = auto; renderer.setRenderTarget(old);
    Object.assign(renderer.info.render, { frame, calls, triangles, points, lines });
  };
  const plain = (fragmentShader, uniforms, more = {}) => new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...more,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader });
  // Averaged as light, not as screen values, as a camera would.
  const add = plain('varying vec2 vUv; uniform sampler2D map; uniform float share; void main() { vec3 c = texture2D(map, vUv).rgb; gl_FragColor = vec4(mix(pow((c + .055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(.04045)))), share); }',
    { map: { value: null }, share: { value: 1 } }, { transparent: true });
  // A little noise, under one step of an 8-bit screen, so that smooth walls do not show bands.
  const show = plain('varying vec2 vUv; uniform sampler2D map; void main() { vec3 c = max(texture2D(map, vUv).rgb, 0.); c = mix(1.055 * pow(c, vec3(1. / 2.4)) - .055, c * 12.92, vec3(lessThanEqual(c, vec3(.0031308)))); float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); gl_FragColor = vec4(c + (n - .5) / 255., 1.); }',
    { map: { value: null } });
  function fit() {
    renderer.getDrawingBufferSize(size);
    if (sum?.width === size.x && sum.height === size.y) return;
    taken?.dispose(); sum?.dispose();
    taken = new THREE.FramebufferTexture(size.x, size.y); taken.minFilter = taken.magFilter = THREE.NearestFilter;
    sum = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    page ??= Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), { frustumCulled: false });
    add.uniforms.map.value = taken; show.uniforms.map.value = sum.texture;
  }
  const still = {
    get count() { return count; }, get done() { return count >= frames; },
    dispose() { taken?.dispose(); sum?.dispose(); page?.geometry.dispose(); add.dispose(); show.dispose(); taken = sum = page = null; still.wake(); },
    /** Something changed that cannot be seen from the scene, such as a light. */
    wake() { count = rest = 0; },
    /** Draw this frame. `busy`: something moves by itself. */
    draw(camera, drawRoom, busy = false) {
      renderer.getDrawingBufferSize(size);
      camera.updateMatrixWorld(); if (!busy) scene.updateMatrixWorld(); // at rest nothing is drawn, which would do it
      const now = busy ? NaN : fingerprint(scene, camera, [size.x, size.y]);
      if (now !== last) { last = now; still.wake(); }
      if (busy || rest < REST) { rest++; drawRoom(); return; }
      fit();
      if (count < frames) {
        const e = camera.projectionMatrix.elements, was = [e[8], e[9], e[12], e[13]], [x, y] = shift(count);
        // A perspective picture shifts with depth's column, a flat plan with the last one.
        if (camera.isPerspectiveCamera) { e[8] += 2 * x / size.x; e[9] += 2 * y / size.y; } else { e[12] += 2 * x / size.x; e[13] += 2 * y / size.y; }
        try { drawRoom(); } finally { [e[8], e[9], e[12], e[13]] = was; }
        renderer.copyFramebufferToTexture(taken, corner);
        add.uniforms.share.value = 1 / ++count; paint(add, sum);
      }
      paint(show, null);
    },
  };
  return still;
}
