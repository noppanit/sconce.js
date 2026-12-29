// Made-up pictures, and a small model that carries them, for browser tests.
import { deflateSync, crc32 } from 'node:zlib';

/** A PNG whose left half is one colour and right half another, with a green lower half: turned any way, it looks different. */
export function png(width, height, left, right) {
  const row = Buffer.alloc(1 + width * 3); for (let x = 0; x < width; x++) row.set(x < width / 2 ? left : right, 1 + x * 3);
  const low = Buffer.from(row); for (let x = 0; x < width; x++) low[2 + x * 3] = 200;
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, (_, y) => y < height / 2 ? row : low)))), chunk('IEND', Buffer.alloc(0))]);
}
/** One leaning triangle a metre each way per picture. */
export function pictureGLB(images) {
  const parts = [Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 1]).buffer), Buffer.from(new Float32Array([0, 0, 1, 0, 0, 1]).buffer), ...images], views = []; let at = 0;
  for (const part of parts) { views.push({ buffer: 0, byteOffset: at, byteLength: part.length }); at += Math.ceil(part.length / 4) * 4; }
  const bin = Buffer.alloc(at); parts.forEach((part, i) => part.copy(bin, views[i].byteOffset));
  let doc = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: images.map((_, i) => i) }], nodes: images.map((_, i) => ({ mesh: i })),
    meshes: images.map((_, i) => ({ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: i }] })), materials: images.map((_, i) => ({ pbrMetallicRoughness: { baseColorTexture: { index: i } } })),
    textures: images.map((_, i) => ({ source: i })), images: images.map((_, i) => ({ name: 'p' + i, bufferView: i + 2, mimeType: 'image/png' })), buffers: [{ byteLength: at }], bufferViews: views,
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' }] }));
  doc = Buffer.concat([doc, Buffer.alloc((4 - doc.length % 4) % 4, 32)]);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + doc.length + at, 8); head.writeUInt32LE(doc.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  mid.writeUInt32LE(at, 0); mid.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, doc, mid, bin]);
}
