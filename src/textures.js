// Pictures that fit the device. A 4096 px picture takes 85 MB of graphics memory however small its file is, and a few of
// them are enough for a phone to close the page. Works for any three.js scene, baked or not.
import * as THREE from 'three';

const SMALL = 2048;

/** The widest picture a device like this should hold; Infinity where any size is fine. */
export function textureLimit({ deviceMemory, coarsePointer = false, screenWidth = Infinity, screenHeight = Infinity, maxTextureSize = Infinity } = {}) {
  // Browsers report at most 8 GB, and Safari and Firefox nothing at all, so phones are also told by touch and size.
  const phone = coarsePointer && Math.min(screenWidth, screenHeight) < 600;
  return Math.min(phone || deviceMemory <= 4 ? SMALL : Infinity, maxTextureSize < 4096 ? maxTextureSize : Infinity);
}

/** The same for the device this runs on. */
export function deviceTextureLimit(renderer) {
  return textureLimit({ deviceMemory: navigator.deviceMemory, coarsePointer: matchMedia('(pointer: coarse)').matches,
    screenWidth: screen.width, screenHeight: screen.height, maxTextureSize: renderer.capabilities.maxTextureSize });
}

const checked = limit => { if (!(limit >= 1)) throw new Error(`The limit has to be 1 pixel or more, not ${limit}`); return limit; };

/** A copy of `image` at most `limit` wide and high, or `image` itself if it already fits. */
export async function shrinkImage(image, limit) {
  const scale = checked(limit) / Math.max(image.width, image.height);
  if (!(scale < 1)) return image;
  const width = Math.max(1, Math.round(image.width * scale)), height = Math.max(1, Math.round(image.height * scale));
  try {
    const small = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    if (small.width === width && small.height === height) return small;
    small.close(); // an older browser that ignores the size
  } catch { /* or refuses it */ }
  const canvas = document.createElement('canvas'), pen = Object.assign(canvas, { width, height }).getContext('2d');
  if (!pen) return image;
  pen.imageSmoothingQuality = 'high'; pen.drawImage(image, 0, 0, width, height);
  return canvas;
}

/** Make `loader` (a GLTFLoader) scale down large pictures as it unpacks them: one at a time, so few are ever held at full size. */
export function limitTextures(loader, limit) {
  if (checked(limit) === Infinity) return loader;
  return loader.register(parser => {
    const inner = parser.textureLoader;
    let queue = Promise.resolve();
    parser.textureLoader = {
      isImageBitmapLoader: inner.isImageBitmapLoader,
      load(url, onLoad, onProgress, onError) {
        queue = queue.then(async () => {
          // The loader hands over a bitmap, or in older browsers a finished texture around an image.
          let loaded = await new Promise((done, failed) => inner.load(url, done, onProgress, failed));
          const image = loaded.isTexture ? loaded.image : loaded;
          const small = await shrinkImage(image, limit).catch(() => image);
          if (small !== image) {
            if (loaded.isTexture) { loaded.image = small; loaded.needsUpdate = true; }
            else { loaded = small; if (!THREE.Cache.enabled) image.close?.(); } // the cache would hand out the closed one again
          }
          onLoad(loaded);
        }).catch(error => onError?.(error));
      },
    };
    return { name: 'LIMIT_TEXTURES' };
  });
}

const nextFrame = () => new Promise(requestAnimationFrame);
const lanes = new WeakMap();

/**
 * Send a picture to the graphics chip a few rows at a time over several frames. All at once, a large one holds up
 * drawing for long enough to feel. Nothing may draw with the texture until this is done. Pictures sent to one renderer
 * take turns, in the order they were asked for, and share `budget`: the milliseconds a frame may spend on them.
 */
export async function uploadGently(renderer, texture, { rows = 128, budget = 5, frame = nextFrame } = {}) {
  if (!(rows >= 1)) throw new Error(`rows has to be 1 or more, not ${rows}`);
  const lane = lanes.get(renderer) ?? { turn: Promise.resolve(), start: -Infinity }; lanes.set(renderer, lane);
  let gone = false; const drop = () => { gone = true; }; texture.addEventListener?.('dispose', drop);
  // One that was let go while it waited is not sent: nobody would free it again.
  const sent = lane.turn.then(() => gone ? undefined : send(renderer, texture, Math.floor(rows), budget, frame, lane, () => gone)).finally(() => texture.removeEventListener?.('dispose', drop));
  lane.turn = sent.catch(() => {}); // the next one goes ahead all the same
  return sent;
}

async function send(renderer, texture, rows, budget, frame, lane, gone) {
  // `start` is when this frame's sending began, whichever picture it was for.
  const pause = async () => { await frame(); lane.start = performance.now(); }, room = async () => { if (performance.now() - lane.start > budget) await pause(); };
  const { image, source } = texture, { state } = renderer, gl = renderer.getContext(), handle = () => renderer.properties.get(texture).__webglTexture;
  const plain = typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap && texture.version > 0 && !texture.mipmaps.length
    && texture.format === THREE.RGBAFormat && texture.type === THREE.UnsignedByteType && !texture.internalFormat;
  // Others are small, or need the renderer to convert or turn them first.
  if (!plain || image.height <= rows || Math.max(image.width, image.height) > renderer.capabilities.maxTextureSize || handle()) {
    await room(); if (!gone()) renderer.initTexture(texture); return;
  }
  // Without its data, this only makes room for the picture.
  source.dataReady = false;
  try { renderer.initTexture(texture); } finally { source.dataReady = true; }
  const target = handle();
  // Newer versions of three.js remember these settings, so they have to hear about a change.
  const set = (name, value) => state.pixelStorei ? state.pixelStorei(name, value) : gl.pixelStorei(name, value);
  for (let y = 0; y < image.height; y += rows) {
    await room();
    if (handle() !== target || gl.isContextLost()) return; // let go, or graphics restarted: the renderer sends the whole picture itself
    state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D, target);
    set(gl.UNPACK_FLIP_Y_WEBGL, false); set(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    set(gl.UNPACK_ALIGNMENT, 4); set(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    set(gl.UNPACK_SKIP_ROWS, y);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, image.width, Math.min(rows, image.height - y), gl.RGBA, gl.UNSIGNED_BYTE, image);
    set(gl.UNPACK_SKIP_ROWS, 0); state.unbindTexture();
  }
  if (!texture.generateMipmaps) return;
  await pause();
  if (handle() !== target || gl.isContextLost()) return;
  state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D, target); gl.generateMipmap(gl.TEXTURE_2D); state.unbindTexture();
  lane.start = -Infinity; // the graphics chip is busy with that for longer than the clock here shows
}
