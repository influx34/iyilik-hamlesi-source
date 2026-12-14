// Same-origin legal disclosure overlay. Documents are HTML templates baked into
// account.html: nothing is fetched from a third-party domain at registration.
(()=>{
  'use strict';
  const dialog=document.getElementById('account-legal-dialog');
  const title=document.getElementById('account-legal-title');
  const content=document.getElementById('account-legal-content');
  const close=document.getElementById('account-legal-close');
  if(!dialog||!title||!content||!close)return;
  let previousFocus=null;
  const templates={
    kvkk:{title:'KVKK Aydınlatma Metni',id:'account-kvkk-document'},
    privacy:{title:'Gizlilik Politikası',id:'account-privacy-document'}
  };
  function openDocument(which){
    const item=templates[which];
    const template=item&&document.getElementById(item.id);
    if(!item||!template)return;
    previousFocus=document.activeElement;
    title.textContent=item.title;
    content.replaceChildren(template.content.cloneNode(true));
    content.scrollTop=0;
    if(!dialog.open)dialog.showModal();
    close.focus();
  }
  document.querySelectorAll('a[data-legal]').forEach(link=>{
    link.addEventListener('click',event=>{
      event.preventDefault();
      openDocument(link.dataset.legal);
    });
  });
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',event=>{
    if(event.target===dialog)dialog.close();
  });
  dialog.addEventListener('close',()=>{
    content.replaceChildren();
    if(previousFocus?.isConnected)previousFocus.focus();
  });
})();
