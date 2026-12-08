'use strict';
// 변환된 보스 GLB(boss_*.glb, dragon_*.glb)를 public/data/BOSS_MODELS.js 로 묶는다.
// 사용: node install_bosses.js <glb 폴더>
const fs = require('fs'), path = require('path');
const dir = process.argv[2], out = path.join(__dirname, '..', '..', 'public', 'data', 'BOSS_MODELS.js');
const o = {};
for (const f of fs.readdirSync(dir).filter(f => /^(boss|dragon)_.*\.glb$/.test(f)).sort()) o[path.basename(f, '.glb')] = fs.readFileSync(path.join(dir, f)).toString('base64');
fs.writeFileSync(out, 'Object.assign(MODEL_DATA,' + JSON.stringify(o) + ');\n');
console.log('BOSS_MODELS', Object.keys(o).join(','), Math.round(fs.statSync(out).size / 1024) + 'KB');
