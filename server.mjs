import http from 'node:http';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freshGame, publicState, cardFor, validName, drawNumber, lineStatus } from './game.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const dir=process.env.DATA_DIR||join(root,'data');
const password=process.env.ADMIN_PASSWORD;
if(!password || password.length<12) { console.error('ADMIN_PASSWORD (12文字以上) を設定してください。'); process.exit(1); }
mkdirSync(dir,{recursive:true});
const statePath=join(dir,'game.json');
let game;
try {game=JSON.parse(readFileSync(statePath,'utf8'));}
catch(e){if(e.code!=='ENOENT') throw e; game=freshGame(); save(game);}
if(game.version!==1 || !/^[0-9a-f]{64}$/.test(game.seed) || !/^[0-9a-f]{24}$/.test(game.id) || !Array.isArray(game.drawn) || new Set(game.drawn).size!==game.drawn.length || !game.drawn.every(n=>Number.isInteger(n)&&n>=1&&n<=75)) throw new Error('Invalid game data');
function save(next) { const tmp=statePath+'.tmp'; writeFileSync(tmp,JSON.stringify(next),{mode:0o600}); renameSync(tmp,statePath); }
const clients=new Set();
function update(next){save(next);game=next;const event='data: '+JSON.stringify(publicState(game))+'\n\n';for(const r of clients) if(r.writableLength<65536) r.write(event);else r.end();}
const signingKey=randomBytes(32);
function sign(value){return createHmac('sha256',signingKey).update(value).digest('hex');}
function equal(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y);}
function authorized(req){
  const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('bingo_admin='))?.slice(12)||'';
  const [expiration,nonce,sig]=token.split('.');
  return /^\d+$/.test(expiration||'')&&Number(expiration)>Date.now()&&Boolean(nonce&&sig)&&equal(sig,sign(expiration+'.'+nonce));
}
function cookie(req,value,age){const secure=req.socket.encrypted||req.headers['x-forwarded-proto']==='https';return 'bingo_admin='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(secure?'; Secure':'');}
const failures=new Map();
function loginKey(req){return req.headers['cf-connecting-ip']||req.socket.remoteAddress||'unknown';}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function body(req){if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) throw new Error('JSONが必要です。');let bytes=0;const chunks=[];for await(const x of req){bytes+=x.length;if(bytes>8192)throw new Error('入力が長すぎます。');chunks.push(x);}const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!result||typeof result!=='object'||Array.isArray(result))throw new Error('入力が不正です。');return result;}
function stale(p){if(p.id!==game.id) throw new Error('ゲームが更新されました。もう一度操作してください。'); if(p.revision!==game.drawn.length || (p.last??null)!==(game.drawn.at(-1)??null)) throw new Error('抽選状況が変更されました。もう一度操作してください。');}
const files={'/':['index.html','text/html; charset=utf-8'],'/admin':['index.html','text/html; charset=utf-8'],'/screen':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const path=new URL(req.url,'http://localhost').pathname.replace(/\/$/,'')||'/';
  try{
    if(req.method==='GET'&&files[path]){const [file,type]=files[path];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'});return res.end(readFileSync(join(root,'public',file)));}
    if(req.method==='GET'&&path==='/api/state')return json(res,200,publicState(game));
    if(req.method==='GET'&&path==='/api/events'){
      if(clients.size>=1000)return json(res,503,{error:'接続上限です。再接続してください。'});
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
      res.write('retry: 2000\ndata: '+JSON.stringify(publicState(game))+'\n\n');clients.add(res);
      const timer=setInterval(()=>res.write(': ping\n\n'),15000);
      res.on('close',()=>{clearInterval(timer);clients.delete(res);});return;
    }
    if(req.method==='GET'&&path==='/api/admin/session')return json(res,200,{authorized:authorized(req)});
    if(req.method!=='POST')return json(res,404,{error:'見つかりません。'});
    if(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'&&req.headers['sec-fetch-site']!=='none')return json(res,403,{error:'不正なリクエストです。'});
    const p=await body(req);
    if(path==='/api/card'){
      const name=validName(p.name),card=cardFor(game,name);
      return json(res,200,{name,card,id:game.id});
    }
    if(path==='/api/admin/login'){
      const now=Date.now(),key=loginKey(req);
      for(const [k,v] of failures)if(v.until<=now)failures.delete(k);
      const prev=failures.get(key);
      if(prev?.count>=10)return json(res,429,{error:'試行回数が多すぎます。5分後にお試しください。'});
      if(typeof p.password!=='string'||!equal(p.password,password)){failures.set(key,{count:(prev?.count||0)+1,until:prev?.until||now+300000});return json(res,401,{error:'パスワードが違います。'});}
      failures.delete(key);const input=(now+12*3600000)+'.'+randomBytes(16).toString('hex');res.setHeader('Set-Cookie',cookie(req,input+'.'+sign(input),43200));return json(res,200,{ok:true});
    }
    if(!authorized(req))return json(res,401,{error:'司会者ログインが必要です。'});
    if(path==='/api/admin/logout'){res.setHeader('Set-Cookie',cookie(req,'',0));return json(res,200,{ok:true});}
    if(path==='/api/admin/draw'){stale(p);update(drawNumber(game,p.number));}
    else if(path==='/api/admin/undo'){stale(p);if(!game.drawn.length)throw new Error('抽選履歴がありません。');update({...game,drawn:game.drawn.slice(0,-1)});}
    else if(path==='/api/admin/reset'){stale(p);if(p.confirm!=='リセット')throw new Error('確認が必要です。');update(freshGame());}
    else if(path==='/api/admin/verify'){const name=validName(p.name),card=cardFor(game,name);return json(res,200,{name,card,id:game.id,lines:lineStatus(card,game.drawn).filter(n=>n===5).length});}
    else return json(res,404,{error:'見つかりません。'});
    return json(res,200,publicState(game));
  }catch(e){if(!res.headersSent)json(res,400,{error:e instanceof SyntaxError?'入力が不正です。':e.message||'処理に失敗しました。'});else res.end();}
});
server.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('Bingo listening on port '+(process.env.PORT||3000)));
