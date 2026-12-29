# Changelog

All notable changes are listed here. Versions follow [semantic versioning](https://semver.org); before 1.0, a minor version may change how things are called.

## 0.3.0

- `captureSteps` takes a capture a side at a time, so that renewing several reflections does not hold up drawing.
- Captures share one blur, so its shaders are no longer built again for each of them.
- Pictures sent with `uploadGently` take turns and share the budget. Before, each had its own, so many at once still stuttered.

## 0.2.0

- Lighter pictures for phones and computers with little memory: `limitTextures` scales a model's pictures down as they load, and `deviceTextureLimit` says how far.
- `uploadGently` sends a large picture to the graphics card over several frames, so that nothing stutters.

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
