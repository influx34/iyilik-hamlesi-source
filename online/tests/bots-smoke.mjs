// Real Worker HTTP/WebSocket checks. Test rooms are removed in finally.
// IH_TEST_ORIGIN targets the deployed release; otherwise run local Wrangler.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
const remote=process.env.IH_TEST_ORIGIN,origin=remote||'http://127.0.0.1:8791';
const worker=remote?null:spawn('npx',['--yes','wrangler@latest','dev','--local','--port','8791'],{
  stdio:['ignore','pipe','pipe'],detached:true,env:{...process.env,CI:'true'}});
let logs='';if(worker)for(const stream of [worker.stdout,worker.stderr])stream.on('data',c=>{logs=(logs+c).slice(-12000);});
const credentials=[],sockets=[];
async function call(path,method='GET',body=null,token=null){
  const headers={accept:'application/json'};
  if(body!==null)headers['content-type']='application/json';
  if(token)headers.authorization='Bearer '+token;
  const response=await fetch(origin+path,{method,headers,signal:AbortSignal.timeout(10000),
    ...(body===null?{}:{body:JSON.stringify(body)})});
  return {status:response.status,...await response.json()};
}
async function until(predicate,message,timeout=12000){
  const end=Date.now()+timeout;
  do{if(await predicate())return;await sleep(120);}while(Date.now()<end);
  throw new Error(message);
}
async function create(seats){
  const r=await call('/api/rooms','POST',{name:'Bot Test Kurucu',settings:{seats,count:seats*2,every:1}});
  assert.equal(r.status,201,JSON.stringify(r));credentials.push(r);return r;
}
async function join(room,name){
  const r=await call(`/api/room/${room.code}/join`,'POST',{name});
  assert.equal(r.status,201,JSON.stringify(r));credentials.push(r);return r;
}
async function snapshot(r){return (await call(`/api/room/${r.code}`,'GET',null,r.token)).room;}
async function leave(r){return call(`/api/room/${r.code}/leave`,'POST',{},r.token);}
async function bots(r,body){return call(`/api/room/${r.code}/bots`,'POST',body,r.token);}
async function socketFor(r){
  const ws=new WebSocket(origin.replace(/^http/,'ws')+'/api/ws'),messages=[];sockets.push(ws);
  ws.addEventListener('message',e=>{try{messages.push(JSON.parse(e.data));}catch{}});
  await until(()=>ws.readyState===1,'WebSocket did not open');
  ws.send(JSON.stringify({type:'auth',code:r.code,token:r.token}));
  await until(()=>messages.some(m=>m.type==='state'),'WebSocket did not authenticate');
  return {ws,messages};
}
try{
  await until(async()=>{try{return (await call('/api/health')).lobbyBots===true;}catch{return false;}},'bot-capable Worker did not start',60000);
  const probe=await call('/api/runtime');
  assert.equal(probe.status,200,'GameRoom runtime probe failed (stale Cloudflare Durable Object)');
  assert.equal(probe.gameRoomSchema,'revision-v1');
  const host=await create(4);
  assert.ok(Number.isSafeInteger(host.room.revision),
    'Live GameRoom returned an outdated room snapshot without revision (outer Worker and Durable Object versions differ)');
  await socketFor(host);
  const one=await join(host,'Bot Test Arkadaş Bir'),oneSocket=await socketFor(one);
  const two=await join(host,'Bot Test Arkadaş İki');await socketFor(two);
  assert.equal((await bots(one,{action:'add'})).status,403);
  assert.equal((await call(`/api/room/${host.code}/bots`,'POST',{action:'add'},'x'.repeat(64))).status,401);
  let offset=oneSocket.messages.length;
  const added=await bots(host,{action:'add',name:'ignored client name',profile:'tam_biriktir'});
  assert.equal(added.status,200,JSON.stringify(added));
  assert.equal(added.room.players.length,4);
  assert.ok(added.room.revision>host.room.revision,'Room revision did not advance');
  const bot=added.room.players.find(p=>p.bot);assert.ok(bot);assert.notEqual(bot.name,'ignored client name');
  await until(()=>oneSocket.messages.slice(offset).some(m=>m.type==='state'&&m.room.players.some(p=>p.id===bot.id&&p.bot)), 'bot addition not broadcast');
  assert.equal((await bots(host,{action:'add'})).status,409);
  assert.equal((await bots(one,{action:'remove',playerId:bot.id})).status,403);
  assert.equal((await bots(host,{action:'remove',playerId:one.playerId})).status,400);
  assert.equal((await bots(host,{action:'remove',playerId:'missing'})).status,404);
  offset=oneSocket.messages.length;
  assert.equal((await bots(host,{action:'remove',playerId:bot.id})).status,200);
  await until(()=>oneSocket.messages.slice(offset).some(m=>m.type==='state'&&!m.room.players.some(p=>p.bot)), 'bot removal not broadcast');
  const replacement=await bots(host,{action:'add'});assert.equal(replacement.status,200);
  assert.equal((await snapshot(one)).players.find(p=>p.bot).name,replacement.room.players.find(p=>p.bot).name);
  const chat=await call(`/api/room/${host.code}/chat`,'POST',{text:'Botlu oyun testi'},host.token);
  assert.equal(chat.status,200);
  assert.equal(chat.chatRevision,1);
  assert.equal((await snapshot(host)).chatRevision,1);
  await until(()=>oneSocket.messages.some(m=>m.type==='chat'&&m.message.text==='Botlu oyun testi'),'chat broken after bot addition');
  assert.equal((await call(`/api/room/${host.code}/start`,'POST',{},host.token)).room.status,'playing');
  assert.equal((await bots(host,{action:'add'})).status,409);
  assert.equal((await bots(host,{action:'remove',playerId:replacement.room.players.find(p=>p.bot).id})).status,409);
  // Complete human turns until the bot has actually played through a server alarm.
  await until(async()=>{
    const state=await snapshot(host);
    if(state.players.some(p=>p.bot&&p.turns>0))return true;
    const active=[host,one,two].find(p=>p.playerId===state.activeId);
    const type=({ready:'DRAW',scenario:'SHUFFLE',chance:'CHOOSE','scenario-result':'CONTINUE'})[state.phase];
    if(active&&type){
      const result=await call(`/api/room/${host.code}/action`,'POST',{action:{type,...(type==='CHOOSE'?{index:0}:{})}},active.token);
      assert.equal(result.status,200,JSON.stringify(result));
    }
    return false;
  },'manually added bot did not play',25000);
  for(const r of [one,two,host])await leave(r);

  // Serialized concurrent requests cannot overfill a room or duplicate a bot.
  const full=await create(8);await socketFor(full);
  const results=await Promise.all(Array.from({length:9},()=>bots(full,{action:'add'})));
  assert.equal(results.filter(r=>r.status===200).length,7);
  assert.equal(results.filter(r=>r.status===409).length,2);
  let state=await snapshot(full);
  assert.equal(state.players.length,8);assert.equal(state.players.filter(p=>p.bot).length,7);
  assert.equal(new Set(state.players.map(p=>p.id)).size,8);
  assert.equal(new Set(state.players.map(p=>p.name.normalize('NFC').toLocaleLowerCase('tr-TR'))).size,8);
  assert.ok(state.players.every(p=>!Object.hasOwn(p,'token')));
  const removed=state.players.filter(p=>p.bot)[2];
  assert.equal((await bots(full,{action:'remove',playerId:removed.id})).status,200);
  const successor=await join(full,'Bot Test Yeni Yönetici');await socketFor(successor);
  assert.equal((await leave(full)).deleted,false);
  state=await snapshot(successor);assert.equal(state.hostId,successor.playerId);
  assert.equal((await bots(full,{action:'add'})).status,401);
  assert.equal((await bots(successor,{action:'add'})).status,200);
  assert.equal((await snapshot(successor)).players.length,8);
  assert.equal((await leave(successor)).deleted,true);
  assert.ok(!(await call('/api/rooms')).rooms.some(r=>r.code===successor.code));
  console.log('PASS: host-only bot API; capacity and concurrent requests; WebSocket add/remove; human chat; bot turns; persistence snapshots; host migration; final-human cleanup.');
}catch(error){console.error(error.stack||error);if(worker)console.error(logs);process.exitCode=1;}
finally{
  for(const r of credentials)try{await leave(r);}catch{}
  for(const ws of sockets)try{ws.close();}catch{}
  if(worker)try{process.kill(-worker.pid,'SIGTERM');}catch{}
}
