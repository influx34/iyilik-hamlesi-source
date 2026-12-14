// End-to-end lobby regression against real Worker storage, HTTP and WebSockets.
// IH_TEST_ORIGIN optionally targets an already deployed server; all test rooms are removed.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
const remote=process.env.IH_TEST_ORIGIN;
const origin=remote||'http://127.0.0.1:8788';
const worker=remote?null:spawn('npx',['--yes','wrangler@latest','dev','--local','--port','8788'],{
 stdio:['ignore','pipe','pipe'],detached:true,env:{...process.env,CI:'true'}});
let logs='';if(worker)for(const stream of [worker.stdout,worker.stderr])stream.on('data',c=>{logs=(logs+c).slice(-12000);});
const credentials=[],sockets=[];
async function call(path,method='GET',body=null,token=null){
 const headers={accept:'application/json'};if(body!==null)headers['content-type']='application/json';if(token)headers.authorization='Bearer '+token;
 const res=await fetch(origin+path,{method,headers,signal:AbortSignal.timeout(10000),...(body===null?{}:{body:JSON.stringify(body)})});
 return {httpStatus:res.status,...await res.json()};
}
async function until(predicate,message,timeout=12000){const end=Date.now()+timeout;
 do{if(await predicate())return;await sleep(150);}while(Date.now()<end);throw new Error(message);
}
async function create(settings={seats:2,count:12,every:3}){
 const r=await call('/api/rooms','POST',{name:'Test Kurucu',settings});assert.equal(r.httpStatus,201,JSON.stringify(r));credentials.push(r);return r;
}
async function join(r,name){const p=await call(`/api/room/${r.code}/join`,'POST',{name});assert.equal(p.httpStatus,201,JSON.stringify(p));credentials.push(p);return p;}
async function snapshot(r){return (await call(`/api/room/${r.code}`,'GET',null,r.token)).room;}
async function leave(r){return call(`/api/room/${r.code}/leave`,'POST',{},r.token);}
async function socketFor(r){
 const ws=new WebSocket(origin.replace(/^http/,'ws')+'/api/ws'),messages=[];sockets.push(ws);
 ws.addEventListener('message',e=>{try{messages.push(JSON.parse(e.data));}catch{}});
 await until(()=>ws.readyState===1,'socket did not open');
 ws.send(JSON.stringify({type:'auth',code:r.code,token:r.token}));
 await until(()=>messages.some(m=>m.type==='state'),'socket did not authenticate');
 return {ws,messages};
}
async function assertAbsent(code){const list=await call('/api/rooms');assert.ok(!list.rooms.some(r=>r.code===code),'empty room still listed');}
try{
 await until(async()=>{try{return (await call('/api/health')).ok;}catch{return false;}},'worker failed to start',60000);
 const a=await create(),aSocket=await socketFor(a),b=await join(a,'Test Arkadas'),bSocket=await socketFor(b);
 assert.deepEqual(a.room.settings,{seats:2,count:12,every:3});
 const summary=(await call('/api/rooms')).rooms.find(r=>r.code===a.code);
 assert.equal(summary.seats,2);assert.equal(summary.count,12);assert.equal(summary.every,3);
 const forbidden=await call(`/api/room/${a.code}/leave`,'POST',{},'x'.repeat(64));assert.equal(forbidden.httpStatus,401);
 const l=await leave(a);assert.equal(l.ok,true);assert.equal(l.deleted,false);
 await until(()=>bSocket.messages.some(m=>m.type==='state'&&m.room.hostId===b.playerId&&m.room.players.length===1),'host change not broadcast');
 assert.equal((await snapshot(b)).hostId,b.playerId);
 assert.equal((await call(`/api/room/${a.code}`,'GET',null,a.token)).httpStatus,401);
 const c=await join(b,'Test Yeni'),cSocket=await socketFor(c);
 assert.notEqual(b.playerId,c.playerId);
 assert.equal((await call(`/api/room/${b.code}/start`,'POST',{},c.token)).httpStatus,400);
 const started=await call(`/api/room/${b.code}/start`,'POST',{},b.token);
 assert.equal(started.room.status,'playing');assert.deepEqual(started.room.settings,{seats:2,count:12,every:3});
 assert.equal(started.room.targets.find(g=>g.id==='save').threshold,8);
 let game=started.room;
 for(let i=0;i<6;i++){
  const actor=[b,c].find(p=>p.playerId===game.activeId);
  for(const action of [{type:'DRAW'},{type:'SHUFFLE'},{type:'CHOOSE',index:0},{type:'CONTINUE'}]){
   const reply=await call(`/api/room/${b.code}/action`,'POST',{action},actor.token);
   assert.equal(reply.httpStatus,200,JSON.stringify(reply));game=reply.room;
  }
  assert.equal(game.completed,i+1);assert.equal(game.phase,i===5?'surprise-ready':'ready');
 }
 assert.equal((await leave(b)).deleted,false);
 const after=await snapshot(c);assert.equal(after.hostId,c.playerId);assert.equal(after.players.length,2);
 assert.equal(after.players.find(p=>p.id===b.playerId).left,true);
 assert.equal(after.players.find(p=>p.id===b.playerId).bot,true); // an in-progress voluntary exit hands its seat to a bot
 assert.equal((await leave(c)).deleted,true);await assertAbsent(c.code);
 assert.equal((await call(`/api/room/${c.code}`,'GET',null,c.token)).httpStatus,404);

 // A room code is a private invitation without listing or exposing members.
 // Capacity and already-started status are checked by the server, not the UI.
 const privateRoom=await call('/api/rooms','POST',{
   name:'Gizli Kurucu',settings:{seats:3,count:12,every:2},private:true
 });
 assert.equal(privateRoom.httpStatus,201,JSON.stringify(privateRoom));
 credentials.push(privateRoom);
 assert.ok(!(await call('/api/rooms')).rooms.some(r=>r.code===privateRoom.code),
   'private room must remain absent from public discovery');
 assert.equal((await call(`/api/room/${privateRoom.code}`)).httpStatus,401,
   'lookup should not expose private room details');
 assert.equal((await call(`/api/room/${privateRoom.code}/lookup`)).joinable,true);
 assert.equal((await call('/api/room/FAKE23/lookup')).httpStatus,404);
 const firstPrivate=await join(privateRoom,'Kodla Gelen 1');
 assert.equal((await call(`/api/room/${privateRoom.code}/lookup`)).joinable,true);
 const secondPrivate=await join(privateRoom,'Kodla Gelen 2');
 assert.equal((await call(`/api/room/${privateRoom.code}/lookup`)).httpStatus,409);
 assert.equal((await call(`/api/room/${privateRoom.code}/join`,'POST',{name:'Fazladan'})).httpStatus,400);
 await leave(secondPrivate);
 assert.equal((await call(`/api/room/${privateRoom.code}/lookup`)).joinable,true);
 const resumedPrivate=await join(privateRoom,'Kodla Gelen 3');
 assert.equal((await call(`/api/room/${privateRoom.code}/start`,'POST',{},privateRoom.token)).httpStatus,200);
 assert.equal((await call(`/api/room/${privateRoom.code}/lookup`)).httpStatus,409);
 assert.equal((await call(`/api/room/${privateRoom.code}/join`,'POST',{name:'Gec Kalan'})).httpStatus,400);
 await leave(resumedPrivate);await leave(firstPrivate);await leave(privateRoom);
 await assertAbsent(privateRoom.code);

 // Run grace-period cases together so the suite needs only one 30-second wait.
 const orphan=await create(),orphanSocket=await socketFor(orphan);
 const host=await create(),hostSocket=await socketFor(host),guest=await join(host,'Test Kalan'),guestSocket=await socketFor(guest);
 const multi=await create(),tab1=await socketFor(multi),tab2=await socketFor(multi);
 const reload=await create(),reloadOld=await socketFor(reload);
 orphanSocket.ws.close();hostSocket.ws.close();tab1.ws.close();reloadOld.ws.close();
 await sleep(350);
 const reloadNew=await socketFor(reload);
 assert.equal((await snapshot(reload)).hostId,reload.playerId);
 await until(()=>guestSocket.messages.some(m=>m.type==='state'&&m.room.hostId===guest.playerId),'disconnect deadline did not transfer host',40000);
 await assertAbsent(orphan.code);
 const remaining=await snapshot(guest);assert.equal(remaining.players.length,1);
 assert.equal((await snapshot(multi)).players[0].online,true);
 assert.equal((await snapshot(reload)).players[0].online,true);
 assert.equal((await leave(guest)).deleted,true);await assertAbsent(guest.code);
 assert.equal((await leave(multi)).deleted,true);assert.equal((await leave(reload)).deleted,true);
 console.log('PASS: private-room code lookup, capacity and started-game rejection; selected settings and surprise cadence; HTTP leave; WebSocket host migration; session revocation; seat reuse; in-game leave; last-player deletion; grace expiry; reload and multiple-tab safety.');
}catch(err){console.error(err.stack||err);if(worker)console.error(logs);process.exitCode=1;}
finally{
 for(const r of credentials)try{await leave(r);}catch{}
 for(const ws of sockets)try{ws.close();}catch{}
 if(worker)try{process.kill(-worker.pid,'SIGTERM');}catch{}
}