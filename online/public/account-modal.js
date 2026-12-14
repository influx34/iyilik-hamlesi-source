// İyilik Hamlesi account overlay. The in-game modal does not navigate away
// from an active multiplayer room, WebSocket, or voice session.
// All profile values are rendered with textContent, not interpolated HTML.
(()=>{
  'use strict';
  const dialog=document.getElementById('account-dialog');
  const button=document.getElementById('header-profile-link');
  const closeButton=document.getElementById('account-dialog-close');
  const notice=document.getElementById('account-dialog-notice');
  const body=document.getElementById('account-dialog-content');
  if(!dialog||!button||!closeButton||!body)return;

  let account=null,busy=false;
  const avatars=[1,2,3,4,5,6,7,8];
  const elem=(tag,className,text)=>{
    const result=document.createElement(tag);
    if(className)result.className=className;
    if(text!==undefined)result.textContent=String(text);
    return result;
  };
  const trNumber=value=>{
    try{return BigInt(String(value??'0')).toLocaleString('tr-TR');}
    catch{return String(value??'0');}
  };
  const percent=(value,max)=>{
    try{
      const numerator=BigInt(value),denominator=BigInt(max);
      if(denominator<=0n)return 0;
      const result=Number((numerator*100n)/denominator);
      return Math.max(0,Math.min(100,result));
    }catch{return 0;}
  };
  const showNotice=(text,isError=false)=>{
    notice.textContent=text||'';
    notice.classList.toggle('error',isError);
    notice.hidden=!text;
  };
  async function api(path,method='GET',payload){
    const result=await fetch('/api/account/'+path,{
      method,credentials:'same-origin',cache:'no-store',
      ...(payload===undefined?{}:{
        headers:{'content-type':'application/json'},body:JSON.stringify(payload)
      })
    });
    const data=await result.json().catch(()=>({}));
    if(!result.ok)throw Error(data.error||'İşlem tamamlanamadı.');
    return data;
  }
  function avatarArt(id) {
    const art=document.createElement('img');
    art.className='avatar-art';
    art.dataset.avatar=String(id);
    art.src='/avatars/'+id+'.png';
    art.alt='Avatar '+id;
    art.loading='lazy';
    art.decoding='async';
    art.width=512;
    art.height=512;
    return art;
  }
  function portrait(id){
    const frame=elem('div','account-portrait');
    frame.append(avatarArt(id));
    return frame;
  }
  function statsTile(label,count) {
    const tile=elem('div','account-stat');
    tile.append(elem('strong','',count),elem('span','',label));
    return tile;
  }
  function actionButton(id,label,primary=false) {
    const b=elem('button','account-modal-button'+(primary?' primary':''),label);
    b.type='button';b.id=id;return b;
  }
  function renderProfile(){
    if(!account)return;
    body.replaceChildren();
    const hero=elem('div','account-profile-head');
    const intro=elem('div','account-profile-intro');
    intro.append(
      elem('p','account-profile-eyebrow',account.role?'İyilik Hamlesi · Yönetici':'İyilik Hamlesi · Oyuncu'),
      elem('h3','account-profile-username',account.username+(account.role==='founder'?' · Kurucu / Admin':account.role==='admin'?' · Yönetici':account.role==='moderator'?' · Moderatör':'')),
      elem('span','account-profile-title',
        'Level '+account.level+' · '+(account.title||'Henüz unvan yok'))
    );
    if(account.role){const admin=elem('a','account-modal-button','Yönetim paneli');admin.href='/admin.html';intro.append(admin);}
    const avatar=portrait(account.avatarId);if(['founder','admin','moderator'].includes(account.role)){avatar.classList.add('avatar-role','role-'+account.role);if(account.role==='founder')avatar.classList.add('avatar-crowned');avatar.title={founder:'Kurucu / Admin',admin:'Yönetici',moderator:'Moderatör'}[account.role];}
    hero.append(avatar,intro);

    const exp=elem('section','account-exp-card');
    const expTop=elem('div','account-exp-heading');
    expTop.append(
      elem('span','account-exp-label','Seviye ilerlemesi'),
      elem('strong','',trNumber(account.totalExp)+' EXP')
    );
    const bar=elem('div','account-level-progress');
    bar.setAttribute('role','progressbar');
    bar.setAttribute('aria-label','Sonraki Level ilerlemesi');
    bar.setAttribute('aria-valuemin','0');
    bar.setAttribute('aria-valuemax','100');
    const currentPct=percent(account.earnedThisLevel,account.requiredForNextLevel);
    bar.setAttribute('aria-valuenow',String(currentPct));
    const fill=elem('div');
    fill.style.width=currentPct+'%';
    bar.append(fill);
    const expFoot=elem('div','account-exp-foot');
    expFoot.append(
      elem('span','',trNumber(account.earnedThisLevel)+' / '+trNumber(account.requiredForNextLevel)+' EXP'),
      elem('span','',trNumber(account.missingForNextLevel)+' EXP kaldı')
    );
    exp.append(expTop,bar,expFoot);
    if(Number(account.afkPenaltyCount)>0)
      exp.append(elem('p','account-exp-penalty',
        'Oyun bitmeden ayrılma / AFK kesintisi: -'+trNumber(account.afkPenaltyCount)+' EXP'));

    const stats=elem('div','account-stat-grid');
    stats.append(
      statsTile('Oynanan oyun',account.played||0),
      statsTile('Galibiyet',account.wins||0),
      statsTile('İkinci',account.second||0),
      statsTile('Üçüncü',account.third||0)
    );

    const actions=elem('div','account-account-actions');
    actions.append(
      actionButton('account-change-avatar','Avatarımı değiştir',true),
      actionButton('account-show-history','Oyun geçmişim')
    );

    const avatarPanel=elem('section','account-subsection');
    avatarPanel.id='account-avatar-panel';
    avatarPanel.hidden=true;
    avatarPanel.append(elem('h3','', 'Avatar seç'));
    const grid=elem('div','account-avatar-grid');
    avatars.forEach(id=>{
      const chosen=id===account.avatarId;
      const pick=elem('button','account-avatar-choice');
      pick.type='button';pick.dataset.avatarId=String(id);
      pick.setAttribute('aria-label','Avatar '+id+' seç');
      pick.setAttribute('aria-pressed',String(chosen));
      pick.append(avatarArt(id));
      grid.append(pick);
    });
    avatarPanel.append(grid);

    const historyPanel=elem('section','account-subsection');
    historyPanel.id='account-history-panel';
    historyPanel.hidden=true;
    historyPanel.append(elem('h3','', 'Son 10 oyunum'));

    const footer=elem('div','account-modal-footer');
    const safeAddress=String(account.email||'');
    footer.append(
      elem('span','account-mail-note',safeAddress),
      actionButton('account-dialog-logout','Çıkış yap')
    );
    footer.lastElementChild.className='account-modal-signout';
    body.append(hero,exp,stats,actions,avatarPanel,historyPanel,footer);
  }
  async function open(){
    if(window.ihAccountNavigationAllowed&&!window.ihAccountNavigationAllowed())return;
    if(!dialog.open)dialog.showModal();
    showNotice('');
    body.replaceChildren(elem('p','account-dialog-loading','Profil bilgileri yükleniyor…'));
    closeButton.focus({preventScroll:true});
    try{
      const data=await api('me');
      if(!data.authenticated||!data.account)throw Error('Oturum sona ermiş. Yeniden giriş yap.');
      account=data.account;renderProfile();
    }catch(err){
      body.replaceChildren(elem('p','account-dialog-loading','Profil bilgileri yüklenemedi.'));
      showNotice(err.message,true);
    }
  }
  async function openHistory(panel) {
    panel.hidden=false;
    panel.replaceChildren(elem('h3','', 'Son 10 oyunum'),elem('p','account-empty-history','Oyunlar yükleniyor…'));
    try {
      const data=await api('history');
      panel.replaceChildren(elem('h3','', 'Son 10 oyunum'));
      if(!Array.isArray(data.games)||!data.games.length){
        panel.append(elem('p','account-empty-history',
          'Henüz kayıtlı bir oyunun bulunmuyor.'));
        return;
      }
      const list=elem('div','account-history-list');
      for(const game of data.games.slice(0,10)){
        const entry=elem('div','account-history-entry');
        const desc=elem('div');
        const date=new Date(game.date);
        const dateLabel=Number.isNaN(date.valueOf())?'Tarih bilinmiyor':
          date.toLocaleDateString('tr-TR',{day:'numeric',month:'short',year:'numeric'});
        desc.append(elem('strong','',game.rank+'. sıra · '+game.netDp+' DP'),
          elem('small','',dateLabel));
        entry.append(desc,elem('span','account-history-exp','+'+trNumber(game.earnedExp)+' EXP'));
        list.append(entry);
      }
      panel.append(list);
    }catch(err){
      panel.replaceChildren(elem('h3','', 'Son 10 oyunum'),
        elem('p','account-empty-history','Oyun geçmişi yüklenemedi.'));
      showNotice(err.message,true);
    }
  }
  async function changeAvatar(id,control){
    if(busy||!account)return;
    busy=true;control.disabled=true;
    try{
      const result=await api('avatar','PATCH',{avatarId:id});
      account.avatarId=result.avatarId;
      renderProfile();
      const panel=body.querySelector('#account-avatar-panel');
      if(panel)panel.hidden=false;
      showNotice('Avatarın değiştirildi.');
      window.dispatchEvent(new CustomEvent('ih-avatar-updated',{detail:{avatarId:id}}));
    }catch(err){showNotice(err.message,true);}
    finally{busy=false;}
  }
  async function logout(){
    if(busy)return;
    if(typeof window.ihGameInRoom==='function'&&window.ihGameInRoom()){
      showNotice('Önce mevcut oyun odasından ayrılmalısın. Devam eden maçın kapanmaması için burada çıkış yapılamaz.',true);
      return;
    }
    busy=true;
    try{
      await api('logout','POST',{});
      dialog.close();
      window.ihStorage.session.removeItem('iyilik-hamlesi-guest-entry');
      location.replace('/account.html');
    }catch(err){showNotice(err.message,true);}
    finally{busy=false;}
  }

  button.addEventListener('click',()=>void open());
  closeButton.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',event=>{
    if(event.target===dialog)dialog.close();
  });
  body.addEventListener('click',event=>{
    const target=event.target instanceof Element?event.target:null;
    if(!target)return;
    const picker=target.closest('[data-avatar-id]');
    if(picker){
      const id=Number(picker.dataset.avatarId);
      if(avatars.includes(id))void changeAvatar(id,picker);
      return;
    }
    const choice=target.closest('button')?.id;
    if(choice==='account-change-avatar'){
      const panel=body.querySelector('#account-avatar-panel');
      if(panel)panel.hidden=!panel.hidden;
    }else if(choice==='account-show-history'){
      const panel=body.querySelector('#account-history-panel');
      if(panel){
        if(panel.hidden)void openHistory(panel);
        else panel.hidden=true;
      }
    }else if(choice==='account-dialog-logout')void logout();
  });
})();
