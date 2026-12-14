// Real local Worker tests for the voice room gate (no actual SFU credential used).
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
const origin='http://127.0.0.1:8793';
const worker=spawn('npx',['--yes','wrangler@latest','dev','--local','--port','8793'],{
 stdio:['ignore','pipe','pipe'],detached:true,env:{...process.env,CI:'true'}
});
let logs='';for(const stream of [worker.stdout,worker.stderr])stream.on('data',c=>{logs=(logs+c).slice(-8000);});
const rooms=[];
async function api(path,method='GET',body=null,token=null){
 const headers={accept:'application/json'};
 if(token)headers.authorization='Bearer '+token;
 if(body!==null)headers['content-type']='application/json';
 const response=await fetch(origin+path,{method,headers,signal:AbortSignal.timeout(10000),
 ...(body===null?{}:{body:JSON.stringify(body)})});
 return {status:response.status,...await response.json()};
}
async function untilReady(){
 for(let i=0;i<100;i++){
  try{if((await api('/api/health')).ok)return;}catch{}
  await sleep(250);
 }
 throw Error('Worker did not start');
}
async function create(privateRoom){
 const r=await api('/api/rooms','POST',{
 name:privateRoom?'Private Host':'Public Host',settings:{seats:2,count:4,every:1},private:privateRoom
 });
 assert.equal(r.status,201,JSON.stringify(r));rooms.push(r);return r;
}
try{
 await untilReady();
 const pub=await create(false);
 const privateRoom=await create(true);
 const list=await api('/api/rooms');
 assert.ok(list.rooms.some(r=>r.code===pub.code));
 assert.ok(!list.rooms.some(r=>r.code===privateRoom.code));
 assert.equal(pub.room.inviteOnly,false);
 assert.equal(privateRoom.room.inviteOnly,true);
 const guest=await api('/api/room/'+privateRoom.code+'/join','POST',{name:'Misafir'});
 assert.equal(guest.status,201);
 assert.equal((await api('/api/voice/'+privateRoom.code)).status,401);
 assert.equal((await api('/api/voice/'+privateRoom.code,'GET',null,'x'.repeat(64))).status,401);
 assert.equal((await api('/api/voice/'+pub.code,'GET',null,pub.token)).status,403);
 const auth=await api('/api/room/'+privateRoom.code+'/voice-auth','GET',null,guest.token);
 assert.equal(auth.id,guest.playerId);
 assert.equal(auth.host,false);
 assert.deepEqual(auth.allowed,[privateRoom.playerId,guest.playerId]);
 const voice=await api('/api/voice/'+privateRoom.code,'GET',null,guest.token);
 assert.equal(voice.status,200);
 assert.equal(voice.enabled,false);
 // No SFU secret in CI; this is intentional and must never affect the game.
 const joined=await api('/api/voice/'+privateRoom.code,'POST',{action:'join'},guest.token);
 assert.equal(joined.status,200);
 assert.equal(joined.enabled,false);
 const active=await api('/api/room/'+privateRoom.code,'GET',null,privateRoom.token);
 assert.equal(active.room.players.length,2);
 assert.equal((await api('/api/room/'+privateRoom.code+'/start','POST',{},privateRoom.token)).room.status,'playing');
 console.log('PASS: private room directory isolation, token authorization, host role and safe voice-disabled fallback.');
}catch(e){console.error(e.stack||e);console.error(logs);process.exitCode=1;}
finally{
 for(const r of rooms)try{await api('/api/room/'+r.code+'/leave','POST',{},r.token);}catch{}
 try{process.kill(-worker.pid,'SIGTERM');}catch{}
}
