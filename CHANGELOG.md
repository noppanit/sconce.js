# Changelog

All notable changes are listed here. Versions follow [semantic versioning](https://semver.org); before 1.0, a minor version may change how things are called.

## 0.1.1

- Reflections are aimed better on surfaces just outside the room's box.
- The demo has moods, and the first example follows the size of the window.

## 0.1.0

First release.

- An example to copy into one file and open, with nothing to install.
- Bake every light of a Blender scene by itself, with `blender/bake.py`.
- Switch, dim and colour the baked lights in three.js, with `loadRoom`.
- Reflections that follow the room's walls and the lights that are on.
- The parts on their own, for rooms you baked yourself: `Switches`, `captureRoom`, `BOX_RAY`, `useBakedLight`, `useRoomBox`.
- A sharper picture while nothing moves, also on its own as `createStill`.
