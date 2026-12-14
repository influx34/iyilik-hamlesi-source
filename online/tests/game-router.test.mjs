import test from 'node:test';
import assert from 'node:assert/strict';
import {ROOM_ALPHABET,GAME_SERVICES,gameServiceForCode,allocateRoomCode,routeGameRequest,joinGameRoom,createGameRoom,gameRoomDirectory,broadcastGameRequest,adminGameRequest} from '../game-router.mjs';
const origin='https://game.invalid';
function fixture(handler){const calls=[];return {calls,env:{GAMES:{getByName(name){return {async fetch(request){const call={name,request,path:new URL(request.url).pathname};calls.push(call);return handler(call);}};}}}};}
const createRequest=()=>new Request(origin+'/api/rooms',{method:'POST',headers:{'x-ih-protocol':'2','x-ih-room-code':'FORGED'},body:JSON.stringify({name:'Test',settings:{seats:2,count:4,every:1}})});

test('new and legacy code namespaces cover all twelve services with disjoint creation prefixes',()=>{
 const services=new Set();for(let i=0;i<ROOM_ALPHABET.length;i++){
  const name=gameServiceForCode(ROOM_ALPHABET[i]+'AAAAA');
  if(i<8)assert.equal(name,'lobby-v1');else services.add(name);
 }
 assert.equal(services.size,12);assert.equal(GAME_SERVICES.length,13);
 for(let i=0;i<24;i++){
  let first=true;const code=allocateRoomCode(true,count=>{if(first){first=false;return i;}return 0;});
  assert.ok(ROOM_ALPHABET.slice(8).includes(code[0]));assert.ok(GAME_SERVICES.includes(gameServiceForCode(code)));
 }
 assert.equal(allocateRoomCode(false,()=>0),'AAAAAA');assert.equal(gameServiceForCode('j23456'),'lobby-v2-0');
});

test('room HTTP and WebSocket hints route to a new service and fall back only on404',async()=>{
 for(const path of ['/api/room/JAAAAA/action','/api/ws?room=JAAAAA']){
  const f=fixture(({name})=>name==='lobby-v2-0'?Response.json({error:'Missing'},{status:404}):Response.json({legacy:true}));
  const response=await routeGameRequest(f.env,new Request(origin+path,{method:path.includes('/action')?'POST':'GET',...(path.includes('/action')?{body:'{"type":"DRAW"}'}:{})}));
  assert.equal((await response.json()).legacy,true);assert.deepEqual(f.calls.map(call=>call.name),['lobby-v2-0','lobby-v1']);
  if(path.includes('/action'))assert.equal(await f.calls[1].request.text(),'{"type":"DRAW"}');
 }
 for(const status of [401,403,409,429,500,503]){
  const f=fixture(()=>Response.json({error:'Expected'},{status}));assert.equal((await routeGameRequest(f.env,new Request(origin+'/api/room/JAAAAA'))).status,status);assert.equal(f.calls.length,1);
 }
 const bare=fixture(()=>Response.json({ok:true}));await routeGameRequest(bare.env,new Request(origin+'/api/ws'));assert.equal(bare.calls[0].name,'lobby-v1');
});

test('new creation probes existing legacy room codes and retries collisions without overwriting room hints',async()=>{
 const codes=['JAAAAA','KAAAAA','LAAAAA'];let next=0;
 const f=fixture(async({name,path,request})=>{
  if(path.endsWith('/code-exists')){assert.equal(name,'lobby-v1');return Response.json({exists:(await request.json()).code==='JAAAAA'});}
  assert.notEqual(request.headers.get('x-ih-room-code'),'FORGED');assert.equal(await request.json().then(body=>body.name),'Test');
  return request.headers.get('x-ih-room-code')==='KAAAAA'?Response.json({error:'Collision'},{status:409}):Response.json({ok:true},{status:201});
 });
 assert.equal((await createGameRoom(f.env,createRequest(),{nextCode:()=>codes[next++]})).status,201);
 assert.equal(f.calls.filter(call=>call.path.endsWith('/code-exists')).length,3);assert.equal(f.calls.filter(call=>call.path==='/api/rooms').length,2);
 assert.equal(f.calls.at(-1).name,gameServiceForCode('LAAAAA'));
});

test('creation retries exactly five times for capacity/collisions and propagates other errors',async()=>{
 for(const status of [409,429]){
  const f=fixture(({path})=>path.endsWith('/code-exists')?Response.json({exists:false}):Response.json({error:'Full'},{status}));
  assert.equal((await createGameRoom(f.env,createRequest(),{nextCode:()=> 'JAAAAA'})).status,status);assert.equal(f.calls.filter(call=>call.path==='/api/rooms').length,5);
 }
 const invalid=fixture(({path})=>path.endsWith('/code-exists')?Response.json({exists:false}):Response.json({error:'Invalid settings'},{status:400}));
 assert.equal((await createGameRoom(invalid.env,createRequest(),{nextCode:()=> 'JAAAAA'})).status,400);assert.equal(invalid.calls.length,2);
 const legacy=fixture(({name,request})=>{assert.equal(name,'lobby-v1');assert.equal(request.headers.get('x-ih-room-code')[0],'A');return Response.json({ok:true},{status:201});});
 assert.equal((await createGameRoom(legacy.env,createRequest(),{protocol2:false,nextCode:()=> 'AAAAAA'})).status,201);assert.equal(legacy.calls.length,1);
});

test('creation provider failures return bounded JSON503 without allocating another room',async()=>{
 for(const failProbe of [true,false]){
  const f=fixture(({path})=>{if(path.endsWith('/code-exists')&&!failProbe)return Response.json({exists:false});throw Error('Provider unavailable');});
  const response=await createGameRoom(f.env,createRequest(),{nextCode:()=> 'JAAAAA'});
  assert.equal(response.status,503);assert.equal(typeof (await response.json()).error,'string');assert.equal(f.calls.length,failProbe?1:2);
 }
});

test('directories aggregate all thirteen services and identity refresh fans out to every service',async()=>{
 const f=fixture(({name})=>Response.json({rooms:[{code:ROOM_ALPHABET[GAME_SERVICES.indexOf(name)]+'AAAAA',createdAt:GAME_SERVICES.indexOf(name)}]}));
 const rooms=(await (await gameRoomDirectory(f.env,origin)).json()).rooms;assert.equal(rooms.length,13);assert.equal(f.calls.length,13);assert.equal(rooms[0].createdAt,12);
 const fanout=fixture(async({request})=>{assert.deepEqual(await request.json(),{accountId:'private',username:'Renamed'});return Response.json({ok:true});});
 assert.equal((await broadcastGameRequest(fanout.env,new Request(origin+'/api/internal/account-identity',{method:'POST',body:JSON.stringify({accountId:'private',username:'Renamed'})}))).status,200);
 assert.deepEqual(fanout.calls.map(call=>call.name),GAME_SERVICES);
 const admin=fixture(({path})=>Response.json(path.endsWith('/rooms')?{rooms:[]}:{ok:true}));
 assert.equal((await adminGameRequest(admin.env,origin,'rooms')).status,200);assert.equal(admin.calls.length,13);
 await adminGameRequest(admin.env,origin,'refresh-accounts');assert.equal(admin.calls.length,26);
});

test('admin code-directed actions preserve legacy fallback and fanout failures never become silent success',async()=>{
 const f=fixture(({name})=>Response.json(name==='lobby-v2-0'?{error:'Missing'}:{ok:true},{status:name==='lobby-v2-0'?404:200}));
 assert.equal((await adminGameRequest(f.env,origin,'kick',{code:'JAAAAA',playerId:'p1'})).status,200);assert.deepEqual(f.calls.map(call=>call.name),['lobby-v2-0','lobby-v1']);
 const failed=fixture(({name})=>Response.json({error:'Unavailable'},{status:name==='lobby-v2-3'?503:200}));
 assert.equal((await broadcastGameRequest(failed.env,new Request(origin+'/api/internal/admin/refresh-accounts',{method:'POST',body:'{}'}))).status,503);assert.equal(failed.calls.length,13);
});

test('old clients can join original rooms with any prefix but cannot create unreachable new-shard seats',async()=>{
 const oldRequest=()=>new Request(origin+'/api/room/JAAAAA/join',{method:'POST',body:JSON.stringify({name:'Old client'})});
 const existing=fixture(({name})=>{assert.equal(name,'lobby-v1');return Response.json({ok:true},{status:201});});
 assert.equal((await joinGameRoom(existing.env,oldRequest())).status,201);assert.equal(existing.calls.length,1);
 const missing=fixture(({name})=>{assert.equal(name,'lobby-v1');return Response.json({error:'Missing'},{status:404});});
 const denied=await joinGameRoom(missing.env,oldRequest());assert.equal(denied.status,409);assert.equal((await denied.json()).refreshRequired,true);assert.equal(missing.calls.length,1);
 const current=fixture(({name})=>{assert.equal(name,'lobby-v2-0');return Response.json({ok:true},{status:201});});
 const request=oldRequest(),headers=new Headers(request.headers);headers.set('x-ih-protocol','2');
 assert.equal((await joinGameRoom(current.env,new Request(request,{headers}))).status,201);
});

test('POST legacy fallback replays independent bodies even when the primary never consumes its incoming stream',async()=>{
 let pulls=0;
 const body=new ReadableStream({pull(controller){pulls++;controller.enqueue(new TextEncoder().encode('{"type":"DRAW"}'));controller.close();}});
 const f=fixture(async({name,request})=>{
  if(name==='lobby-v2-0')return Response.json({error:'Missing'},{status:404});
  assert.equal(await request.text(),'{"type":"DRAW"}');return Response.json({ok:true});
 });
 const response=await routeGameRequest(f.env,new Request(origin+'/api/room/JAAAAA/action',{method:'POST',body,duplex:'half'}));
 assert.equal(response.status,200);assert.equal(pulls,1);assert.equal(await f.calls[0].request.text(),'{"type":"DRAW"}');
});

test('buffered fallback input enforces game UTF16/body bounds without reading unbounded streams',async()=>{
 for(const value of ['x'.repeat(3501),'😀'.repeat(1751)]){
  const f=fixture(()=>{throw Error('Oversized input must not reach a service');});
  assert.equal((await routeGameRequest(f.env,new Request(origin+'/api/room/JAAAAA/action',{method:'POST',body:value}))).status,400);assert.equal(f.calls.length,0);
 }
 let canceled=false;
 const stream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(14001));},cancel(){canceled=true;}});
 const f=fixture(()=>Response.json({ok:true}));
 assert.equal((await routeGameRequest(f.env,new Request(origin+'/api/room/JAAAAA/action',{method:'POST',body:stream,duplex:'half'}))).status,400);assert.equal(canceled,true);assert.equal(f.calls.length,0);
 const exact=fixture(()=>Response.json({ok:true}));assert.equal((await routeGameRequest(exact.env,new Request(origin+'/api/room/JAAAAA/action',{method:'POST',body:'😀'.repeat(1750)}))).status,200);
});

test('fanout bounds connection concurrency and consumes every response before starting more services',async()=>{
 let active=0,maxActive=0,reads=0;
 const f=fixture(async({request})=>{
  active++;maxActive=Math.max(maxActive,active);if(active>4)throw Error('Connection limit');
  assert.deepEqual(await request.json(),{accountId:'private',username:'Renamed'});
  const response=Response.json({ok:true}),read=response.arrayBuffer.bind(response);
  response.arrayBuffer=async()=>{reads++;try{return await read();}finally{active--;}};return response;
 });
 const response=await broadcastGameRequest(f.env,new Request(origin+'/api/internal/account-identity',{method:'POST',body:JSON.stringify({accountId:'private',username:'Renamed'})}));
 assert.equal(response.status,200);assert.ok(maxActive<=4);assert.equal(reads,13);assert.equal(active,0);
});

test('legacy early rejection receives a fully drained independent mutation body',async()=>{
 let drained=false;
 const stream=new ReadableStream({pull(controller){controller.enqueue(new TextEncoder().encode('{"type":"DRAW"}'));controller.close();drained=true;}});
 const f=fixture(({name})=>{assert.equal(name,'lobby-v1');assert.equal(drained,true);return Response.json({error:'Unauthorized'},{status:401});});
 const response=await routeGameRequest(f.env,new Request(origin+'/api/room/AAAAAA/action',{method:'POST',body:stream,duplex:'half'}));
 assert.equal(response.status,401);assert.equal(await f.calls[0].request.text(),'{"type":"DRAW"}');
});
