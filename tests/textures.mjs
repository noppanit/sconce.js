// Which devices get smaller pictures, that a model's pictures really are scaled as it loads, and that a picture sent in
// strips looks exactly as it does sent whole.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { pictureGLB, png } from './pictures.mjs';
import { limitTextures, shrinkImage, textureLimit, uploadGently } from '../src/textures.js';

const phone = { coarsePointer: true, screenWidth: 390, screenHeight: 844 }, desk = { screenWidth: 1440, screenHeight: 900 };
for (const [device, limit, why] of [
  [phone, 2048, 'a phone'], [{ ...phone, screenWidth: 844, screenHeight: 390 }, 2048, 'a phone on its side'], [{ ...phone, deviceMemory: 8 }, 2048, 'phones stop pages well before they run out'],
  [{ ...desk, deviceMemory: 4 }, 2048, 'little memory'], [{ ...desk, deviceMemory: 8 }, Infinity, 'enough memory'], [{ ...desk, maxTextureSize: 16384 }, Infinity, 'Safari does not say how much memory there is'],
  [{ coarsePointer: true, screenWidth: 1024, screenHeight: 1366 }, Infinity, 'a tablet'], [{ screenWidth: 400, screenHeight: 500 }, Infinity, 'a small window with a mouse'], [{ maxTextureSize: 2048 }, 2048, 'an old graphics card'], [undefined, Infinity, 'nothing known'],
]) assert.equal(textureLimit(device), limit, why);
for (const wrong of [0, -1, NaN, undefined]) { assert.throws(() => limitTextures({}, wrong), /limit/); await assert.rejects(shrinkImage({ width: 9, height: 9 }, wrong), /limit/); }
await assert.rejects(uploadGently({}, {}, { rows: 0 }), /rows/);
const untouched = {}; assert.equal(limitTextures(untouched, Infinity), untouched);

const RED = [200, 0, 0], BLUE = [0, 0, 200], large = png(4096, 4096, RED, BLUE);
const files = { 'good.glb': pictureGLB([large, png(3000, 1000, RED, BLUE), png(1596, 855, RED, BLUE)]), 'broken.glb': pictureGLB([Buffer.from('not a picture'), large]) };

await withPage('tests/picture.html', async page => {
  await page.route('**/*.glb', r => r.fulfill({ body: files[r.request().url().split('/').pop()] })); await page.route('**/large.png', r => r.fulfill({ contentType: 'image/png', body: large }));
  await page.waitForFunction(() => window.ready);
  await page.evaluate(async () => {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    window.look = image => { const pen = Object.assign(document.createElement('canvas'), { width: 2, height: 2 }).getContext('2d'); for (const x of [0, 1]) for (const y of [0, 1]) pen.drawImage(image, image.width * (.2 + .6 * x), image.height * (.2 + .6 * y), 1, 1, x, y, 1, 1);
      const d = pen.getImageData(0, 0, 2, 2).data; return d[0] > 180 && d[2] < 20 && d[1] < 20 && d[9] > 180 && d[6] > 180 && d[4] < 20 && d[5] < 20 && d[13] > 180; };
    window.load = async (path, limit, { refuse = false, safari = false } = {}) => {
      const real = window.createImageBitmap; let busy = 0, most = 0, closed = 0;
      // Pictures at full size at the same time: from unpacking until closed.
      window.createImageBitmap = async (source, options) => {
        if (options?.resizeWidth) { if (refuse) throw new TypeError('no resizing here'); return real(source, options); }
        most = Math.max(most, ++busy); const bitmap = await real(source, options), close = bitmap.close.bind(bitmap); bitmap.close = () => { busy--; closed++; close(); }; return bitmap;
      };
      // Safari before 17 gets its pictures as ordinary images.
      if (safari) Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1' });
      try {
        const { scene } = await lib.limitTextures(new GLTFLoader(), limit ?? Infinity).loadAsync(path), maps = []; scene.traverse(o => { if (o.isMesh) maps.push(o.material.map); });
        return { most, closed, sizes: maps.map(m => m && [m.image.width, m.image.height]), right: maps.every(m => m && look(m.image) && m.version > 0), bitmaps: maps.every(m => m?.image instanceof ImageBitmap) };
      } finally { window.createImageBitmap = real; if (safari) delete navigator.userAgent; }
    };
    // Draw a detailed picture, close up and far away.
    const draw = (renderer, map, size) => { const gl = renderer.getContext(), scene = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2); eye.position.z = 1; scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map })));
      return [1, 9].flatMap(zoom => { eye.zoom = zoom; eye.updateProjectionMatrix(); renderer.render(scene, eye); const d = new Uint8Array(size * size * 4); gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, d); return [...d]; }); };
    const detailed = (width, height) => { const canvas = Object.assign(document.createElement('canvas'), { width, height }), pen = canvas.getContext('2d'); for (let y = 0; y < height; y += 9) for (let x = 0; x < width; x += 37) { pen.fillStyle = `rgb(${x * 7 % 256},${y * 13 % 256},${(x + y) % 256})`; pen.fillRect(x, y, 37, 9); } return canvas; };
    const picture = async canvas => { const map = new THREE.Texture(await createImageBitmap(canvas, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })); map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.needsUpdate = true; return map; };
    const off = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
    window.strips = async (width, height) => {
      const size = 128, renderer = new THREE.WebGLRenderer(), gl = renderer.getContext(), canvas = detailed(width, height); renderer.setSize(size, size);
      const send = gl.texSubImage2D.bind(gl); let sent = 0, frames = 0; gl.texSubImage2D = (...a) => { sent++; send(...a); };
      const ordinary = () => { const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; return draw(renderer, map, size); }; // turned upside down by the renderer
      const before = ordinary(), a = await picture(canvas); renderer.initTexture(a); const whole = draw(renderer, a, size);
      const b = await picture(canvas); sent = 0; await lib.uploadGently(renderer, b, { budget: -1, frame: async () => { frames++; } }); const parts = sent, inStrips = draw(renderer, b, size), resent = sent - parts, after = ordinary();
      renderer.dispose(); return { parts, frames, resent, colours: new Set(whole).size, worst: off(whole, inStrips), later: off(before, after) };
    };
    // Asked for together, pictures take turns: no frame does the work of several, and one that fails does not stop the rest.
    window.together = async () => {
      const renderer = new THREE.WebGLRenderer(), gl = renderer.getContext(), send = gl.texSubImage2D.bind(gl); let sent = 0, most = 0; gl.texSubImage2D = (...a) => { sent++; send(...a); };
      const frame = async () => { most = Math.max(most, sent); sent = 0; await new Promise(r => setTimeout(r)); }, bad = async () => { throw new Error('no frame'); };
      const maps = await Promise.all([0, 1, 2, 3].map(() => picture(detailed(600, 600)))), done = [];
      const all = await Promise.allSettled(maps.map((m, i) => lib.uploadGently(renderer, m, { budget: -1, frame: i === 1 ? bad : frame }).then(() => done.push(i)))); most = Math.max(most, sent);
      const [first, dropped] = await Promise.all([picture(detailed(600, 600)), picture(detailed(600, 600))]), held = renderer.info.memory.textures, both = [first, dropped].map(m => lib.uploadGently(renderer, m, { budget: -1, frame })); dropped.dispose(); await Promise.all(both); const kept = renderer.info.memory.textures - held;
      const flat = new THREE.CanvasTexture(detailed(64, 64)), before = renderer.info.memory.textures; await lib.uploadGently(renderer, flat, { budget: -1, frame: async () => flat.dispose() }); const small = renderer.info.memory.textures - before;
      renderer.dispose(); return { small, kept, most, done, how: all.map(r => r.status) };
    };
    // Kinds of texture that cannot go in strips have to look as usual, and one that is let go half way must do no harm.
    window.others = async () => {
      const size = 64, renderer = new THREE.WebGLRenderer(), canvas = detailed(300, 300), out = {}; renderer.setSize(size, size); let errors = 0;
      for (const [name, change] of Object.entries({ half: m => { m.type = THREE.HalfFloatType; }, red: m => { m.format = THREE.RedFormat; m.colorSpace = THREE.NoColorSpace; }, canvas: m => { m.image = canvas; } })) {
        const a = await picture(canvas), b = await picture(canvas); change(a); change(b); await lib.uploadGently(renderer, b); out[name] = off(draw(renderer, a, size), draw(renderer, b, size)); }
      const gone = await picture(canvas); let n = 0; await lib.uploadGently(renderer, gone, { budget: -1, frame: async () => { if (++n === 2) gone.dispose(); } }); out.frames = n;
      const again = await picture(canvas); out.reused = off(draw(renderer, again, size), draw(renderer, gone, size));
      for (let e; (e = renderer.getContext().getError()) && errors < 9;) errors++; out.errors = errors; renderer.dispose(); return out;
    };
    // three.js can keep loaded pictures for the next time, and must not be handed back a closed one.
    window.kept = async () => { THREE.Cache.enabled = true; try { const doc = { asset: { version: '2.0' }, materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }], textures: [{ source: 0 }], images: [{ uri: 'large.png' }] }; const sizes = [];
      for (const limit of [512, 256]) { const { parser } = await lib.limitTextures(new GLTFLoader(), limit).parseAsync(JSON.stringify(doc), new URL('.', location).href); const { map } = await parser.getDependency('material', 0); sizes.push(map && [map.image.width, look(map.image)]); } return sizes; } finally { THREE.Cache.enabled = false; THREE.Cache.clear(); } };
  });
  const load = (...args) => page.evaluate(a => window.load(...a), args), half = [[2048, 2048], [2048, 683], [1596, 855]];
  const whole = await load('good.glb', null); assert.deepEqual(whole.sizes, [[4096, 4096], [3000, 1000], [1596, 855]]); assert.ok(whole.right);
  const small = await load('good.glb', 2048); assert.deepEqual(small.sizes, half); assert.ok(small.right, 'the same picture, the same way round');
  assert.equal(small.closed, 2, 'the full-size pictures are let go'); assert.ok(small.most <= 2, 'unpacked in turn, not all at once');
  const refused = await load('good.glb', 2048, { refuse: true }); assert.deepEqual(refused.sizes, half, 'works where the browser cannot resize'); assert.ok(refused.right);
  const safari = await load('good.glb', 2048, { safari: true }); assert.deepEqual(safari.sizes, half); assert.ok(safari.right);
  // One damaged picture must neither stop the others nor leave the model loading for ever.
  const usual = await load('broken.glb', null).then(r => r.sizes, () => 'failed'), limited = await load('broken.glb', 2048).then(r => r.sizes, () => 'failed');
  assert.deepEqual([usual, limited], usual === 'failed' ? ['failed', 'failed'] : [[usual[0], [4096, 4096]], [usual[0], [2048, 2048]]]);
  assert.deepEqual(await page.evaluate(() => window.kept()), [[512, true], [256, true]], 'pictures that three.js keeps stay usable');
  for (const [width, height, parts] of [[2048, 2048, 16], [1000, 700, 6], [300, 100, 1]]) {
    const got = await page.evaluate(a => window.strips(...a), [width, height]);
    assert.deepEqual([got.parts, got.resent, got.worst, got.later], [parts, 0, 0, 0], `${width} x ${height}: ${JSON.stringify(got)}`); assert.ok(got.frames >= parts - 1 && got.colours > 100);
  }
  assert.deepEqual(await page.evaluate(() => window.together()), { small: 0, kept: 1, most: 1, done: [0, 2, 3], how: ['fulfilled', 'rejected', 'fulfilled', 'fulfilled'] });
  const { frames, ...rest } = await page.evaluate(() => window.others()); assert.deepEqual(rest, { half: 0, red: 0, canvas: 0, reused: 0, errors: 0 }); assert.equal(frames, 2, 'stops when the texture is let go');
});
console.log('Pictures: scaled to the device, and sent in strips without a trace.');
