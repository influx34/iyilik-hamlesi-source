// Room-code routing uses additional instances of the existing GameRoom class.
// Original rooms stay in lobby-v1 regardless of prefix and remain reachable.
export const ROOM_ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const LEGACY_GAME_SERVICE='lobby-v1';
export const GAME_SHARD_COUNT=12;
export const GAME_SERVICES=Object.freeze([LEGACY_GAME_SERVICE,...Array.from({length:GAME_SHARD_COUNT},(_,index)=>'lobby-v2-'+index)]);
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const unavailable=()=>json({error:'Oda hizmetine şu anda ulaşılamıyor. Yeniden deneyin.'},503);
const oversized=()=>json({error:'İstek boyutu çok büyük.'},400);
async function boundedGameBody(request){
 const reader=request.body?.getReader();if(!reader)return {body:new Uint8Array()};
 const chunks=[];let length=0;
 try{
  while(true){
   const part=await reader.read();if(part.done)break;
   length+=part.value.byteLength;
   if(length>14000){await reader.cancel();return {error:oversized()};}
   chunks.push(part.value);
  }
  const body=new Uint8Array(length);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.byteLength;}
  return new TextDecoder().decode(body).length>3500?{error:oversized()}:{body};
 }catch{return {error:unavailable()};}finally{reader.releaseLock();}
}
async function discardResponse(response){try{await response.body?.cancel();}catch{/* The returned404 already establishes that no room operation ran. */}}
async function requestCopies(request){
 if(['GET','HEAD'].includes(request.method))return {copy:()=>request.clone()};
 const buffered=await boundedGameBody(request);if(buffered.error)return buffered;
 const headers=new Headers(request.headers);headers.delete('content-length');
 return {copy:()=>new Request(request.url,{method:request.method,headers:new Headers(headers),body:buffered.body.slice(0)})};
}
export function gameServiceForCode(code){
 const index=ROOM_ALPHABET.indexOf(String(code||'').toUpperCase()[0]);
 return index<8?LEGACY_GAME_SERVICE:'lobby-v2-'+((index-8)%GAME_SHARD_COUNT);
}
export function roomCodeFromRequest(request){
 const url=new URL(request.url),match=/^\/api\/room\/([A-Z2-9]{6})(?:\/|$)/i.exec(url.pathname);
 return match?match[1].toUpperCase():url.pathname==='/api/ws'?url.searchParams.get('room')?.toUpperCase()||null:null;
}
export async function routeGameRequest(env,request,code=roomCodeFromRequest(request)){
 const primary=code?gameServiceForCode(code):LEGACY_GAME_SERVICE;
 // An early rejection can leave the request body unread even without fallback.
 // Never tee incoming mutation streams across a Durable Object boundary.
 const replay=await requestCopies(request);if(replay.error)return replay.error;const {copy}=replay;
 let response;try{response=await env.GAMES.getByName(primary).fetch(copy());}catch{return unavailable();}
 // Only a missing room/operation permits fallback. Authorization failures and
 // provider errors must retain their original meaning and never be retried.
 if(primary!==LEGACY_GAME_SERVICE&&response.status===404){
  await discardResponse(response);
  try{return await env.GAMES.getByName(LEGACY_GAME_SERVICE).fetch(copy());}catch{return unavailable();}
 }
 return response;
}
export async function joinGameRoom(env,request){
 const code=roomCodeFromRequest(request);
 if(request.headers.get('x-ih-protocol')==='2'||gameServiceForCode(code)===LEGACY_GAME_SERVICE)return routeGameRequest(env,request,code);
 // Old clients authenticate bare WebSockets only against lobby-v1. Preserve
 // original rooms with any prefix, but never admit them into an unreachable
 // new-shard seat before the client refreshes its game code.
 const replay=await requestCopies(request);if(replay.error)return replay.error;
 let response;try{response=await env.GAMES.getByName(LEGACY_GAME_SERVICE).fetch(replay.copy());}catch{return unavailable();}
 if(response.status!==404)return response;await discardResponse(response);
 return json({error:'Bu oda için oyunu yenilemen gerekiyor.',refreshRequired:true},409);
}
async function allGameResponses(env,request){
 const replay=await requestCopies(request);if(replay.error)return {error:replay.error};
 const results=new Array(GAME_SERVICES.length);let next=0;
 // Read each small trusted response eagerly, with at most four active calls.
 // Unconsumed response bodies must not occupy provider connection slots while
 // the remaining services are still waiting to start.
 await Promise.all(Array.from({length:4},async()=>{
  while(next<GAME_SERVICES.length){
   const index=next++;
   try{
    const response=await env.GAMES.getByName(GAME_SERVICES[index]).fetch(replay.copy()),body=await response.arrayBuffer();
    results[index]={status:'fulfilled',value:new Response([204,205,304].includes(response.status)?null:body,{status:response.status,headers:new Headers(response.headers)})};
   }catch(reason){results[index]={status:'rejected',reason};}
  }
 }));
 const rejected=results.find(result=>result.status==='rejected');if(rejected)return {error:unavailable()};
 const responses=results.map(result=>result.value),failed=responses.find(response=>!response.ok);
 return failed?{error:failed}:{responses};
}
export async function broadcastGameRequest(env,request){
 const result=await allGameResponses(env,request);return result.error||json({ok:true});
}
export async function gameRoomDirectory(env,origin,admin=false){
 const request=new Request(origin+(admin?'/api/internal/admin/rooms':'/api/rooms'),admin?{method:'POST',body:'{}'}:{});
 const result=await allGameResponses(env,request);if(result.error)return result.error;
 try{
  const pages=await Promise.all(result.responses.map(response=>response.json()));
  if(pages.some(page=>!Array.isArray(page.rooms)))return unavailable();
  const rooms=[...new Map(pages.flatMap(page=>page.rooms).map(room=>[room.code,room])).values()];
  rooms.sort((a,b)=>b.createdAt-a.createdAt||String(a.code).localeCompare(String(b.code)));
  return json({rooms});
 }catch{return unavailable();}
}
export async function adminGameRequest(env,origin,action,input={}){
 if(action==='rooms')return gameRoomDirectory(env,origin,true);
 const request=new Request(origin+'/api/internal/admin/'+action,{method:'POST',body:JSON.stringify(input)});
 return action==='refresh-accounts'?broadcastGameRequest(env,request):routeGameRequest(env,request,input.code);
}
function randomIndex(count){
 const limit=256-256%count,byte=new Uint8Array(1);do{crypto.getRandomValues(byte);}while(byte[0]>=limit);return byte[0]%count;
}
export function allocateRoomCode(protocol2,index=randomIndex){
 const first=protocol2?ROOM_ALPHABET.slice(8):ROOM_ALPHABET.slice(0,8);
 return first[index(first.length)]+Array.from({length:5},()=>ROOM_ALPHABET[index(ROOM_ALPHABET.length)]).join('');
}
export async function createGameRoom(env,request,{protocol2=request.headers.get('x-ih-protocol')==='2',nextCode=allocateRoomCode}={}){
 const replay=await requestCopies(request);if(replay.error)return replay.error;
 let last=null;
 for(let attempt=0;attempt<5;attempt++){
  const code=nextCode(protocol2);
  if(protocol2){
   let probe;try{probe=await env.GAMES.getByName(LEGACY_GAME_SERVICE).fetch(new Request(new URL('/api/internal/admin/code-exists',request.url),{method:'POST',body:JSON.stringify({code})}));}catch{return unavailable();}
   if(!probe.ok)return probe;
   let result;try{result=await probe.json();}catch{return unavailable();}
   if(typeof result.exists!=='boolean')return unavailable();
   if(result.exists){last=json({error:'Oda kodu kullanımda. Yeniden deneyin.'},409);continue;}
  }
  const headers=new Headers(request.headers);headers.delete('content-length');headers.set('x-ih-room-code',code);
  try{last=await env.GAMES.getByName(protocol2?gameServiceForCode(code):LEGACY_GAME_SERVICE).fetch(new Request(replay.copy(),{headers}));}catch{return unavailable();}
  if(![409,429].includes(last.status))return last;
  if(attempt<4)await discardResponse(last);
 }
 return last||json({error:'Aktif oda sınırı dolu. Biraz sonra yeniden deneyin.'},429);
}
