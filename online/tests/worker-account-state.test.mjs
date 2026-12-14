// Exercise the actual worker methods with in-memory Durable Object I/O.
// Only the Cloudflare platform base class and its JSON module loading are
// adapted for Node; game, moderation, serialization and upkeep code are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {makeRoom,startRoom} from '../core.mjs';
import {addMember} from '../membership.mjs';
import {beginAccountGame} from '../account-game-events.mjs';
import BaseEngine from '../../src/engine.js';
import data from '../../src/data.json' with {type:'json'};

const hooks=registerHooks({
 resolve(specifier,context,next){
  if(specifier==='cloudflare:workers')return {url:'data:text/javascript,export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env;}}',shortCircuit:true};
  return next(specifier,context);
 },
 load(url,context,next){
  const result=next(url,context);
  if(url.endsWith('/online/worker.mjs'))return {...result,source:result.source.toString().replace("import data from '../src/data.json';","import data from '../src/data.json' with {type:'json'};")};
  return result;
 }
});
const {default:worker,GameRoom}=await import('../worker.mjs');hooks.deregister();
const engine=BaseEngine.createEngine(data,()=>0);

function socket(room,member){return {
 readyState:1,attachment:{code:room.code,playerId:member.id,token:member.token},messages:[],
 deserializeAttachment(){return this.attachment;},serializeAttachment(value){this.attachment=value;},
 send(value){this.messages.push(JSON.parse(value));},close(){this.readyState=3;}
};}
function fixture({playing=false,bot=false}={}){
 const now=Date.now(),settings={seats:bot?4:3,count:bot?8:6,every:1};
 const room=makeRoom({code:'TEST34',token:'a'.repeat(64),name:'Original',accountId:'original',avatarId:1,settings,now});
 addMember(room,{token:'b'.repeat(64),name:'Other',accountId:'other',avatarId:2,now});
 addMember(room,{token:'c'.repeat(64),name:'Guest',now});
 if(bot){const player=addMember(room,{token:null,name:'Bot',now});player.bot=true;delete player.reconnectUntil;}
 for(const player of room.players)delete player.reconnectUntil;
 if(playing){startRoom(room,'a'.repeat(64),engine,now);beginAccountGame(room,now);}
 const records=new Map([
  ['original',{id:'original',username:'Original',avatar_id:1,suspended_until:0}],
  ['other',{id:'other',username:'Other',avatar_id:2,suspended_until:0}]
 ]);
 const database={bulk:0,actor:0,roles:0,failBulk:false,failActor:false,failRoles:false},roleRecords=new Map();
 const db={prepare(sql){return {async all(){database.roles++;if(database.failRoles)throw Error('Database unavailable');return {results:[...roleRecords].map(([account_id,role])=>({account_id,role}))};},bind(...ids){return {
  async all(){database.bulk++;if(database.failBulk)throw Error('Database unavailable');return {results:structuredClone(ids.flatMap(id=>records.has(id)?[records.get(id)]:[]))};},
  async first(){database.actor++;if(database.failActor)throw Error('Database unavailable');return structuredClone(records.get(ids[0])||null);}
 };}};}};
 const sockets=room.players.filter(player=>!player.bot).map(player=>socket(room,player)),saved=new Map();
 const service=Object.assign(Object.create(GameRoom.prototype),{
  rooms:new Map([[room.code,room]]),adminRoles:new Map(),roleRefreshAt:0,accountDb:db,queue:Promise.resolve(),
  ctx:{getWebSockets:()=>sockets,storage:{
   async put(key,value){saved.set(key,structuredClone(value));},async delete(key){saved.delete(key);},
   async setAlarm(){},async deleteAlarm(){}
  }}
 });
 const call=(path,method='GET',body,token='b'.repeat(64))=>service.fetch(new Request('https://game.invalid'+path,{
  method,headers:{authorization:'Bearer '+token},...(body===undefined?{}:{body:JSON.stringify(body)})
 }));
 return {room,service,records,database,roleRecords,sockets,saved,call};
}

test('actual worker strips private chat evidence from HTTP acknowledgements, socket events and snapshots',async()=>{
 const f=fixture(),response=await f.call('/api/room/TEST34/chat','POST',{text:'Hello'}),ack=await response.json();
 assert.equal(response.status,200);assert.equal(f.room.chat[0].senderAccountId,'other');
 assert.equal(f.saved.get('room:TEST34').chat[0].senderAccountId,'other');
 assert.equal('senderAccountId' in ack.message,false);
 for(const ws of f.sockets){
  const packet=ws.messages.find(message=>message.type==='chat');assert.ok(packet);
  assert.equal('senderAccountId' in packet.message,false);
 }
 const snapshot=await (await f.call('/api/room/TEST34')).json();
 assert.equal('senderAccountId' in snapshot.room.chat[0],false);
 assert.equal('senderAccountId' in f.service.snap(f.room).chat[0],false);
 const evidence=await (await f.call('/api/internal/admin/report-evidence','POST',{code:'TEST34',reporterId:'original',messageId:ack.message.id})).json();
 assert.equal(evidence.accountId,'other');
});

test('actual upkeep disconnects a suspended lobby host and leaves bot, guest and other user intact',async()=>{
 const f=fixture({bot:true}),other=structuredClone(f.room.players.slice(1));
 f.records.get('original').suspended_until=Date.now()+60000;
 await f.service.upkeep();
 assert.deepEqual(f.room.players,other);assert.equal(f.room.hostId,'p1');
 assert.equal(f.sockets[0].readyState,3);assert.deepEqual(f.sockets[0].attachment,{});
 assert.ok(f.sockets[0].messages.some(message=>message.type==='left'));
 assert.equal((await f.call('/api/room/TEST34/action','POST',{type:'DRAW'},'a'.repeat(64))).status,401);
 assert.equal((await f.call('/api/room/TEST34/leave','POST',{},'a'.repeat(64))).status,401);
});

test('actual upkeep suspension preserves active game scores while revoking its old socket and token',async()=>{
 const f=fixture({playing:true}),game=structuredClone(f.room.game),other=structuredClone(f.room.players.slice(1));
 f.records.get('original').suspended_until=Date.now()+60000;
 await f.service.upkeep();
 assert.deepEqual(f.room.game,game);assert.deepEqual(f.room.players.slice(1),other);
 assert.equal(f.room.players[0].bot,true);assert.equal(f.room.players[0].adminRemoved,true);
 assert.equal(f.room.players[0].token,null);assert.equal(f.room.players[0].leftDuringMatch,false);
 assert.equal(f.sockets[0].readyState,3);assert.equal(f.sockets[1].readyState,1);
 assert.equal(f.room.accountGame.penalized.length,0);
});

test('actual upkeep repairs canonical names in active engine and profile snapshots after missed sync',async()=>{
 const f=fixture({playing:true});f.records.get('original').username='Renamed';f.records.get('original').avatar_id=7;
 await f.service.upkeep();
 assert.equal(f.room.players[0].name,'Renamed');assert.equal(f.room.game.players[0].name,'Renamed');
 const snapshot=f.service.snap(f.room);
 assert.equal(snapshot.players[0].name,'Renamed');assert.equal(snapshot.players[0].avatarId,7);
 assert.equal(snapshot.players[1].name,'Other');assert.equal(snapshot.players[2].name,'Guest');
 assert.equal(f.saved.get('room:TEST34').game.players[0].name,'Renamed');
});

test('public creation boundary removes forged trusted routing and account headers for both protocols',async()=>{
 for(const protocol of ['1','2']){
  const requests=[],env={GAMES:{getByName(name){return {async fetch(request){
   if(new URL(request.url).pathname.endsWith('/code-exists'))return Response.json({exists:false});
   requests.push({name,request});return Response.json({ok:true},{status:201});
  }};}}};
  const result=await worker.fetch(new Request('https://game.invalid/api/rooms',{
   method:'POST',headers:{origin:'https://game.invalid','x-ih-protocol':protocol,'x-ih-room-code':'FORGED','x-ih-account-id':'forged-user','x-ih-account-avatar':'8'},
   body:JSON.stringify({name:'Guest',settings:{seats:2,count:4,every:1},accountId:'forged-user'})
  }),env);
  assert.equal(result.status,201);assert.equal(requests.length,1);
  const {name,request}=requests[0],code=request.headers.get('x-ih-room-code');
  assert.equal(code.length,6);assert.notEqual(code,'FORGED');assert.equal(request.headers.get('x-ih-account-id'),null);assert.equal(request.headers.get('x-ih-account-avatar'),null);
  assert.equal(request.headers.get('cookie'),null);assert.equal('accountId' in await request.json(),false);
  if(protocol==='1'){assert.equal(name,'lobby-v1');assert.ok('ABCDEFGH'.includes(code[0]));}else{assert.ok(name.startsWith('lobby-v2-'));assert.ok(!'ABCDEFGH'.includes(code[0]));}
 }
});

test('missing WebSocket room hints return404 before upgrade and authentication cannot change its hinted room',async()=>{
 const f=fixture();
 const missing=await f.service.fetch(new Request('https://game.invalid/api/ws?room=AAAAAA',{headers:{upgrade:'websocket'}}));
 assert.equal(missing.status,404);
 const ws=socket(f.room,f.room.players[0]);ws.attachment={hint:'AAAAAA'};
 await f.service.webSocketMessage(ws,JSON.stringify({type:'auth',code:f.room.code,token:f.room.players[0].token}));
 assert.equal(ws.readyState,3);assert.ok(ws.messages.some(message=>message.type==='error'&&message.terminal));
 assert.equal(f.room.players[0].token,'a'.repeat(64));
});

test('public internal administrative fanout stays inaccessible and voice membership uses room routing',async()=>{
 const calls=[],voiceRequests=[],env={GAMES:{getByName(name){return {async fetch(request){calls.push({name,path:new URL(request.url).pathname});return Response.json({id:'p0',allowed:['p0'],identities:{p0:'a'.repeat(64)},name:'Guest',host:true,inviteOnly:true});}};}},VOICES:{getByName(){return {async fetch(request){voiceRequests.push(request);return Response.json({enabled:false});}};}}};
 assert.equal((await worker.fetch(new Request('https://game.invalid/api/internal/admin/rooms',{method:'POST',body:'{}'}),env)).status,404);assert.equal(calls.length,0);
 assert.equal((await worker.fetch(new Request('https://game.invalid/api/voice/JAAAAA',{headers:{authorization:'Bearer '+'a'.repeat(64),'x-voice-identities':JSON.stringify({p0:'f'.repeat(64)}),'x-voice-player':'p9'}}),env)).status,200);
 assert.equal(calls[0].name,'lobby-v2-0');assert.equal(calls[0].path,'/api/internal/voice-auth');
 assert.deepEqual(JSON.parse(voiceRequests[0].headers.get('x-voice-identities')),{p0:'a'.repeat(64)});assert.equal(voiceRequests[0].headers.get('x-voice-player'),'p0');
});

test('voice membership fingerprints are cached privately, never public, and change when a lobby seat is replaced',async()=>{
 const f=fixture(),request=token=>new Request('https://game.invalid/api/internal/voice-auth',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify({code:f.room.code})});
 const first=await (await f.service.fetch(request('b'.repeat(64)))).json();assert.equal(Object.keys(first.identities).length,3);
 assert.ok(Object.values(first.identities).every(value=>/^[a-f0-9]{64}$/.test(value)));
 assert.equal(f.room.players[0].voiceIdentity,first.identities.p0);assert.ok(!JSON.stringify(first).includes('a'.repeat(64)));
 const repeated=await (await f.service.fetch(request('b'.repeat(64)))).json();assert.deepEqual(repeated.identities,first.identities);
 const publicVoice=await (await f.call('/api/room/TEST34/voice-auth')).json();assert.equal('identities' in publicVoice,false);
 assert.ok(!JSON.stringify(f.service.snap(f.room)).includes('voiceIdentity'));
 await f.call('/api/room/TEST34/leave','POST',{},'a'.repeat(64));addMember(f.room,{name:'Replacement',token:'d'.repeat(64),now:Date.now()});
 const replaced=await (await f.service.fetch(request('b'.repeat(64)))).json();assert.notEqual(replaced.identities.p0,first.identities.p0);
 assert.equal((await f.service.fetch(request('a'.repeat(64)))).status,401);
 const inaccessible=await worker.fetch(new Request('https://game.invalid/api/internal/voice-auth',{method:'POST',body:JSON.stringify({code:f.room.code})}),{});assert.equal(inaccessible.status,404);
});

test('read-only snapshots and voice membership share a one-second account view without duplicate actor queries',async()=>{
 const f=fixture();
 assert.equal((await f.call('/api/room/TEST34')).status,200);assert.equal(f.database.bulk,1);assert.equal(f.database.actor,0);
 for(const path of ['/api/room/TEST34','/api/room/TEST34/social-auth','/api/room/TEST34/voice-auth'])assert.equal((await f.call(path)).status,200);
 const membership=new Request('https://game.invalid/api/internal/voice-auth',{method:'POST',headers:{authorization:'Bearer '+'b'.repeat(64)},body:JSON.stringify({code:f.room.code,strict:false})});
 assert.equal((await f.service.fetch(membership)).status,200);assert.equal(f.database.bulk,1);assert.equal(f.database.actor,0);
 f.service.accountView.expiresAt=Date.now()-1;assert.equal((await f.call('/api/room/TEST34')).status,200);assert.equal(f.database.bulk,2);
});

test('strict game mutation rejects fresh account suspension and deletion even when bulk metadata is still cached',async()=>{
 for(const action of ['suspend','delete']){
  const f=fixture();await f.call('/api/room/TEST34');
  if(action==='suspend')f.records.get('other').suspended_until=Date.now()+60000;else f.records.delete('other');
  const result=await f.call('/api/room/TEST34/chat','POST',{text:'Must be denied'});
  assert.equal(result.status,401);assert.equal(f.database.bulk,1);assert.equal(f.database.actor,1);
  assert.equal(f.sockets[1].readyState,3);assert.ok(!f.room.chat?.length);
 }
});

test('fresh mute denies chat while leaving ordinary gameplay and read-only membership available',async()=>{
 const f=fixture();await f.call('/api/room/TEST34');f.records.get('other').muted_until=Date.now()+60000;
 assert.equal((await f.call('/api/room/TEST34/chat','POST',{text:'Must be denied'})).status,403);assert.equal(f.database.actor,1);
 assert.equal((await f.call('/api/room/TEST34')).status,200);assert.equal(f.sockets[1].readyState,1);assert.ok(!f.room.chat?.length);
});

test('strict private voice writes and new socket authentication check account existence independently of the bulk cache',async()=>{
 for(const kind of ['voice','socket']){
  const f=fixture();await f.call('/api/room/TEST34');f.records.delete('other');
  if(kind==='voice'){
   const response=await f.service.fetch(new Request('https://game.invalid/api/internal/voice-auth',{method:'POST',headers:{authorization:'Bearer '+'b'.repeat(64)},body:JSON.stringify({code:f.room.code,strict:true})}));
   assert.equal(response.status,401);
  }else{
   const ws=socket(f.room,f.room.players[1]);ws.attachment={hint:f.room.code};await f.service.webSocketMessage(ws,JSON.stringify({type:'auth',code:f.room.code,token:'b'.repeat(64)}));
   assert.equal(ws.readyState,3);assert.ok(ws.messages.some(message=>message.type==='error'&&message.terminal));
  }
  assert.equal(f.database.actor,1);assert.equal(f.database.bulk,1);
 }
});

test('forced administrative refresh invalidates fresh cached metadata and disconnects suspended or deleted accounts immediately',async()=>{
 for(const action of ['suspend','delete']){
  const f=fixture();await f.call('/api/room/TEST34');
  if(action==='suspend')f.records.get('other').suspended_until=Date.now()+60000;else f.records.delete('other');
  const result=await f.service.fetch(new Request('https://game.invalid/api/internal/admin/refresh-accounts',{method:'POST',body:'{}'}));
  assert.equal(result.status,200);assert.equal(f.database.bulk,2);assert.equal(f.sockets[1].readyState,3);
 }
});

test('new membership IDs refresh the exact cache key and are not mistaken for deleted accounts',async()=>{
 const f=fixture();await f.call('/api/room/TEST34');
 const second=makeRoom({code:'OTHER2',token:'e'.repeat(64),name:'NewAccount',accountId:'new-account',avatarId:4,settings:{seats:2,count:4,every:1},now:Date.now()});
 f.records.set('new-account',{id:'new-account',username:'NewAccount',avatar_id:4,suspended_until:0});f.service.rooms.set(second.code,second);
 await f.service.upkeep();assert.equal(f.database.bulk,2);assert.equal(second.players[0].accountId,'new-account');assert.equal(second.players[0].name,'NewAccount');
});

test('expired bulk and strict actor database failures fail closed instead of serving stale metadata',async()=>{
 const f=fixture();await f.call('/api/room/TEST34');f.service.accountView.expiresAt=Date.now()-1;f.database.failBulk=true;
 assert.equal((await f.call('/api/room/TEST34')).status,503);assert.equal(f.service.accountView,null);
 f.database.failBulk=false;await f.call('/api/room/TEST34');f.database.failActor=true;
 assert.equal((await f.call('/api/room/TEST34/chat','POST',{text:'Must be denied'})).status,503);assert.ok(!f.room.chat?.length);
});

test('trusted identity updates invalidate cached canonical names before applying their committed replacement',async()=>{
 const f=fixture();await f.call('/api/room/TEST34');f.records.get('other').username='Renamed';
 const response=await f.service.fetch(new Request('https://game.invalid/api/internal/account-identity',{method:'POST',body:JSON.stringify({accountId:'other',username:'Renamed'})}));
 assert.equal(response.status,200);assert.equal(f.service.accountView,null);assert.equal(f.room.players[1].name,'Renamed');
 await f.call('/api/room/TEST34');assert.equal(f.database.bulk,2);assert.equal(f.room.players[1].name,'Renamed');
});

test('old public directories stay legacy-only while protocol2 directories aggregate all services',async()=>{
 for(const protocol of [null,'2']){
  const seen=[],env={GAMES:{getByName(name){return {async fetch(){seen.push(name);return Response.json({rooms:[]});}};}}};
  const response=await worker.fetch(new Request('https://game.invalid/api/rooms',{headers:protocol?{'x-ih-protocol':protocol}:{}}),env);
  assert.equal(response.status,200);assert.equal(seen.length,protocol?13:1);if(!protocol)assert.equal(seen[0],'lobby-v1');
 }
});

test('initial role-provider failures report unavailable rather than an invalid game request',async()=>{
 const f=fixture();f.database.failRoles=true;assert.equal((await f.call('/api/room/TEST34')).status,503);assert.equal(f.database.bulk,0);
});

test('tagged rooms enumerate only their socket group while legacy rooms keep full socket compatibility',async()=>{
 const f=fixture(),foreign=socket({...f.room,code:'OTHER2'},f.room.players[0]),seen=[];
 const all=[...f.sockets,foreign];f.service.ctx.getWebSockets=tag=>{seen.push(tag);return tag?all.filter(ws=>ws.deserializeAttachment().code===tag):all;};
 f.room.socketRoutingVersion=2;assert.equal(f.service.connected(f.room.code).length,3);assert.ok(seen.every(tag=>tag===f.room.code));
 seen.length=0;f.service.broadcast(f.room.code);assert.ok(seen.every(tag=>tag===f.room.code));assert.equal(foreign.messages.length,0);
 seen.length=0;await f.call('/api/room/TEST34/chat','POST',{text:'Tagged chat'});assert.ok(seen.every(tag=>tag===f.room.code));assert.equal(foreign.messages.length,0);
 seen.length=0;f.service.closeMemberSockets(f.room.code,'p1');assert.ok(seen.every(tag=>tag===f.room.code));assert.equal(foreign.readyState,1);
 delete f.room.socketRoutingVersion;seen.length=0;f.service.connected(f.room.code);assert.equal(seen[0],undefined);
});

test('only protocol2 room creation persists the tagged-socket routing version',async()=>{
 for(const protocol of [undefined,'2']){
  const f=fixture(),headers={'x-ih-room-code':protocol?'JAAAAA':'AAAAAA',...(protocol?{'x-ih-protocol':protocol}:{})};
  const result=await f.service.fetch(new Request('https://game.invalid/api/rooms',{method:'POST',headers,body:JSON.stringify({name:'New guest',settings:{seats:2,count:4,every:1},private:true})}));
  assert.equal(result.status,201);const body=await result.json();assert.equal(f.service.rooms.get(body.code).socketRoutingVersion,protocol?2:undefined);
 }
});

test('forced and periodic role changes advance affected room revisions so live badges apply',async()=>{
 const f=fixture();f.roleRecords.set('other','moderator');await f.service.upkeep();const first=f.service.snap(f.room);
 f.roleRecords.set('other','admin');
 assert.equal((await f.service.fetch(new Request('https://game.invalid/api/internal/admin/refresh-accounts',{method:'POST',body:'{}'}))).status,200);
 const second=f.service.snap(f.room);assert.equal(second.players[1].role,'admin');assert.ok(second.revision>first.revision);
 f.roleRecords.delete('other');f.service.roleRefreshAt=0;await f.service.upkeep();const third=f.service.snap(f.room);
 assert.equal(third.players[1].role,undefined);assert.ok(third.revision>second.revision);
 assert.ok(f.sockets[1].messages.some(packet=>packet.type==='state'&&packet.room.revision===third.revision));
});
