'use strict';
// 텍스처가 있는 생성 모델(블렌더에서 가중치를 매겨 내보낸 JSON + PNG)을 게임용 GLB로 만든다.
// 입력 JSON: {groups:{이름:{p:[..],n:[..],uv:[..],j:[j0,j1,..],w:[w1,..],mat:{color,metal,rough,emit,strength}}}, texture:'파일.png'}
// 게임은 JOINTS_0 값을 관절 번호(0~16)로 그대로 쓰고, 동작은 게임이 계산한다(역바인드 행렬은 형식상 넣음).
// 사용: node build_glb_tex.js <입력.json> <출력.glb> [이름]
const fs = require('fs'), path = require('path');
const [, , inp, outp, name = 'model'] = process.argv;
const src = JSON.parse(fs.readFileSync(inp, 'utf8'));
const chunks = []; let off = 0; const views = [], accessors = [];
function addView(buf, target) { const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, ...(target ? { target } : {}) }); chunks.push(buf); off += buf.length; return views.length - 1; }
function addAcc(arr, type, comp, n, target, minmax) {
  const T = comp === 5126 ? Float32Array : comp === 5125 ? Uint32Array : comp === 5123 ? Uint16Array : Uint8Array;
  const typed = T.from(arr); const v = addView(Buffer.from(typed.buffer), target);
  const a = { bufferView: v, componentType: comp, count: arr.length / n, type };
  if (minmax) { const mn = Array(n).fill(Infinity), mx = Array(n).fill(-Infinity); for (let i = 0; i < arr.length; i++) { mn[i % n] = Math.min(mn[i % n], arr[i]); mx[i % n] = Math.max(mx[i % n], arr[i]); } a.min = mn; a.max = mx; }
  accessors.push(a); return accessors.length - 1;
}
let texIndex;
const images = [], textures = [];
if (src.texture) {
  const png = fs.readFileSync(path.resolve(path.dirname(inp), src.texture));
  images.push({ bufferView: addView(png), mimeType: /.jpe?g$/i.test(src.texture) ? 'image/jpeg' : 'image/png' }); textures.push({ source: 0, sampler: 0 }); texIndex = 0;
}
const materials = [], primitives = []; let tris = 0;
for (const [mname, g] of Object.entries(src.groups)) {
  const nv = g.p.length / 3; if (!nv) continue;
  const m = g.mat, s = m.strength || 0, tex = g.uv && texIndex !== undefined;
  materials.push({ name: mname, pbrMetallicRoughness: { baseColorFactor: [...m.color, 1], metallicFactor: m.metal, roughnessFactor: m.rough, ...(tex ? { baseColorTexture: { index: texIndex } } : {}) },
    emissiveFactor: (m.emit || [0, 0, 0]).map(x => Math.min(1, x)), ...(s > 1 ? { extensions: { KHR_materials_emissive_strength: { emissiveStrength: s } } } : {}) });
  const joints = [], weights = [];
  // 같은 정점(위치·법선·UV·뼈)을 하나로 합쳐 인덱스로 그린다 (파일 크기 절약)
  const map = new Map(), P = [], N = [], U = [], idx = [];
  for (let i = 0; i < nv; i++) {
    const key = [g.p[i*3], g.p[i*3+1], g.p[i*3+2], g.n[i*3], g.n[i*3+1], g.n[i*3+2], g.uv ? g.uv[i*2] : 0, g.uv ? g.uv[i*2+1] : 0, g.j[i*2], g.j[i*2+1], g.w[i]].join('|');
    let k = map.get(key);
    if (k === undefined) { k = P.length / 3; map.set(key, k); P.push(g.p[i*3], g.p[i*3+1], g.p[i*3+2]); N.push(g.n[i*3], g.n[i*3+1], g.n[i*3+2]); if (g.uv) U.push(g.uv[i*2], g.uv[i*2+1]); const w = g.w[i]; joints.push(g.j[i*2], g.j[i*2+1], 0, 0); weights.push(1 - w, w, 0, 0); }
    idx.push(k);
  }
  const nu = P.length / 3;
  // 65535 정점을 넘으면 32비트 인덱스
  const attributes = { POSITION: addAcc(P, 'VEC3', 5126, 3, 34962, true), NORMAL: addAcc(N, 'VEC3', 5126, 3, 34962), JOINTS_0: addAcc(joints, 'VEC4', 5121, 4, 34962), WEIGHTS_0: addAcc(weights, 'VEC4', 5126, 4, 34962) };
  if (tex) attributes.TEXCOORD_0 = addAcc(U, 'VEC2', 5126, 2, 34962);
  primitives.push({ attributes, indices: addAcc(idx, 'SCALAR', nu > 65535 ? 5125 : 5123, 1, 34963), material: materials.length - 1 });
  tris += nv / 3;
}
const JOINTS = ['root', 'pelvis', 'spine', 'head', 'upper_arm.L', 'forearm.L', 'hand.L', 'upper_arm.R', 'forearm.R', 'hand.R', 'thigh.L', 'shin.L', 'thigh.R', 'shin.R', 'cape', 'wing.L', 'wing.R', 'prop'];
const nodes = [{ name, mesh: 0, skin: 0 }, { name: 'root', children: JOINTS.slice(1).map((_, i) => i + 2) }, ...JOINTS.slice(1).map(n => ({ name: n }))];
const ibm = []; for (let i = 0; i < JOINTS.length; i++) ibm.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
const ibmAcc = addAcc(ibm, 'MAT4', 5126, 16);
const gltf = { asset: { version: '2.0', generator: 'Netherion textured kit' }, scene: 0, scenes: [{ nodes: [0, 1] }], nodes, meshes: [{ name, primitives }], materials, accessors, bufferViews: views,
  skins: [{ joints: JOINTS.map((_, i) => i + 1), inverseBindMatrices: ibmAcc, skeleton: 1 }], buffers: [{ byteLength: 0 }] };
if (materials.some(m => m.extensions)) gltf.extensionsUsed = ['KHR_materials_emissive_strength'];
if (images.length) { gltf.images = images; gltf.textures = textures; gltf.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }]; }
const bin = Buffer.concat(chunks); const binPad = Buffer.concat([bin, Buffer.alloc((4 - bin.length % 4) % 4)]); gltf.buffers[0].byteLength = binPad.length;
let json = Buffer.from(JSON.stringify(gltf)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length + 8 + binPad.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(binPad.length, 0); bh.writeUInt32LE(0x004E4942, 4);
fs.writeFileSync(outp, Buffer.concat([head, jh, json, bh, binPad]));
console.log('GLB', outp, Math.round(fs.statSync(outp).size / 1024) + 'KB', tris + ' tris', materials.length + ' mats');
