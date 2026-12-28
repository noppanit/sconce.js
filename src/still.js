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
  // Numbers, switches, colours, small vectors and textures. Anything else is left out.
  const value = v => {
    if (typeof v === 'number') add(v); else if (typeof v === 'boolean') add(v ? 1 : 2); else if (!v) add(0);
    else if (v.isColor) { add(v.r); add(v.g); add(v.b); } else if (v.isTexture) { add(v.id); add(v.version); }
    else if (v.isVector2 || v.isVector3 || v.isVector4 || v.isEuler) { add(v.x); add(v.y); add(v.z ?? 0); add(v.w ?? 0); }
  };
  const planes = list => { for (const p of list ?? []) { value(p.normal); add(p.constant); } };
  const buffer = b => { if (b) add((b.isInterleavedBufferAttribute ? b.data.version : b.version) + b.count / 1024); };
  for (const v of extra) value(v);
  for (const v of camera.matrixWorld.elements) add(v); for (const v of camera.projectionMatrix.elements) add(v);
  for (const v of [scene.background, scene.backgroundIntensity, scene.backgroundBlurriness, scene.backgroundRotation, scene.environment, scene.environmentIntensity, scene.environmentRotation]) value(v);
  if (scene.fog) for (const v of Object.values(scene.fog)) value(v);
  const visit = o => {
    if (!o.visible) return;
    add(o.id); add(o.layers.mask); for (const v of o.matrixWorld.elements) add(v);
    if (o.geometry) { add(o.geometry.id); buffer(o.geometry.index); for (const a of Object.values(o.geometry.attributes)) buffer(a); add(o.geometry.drawRange.start); add(Math.min(o.geometry.drawRange.count, 1e9)); }
    buffer(o.instanceMatrix); buffer(o.instanceColor); if (o.isInstancedMesh) add(o.count);
    if (o.morphTargetInfluences) for (const v of o.morphTargetInfluences) add(v);
    if (o.isLight) for (const v of Object.values(o)) value(v);
    for (const m of o.material ? [o.material].flat() : []) {
      // three.js draws two-sided glass in two goes and raises its version each time, though nothing changed.
      const twice = m.side === THREE.DoubleSide && (m.transparent || m.transmission > 0);
      for (const [name, v] of Object.entries(m)) if (name !== 'version' || !twice) value(v);
      planes(m.clippingPlanes); for (const u of Object.values(m.uniforms ?? {})) value(u.value);
    }
    for (const c of o.children) visit(c);
  };
  visit(scene);
  return h >>> 0;
}

export function createStill({ renderer, scene, frames = FRAMES }) {
  const size = new THREE.Vector2(), eye = new THREE.OrthographicCamera(), corner = new THREE.Vector2();
  let taken = null, sum = null, page = null, count = 0, rest = 0, last = NaN;
  const paint = (material, to) => {
    page.material = material; const old = renderer.getRenderTarget(), auto = renderer.autoClear;
    const { frame, calls, triangles, points, lines } = renderer.info.render; // what is counted stays the room, not this sheet
    renderer.setRenderTarget(to); renderer.autoClear = false; renderer.render(page, eye); renderer.autoClear = auto; renderer.setRenderTarget(old);
    Object.assign(renderer.info.render, { frame, calls, triangles, points, lines });
  };
  const plain = (fragmentShader, uniforms, more = {}) => new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...more,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader });
  // Averaged as light, not as screen values, as a camera would. The canvas may be see-through, so its alpha is kept.
  const add = plain('varying vec2 vUv; uniform sampler2D map; void main() { vec4 t = texture2D(map, vUv); vec3 c = t.rgb / max(t.a, 1e-4); gl_FragColor = vec4(mix(pow((c + .055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(.04045)))) * t.a, t.a); }',
    { map: { value: null } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor });
  // A little noise, under one step of an 8-bit screen, so that smooth walls do not show bands.
  const show = plain('varying vec2 vUv; uniform sampler2D map; void main() { vec4 t = max(texture2D(map, vUv), 0.); vec3 c = t.rgb / max(t.a, 1e-4); c = mix(1.055 * pow(c, vec3(1. / 2.4)) - .055, c * 12.92, vec3(lessThanEqual(c, vec3(.0031308)))); float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); gl_FragColor = vec4((c + (n - .5) / 255.) * t.a, t.a); }',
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
    dispose() { renderer.domElement.removeEventListener('webglcontextrestored', still.wake); taken?.dispose(); sum?.dispose(); page?.geometry.dispose(); add.dispose(); show.dispose(); taken = sum = page = null; still.wake(); },
    /** Something changed that cannot be seen from the scene, such as a light. */
    wake() { count = rest = 0; },
    /** Draw this frame. `busy`: something moves by itself. */
    draw(camera, drawRoom, busy = false) {
      renderer.getDrawingBufferSize(size);
      camera.updateMatrixWorld(); if (!busy) scene.updateMatrixWorld(); // at rest nothing is drawn, which would do it
      const now = busy ? NaN : fingerprint(scene, camera, [size.x, size.y, renderer.toneMapping, renderer.toneMappingExposure, ...renderer.clippingPlanes.flatMap(p => [p.normal, p.constant])]);
      if (now !== last) { last = now; still.wake(); }
      if (busy || rest < REST) { rest++; drawRoom(); return; }
      fit();
      if (count < frames) {
        const e = camera.projectionMatrix.elements, was = [e[8], e[9], e[12], e[13]], [x, y] = shift(count);
        // A perspective picture shifts with depth's column, a flat plan with the last one.
        if (camera.isPerspectiveCamera) { e[8] += 2 * x / size.x; e[9] += 2 * y / size.y; } else { e[12] += 2 * x / size.x; e[13] += 2 * y / size.y; }
        try { drawRoom(); } finally { [e[8], e[9], e[12], e[13]] = was; }
        renderer.copyFramebufferToTexture(taken, corner);
        add.blendAlpha = 1 / ++count; paint(add, sum);
      }
      paint(show, null);
    },
  };
  // The computer took the graphics card away for a moment: what was collected is gone.
  renderer.domElement.addEventListener('webglcontextrestored', still.wake);
  return still;
}
