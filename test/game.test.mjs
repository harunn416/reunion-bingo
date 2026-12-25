import test from 'node:test';
import assert from 'node:assert/strict';
import {freshGame,validName,cardFor,drawNumber,lineStatus,publicState} from '../game.mjs';
test('name validation and NFC',()=>{
  assert.equal(validName('やまだたろう'),'やまだたろう');
  for(const n of ['やまだ たろう','やまだ　たろう',' 山田','ヤマダ','やまだ\nたろう','やまだたろう\n','やまだー','',null])assert.throws(()=>validName(n));
});
test('cards deterministic, correct columns, center and no duplicates',()=>{
  let g=freshGame(),c=cardFor(g,'やまだたろう');
  assert.deepEqual(c,cardFor(g,'やまだたろう'));assert.notDeepEqual(c,cardFor(g,'やまだはなこ'));assert.notDeepEqual(c,cardFor(freshGame(),'やまだたろう'));
  assert.equal(c[12],0);assert.equal(new Set(c).size,25);
  c.forEach((n,i)=>{if(i!==12)assert.ok(n>(i%5)*15&&n<=(i%5+1)*15)});
  assert.ok(!('seed' in publicState(g)));
});
test('manual and random draw, no duplicates and exhaustion',()=>{
  let g=drawNumber(freshGame(),75);
  assert.throws(()=>drawNumber(g,75));assert.throws(()=>drawNumber(g,0));assert.throws(()=>drawNumber(g,'20'));
  for(let i=1;i<75;i++)g=drawNumber(g);
  assert.equal(new Set(g.drawn).size,75);assert.throws(()=>drawNumber(g));
});
test('line verification',()=>{const c=cardFor(freshGame(),'やまだたろう');assert.equal(lineStatus(c,c.slice(0,5)).filter(x=>x===5).length,1);assert.equal(lineStatus(c,[]).includes(5),false);});
