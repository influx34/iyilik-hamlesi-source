// Actual VoiceRoom control flow with an isolated SFU protocol simulator.
// No network, audio, credentials, browser permissions or live sessions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
const hooks=registerHooks({resolve(specifier,context,next){
 if(specifier==='cloudflare:workers')return {url:'data:text/javascript,export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env;}}',shortCircuit:true};
 return next(specifier,context);
}});
const {VoiceRoom}=await import(process.env.IH_VOICE_MODULE?pathToFileURL(process.env.IH_VOICE_MODULE).href:'../voice-room.mjs');hooks.deregister();
const SDP='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:0\r\n';
const failed=()=>Object.assign(Error('Simulated SFU failure'),{status:502});

function fixture(t,{ids=['p0','p1','p2'],closeFailure=null,partialReceive=false,badPublish=false,uncertainReceive=false,answerFailure=false}={}){
 let clock=1800000000000;const originalNow=Date.now;Date.now=()=>clock;t.after(()=>{Date.now=originalNow;});
 const saved={value:null,alarm:null},leases=new Map(),sessions=new Map(),calls=[],durableIntents=[],identities=Object.fromEntries(ids.map((id,index)=>[id,(index+1).toString(16).repeat(64)]));
 let seq=0,closeAttempts=0,receiverAttempts=0,answers=0;
 const service=Object.assign(Object.create(VoiceRoom.prototype),{
  state:{members:{},blocked:[],revision:0,seq:0,pendingClosures:[]},queue:Promise.resolve(),env:{SFU_APP_ID:"0".repeat(32),SFU_APP_SECRET:'local-simulator-only'},
  ctx:{storage:{async put(key,value){saved.value=structuredClone(value);},async setAlarm(at){saved.alarm=at;},async deleteAlarm(){saved.alarm=null;}}}
 });
 service.sfu=async(path,method='POST',body)=>{
  calls.push({path,method,body:structuredClone(body)});
  if(path==='/sessions/new'){
   assert.equal(method,'POST');assert.equal(body,undefined);
   const sessionId='private-fixture-'+(++seq);sessions.set(sessionId,{tracks:new Map(),remote:false});return {sessionId};
  }
  const match=/^\/sessions\/([^/]+)(\/tracks\/(?:new|close)|\/renegotiate)?$/.exec(path);assert.ok(match,'Known SFU protocol operation');
  const session=sessions.get(decodeURIComponent(match[1]));assert.ok(session,'Allocated target session');
  if(!match[2]){assert.equal(method,'GET');return {tracks:[...session.tracks].map(([mid])=>({mid,status:'active'}))};}
  if(match[2]==='/tracks/new'){
   assert.equal(method,'POST');assert.ok(Array.isArray(body.tracks));
   if(body.tracks[0].location==='local'){
    assert.equal(body.sessionDescription.type,'offer');assert.equal(body.tracks.length,1);
    durableIntents.push(!!(saved.value.members.p0?.publisher||saved.value.members.p1?.publisher));
    const track=body.tracks[0];session.tracks.set(track.mid,{location:'local'});
    return {sessionDescription:{type:'answer',sdp:SDP},...(badPublish?{}:{tracks:[{mid:track.mid,trackName:track.trackName}]})};
   }
   session.remote=true;receiverAttempts++;assert.equal(body.sessionDescription,undefined);
   const tracks=body.tracks.map((track,index)=>{
    assert.equal(track.location,'remote');assert.ok(typeof track.sessionId==='string'&&track.trackName==='mic');
    if(partialReceive&&receiverAttempts===1&&index===1)return {errorCode:'not_found_track_error'};
    const mid=String(index);session.tracks.set(mid,{location:'remote'});return {mid,trackName:track.trackName,sessionId:track.sessionId};
   });
   if(uncertainReceive&&receiverAttempts===1)throw failed();
   return {sessionDescription:{type:'offer',sdp:SDP},requiresImmediateRenegotiation:true,tracks};
  }
  if(match[2]==='/tracks/close'){
   closeAttempts++;assert.equal(method,'PUT');assert.equal(body.force,true);
   if(closeFailure==='request-once'&&closeAttempts===1)throw failed();
   return {tracks:body.tracks.map(({mid},index)=>{
    if(closeFailure==='item-once'&&closeAttempts===1&&index===body.tracks.length-1)return {mid,errorCode:'internal_error'};
    const existed=session.tracks.delete(mid);return existed?{mid}:{mid,errorCode:'close_track_error'};
   })};
  }
  assert.equal(method,'PUT');assert.equal(body.sessionDescription.type,'answer');answers++;
  if(answerFailure&&answers===1)throw failed();
  return {};
 };
 async function call(id,action,payload={},lease=leases.get(id)){
  const response=await service.fetch(new Request('https://voice.internal/',{
   method:action?'POST':'GET',headers:{'x-voice-player':id,'x-voice-name':'Simulator','x-voice-host':id==='p0'?'yes':'no','x-voice-allowed':JSON.stringify(ids),'x-voice-identities':JSON.stringify(identities),...(lease?{'x-voice-lease':lease}:{})},
   ...(action?{body:JSON.stringify({action,...payload})}:{})
  }));
  const data=await response.json();if(action==='join'&&response.ok)leases.set(id,data.lease);
  return {status:response.status,data};
 }
 const ok=async(id,action,payload)=>{const result=await call(id,action,payload);assert.equal(result.status,200,action||'status');return result.data;};
 const publish=async id=>{await ok(id,'join');await ok(id,'publish',{mid:'0',sdp:SDP});await ok(id,'ready');};
 return {service,saved,calls,sessions,leases,identities,durableIntents,call,ok,publish,advance(ms){clock+=ms;},active(remote){return [...sessions.values()].filter(session=>remote===undefined||session.remote===remote).reduce((sum,session)=>sum+session.tracks.size,0);}};
}

test('publishing, readiness, muting, receive/answer and reset follow separate SFU session recipes',async t=>{
 const f=fixture(t);await f.publish('p0');await f.publish('p1');await f.ok('p2','join');
 assert.ok(f.durableIntents.every(Boolean),'Publisher allocation intents must be durable before SFU mutation');
 assert.equal(f.active(false),2);assert.equal((await f.ok('p2')).peers.filter(peer=>peer.hasAudio).length,2);
 await f.ok('p0','mute',{muted:true});assert.equal((await f.ok('p2')).peers.find(peer=>peer.id==='p0').muted,true);
 const received=await f.ok('p2','receive');assert.equal(received.mappings.length,2);assert.equal(f.active(true),2);
 await f.ok('p2','answer',{sdp:SDP});await f.ok('p2','reset-receiver');
 await f.service.alarm();
 assert.equal(f.active(true),0);assert.equal(f.active(false),2);
 const roster=await f.ok('p2');assert.ok(!JSON.stringify(roster).includes('private-fixture-'));assert.ok(!('pendingClosures' in roster));
});

test('request-level close failure keeps durable private cleanup after the last voice member leaves',async t=>{
 const f=fixture(t,{ids:['p0'],closeFailure:'request-once'});await f.publish('p0');await f.ok('p0','leave');
 assert.equal(Object.keys(f.service.state.members).length,0);assert.equal(f.active(),1);
 assert.ok(f.saved.value.pendingClosures.length===1);assert.ok(Number.isFinite(f.saved.alarm));
 await f.service.alarm();assert.equal(f.active(),1);
 f.service.state=structuredClone(f.saved.value);f.advance(6000);await f.service.alarm();
 assert.equal(f.active(),0);assert.equal(f.saved.value.pendingClosures.length,0);assert.equal(f.saved.alarm,null);
});

test('per-track close failures retry only unresolved mids while successful closures stay complete',async t=>{
 const f=fixture(t);await f.publish('p0');await f.publish('p1');await f.ok('p2','join');await f.ok('p2','receive');await f.ok('p2','answer',{sdp:SDP});
 // Fail one item in the upcoming receiver close rather than a publisher close.
 let first=true;const original=f.service.sfu;
 f.service.sfu=async(path,method,body)=>{
  if(first&&path.endsWith('/tracks/close')){first=false;const result=await original(path,method,{...body,tracks:body.tracks.slice(0,1)});return {tracks:[...result.tracks,{mid:body.tracks[1].mid,errorCode:'internal_error'}]};}
  return original(path,method,body);
 };
 await f.ok('p2','reset-receiver');await f.service.alarm();assert.equal(f.active(true),1);assert.equal(f.saved.value.pendingClosures[0].mids.length,1);
 f.advance(6000);await f.service.alarm();assert.equal(f.active(true),0);assert.equal(f.active(false),2);assert.equal(f.saved.value.pendingClosures.length,0);
});

test('partially failed subscription batch closes successfully allocated remote tracks',async t=>{
 const f=fixture(t,{partialReceive:true});await f.publish('p0');await f.publish('p1');await f.ok('p2','join');
 assert.equal((await f.call('p2','receive')).status,502);assert.equal(f.service.state.members.p2.receiver,null);
 await f.service.alarm();
 assert.equal(f.active(true),0);assert.equal(f.active(false),2);
 const retried=await f.ok('p2','receive');assert.equal(retried.mappings.length,2);await f.ok('p2','answer',{sdp:SDP});
});

test('malformed publisher success cannot become discoverable and its allocation is closed',async t=>{
 const f=fixture(t,{badPublish:true});await f.ok('p0','join');
 assert.equal((await f.call('p0','publish',{mid:'0',sdp:SDP})).status,502);await f.service.alarm();assert.equal(f.active(),0);
 assert.equal(f.service.state.members.p0.publisher,null);assert.equal((await f.ok('p0')).peers[0].hasAudio,false);
});

test('uncertain subscription outcome is inspected and remains owned until late-allocation cleanup settles',async t=>{
 const f=fixture(t,{uncertainReceive:true});await f.publish('p0');await f.ok('p2','join');
 assert.equal((await f.call('p2','receive')).status,502);assert.equal(f.service.state.members.p2.receiver,null);
 await f.service.alarm();f.advance(6000);await f.service.alarm();
 assert.equal(f.active(true),0);assert.equal(f.saved.value.pendingClosures.length,1);
 f.advance(31000);await f.service.alarm();assert.equal(f.saved.value.pendingClosures.length,0);assert.equal(f.active(false),1);
});

test('failed answer retires ambiguous receiver; a fresh receiver can recover',async t=>{
 const f=fixture(t,{answerFailure:true});await f.publish('p0');await f.ok('p2','join');await f.ok('p2','receive');
 assert.equal((await f.call('p2','answer',{sdp:SDP})).status,502);assert.equal(f.service.state.members.p2.receiver,null);await f.service.alarm();assert.equal(f.active(true),0);
 await f.ok('p2','receive');await f.ok('p2','answer',{sdp:SDP});assert.equal(f.active(true),1);
});

test('heartbeat expiry revokes discovery and closes publisher plus receiver resources',async t=>{
 const f=fixture(t);await f.publish('p0');await f.ok('p2','join');await f.ok('p2','receive');await f.ok('p2','answer',{sdp:SDP});
 f.advance(65001);await f.service.alarm();assert.equal(Object.keys(f.service.state.members).length,0);assert.equal(f.active(),0);
 assert.equal(f.saved.value.pendingClosures.length,0);assert.equal(f.saved.alarm,null);
});

test('an explicit already-closed item resolves owned cleanup without endless retries',async t=>{
 const f=fixture(t,{ids:['p0']});await f.publish('p0');for(const session of f.sessions.values())session.tracks.clear();
 await f.ok('p0','leave');await f.service.alarm();assert.equal(f.saved.value.pendingClosures.length,0);assert.equal(f.saved.alarm,null);
});

test('explicit expired session response resolves outstanding cleanup but ordinary request errors do not',async t=>{
 const f=fixture(t,{ids:['p0'],closeFailure:'request-once'});await f.publish('p0');await f.ok('p0','leave');
 await f.service.alarm();
 assert.equal(f.saved.value.pendingClosures.length,1);
 f.service.sfu=async()=>{throw Object.assign(failed(),{sfuStatus:410,sfuCode:'session_error'});};
 f.advance(6000);await f.service.alarm();assert.equal(f.saved.value.pendingClosures.length,0);assert.equal(f.saved.alarm,null);
});

test('foreground revocation performs no provider I/O and alarm inspection never chains a second SFU call',async t=>{
 const f=fixture(t,{ids:[]});let providerCalls=0;
 f.service.sfu=async(path,method,body)=>{
  providerCalls++;f.advance(11000);
  return method==='GET'?{tracks:[{mid:'0',status:'active'}]}:{tracks:body.tracks.map(({mid})=>({mid}))};
 };
 const start=Date.now();await f.service.release({receiver:{sessionId:'local-private-fixture',mids:[],inspect:true,pending:true}},['receiver']);
 assert.equal(Date.now()-start,0);assert.equal(providerCalls,0);assert.equal(f.saved.value.pendingClosures.length,1);
 await f.service.alarm();assert.equal(Date.now()-start,11000);assert.equal(providerCalls,1);
 f.advance(6000);const secondStart=Date.now();await f.service.alarm();assert.equal(Date.now()-secondStart,11000);assert.equal(providerCalls,2);
});

test('voice blocks follow a membership rather than a reused lobby seat, and former leases never authorize its replacement',async t=>{
 const f=fixture(t);await f.ok('p0','join');await f.publish('p1');await f.ok('p2','join');
 const formerLease=f.leases.get('p1');await f.ok('p0','block',{targetId:'p1'});
 assert.equal((await f.call('p1','join')).status,403,'Same member remains blocked');
 f.identities.p1='a'.repeat(64);
 const joined=await f.ok('p1','join');assert.ok(joined.lease!==formerLease);assert.equal(joined.voice.blocked,false);
 assert.equal((await f.call('p1','mute',{muted:false},formerLease)).status,409);
 const roster=await f.ok('p2');assert.equal(roster.peers.find(peer=>peer.id==='p1').hasAudio,false);
 const receive=await f.ok('p2','receive');assert.equal(receive.empty,true,'Replacement seat cannot expose former occupant publication');
 assert.ok(f.saved.value.pendingClosures.length>0,'Former publication stays owned for cleanup');await f.service.alarm();assert.equal(f.active(false),0);
});

test('reconciliation retires an unblocked departed publisher before that seat is shown to new participants',async t=>{
 const f=fixture(t);await f.publish('p1');await f.ok('p2','join');const former=f.leases.get('p1');
 f.identities.p1='a'.repeat(64);
 const roster=await f.ok('p2');assert.ok(!roster.peers.some(peer=>peer.id==='p1'));
 assert.equal((await f.call('p1','ready',{},former)).status,409);await f.ok('p1','join');
 assert.equal((await f.ok('p2','receive')).empty,true);await f.service.alarm();assert.equal(f.active(),0);
});

test('old records without membership fingerprints require a fresh join and do not carry legacy seat blocks forward',async t=>{
 const f=fixture(t);f.service.state.members.p1={lease:'old-local-fixture',name:'Old',seenAt:Date.now(),publisher:null,receiver:null};
 f.service.state.blocked=['p1'];delete f.service.state.blockedIdentities;
 assert.equal((await f.call('p1','mute',{muted:false},'old-local-fixture')).status,409);
 const joined=await f.ok('p1','join');assert.equal(joined.voice.joined,true);assert.equal(joined.voice.blocked,false);
 assert.equal(Object.hasOwn(joined.voice,'identity'),false);assert.equal(Object.hasOwn(joined.voice,'blockedIdentities'),false);
});

test('a reused room code retires all old memberships and blocks without exposing private identities',async t=>{
 const f=fixture(t);await f.ok('p0','join');await f.publish('p1');await f.ok('p0','block',{targetId:'p2'});
 for(const id of Object.keys(f.identities))f.identities[id]='a'.repeat(63)+id.slice(1);
 const snapshot=await f.ok('p0');assert.equal(snapshot.joined,false);assert.equal(snapshot.peers.length,0);assert.deepEqual(snapshot.blockedIds,[]);
 const fresh=await f.ok('p2','join');assert.equal(fresh.voice.blocked,false);assert.equal(fresh.voice.joined,true);
 assert.ok(!JSON.stringify(fresh.voice).includes('identity'));assert.ok(f.saved.value.pendingClosures.length>0);
 await f.service.alarm();assert.equal(f.active(),0);
});
