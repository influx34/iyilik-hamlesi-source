(()=>{
 'use strict';
 const actions={register:'register',resend:'resend','password/reset-request':'reset_request'};
 let library;
 const failure=()=>Error('Güvenlik kontrolü yüklenemedi. Bağlantını veya içerik engelleyicini kontrol edip yeniden dene.');
 function loadLibrary(){
   if(window.turnstile)return Promise.resolve(window.turnstile);
   if(library)return library;
   library=new Promise((resolve,reject)=>{
     const script=document.createElement('script');
     script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
     script.async=true;
     const timeout=setTimeout(()=>{script.remove();reject(failure());},15000);
     script.onload=()=>{clearTimeout(timeout);window.turnstile?resolve(window.turnstile):reject(failure());};
     script.onerror=()=>{clearTimeout(timeout);script.remove();reject(failure());};
     document.head.append(script);
   }).catch(err=>{library=null;throw err;});
   return library;
 }
 async function getToken(path){
   if(!actions[path])return null;
   let response,config;
   try{
     response=await fetch('/api/account/security-config',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
     config=await response.json();
   }catch{throw failure();}
   if(!response.ok)throw Error(config.error||failure().message);
   if(!config.enabled)return null;
   const api=await loadLibrary();
   const form=document.querySelector({register:'#register-form',resend:'#resend-form','password/reset-request':'#reset-request-form'}[path]);
   const box=document.createElement('div');box.className='account-security-check';
   const hint=document.createElement('p');hint.textContent='Devam etmek için güvenlik kontrolünü tamamla.';
   const widget=document.createElement('div');box.append(hint,widget);form.append(box);
   box.scrollIntoView({block:'nearest'});
   let id,timer;
   try{
     return await new Promise((resolve,reject)=>{
       timer=setTimeout(()=>reject(Error('Güvenlik kontrolü zaman aşımına uğradı. Yeniden dene.')),120000);
       id=api.render(widget,{sitekey:config.siteKey,action:actions[path],language:'tr',
         callback:resolve,'error-callback':()=>{reject(failure());return true;},
         'expired-callback':()=>reject(Error('Güvenlik kontrolünün süresi doldu. Yeniden dene.')),
         'timeout-callback':()=>reject(Error('Güvenlik kontrolü tamamlanamadı. Yeniden dene.'))});
     });
   }finally{clearTimeout(timer);if(id!==undefined)api.remove(id);box.remove();}
 }
 window.ihTurnstile={getToken};
})();
