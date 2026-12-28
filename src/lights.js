// Light adds up. Each light is baked alone, and the shader sums those that are on, before the surface's own colour and the
// tone mapping. So any mix of lights, at any strength and colour, is as right as a bake of that mix.
import * as THREE from 'three';

export const MOST = 32; // lights in one room

/** Replace `from` in a three.js shader, and say so plainly if a new three.js no longer has it. */
export function swap(code, from, to) {
  if (!code.includes(from)) throw new Error(`sconce.js does not know this version of three.js (${THREE.REVISION}): no "${from.slice(0, 60)}"`);
  return code.replace(from, () => to);
}

/**
 * Light a material by the baked lights in `uniforms` instead of the scene's.
 * It stays an ordinary MeshStandardMaterial: its own colour, roughness, metalness and normal map keep working.
 */
export function useBakedLight(material, uniforms) {
  if (!material.isMeshStandardMaterial) throw new Error(`"${material.name}" has to be a MeshStandardMaterial or MeshPhysicalMaterial`);
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = swap(shader.vertexShader, 'void main() {', 'attribute vec2 bakedUv; varying vec2 vBakedUv;\nvoid main() {\nvBakedUv = bakedUv;');
    // The bake already has the light that the room sends to matt surfaces, so the environment only adds reflections.
    shader.fragmentShader = swap(swap(shader.fragmentShader, 'void main() {', `
varying vec2 vBakedUv;
uniform mediump sampler2DArray bakedLight; uniform vec3 bakedPower[${MOST}]; uniform int bakedCount;
vec3 bakedIrradiance() {
  vec3 sum = vec3(0.);
  for (int i = 0; i < bakedCount; i++) {
    if (bakedPower[i] == vec3(0.)) continue;
    vec3 stored = textureLod(bakedLight, vec3(vBakedUv, float(i)), 0.).rgb; // a fourth root, which keeps dim light smooth
    stored *= stored; sum += stored * stored * bakedPower[i];
  }
  return sum * PI;
}
void main() {`), '#include <lights_fragment_maps>', '#define getIBLIrradiance( n ) vec3( 0. )\n#include <lights_fragment_maps>\n#undef getIBLIrradiance\nirradiance += bakedIrradiance();');
  };
  material.customProgramCacheKey = () => key + '|baked';
  material.needsUpdate = true;
}

/** The lights of one room: how strong each is now, and how strong it should become. */
export class Switches {
  #lights = new Map();
  constructor(notes) {
    if (notes.length > MOST) throw new Error(`${notes.length} lights, and at most ${MOST} fit in one room`);
    this.power = notes.map(() => new THREE.Vector3());
    for (const [i, { name, scale }] of notes.entries()) this.#lights.set(name, { i, scale: new THREE.Vector3(...scale), power: 1, on: true, color: new THREE.Color(1, 1, 1), now: new THREE.Vector3(1, 1, 1) });
    this.step(0, 0);
  }
  get names() { return [...this.#lights.keys()]; }
  #find(name) {
    const light = this.#lights.get(name);
    if (!light) throw new Error(`No light "${name}". This room has: ${this.names.join(', ')}`);
    return light;
  }
  get(name) { const { on, power, color } = this.#find(name); return { on, power, color: '#' + color.getHexString() }; }
  set(name, change) {
    const light = this.#find(name);
    const { on, power, color } = typeof change === 'object' && change ? change : typeof change === 'boolean' ? { on: change } : { on: change > 0, power: change };
    if (power !== undefined) { if (!Number.isFinite(power) || power < 0) throw new Error(`The power of "${name}" has to be 0 or more, not ${power}`); light.power = power; }
    if (on !== undefined) light.on = Boolean(on);
    if (Array.isArray(color)) { // as linear light, which may go beyond 1
      if (color.length !== 3 || !color.every(v => Number.isFinite(v) && v >= 0)) throw new Error(`The colour of "${name}" has to be three numbers of 0 or more, not ${color}`);
      light.color.setRGB(...color);
    } else if (color !== undefined) light.color.set(color);
  }
  /** Colour and strength now, 1 being as baked. */
  now(name) { return this.#find(name).now; }
  /** Ease towards what was asked for, in about `fade` seconds. Returns true while something still changes. */
  step(seconds, fade) {
    const share = fade > 0 ? 1 - Math.exp(-4 * seconds / fade) : 1; let moving = false;
    for (const light of this.#lights.values()) {
      const p = light.on ? light.power : 0, want = new THREE.Vector3(light.color.r, light.color.g, light.color.b).multiplyScalar(p);
      if (light.now.distanceToSquared(want) > 1e-6 * Math.max(1, want.lengthSq())) { light.now.lerp(want, share); moving = true; }
      if (light.now.distanceToSquared(want) <= 1e-6 * Math.max(1, want.lengthSq())) light.now.copy(want);
      this.power[light.i].copy(light.now).multiply(light.scale);
    }
    return moving;
  }
}

/** Put same-sized pictures into one texture, so that the number of lights never runs into the limit on textures. */
export function stackPictures(images) {
  const { width, height } = images[0], data = new Uint8Array(width * height * 4 * images.length);
  const pen = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
  images.forEach((image, i) => {
    if (image.width !== width || image.height !== height) throw new Error('The light pictures of one room have to be the same size');
    pen.drawImage(image, 0, 0); data.set(pen.getImageData(0, 0, width, height).data, i * width * height * 4);
  });
  const texture = new THREE.DataArrayTexture(data, width, height, images.length);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
}
