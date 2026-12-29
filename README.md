<div align="center">
  <a href="https://noppanit.github.io/sconce.js/demo/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
      <img src="assets/logo-light.svg" alt="sconce.js" height="96">
    </picture>
  </a>

  <h3>Baked lights you can switch, for three.js</h3>

  [![Tests](https://github.com/noppanit/sconce.js/actions/workflows/tests.yml/badge.svg)](https://github.com/noppanit/sconce.js/actions/workflows/tests.yml)
  [![Release](https://img.shields.io/github/v/release/noppanit/sconce.js?color=b8701a)](https://github.com/noppanit/sconce.js/releases)
  [![three.js r180 and newer](https://img.shields.io/badge/three.js-r180%2B-211a14)](https://threejs.org)
  [![Blender 5.0 and newer](https://img.shields.io/badge/Blender-5.0%2B-e87d0d)](https://www.blender.org)
  [![TypeScript types included](https://img.shields.io/badge/types-included-3178c6)](src/index.d.ts)
  [![Licence: Apache 2.0](https://img.shields.io/badge/licence-Apache_2.0-4c8a3f)](LICENSE)

  **[Live demo](https://noppanit.github.io/sconce.js/demo/)** · [Get started](#try-it-in-one-minute) · [Options](#options) · [Limits](#good-to-know) · [Contribute](CONTRIBUTING.md)

  <a href="https://noppanit.github.io/sconce.js/demo/"><img src="assets/switching.webp" alt="One room fading from daylight to lamplight to neon" width="840"></a>
</div>

Path-traced light looks real, but it is frozen into the picture. sconce.js keeps the look and lets you turn each light on and off, dim it and change its colour, live in the browser.

## Why

- **Real light.** Blender traces every light once, with all its bounces and soft shadows. Light adds up, so any mix of the lights you baked looks as it would if you baked that mix.
- **Real reflections.** Your own materials keep their roughness, metal and normal maps, and reflect the room around them.
- **Cheap.** No live lights or shadows. Each light adds one texture read, and at rest the scene is not drawn at all.
- **Sharp.** When nothing moves, 32 slightly shifted frames are averaged into one clean picture.

```
daytime  =  sun × 1  +  lamp × 0    +  neon × 0
evening  =  sun × 0  +  lamp × 1    +  neon × 0
party    =  sun × 0  +  lamp × 0.3  +  neon × 1
```

## Try it in one minute

No install, no Blender. Copy this into a file called `index.html` and double-click it. Drag to look around, and press the buttons to switch the lights.

```html
<!doctype html>
<meta charset="utf-8">
<title>My first sconce.js room</title>
<style>body { margin: 0 } nav { position: fixed; top: 16px; left: 16px } button { font: 16px system-ui; padding: 10px 16px; margin-right: 8px }</style>
<nav></nav>

<script type="importmap">
{ "imports": {
  "three": "https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js",
  "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/",
  "sconce": "https://cdn.jsdelivr.net/gh/noppanit/sconce.js@v0.3.0/src/index.js"
} }
</script>

<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadRoom } from 'sconce';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 100);
camera.position.set(-1.2, 1.45, 2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0.1, 0.95, -0.6);

// A finished room to play with. Later, put the folder of your own room here.
const room = await loadRoom('https://cdn.jsdelivr.net/gh/noppanit/sconce.js@v0.3.0/demo/room', { renderer, scene });

// One button for every light.
for (const name of room.lights) {
  const button = document.createElement('button');
  button.textContent = name;
  button.onclick = () => room.toggle(name);
  document.querySelector('nav').append(button);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
renderer.setAnimationLoop(() => { controls.update(); room.render(camera); });
</script>
```

[See it running](https://noppanit.github.io/sconce.js/demo/hello.html), or play with every setting in the [full demo](https://noppanit.github.io/sconce.js/demo/).

## Use your own room

**1. Bake.** You need [Blender](https://www.blender.org/download/) 5.0 or newer and any scene with lights in it.

```bash
npm install noppanit/sconce.js three
blender -b room.blend -P node_modules/sconce/blender/bake.py -- --out public/room
```

On a Mac, if `blender` is not found, write `/Applications/Blender.app/Contents/MacOS/Blender` instead. On a Linux server without a graphics card, first `apt install libegl1 libegl-mesa0 libgl1-mesa-dri`. The bake warns about colours and patterns that a glTF file cannot carry, and stops with a reason if something is wrong.

**2. Show.** This works as it is with [Vite](https://vite.dev) and most other bundlers, which serve `public/` at `/`. Without a bundler, use an import map, as the [demo page](demo/index.html) does.

```js
import * as THREE from 'three';
import { loadRoom } from 'sconce';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);

const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 100);
camera.position.set(1.5, 1.5, 2);                // inside your room, in metres; y is up
camera.lookAt(0, 1, 0);

const scene = new THREE.Scene();
const room = await loadRoom('/room', { renderer, scene });

renderer.setAnimationLoop(() => room.render(camera));
```

**3. Switch.**

```js
room.lights;                                     // ['lamp', 'neon', 'sky', 'sun']
room.set('lamp', false);                         // off
room.set('lamp', 0.3);                           // 30 %
room.set('neon', { power: 2, color: '#00ffaa' });
room.toggle('sun');
```

## What becomes a switch

| In Blender | Switch |
|---|---|
| A lamp called `Desk lamp` | `desk-lamp` |
| `Spot`, `Spot.001`, `Spot.002` | one switch, `spot` |
| An object with a glowing material, such as a TV | its name |
| The world | `sky` |
| Anything with a custom property `switch` | whatever you wrote there |

A lamp and its glowing shade share a switch if they share a name. Hidden things are left out, and instances count as real objects. Your `.blend` file is not changed.

## Options

**Baking:** `--size 2048` (each light's picture), `--samples 128`, `--quality 95`, `--cpu`. If there is a garden outside the windows, tell reflections where the walls are: give the scene a custom property `room` with `[x low, y low, z low, x high, y high, z high]`.

**`loadRoom(folder, options)`**

| Option | Default | |
|---|---|---|
| `fade` | `0.6` | seconds a light takes to change |
| `reflections` | `true` | surfaces reflect the room |
| `sharpen` | `true` | refine the picture at rest |
| `film` | `true` | use Blender's AgX look and the scene's exposure |
| `loader` | `new GLTFLoader()` | bring your own, for Draco or KTX2 |

**The room**

| | |
|---|---|
| `room.include(object)` | let something you add reflect the room and take its light |
| `room.refresh()` | something moved: renew the reflections |
| `room.render(camera, { draw, busy })` | `draw` replaces `renderer.render`, for your own effects; `busy: true` while something moves that three.js cannot see, such as a video |
| `room.dispose()` | free everything |

**React Three Fiber**

```jsx
function Room({ folder }) {
  const { gl, scene } = useThree(), room = useRef();
  useEffect(() => {
    let gone = false;
    loadRoom(folder, { renderer: gl, scene }).then(r => gone ? r.dispose() : (room.current = r));
    return () => { gone = true; room.current?.dispose(); room.current = null; };
  }, [folder, gl, scene]);
  useFrame(({ camera }) => room.current ? room.current.render(camera) : gl.render(scene, camera), 1);
  return null;
}
```

**Only the sharp still picture**, for any scene, baked or not:

```js
import { createStill } from 'sconce';
const still = createStill({ renderer, scene });
renderer.setAnimationLoop(() => still.draw(camera, () => renderer.render(scene, camera)));
```

**Lighter pictures**, for any scene, baked or not:

```js
import { deviceTextureLimit, limitTextures, uploadGently } from 'sconce';

// On phones and computers with little memory, scale a model's pictures down to 2048 px as they load.
const loader = limitTextures(new GLTFLoader(), deviceTextureLimit(renderer));
const room = await loadRoom('/room', { renderer, scene, loader });

// Send a large picture to the graphics card over several frames, before anything is drawn with it.
await uploadGently(renderer, texture);
```

`limitTextures` works on the pictures in the model, not on the baked lights: choose their size with `--size`. KTX2 pictures are left as they are. `uploadGently` spreads out pictures loaded as an `ImageBitmap`, as `GLTFLoader` does in most browsers; others are sent in one go. Pictures asked for together take turns and share the time.

**The parts, for a room you baked yourself**

| | |
|---|---|
| `Switches` | light strengths that fade, with a `Vector3` for each to use as a shader uniform. A colour may be `[r, g, b]` in linear light |
| `captureRoom(renderer, scene, from)` | what is seen from one spot, blurred for every roughness |
| `captureSteps(renderer, scene, from)` | the same in seven steps, one for each `next()`, to spread over frames |
| `forgetCaptures(renderer)` | frees what captures share, when you need no more of them |
| `BOX_RAY` | GLSL that aims a reflection at the room's walls |
| `useBakedLight`, `useRoomBox` | add the light or the reflections to one material |

## Good to know

- Baked shadows stay where they were baked. Things you add or move get no baked shadow.
- Reflections come from one capture in the middle of the room, so they are soft and approximate close up. There are no exact mirrors.
- Colours made or adjusted by Blender's nodes (noise, wood, Hue/Saturation, Mix, Color Ramp) do not survive the trip to the web, as with any glTF file. Bake them to an image texture first; the script names each one.
- An HDRI world lights the room, but the windows show only its average colour. For the picture itself, set `scene.background` before `loadRoom`.
- At rest, changes to objects, materials, lights and the renderer's settings are noticed. If you change something inside your own shader, call `room.refresh()`.
- See-through materials are not baked; they reflect the room. A material whose Alpha comes from an image counts as see-through, even if the image is solid: unlink it.
- The whole room shares one picture per light. For a large house, bake each room to its own folder.
- WebGL only. WebGPU is not supported yet.
- Memory: a 2048 picture takes 16 MB per light on the graphics card, and as much in ordinary memory.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) shows how to run the demo and the tests, and [CHANGELOG.md](CHANGELOG.md) what has changed.

The demo room is made up, by [`demo/room.py`](demo/room.py). To build a room at real size with furniture that fits, see [floor-is-lava](https://github.com/noppanit/floor-is-lava).

## Licence

[Apache 2.0](LICENSE)
