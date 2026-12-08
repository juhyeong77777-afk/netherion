'use strict';
// 블렌더가 내보낸 JSON(재질별 삼각형, 부품마다 뼈 하나)을 게임용 GLB로 만든다.
// 게임은 17개 관절(B·PAR 고정 위치)과 JOINTS_0/WEIGHTS_0만 쓰고, 동작은 naturalClips로 계산한다.
// 사용: node build_glb.js <입력.json> <출력.glb> [이름]
const fs = require('fs');
const [, , inp, outp, name = 'model'] = process.argv;
const JOINTS = ['root', 'pelvis', 'spine', 'head', 'upper_arm.L', 'forearm.L', 'hand.L', 'upper_arm.R', 'forearm.R', 'hand.R', 'thigh.L', 'shin.L', 'thigh.R', 'shin.R', 'cape', 'wing.L', 'wing.R'];
const B = [[0,0,0],[0,.91,0],[0,1.15,0],[0,1.66,0],[-.24,1.50,0],[-.36,1.28,0],[-.45,1.06,.04],[.24,1.50,0],[.36,1.28,0],[.45,1.06,.04],[-.16,.91,0],[-.18,.48,0],[.16,.91,0],[.18,.48,0],[0,1.34,-.1],[-.29,1.52,-.06],[.29,1.52,-.06]];
const PAR = [-1,0,1,2,2,4,5,2,7,8,1,10,1,12,2,2,2];
const src = JSON.parse(fs.readFileSync(inp, 'utf8'));

const chunks = []; let off = 0;
const views = [], accessors = [];
function addView(buf, target) {
  const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; }
  views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, ...(target ? { target } : {}) });
  chunks.push(buf); off += buf.length; return views.length - 1;
}
function addAcc(arr, type, comp, n, target, minmax) {
  const T = comp === 5126 ? Float32Array : comp === 5125 ? Uint32Array : comp === 5123 ? Uint16Array : Uint8Array;
  const typed = T.from(arr); const v = addView(Buffer.from(typed.buffer), target);
  const a = { bufferView: v, componentType: comp, count: arr.length / n, type };
  if (minmax) { const mn = Array(n).fill(Infinity), mx = Array(n).fill(-Infinity); for (let i = 0; i < arr.length; i++) { mn[i % n] = Math.min(mn[i % n], arr[i]); mx[i % n] = Math.max(mx[i % n], arr[i]); } a.min = mn; a.max = mx; }
  accessors.push(a); return accessors.length - 1;
}

const materials = [], primitives = [];
let tris = 0;
for (const [mname, g] of Object.entries(src.groups)) {
  const nv = g.p.length / 3; if (!nv) continue;
  const m = g.mat; const s = m.strength || 0;
  materials.push({ name: mname, pbrMetallicRoughness: { baseColorFactor: [...m.color, 1], metallicFactor: m.metal, roughnessFactor: m.rough },
    emissiveFactor: m.emit.map(x => Math.min(1, x)), ...(s > 1 ? { extensions: { KHR_materials_emissive_strength: { emissiveStrength: s } } } : {}) });
  const joints = [], weights = [];
  for (let i = 0; i < nv; i++) { joints.push(g.j[i], 0, 0, 0); weights.push(1, 0, 0, 0); }
  const idx = Array.from({ length: nv }, (_, i) => i);
  primitives.push({
    attributes: { POSITION: addAcc(g.p, 'VEC3', 5126, 3, 34962, true), NORMAL: addAcc(g.n, 'VEC3', 5126, 3, 34962), JOINTS_0: addAcc(joints, 'VEC4', 5121, 4, 34962), WEIGHTS_0: addAcc(weights, 'VEC4', 5126, 4, 34962) },
    indices: addAcc(idx, 'SCALAR', nv > 65535 ? 5125 : 5123, 1, 34963), material: materials.length - 1,
  });
  tris += nv / 3;
}
// 관절 노드(부모 기준 상대 위치)와 역바인드 행렬
const nodes = [{ name, mesh: 0, skin: 0 }];
const jointNodes = JOINTS.map((jn, i) => { const p = PAR[i] < 0 ? [0, 0, 0] : B[PAR[i]]; return { name: jn, translation: B[i].map((v, k) => v - p[k]) }; });
jointNodes.forEach((n, i) => { const kids = PAR.map((p, k) => (p === i ? k : -1)).filter(k => k >= 0).map(k => k + 1 + 1); if (kids.length) n.children = kids; });
nodes.push(...jointNodes.map(n => n));   // 관절 i 는 노드 i+1
// children 인덱스 보정: 관절 k → 노드 k+1
jointNodes.forEach(n => { if (n.children) n.children = n.children.map(c => c - 1); });
const ibm = []; for (const b of B) ibm.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b[0], -b[1], -b[2], 1);
const ibmAcc = addAcc(ibm, 'MAT4', 5126, 16);
const gltf = {
  asset: { version: '2.0', generator: 'Netherion blender kit' },
  extensionsUsed: materials.some(m => m.extensions) ? ['KHR_materials_emissive_strength'] : undefined,
  scene: 0, scenes: [{ nodes: [0, 1] }], nodes,
  meshes: [{ name, primitives }], materials, accessors, bufferViews: views,
  skins: [{ joints: JOINTS.map((_, i) => i + 1), inverseBindMatrices: ibmAcc, skeleton: 1 }],
  buffers: [{ byteLength: 0 }],
};
const bin = Buffer.concat(chunks); const binPad = Buffer.concat([bin, Buffer.alloc((4 - bin.length % 4) % 4)]);
gltf.buffers[0].byteLength = binPad.length;
let json = Buffer.from(JSON.stringify(gltf)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length + 8 + binPad.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(binPad.length, 0); bh.writeUInt32LE(0x004E4942, 4);
fs.writeFileSync(outp, Buffer.concat([head, jh, json, bh, binPad]));
console.log('GLB', outp, Math.round(fs.statSync(outp).size / 1024) + 'KB', tris + ' tris', materials.length + ' mats');
