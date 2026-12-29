import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { stackPictures, Switches, useBakedLight } from './lights.js';
import { BOX_RAY, captureRoom, captureSteps, forgetCaptures, useRoomBox } from './reflections.js';
import { createStill } from './still.js';
import { deviceTextureLimit, limitTextures, shrinkImage, textureLimit, uploadGently } from './textures.js';

export { BOX_RAY, captureRoom, captureSteps, createStill, deviceTextureLimit, forgetCaptures, limitTextures, shrinkImage, stackPictures, Switches, textureLimit, uploadGently, useBakedLight, useRoomBox };

const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

/**
 * Load a folder made by blender/bake.py and add the room to `scene`. Then call `room.render(camera)` for every frame.
 */
export async function loadRoom(folder, { renderer, scene, loader = new GLTFLoader(), fade = .6, reflections = true, sharpen = true, film = true } = {}) {
  if (!renderer || !scene) throw new Error('loadRoom needs { renderer, scene }');
  const base = folder.replace(/\/?$/, '/');
  const answer = await fetch(base + 'room.json'); if (!answer.ok) throw new Error(`${base}room.json could not be loaded (${answer.status}). Did blender/bake.py write to this folder?`);
  const notes = await answer.json(); if (notes.format !== 1) throw new Error(`${base}room.json has format ${notes.format}; this version of sconce.js reads format 1`);
  const bitmaps = new THREE.ImageBitmapLoader().setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const [{ scene: model }, ...images] = await Promise.all([loader.loadAsync(base + notes.model), ...notes.lights.map(l => bitmaps.loadAsync(base + l.file))]);
  const switches = new Switches(notes.lights), light = { bakedLight: { value: stackPictures(images) }, bakedPower: { value: null }, bakedCount: { value: notes.lights.length } };
  for (const image of images) image.close?.();
  // The shader reads a list of fixed length.
  light.bakedPower.value = Array.from({ length: 32 }, (_, i) => switches.power[i] ?? new THREE.Vector3());

  const box = { boxLow: { value: new THREE.Vector3(...notes.box[0]) }, boxHigh: { value: new THREE.Vector3(...notes.box[1]) }, boxFrom: { value: new THREE.Vector3() } };
  box.boxFrom.value.lerpVectors(box.boxLow.value, box.boxHigh.value, .5);
  const reflecting = new Map(), glowing = [], sky = notes.sky && { name: notes.sky.light, color: new THREE.Color(...notes.sky.color) };
  /** Let something that is not in the bake, such as a chair you add, reflect the room and be lit by it. */
  const include = object => object.traverse(o => {
    if (!o.isMesh) return;
    for (const material of [o.material].flat()) if (material.isMeshStandardMaterial && !reflecting.has(material)) {
      reflecting.set(material, material.envMap); useRoomBox(material, box); if (taken) { material.envMap = taken.texture; material.needsUpdate = true; }
    }
  });
  let taken = null, stale = reflections, last, wasMoving = false, closed = false;
  const baked = new Set();
  model.traverse(o => {
    if (!o.isMesh) return;
    const uv = o.geometry.getAttribute('uv1');
    for (const material of [o.material].flat()) {
      if (uv && material.isMeshStandardMaterial && !material.transparent && !baked.has(material)) { baked.add(material); useBakedLight(material, light); }
      const source = notes.glow[material.name];
      if (source && !glowing.some(g => g.material === material)) glowing.push({ material, source, color: material.emissive.clone() });
    }
    if (uv) o.geometry.setAttribute('bakedUv', uv);
  });
  if (reflections) include(model);
  scene.add(model);
  if (film) { renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 2 ** notes.exposure; }

  // three.js leaves a plain colour out of the tone mapping, but not a picture, here of one pixel.
  const backdrop = sky && !scene.background ? new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType) : null;
  if (backdrop) scene.background = backdrop;
  const show = () => {
    for (const { material, source, color } of glowing) { const { x, y, z } = switches.now(source); material.emissive.setRGB(color.r * x, color.g * y, color.b * z); }
    if (backdrop) { const { x, y, z } = switches.now(sky.name); backdrop.image.data.set([sky.color.r * x, sky.color.g * y, sky.color.b * z, 1]); backdrop.needsUpdate = true; }
  };
  show();
  const lost = () => { taken?.dispose(); taken = null; stale = reflections; picture?.wake(); };
  renderer.domElement.addEventListener('webglcontextrestored', lost);
  const picture = sharpen ? createStill({ renderer, scene }) : null;
  const reflect = () => {
    if (!reflecting.size) return;
    // Twice, so that metal, which is nothing but reflection, does not show up black in the other surfaces.
    for (let pass = taken ? 1 : 0; pass < 2; pass++) {
      const next = captureRoom(renderer, scene, box.boxFrom.value);
      for (const material of reflecting.keys()) { if (!material.envMap) material.needsUpdate = true; material.envMap = next.texture; }
      taken?.dispose(); taken = next;
    }
  };

  const room = {
    model,
    /** The names of the lights, as in Blender. */
    lights: switches.names,
    get: name => switches.get(name),
    /** room.set('lamp', false), room.set('lamp', .3) or room.set('lamp', { on, power, color }) */
    set(name, change) { switches.set(name, change); wasMoving = true; return room; },
    toggle(name) { return room.set(name, !switches.get(name).on); },
    include(object) { if (reflections) { include(object); stale = true; } return room; },
    /** Something in the room moved: take new reflections before the next frame. */
    refresh() { stale = reflections; picture?.wake(); return room; },
    /** Draw one frame. `draw` replaces renderer.render, for your own effects. `busy`: something moves that three.js cannot tell. */
    render(camera, { draw = () => renderer.render(scene, camera), busy = false } = {}) {
      if (closed) return;
      const now = performance.now(), seconds = Math.min((now - (last ?? now)) / 1000, .1); last = now;
      const moving = wasMoving && switches.step(seconds, still?.matches ? 0 : fade);
      if (moving || wasMoving) { show(); picture?.wake(); if (!moving) stale = reflections; }
      wasMoving = moving;
      if (stale) { stale = false; reflect(); picture?.wake(); }
      if (picture) picture.draw(camera, draw, busy || moving); else draw();
    },
    dispose() {
      closed = true; renderer.domElement.removeEventListener('webglcontextrestored', lost); scene.remove(model); for (const [material, own] of reflecting) { material.envMap = own; material.needsUpdate = true; } if (backdrop) { if (scene.background === backdrop) scene.background = null; backdrop.dispose(); } taken?.dispose(); picture?.dispose(); forgetCaptures(renderer); light.bakedLight.value.dispose();
      model.traverse(o => { if (o.isMesh) { o.geometry.dispose(); for (const m of [o.material].flat()) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); } } });
    },
  };
  return room;
}
