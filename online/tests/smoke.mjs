// Real local Cloudflare Worker / Durable Object / WebSocket smoke test.
// Run from repository root after installing Wrangler: node online/tests/smoke.mjs
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {once} from 'node:events';

const PORT=process.env.IH_TEST_PORT||'8787',origin=`http://127.0.0.1:${PORT}`;
const worker=spawn('npx',['--yes','wrangler@latest','dev','--local','--port',PORT],{
  cwd:process.cwd(),env:{...process.env,CI:'true'},stdio:['ignore','pipe','pipe'],detached:true
});
let logs='';for(const stream of [worker.stdout,worker.stderr])stream.on('data',chunk=>{logs=(logs+chunk.toString()).slice(-17000)});
const stop=()=>{try{process.kill(-worker.pid,'SIGTERM')}catch{};};
async function call(path,method='GET',body=null,token=null){
  const h={accept:'application/json'};if(body!==null)h['content-type']='application/json';if(token)h.authorization='Bearer '+token;
  const r=await fetch(origin+path,{method,headers:h,...(body!==null?{body:JSON.stringify(body)}:{})});
  return {status:r.status,...await r.json()};
}
async function ready(){for(let i=0;i<80;i++){
  if(worker.exitCode!==null)throw new Error('Worker exited early: '+logs);
  try{const r=await call('/api/health');if(r.ok)return;}catch{}
  await sleep(750);
}throw new Error('Worker failed to start: '+logs);}
async function socketFor(room){const ws=new WebSocket(`ws://127.0.0.1:${PORT}/api/ws`);
  const messages=[];
  ws.addEventListener('message',e=>{try{messages.push(JSON.parse(e.data));}catch{}});
  await Promise.race([new Promise((resolve,reject)=>{
    ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});}),
    sleep(9000).then(()=>{throw new Error('WebSocket open timeout')})]);
  ws.send(JSON.stringify({type:'auth',code:room.code,token:room.token}));
  for(let i=0;i<25&&!messages.some(m=>m.type==='state');i++)await sleep(120);
  assert.ok(messages.some(m=>m.type==='state'),'No authenticated state on socket');
  return {ws,messages};
}
try {
  await ready();
  const health=await call('/api/health');
  assert.equal(health.engine,'1.4.0');
  const runtime=await call('/api/runtime');
  assert.equal(runtime.status,200,'GameRoom runtime probe unavailable');
  assert.deepEqual(
    {schema:runtime.gameRoomSchema,stateRevision:runtime.stateRevision,chatRevision:runtime.chatRevision},
    {schema:'revision-v1',stateRevision:true,chatRevision:true});
  const created=await call('/api/rooms','POST',{name:'Oyuncu A',settings:{seats:2,count:4,every:1}});
  assert.equal(created.status,201,JSON.stringify(created));
  assert.match(created.code,/^[A-Z2-9]{6}$/);
  assert.equal(created.room.players.length,1);
  const code=created.code;
  const before=await call('/api/rooms');assert.ok(before.rooms.some(r=>r.code===code));
  const second=await call(`/api/room/${code}/join`,'POST',{name:'Oyuncu B'});
  assert.equal(second.status,201,JSON.stringify(second));
  const a=await socketFor(created),b=await socketFor(second);

  const sent=await call(`/api/room/${code}/chat`,'POST',{text:'Merhaba, iyi oyunlar!'},created.token);
  assert.equal(sent.ok,true,JSON.stringify(sent));
  assert.equal(sent.message.name,'Oyuncu A');
  assert.ok((await call(`/api/room/${code}`,'GET',null,second.token)).room.chat.some(m=>m.id===sent.message.id));
  for(let i=0;i<15&&!b.messages.some(m=>m.type==='chat'&&m.message.id===sent.message.id);i++)await sleep(90);
  assert.ok(b.messages.some(m=>m.type==='chat'&&m.message.id===sent.message.id),'Chat broadcast failed');
  assert.equal((await call(`/api/room/${code}/chat`,'POST',{text:'hello'},'invalid')).status,401);
  assert.equal((await call(`/api/room/${code}/chat`,'POST',{text:'test@example.com'},created.token)).status,400);
  assert.equal((await call(`/api/room/${code}/chat`,'POST',{text:'a'.repeat(161)},created.token)).status,400);
  const unauthorized=await call(`/api/room/${code}`);
  assert.notEqual(unauthorized.status,200);
  const noHost=await call(`/api/room/${code}/start`,'POST',{},second.token);
  assert.notEqual(noHost.status,200);
  const started=await call(`/api/room/${code}/start`,'POST',{},created.token);
  assert.equal(started.room.phase,'ready',JSON.stringify(started));
  assert.equal(started.room.players[0].resources.time,3);
  assert.equal(started.room.targets.find(g=>g.id==='save').threshold,7);
  assert.ok(!JSON.stringify(started).includes(created.token));
  assert.ok(!JSON.stringify(started).includes('chanceOrder'));
  const active=started.room.activeId==='p0'?created:second;
  const other=active===created?second:created;
  let reply=await call(`/api/room/${code}/action`,'POST',{action:{type:'DRAW'}},active.token);
  assert.equal(reply.room.phase,'scenario');
  const notOurTurn=await call(`/api/room/${code}/action`,'POST',{action:{type:'SHUFFLE'}},other.token);
  assert.notEqual(notOurTurn.status,200);
  reply=await call(`/api/room/${code}/action`,'POST',{action:{type:'SHUFFLE'}},active.token);
  assert.equal(reply.room.phase,'chance');
  reply=await call(`/api/room/${code}/action`,'POST',{action:{type:'CHOOSE',index:0}},active.token);
  assert.equal(reply.room.phase,'scenario-result');
  assert.ok(reply.room.chosen.letter==='A'||reply.room.chosen.letter==='B'||reply.room.chosen.letter==='C');
  await sleep(500);
  assert.ok(a.messages.some(m=>m.type==='state'&&m.room.phase==='scenario-result'),
    'First player did not get broadcast outcome');
  assert.ok(b.messages.some(m=>m.type==='state'&&m.room.phase==='scenario-result'),
    'Second player did not get broadcast outcome');
  // No user clicks CONTINUE. The server alarm must advance after 5 seconds.
  const shownAt=Date.now();
  for(let i=0;i<45;i++){
    reply=await call(`/api/room/${code}`,'GET',null,active.token);
    if(reply.room.phase==='ready'&&reply.room.completed===1)break;
    await sleep(220);
  }
  assert.equal(reply.room.phase,'ready','Scenario result did not auto-advance');
  assert.ok(Date.now()-shownAt>=4500,'Scenario result dismissed too early');
  assert.equal(reply.room.activeId,other.playerId);
  assert.equal(reply.room.completed,1);
  assert.equal((await call('/api/rooms')).rooms.some(r=>r.code===code),false);
  a.ws.close();b.ws.close();
  console.log('PASS: health, rooms, authorization, two authenticated WebSockets, shared actions and target state.');
}catch(err){console.error(err.stack||err);console.error('\nRecent Worker logs:\n'+logs);process.exitCode=1;}
finally{stop();setTimeout(()=>process.exit(process.exitCode||0),1000).unref();}