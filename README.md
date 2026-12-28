# bake-and-switch

**Baked lights you can switch.** Path-traced light looks real but is frozen into the picture. This keeps the look, and lets you turn each light on and off, dim it and change its colour, live in three.js.

![The same room by day, by night, and in neon](demo/demo.jpg)

- **Real light.** Blender traces every light once, with all its bounces and soft shadows. Light adds up, so any mix of the lights you baked looks as it would if you baked that mix.
- **Real reflections.** Your own materials keep their roughness, metal and normal maps, and reflect the room around them.
- **Cheap.** No live lights or shadows. Each light adds one texture read, and at rest the scene is not drawn at all.
- **Sharp.** When nothing moves, 32 slightly shifted frames are averaged into one clean picture.

## Use it

**1. Bake.** You need [Blender](https://www.blender.org/download/) 5.0 or newer and any scene with lights in it.

```bash
npm install bake-and-switch three
blender -b room.blend -P node_modules/bake-and-switch/blender/bake.py -- --out public/room
```

On a Mac, if `blender` is not found, write `/Applications/Blender.app/Contents/MacOS/Blender` instead. The bake warns about colours and patterns that a glTF file cannot carry, and stops with a reason if something is wrong.

**2. Show.** This works as it is with [Vite](https://vite.dev) and most other bundlers, which serve `public/` at `/`. Without a bundler, use an import map, as the [demo page](demo/index.html) does.

```js
import * as THREE from 'three';
import { loadRoom } from 'bake-and-switch';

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
import { createStill } from 'bake-and-switch';
const still = createStill({ renderer, scene });
renderer.setAnimationLoop(() => still.draw(camera, () => renderer.render(scene, camera)));
```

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

## Work on it

```bash
npm install
npm run demo          # the demo room, on http://127.0.0.1:8080/demo/
npm test              # needs Chrome
npm run test:blender  # needs Blender
```

The demo room is made up, by [`demo/room.py`](demo/room.py). To build a room at real size with furniture that fits, see [floor-is-lava](https://github.com/noppanit/floor-is-lava).

Apache 2.0
