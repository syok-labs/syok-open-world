// A small textured model made in code for the tests: a 1 x 1.5 x 1 m box standing on y = 0, wearing a 4 x 4 picture of pure magenta and pure green squares.
import { deflateSync, crc32 } from 'node:zlib';
import { writeGlb } from '../../src/glbimport.mjs';

function png(size, colour) {
  const raw = [];
  for (let y = 0; y < size; y++) { raw.push(0); for (let x = 0; x < size; x++) raw.push(...colour(x, y), 255); }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]));
}
export const PNG = png(4, (x, y) => ((x < 2) === (y < 2) ? [255, 0, 255] : [0, 255, 0]));

// rigScale: the box is skinned to one joint scaled by this much, the way rigged characters are stored.
function parts({ width = 1, height = 1.5, depth = 1, rigScale = 0 } = {}) {
  const p = [], n = [], uv = [], ix = [], half = [width / 2, height / 2, depth / 2];
  for (const [nn, u, v] of [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]]) {
    const b = p.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k++) p.push((nn[k] + u[k] * su + v[k] * sv) * half[k] + (k === 1 ? half[1] : 0));
      n.push(...nn); uv.push((su + 1) / 2, (1 - sv) / 2);
    }
    ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const chunks = [new Float32Array(p), new Float32Array(n), new Float32Array(uv), new Uint16Array(ix), PNG].map((a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  const views = []; let size = 0;
  for (const c of chunks) { views.push({ buffer: 0, byteOffset: size, byteLength: c.length }); size += (c.length + 3) & ~3; }
  const bin = new Uint8Array(size); chunks.forEach((c, i) => bin.set(c, views[i].byteOffset));
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'crate', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: 'checks', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } }],
    textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9728, minFilter: 9728 }], images: [{ bufferView: 4, mimeType: 'image/png' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-half[0], 0, -half[2]], max: [half[0], height, half[2]] },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' }, { bufferView: 2, componentType: 5126, count: 24, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
    bufferViews: views, buffers: [{ byteLength: size }],
  };
  if (!rigScale) return { json, bin };
  const joints = new Uint8Array(24 * 4), weights = new Float32Array(24 * 4);
  for (let i = 0; i < 24; i++) weights[i * 4] = 1;
  const more = new Uint8Array(bin.length + joints.length + weights.byteLength);
  more.set(bin); more.set(joints, bin.length); more.set(new Uint8Array(weights.buffer), bin.length + joints.length);
  json.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: joints.length }, { buffer: 0, byteOffset: bin.length + joints.length, byteLength: weights.byteLength });
  json.accessors.push({ bufferView: 5, componentType: 5121, count: 24, type: 'VEC4' }, { bufferView: 6, componentType: 5126, count: 24, type: 'VEC4' });
  Object.assign(json.meshes[0].primitives[0].attributes, { JOINTS_0: 4, WEIGHTS_0: 5 });
  json.nodes = [{ name: 'crate', mesh: 0, skin: 0 }, { name: 'bone', scale: [rigScale, rigScale, rigScale] }];
  json.scenes[0].nodes = [0, 1];
  json.skins = [{ joints: [1] }];
  json.buffers[0].byteLength = more.length;
  return { json, bin: more };
}
export function texturedGlb(options) { const { json, bin } = parts(options); return writeGlb(json, bin); }
export function texturedGltf(options) {
  const { json, bin } = parts(options);
  json.buffers[0].uri = `data:application/octet-stream;base64,${Buffer.from(bin).toString('base64')}`;
  return new TextEncoder().encode(JSON.stringify(json));
}
