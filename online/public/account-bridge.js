// Old bookmarks and verification links converge on the same game-overlay entry.
// The secure form is embedded only in our same-origin parent, never third-party pages.
(()=>{
  'use strict';
  const params=new URLSearchParams(location.search);
  let sameParent=false;
  try{sameParent=parent!==window&&parent.location.origin===location.origin;}catch{}
  window.ihAccountEmbedded=sameParent&&params.get('embedded')==='1'&&/^[a-f0-9]{32}$/.test(params.get('nonce')||'');
  if(window.ihAccountEmbedded){document.documentElement.classList.add('account-embedded');return;}
  if(params.get('view')==='profile'&&parent===window)return;
  window.ihAccountRedirecting=true;
  document.documentElement.classList.add('account-redirecting');
  let target=new URL('/',location.origin);
  const next=params.get('next');
  if(next&&next.startsWith('/')&&!next.startsWith('//')&&!next.includes('\\')){
    try{const parsed=new URL(next,location.origin);if(parsed.origin===location.origin&&parsed.pathname==='/')target=parsed;}catch{}
  }
  target.searchParams.set('entry','1');
  if(/^#account_(verify|reset)=[a-f0-9]{64}$/.test(location.hash))target.hash=location.hash;
  location.replace(target.pathname+target.search+target.hash);
})();
