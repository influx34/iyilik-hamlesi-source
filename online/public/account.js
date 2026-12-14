// Registration UI. No passwords, email tokens or session
// credentials are written to localStorage, URL query strings or console.
(()=>{
  'use strict';
  if(window.ihAccountRedirecting)return;
  const embedded=window.ihAccountEmbedded===true;
  const entryParams=new URLSearchParams(location.search);
  function finishEntry(action){
    if(!embedded||!['guest','authenticated'].includes(action))return false;
    parent.postMessage({type:'ih-entry-result',nonce:entryParams.get('nonce'),action},location.origin);
    return true;
  }
  const byId=id=>document.getElementById(id);
  const parts={
    forms:byId('account-forms'),profile:byId('account-profile'),
    verification:byId('verification-section'),
    resetConfirm:byId('reset-confirm-section'),
    register:byId('register-section'),login:byId('login-section'),
    resend:byId('resend-section'),resetRequest:byId('reset-request-section'),
    tabs:byId('account-tabs')
  };
  let verifyToken=null,resetToken=null;
  const guestKey='iyilik-hamlesi-guest-entry';
  const backToGame=byId('account-back-to-game');
  // Returning is valid only after an explicit guest choice or a verified login.
  backToGame.hidden=embedded||window.ihStorage.session.getItem(guestKey)!=='1';
  const explicitProfile=new URLSearchParams(location.search).get('view')==='profile';
  if(explicitProfile)byId('account-page-title').textContent='Hesabım';
  function safeReturnToGame(){
    const raw=new URLSearchParams(location.search).get('next');
    if(!raw||!raw.startsWith('/')||raw.startsWith('//')||raw.includes('\\'))return '/';
    try{
      const parsed=new URL(raw,location.origin);
      if(parsed.origin!==location.origin||parsed.pathname!=='/')return '/';
      return parsed.pathname+parsed.search;
    }catch{return '/';}
  }
  const initialHash=location.hash;
  // Remove one-time credentials from the browser address bar immediately.
  if (/^#account_(verify|reset)=[a-f0-9]{64}$/.test(initialHash)) {
    const query=new URLSearchParams(initialHash.slice(1));
    verifyToken=query.get('account_verify');
    resetToken=query.get('account_reset');
    history.replaceState(null,'',location.pathname+location.search);
  }

  function message(text,isError=false) {
    const box=byId('account-message');
    box.textContent=text;box.classList.toggle('error',isError);
    box.hidden=!text;
  }
  async function request(path,method='GET',body) {
    const challenge=method==='POST'&&window.ihTurnstile?await window.ihTurnstile.getToken(path):null;
    const options={
      method,credentials:'same-origin',
      ...(body===undefined?{}:{
        headers:{'content-type':'application/json'},
        body:JSON.stringify(body)
      })
    };
    if(challenge)options.headers['x-ih-turnstile']=challenge;
    let response;
    try {response=await fetch('/api/account/'+path,options);}
    catch {throw Error('Sunucuya bağlanılamadı. İnternet bağlantını kontrol et.');}
    const data=await response.json().catch(()=>({error:'Sunucudan geçerli yanıt gelmedi.'}));
    if(!response.ok)throw Error(data.error||'İşlem tamamlanamadı.');
    return data;
  }
  async function perform(button,action) {
    if(button.disabled)return;
    button.disabled=true;
    try {await action();}
    catch(err){message(err?.message||'Beklenmedik hata.',true);}
    finally{button.disabled=false;}
  }
  // Only the selected form is visible; recovery actions never clutter
  // the initial login/register screen.
  function showTab(which) {
    if(verifyToken||resetToken)return;
    if(!['register','login','resend','reset'].includes(which))return;
    parts.register.hidden=which!=='register';
    parts.login.hidden=which!=='login';
    parts.resend.hidden=which!=='resend';
    parts.resetRequest.hidden=which!=='reset';
    parts.tabs.hidden=which==='resend'||which==='reset';
    byId('show-register').setAttribute('aria-pressed',String(which==='register'));
    byId('show-login').setAttribute('aria-pressed',String(which==='login'));
  }
  function showGuestForms() {
    parts.forms.hidden=false;
    parts.profile.hidden=true;
    parts.verification.hidden=!verifyToken;
    parts.resetConfirm.hidden=!resetToken;
    if(verifyToken||resetToken)parts.forms.hidden=true;
    else showTab('register');
  }
  function row(parent,label,value) {
    const div=document.createElement('div');
    div.className='profile-row';
    const a=document.createElement('span'),b=document.createElement('span');
    a.textContent=label;b.textContent=String(value);
    div.append(a,b);parent.append(div);
  }
  async function refreshProfile() {
    const state=await request('me');
    if(!state.authenticated){showGuestForms();return;}
    backToGame.hidden=embedded;
    if(!explicitProfile){
      window.ihStorage.session.removeItem(guestKey);
      if(!finishEntry('authenticated'))location.replace(safeReturnToGame());
      return;
    }
    parts.forms.hidden=true;
    parts.verification.hidden=true;
    parts.resetConfirm.hidden=true;
    parts.profile.hidden=false;
    const profile=state.account;
    const parent=byId('profile-details');
    parent.replaceChildren();
    const head=document.createElement('div');
    head.className='account-legacy-profile-head';
    const picture=document.createElement('img');
    picture.className='avatar-art';
    picture.dataset.avatar=String(profile.avatarId);
    picture.src='/avatars/'+profile.avatarId+'.png';
    picture.alt='Seçili avatar';
    picture.width=512;
    picture.height=512;
    const name=document.createElement('strong');
    name.textContent=profile.username;
    if(['founder','admin','moderator'].includes(profile.role)){const frame=document.createElement('span');frame.className='avatar-role role-'+profile.role+(profile.role==='founder'?' avatar-crowned':'');frame.title={founder:'Kurucu / Admin',admin:'Yönetici',moderator:'Moderatör'}[profile.role];frame.append(picture);head.append(frame,name);}else head.append(picture,name);
    parent.append(head);
    if(profile.role){row(parent,'Yetki',({founder:'Kurucu / Admin',admin:'Yönetici',moderator:'Moderatör'}[profile.role]));const link=document.createElement('a');link.href='/admin.html';link.textContent='Yönetim panelini aç';parent.append(link);}
    row(parent,'E-posta',profile.email);
    row(parent,'Level',profile.level);
    row(parent,'Unvan',profile.title||'Henüz yok');
    row(parent,'Toplam EXP',profile.totalExp);
    row(parent,'Sonraki Level için EXP',profile.missingForNextLevel);
    row(parent,'Tamamlanan oyunlar',profile.played);
    row(parent,'Galibiyet',profile.wins);
  }

  byId('continue-guest').addEventListener('click',()=>{
    window.ihStorage.session.setItem(guestKey,'1');
    if(!finishEntry('guest'))location.replace(safeReturnToGame());
  });
  byId('show-register').addEventListener('click',()=>showTab('register'));
  byId('show-login').addEventListener('click',()=>showTab('login'));
  byId('open-resend').addEventListener('click',()=>{
    message('');showTab('resend');
    byId('resend-email').value ||= byId('register-email').value.trim();
    byId('resend-email').focus();
  });
  byId('open-reset').addEventListener('click',()=>{
    message('');showTab('reset');
    const identifier=byId('login-identifier').value.trim();
    if(identifier.includes('@'))byId('reset-email').value=identifier;
    byId('reset-email').focus();
  });
  byId('back-from-resend').addEventListener('click',()=>{message('');showTab('register');});
  byId('back-from-reset').addEventListener('click',()=>{message('');showTab('login');});
  byId('register-form').addEventListener('submit',event=>{
    event.preventDefault();
    const form=event.currentTarget,button=form.querySelector('button[type="submit"]');
    void perform(button,async()=>{
      const f=new FormData(form);
      const email=String(f.get('email')||'');
      const data=await request('register','POST',{
        username:String(f.get('username')||''),
        email,
        password:String(f.get('password')||''),
        avatarId:Number(f.get('avatarId')),
        kvkkAcknowledged:f.get('kvkkAcknowledged')==='on',
        privacyAccepted:f.get('privacyAccepted')==='on'
      });
      form.elements.password.value='';
      byId('resend-email').value=email;
      message(data.message+'\nGelen Kutusu ve Spam klasörünü kontrol et. Doğrulama yapılmadan kayıtlı hesapla oynanamaz.');
    });
  });
  byId('login-form').addEventListener('submit',event=>{
    event.preventDefault();const form=event.currentTarget;
    void perform(form.querySelector('button[type="submit"]'),async()=>{
      const f=new FormData(form);
      await request('login','POST',{
        identifier:String(f.get('identifier')||''),
        password:String(f.get('password')||'')
      });
      form.elements.password.value='';
      window.ihStorage.session.removeItem(guestKey);
      // Login is a gateway, not the profile destination. Accounts can open
      // their profile deliberately from Hesabım on the game header.
      if(!finishEntry('authenticated'))location.replace(explicitProfile?'/account.html?view=profile':safeReturnToGame());
    });
  });
  byId('verify-button').addEventListener('click',event=>{
    void perform(event.currentTarget,async()=>{
      if(!verifyToken)throw Error('Doğrulama bağlantısı bulunamadı.');
      const token=verifyToken;verifyToken=null;
      const data=await request('verify','POST',{token});
      parts.verification.hidden=true;
      parts.forms.hidden=false;showTab('login');
      message(data.message);
    });
  });
  byId('reset-confirm-form').addEventListener('submit',event=>{
    event.preventDefault();const form=event.currentTarget;
    void perform(form.querySelector('button[type="submit"]'),async()=>{
      if(!resetToken)throw Error('Şifre sıfırlama bağlantısı bulunamadı.');
      const token=resetToken;resetToken=null;
      const data=await request('password/reset-confirm','POST',{
        token,password:form.elements.password.value
      });
      form.reset();parts.resetConfirm.hidden=true;
      parts.forms.hidden=false;showTab('login');message(data.message);
    });
  });
  byId('resend-form').addEventListener('submit',event=>{
    event.preventDefault();const form=event.currentTarget;
    void perform(form.querySelector('button[type="submit"]'),async()=>{
      const data=await request('resend','POST',{email:String(new FormData(form).get('email')||'')});
      message(data.message);
    });
  });
  byId('reset-request-form').addEventListener('submit',event=>{
    event.preventDefault();const form=event.currentTarget;
    void perform(form.querySelector('button[type="submit"]'),async()=>{
      const data=await request('password/reset-request','POST',{
        email:String(new FormData(form).get('email')||'')
      });message(data.message);
    });
  });
  byId('logout-button').addEventListener('click',event=>{
    void perform(event.currentTarget,async()=>{
      await request('logout','POST',{});
      parts.profile.hidden=true;parts.forms.hidden=false;
      backToGame.hidden=true;
      showTab('login');message('Hesabından çıkış yaptın.');
    });
  });

  if(embedded)document.documentElement.classList.add('account-embedded');
  showGuestForms();
  if(verifyToken)message('E-posta bağlantısı açıldı. Doğrulamayı tamamlamak için butona bas.');
  else if(resetToken)message('Şifre sıfırlama bağlantısı açıldı. Yeni şifreni belirle.');
  else void refreshProfile().catch(err=>message(err?.message||'Hesap bilgisi alınamadı.',true));
})();
