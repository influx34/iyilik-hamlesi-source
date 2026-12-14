// Single same-origin account form, shown over the real (inert) game UI.
// No credentials pass through postMessage; authenticated results are rechecked
// by app.js against the secure HttpOnly session before gameplay is enabled.
(()=>{
  'use strict';
  const dialog=document.getElementById('entry-dialog');
  const frame=document.getElementById('entry-frame');
  if(!dialog||!frame)return;
  let pending=null,resolveEntry=null,nonce='',previousFocus=null;
  function finish(action){
    if(!resolveEntry)return;
    const resolve=resolveEntry;resolveEntry=null;nonce='';
    dialog.close();document.body.classList.remove('entry-open');
    frame.removeAttribute('src');
    pending=null;
    if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
    resolve(action);
  }
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==frame.contentWindow||!resolveEntry)return;
    const data=event.data;
    if(!data||data.type!=='ih-entry-result'||data.nonce!==nonce)return;
    if(data.action==='guest'||data.action==='authenticated')finish(data.action);
  });
  // Only explicit login or guest selection can dismiss this gateway.
  // Ignore Escape and backdrop clicks even if a guest reopens the form.
  dialog.addEventListener('cancel',event=>event.preventDefault());
  window.ihEntryGateway=Object.freeze({
    open({intentHash=''}={}){
      if(pending)return pending;
      if(window.ihGameInRoom?.())return Promise.resolve('cancel');
      if(typeof dialog.showModal!=='function')throw Error('Giriş penceresi için tarayıcını güncellemelisin.');
      previousFocus=document.activeElement;
      nonce=crypto.randomUUID().replaceAll('-','');
      const target=new URL('/account.html',location.origin);
      target.searchParams.set('embedded','1');target.searchParams.set('nonce',nonce);
      const version=document.querySelector('meta[name="ih-release"]')?.content;
      if(version)target.searchParams.set('v',version);
      if(/^#account_(verify|reset)=[a-f0-9]{64}$/.test(intentHash))target.hash=intentHash;
      pending=new Promise(resolve=>{resolveEntry=resolve;});
      document.body.classList.add('entry-open');
      dialog.showModal();frame.src=target.pathname+target.search+target.hash;
      return pending;
    },
    closeForRoom(){if(resolveEntry)finish('cancel');},
    isOpen(){return !!resolveEntry;}
  });
})();
