'use strict';
// tools/models/glb/*.glb 를 public/data/MODEL_DATA_4.js 로 묶는다 (MODEL_DATA 에 덧붙임).
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, 'glb'), out = path.join(__dirname, '..', '..', 'public', 'data', 'MODEL_DATA_4.js');
const o = {};
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.glb')).sort()) o[path.basename(f, '.glb')] = fs.readFileSync(path.join(dir, f)).toString('base64');
fs.writeFileSync(out, 'Object.assign(MODEL_DATA,' + JSON.stringify(o) + ');\n');
console.log('MODEL_DATA_4', Object.keys(o).join(','), Math.round(fs.statSync(out).size / 1024) + 'KB');
