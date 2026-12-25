import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';

test('HTTP, sessions, state persistence and realtime synchronization', {timeout:20000}, async () => {
  const port=await new Promise((resolve,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
  const dir=await mkdtemp(join(tmpdir(),'bingo-test-')),url='http://127.0.0.1:'+port,password='testing-password-only';
  let child,cookie,stream;
  const start=async()=>{child=spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),env:{...process.env,DATA_DIR:dir,PORT:String(port),ADMIN_PASSWORD:password},stdio:'ignore'});
    for(let i=0;i<100;i++){try{if((await fetch(url+'/api/state')).ok)return;}catch{} await new Promise(r=>setTimeout(r,40));}throw Error('server startup timeout');};
  const stop=async()=>{if(child&&child.exitCode===null){const done=new Promise(r=>child.once('exit',r));child.kill();await done;}};
  const post=(path,data,admin=false)=>fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',...(admin?{Cookie:cookie}:{})},body:JSON.stringify(data)});
  const readState=async()=>await (await fetch(url+'/api/state')).json();
  const payload=s=>({id:s.id,revision:s.drawn.length,last:s.drawn.at(-1)??null});
  const login=async()=>{const r=await post('/api/admin/login',{password});assert.equal(r.status,200);cookie=r.headers.get('set-cookie').split(';')[0];};
  try{
    await start();
    for(const p of ['/','/admin','/screen','/style.css','/app.js'])assert.equal((await fetch(url+p)).status,200);
    const initial=await readState();assert.equal(initial.drawn.length,0);assert.ok(!('seed' in initial));
    assert.equal((await post('/api/admin/draw',payload(initial))).status,401);
    assert.equal((await post('/api/card',{name:'やまだ たろう'})).status,400);
    assert.equal((await post('/api/admin/login',{password:'wrong'})).status,401);
    await login();
    const a=await (await post('/api/card',{name:'やまだたろう'})).json(),b=await(await post('/api/card',{name:'やまだたろう'})).json();
    assert.deepEqual(a,b);
    assert.equal((await fetch(url+'/api/admin/session',{headers:{Cookie:cookie}}).then(r=>r.json())).authorized,true);
    const res=await fetch(url+'/api/events');stream=res.body.getReader();const d=new TextDecoder();
    assert.match(d.decode((await stream.read()).value),new RegExp(initial.id));
    let state=initial;
    for(const n of a.card.slice(0,5)){
      const response=await post('/api/admin/draw',{...payload(state),number:n},true);assert.equal(response.status,200);state=await response.json();
      assert.equal(state.drawn.at(-1),n);assert.match(d.decode((await stream.read()).value),new RegExp('"drawn":\\['+state.drawn.join(',')+'\\]'));
    }
    const verify=await(await post('/api/admin/verify',{name:'やまだたろう'},true)).json();assert.ok(verify.lines>=1);
    assert.equal((await post('/api/admin/draw',{...payload(state),number:a.card[0]},true)).status,400);
    assert.equal((await post('/api/admin/draw',{...payload(initial),number:75},true)).status,400);
    state=await(await post('/api/admin/undo',payload(state),true)).json();assert.equal(state.drawn.length,4);
    await stream.cancel();stream=null;
    await stop();await start();assert.deepEqual(await readState(),state);assert.deepEqual(await(await post('/api/card',{name:'やまだたろう'})).json(),a);
    await login();const reset=await(await post('/api/admin/reset',{...payload(state),confirm:'リセット'},true)).json();assert.notEqual(reset.id,initial.id);assert.deepEqual(reset.drawn,[]);
    const nextCard=await(await post('/api/card',{name:'やまだたろう'})).json();assert.notDeepEqual(nextCard.card,a.card);
    assert.equal((await post('/api/admin/draw',payload(reset),true)).status,200);
  }finally{if(stream)await stream.cancel();await stop();await rm(dir,{recursive:true,force:true});}
});
