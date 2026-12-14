(()=>{'use strict';
const home=document.querySelector('.bar-right');
if(home){const report=document.createElement('a');report.className='rules-link';report.href='/support.html';report.setAttribute('data-game-exit','');report.textContent='Bildir';home.append(report);}
let generation=0,warningChannel=null,renderedViewer=null;
if(typeof BroadcastChannel==='function'){warningChannel=new BroadcastChannel('ih-warning-receipts');warningChannel.onmessage=()=>void init();}
async function init(){try{
const ticket=++generation;
const r=await fetch('/api/account/me',{credentials:'same-origin'});if(!r.ok)return;const d=await r.json();if(ticket!==generation)return;
const viewer=d.authenticated?(d.account?.id||d.account?.username||null):null;
if(viewer!==renderedViewer){document.querySelectorAll('[data-warning-id]').forEach(card=>card.remove());renderedViewer=viewer;}
if(d.account?.role&&home&&!document.getElementById('admin-entry-link')){const a=document.createElement('a');a.id='admin-entry-link';a.href='/admin.html';a.setAttribute('data-game-exit','');a.className='rules-link';a.textContent='Yönetim';home.prepend(a);}
if(d.account?.role)window.IHStaffNotifications?.start();
const [ann,notes]=await Promise.all([fetch('/api/account/announcements'),d.authenticated?fetch('/api/account/notices'):Promise.resolve(null)]);
if(!ann.ok||(notes&&!notes.ok))return;
const announcements=ann.ok?(await ann.json()).announcements:[],notices=notes?.ok?(await notes.json()).notices:[];
if(ticket!==generation)return;
document.getElementById('community-notices')?.remove();
if(!announcements.length&&!notices.length)return;
const box=document.createElement('aside');box.className='container';box.id='community-notices';box.setAttribute('aria-label','Duyurular ve hesap bildirimleri');
for(const a of [...announcements.map(a=>({title:a.title,text:a.body})),...notices.map(n=>({title:'Hesap bildirimi',text:n.reason,id:n.id}))]){
 const card=document.createElement('div');card.className='card';const title=document.createElement('h2'),text=document.createElement('p');title.textContent=a.title;text.textContent=a.text;card.append(title,text);
 if(a.id){
  card.dataset.warningId=a.id;
  const button=document.createElement('button');button.type='button';button.className='btn ghost small';button.textContent='Okudum';button.setAttribute('aria-label','Bu hesap bildirimini okudum');
  const feedback=document.createElement('p');feedback.className='help-note';feedback.setAttribute('role','status');feedback.hidden=true;
  button.addEventListener('click',async()=>{
   if(button.disabled)return;button.disabled=true;feedback.hidden=true;
   try{
    const response=await fetch('/api/account/notices/read',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({id:a.id})});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Okundu bilgisi kaydedilemedi.');
    generation++;document.querySelectorAll('[data-warning-id]').forEach(current=>{if(current.dataset.warningId===a.id)current.remove();});const currentBox=document.getElementById('community-notices');if(currentBox&&!currentBox.children.length)currentBox.remove();warningChannel?.postMessage('refresh');
   }catch(error){feedback.textContent=error.message||'Bağlantı kurulamadı; yeniden deneyebilirsin.';feedback.hidden=false;button.disabled=false;}
  });
  card.append(button,feedback);
 }
 box.append(card);
}
document.querySelector('main')?.before(box);
}catch{/* Gameplay remains available when announcements cannot load. */}}
window.addEventListener('message',e=>{if(e.origin===location.origin&&e.data?.type==='ih-entry-result'&&e.data?.action==='authenticated')init();});
window.addEventListener('focus',()=>void init());
init();
})();
