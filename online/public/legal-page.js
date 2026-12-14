// Keep public legal pages in sync with the same document templates used by registration.
// No login, cookies or account information are required to read these disclosures.
(async()=>{
 'use strict';
 const type=new URLSearchParams(location.search).get('doc')==='privacy'?'privacy':'kvkk';
 const title=type==='privacy'?'Gizlilik Politikası':'KVKK Aydınlatma Metni';
 document.title=title+' · İyilik Hamlesi';
 document.getElementById('legal-public-title').textContent=title;
 document.querySelector('[data-public-legal="'+type+'"]').setAttribute('aria-current','page');
 const content=document.getElementById('legal-public-content');
 try{
  const res=await fetch('/account.html',{cache:'no-cache'});
  if(!res.ok)throw Error('Metin alınamadı');
  const markup=new DOMParser().parseFromString(await res.text(),'text/html');
  const template=markup.getElementById(type==='privacy'?'account-privacy-document':'account-kvkk-document');
  if(!template)throw Error('Metin bulunamadı');
  content.replaceChildren(document.importNode(template.content,true));
 }catch{
  content.textContent='Belge şu anda yüklenemiyor. Lütfen daha sonra yeniden deneyin veya privacy@example.invalid adresine yazın.';
 }
})();
