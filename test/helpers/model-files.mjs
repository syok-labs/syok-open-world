// Small model files made in code for the tests: an OBJ with its material and picture, a binary STL, and a text FBX whose box slides.
// The sizes are chosen so each reader's unit rule shows: the STL is in millimetres, the FBX in centimetres.
import { PNG, texturedGlb } from './textured-glb.mjs';
import { parseGlb, writeGlb } from '../../src/glbimport.mjs';

const enc = (s) => new TextEncoder().encode(s);
// the 8 corners of a box standing on y = 0 (w wide, h high, d deep) and its 12 triangles
export function boxMesh(w, h, d) {
  const x = w / 2, z = d / 2;
  const points = [[-x, 0, -z], [x, 0, -z], [x, h, -z], [-x, h, -z], [-x, 0, z], [x, 0, z], [x, h, z], [-x, h, z]];
  const faces = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [1, 2, 6], [1, 6, 5], [0, 4, 7], [0, 7, 3]];
  return { points, faces };
}

export function objFiles({ picture = 'checks.png' } = {}) {
  const { points, faces } = boxMesh(1, 1.5, 1);
  const obj = `mtllib crate.mtl\n${points.map((p) => `v ${p.join(' ')}`).join('\n')}\nvt 0 0\nvt 1 0\nvt 1 1\nusemtl checks\n${faces.map((f) => `f ${f.map((i, k) => `${i + 1}/${k + 1}`).join(' ')}`).join('\n')}\n`;
  return { obj: enc(obj), mtl: enc(`newmtl checks\nKd 1 1 1\nmap_Kd C:\\textures\\${picture}\n`), png: PNG };
}

// millimetres, z up: 1000 wide, 500 deep, 2000 high
export function stl(mm = [1000, 500, 2000]) {
  const { points, faces } = boxMesh(mm[0], mm[2], mm[1]);
  const out = new Uint8Array(84 + faces.length * 50), v = new DataView(out.buffer);
  v.setUint32(80, faces.length, true);
  faces.forEach((f, n) => f.forEach((i, k) => {
    const [x, y, z] = points[i];   // written with z up: (x, -z, y)
    [x, -z, y].forEach((c, j) => v.setFloat32(84 + n * 50 + 12 + k * 12 + j * 4, c, true));
  }));
  return out;
}

const TICK = 46186158000;   // FBX time units in one second
// A 100 x 150 x 100 cm box. With `slide`, a clip "Slide" moves it 200 cm along x in two seconds.
export function fbx({ slide = true } = {}) {
  const { points, faces } = boxMesh(100, 150, 100);
  const flat = points.flat(), index = faces.flatMap(([a, b, c]) => [a, b, -c - 1]);
  const curve = (id, values) => `  AnimationCurve: ${id}, "AnimCurve::", "" {\n    KeyTime: *${values.length} {\n      a: 0,${TICK * 2}\n    }\n    KeyValueFloat: *${values.length} {\n      a: ${values.join(',')}\n    }\n  }\n`;
  const anim = slide ? `  AnimationStack: 400, "AnimStack::Slide", "" {\n  }\n  AnimationLayer: 500, "AnimLayer::Base", "" {\n  }\n  AnimationCurveNode: 600, "AnimCurveNode::T", "" {\n  }\n${curve(701, [0, 200])}${curve(702, [0, 0])}${curve(703, [0, 0])}` : '';
  const links = slide ? '  C: "OO",500,400\n  C: "OO",600,500\n  C: "OP",600,200, "Lcl Translation"\n  C: "OP",701,600, "d|X"\n  C: "OP",702,600, "d|Y"\n  C: "OP",703,600, "d|Z"\n' : '';
  // the text reader counts tabs to know what belongs inside what
  return enc(`; FBX 7.4.0 project file
FBXHeaderExtension:  {
  FBXVersion: 7400
}
GlobalSettings:  {
  Properties70:  {
    P: "UnitScaleFactor", "double", "Number", "",1
  }
}
Objects:  {
  Geometry: 100, "Geometry::box", "Mesh" {
    Vertices: *${flat.length} {
      a: ${flat.join(',')}
    }
    PolygonVertexIndex: *${index.length} {
      a: ${index.join(',')}
    }
  }
  Model: 200, "Model::box", "Mesh" {
    Version: 232
  }
  Material: 300, "Material::paint", "" {
    ShadingModel: "lambert"
    Properties70:  {
      P: "DiffuseColor", "Color", "", "A",1,0,1
    }
  }
${anim}}
Connections:  {
  C: "OO",200,0
  C: "OO",100,200
  C: "OO",300,200
${links}}
`.replace(/^(?:  )+/gm, (m) => '\t'.repeat(m.length / 2)));
}

// The textured box of textured-glb.mjs with two clips on it: "Slide" (2 m along x in 2 s) and "Lift" (1 m up in 1 s).
export function movingGlb() {
  const { json, bin } = parseGlb(texturedGlb());
  const times2 = new Float32Array([0, 2]), slide = new Float32Array([0, 0, 0, 2, 0, 0]), times1 = new Float32Array([0, 1]), lift = new Float32Array([0, 0, 0, 0, 1, 0]);
  const chunks = [times2, slide, times1, lift].map((a) => new Uint8Array(a.buffer));
  let size = (bin.length + 3) & ~3;
  const views = chunks.map((c) => { const v = { buffer: 0, byteOffset: size, byteLength: c.length }; size += c.length; return v; });
  const more = new Uint8Array(size); more.set(bin); chunks.forEach((c, i) => more.set(c, views[i].byteOffset));
  const at = json.bufferViews.length, a = json.accessors.length;
  json.bufferViews.push(...views);
  json.accessors.push(
    { bufferView: at, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [2] }, { bufferView: at + 1, componentType: 5126, count: 2, type: 'VEC3' },
    { bufferView: at + 2, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] }, { bufferView: at + 3, componentType: 5126, count: 2, type: 'VEC3' });
  const clip = (name, input, output) => ({ name, samplers: [{ input, output, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }] });
  json.animations = [clip('Slide', a, a + 1), clip('Lift', a + 2, a + 3)];
  json.buffers[0].byteLength = more.length;
  return writeGlb(json, more);
}
