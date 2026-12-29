// What surfaces reflect: a capture of the room itself. A plain environment map acts as if everything were infinitely far
// away; here the reflected ray is followed to the room's walls (box projection), so reflections sit in the right place.
import * as THREE from 'three';
import { swap } from './lights.js';

/** For your own shaders: where to look in a capture taken at `from`, for a ray that leaves `at` in a room from `low` to `high`. */
export const BOX_RAY = /* glsl */`
vec3 boxRay( vec3 at, vec3 ray, vec3 low, vec3 high, vec3 from ) {
  ray = mix( ray, vec3( 1e-5 ), lessThan( abs( ray ), vec3( 1e-5 ) ) ); vec3 wall = max( ( high - at ) / ray, ( low - at ) / ray );
  return normalize( at + ray * max( min( min( wall.x, wall.y ), wall.z ), .05 ) - from ); // from outside the room, about where it is
}
`;
const BOX = BOX_RAY + /* glsl */`
varying vec3 vBoxAt; uniform vec3 boxLow, boxHigh, boxFrom;
vec3 boxed( vec3 ray ) { return boxRay( vBoxAt, ray, boxLow, boxHigh, boxFrom ); }
`;

/** Let a material's reflections follow the room's walls. */
export function useRoomBox(material, uniforms) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = swap(swap(shader.vertexShader, 'void main() {', 'varying vec3 vBoxAt;\nvoid main() {'), '#include <project_vertex>', '#include <project_vertex>\nvBoxAt = ( modelMatrix * vec4( transformed, 1. ) ).xyz;');
    shader.fragmentShader = swap(shader.fragmentShader, '#include <envmap_physical_pars_fragment>', BOX + swap(THREE.ShaderChunk.envmap_physical_pars_fragment, 'envMapRotation * reflectVec', 'envMapRotation * boxed( reflectVec )'));
  };
  material.customProgramCacheKey = () => key + '|box';
  material.needsUpdate = true;
}

// One camera for each renderer: three.js keeps a picture for every camera that ever saw glass.
const cameras = new WeakMap();
// And one blur: made anew for each capture, its shaders have to be built again every time, which takes longer than the rest.
const blurs = new WeakMap();
/** Free the graphics memory that captures share. The next capture makes it again. The camera stays, for the reason above. */
export function forgetCaptures(renderer) { blurs.get(renderer)?.dispose(); blurs.delete(renderer); }

/**
 * Photograph the room in all directions from one spot, a side at a time: a generator that does one of its seven steps for
 * each call of next(), and returns the result with the last. Taking all of them in one frame can hold up drawing for long
 * enough to feel. Between steps everything is as it was, and return() gives up without leaving anything behind. Do that and
 * start again if the graphics restart half way: the sides taken before are gone.
 */
export function* captureSteps(renderer, scene, from, { size = 256, near = .05, far = 200 } = {}) {
  const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType }), at = new THREE.Vector3().copy(from);
  const camera = cameras.get(renderer) ?? new THREE.CubeCamera(near, far, cube); cameras.set(renderer, camera);
  const alone = work => {
    const old = { target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), level: renderer.getActiveMipmapLevel(), xr: renderer.xr.enabled };
    try { renderer.xr.enabled = false; return work(); } // in a headset these are still ordinary pictures
    finally { renderer.setRenderTarget(old.target, old.face, old.level); renderer.xr.enabled = old.xr; }
  };
  try {
    for (let side = 0; side < 6; side++) {
      alone(() => {
        // Another capture may have used the camera since the last step.
        if (camera.coordinateSystem !== renderer.coordinateSystem) { camera.coordinateSystem = renderer.coordinateSystem; camera.updateCoordinateSystem(); }
        const eye = camera.children[side]; eye.near = near; eye.far = far; eye.updateProjectionMatrix();
        camera.position.copy(at); camera.updateMatrixWorld();
        renderer.setRenderTarget(cube, side);
        if (renderer.state.buffers.depth.getReversed?.() && !renderer.autoClear) renderer.clearDepth(); // as three.js' own CubeCamera does
        renderer.render(scene, eye);
      });
      yield;
    }
    // Asked for only now, because it may have been let go since the first side.
    const blur = blurs.get(renderer) ?? new THREE.PMREMGenerator(renderer); blurs.set(renderer, blur);
    return alone(() => blur.fromCubemap(cube.texture));
  } finally { cube.dispose(); }
}

/** The same in one go. Dispose the result when a newer one replaces it. */
export function captureRoom(renderer, scene, from, options) {
  const steps = captureSteps(renderer, scene, from, options); let step; do step = steps.next(); while (!step.done); return step.value;
}
