'use strict';
// 블렌더에서 내보낸 용 JSON을 public/data/DRAGON_DATA.js 에 합쳐 넣는다. 사용: node install_dragon.js <키> <json>
// 용량을 줄이려고 위치는 Int16(범위 기준 양자화), 법선은 Int8로 바꿔 저장한다. 게임(dragonFromData)이 다시 Float32로 푼다.
const fs=require('fs'),path=require('path');const [, , key, src]=process.argv;
const out=path.join(__dirname,'../../public/data/DRAGON_DATA.js');let all={};
if(fs.existsSync(out)){const t=fs.readFileSync(out,'utf8');const m=t.match(/^window\.DRAGON_DATA=(.*);\s*$/s);if(m)all=JSON.parse(m[1]);}
const f32=b=>{const u=Buffer.from(b,'base64');return new Float32Array(u.buffer,u.byteOffset,u.length/4);};
const data=JSON.parse(fs.readFileSync(src,'utf8')),packed={};
for(const [k,g] of Object.entries(data)){if(g.q){packed[k]=g;continue;}const P=f32(g.p),N=f32(g.n),mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
 for(let i=0;i<P.length;i++){mn[i%3]=Math.min(mn[i%3],P[i]);mx[i%3]=Math.max(mx[i%3],P[i]);}
 const sc=mx.map((v,i)=>(v-mn[i])/65535||1e-6),pq=new Uint16Array(P.length),nq=new Int8Array(N.length);
 for(let i=0;i<P.length;i++)pq[i]=Math.round((P[i]-mn[i%3])/sc[i%3]);for(let i=0;i<N.length;i++)nq[i]=Math.max(-127,Math.min(127,Math.round(N[i]*127)));
 packed[k]={mat:g.mat,count:g.count,q:1,mn,sc,p:Buffer.from(pq.buffer).toString('base64'),n:Buffer.from(nq.buffer).toString('base64'),j:g.j,w:g.w};}
all[key]=packed;
fs.writeFileSync(out,'window.DRAGON_DATA='+JSON.stringify(all)+';\n');
console.log('installed',key,Math.round(fs.statSync(out).size/1024)+'KB');
