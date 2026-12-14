/* Optional audio room. Audio packets never use the game's WebSocket. */
(()=>{
 'use strict';
 const STUN={iceServers:[{urls:'stun:stun.cloudflare.com:3478'}],bundlePolicy:'max-bundle'};
 const POLL_MS=4500;
 let lease='',voice=null,voiceCode='',busy=false;
 let publisher=null,microphone=null,receiver=null,receiving=null,receiverTimer=null,publisherTimer=null,publisherCleanup=null;
 let subscribed='',generation=0,lifecycle=0,pollSequence=0,actionSequence=0,lastVoiceError='',localMute=new Set();
 const tracks=new Map(),blockedPlayback=new Set();
 let playbackError='';
 const audioRoot=()=>document.getElementById('voice-audio-root');
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const active=()=>typeof current!=='undefined'&&current&&room&&voiceCode===current.code;
 const capture=()=>{
  if(!active())throw Error('Oda bağlantısı bulunamadı.');
  return {code:current.code,token:current.token,id:current.id,lease,epoch:lifecycle};
 };
 const sameRoom=scope=>!!scope&&active()&&current.code===scope.code&&current.token===scope.token&&current.id===scope.id;
 const valid=scope=>sameRoom(scope)&&scope.epoch===lifecycle&&scope.lease===lease;
 const self=()=>active()&&room.players.find(p=>p.id===current.id);
 const others=()=>active()?room.players.filter(p=>p.id!==current.id&&!p.bot&&!p.left):[];
 function resetAudio(){
  for(const audio of tracks.values()){audio.srcObject=null;audio.remove();}
  tracks.clear();
  blockedPlayback.clear();playbackError='';
 }
 function closeReceiver(){
  generation++;
  clearTimeout(receiverTimer);receiverTimer=null;
  if(receiver){const old=receiver;receiver=null;old.close();}
  subscribed='';resetAudio();
 }
 function stopMicrophone(){
  clearTimeout(publisherTimer);publisherTimer=null;
  if(microphone){const old=microphone;microphone=null;old.enabled=false;old.stop();}
  if(publisher){const old=publisher;publisher=null;old.close();}
 }
 function cleanupPublisher(scope){
  const cleanup={scope,done:false,promise:null};publisherCleanup=cleanup;
  cleanup.promise=api('unpublish',{},scope).then(next=>{
   cleanup.done=true;
   if(valid(scope)&&!publisher){voice=next;paint();}
  }).catch(()=>{});
  return cleanup;
 }
 function watchPublisher(pc,track,scope){
  const live=()=>valid(scope)&&publisher===pc&&microphone===track;
  const failed=()=>{
   if(!live())return;
   stopMicrophone();
   if(voice)voice={...voice,peers:voice.peers.map(peer=>peer.id===scope.id?{...peer,hasAudio:false,muted:true}:peer)};
   lastVoiceError='Mikrofon bağlantısı koptu. Yeniden açabilirsin.';
   cleanupPublisher(scope);paint();
  };
  const change=()=>{
   if(!live())return;
   clearTimeout(publisherTimer);publisherTimer=null;
   if(['failed','closed'].includes(pc.connectionState))failed();
   else if(pc.connectionState==='disconnected')publisherTimer=setTimeout(()=>{
    if(pc.connectionState==='disconnected')failed();
   },5000);
  };
  pc.addEventListener('connectionstatechange',change);change();
 }
 function releaseLocal(){
  lifecycle++;pollSequence++;actionSequence++;busy=false;
  publisherCleanup=null;
  window.ihAudio?.setVoiceActive(false);
  closeReceiver();stopMicrophone();lease='';voice=null;lastVoiceError='';
 }
 function paint(){
  window.ihAudio?.setVoiceActive(!!lease&&!!voice?.enabled&&!voice?.blocked);
  const panel=document.getElementById('voice-panel');
  if(!panel||!active())return;
  if(!room.inviteOnly){
   panel.innerHTML='<h3>Sesli sohbet</h3><p class="subtle">Sesli sohbet yalnızca davet bağlantısıyla oluşturulan özel odalarda kullanılabilir.</p>';
   return;
  }
  if(!voice||!voice.enabled){
   panel.innerHTML='<h3>Sesli sohbet</h3><p class="subtle">'+esc(voice?.reason||'İsteğe bağlı sesli sohbet hazır değil.')+'</p>';
   return;
  }
  if(voice.blocked){
   panel.innerHTML='<h3>Sesli sohbet</h3><p class="notice warn">Oda sahibi sesli sohbet erişimini kapattı.</p>';
   return;
  }
  let html='<div class="headingrow"><h3>Sesli sohbet</h3><span class="pill">'+voice.peers.length+' kişi</span></div>';
  html+='<p class="subtle">Ses kaydedilmez. Mikrofon varsayılan olarak kapalıdır. Oda katılımcıları birbirini duyabilir.</p>';
  if(!lease){
   html+='<button class="btn primary" data-voice-action="join" '+(busy?'disabled':'')+'>Sesli sohbete katıl</button>';
  }else{
   const published=!!microphone&&!!publisher,muted=!microphone?.enabled;
   html+='<div class="gap voice-actions"><button class="btn '+(published&&!muted?'ghost':'gold')+'" data-voice-action="mic" '+(busy?'disabled':'')+'>'+
    (published&&!muted?'Mikrofonu kapat':'Mikrofonu aç')+'</button>'+
    '<button class="btn ghost small" data-voice-action="leave" '+(busy?'disabled':'')+'>Görüşmeden ayrıl</button></div>';
  }
  if(lease&&blockedPlayback.size)html+='<button class="btn gold small" data-voice-action="play" '+(busy?'disabled':'')+'>Sesi başlat</button>';
  if(playbackError)html+='<p class="notice warn" role="status">'+esc(playbackError)+'</p>';
  if(lastVoiceError)html+='<p class="notice warn" role="status">'+esc(lastVoiceError)+'</p>';
  html+='<div class="voice-members">';
  for(const p of others()){
   const peer=voice.peers.find(x=>x.id===p.id);
   const blocked=voice.blockedIds?.includes(p.id);
   html+='<div class="voice-member"><strong>'+window.IHTable.playerLabel(p)+'</strong><span class="subtle">'+
    (blocked?'Engellendi':!peer?'Katılmadı':peer.hasAudio&&!peer.muted?'Konuşabilir':peer.hasAudio?'Mikrofon kapalı':'Dinliyor')+
    '</span><div class="gap">';
   if(lease&&peer&&!blocked){
    html+='<button class="btn ghost small" data-voice-action="local-mute" data-player="'+esc(p.id)+'">'+
      (localMute.has(p.id)?'Sesini aç':'Sessize al')+'</button>';
   }
   if(self()?.host){
    html+='<button class="btn ghost small" data-voice-action="'+(blocked?'unblock':'block')+'" data-player="'+esc(p.id)+'">'+
      (blocked?'İzin ver':'Sesliyi engelle')+'</button>';
   }
   html+='</div></div>';
  }
  html+='</div><p class="subtle">Ses sorunu yaşarsan görüşmeden ayrılıp yeniden katılabilirsin.</p>';
  panel.innerHTML=html;
 }
 async function api(action,payload={},scope=capture()){
  const headers={'Authorization':'Bearer '+scope.token};
  if(scope.lease)headers['X-Voice-Lease']=scope.lease;
  const path='/api/voice/'+encodeURIComponent(scope.code);
  const options=action?{method:'POST',headers:{...headers,'Content-Type':'application/json'},
    body:JSON.stringify({action,...payload})}:{method:'GET',headers};
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
  options.signal=controller.signal;
  let response,result;
  try{response=await fetch(path,options);result=await response.json();}
  catch{throw Error('Ses hizmetine bağlantı kurulamadı.');}
  finally{clearTimeout(timeout);}
  if(!response.ok)throw Error(result.error||'Ses işlemi başarısız.');
  return result;
 }
 async function iceGather(pc){
  if(pc.iceGatheringState==='complete')return;
  await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>{cleanup();reject(Error('Ses bağlantısı zaman aşımına uğradı.'));},9500);
   const change=()=>{if(pc.iceGatheringState==='complete'){cleanup();resolve();}};
   function cleanup(){clearTimeout(timeout);pc.removeEventListener('icegatheringstatechange',change);}
   pc.addEventListener('icegatheringstatechange',change);
  });
 }
 async function connection(pc){
  if(pc.connectionState==='connected')return;
  await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>{cleanup();reject(Error('Ses bağlantısı kurulamıyor.'));},12000);
   const changed=()=>{
    if(pc.connectionState==='connected'){cleanup();resolve();}
    if(['closed','failed','disconnected'].includes(pc.connectionState)){
     cleanup();reject(Error('Ses bağlantısı koptu.'));
    }
   };
   function cleanup(){clearTimeout(timeout);pc.removeEventListener('connectionstatechange',changed);}
   pc.addEventListener('connectionstatechange',changed);changed();
  });
 }
 function speakerFingerprint(){
  return (voice?.peers||[]).filter(p=>p.id!==current?.id&&p.hasAudio)
   .map(p=>p.id+':'+p.pubVersion).sort().join('|');
 }
 async function renewReceiver(){
  if(!lease||!active()||(receiving&&valid(receiving.scope)))return;
  const wanted=speakerFingerprint();
  if(wanted===subscribed&&(!wanted||(receiver&&!['failed','closed'].includes(receiver.connectionState))))return;
  const scope=capture();
  closeReceiver();
  const seq=++generation;
  const attempt={seq,scope};receiving=attempt;
  let pc=null;
  const live=()=>seq===generation&&valid(scope);
  try{
   await api('reset-receiver',{},scope);
   if(!live())return;
   if(!wanted){subscribed='';return;}
   pc=new RTCPeerConnection(STUN);const map=new Map();
   pc.addEventListener('connectionstatechange',()=>{
    if(!live()||receiver!==pc)return;
    clearTimeout(receiverTimer);receiverTimer=null;
    const failed=()=>{
     if(!live()||receiver!==pc)return;
     closeReceiver();lastVoiceError='Ses bağlantısı koptu; yeniden bağlanılıyor.';paint();
    };
    if(['failed','closed'].includes(pc.connectionState))failed();
    else if(pc.connectionState==='disconnected')receiverTimer=setTimeout(()=>{
     if(pc.connectionState==='disconnected')failed();
    },3000);
   });
   pc.addEventListener('track',event=>{
    const id=map.get(event.transceiver.mid);
    if(!id||!live()){event.track.stop();return;}
    const audio=document.createElement('audio');
    audio.autoplay=true;audio.playsInline=true;audio.muted=localMute.has(id);
    audio.srcObject=new MediaStream([event.track]);
    audio.dataset.voicePlayer=id;
    audioRoot()?.append(audio);
    const old=tracks.get(id);if(old){blockedPlayback.delete(old);old.srcObject=null;old.remove();}
    tracks.set(id,audio);
    audio.play().catch(()=>{if(live()&&tracks.get(id)===audio){blockedPlayback.add(audio);playbackError='Sesin başlaması için Sesi başlat düğmesine dokun.';paint();}});
   });
   receiver=pc;
   const result=await api('receive',{},scope);
   if(!live())return;
   if(result.empty){receiver=null;pc.close();subscribed='';return;}
   for(const entry of result.mappings||[])map.set(entry.mid,entry.id);
   if(result.sessionDescription?.type!=='offer')throw Error('Ses sunucusundan beklenmeyen yanıt.');
   await pc.setRemoteDescription(result.sessionDescription);
   if(!live())return;
   const answer=await pc.createAnswer();if(!live())return;
   await pc.setLocalDescription(answer);if(!live())return;
   await iceGather(pc);
   if(!live())return;
   await api('answer',{sdp:pc.localDescription.sdp},scope);
   if(!live())return;
   await connection(pc);if(!live())return;
   subscribed=wanted;
  }catch(e){
   if(live()){closeReceiver();lastVoiceError=e.message;paint();}
  }finally{
   if(receiving===attempt)receiving=null;
   if(pc&&(!live()||receiver!==pc)){
    if(receiver===pc){receiver=null;subscribed='';resetAudio();}
    pc.close();
   }
  }
 }
 async function poll(){
  if(!current||!room)return;
  if(voiceCode&&voiceCode!==current.code)releaseLocal();
  voiceCode=current.code;
  if(document.hidden)return;
  if(!room.inviteOnly){if(lease)releaseLocal();voice=null;paint();return;}
  const scope=capture(),ticket=++pollSequence;
  try{
   const next=await api(null,{},scope);
   if(!valid(scope)||ticket!==pollSequence)return;
   voice=next;
   if(lease&&(!next.joined||next.blocked)){
    releaseLocal();voice=next;
    lastVoiceError=next.blocked?'Oda sahibi sesli sohbet erişimini kapattı.':'Ses oturumu sona erdi.';
   }
   if(lease)void renewReceiver();
   paint();
  }catch(e){if(valid(scope)&&ticket===pollSequence){lastVoiceError=e.message;paint();}}
 }
 async function join(){
  if(!active()||lease)return;
  const scope=capture(),result=await api('join',{},scope);
  if(!valid(scope)){
   if(result.lease)try{await api('leave',{}, {...scope,lease:result.lease});}catch{}
   return;
  }
  lease=result.lease;voice=result.voice;
  lastVoiceError='';paint();void renewReceiver();
 }
 async function leave(){
  const scope=active()&&lease?capture():null;
  releaseLocal(); // Stop outgoing audio and invalidate pending permission/SDP work immediately.
  const epoch=lifecycle;
  if(scope){try{await api('leave',{},scope);}catch{}}
  if(epoch===lifecycle){await poll();paint();}
 }
 async function mic(){
  if(!lease)throw Error('Önce sesli sohbete katıl.');
  const scope=capture();
  const cleanup=publisherCleanup;
  if(cleanup&&valid(cleanup.scope)){
   await cleanup.promise;if(!valid(scope))return;
   if(!cleanup.done){const next=await api('unpublish',{},scope);if(!valid(scope))return;voice=next;}
   if(publisherCleanup===cleanup)publisherCleanup=null;
  }
  if(microphone&&publisher){
   const track=microphone,pc=publisher,enabled=track.enabled;
   track.enabled=!enabled&&!document.hidden;
   try{const next=await api('mute',{muted:!track.enabled},scope);
    if(valid(scope)&&microphone===track&&publisher===pc)voice=next;
   }catch(e){if(valid(scope)&&microphone===track&&publisher===pc){track.enabled=enabled&&!document.hidden;throw e;}}
   paint();return;
  }
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Bu tarayıcı mikrofonu desteklemiyor.');
  const stream=await navigator.mediaDevices.getUserMedia({audio:{
   echoCancellation:true,noiseSuppression:true,autoGainControl:true
  },video:false});
  const track=stream.getAudioTracks()[0];
  if(!track){for(const item of stream.getTracks())item.stop();throw Error('Mikrofon bulunamadı.');}
  track.enabled=false; // Do not transmit until explicit SFU publication confirmation.
  if(!valid(scope)){for(const item of stream.getTracks())item.stop();return;}
  microphone=track;
  let pc=null;
  const live=()=>valid(scope)&&microphone===track&&publisher===pc;
  const check=()=>{if(!live())throw Object.assign(Error('Ses işlemi iptal edildi.'),{cancelled:true});};
  try{
   pc=new RTCPeerConnection(STUN);publisher=pc;
   const transceiver=pc.addTransceiver(track,{direction:'sendonly'});
   const offer=await pc.createOffer();check();
   await pc.setLocalDescription(offer);check();
   await iceGather(pc);
   check();
   const result=await api('publish',{sdp:pc.localDescription.sdp,mid:transceiver.mid},scope);
   check();
   if(result.sessionDescription?.type!=='answer')throw Error('Mikrofon sunucu yanıtı alınamadı.');
   await pc.setRemoteDescription(result.sessionDescription);
   check();
   await connection(pc);
   check();
   const next=await api('ready',{},scope);check();voice=next;
   if(document.hidden){const muted=await api('mute',{muted:true},scope);check();voice=muted;}
   else track.enabled=true;
   lastVoiceError='';watchPublisher(pc,track,scope);paint();
  }catch(e){
   track.enabled=false;track.stop();pc?.close();
   if(microphone===track)microphone=null;
   if(publisher===pc)publisher=null;
   try{await api('unpublish',{},scope);}catch{}
   if(!e.cancelled&&valid(scope))throw e;
  }
 }
 async function resumePlayback(){
  const scope=capture(),seq=generation,entries=[...tracks];
  if(!entries.length)return;
  // Start every play() while the click's user activation is still available.
  const pending=entries.map(([,audio])=>{try{return Promise.resolve(audio.play());}catch(e){return Promise.reject(e);}});
  const results=await Promise.allSettled(pending);
  if(!valid(scope)||seq!==generation)return;
  for(let i=0;i<entries.length;i++){
   const [id,audio]=entries[i];if(tracks.get(id)!==audio)continue;
   if(results[i].status==='fulfilled')blockedPlayback.delete(audio);else blockedPlayback.add(audio);
  }
  playbackError=blockedPlayback.size?'Ses başlatılamadı. Sesi başlat düğmesiyle yeniden dene.':'';
  paint();
 }
 async function click(event){
  const target=event.target.closest('[data-voice-action]');
  if(!target||busy)return;
  if(!active())return;
  const action=target.dataset.voiceAction,id=target.dataset.player;
  const scope=capture(),ticket=++actionSequence;
  busy=true;lastVoiceError='';paint();
  try{
   if(action==='join')await join();
   else if(action==='leave')await leave();
   else if(action==='mic')await mic();
   else if(action==='play')await resumePlayback();
   else if(action==='local-mute'){
    if(localMute.has(id))localMute.delete(id);else localMute.add(id);
    const audio=tracks.get(id);if(audio)audio.muted=localMute.has(id);
   }else if(action==='block'||action==='unblock'){
    const next=await api(action,{targetId:id},scope);
    if(valid(scope)){voice=next;if(action==='block')localMute.add(id);}
   }
  }catch(e){if(ticket===actionSequence&&sameRoom(scope)&&scope.epoch===lifecycle)lastVoiceError=e.message;}
  finally{if(ticket===actionSequence)busy=false;paint();}
 }
 document.addEventListener('click',event=>{void click(event);});
 window.addEventListener('pagehide',()=>{void leave();});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&microphone?.enabled){
   microphone.enabled=false;
   if(lease&&active()){const scope=capture();void api('mute',{muted:true},scope).then(next=>{if(valid(scope))voice=next;}).catch(()=>{});}
  }else if(!document.hidden)void poll();
 });
 window.addEventListener('online',()=>void poll());
 setInterval(()=>{void poll();},POLL_MS);
 window.ihVoice={paint,refresh:poll,leave,stopLocal:releaseLocal};
 void poll();
})();
