// Carry the exact game URL through auxiliary pages without exposing room tokens.
(function(root){
 'use strict';
 function gamePath(value,origin){
  if(typeof value!=='string'||!value)return null;
  try{
   const url=new URL(value,origin);
   if(url.origin!==origin||url.username||url.password||!['/','/index.html'].includes(url.pathname))return null;
   return url.pathname+url.search+url.hash;
  }catch{return null;}
 }
 function exitHref(destination,current){
  try{
   const source=new URL(current),target=new URL(destination,source);
   const path=gamePath(current,source.origin);
   if(!path||target.origin!==source.origin||!['/admin.html','/support.html'].includes(target.pathname))return null;
   target.searchParams.set('returnTo',path);
   return target.pathname+target.search+target.hash;
  }catch{return null;}
 }
 if(typeof module!=='undefined'&&module.exports)module.exports={gamePath,exitHref};
 if(!root.document)return;
 const {document,location}=root;
 const prepare=link=>{
  const href=exitHref(link.getAttribute('href'),location.href);
  if(href)link.setAttribute('href',href);
 };
 const refresh=()=>document.querySelectorAll('a[data-game-exit]').forEach(prepare);
 refresh();root.addEventListener('pageshow',refresh);
 let panel=null,frame=null,opener=null;
 const closePanel=()=>{
  if(!panel)return;
  const old=panel;panel=null;frame=null;
  old.close();old.remove();opener?.focus();opener=null;
 };
 root.addEventListener('message',event=>{
  if(event.origin===location.origin&&event.source===frame?.contentWindow&&event.data?.type==='ih-aux-return')closePanel();
 });
 // Refresh at activation: history.pushState may have entered/left a room since load.
 for(const type of ['click','auxclick','contextmenu'])document.addEventListener(type,event=>{
  const link=event.target.closest?.('a[data-game-exit]');if(!link)return;prepare(link);
  if(type!=='click'||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||
     link.target==='_blank'||!root.ihGameInRoom?.()||typeof root.HTMLDialogElement!=='function')return;
  event.preventDefault();
  if(panel)return;
  opener=link;
  panel=document.createElement('dialog');panel.className='aux-page-dialog';panel.setAttribute('aria-label',link.textContent.trim());
  const header=document.createElement('header'),title=document.createElement('strong'),hint=document.createElement('span'),button=document.createElement('button');
  title.textContent=link.textContent.trim();hint.textContent='Odan açık kalır; oyun süresi işlemeye devam eder.';
  button.type='button';button.textContent='Oyuna dön';button.addEventListener('click',closePanel);
  header.append(title,hint,button);frame=document.createElement('iframe');frame.className='aux-page-frame';frame.title=title.textContent;
  const target=new URL(link.href);target.searchParams.set('inGamePanel','1');frame.src=target.href;
  panel.append(header,frame);panel.addEventListener('cancel',event=>{event.preventDefault();closePanel();});
  document.body.append(panel);panel.showModal();
 },true);
 const previous=gamePath(new URLSearchParams(location.search).get('returnTo'),location.origin)||
                gamePath(document.referrer,location.origin)||'/';
 document.querySelectorAll('a[data-game-return]').forEach(link=>{
  link.setAttribute('href',previous);
  if(root.parent!==root&&new URLSearchParams(location.search).get('inGamePanel')==='1')link.addEventListener('click',event=>{
   if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   event.preventDefault();root.parent.postMessage({type:'ih-aux-return'},location.origin);
  });
 });
})(typeof window!=='undefined'?window:globalThis);
