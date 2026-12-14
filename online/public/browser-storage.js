// Private browsing or storage policy must not strand a player after joining.
// Memory fallback protects this page session; it does not promise persistence
// across a reload when the browser explicitly refuses persistent storage.
(()=>{
  function adapter(kind){
    const fallback=new Map();
    return Object.freeze({
      getItem(key){try{return window[kind].getItem(key)??fallback.get(key)??null;}catch{return fallback.get(key)??null;}},
      setItem(key,value){fallback.set(key,String(value));try{window[kind].setItem(key,String(value));}catch{}},
      removeItem(key){fallback.delete(key);try{window[kind].removeItem(key);}catch{}}
    });
  }
  window.ihStorage=Object.freeze({session:adapter('sessionStorage'),local:adapter('localStorage')});
})();
