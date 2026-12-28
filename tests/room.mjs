// The demo page with its real room: switching, resting, sharpening, adding furniture, errors and cleaning up.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';

await withPage('demo/', async (page, errors) => {
  await page.waitForFunction(() => window.room, {}, { timeout: 60000 });
  assert.deepEqual(await page.evaluate(() => room.lights), ['lamp', 'neon', 'pendant', 'sky', 'sun']);
  const got = await page.evaluate(async () => {
    renderer.setAnimationLoop(null); renderer.setPixelRatio(.5); look.enableDamping = false; matchMedia = undefined;
    let drawn = 0; const frame = () => room.render(camera, { draw: () => { drawn++; renderer.render(scene, camera); } }), pause = () => new Promise(r => setTimeout(r, 4)), run = async n => { for (let i = 0; i < n; i++) { frame(); await pause(); } };
    const mean = () => { frame(); const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, p = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); const sum = [0, 0, 0]; for (let i = 0; i < p.length; i++) if (i % 4 < 3) sum[i % 4] += p[i]; return sum.map(v => v / w / h); };
    const settle = async () => { for (let i = 0; i < 400; i++) { const was = drawn; frame(); await pause(); if (drawn === was) return true; } return false; };
    const out = { rests: await settle(), day: mean() };
    const only = (...on) => { for (const n of room.lights) room.set(n, on.includes(n)); };
    only(); out.offRests = await settle(); out.dark = mean(); only('neon'); await settle(); out.neon = mean(); only('lamp'); await settle(); out.lamp = mean();
    drawn = 0; room.toggle('lamp'); await run(3); out.woke = drawn;
    // Switching over and over must not pile up old reflections, nor what three.js keeps for glass.
    const pane = new THREE.Mesh(new THREE.BoxGeometry(.4, .4, .02), new THREE.MeshPhysicalMaterial({ transmission: 1, roughness: 0 })); pane.position.set(.5, 1.3, 0); scene.add(pane); room.include(pane); await settle(); room.toggle('neon'); await settle(); const held = renderer.info.memory.textures; for (let i = 0; i < 3; i++) { room.toggle('neon'); await settle(); } out.piled = renderer.info.memory.textures - held;
    only(...room.lights); await settle(); const ball = new THREE.Mesh(new THREE.SphereGeometry(.3), new THREE.MeshStandardMaterial({ color: '#fff' })); ball.position.set(0, 1.2, 0); scene.add(ball); room.include(ball); await settle(); out.lit = Boolean(ball.material.envMap);
    // The computer takes the graphics card away and gives it back.
    const before = mean(), card = renderer.getContext().getExtension('WEBGL_lose_context'); card.loseContext(); await new Promise(r => setTimeout(r, 100)); card.restoreContext(); await new Promise(r => setTimeout(r, 300)); out.backRests = await settle(); out.back = [before, mean()];
    const { geometries } = renderer.info.memory; room.dispose(); room.render(camera); out.freed = [geometries, renderer.info.memory.geometries, renderer.info.memory.textures]; out.let = ball.material.envMap;
    // Opening and closing the room again leaves nothing more behind than the first time.
    scene.remove(ball, pane); const lib = await import('bake-and-switch'), left = []; for (let i = 0; i < 2; i++) { const again = await lib.loadRoom('room', { renderer, scene }); for (let k = 0; k < 6; k++) { again.render(camera); await pause(); } again.dispose(); left.push(renderer.info.memory.textures); } out.left = left;
    out.missing = await import('bake-and-switch').then(m => m.loadRoom('nowhere', { renderer, scene })).catch(e => e.message); return out;
  });
  assert.ok(got.rests && got.offRests, 'stops drawing at rest'); assert.ok(got.woke >= 2, 'wakes for a switch'); assert.ok(got.lit); assert.equal(got.piled, 0, 'old reflections are freed'); assert.ok(got.backRests); got.back[0].forEach((v, k) => assert.ok(Math.abs(v - got.back[1][k]) < 1.5, `after losing the graphics card: ${got.back}`)); assert.equal(got.let, null);
  assert.ok(Math.max(...got.dark) < 2, `all off is dark: ${got.dark}`); assert.ok(got.day[1] > 90, `${got.day}`); assert.ok(got.neon[0] > 2 * got.neon[1], `neon is pink: ${got.neon}`); assert.ok(got.lamp[0] > got.lamp[2], `lamp is warm: ${got.lamp}`);
  assert.ok(got.freed[1] < 5, `${got.freed}`); assert.equal(got.left[1], got.left[0], 'pictures left in graphics memory'); assert.match(got.missing, /room\.json could not be loaded \(404\)/);
  assert.deepEqual(errors.filter(e => !/404/.test(e)), []); console.log('ok   room');
});
