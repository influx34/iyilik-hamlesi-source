// Cloudflare Realtime SFU: separate per-room Durable Object.
// Holds metadata only. Audio packets go directly from WebRTC to Cloudflare SFU.
import { DurableObject } from 'cloudflare:workers';

export const VOICE_APP_ID = '';
const MAX_SDP = 48000;
const VOICE_TTL = 65000;
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const ok=(data,status=200)=>new Response(JSON.stringify(data),{
 status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}
});
const validMid=mid=>typeof mid==='string'&&/^\d{1,3}$/.test(mid);
const validSdp=(value,type)=>typeof value==='string'&&value.length>30&&value.length<=MAX_SDP&&
 value.startsWith('v=0')&&((type==='offer'&&value.includes('m=audio'))||type==='answer');

import {allowVoiceAction,publicVoice} from './voice-policy.mjs';

export class VoiceRoom extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);
  this.state={members:{},blocked:[],blockedIdentities:{},revision:0,seq:0,pendingClosures:[]};
  this.queue=Promise.resolve();
  ctx.blockConcurrencyWhile(async()=>{
   this.state=await ctx.storage.get('voice')||this.state;
   this.state.pendingClosures??=[];
   this.state.blockedIdentities??={};
   await this.schedule();
  });
 }
 async persist(){
  this.state.revision++;
  await this.ctx.storage.put('voice',this.state);
  await this.schedule();
 }
 async schedule(){
  const now=Date.now(),dates=[];
  if(Object.keys(this.state.members).length)dates.push(now+30000);
  for(const entry of this.state.pendingClosures||[])dates.push(Math.max(now+100,entry.retryAt||now));
  if(dates.length)await this.ctx.storage.setAlarm(Math.min(...dates));
  else await this.ctx.storage.deleteAlarm();
 }
 async sfu(path,method='POST',body=undefined){
  if(!this.env.SFU_APP_SECRET)throw error('Sesli sohbet henüz sunucuda etkin değil.',503);
  let response;
  try{
   const appId=this.env.SFU_APP_ID||VOICE_APP_ID;
   if(!/^[a-f0-9]{32}$/.test(appId))throw error('Geçersiz ses uygulaması yapılandırması.',503);
   response=await fetch(`https://rtc.live.cloudflare.com/v1/apps/${appId}`+path,{
    method,
    headers:{Authorization:`Bearer ${this.env.SFU_APP_SECRET}`,'Content-Type':'application/json'},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
    signal:AbortSignal.timeout(12000)
   });
  }catch{throw error('Ses sunucusuna ulaşılamıyor.',502)}
  let result;
  try{result=await response.json()}catch{throw error('Ses sunucusundan geçersiz yanıt geldi.',502)}
  if(!response.ok||result?.errorCode)throw Object.assign(error('Ses sunucusu işlemi tamamlayamadı.',502),{
   sfuStatus:response.status,sfuCode:result?.errorCode,sfuTracks:Array.isArray(result?.tracks)?result.tracks:null
  });
  return result;
 }
 async newSession(){
  const answer=await this.sfu('/sessions/new');
  if(!answer.sessionId||typeof answer.sessionId!=='string')
    throw error('Ses oturumu oluşturulamadı.',502);
  return answer.sessionId;
 }
 queueClose(sessionId,mids=[],inspect=false){
  if(!sessionId)return null;
  const pending=this.state.pendingClosures??=[];
  let entry=pending.find(item=>item.sessionId===sessionId);
  if(!entry){entry={sessionId,mids:[],inspect:false,retryAt:Date.now(),attempts:0};pending.push(entry);}
  entry.mids=[...new Set([...entry.mids,...mids.filter(validMid)])];
  entry.inspect=entry.inspect||inspect;
  if(inspect)entry.inspectUntil??=Date.now()+30000;
  return entry;
 }
 async retryClosures(force=false,sessions=null){
  const now=Date.now(),pending=this.state.pendingClosures??=[];
  const due=pending.filter(entry=>(force||entry.retryAt<=now)&&(!sessions||sessions.includes(entry.sessionId))).slice(0,4);
  await Promise.all(due.map(async entry=>{
   try{
    // One external mutation/inspection per item per alarm keeps an uncertain
    // allocation from chaining two 12-second SFU calls in one retry batch.
    if(!entry.mids.length&&entry.inspect){
     const info=await this.sfu(`/sessions/${encodeURIComponent(entry.sessionId)}`,'GET');
     if(!Array.isArray(info?.tracks))throw error('Ses kaynakları doğrulanamadı.',502);
     entry.mids=[...new Set([...entry.mids,...info.tracks.filter(track=>track.status!=='inactive'&&validMid(track.mid)).map(track=>track.mid)])];
     // Inspect uncertain allocations again after the interrupted request has
     // had time to settle. An empty immediate snapshot is not proof of absence.
     entry.inspectUntil??=now+30000;
     if(now>=entry.inspectUntil)entry.inspect=false;
    }else if(entry.mids.length){
     const result=await this.sfu(`/sessions/${encodeURIComponent(entry.sessionId)}/tracks/close`,'PUT',{
      force:true,tracks:entry.mids.map(mid=>({mid}))
     });
     const closed=new Set((result?.tracks||[]).filter(track=>validMid(track.mid)&&(!track.errorCode||track.errorCode==='close_track_error')).map(track=>track.mid));
     entry.mids=entry.mids.filter(mid=>!closed.has(mid));
    }
   }catch(e){
    if(Array.isArray(e.sfuTracks)){
     const closed=new Set(e.sfuTracks.filter(track=>validMid(track.mid)&&(!track.errorCode||track.errorCode==='close_track_error')).map(track=>track.mid));
     entry.mids=entry.mids.filter(mid=>!closed.has(mid));
    }
    // A missing/expired session cannot keep forwarding these owned tracks.
    if(e.sfuStatus===410&&e.sfuCode==='session_error'){entry.mids=[];entry.inspect=false;}
   }
   if(!entry.mids.length&&!entry.inspect)this.state.pendingClosures=this.state.pendingClosures.filter(item=>item!==entry);
   else{entry.attempts++;entry.retryAt=Date.now()+Math.min(60000,1000*2**Math.min(entry.attempts,6));}
  }));
  if(due.length){await this.ctx.storage.put('voice',this.state);}
  await this.schedule();
 }
 retire(member,fields=['publisher','receiver']){
  const sessions=[];
  for(const field of fields){
   const connection=member[field];member[field]=null;
   if(!connection)continue;
   const mids=connection.mids||[connection.mid].filter(validMid);
   this.queueClose(connection.sessionId,mids,!!connection.inspect||!!connection.pending);
   sessions.push(connection.sessionId);
  }
  return sessions;
 }
 async release(member,fields=['publisher','receiver']){
  const sessions=this.retire(member,fields);
  // Revoke discovery and durably retain all closure identifiers BEFORE I/O.
  await this.persist();
  // Provider I/O belongs to the alarm. Leave/block/reset must acknowledge the
  // revoked lease promptly even when inspection or SFU closure is slow.
 }
 async reconcileMembership(identities){
  let changed=false;this.state.blockedIdentities??={};
  for(const [id,member] of Object.entries(this.state.members)){
   if(!identities[id]||member.identity!==identities[id]){
    delete this.state.members[id];this.retire(member);changed=true;
   }
  }
  const blocked=this.state.blocked.filter(id=>this.state.blockedIdentities[id]&&this.state.blockedIdentities[id]===identities[id]);
  if(blocked.length!==this.state.blocked.length)changed=true;
  this.state.blocked=blocked;
  for(const id of Object.keys(this.state.blockedIdentities))if(!blocked.includes(id)){delete this.state.blockedIdentities[id];changed=true;}
  if(changed)await this.persist();
 }
 current(id,lease){
  const member=this.state.members[id];
  if(!member||member.lease!==lease)throw error('Sesli sohbete yeniden katıl.',409);
  if(this.state.blocked.includes(id))throw error('Oda sahibi sesli sohbet erişimini kapattı.',403);
  member.seenAt=Date.now();
  return member;
 }
 serialized(task){const next=this.queue.then(task,task);this.queue=next.catch(()=>{});return next;}
 async alarm(){return this.serialized(()=>this.expire());}
 async expire(){
  const now=Date.now();
  const expired=Object.entries(this.state.members).filter(([,m])=>now-m.seenAt>VOICE_TTL);
  for(const [id,m] of expired){
   delete this.state.members[id];
   this.retire(m);
  }
  if(expired.length)await this.persist();
  await this.retryClosures();
 }
 async fetch(request){return this.serialized(()=>this.route(request));}
 async route(request){
  try{
   const id=request.headers.get('x-voice-player');
   const name=decodeURIComponent(request.headers.get('x-voice-name')||'Oyuncu');
   const host=request.headers.get('x-voice-host')==='yes';
   const allowed=JSON.parse(request.headers.get('x-voice-allowed')||'[]');
   const identities=JSON.parse(request.headers.get('x-voice-identities')||'null');
   const lease=request.headers.get('x-voice-lease')||'';
   const actor={id,host};
   if(!Array.isArray(allowed)||!allowed.every(x=>typeof x==='string'))throw error('Oda üyeleri doğrulanamadı.',403);
   if(!identities||typeof identities!=='object'||Array.isArray(identities)||Object.keys(identities).length!==allowed.length||allowed.some(id=>!Object.hasOwn(identities,id)||!/^[a-f0-9]{64}$/.test(identities[id])))throw error('Oda üyeleri doğrulanamadı.',403);
   allowVoiceAction(actor,'status',null,allowed);
   await this.reconcileMembership(identities);
   if(!this.env.SFU_APP_SECRET)return ok({enabled:false,reason:'Ses hizmeti sunucuda henüz etkin değil.'});
   const roster=()=>publicVoice(this.state,id,host,lease);
   if(request.method==='GET'){
    const member=this.state.members[id];
    if(member?.lease===lease&&lease) {
     member.seenAt=Date.now();
     if(!member.lastSaved||Date.now()-member.lastSaved>15000){
      member.lastSaved=Date.now();await this.ctx.storage.put('voice',this.state);
     }
    }
    return ok(roster());
   }
   if(request.method!=='POST')throw error('Geçersiz istek.',405);
   const text=await request.text();
   if(text.length>MAX_SDP+2000)throw error('Ses isteği çok büyük.',413);
   let body;try{body=JSON.parse(text)}catch{throw error('Ses isteği geçersiz.')}
   const action=body?.action,now=Date.now();
   if(['block','unblock'].includes(action)){
    allowVoiceAction(actor,action,body.targetId,allowed);
    const blocked=new Set(this.state.blocked);
    if(action==='block'){
     blocked.add(body.targetId);
     this.state.blockedIdentities[body.targetId]=identities[body.targetId];
     this.state.blocked=[...blocked];
     const member=this.state.members[body.targetId];
     if(member){delete this.state.members[body.targetId];await this.release(member);}
    }else{blocked.delete(body.targetId);delete this.state.blockedIdentities[body.targetId];}
    this.state.blocked=[...blocked];
    await this.persist();return ok(roster());
   }
   if(action==='join'){
    if(this.state.blocked.includes(id))throw error('Oda sahibi sesli sohbet erişimini kapattı.',403);
    if(this.state.members[id]){
     const previous=this.state.members[id];
     delete this.state.members[id];await this.release(previous);
    }
    const ticket=crypto.randomUUID();
    this.state.members[id]={lease:ticket,identity:identities[id],name,seenAt:now,joinedAt:now,publisher:null,receiver:null};
    await this.persist();
    return ok({lease:ticket,voice:publicVoice(this.state,id,host,ticket)});
   }
   const member=this.current(id,lease);
   if(action==='leave'){
    delete this.state.members[id];await this.release(member);
    return ok(roster());
   }
   if(action==='publish'){
    if(member.publisher)throw error('Mikrofon zaten yayında.',409);
    if(!validMid(body.mid)||!validSdp(body.sdp,'offer'))throw error('Geçersiz mikrofon bağlantısı.');
    const sessionId=await this.newSession();
    const trackName='mic';
    member.publisher={sessionId,mid:body.mid,trackName,ready:false,muted:true,pending:true,serial:++this.state.seq};
    await this.persist();
    try{
     const data=await this.sfu(`/sessions/${encodeURIComponent(sessionId)}/tracks/new`,'POST',{
      sessionDescription:{type:'offer',sdp:body.sdp},
      tracks:[{location:'local',mid:body.mid,trackName}]
     });
     member.publisher.mids=[...new Set([body.mid,...(Array.isArray(data?.tracks)?data.tracks:[]).filter(track=>validMid(track.mid)).map(track=>track.mid)])];
     if(!Array.isArray(data?.tracks)||data.tracks.length!==1||data.tracks[0].errorCode||data.tracks[0].mid!==body.mid||data?.sessionDescription?.type!=='answer'||!validSdp(data.sessionDescription.sdp,'answer'))
       throw error('Mikrofon bağlantısı kurulamadı.',502);
     member.publisher.pending=false;await this.persist();return ok({sessionDescription:data.sessionDescription});
    }catch(e){
     if(Array.isArray(e.sfuTracks))member.publisher.mids=[...new Set([body.mid,...e.sfuTracks.filter(track=>validMid(track.mid)).map(track=>track.mid)])];
     await this.release(member,['publisher']);throw e;
    }
   }
   if(action==='ready'){
    if(!member.publisher||member.publisher.pending)throw error('Mikrofon bağlantısı bulunamadı.',409);
    member.publisher.ready=true;member.publisher.muted=false;
    await this.persist();return ok(roster());
   }
   if(action==='unpublish'){
    await this.release(member,['publisher']);
    return ok(roster());
   }
   if(action==='mute'){
    if(!member.publisher?.ready)throw error('Mikrofon bağlantısı bulunamadı.',409);
    if(typeof body.muted!=='boolean')throw error('Geçersiz mikrofon durumu.');
    member.publisher.muted=body.muted;
    await this.persist();return ok(roster());
   }
   if(action==='reset-receiver'){
    await this.release(member,['receiver']);
    return ok({ok:true});
   }
   if(action==='receive'){
    if(member.receiver)throw error('Önce eski ses bağlantısını kapat.',409);
    const speakers=Object.entries(this.state.members).filter(([pid,m])=>
     pid!==id && allowed.includes(pid)&&!this.state.blocked.includes(pid)&&m.publisher?.ready);
    if(!speakers.length)return ok({empty:true,tracks:[]});
    const sessionId=await this.newSession();
    const tracks=speakers.map(([,m])=>({
     location:'remote',sessionId:m.publisher.sessionId,trackName:m.publisher.trackName
    }));
    member.receiver={sessionId,mids:[],pending:true,inspect:true};await this.persist();
    try{
     const data=await this.sfu(`/sessions/${encodeURIComponent(sessionId)}/tracks/new`,'POST',{tracks});
     if(Array.isArray(data?.tracks)){
      member.receiver.mids=data.tracks.filter(track=>!track.errorCode&&validMid(track.mid)).map(track=>track.mid);
      member.receiver.inspect=data.tracks.length!==tracks.length;
     }
     if(data?.sessionDescription?.type!=='offer'||!validSdp(data.sessionDescription.sdp,'offer')||!Array.isArray(data.tracks)||
      data.tracks.length!==tracks.length||data.tracks.some(t=>t.errorCode||!validMid(t.mid)))
       throw error('Diğer oyuncuların sesi açılamadı.',502);
     const mappings=data.tracks.map((t,i)=>({mid:t.mid,id:speakers[i][0]}));
     member.receiver.pending=false;member.receiver.negotiating=true;await this.persist();
     return ok({empty:false,sessionDescription:data.sessionDescription,mappings});
    }catch(e){
     if(Array.isArray(e.sfuTracks)){
      member.receiver.mids=e.sfuTracks.filter(track=>!track.errorCode&&validMid(track.mid)).map(track=>track.mid);member.receiver.inspect=true;
     }
     await this.release(member,['receiver']);throw e;
    }
   }
   if(action==='answer'){
    if(!member.receiver||member.receiver.negotiating===false||!validSdp(body.sdp,'answer'))throw error('Geçersiz ses bağlantısı yanıtı.');
    try{
     await this.sfu(`/sessions/${encodeURIComponent(member.receiver.sessionId)}/renegotiate`,'PUT',{
      sessionDescription:{type:'answer',sdp:body.sdp}
     });
     member.receiver.negotiating=false;await this.persist();
    }catch(e){await this.release(member,['receiver']);throw e;}
    return ok({ok:true});
   }
   throw error('Desteklenmeyen ses işlemi.',400);
  }catch(e){
   return ok({error:e.message||'Ses bağlantısı kurulamadı.'},e.status||500);
  }
 }
}
