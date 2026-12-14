'use strict';
// Online browser UI — speaks only to the Cloudflare game server.
const $=selector=>document.querySelector(selector);
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const R=['time','money','knowledge','health'];
const labels={time:'Zaman',money:'Para',knowledge:'İlim',health:'Sağlık',dp:'DP'};
const iconNames={time:'clock',money:'coins',knowledge:'book',health:'heart'};
const categoryMeta={"OK":{"name":"Okul ve Eğitim","icon":"book","color":"#277b85"},"AH":{"name":"Aile Hayatı","icon":"home","color":"#b36847"},"AS":{"name":"Arkadaşlık ve Sosyal İlişkiler","icon":"people","color":"#8570a1"},"KT":{"name":"Komşuluk ve Toplumsal Hayat","icon":"building","color":"#477e9b"},"ÇS":{"name":"Çevre, Sağlık ve Sorumluluk","icon":"leaf","color":"#6b853d"},"İK":{"name":"İbadet, Öğrenme ve Kişisel Gelişim","icon":"moon","color":"#b18b2f"}};
const svgPaths={
star:'<path d="m12 2 2.7 6.5 7 .6-5.3 4.6 1.6 6.9-6-3.6-6 3.6 1.6-6.9-5.3-4.6 7-.6Z"/>',
rosette:'<path d="m12 1 3.2 4.3 5.3-.8-.8 5.3L24 13l-4.3 3.2.8 5.3-5.3-.8L12 25l-3.2-4.3-5.3.8.8-5.3L0 13l4.3-3.2-.8-5.3 5.3.8Z" transform="translate(1 0) scale(.92)"/><path d="m12 6 6 6-6 6-6-6Z"/><circle cx="12" cy="12" r="2"/>',
book:'<path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Z"/><path d="M12 5v15M6 8h3m-3 4h3m6-4h3m-3 4h3"/>',
home:'<path d="m2 11 10-8 10 8M5 9v12h14V9M10 21v-7h4v7"/><path d="M8 10h.01M16 10h.01"/>',
people:'<circle cx="9" cy="7" r="3"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M16 4a3 3 0 0 1 0 6M18 13a6 6 0 0 1 4 6v2"/>',
building:'<path d="M3 21V8h8v13m0 0V3h10v18M1 21h22M6 11h2m-2 4h2m6-8h3m-3 4h3m-3 4h3m-3 6v-3h3v3"/>',
leaf:'<path d="M20 3C12 1 3 5 3 12a8 8 0 0 0 8 9c7 0 10-10 9-18Z"/><path d="M4 21 16 8M9 16v-6m0 6h6"/>',
moon:'<path d="M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z"/><path d="m18 2 .7 2.3L21 5l-2.3.7L18 8l-.7-2.3L15 5l2.3-.7Z"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
coins:'<ellipse cx="10" cy="6" rx="7" ry="3"/><path d="M3 6v5c0 4 14 4 14 0V6M3 11v5c0 3 9 4 13 1M20 9v8c0 4-13 5-13 2"/>',
heart:'<path d="M20.8 5a5.5 5.5 0 0 0-8.8 1 5.5 5.5 0 0 0-8.8-1C-1 10 6 17 12 21c6-4 13-11 8.8-16Z"/><path d="M5 12h4l2-4 3 7 2-3h3"/>',
arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
back:'<path d="M20 12H4m6-6-6 6 6 6"/>',
check:'<path d="m5 12 4 4L20 5"/>',
x:'<path d="m6 6 12 12M6 18 18 6"/>',
shuffle:'<path d="m3 5 15 14h3m-3-3 3 3-3 3M3 19l5-5M14 9l4-4h3m-3-3 3 3-3 3"/>',
gift:'<path d="M3 9h18v4H3zm2 4v9h14v-9M12 9v13"/><path d="M12 9C0 9 6-2 12 9c6-11 12 0 0 0Z"/>',
shield:'<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Z"/><path d="m8 12 3 3 5-6"/>',
menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
list:'<path d="M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01"/>',
save:'<path d="M20 8v12H4V4h12ZM8 4v6h8V4M8 20v-6h8v6"/>',
download:'<path d="M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5"/>',
upload:'<path d="M12 16V4m-5 5 5-5 5 5M3 16v5h18v-5"/>',
flask:'<path d="M9 2h6M10 2v7L4 20c-.5 1 0 2 1 2h14c1 0 1.5-1 1-2L14 9V2M7 15h10"/><circle cx="11" cy="18" r=".5"/>',
trophy:'<path d="M7 3h10v7c0 4-3 6-5 6s-5-2-5-6V3ZM7 5H3v3c0 3 2 4 5 4m9-7h4v3c0 3-2 4-5 4M12 16v5m-5 0h10"/>',
search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
flame:'<path d="M13 2c0 6 6 7 6 13a7 7 0 0 1-14 0c0-4 3-6 4-8 0 5 4 4 4-5Z"/>',
handshake:'<path d="m3 7 4-3 5 2 5-2 4 3-2 8-4 4-3-1-3 1-4-4ZM7 4l-1 6m11-6 1 6M12 6l-4 4 2 2 3-2 5 5M8 13l5 5M6 15l4 3"/>',
print:'<path d="M6 8V2h12v6M6 18H3V8h18v10h-3M6 14h12v8H6ZM17 11h.01"/>',
reset:'<path d="M3 10a9 9 0 1 1 1 8M3 3v7h7"/>',
play:'<path d="m8 3 13 9-13 9Z"/>',
expand:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
layers:'<path d="m12 2 10 5-10 5L2 7Zm-10 10 10 5 10-5M2 17l10 5 10-5"/>'
};
const icon=(name,extra='')=>`<svg class="icon ${extra}" viewBox="0 0 24 24" aria-hidden="true">${svgPaths[name]||svgPaths.rosette}</svg>`;

const app=$('#app');
let current=null,room=null,socket=null,rooms=[],viewCode=new URLSearchParams(location.search).get('room')?.toUpperCase()||'',
  busy=false,latencyOffset=0,formName='',filters={seats:'',count:'',every:''},socketRetry=null,offerDraft={},chatDraft='',chatSending=false;
// Connection checks use the Worker WebSocket's automatic ping/pong response.
let pingStartedAt=0,lastPingAt=0,pingRoundTrip=null,socketVerified=false,reconnectFailures=0;
let refreshInFlight=false;
let gameActionTicket=0;
// Only server-verified account identities may be used for registered seats.
let accountIdentity=null;
// Social UI reads only presentation context; room credentials stay out of the DOM.
window.ihSocialContext=()=>({account:accountIdentity,code:current?.code||null,
 canInvite:!!accountIdentity&&room?.status==='waiting'&&room.players.length<room.settings.seats,
 inRoom:!!current,token:current?.token||null});
window.ihJoinFriendRoom=async code=>{
 if(current)throw Error('Önce bulunduğun odadan ayrıl.');
 if(busy||entryPending)throw Error('Devam eden işlemin tamamlanmasını bekle.');
 if(!accountIdentity)throw Error('Davet için hesabınla giriş yap.');
 busy=true;
 try{const p=await api(`/api/room/${code}/join`,'POST',{name:accountIdentity.username},null);
  saveSession(code,p);setRoom(p.room);connect();
 }finally{busy=false;}
};
function playerName(p){return window.IHTable.playerLabel(p);}
window.addEventListener('ih-social-notice',e=>notify(e.detail));
window.addEventListener('ih-avatar-updated',e=>{if(accountIdentity)accountIdentity.avatarId=e.detail.avatarId;render();});
// Prevent signing out from within a live lobby or match.
window.ihGameInRoom=()=>Boolean(current);
window.ihGameActionBusy=()=>busy;
window.ihAccountNavigationAllowed=()=>!busy&&!entryPending;
let entryPending=false;
let communicationsOpen=false;
let chatSeenRoom='',seenChatIds=new Set(),unreadChatCount=0;
function chatSummary(){
 return 'Oda sohbeti / Sesli sohbet'+(unreadChatCount?`<span class="chat-unread" role="status" aria-live="polite" aria-atomic="true"><span class="chat-unread-dot" aria-hidden="true"></span><span aria-hidden="true">${unreadChatCount>99?'99+':unreadChatCount}</span><span class="visually-hidden">${unreadChatCount} okunmamış mesaj</span></span>`:'');
}
function updateChatNotification(){
 const summary=$('#game-comms>summary');if(summary)summary.innerHTML=chatSummary();
}
function trackChat(next){
 if(chatSeenRoom!==next.code){
  chatSeenRoom=next.code;seenChatIds=new Set((next.chat||[]).map(m=>m.id));unreadChatCount=0;return;
 }
 const visible=next.status!=='playing'||!!$('#game-comms')?.open;
 const oldUnread=unreadChatCount;
 for(const m of next.chat||[]){
  if(seenChatIds.has(m.id))continue;
  seenChatIds.add(m.id);
  if(!visible&&m.playerId!==current?.id)unreadChatCount++;
 }
 if(visible)unreadChatCount=0;
 if(unreadChatCount>oldUnread)window.ihAudio?.play('message');
 updateChatNotification();
}
const guestKey='iyilik-hamlesi-guest-entry';
function updateAccountHeader(){
  const profile=$('#header-profile-link'),login=$('#header-login-link');
  if(profile)profile.hidden=!accountIdentity;
  // A guest may change their mind and register without restarting the app.
  // Keep this distinct from the authenticated "Hesabım" profile button.
  const guestVisible=!current&&!accountIdentity&&window.ihStorage.session.getItem(guestKey)==='1';
  if(login)login.hidden=!guestVisible;
  document.body.classList.toggle('guest-account-entry',guestVisible);
  if(current){
    window.ihEntryGateway?.closeForRoom();
  }
  window.dispatchEvent(new CustomEvent('ih-room-state',{detail:{inRoom:!!current}}));
}
function guestOrGateway(){
  // No playable UI until the visitor deliberately selects guest entry.
  if(window.ihStorage.session.getItem(guestKey)==='1'){
    updateAccountHeader();
    return true;
  }
  return openAccountEntry(false);
}
async function openAccountEntry(allowCancel=false,intentHash=''){
  if(current||busy||entryPending)return false;
  entryPending=true;
  try{
    // Render the real home interface, not a picture; the modal makes it inert.
    if(!$('#create-form')){document.body.dataset.screen='home';app.innerHTML=home();fillCounts();}
    const result=await window.ihEntryGateway.open({intentHash});
    if(current)return false;
    if(result==='guest'){
      accountIdentity=null;window.ihStorage.session.setItem(guestKey,'1');
      updateAccountHeader();return true;
    }
    if(result==='authenticated'){
      // A frame message never establishes identity: re-read the secure session.
      const res=await fetch('/api/account/me',{credentials:'same-origin',cache:'no-store'});
      if(!res.ok)throw Error('Hesap doğrulanamadı. Lütfen yeniden dene.');
      const state=await res.json();
      if(!state.authenticated||!state.account?.username)throw Error('Giriş tamamlanamadı.');
      accountIdentity={username:state.account.username,avatarId:state.account.avatarId,role:state.account.role};
      window.ihStorage.session.removeItem(guestKey);updateAccountHeader();return true;
    }
    return false;
  }catch(err){
    notify(err.message||'Giriş ekranı açılamadı. Sayfayı yenileyerek tekrar dene.');
    // Do not expose playable controls if the initial gateway fails.
    if(!allowCancel){app.inert=true;app.setAttribute('aria-hidden','true');}
    return false;
  }finally{entryPending=false;}
}
async function initEntryIdentity(){
  try{
    const result=await fetch('/api/account/me',{credentials:'same-origin',cache:'no-store'});
    // If account service is down, explicit guest choice remains available.
    if(result.status===503||result.status===404)return guestOrGateway();
    if(!result.ok)throw Error('Hesap servisi hatası.');
    const data=await result.json();
    if(data.authenticated&&data.account?.username){
      accountIdentity={username:data.account.username,avatarId:data.account.avatarId,role:data.account.role};
      window.ihStorage.session.removeItem(guestKey);updateAccountHeader();return true;
    }
    accountIdentity=null;updateAccountHeader();
    return guestOrGateway();
  }catch{
    // Never bypass the entry decision when the account service fails.
    status('Hesap servisine erişilemiyor');
    return guestOrGateway();
  }
}
function liveConnectionLabel(){return pingRoundTrip===null?'Canlı bağlantı':`Canlı · ${pingRoundTrip} ms`;}
function watchConnection(){
  if(!current||document.hidden||!socket||socket.readyState!==WebSocket.OPEN||!socketVerified)return;
  const now=Date.now();
  if(pingStartedAt&&now-pingStartedAt>12000){
    status('Bağlantı yenileniyor…');
    try{socket.close(4000,'Heartbeat timeout');}catch{}
    return;
  }
  if(!pingStartedAt&&now-lastPingAt>=15000){
    lastPingAt=now;pingStartedAt=now;
    try{socket.send('ping');}catch{try{socket.close();}catch{}}
  }
}
const createDraft={seats:4,count:48,every:2,inviteOnly:true};
const key=code=>'iyilik-hamlesi-online:'+code;
function invalidateGameAction(){gameActionTicket++;busy=false;}
function saveSession(code,payload){invalidateGameAction();current={code,token:payload.token,id:payload.playerId};
  window.ihStorage.local.setItem(key(code),JSON.stringify(current));window.ihStorage.local.setItem('iyilik-hamlesi-last-room',code);
  history.replaceState({},'',`/?room=${encodeURIComponent(code)}`);viewCode=code;
}
function session(code){try{return JSON.parse(window.ihStorage.local.getItem(key(code))||'null');}catch{return null;}}
function notify(message){const t=$('#toast');t.textContent=message;t.classList.remove('hidden');clearTimeout(notify.timer);notify.timer=setTimeout(()=>t.classList.add('hidden'),5200);}
function status(text,online=false){const s=$('#conn');s.textContent=text;s.classList.toggle('live',online);}
function syncClock(s){latencyOffset=Date.now()-(s.serverNow||Date.now());}
function deadline(){if(!room?.deadlineAt)return '—';const sec=Math.max(0,Math.ceil((room.deadlineAt-(Date.now()-latencyOffset))/1000));return `${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`}
function deadlineBox(){return `<span id="countdown" class="timer">${deadline()}</span>`;}
async function api(path,method='GET',body=null,token=current?.token){
  const options={method,headers:{'accept':'application/json','X-IH-Protocol':'2'}};
  if(body!==null){options.headers['content-type']='application/json';options.body=JSON.stringify(body);}
  if(token)options.headers.authorization='Bearer '+token;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
  options.signal=controller.signal;let retries=0;
  try{
    while(true){
      try{
        const response=await fetch(path,options);let data;
        try{data=await response.json();}catch(error){if(response.ok)throw error;data={};}
        if(!response.ok){const error=new Error(data?.error||`Sunucu hatası (${response.status})`);error.status=response.status;throw error;}
        return data;
      }catch(cause){
        if(cause?.status)throw cause;
        const transport=controller.signal.aborted||cause?.name!=='SyntaxError';
        if(method==='GET'&&transport&&!controller.signal.aborted&&retries++===0)continue;
        const error=new Error(controller.signal.aborted?'Sunucu yanıtı zaman aşımına uğradı.':transport?'Sunucuya ulaşılamıyor. İnternet bağlantını kontrol et.':'Sunucudan geçersiz yanıt alındı.');
        error.transportFailure=transport;throw error;
      }
    }
  }finally{clearTimeout(timeout);}
}
async function action(type,extra={}){
  if(busy||!current||!room||room.code!==current.code)return;
  const acting=current,ticket=++gameActionTicket,live=()=>ticket===gameActionTicket&&current===acting&&room?.code===acting.code;
  busy=true;window.IHTable.syncButtons(room,current,true);
  try{const r=await api(`/api/room/${acting.code}/action`,'POST',{action:{type,...extra}},acting.token);
    if(live())setRoom(r.room);
  }catch(err){
    if(!live())return;
    let recovered=false;
    if(err.transportFailure){
      // The POST may already have committed. Read the room; never replay it.
      try{const latest=await api(`/api/room/${acting.code}`,'GET',null,acting.token);
        if(live()){setRoom(latest.room);recovered=true;}
      }catch{}
    }
    if(live())notify(recovered?'Bağlantı kısa süreli kesildi. Oyun durumu kontrol edildi.':err.message);
  }finally{if(live()){busy=false;window.IHTable.syncButtons(room,current,false);}}
}
function syncChatOnly(next){
  trackChat(next);
  const list=$('#chat-messages'),nearBottom=list&&list.scrollHeight-list.scrollTop-list.clientHeight<75;
  room.chat=next.chat||[];room.chatRevision=next.chatRevision||0;
  if(list){list.innerHTML=chatMessages();if(nearBottom)list.scrollTop=list.scrollHeight;}
}
function setRoom(next){
  if(!current||next.code!==current.code)return;
  const previous=room?.code===next.code?room:null,oldVersion=previous?.revision,newVersion=next.revision;
  if(previous&&Number.isSafeInteger(oldVersion)&&Number.isSafeInteger(newVersion)){
    // HTTP polling may finish after a newer WebSocket packet. Never rewind.
    if(newVersion<oldVersion)return;
    if(newVersion===oldVersion){
      if((next.chatRevision||0)>(previous.chatRevision||0))syncChatOnly(next);
      syncClock(next);return; // Same game state: avoid costly full DOM replacement.
    }
  }
  // A chat packet can be newer than a separately generated game snapshot.
  if(previous&&(previous.chatRevision||0)>(next.chatRevision||0)){
    next.chat=previous.chat;next.chatRevision=previous.chatRevision;
  }
  if(previous?.players){
    if(next.status==='waiting'&&next.expBlockedByBots&&!previous.expBlockedByBots)
      notify('Bu oyun masasına bot eklendiği için maç sonunda EXP kazanımı olmayacaktır. Botla başlayan maçlarda AFK veya erken ayrılma nedeniyle EXP kesintisi de yapılmaz.');
    for(const p of next.players){const old=previous.players.find(x=>x.id===p.id);
      if(next.status==='playing'&&p.bot&&old&&!old.bot)notify(`${p.name} yerine bot oynuyor.`);
    }
  }
  if(previous?.code===next.code&&Array.isArray(previous.targets)){
    const completed=(next.targets||[]).filter(goal=>goal.winnerId&&
      previous.targets.some(old=>old.id===goal.id&&!old.winnerId));
    if(completed.length)notify(completed.map(goal=>{
      const name=next.players.find(p=>p.id===goal.winnerId)?.name||'Bir oyuncu';
      return `${name}, “${goal.title}” hedefini tamamladı.`;
    }).join(' '));
  }
  const focused=document.activeElement;
  const bidInput=focused?.closest?.('#bid-form')?focused.id:null;
  const sameCard=previous?.scenario?.id&&previous.scenario.id===next.scenario?.id;
  const storyScroll=sameCard?$('.story-scroll')?.scrollTop||0:0;
  const input=focused?.id==='chat-text'?focused:null;
  const selection=input?[input.selectionStart,input.selectionEnd]:null;
  const oldList=$('#chat-messages');
  const fromBottom=oldList?Math.max(0,oldList.scrollHeight-oldList.scrollTop-oldList.clientHeight):0;
  trackChat(next);
  window.IHTable.transition(previous,next);
  window.ihAudio?.transition(previous,next,current);
  room=next;syncClock(next);render();
  if($('.story-scroll'))$('.story-scroll').scrollTop=storyScroll;
  if(bidInput)document.getElementById(bidInput)?.focus({preventScroll:true});
  const list=$('#chat-messages');
  if(list)list.scrollTop=fromBottom<75?list.scrollHeight:Math.max(0,list.scrollHeight-list.clientHeight-fromBottom);
  if(input){
    const nextInput=$('#chat-text');
    if(nextInput){nextInput.focus({preventScroll:true});try{nextInput.setSelectionRange(...selection);}catch{}}
  }
}
function disconnect(){
  clearTimeout(socketRetry);socketVerified=false;pingStartedAt=0;pingRoundTrip=null;lastPingAt=0;
  if(socket){const old=socket;socket=null;old.onclose=null;old.close();}
}
function connect(){
  disconnect();if(!current)return;
  const connecting=current;
  const ws=new WebSocket(`${location.protocol==='https:'?'wss:':'ws:'}//${location.host}/api/ws?room=${encodeURIComponent(connecting.code)}`);
  const activeSocket=()=>socket===ws&&current?.code===connecting.code&&current?.token===connecting.token;
  socket=ws;status('Bağlanıyor…');
  ws.onopen=()=>{if(socket!==ws)return;
    if(!activeSocket()){disconnect();return;}
    ws.send(JSON.stringify({type:'auth',code:connecting.code,token:connecting.token}));};
  ws.onmessage=ev=>{
    if(!activeSocket())return;
    if(ev.data==='pong'){
      if(pingStartedAt){pingRoundTrip=Math.max(0,Date.now()-pingStartedAt);pingStartedAt=0;
        if(socketVerified)status(liveConnectionLabel(),true);}
      return;
    }
    let payload;try{payload=JSON.parse(ev.data)}catch{return;}
    if(payload.type==='state'&&payload.room&&payload.room.code===current?.code){
      setRoom(payload.room);socketVerified=true;reconnectFailures=0;
      status(liveConnectionLabel(),true);watchConnection();
    }
    if(payload.type==='chat'&&payload.code===current?.code)addChatMessage(payload.message,payload.chatRevision);
    if(payload.type==='replaced'){exitLocally();loadRooms();notify('İki tur hareketsiz kaldığın için yerini bot devraldı.');return;}
    if(payload.type==='left'||payload.type==='room-closed'){exitLocally();loadRooms();notify('Odadan ayrıldın.');return;}
    if(payload.type==='error'){notify(payload.error);status('Bağlantı hatası');if(payload.terminal){exitLocally();loadRooms();}}
  };
  ws.onerror=()=>{if(activeSocket())status('Yeniden bağlanıyor…');};
  ws.onclose=()=>{
    if(!activeSocket())return;
    socketVerified=false;pingStartedAt=0;status('Yeniden bağlanıyor…');
    reconnectFailures=Math.min(reconnectFailures+1,5);
    socketRetry=setTimeout(connect,Math.min(12000,1600*2**(reconnectFailures-1)));
  };
}
async function loadRoom(code){invalidateGameAction();disconnect();const remembered=session(code);viewCode=code;
  if(!remembered){current=null;room=null;render();return;}
  current=remembered;
  try{const data=await api(`/api/room/${code}`,'GET',null,remembered.token);
    if(current!==remembered||viewCode!==code)return;
    setRoom(data.room);connect();}
  catch(err){if(current!==remembered||viewCode!==code)return;
    if([401,404].includes(err.status)){exitLocally();await loadRooms();}else{current=null;room=null;render();}notify(err.message);}
}
async function loadRooms(){try{
 rooms=(await api('/api/rooms')).rooms||[];
 if(!entryPending&&!current&&!viewCode){if($('#create-form')&&$('.rooms'))$('.rooms').innerHTML=roomListHTML();else render();}
}catch(err){if(!current)status('Sunucu erişilemiyor');}}
function forgetSession(code){if(!code)return;try{window.ihStorage.local.removeItem(key(code));
 if(window.ihStorage.local.getItem('iyilik-hamlesi-last-room')===code)window.ihStorage.local.removeItem('iyilik-hamlesi-last-room');}catch{}}
function exitLocally(){invalidateGameAction();window.IHTable.cancelMotion();window.ihVoice?.stopLocal?.();window.ihAudio?.stop();chatDraft='';communicationsOpen=false;chatSeenRoom='';seenChatIds.clear();unreadChatCount=0;const code=current?.code;disconnect();forgetSession(code);current=null;room=null;viewCode='';offerDraft={};
 history.replaceState({},'','/');status('Hazır');render();}
async function menuHome(){
 if(busy)return;
 const leaving=current;
 if(leaving){busy=true;
  try{await window.ihVoice?.leave?.();await api(`/api/room/${leaving.code}/leave`,'POST',{},leaving.token);}
  catch(err){if(![401,404].includes(err.status)){notify('Odadan çıkılamadı: '+err.message);return;}}
  finally{busy=false;}
 }
 exitLocally();await loadRooms();
}
function captureCreate(){const form=$('#create-form');if(!form)return;
 if($('#create-name'))formName=$('#create-name').value;
 createDraft.seats=Number($('#seats').value);
 createDraft.inviteOnly=$('#create-private')?.checked!==false;
 createDraft.every=Number($('#every').value);
 const count=Number($('#count').value);
 createDraft.count=count>=createDraft.seats&&count<=48&&count%createDraft.seats===0?count:Math.floor(48/createDraft.seats)*createDraft.seats;
}
function score(p){return `<span class="dp">${p.dp}<small class="tiny"> DP</small></span>`;}
function resources(p){return `<div class="resgrid">${R.map(k=>`<div class="res" data-resource="${k}" title="${labels[k]}"><small>${icon(iconNames[k])}${labels[k]}</small><b>${p.resources[k]}</b></div>`).join('')}</div>`;}
function distance(p){return `<div class="distances"><span title="Cesur Adımlar">Cesaret ${p.goals.riskRemaining}</span><span title="Birikim Yarışı">Birikim ${p.goals.saveRemaining}</span><span title="Kaynakları Değerlendir">Sıfırlama ${p.goals.spendRemaining}</span></div>`;}
function applyFilters(){return rooms.filter(r=>(!filters.seats||String(r.seats)===filters.seats)&&(!filters.count||String(r.count)===filters.count)&&(!filters.every||String(r.every)===filters.every));}
function roomListHTML(){const list=applyFilters();return list.length?list.map(r=>`<article class="roomitem"><div><strong>${escapeHTML(r.code)}</strong><div class="room-meta">${r.joined}/${r.seats} kişi · ${r.count} senaryo · ${r.every} turda sürpriz</div></div><button class="btn small" data-click="enter" data-code="${r.code}">Katıl</button></article>`).join(''):'<div class="empty">Bu düzende açık oda yok.</div>';}
function home(){return `
<section class="hero landing-hero">
  <div class="hero-copy">
    <img class="hero-logo" src="/logo.png" alt="İyilik Hamlesi" />
    <h1>Bir masa.<br>Birçok ihtimal.<br><em>Senin hamlen.</em></h1>
    <p>Kartını aç, kaynaklarını biriktir, fırsatları değerlendir.</p>
    <div class="hero-deck" aria-hidden="true">
      <div class="mini-card"><span class="mini-label">BİRİKTİR</span>${icon('book')}<span class="mini-title">Yeni şeyler<br>öğren.</span><span class="mini-detail">İlim · Gelecek için bir kaynak</span></div>
      <div class="mini-card"><span class="mini-label">HER TUR BİR ŞANS</span>${icon('rosette')}<span class="mini-title">Kartını<br>keşfet.</span><span class="mini-detail">A · B · C</span></div>
      <div class="mini-card"><span class="mini-label">DAYANIŞMA</span>${icon('handshake')}<span class="mini-title">Birlikte<br>kazan.</span><span class="mini-detail">Kaynaklarını kullan</span></div>
    </div>
  </div>
  <div class="home-panels">
  <section class="card setup-panel" aria-labelledby="setup-title">
    <p class="eyebrow">YENİ OYUN</p><h2 id="setup-title">Masayı hazırlayalım.</h2>
    <form id="create-form">
      ${accountIdentity?`<div class="form-field"><span class="registered-player-name">Oyuncu: <strong>${playerName({name:accountIdentity.username,avatarId:accountIdentity.avatarId,role:accountIdentity.role,registered:true})}</strong></span><input type="hidden" name="name" value="${escapeHTML(accountIdentity.username)}"></div>`:`<div class="form-field"><label for="create-name">Adın</label><input id="create-name" name="name" maxlength="24" minlength="2" autocomplete="nickname" placeholder="Takma ad" required value="${escapeHTML(formName)}"></div>`}
      <div class="form-field"><label for="seats">Oyuncu sayısı</label><select id="seats" name="seats">${[2,3,4,5,6,7,8].map(n=>`<option value="${n}" ${n===createDraft.seats?'selected':''}>${n} oyuncu</option>`).join('')}</select></div>
      <div class="form-field"><label for="count">Senaryo</label><select id="count" name="count"></select></div>
      <div class="form-field"><label for="every">Sürpriz sıklığı</label><select id="every" name="every">${[1,2,3].map(n=>`<option value="${n}" ${n===createDraft.every?'selected':''}>${n} turda bir</option>`).join('')}</select></div>
      <label class="voice-private-option"><input id="create-private" name="private" type="checkbox" ${createDraft.inviteOnly?'checked':''}> Özel oda — yalnızca davet bağlantısı veya oda koduyla katılım (sesli sohbet için)</label>
      <button class="btn primary block" type="submit">Oda oluştur ${icon('arrow')}</button>
    </form>
  </section>
<section class="open-rooms-section">
  <div class="card room-browser">
    <div class="headingrow"><div><p class="eyebrow">OYUN MASALARI</p><h2>Açık odalar</h2></div><button class="btn ghost small" data-click="refresh">Yenile</button></div>
    <form id="room-code-form" class="room-code-entry" autocomplete="off">
      <label for="room-code-input">Kodla Giriş Yap</label>
      <p class="subtle">Özel odalar listelenmez; 6 karakterli oda koduyla katılabilirsin.</p>
      <div class="room-code-entry-controls">
        <input id="room-code-input" name="roomCode" type="text" autocapitalize="characters" spellcheck="false" autocomplete="off" minlength="6" maxlength="6" pattern="[A-HJ-NP-Za-hj-np-z2-9]{6}" placeholder="Örn. ABC234" required>
        <button class="btn primary" type="submit">Kodla Giriş Yap ${icon('arrow')}</button>
      </div>
    </form>
    <div class="filters">
      <div><label for="filter-seats">Kişi</label><select id="filter-seats"><option value="">Tümü</option>${[2,3,4,5,6,7,8].map(n=>`<option value="${n}" ${filters.seats===String(n)?'selected':''}>${n} kişi</option>`).join('')}</select></div>
      <div><label for="filter-count">Senaryo</label><select id="filter-count"><option value="">Tümü</option>${[8,12,16,24,32,40,42,45,48].map(n=>`<option value="${n}" ${filters.count===String(n)?'selected':''}>${n} kart</option>`).join('')}</select></div>
      <div><label for="filter-every">Sürpriz</label><select id="filter-every"><option value="">Tümü</option>${[1,2,3].map(n=>`<option value="${n}" ${filters.every===String(n)?'selected':''}>${n} tur</option>`).join('')}</select></div>
    </div>
    <div class="rooms">${roomListHTML()}</div>
  </div>
</section></div></section>`;}
function joinScreen(code){return `
<section class="hero"><p class="eyebrow">DAVET KODU · ${escapeHTML(code)}</p><h1>Masaya katıl.</h1></section>
<section class="card" style="max-width:540px">
  <form id="join-form">
    ${accountIdentity?`<div class="form-field"><span class="registered-player-name">Oyuncu: <strong>${playerName({name:accountIdentity.username,avatarId:accountIdentity.avatarId,role:accountIdentity.role,registered:true})}</strong></span><input type="hidden" name="name" value="${escapeHTML(accountIdentity.username)}"></div>`:`<div class="form-field"><label for="join-name">Adın</label><input name="name" id="join-name" minlength="2" maxlength="24" placeholder="Takma ad" required autocomplete="nickname" value="${escapeHTML(formName)}"></div>`}
    <button class="btn primary block" type="submit">Odaya gir ${icon('arrow')}</button>
  </form>
  <div class="divider"></div><button class="btn ghost small" data-click="home">Oda listesi</button>
</section>`;}
let lobbyBotBusy=false;
async function manageLobbyBot(operation,playerId){
 if(busy||lobbyBotBusy||!current||room?.status!=='waiting'||current.id!==room.hostId)return;
 const saved=current;lobbyBotBusy=true;render();
 try{
   const result=await api(`/api/room/${saved.code}/bots`,'POST',
     operation==='add'?{action:'add'}:{action:'remove',playerId},saved.token);
   if(current===saved)setRoom(result.room);
 }catch(error){if(current===saved)notify(error.message);}
 finally{lobbyBotBusy=false;if(current===saved)render();}
}
function botExpNotice(){
  return room?.expBlockedByBots?'<p class="notice warn bot-exp-warning" role="status" title="Bu oyun masasına bot eklendiği için maç sonunda EXP kazanımı olmayacaktır. Botla başlayan maçlarda AFK veya erken ayrılma nedeniyle EXP kesintisi de yapılmaz.">Botlu masa: EXP kazanımı olmayacaktır. AFK / erken ayrılma kesintisi uygulanmaz.</p>':'';
}
function communicationsPanels(){
  return `<div class="communications-grid">${chatPanel()}${voicePanel()}</div>`;
}
function lobby(){
 const filled=room.players.length===room.settings.seats,host=current?.id===room.hostId,link=`${location.origin}/?room=${room.code}`;
 return `
<div class="headingrow lobby-heading"><div><p class="eyebrow">ODA ${room.code}</p><h1>Bekleme Odası</h1></div>${botExpNotice()}<span class="pill">${room.players.length}/${room.settings.seats} oyuncu</span></div>
<div class="lobbygrid">
  <section class="card lobby-players"><h2>Oyuncular</h2>
    <div class="playerlist">${room.players.map(p=>`<div class="playerline ${p.bot?'bot-player':''}" data-player-id="${escapeHTML(p.id)}"><strong>${playerName(p)} ${p.host?'♛':''}</strong><div class="playerline-actions"><span class="pill ${p.bot||p.online?'active':''}">${p.bot?'Bot · Hazır':p.online?'Bağlı':'Bağlanıyor'}</span>${host&&p.bot?`<button type="button" class="btn ghost small bot-remove" data-click="remove-bot" data-player-id="${escapeHTML(p.id)}" aria-label="${escapeHTML(p.name)} botunu odadan çıkar" title="Botu çıkar" ${lobbyBotBusy?'disabled':''}>${icon('x')}</button>`:''}</div></div>`).join('')}</div>
    <div class="lobby-actions">
      ${host?`<button type="button" class="btn gold" data-click="add-bot" ${filled||room.players.filter(p=>p.bot).length>=7||lobbyBotBusy?'disabled':''}>Bot ekle</button>
      <button class="btn primary" data-click="start" ${filled&&!lobbyBotBusy?'':'disabled'}>Oyunu başlat ${icon('arrow')}</button>`:'<p class="subtle">Oda sahibinin başlatması bekleniyor.</p>'}
    </div>
    ${host?'<p class="subtle lobby-help">Botlar başarı sırasıyla eklenir; başlamadan önce × ile çıkarabilirsin.</p>':''}
    ${host&&!filled?'<p class="subtle lobby-waiting">Oyuncular bekleniyor…</p>':''}
  </section>
  <section class="card lobby-invite"><h2>Davet et</h2>
    <div class="room-code">${room.code}</div>
    <button class="btn gold block" data-click="copy" data-link="${escapeHTML(link)}">Bağlantıyı kopyala</button>
    <div class="divider"></div>
    <h3>Oda düzeni</h3>
    <p class="subtle">${room.settings.seats} oyuncu · ${room.settings.count} senaryo · ${room.settings.every} turda bir sürpriz${room.inviteOnly?' · Özel oda':''}</p>
    <div class="lobby-leave"><button class="btn ghost small" data-click="home">Odadan çık</button></div>
  </section>
</div>${communicationsPanels()}`;
}
function goalCards(){
 const me=room.players.find(p=>p.id===current.id),open=room.targets.filter(g=>!g.winnerId).length;
 return `<section class="goals-section"><div class="headingrow"><h2>Ortak hedefler</h2><span class="pill">${open}/3 açık</span></div>
 <div class="goals">${room.targets.map(g=>{
   const won=!!g.winnerId,winner=room.players.find(p=>p.id===g.winnerId);
   const remaining=g.id==='risk'?me.goals.riskRemaining:g.id==='save'?me.goals.saveRemaining:me.goals.spendRemaining;
   const description=g.id==='risk'?'Üst üste 5 senaryo PAS’sız oyna.':
     g.id==='save'?`Bir kaynakta ${g.threshold} birime ulaş.`:'Dört kaynağını da sıfırla.';
   const total=g.id==='risk'?5:g.id==='save'?g.threshold:12;
   const progress=g.id==='spend'?Math.max(0,100*(1-remaining/total)):Math.max(0,100*(1-remaining/total));
   const units=g.id==='risk'?'tur':g.id==='save'?'kaynak':'kaynak';
   return `<article class="goal ${won?'won':''}">
     <div class="goal-top"><h3>${escapeHTML(g.title)}</h3><strong class="prize">+${g.reward} DP</strong></div>
     <p>${description}</p>
     <div class="progress"><i style="width:${won&&winner?.id===me.id?100:Math.min(100,progress)}%"></i></div>
     <div class="subtle">${won?`Kazanan: ${escapeHTML(winner?.name||'Oyuncu')}`:`Kalan: ${remaining} ${units}`}</div>
   </article>`;
 }).join('')}</div></section>`;
}
function updateGameHeader(){
 const hud=$('#game-hud');if(!hud)return;
 const playing=!!current&&room?.status==='playing';
 hud.hidden=!playing;
 if(!playing){hud.innerHTML='';return;}
 const active=room.players.find(p=>p.id===room.activeId);
 const turn=room.phase==='auction'?'Açık artırma':room.activeId===current.id?'Sıra sende':active?.name||'—';
 const turnLabel=room.phase!=='auction'&&room.activeId!==current.id&&active?playerName(active):escapeHTML(turn);
 hud.innerHTML=`<div class="hud-stat hud-room"><span>Oda kodu</span><strong>${escapeHTML(room.code)}</strong></div>
 <div class="hud-stat" title="Oynanan / toplam senaryo"><span>Senaryo</span><strong>${room.completed}/${room.settings.count}</strong></div>
 <div class="hud-stat" title="Açılan / toplam sürpriz"><span>Sürpriz</span><strong>${room.surpriseIndex}/12</strong></div>
 <div class="hud-stat hud-turn ${room.activeId===current.id?'your-turn':''}" title="${escapeHTML(turn)}"><span>Sıra</span><strong>${turnLabel}</strong></div>
 <div class="hud-stat hud-clock"><span>Kalan süre</span>${deadlineBox()}</div>
 <div class="hud-actions">
 <button class="btn ghost small" data-click="home">Odadan çık</button></div>`;
}
// Presentation helpers share the authoritative room snapshot; no scoring rules here.
function sidebar(){return window.IHTable.scoreboard(room,current,icon);}
function scenarioLuck(){return window.IHTable.actions(room,current,icon);}
function controls(s){
 const mine=room.activeId===current.id;
 if(s==='ready')return `<div class="card stage-empty"><div class="deck-symbol">${icon('rosette')}</div><h2>Sıradaki senaryo</h2>
  ${mine?'<button class="btn primary" data-click="draw">Kartı aç →</button>':`<p>${escapeHTML(room.players.find(p=>p.id===room.activeId)?.name||'Sıradaki oyuncu')} bekleniyor.</p>`}</div>`;
 if(['scenario','chance','scenario-result'].includes(s)){
  const card=room.scenario,cat=categoryMeta[card.category]||{name:'Senaryo',color:'#277b85',icon:'rosette'};
  return `<article class="story-card scenario-card" style="--accent:${cat.color}">
    <header class="card-masthead"><span class="card-emblem">${icon(cat.icon)}</span>
      <div class="card-heading"><span class="card-category">${escapeHTML(cat.name)}</span><h2>${escapeHTML(card.title)}</h2></div>
      <span class="card-id">${escapeHTML(card.id)}</span>
    </header>
    <div class="card-inner"><div class="story-scroll" tabindex="0" role="region" aria-label="Senaryo ve sonuç seçenekleri">
      <p class="scenario-text">${escapeHTML(card.text)}</p>
      ${window.IHTable.deck(room,mine,icon)}
    </div>${scenarioLuck()}</div></article>`;
 }
 if(s==='surprise-ready')return `<div class="card stage-empty"><div class="deck-symbol" style="background:#aa8235">${icon('gift')}</div><h2>Sürpriz zamanı!</h2>
   ${current.id===room.hostId?'<button class="btn gold" data-click="open-surprise">Sürprizi aç →</button>':'<p>Sürpriz açılıyor…</p>'}</div>`;
 if(s==='auction')return auction();
 if(s==='surprise-result')return `<div class="card stage-empty">
   <p class="eyebrow">SÜRPRİZ SONUCU</p><h2>${escapeHTML(room.event?.title||'Sürpriz')}</h2>
   <div class="result ${room.eventResult?.burned?'error':'result-positive'}">
     <strong>${room.eventResult?.burned?'Kart yandı':'Sürpriz tamamlandı'}</strong>
     <p>${room.eventResult?.burned?escapeHTML(room.eventResult.reason):
       room.eventResult?.awards.map(a=>`${escapeHTML(room.players.find(p=>p.id===a.playerId)?.name||'Oyuncu')} +${a.dp} DP`).join(' · ')}</p>
   </div></div>`;
 return '<div class="card">Oyun hazırlanıyor…</div>';
}
function auction(){
 const e=room.event,a=room.auction,me=room.players.find(p=>p.id===current.id);
 const allowed=Object.entries(e.cost).every(([k,n])=>me.resources[k]>=n)&&!a.withdrawn.includes(me.id);
 const top=a.leaders.includes(me.id),v=a.consent?.[me.id];
 let html=`<article class="story-card surprise-card" style="--accent:#b68a38">
 <header class="card-masthead"><span class="card-emblem">${icon('gift')}</span>
   <div class="card-heading"><span class="card-category">SÜRPRİZ OLAY</span><h2>${escapeHTML(e.title)}</h2></div>
   <span class="prize">+${e.reward} DP</span>
 </header><div class="card-inner"><div class="auction-scroll" tabindex="0" role="region" aria-label="Sürpriz ve teklifler">
 <p class="scenario-text">${escapeHTML(e.text)}</p>
 <p class="eventcost">Asgari: ${Object.entries(e.cost).map(([k,n])=>`${n} ${labels[k]}`).join(' + ')}</p>
 <div class="auctionlist">${room.players.map(p=>{const offer=a.bids[p.id];return `<div class="bidrow ${a.leaders.includes(p.id)?'lead':''}">
   <span>${playerName(p)}${p.bot?' · BOT':''}</span>
   <strong>${offer?Object.entries(offer).map(([k,n])=>`${n} ${labels[k]}`).join(' + '):'—'}</strong>
 </div>`;}).join('')}</div></div><div class="auction-actions">`;
 if(a.stage==='open'){
   if(allowed)html+=`<form id="bid-form" class="controls">
     <div class="offerfields">${Object.entries(e.cost).map(([k,min])=>`<div><label for="offer-${k}">${labels[k]} · en az ${min}</label>
        <input type="number" id="offer-${k}" name="${k}" min="${min}" max="${me.resources[k]}" step="1"
        value="${Math.min(me.resources[k],Math.max(min,offerDraft[k]||a.bids[me.id]?.[k]||min))}" required></div>`).join('')}</div>
     <button class="btn gold block" type="submit">${a.bids[me.id]?'Teklifi artır':'Teklif ver'} ${icon('arrow')}</button></form>`;
   else html+='<p class="notice">Yeterli kaynağın yok.</p>';
 }else if(a.stage==='tie-two'){
   html+='<h3>İttifak kararı</h3>';
   if(top&&v===undefined)html+='<div class="gap"><button class="btn primary" data-click="consent" data-yes="true">Kabul et</button><button class="btn ghost" data-click="consent" data-yes="false">Reddet</button></div>';
   else html+='<p class="subtle">Oyuncuların kararı bekleniyor.</p>';
   if(top&&a.reopens<a.maxReopens)html+='<button class="btn ghost small" data-click="reopen">Teklifi artır</button>';
 }else if(a.stage==='tie-many'){
   html+='<h3>Eşit teklifler</h3>';
   if(top)html+='<div class="gap"><button class="btn warn" data-click="withdraw">Çekil</button>'+ (a.reopens<a.maxReopens?'<button class="btn ghost" data-click="reopen">Teklifi artır</button>':'')+'</div>';
 }else if(a.stage==='rejected'){
   html+='<h3>İttifak kurulmadı</h3>';
   if(top&&a.reopens<a.maxReopens)html+='<button class="btn ghost" data-click="reopen">Teklifi artır</button>';
 }else html+='<p class="subtle">Teklifler sonuçlanıyor…</p>';
 return html+'</div></div></article>';
}
function playing(){
 const r=room;
 return `<section class="headingrow game-top"><h1>Oyun masası</h1>${botExpNotice()}
 <details id="game-comms" class="game-comms" ${communicationsOpen?'open':''}>
 <summary>${chatSummary()}</summary><div class="comms-popover"><div class="comms-heading"><h2>Oda iletişimi</h2><button class="ui-close" data-click="close-comms" aria-label="Sohbet panelini kapat">×</button></div>${communicationsPanels()}</div>
 </details></section>
 <div class="board fixed-table illustrated-table" data-phase="${escapeHTML(r.phase)}">
 ${goalCards()}<section class="gamearea" aria-label="Oyun kartı">${controls(r.phase)}</section>${sidebar()}</div>`;
}
function finished(){
 const ranked=[...room.players].sort((a,b)=>b.dp-a.dp),best=ranked[0]?.dp||0;
 return `<section class="hero"><p class="eyebrow">OYUN TAMAMLANDI</p><h1>Sonuçlar</h1></section>
 ${botExpNotice()}
 <section class="card"><div class="playerlist">${ranked.map((p,i)=>`<div class="playerline">
   <strong>${p.dp===best?icon('trophy'):i+1+'.'} ${playerName(p)}</strong>
   <span class="dp ${p.dp<0?'negative':''}">${window.IHTable.statValue(room,p,'dp')} DP</span></div>`).join('')}</div>
 <div class="divider"></div><h3>Ortak hedefler</h3>
 ${room.targets.map(g=>`<p class="subtle" style="margin:9px 0">${escapeHTML(g.title)} (+${g.reward} DP) ·
    <strong>${escapeHTML(room.players.find(p=>p.id===g.winnerId)?.name||'Kazanılmadı')}</strong></p>`).join('')}
 <div style="margin-top:24px"><button class="btn primary" data-click="home">Yeni oyun ${icon('arrow')}</button></div></section>${communicationsPanels()}`;
}
function ruleBlockHTML(b){
 if(b.type==='h3')return `<h3>${escapeHTML(b.text)}</h3>`;
 if(b.type==='bullet')return `<p class="rule-bullet">${escapeHTML(b.text)}</p>`;
 if(b.type==='table'){
   const rows=b.rows||[];
   return `<div class="rules-table-wrap"><table>
     <thead><tr>${(rows[0]||[]).map(x=>`<th>${escapeHTML(x)}</th>`).join('')}</tr></thead>
     <tbody>${rows.slice(1).map(row=>`<tr>${row.map(x=>`<td>${escapeHTML(x)}</td>`).join('')}</tr>`).join('')}</tbody>
   </table></div>`;
 }
 return `<p>${escapeHTML(b.text||'')}</p>`;
}
async function showRules(){
 const dialog=$('#rules-dialog'),content=$('#rules-content');
 if(!dialog||!content)return;
 if(!dialog.open)dialog.showModal();
 if(showRules.loaded)return;
 try{
   const response=await fetch('/rules.json?v=1.6.3');
   if(!response.ok)throw new Error('Kitapçık açılamadı.');
   const data=await response.json();
   if(!Array.isArray(data.sections)||!data.sections.length)throw new Error('Kitapçık bulunamadı.');
   content.innerHTML=data.sections.map(sec=>`<details>
     <summary>${escapeHTML(sec.title)}</summary>
     <div>${(sec.blocks||[]).map(ruleBlockHTML).join('')}</div>
   </details>`).join('');
   showRules.loaded=true;
 }catch(error){content.textContent='Kurallar şu anda yüklenemiyor. Daha sonra yeniden deneyin.';}
}


function chatMessages(){
 return (room?.chat||[]).map(m=>`<div class="chat-line ${m.playerId===current?.id?'own':''}"><strong>${playerName(room.players.find(p=>p.id===m.playerId)||{name:m.name})}</strong><span>${escapeHTML(m.text)}</span></div>`).join('')||'<p class="subtle">Henüz mesaj yok.</p>';
}
function voicePanel(){
 return '<section id="voice-panel" class="card voice-panel" aria-label="Sesli sohbet"><h3>Sesli sohbet</h3><p class="subtle">Ses hizmeti hazırlanıyor…</p></section>';
}
function chatPanel(){
 return `<section class="card chat-panel" aria-label="Oda sohbeti">
  <h3>Oda sohbeti</h3><div id="chat-messages" class="chat-messages" role="log" aria-live="polite">${chatMessages()}</div>
  <form id="chat-form" class="chat-form" autocomplete="off"><label for="chat-text">Mesaj</label>
    <div class="chat-compose"><input id="chat-text" name="text" maxlength="160" placeholder="Mesaj yaz…" value="${escapeHTML(chatDraft)}" required><button class="btn primary small" type="submit">Gönder</button></div>
  </form><p class="subtle chat-hint">Bağlantı, telefon veya kişisel bilgi paylaşma.</p></section>`;
}
function addChatMessage(message,revision){
 if(!room||!current)return;
 if(Number.isSafeInteger(revision))room.chatRevision=Math.max(room.chatRevision||0,revision);
 room.chat??=[];if(room.chat.some(m=>m.id===message.id))return;
 trackChat({...room,chat:[message]});
 room.chat.push(message);room.chat=room.chat.slice(-40);
 const list=$('#chat-messages');if(list){const bottom=list.scrollHeight-list.scrollTop-list.clientHeight<75;
   list.innerHTML=chatMessages();if(bottom)list.scrollTop=list.scrollHeight;}
}
async function sendChat(){
 if(!current||!room||chatSending)return;
 const text=chatDraft.trim();if(!text)return;
 chatSending=true;
 try{const saved=current;const result=await api(`/api/room/${saved.code}/chat`,'POST',{text},saved.token);
  if(current===saved){chatDraft='';const input=$('#chat-text');if(input)input.value='';addChatMessage(result.message,result.chatRevision);}
 }catch(err){notify(err.message);}finally{chatSending=false;}
}

function render(){
 const drawer=$('#game-comms');if(drawer&&current&&room?.status==='playing')communicationsOpen=drawer.open;
 document.body.dataset.screen=!current?(viewCode?'join':'home'):room?.status||'loading';
 updateAccountHeader();updateGameHeader();captureCreate();if(!current){app.innerHTML=viewCode?joinScreen(viewCode):home();if(!viewCode)fillCounts();return;}
 if(!room){app.innerHTML='<section class="card"><h2>Odaya bağlanılıyor…</h2></section>';return;}
 app.innerHTML=room.status==='waiting'?lobby():room.status==='finished'?finished():playing();
 window.IHTable.afterRender(room,current,busy);
 window.ihVoice?.paint?.();}
function fillCounts(){const seats=$('#seats'),count=$('#count');if(!seats||!count)return;const n=Number(seats.value);createDraft.seats=n;
 if(createDraft.count<n||createDraft.count>48||createDraft.count%n!==0)createDraft.count=Math.floor(48/n)*n;
 count.innerHTML=Array.from({length:Math.floor(48/n)},(_,i)=>(i+1)*n).map(c=>`<option value="${c}" ${c===createDraft.count?'selected':''}>${c} kart · kişi başı ${c/n}</option>`).join('');}
async function postClick(target){if(entryPending)return;const id=target.dataset.click;
 if(id==='rules'){await showRules();return;}
 if(id==='close-rules'){$('#rules-dialog')?.close();return;}
 if(id==='close-comms'){const drawer=$('#game-comms');if(drawer){drawer.open=false;communicationsOpen=false;drawer.querySelector('summary')?.focus({preventScroll:true});}return;}
 if(id==='home'){await menuHome();return;}
 if(id==='refresh'){await loadRooms();return;}
 if(id==='enter'){viewCode=target.dataset.code;const sess=session(viewCode);if(sess){await loadRoom(viewCode);}else {history.pushState({},'','/?room='+viewCode);render();}return;}
 if(id==='copy'){try{await navigator.clipboard.writeText(target.dataset.link||location.href);notify('Davet bağlantısı kopyalandı.');}catch{notify('Bağlantıyı adres çubuğundan kopyalayabilirsin.');}return;}
 if(id==='add-bot')return manageLobbyBot('add');
 if(id==='remove-bot')return manageLobbyBot('remove',target.dataset.playerId);
 if(id==='start'){if(busy||lobbyBotBusy)return;busy=true;try{setRoom((await api(`/api/room/${current.code}/start`,'POST',{})).room);}catch(e){notify(e.message);}finally{busy=false;}return;}
 if(id==='draw'||id==='shuffle'||id==='pass'||id==='continue')return action(({draw:'DRAW',shuffle:'SHUFFLE',pass:'PASS',continue:'CONTINUE'})[id]);
 if(id==='choose'){if(window.IHTable.motionActive(room))return;return action('CHOOSE',{index:Number(target.dataset.index)});}
 if(id==='open-surprise')return action('OPEN_SURPRISE');
 if(id==='consent')return action('CONSENT',{yes:target.dataset.yes==='true'});
 if(id==='withdraw')return action('WITHDRAW');
 if(id==='reopen')return action('REOPEN');
}
$('#header-login-link')?.addEventListener('click',async e=>{
  e.preventDefault();
  if(!window.ihAccountNavigationAllowed())return;
  if(await openAccountEntry(true)){
    if(viewCode)await loadRoom(viewCode);else{await loadRooms();render();}
  }
});
$('#rules-dialog')?.addEventListener('click',e=>{if(e.target.id==='rules-dialog')e.target.close();});
document.addEventListener('click',e=>{if(e.target.closest('#brand')){e.preventDefault();menuHome();return;}const b=e.target.closest('[data-click]');if(b&&!b.disabled)postClick(b);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#game-comms')?.open&&!document.querySelector('dialog[open]')){const drawer=$('#game-comms');drawer.open=false;communicationsOpen=false;drawer.querySelector('summary')?.focus({preventScroll:true});}});
document.addEventListener('toggle',e=>{
 if(e.target.id!=='game-comms'||e.target!==$('#game-comms'))return;
 communicationsOpen=e.target.open;
 if(communicationsOpen){unreadChatCount=0;updateChatNotification();}
},true);
document.addEventListener('change',e=>{if(['seats','count','every'].includes(e.target.id)){captureCreate();if(e.target.id==='seats')fillCounts();}for(const k of ['seats','count','every'])if(e.target.id==='filter-'+k){filters[k]=e.target.value;if($('.rooms'))$('.rooms').innerHTML=roomListHTML();}});
document.addEventListener('input',e=>{if(e.target.id==='chat-text')chatDraft=e.target.value;if(e.target.id==='create-name'||e.target.id==='join-name')formName=e.target.value;if(e.target.name&&R.includes(e.target.name)&&e.target.closest('#bid-form'))offerDraft[e.target.name]=Number(e.target.value);});
document.addEventListener('submit',async e=>{
 if(entryPending){e.preventDefault();return;}
 if(e.target.id==='chat-form'){e.preventDefault();await sendChat();return;}
 if(e.target.id==='room-code-form'){
  e.preventDefault();if(busy||current)return;
  const code=String(new FormData(e.target).get('roomCode')||'').trim().toUpperCase();
  if(!/^[A-HJ-NP-Z2-9]{6}$/.test(code)){notify('Geçerli bir 6 karakterli oda kodu gir.');return;}
  busy=true;
  try{
   const remembered=session(code);
   if(remembered){await loadRoom(code);return;}
   await api(`/api/room/${code}/lookup`);
   if(accountIdentity){
    const joined=await api(`/api/room/${code}/join`,'POST',{name:accountIdentity.username},null);
    saveSession(code,joined);setRoom(joined.room);connect();
   }else{
    viewCode=code;history.pushState({},'',`/?room=${code}`);render();
   }
  }catch(err){notify(err.message);}
  finally{busy=false;}
  return;
 }
 if(e.target.id==='create-form'){
  e.preventDefault();if(busy)return;busy=true;
  const f=new FormData(e.target),name=String(f.get('name')||'').trim();
  const settings={seats:Number(f.get('seats')),count:Number(f.get('count')),every:Number(f.get('every'))};
  const privateRoom=f.has('private');
  try{const p=await api('/api/rooms','POST',{name,settings,private:privateRoom},null);saveSession(p.code,p);setRoom(p.room);connect();}catch(err){notify(err.message);}finally{busy=false;}
 }else if(e.target.id==='join-form'){
  e.preventDefault();if(busy)return;busy=true;const name=String(new FormData(e.target).get('name')||'').trim();
  try{const p=await api(`/api/room/${viewCode}/join`,'POST',{name},null);saveSession(viewCode,p);setRoom(p.room);connect();}catch(err){notify(err.message);}finally{busy=false;}
 }else if(e.target.id==='bid-form'){
  e.preventDefault();const f=new FormData(e.target);const offer={};for(const [k,v] of f)offer[k]=Number(v);
  await action('BID',{offer});
 }
});
window.addEventListener('popstate',()=>{const code=new URLSearchParams(location.search).get('room')?.toUpperCase()||'';if(code)loadRoom(code);else menuHome();});
setInterval(()=>{const counter=$('#countdown');if(counter){counter.textContent=deadline();counter.classList.toggle('urgent',room?.deadlineAt-Date.now()+latencyOffset<=5000);window.ihAudio?.tick(room,current,Math.max(0,Math.ceil((room.deadlineAt-Date.now()+latencyOffset)/1000)));}},250);
setInterval(watchConnection,3000);
const measureHeader=()=>document.documentElement.style.setProperty('--site-header-height',`${Math.ceil($('.bar').getBoundingClientRect().height)}px`);
if(window.ResizeObserver)new ResizeObserver(measureHeader).observe($('.bar'));
else window.addEventListener('resize',measureHeader);
measureHeader();
async function refreshSnapshot(){
 if(refreshInFlight||!current||!room)return;
 const saved=current;refreshInFlight=true;
 try{
   const result=await api(`/api/room/${saved.code}`,'GET',null,saved.token);
   if(current===saved)setRoom(result.room); // A newer HTTP state wins even if the socket looks open.
 }catch(err){
   if(current===saved&&[401,404].includes(err.status)){exitLocally();loadRooms();notify(err.message);}
 }finally{refreshInFlight=false;}
}
setInterval(async()=>{
 if(document.hidden)return;
 if(current&&room)await refreshSnapshot();
 else if(!viewCode)loadRooms();
},5000);
// Safari may suspend JavaScript timers when a tab is hidden or the Mac sleeps.
window.addEventListener('visibilitychange',()=>{
 if(document.hidden||!current)return;
 if(!socket||socket.readyState===WebSocket.CLOSED)connect();
 refreshSnapshot();watchConnection();
});
window.addEventListener('online',()=>{
 if(!current)return;
 if(!socket||socket.readyState!==WebSocket.OPEN)connect();
 refreshSnapshot();
});
window.addEventListener('pagehide',disconnect);
window.addEventListener('pageshow',e=>{if(e.persisted&&current){connect();refreshSnapshot();}});
(async()=>{
 status('Hazır');
 const intent=window.ihAccountIntent;
 window.ihAccountIntent=null;
 const accepted=intent?await openAccountEntry(false,intent.hash||''):await initEntryIdentity();
 if(!accepted)return;
 if(viewCode)await loadRoom(viewCode);
 else{await loadRooms();render();}
})();
