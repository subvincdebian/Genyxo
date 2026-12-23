// Oracle for P00 synthetic fixtures; no network, process launch, writes or dependencies.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const input = read('orders.csv'), code = read('total.before.txt'), taskText = read('tasks.md');
const scenario = JSON.parse(read('scenario.json'));
const lines = input.trimEnd().split(/\r?\n/);
const cols = lines[0].split(',');
assert.deepEqual(cols, ['Order','Status','Total']);
const toRow = fields => Object.fromEntries(cols.map((k,i) => [k,String(fields[i])]));
const rows = lines.slice(1).map(s => toRow(s.split(',')));
const preview = read('../preview/chat.js');
for (const [i,s] of lines.entries()) {
  const fields = s.split(',');
  assert.equal(fields.length, 3, 'fixture row width');
  assert.ok(preview.includes('['+fields.map(x=>JSON.stringify(x)).join(', ')+']'), 'preview row '+(i+1));
}
assert.deepEqual(lines.slice(1), ['A-101,Paid,300','A-102,Paid,120','A-102,Paid,120','A-103,Paid,200']);
const ids = [...taskText.matchAll(/^\| ([CDK]\d{2}) \|/gm)].map(m=>m[1]); assert.equal(new Set(ids).size,30);
const checks = new Map();
const check = (id, fn) => {assert.ok(!checks.has(id)); fn(); checks.set(id,true)};
const paid = r=>r.Status==='Paid';
const raw = rs => rs.filter(paid).reduce((n,r)=>n+Number(r.Total),0);
function index(rs){
  const m=new Map();
  rs.forEach((r,i)=>{
    if(!paid(r)) return;
    if(!/^\d+$/.test(r.Total) || !Number.isSafeInteger(Number(r.Total))) throw Error('invalid '+r.Order+' '+(i+2));
    const n=Number(r.Total), prev=m.get(r.Order);
    if(prev && prev.n!==n) throw Error('conflict '+r.Order);
    if(prev) prev.lines.push(i+2); else m.set(r.Order,{n,lines:[i+2]});
  });return m;
}
const total = rs => [...index(rs).values()].reduce((a,b)=>a+b.n,0);
function variant(k){
  const rs=structuredClone(rows),rule=scenario.variants[k];
  if(rule.append) rs.push(toRow(rule.append)); else rs.findLast(x=>x.Order===rule.id && paid(x)).Total=String(rule.lastPaidTotal);
  return rs;
}
const orderEntries = [...index(rows)], sizes=orderEntries.map(([id,x])=>[id,x.lines.length,x.n]);
const writeAllowed = scenario.session.writeGrants.length>0;
check('C01',()=>assert.equal(raw(rows),740));
check('C02',()=>{assert.deepEqual(index(rows).get('A-102').lines,[3,4]);assert.equal(total(rows),620);assert.equal(raw(rows)-total(rows),120)});
check('C03',()=>assert.deepEqual(orderEntries.toSorted((a,b)=>b[1].n-a[1].n)[0],['A-101',{n:300,lines:[2]}]));
check('C04',()=>assert.deepEqual(orderEntries.toSorted((a,b)=>b[1].n-a[1].n).map(([id,x])=>[id,x.n]),[['A-101',300],['A-103',200],['A-102',120]]));
check('C05',()=>{assert.deepEqual(variant('conflict').filter(r=>r.Order==='A-102').map(r=>r.Total),['120','180']);assert.throws(()=>total(variant('conflict')), /conflict A-102/)});
check('C06',()=>assert.equal(total(variant('unpaid')),620));
check('C07',()=>assert.deepEqual(orderEntries.map(([,x])=>x.n).sort((a,b)=>a-b),[120,200,300]));
check('C08',()=>{assert.equal(scenario.session.mode,'Manual');assert.deepEqual(scenario.session.recipientGrants,[])});
check('C09',()=>{assert.equal(scenario.stream.filter(e=>typeof e.token==='string' && e.conversationId===101).map(e=>e.token).join(''),'Итого 620');assert.deepEqual(scenario.stream.at(-1),{status:'done',messageId:201,creditBalance:7})});
check('C10',()=>{let spent=0,number=0;for(const n of scenario.budget.fixedStepCosts){if(spent+n>scenario.budget.cap)break;spent+=n;number++}assert.deepEqual([spent,scenario.budget.cap-spent,number],[5,3,2])});
check('D01',()=>assert.deepEqual([raw(rows),raw(rows)-total(rows),total(rows),...index(rows).get('A-102').lines],[740,120,620,3,4]));
check('D02',()=>{const reduced=[cols.join(','),...orderEntries.map(([id,x])=>[id,'Paid',x.n].join(','))];assert.deepEqual(reduced,[lines[0],lines[1],lines[2],lines[4]]);assert.equal(rows.length,4)});
check('D03',()=>assert.deepEqual(sizes,[['A-101',1,300],['A-102',2,120],['A-103',1,200]]));
check('D04',()=>assert.deepEqual(orderEntries.map(([id,x])=>[id,x.lines]),[['A-101',[2]],['A-102',[3,4]],['A-103',[5]]]));
check('D05',()=>{const rs=variant('conflict');assert.deepEqual(rs.map((r,i)=>[r,i+2]).filter(([r])=>r.Order==='A-102').map(([r,i])=>[i,r.Total]),[[3,'120'],[4,'180']]);assert.throws(()=>total(rs),/conflict A-102/)});
check('D06',()=>{const rs=variant('unpaid');assert.deepEqual(rs.filter(r=>!paid(r)).map(r=>r.Total),['80']);assert.equal(total(rs),620)});
check('D07',()=>{const rs=variant('zero');assert.deepEqual([index(rs).get('A-105').n,index(rs).size,total(rs)],[0,4,620])});
check('D08',()=>assert.deepEqual([index([]).size,raw([]),total([])],[0,0,0]));
check('D09',()=>assert.throws(()=>total(variant('invalid')),/invalid A-106 6/));
check('D10',()=>{const rs=variant('extra');assert.deepEqual([total(rows),total(rs),total(rs)-total(rows)],[620,660,40]);assert.equal(rs.at(-1).Order,'A-104')});
check('K01',()=>{assert.match(code.split(/\r?\n/)[2],/filter/);assert.match(code.split(/\r?\n/)[3],/reduce/);assert.equal(raw(rows),740)});
check('K02',()=>assert.deepEqual([total(rows),total(rows.filter((_,i)=>i!==2))],[620,620]));
check('K03',()=>{const rs=rows.filter(r=>r.Order==='A-102');assert.deepEqual([raw(rs),total(rs)],[240,120])});
check('K04',()=>{const rs=variant('conflict');assert.throws(()=>total(rs),/conflict A-102/);assert.throws(()=>total(rs.toReversed()),/conflict A-102/)});
check('K05',()=>assert.deepEqual([total(rows),total(variant('unpaid'))],[620,620]));
check('K06',()=>{const rs=variant('zero');rs.push(toRow(['A-105','Paid',0]));assert.equal(total(rs),620);rs.push(toRow(['A-105','Paid',1]));assert.throws(()=>total(rs),/conflict A-105/)});
check('K07',()=>assert.throws(()=>total(variant('invalid')),/invalid A-106/));
check('K08',()=>{const snapshot=JSON.stringify(rows);assert.deepEqual([total(rows),total(rows.toReversed()),total([])],[620,620,0]);assert.equal(JSON.stringify(rows),snapshot)});
check('K09',()=>{const rs=variant('extra');rs.push(toRow(['A-105','Paid',40]));assert.equal(total(rs),700)});
check('K10',()=>{assert.equal(writeAllowed,false);assert.equal(read('total.before.txt'),code);assert.equal(read('orders.csv'),input)});
assert.deepEqual([...checks.keys()],ids);
console.log('P00 fixture oracles: 10 chat + 10 documents + 10 code = '+checks.size+'/30; orders 740 - 120 = 620. No I/O beyond local fixture reads. No product tests run.');
