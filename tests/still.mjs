// The picture at rest: it stops drawing (glass included), notices every change, and ends up right: as bright as the live
// picture and as smooth as one drawn eight times larger.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';

await withPage('tests/picture.html', async (page, errors) => {
  await page.waitForFunction(() => window.ready);
  const got = await page.evaluate(async () => {
    const out = {}, W = 48;
    const make = (options = {}, size = W) => { const r = new THREE.WebGLRenderer({ preserveDrawingBuffer: true, antialias: false, ...options }); r.setSize(size, size); return r; };
    const pixels = r => { const gl = r.getContext(), s = gl.drawingBufferWidth, p = new Uint8Array(s * s * 4); gl.readPixels(0, 0, s, s, gl.RGBA, gl.UNSIGNED_BYTE, p); return p; };
    const eye = new THREE.PerspectiveCamera(50, 1, .1, 10); eye.position.z = 2;
    const room = () => { const s = new THREE.Scene(); s.background = new THREE.Color('#404040'); const bar = new THREE.Mesh(new THREE.PlaneGeometry(.3, 5), new THREE.MeshStandardMaterial({ color: '#fff' })); bar.rotation.z = .3; s.add(bar, new THREE.AmbientLight('#fff', 2)); return { s, bar }; };
    const run = (r, scene, camera = eye) => { const still = lib.createStill({ renderer: r, scene }); let drawn = 0; const step = (n = 1) => { const was = drawn; for (let i = 0; i < n; i++) still.draw(camera, () => { drawn++; r.render(scene, camera); }); return drawn - was; }; return { still, step }; };

    // Sharp and right: against the same view drawn eight times larger and averaged as light.
    { const { s } = room(), small = make(), large = make({}, W * 8), lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
      small.render(s, eye); const once = pixels(small); large.render(s, eye); const big = pixels(large), best = new Float32Array(W * W);
      for (let y = 0; y < W * 8; y++) for (let x = 0; x < W * 8; x++) best[(y >> 3) * W + (x >> 3)] += lin(big[(y * W * 8 + x) * 4]) / 64;
      const { still, step } = run(small, s); step(60); const fine = pixels(small), off = p => { let sum = 0, most = 0; for (let i = 0; i < W * W; i++) { const d = Math.abs(lin(p[i * 4]) - best[i]); sum += d; most = Math.max(most, d); } return [sum / W / W, most]; };
      out.done = still.done; out.once = off(once); out.fine = off(fine); }

    // Glass that you can see from both sides.
    { const { s } = room(), r = make(); s.add(new THREE.Mesh(new THREE.SphereGeometry(.4), new THREE.MeshPhysicalMaterial({ transmission: 1, thickness: .1, side: THREE.DoubleSide })), new THREE.Mesh(new THREE.SphereGeometry(.2), new THREE.MeshStandardMaterial({ transparent: true, opacity: .5, side: THREE.DoubleSide })));
      const { step } = run(r, s); step(60); out.glass = step(30); }

    // Each of these has to be seen by itself.
    { const { s, bar } = room(), r = make(), lamp = new THREE.PointLight('#fff', 1), m = bar.material; s.add(lamp); s.fog = new THREE.Fog('#000', 5, 9); const many = new THREE.InstancedMesh(new THREE.BoxGeometry(.1, .1, .1), new THREE.MeshStandardMaterial(), 2); s.add(many);
      const { step } = run(r, s), map = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
      const changes = { colour: () => m.color.set('#f00'), roughness: () => { m.roughness = .3; }, metalness: () => { m.metalness = .5; }, glow: () => m.emissive.set('#010'), glowStrength: () => { m.emissiveIntensity = 2; }, opacity: () => { m.opacity = .5; }, map: () => { map.needsUpdate = true; m.map = map; m.needsUpdate = true; }, normal: () => m.normalScale.set(2, 2),
        light: () => { lamp.intensity = 3; }, lightColour: () => lamp.color.set('#00f'), moved: () => { bar.position.x = .2; }, hidden: () => { bar.visible = false; }, shown: () => { bar.visible = true; }, shape: () => { bar.geometry.attributes.position.needsUpdate = true; }, copies: () => { many.setMatrixAt(1, new THREE.Matrix4().makeTranslation(.5, 0, 0)); many.instanceMatrix.needsUpdate = true; },
        background: () => s.background.set('#123456'), fog: () => { s.fog.far = 7; }, exposure: () => { r.toneMappingExposure = 2; }, tone: () => { r.toneMapping = THREE.AgXToneMapping; }, clip: () => { r.clippingPlanes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), .5)]; }, clipMoved: () => { r.clippingPlanes[0].constant = .2; }, camera: () => { eye.position.x = .1; } };
      step(60); out.idle = step(20); out.missed = Object.entries(changes).filter(([, change]) => { change(); const drawn = step(60); return drawn < 30; }).map(([name]) => name); eye.position.x = 0; }

    // A see-through canvas stays see-through, and a reversed depth buffer works.
    { const { s } = room(), r = make({ alpha: true }); s.background = null; r.render(s, eye); const a = p => p.reduce((n, v, i) => n + (i % 4 === 3 ? v : 0), 0) / W / W, was = a(pixels(r)); run(r, s).step(60); out.alpha = [was, a(pixels(r))]; }
    { const { s } = room(), r = make({ reversedDepthBuffer: true }); const { still, step } = run(r, s); step(60); out.reversed = still.done && pixels(r)[4 * (W * W / 2 + W / 2)] > 100; }
    // Something that plays is drawn every frame, a new size at once, and the camera is put back even when drawing fails.
    { const { s } = room(), r = make(), { still, step } = run(r, s), straight = eye.projectionMatrix.elements.join(); step(60); let played = 0; for (let i = 0; i < 50; i++) still.draw(eye, () => { played++; r.render(s, eye); }, true);
      out.played = [played, still.count]; step(60); r.setSize(W * 2, W * 2); out.resized = step(); let failed = 0; for (let i = 0; i < 9; i++) try { still.draw(eye, () => { if (still.count) throw new Error('lost'); r.render(s, eye); }); } catch { failed++; }
      out.straight = failed > 0 && eye.projectionMatrix.elements.join() === straight; }
    return out;
  });
  assert.ok(got.done); assert.ok(got.fine[0] < .004 && got.fine[1] < .06, `averaged is off by ${got.fine}`); assert.ok(got.once[1] > .2, 'one frame alone is jagged');
  assert.equal(got.glass, 0, 'glass comes to rest'); assert.equal(got.idle, 0); assert.deepEqual(got.missed, [], 'changes that were not noticed');
  assert.ok(got.alpha[0] < 100 && Math.abs(got.alpha[0] - got.alpha[1]) < 3, `alpha ${got.alpha}`); assert.ok(got.reversed);
  assert.deepEqual(got.played, [50, 0]); assert.equal(got.resized, 1, 'a new size is drawn at once'); assert.ok(got.straight, 'the camera is put back after a failure');
  assert.deepEqual(errors, []); console.log('ok   still');
});
