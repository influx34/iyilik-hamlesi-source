// A new deployment must never reload an active room or interrupt a typed form.
// All static resources revalidate; this notice also handles long-lived/BFCache tabs.
(()=>{
  'use strict';
  if(window.parent!==window)return; // the parent owns the release decision
  const current=document.querySelector('meta[name="ih-release"]')?.content;
  if(!current)return;
  let available='',checking=false,banner=null;
  function paint(){
    if(!available)return;
    if(!banner){
      banner=document.createElement('aside');banner.className='release-banner';banner.setAttribute('role','status');
      banner.append(document.createElement('span'),document.createElement('button'));
      banner.lastElementChild.type='button';banner.lastElementChild.textContent='Güncelle';
      banner.lastElementChild.addEventListener('click',()=>{
        if(window.ihGameInRoom?.()||window.ihEntryGateway?.isOpen())return;
        location.reload();
      });
      document.body.append(banner);
    }
    const inRoom=!!window.ihGameInRoom?.(),inForm=!!window.ihEntryGateway?.isOpen();
    banner.firstElementChild.textContent=inRoom?'Yeni sürüm hazır. Odanı terk etmeden güncelleme yapılmayacak.':inForm?'Yeni sürüm hazır. Giriş işlemini bitirdikten sonra güncelleyebilirsin.':'Yeni sürüm hazır. Son değişiklikleri yüklemek için güncelle.';
    banner.lastElementChild.disabled=inRoom||inForm;
  }
  async function check(){
    if(checking||document.hidden)return;
    checking=true;
    try{
      const response=await fetch('/release.json',{cache:'no-store',credentials:'omit'});
      if(!response.ok)return;
      const release=await response.json();
      if(typeof release.version==='string'&&release.version!==current){available=release.version;paint();}
    }catch{/* An offline phone must retain its game, not become an update error. */}
    finally{checking=false;}
  }
  window.addEventListener('pageshow',check);
  document.addEventListener('visibilitychange',check);
  window.addEventListener('ih-room-state',paint);
  window.setInterval(check,90_000);
  void check();
})();
