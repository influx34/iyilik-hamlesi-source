/* Public game profiles, mutual friends and in-app invitations. */
(()=>{
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const context=()=>window.ihSocialContext?.()||{};
 const header=document.querySelector('.bar-right');if(!header)return;
 let state={friends:[],incoming:[],outgoing:[],invitations:[]},known=null,viewer='',inFlight=null,working=false,profileName='',profileSequence=0,lastRender='',lastContext='';
 const sent=new Map();
 const button=document.createElement('button');button.type='button';button.id='friends-button';button.className='rules-link friends-button';button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','friends-dialog');
 const sound=header.querySelector('.sound-settings-button');if(sound)sound.after(button);else header.prepend(button);
 function makeDialog(id,title,label){
  const dialog=document.createElement('dialog');dialog.id=id;dialog.className='social-dialog';dialog.setAttribute('aria-labelledby',id+'-title');
  dialog.innerHTML=`<header class="social-head"><h2 id="${id}-title">${title}</h2><button type="button" class="ui-close" data-social-close aria-label="${label}">×</button></header><p class="social-notice" role="status" hidden></p><div class="social-content"></div>`;
  document.body.append(dialog);
  dialog.querySelector('[data-social-close]').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  return dialog;
 }
 const friendsDialog=makeDialog('friends-dialog','Arkadaşlar','Arkadaşlar penceresini kapat');
 const profileDialog=makeDialog('player-profile-dialog','Oyuncu profili','Oyuncu profilini kapat');
 profileDialog.addEventListener('close',()=>{profileSequence++;profileName='';});
 function notice(dialog,text,error=false){const el=dialog.querySelector('.social-notice');el.textContent=text;el.hidden=!text;el.classList.toggle('error',error);}
 async function api(path,body){
  const result=await fetch('/api/account/'+path,{credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})});
  const data=await result.json();if(!result.ok)throw Error(data.error||'İşlem tamamlanamadı.');return data;
 }
 function updateBadge(){
  const count=state.incoming.length+state.invitations.filter(i=>i.expiresAt>Date.now()).length;
  button.innerHTML=`Arkadaşlar${count?`<span class="friends-badge" aria-hidden="true">${count>99?'99+':count}</span>`:''}`;
  button.setAttribute('aria-label',count?`Arkadaşlar · ${count} yeni istek veya davet`:'Arkadaşlar');
 }
 const crown=p=>p?.role==='founder';
 const staff=p=>['founder','admin','moderator'].includes(p?.role);
 const frame=p=>staff(p)?' avatar-role role-'+p.role+(crown(p)?' avatar-crowned':''):'';
 function mini(p){return `<button type="button" class="friend-person" data-profile="${esc(p.username)}">${staff(p)?'<span class="'+frame(p)+'">':''}<img src="/avatars/${Number(p.avatarId)||1}.png" alt="" width="42" height="42">${staff(p)?'</span>':''}<span><strong>${esc(p.username)}</strong><small>Level ${Number(p.level)||1}${p.title?' · '+esc(p.title):''}</small></span></button>`;}
 const action=(kind,p,label,extra='')=>`<button type="button" class="btn ghost small" data-social="${kind}" data-username="${esc(p.username)}" ${extra}>${label}</button>`;
 function drawFriends(force=false){
  updateBadge();if(!friendsDialog.open)return;
  const c=context(),signature=JSON.stringify([state,c.account?.username,c.code,c.canInvite]);if(!force&&signature===lastRender)return;lastRender=signature;
  const content=friendsDialog.querySelector('.social-content'),scroll=content.scrollTop;
  const focus=document.activeElement?.closest('[data-social]');
  const focusKey=focus?{action:focus.dataset.social,username:focus.dataset.username}:null;
  if(!c.account){content.innerHTML='<p class="subtle">Arkadaş eklemek ve oda daveti almak için hesabınla giriş yap.</p>';return;}
  const invites=state.invitations.filter(i=>i.expiresAt>Date.now());
  let html='';
  if(invites.length)html+=`<section class="social-section"><h3>Oda davetleri</h3>${invites.map(i=>`<article class="friend-row">${mini(i.sender)}<p class="invite-description">${esc(i.code)} odasına davet ediyor.</p><div class="friend-actions"><button type="button" class="btn primary small" data-social="join" data-invitation="${esc(i.id)}" ${c.inRoom?'disabled':''}>${c.code===i.code?'Bu odadasın':c.inRoom?'Önce odandan ayrıl':'Odaya katıl'}</button><button type="button" class="btn ghost small" data-social="dismiss" data-invitation="${esc(i.id)}">Reddet</button></div></article>`).join('')}</section>`;
  if(state.incoming.length)html+=`<section class="social-section"><h3>Arkadaşlık istekleri</h3>${state.incoming.map(p=>`<article class="friend-row">${mini(p)}<div class="friend-actions">${action('accept',p,'Kabul et')}${action('reject',p,'Reddet')}</div></article>`).join('')}</section>`;
  html+=`<section class="social-section"><h3>Arkadaşlarım <span class="social-count">${state.friends.length}</span></h3>${state.friends.length?state.friends.map(p=>{
   const invited=sent.get(p.username)===c.code&&!!c.code;
   return `<article class="friend-row">${mini(p)}<div class="friend-actions">${c.canInvite?action('invite',p,invited?'Davet gönderildi':'Odaya davet et',invited?'disabled':''):''}${action('remove',p,'Arkadaşlıktan çıkar')}</div></article>`;
  }).join(''):'<p class="subtle">Henüz arkadaşın yok. Bir oyuncunun adına tıklayarak arkadaşlık isteği gönderebilirsin.</p>'}</section>`;
  if(state.outgoing.length)html+=`<section class="social-section"><h3>Gönderdiğin istekler</h3>${state.outgoing.map(p=>`<article class="friend-row">${mini(p)}<span class="subtle">Onay bekleniyor</span>${action('remove',p,'İsteği iptal et')}</article>`).join('')}</section>`;
  html+='<form class="social-search"><label for="friend-search">Kullanıcı adıyla oyuncu bul</label><div><input id="friend-search" name="username" minlength="3" maxlength="16" autocomplete="off" required placeholder="Kullanıcı adı"><button class="btn ghost" type="submit">Profili aç</button></div></form>';
  content.innerHTML=html;content.scrollTop=scroll;
  if(focusKey)[...content.querySelectorAll('[data-social]')].find(el=>el.dataset.social===focusKey.action&&el.dataset.username===focusKey.username)?.focus({preventScroll:true});
 }
 async function refresh(){
  const name=context().account?.username||'';
  if(viewer!==name){viewer=name;known=null;state={friends:[],incoming:[],outgoing:[],invitations:[]};sent.clear();lastRender='';drawFriends(true);}
  if(!name||document.hidden)return;if(inFlight)return inFlight;
  inFlight=(async()=>{
   try{
    const next=await api('social');if(context().account?.username!==name)return;
    const ids=new Set([...next.incoming.map(p=>'f:'+p.username),...next.invitations.map(i=>'i:'+i.id)]);
    if(known){
     const newRequest=next.incoming.find(p=>!known.has('f:'+p.username)),newInvite=next.invitations.find(i=>!known.has('i:'+i.id));
     if(newInvite||newRequest){window.ihAudio?.play('message');window.dispatchEvent(new CustomEvent('ih-social-notice',{detail:newInvite?`${newInvite.sender.username} seni odasına davet etti.`:`${newRequest.username} arkadaşlık isteği gönderdi.`}));}
    }
    const changed=JSON.stringify(state)!==JSON.stringify(next);
    known=ids;state=next;drawFriends();if(changed&&profileName&&profileDialog.open&&!working)void loadProfile(profileName,false);
   }catch(e){if(friendsDialog.open)notice(friendsDialog,e.message,true);}
   finally{inFlight=null;}
  })();return inFlight;
 }
 function history(games){return games.length?`<div class="account-history-list">${games.map(g=>`<article class="account-history-entry"><div><strong>${Number(g.rank)}. sıra · ${Number(g.netDp)} DP</strong><small>${esc(new Date(g.date).toLocaleDateString('tr-TR'))}</small>${g.winners?.length?`<small>Kazanan: ${g.winners.map(esc).join(', ')}</small>`:''}</div><span class="account-history-exp">+${esc(g.earnedExp)} EXP</span></article>`).join('')}</div>`:'<p class="subtle">Henüz kayıtlı oyun yok.</p>';}
 async function loadProfile(username,open=true){
  if(open){profileName=username;notice(profileDialog,'');profileDialog.querySelector('.social-content').innerHTML='<p class="subtle">Profil yükleniyor…</p>';if(!profileDialog.open)profileDialog.showModal();}
  const sequence=++profileSequence;
  try{
   const data=await api('profiles/'+encodeURIComponent(username));if(sequence!==profileSequence||!profileDialog.open)return;
   const p=data.profile;
   const percent=Math.max(0,Math.min(100,Number(BigInt(p.earnedThisLevel)*100n/BigInt(p.requiredForNextLevel))));
   let controls='';
   if(data.relationship==='self')controls='<p class="subtle">Bu senin profilin.</p>';
   else if(!data.canAddFriend)controls='<p class="subtle">Arkadaş eklemek için hesabınla giriş yap.</p>';
   else if(data.relationship==='friends')controls=`<span class="social-friend-status">✓ Arkadaşsınız</span>${context().canInvite?action('invite',p,sent.get(p.username)===context().code?'Davet gönderildi':'Odaya davet et',sent.get(p.username)===context().code?'disabled':''):''}${action('remove',p,'Arkadaşlıktan çıkar')}`;
   else if(data.relationship==='incoming')controls=`<p>${esc(p.username)} sana arkadaşlık isteği göndermiş.</p>${action('accept',p,'Kabul et')}${action('reject',p,'Reddet')}`;
   else if(data.relationship==='outgoing')controls=`<span class="subtle">Arkadaşlık isteği gönderildi.</span>${action('remove',p,'İsteği iptal et')}`;
   else controls=action('request',p,'Arkadaş ekle');
   profileDialog.querySelector('.social-content').innerHTML=`<div class="account-profile-head"><div class="account-portrait${frame(p)}"><img class="avatar-art" src="/avatars/${Number(p.avatarId)}.png" alt="${esc(p.username)} avatarı"></div><div class="account-profile-intro"><h3 class="account-profile-username">${esc(p.username)}${p.role==='founder'?' · Kurucu / Admin':p.role==='admin'?' · Yönetici':p.role==='moderator'?' · Moderatör':''}</h3><span class="account-profile-title">Level ${Number(p.level)} · ${esc(p.title||'Henüz unvan yok')}</span></div></div><section class="account-exp-card"><div class="account-exp-heading"><span class="account-exp-label">Seviye ilerlemesi</span><strong>${esc(p.totalExp)} EXP</strong></div><div class="account-level-progress" role="progressbar" aria-label="Seviye ilerlemesi" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><div style="width:${percent}%"></div></div><div class="account-exp-foot"><span>${esc(p.earnedThisLevel)} / ${esc(p.requiredForNextLevel)} EXP</span><span>${esc(p.missingForNextLevel)} EXP kaldı</span></div>${p.afkPenaltyCount?`<p class="account-exp-penalty">Oyun bitmeden ayrılma / AFK kesintisi: -${Number(p.afkPenaltyCount)} EXP</p>`:''}</section><div class="account-stat-grid">${[['Oynanan oyun',p.played],['Galibiyet',p.wins],['İkinci',p.second],['Üçüncü',p.third]].map(([label,n])=>`<div class="account-stat"><strong>${Number(n)||0}</strong><span>${label}</span></div>`).join('')}</div><p class="social-win-rate">Kazanma oranı: %${Number(p.winRate)||0}</p><div class="social-profile-actions">${controls}</div><section class="social-section"><h3>Son 10 oyun</h3>${history(data.games)}</section>`;
  }catch(e){if(sequence===profileSequence)profileDialog.querySelector('.social-content').textContent=e.message;}
 }
 button.addEventListener('click',async()=>{notice(friendsDialog,'');lastRender='';if(!friendsDialog.open)friendsDialog.showModal();drawFriends(true);await refresh();});
 document.addEventListener('submit',e=>{if(!e.target.matches('.social-search'))return;e.preventDefault();void loadProfile(new FormData(e.target).get('username'));});
 document.addEventListener('click',async e=>{
  const profile=e.target.closest('[data-profile]');if(profile){void loadProfile(profile.dataset.profile);return;}
  const control=e.target.closest('[data-social]');if(!control||control.disabled||working)return;
  working=true;control.disabled=true;
  const dialog=control.closest('dialog')||friendsDialog,kind=control.dataset.social,username=control.dataset.username;
  notice(dialog,'');
  try{
   if(kind==='invite'){
    const c=context();if(!c.canInvite)throw Error('Davet göndermek için boş yeri olan bir bekleme odasında olmalısın.');
    await api('social/invite',{username,code:c.code,token:c.token});sent.set(username,c.code);notice(dialog,`${username} oyuncusuna oda daveti gönderildi.`);
    setTimeout(()=>{if(sent.get(username)!==c.code)return;sent.delete(username);drawFriends(true);if(profileName===username&&profileDialog.open)void loadProfile(username,false);},30_000);
   }else if(kind==='join'||kind==='dismiss'){
    if(kind==='join'&&context().inRoom)throw Error('Önce bulunduğun odadan ayrıl.');
    const result=await api('social/invitation',{id:control.dataset.invitation,accept:kind==='join'});
    if(kind==='join'){await window.ihJoinFriendRoom(result.code);profileDialog.close();friendsDialog.close();}
   }else{
    await api('social/'+(kind==='accept'||kind==='reject'?'respond':kind),{username,...(kind==='accept'||kind==='reject'?{accept:kind==='accept'}:{})});
    notice(dialog,kind==='request'?'Arkadaşlık isteği gönderildi.':kind==='accept'?'Artık arkadaşsınız.':kind==='reject'?'İstek reddedildi.':'Arkadaşlık kaydı kaldırıldı.');
   }
   await refresh();drawFriends(true);if(profileName&&profileDialog.open)await loadProfile(profileName,false);
  }catch(err){notice(dialog,err.message,true);}
  finally{working=false;if(control.isConnected)control.disabled=false;}
 });
 window.addEventListener('ih-room-state',()=>{const c=context(),key=JSON.stringify([c.code,c.canInvite,c.account?.username]);if(key!==lastContext){lastContext=key;drawFriends();if(profileName&&profileDialog.open)void loadProfile(profileName,false);}void refresh();});
 window.addEventListener('focus',()=>void refresh());
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});
 setInterval(()=>void refresh(),5000);updateBadge();void refresh();
})();
