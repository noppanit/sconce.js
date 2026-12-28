// The light on screen is the sum of the lights, exactly what three.js itself shows for a light map holding that sum.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';

await withPage('tests/picture.html', async (page, errors) => {
  await page.waitForFunction(() => window.ready);
  const got = await page.evaluate(() => {
    const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true }); renderer.setSize(32, 32); const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10); camera.position.z = 2;
    const read = (scene, x = 16, y = 16) => { renderer.render(scene, camera); const gl = renderer.getContext(), p = new Uint8Array(4); gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); return [...p.slice(0, 3)]; };
    const flat = (r, g, b) => Object.assign(document.createElement('canvas'), { width: 4, height: 4, paint() { const c = this.getContext('2d'); c.fillStyle = `rgb(${r},${g},${b})`; c.fillRect(0, 0, 4, 4); return this; } }).paint();
    const quad = material => { const g = new THREE.PlaneGeometry(2, 2); g.setAttribute('uv1', g.attributes.uv); g.setAttribute('bakedUv', g.attributes.uv); const s = new THREE.Scene(); s.add(new THREE.Mesh(g, material)); return s; };
    const raw = [[200, 150, 90], [120, 180, 220]], scale = [[1.2, .8, .5], [.6, 1, 2]], switches = new lib.Switches(scale.map((s, i) => ({ name: 'ab'[i], scale: s })));
    const uniforms = { bakedLight: { value: lib.stackPictures(raw.map(c => flat(...c))) }, bakedPower: { value: Array.from({ length: 32 }, (_, i) => switches.power[i] ?? new THREE.Vector3()) }, bakedCount: { value: 2 } };
    const make = () => new THREE.MeshStandardMaterial({ color: '#b08060', roughness: 1 }), ours = make(); lib.useBakedLight(ours, uniforms); const scene = quad(ours);
    const theirs = powers => { const m = make(), sum = [0, 1, 2].map(k => powers.reduce((n, p, i) => n + p * (raw[i][k] / 255) ** 4 * scale[i][k] * Math.PI, 0)); m.lightMap = new THREE.DataTexture(new Float32Array([...sum, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType); m.lightMap.channel = 1; m.lightMap.needsUpdate = true; return read(quad(m)); };
    const pairs = [[1, 1], [1, 0], [0, 1], [.3, 1.7], [0, 0]].map(powers => { powers.forEach((p, i) => switches.set('ab'[i], p)); switches.step(0, 0); return [read(scene), theirs(powers)]; });
    // Reflections must not light a surface twice: under an environment, a matt black-body surface stays as it was.
    switches.set('a', 1); switches.set('b', 1); switches.step(0, 0); const env = new THREE.Scene(); env.background = new THREE.Color(1, 1, 1);
    const plain = read(scene), room = lib.captureRoom(renderer, env, new THREE.Vector3()); ours.envMap = room.texture; ours.needsUpdate = true; const lit = read(scene); const usual = make(); usual.envMap = room.texture; const twice = read(quad(usual));
    // Box projection: a mirror on the floor at the left shows the left wall's foot, not what is straight up from the middle.
    const red = new THREE.Mesh(new THREE.PlaneGeometry(.2, .2), new THREE.MeshBasicMaterial({ color: '#f00' })); red.position.set(.5, 0, .99); red.rotation.y = Math.PI; const dark = new THREE.Scene(); dark.add(red);
    const mirror = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0, envMap: lib.captureRoom(renderer, dark, new THREE.Vector3(0, 0, 0)).texture }); lib.useRoomBox(mirror, { boxLow: { value: new THREE.Vector3(-1, -1, -1) }, boxHigh: { value: new THREE.Vector3(1, 1, 1) }, boxFrom: { value: new THREE.Vector3() } });
    // Where a reflection aims: at the wall that the ray meets, and from a surface outside the box about where that surface is.
    const aim = (x, y, z) => { const c = read(quad(new THREE.ShaderMaterial({ uniforms: { at: { value: new THREE.Vector3(x, y, z) } }, vertexShader: 'void main() { gl_Position = vec4( position.xy, 0., 1. ); }',
      fragmentShader: `uniform vec3 at; ${lib.BOX_RAY} void main() { gl_FragColor = vec4( boxRay( at, vec3( 0., 0., 1. ), vec3( -1. ), vec3( 1. ), vec3( 0. ) ) * .5 + .5, 1. ); }` }))); return c.slice(0, 3).map(v => v / 127.5 - 1); };
    const glass = quad(mirror); return { inside: aim(.5, 0, 0), outside: aim(1.2, 0, 0), pairs, plain, lit, twice, under: read(glass, 24, 16), beside: read(glass, 6, 16) };
  });
  for (const [ours, theirs] of got.pairs) ours.forEach((v, k) => assert.ok(Math.abs(v - theirs[k]) <= 1, `${ours} and ${theirs}`));
  assert.ok(got.pairs[0][0][0] > 60); assert.deepEqual(got.pairs[4][0], [0, 0, 0]);
  got.lit.forEach((v, k) => assert.ok(v - got.plain[k] < 40, `only a faint sheen: ${got.plain}, then ${got.lit}`)); assert.ok(got.twice[0] > 120, 'three.js alone would light it again');
  assert.ok(got.under[0] > 150 && got.beside[0] < 30, `the reflection sits opposite the thing: ${got.under} and ${got.beside}`);
  for (const [name, want] of [['inside', [.447, 0, .894]], ['outside', [.999, 0, .042]]]) got[name].forEach((v, k) => assert.ok(Math.abs(v - want[k]) < .02, `${name}: ${got[name]}`));
  assert.deepEqual(errors, []); console.log('ok   picture');
});
