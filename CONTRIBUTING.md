# Contributing

Thank you for helping. Small, focused changes are the easiest to review.

## Set up

You need Node 22 or newer, Chrome for the browser tests, and [Blender](https://www.blender.org/download/) 5.0 or newer for the bake.

```bash
git clone https://github.com/noppanit/sconce.js
cd sconce.js
npm install
npm run demo          # http://127.0.0.1:8080/demo/
npm test              # needs Chrome; set CHROME to its path if it is not found
npm run test:blender  # needs Blender
```

## Where things are

| | |
|---|---|
| `src/lights.js` | adds up the baked lights in the shader, and the switches |
| `src/reflections.js` | the capture of the room that surfaces reflect |
| `src/still.js` | the sharper picture at rest |
| `src/textures.js` | smaller pictures for small devices, sent without holding up a frame |
| `src/index.js` | `loadRoom`, which puts the first three together |
| `blender/bake.py` | bakes each light and writes the folder that `loadRoom` reads |
| `demo/room.py` | makes the demo room |

## Before you open a pull request

- Run both test commands. The tests also run on the oldest and the newest supported three.js.
- For a bug, add a test that fails without your fix.
- For anything that changes the picture, add a before and after from the same camera.
- There is no build step, and three.js is the only dependency. Please keep it that way.

By contributing you agree that your work is shared under the [Apache 2.0 licence](LICENSE), and to be [kind](CODE_OF_CONDUCT.md).
