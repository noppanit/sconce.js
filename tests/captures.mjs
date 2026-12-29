// A capture taken in steps is the same as one taken at once, leaves everything as it was in between, and builds no shader twice.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';

await withPage('tests/picture.html', async (page, errors) => {
  await page.waitForFunction(() => window.ready);
  const got = await page.evaluate(() => {
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene(), gl = renderer.getContext(), at = new THREE.Vector3(.2, 0, .1); let linked = 0;
    const link = gl.linkProgram.bind(gl); gl.linkProgram = p => { linked++; link(p); };
    ['#f00', '#0f0', '#00f', '#ff0', '#0ff', '#f0f'].forEach((color, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color })); m.position.setComponent(i >> 1, i % 2 ? 3 : -3); scene.add(m); });
    // Newer versions of three.js keep the result as a cube, with six sides to read.
    const pixels = target => (target.isWebGLCubeRenderTarget ? [0, 1, 2, 3, 4, 5] : [undefined]).flatMap(side => { const p = new Uint16Array(target.width * target.height * 4); renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, p, side); return [...p]; });
    const whole = lib.captureRoom(renderer, scene, at, { size: 64 }), first = linked;
    // Two at a time, with the page's own target set, and another place in between.
    const own = new THREE.WebGLRenderTarget(8, 8); renderer.setRenderTarget(own); let kept = true, count = 0;
    const a = lib.captureSteps(renderer, scene, at, { size: 64 }), b = lib.captureSteps(renderer, scene, new THREE.Vector3(1, 1, 1), { size: 64, far: 9 }); let step;
    do { step = a.next(); b.next(); count++; kept &&= renderer.getRenderTarget() === own && renderer.xr.enabled === false; } while (!step.done);
    renderer.setRenderTarget(null); const x = pixels(whole), y = pixels(step.value), worst = x.reduce((m, v, i) => Math.max(m, Math.abs(v - y[i])), 0);
    const held = renderer.info.memory.textures, given = lib.captureSteps(renderer, scene, at, { size: 64 }); given.next(); given.next(); given.return(); const again = linked - first, left = renderer.info.memory.textures - held;
    // Opening and closing rooms in one page: glass makes three.js keep a picture for every camera it meets.
    const pane = new THREE.Mesh(new THREE.BoxGeometry(.2, .2, .2), new THREE.MeshPhysicalMaterial({ transmission: 1 })); pane.position.z = -1; scene.add(pane);
    const round = () => { lib.captureRoom(renderer, scene, at, { size: 64 }).dispose(); lib.forgetCaptures(renderer); return renderer.info.memory.textures; }; const once = round(); round(); const rounds = round() - once;
    // Let go while a capture is under way, as when one of two rooms is closed.
    const spare = renderer.info.memory.geometries, late = lib.captureSteps(renderer, scene, at, { size: 64 }); lib.captureRoom(renderer, scene, at, { size: 64 }).dispose(); late.next(); lib.forgetCaptures(renderer); let end; do end = late.next(); while (!end.done); end.value.dispose(); lib.forgetCaptures(renderer); const midway = renderer.info.memory.geometries - spare;
    let error = 0; for (let e; (e = gl.getError());) error = e;
    return { count, kept, worst, bright: new Set(x).size, again, left, rounds, midway, error };
  });
  assert.ok(got.bright > 5); const { bright, ...rest } = got; assert.deepEqual(rest, { count: 7, kept: true, worst: 0, again: 0, left: 0, rounds: 0, midway: 0, error: 0 });
  assert.deepEqual(errors, []); console.log('ok   captures');
});
