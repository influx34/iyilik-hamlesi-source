// Consume one-time fragments before the game renders. Credentials stay in memory.
(()=>{
  const validHash=hash=>/^#account_(verify|reset)=[a-f0-9]{64}$/.test(hash);
  const url=new URL(location.href);
  if(validHash(url.hash)||url.searchParams.get('entry')==='1'){
    window.ihAccountIntent={hash:validHash(url.hash)?url.hash:''};
    url.searchParams.delete('entry');url.hash='';
    history.replaceState(null,'',url.pathname+url.search);
  }
  let transitioning=false;
  // Browsers can emit both events for one fragment navigation. Handle it once,
  // before the game router clears the fragment; never reload an active room.
  function receiveMailLink(event){
    if(!validHash(location.hash))return;
    event.stopImmediatePropagation();
    if(transitioning)return;
    if(window.ihGameInRoom?.()){
      history.replaceState(null,'',location.pathname+location.search);
      return;
    }
    transitioning=true;
    location.reload();
  }
  window.addEventListener('popstate',receiveMailLink);
  window.addEventListener('hashchange',receiveMailLink);
})();
