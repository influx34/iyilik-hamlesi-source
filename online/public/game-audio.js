/* Original, synthesized board-game sounds. No downloads or microphone access. */
(()=>{
 'use strict';
 const defaults={effects:true,music:false,effectsVolume:.5,musicVolume:.18};
 const storageKey='iyilik-hamlesi-audio-v1';
 let settings={...defaults};
 try{const saved=JSON.parse(window.ihStorage.local.getItem(storageKey)||'null');
  for(const k of ['effects','music'])if(typeof saved?.[k]==='boolean')settings[k]=saved[k];
  for(const k of ['effectsVolume','musicVolume'])if(Number.isFinite(saved?.[k]))settings[k]=Math.min(1,Math.max(0,saved[k]));
 }catch{}
 let ctx,master,sfx,musicBus,noiseBuffer,musicTimer=null,musicStep=0,nextBeat=0,voiceActive=false,lastTick='';
 let musicKey='',auctionClock=null,finaleScheduled=false;
 const recent=new Map();
 const safe=fn=>(...args)=>{try{return fn(...args);}catch{/* Audio must never interrupt the game. */}};
 function bindControls(audio){
  document.addEventListener('pointerdown',safe(()=>audio.unlock()),{capture:true,passive:true});
  document.addEventListener('keydown',safe(()=>audio.unlock()),{capture:true});
  // Delegation also covers room controls created after the initial page load.
  document.addEventListener('click',safe(e=>{
   if(!e.isTrusted)return;
   const control=e.target.closest?.('button,input[type=button],input[type=submit],input[type=reset],[role=button],a.btn,a.primary-button,a.secondary-button,a.rules-link,a.back-link,summary');
   if(!control||control.matches(':disabled')||control.closest('[inert],[aria-disabled=true]'))return;
   audio.unlock()?.then(()=>audio.play('click'));
  }),{capture:true});
 }
 // The account form is also embedded in the game: share one soundtrack and settings.
 if(window.ihAccountEmbedded){try{const host=window.parent.ihAudio;if(host){bindControls(host);return;}}catch{}}
 function volumes(){if(!ctx)return;const now=ctx.currentTime;
  master.gain.setTargetAtTime(document.hidden?0:1,now,.04);
  sfx.gain.setTargetAtTime(settings.effects?settings.effectsVolume*(voiceActive ? .45 : 1):0,now,.025);
  musicBus.gain.setTargetAtTime(settings.music?settings.musicVolume*(voiceActive ? .2 : 1):0,now,.08);
 }
 function create(){
  if(ctx)return true;const Constructor=window.AudioContext||window.webkitAudioContext;if(!Constructor)return false;
  ctx=new Constructor();master=ctx.createGain();sfx=ctx.createGain();musicBus=ctx.createGain();
  const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-12;limiter.ratio.value=8;
  sfx.connect(master);musicBus.connect(master);master.connect(limiter);limiter.connect(ctx.destination);
  noiseBuffer=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.25),ctx.sampleRate);
  const data=noiseBuffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
  volumes();return true;
 }
 function unlock(){if(!create())return;return ctx.resume().then(()=>{volumes();syncMusic();}).catch(()=>{});}
 function tone(hz,time,duration=.18,level=.15,type='sine',bus=sfx,end=hz){
  const oscillator=ctx.createOscillator(),gain=ctx.createGain();oscillator.type=type;
  oscillator.frequency.setValueAtTime(hz,time);oscillator.frequency.exponentialRampToValueAtTime(Math.max(20,end),time+duration);
  gain.gain.setValueAtTime(.0001,time);gain.gain.exponentialRampToValueAtTime(level,time+.006);
  gain.gain.exponentialRampToValueAtTime(.0001,time+duration);
  oscillator.connect(gain);gain.connect(bus);oscillator.start(time);oscillator.stop(time+duration+.02);
  oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
 }
 function noise(time,duration=.09,level=.24,hz=1800){
  const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
  source.buffer=noiseBuffer;filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=.7;
  gain.gain.setValueAtTime(level,time);gain.gain.exponentialRampToValueAtTime(.0001,time+duration);
  source.connect(filter);filter.connect(gain);gain.connect(sfx);source.start(time);source.stop(time+duration);
  source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();};
 }
 function chime(notes,time,pace=.08){notes.forEach((n,i)=>{tone(n,time+i*pace,.32,.13,'sine');tone(n*2,time+i*pace,.12,.028,'sine');});}
 function paperSwipe(time,duration,level,up){
  const source=ctx.createBufferSource(),high=ctx.createBiquadFilter(),low=ctx.createBiquadFilter(),gain=ctx.createGain();
  source.buffer=noiseBuffer;source.playbackRate.value=.9+Math.random()*.2;
  high.type='highpass';high.frequency.value=750;high.Q.value=.4;
  low.type='lowpass';low.Q.value=.5;
  low.frequency.setValueAtTime(up?1800:6200,time);
  low.frequency.exponentialRampToValueAtTime(up?6200:1800,time+duration);
  gain.gain.setValueAtTime(.0001,time);
  gain.gain.linearRampToValueAtTime(level,time+.008);
  gain.gain.linearRampToValueAtTime(level*.38,time+duration*.34);
  gain.gain.linearRampToValueAtTime(level*.72,time+duration*.58);
  gain.gain.exponentialRampToValueAtTime(.0001,time+duration);
  source.connect(high);high.connect(low);low.connect(gain);gain.connect(sfx);
  source.start(time,Math.random()*.025);source.stop(time+duration+.01);
  source.onended=()=>{source.disconnect();high.disconnect();low.disconnect();gain.disconnect();};
 }
 function play(kind){
  if(!ctx||ctx.state!=='running'||document.hidden||!settings.effects||settings.effectsVolume===0)return;
  const now=ctx.currentTime;if(now-(recent.get(kind)??-100)<(kind==='click'?.04:.15))return;recent.set(kind,now);
  const t=now+.012;
  switch(kind){
   case 'click':tone(185,t,.075,.25,'sine',sfx,78);tone(420,t,.025,.035,'triangle',sfx,230);noise(t,.018,.065,1100);break;
   case 'card':paperSwipe(t,.16,.24,true);noise(t+.135,.025,.12,850);break;
   case 'shuffle':
    // Alternating dry paper slides with short card-edge clicks, not pitched beeps.
    for(let i=0;i<7;i++){
     const at=t+.02+i*((window.IHCardTiming.mix/1000-.16)/6);
     paperSwipe(at,.10+(i%3)*.015,.22+(i%2)*.05,i%2===0);
     noise(at+.018,.018,.12,3400);
    }
    paperSwipe(t+window.IHCardTiming.mix/1000-.11,.11,.19,false);break;
   case 'positive':chime([523.25,659.25,783.99],t);break;
   case 'negative':tone(220,t,.26,.16,'triangle',sfx,110);tone(164.81,t+.1,.28,.09,'sine',sfx,82.4);break;
   case 'resource':chime([783.99,1046.5],t,.065);break;
   case 'goal':chime([523.25,659.25,783.99,1046.5],t,.105);tone(261.63,t,.65,.12,'triangle');break;
   case 'turn':chime([659.25,880],t,.13);break;
   case 'message':chime([880,1174.66],t,.07);break;
   case 'warning':tone(880,t,.055,.09,'sine');break;
   case 'surprise':chime([392,523.25,659.25,783.99],t,.07);break;
   case 'finish':chime([523.25,659.25,783.99,1046.5,783.99,1046.5],t,.14);tone(130.81,t,.95,.12,'triangle');break;
   case 'start':chime([261.63,392,523.25],t,.12);break;
   case 'error':tone(196,t,.13,.12,'triangle',sfx,155);break;
  }
 }
 // Light marimba/bass loop in C pentatonic, scheduled ahead without drift.
 const melody=[72,null,76,79,74,null,76,null,69,null,72,76,74,null,72,null,65,null,69,72,67,null,69,null,67,null,71,74,79,76,74,null];
 function clearMusicNotes(){
  if(!ctx)return;
  const old=musicBus;old.gain.cancelScheduledValues(ctx.currentTime);old.gain.setTargetAtTime(0,ctx.currentTime,.015);
  setTimeout(()=>old.disconnect(),1000);
  musicBus=ctx.createGain();musicBus.connect(master);musicBus.gain.value=0;
  nextBeat=ctx.currentTime+.035;musicStep=0;finaleScheduled=false;volumes();
 }
 function updateMusicScene(next){
  const auction=next?.status==='playing'&&next.phase==='auction'&&Number.isFinite(next.deadlineAt);
  const key=auction?`${next.code}:${next.event?.id}:${next.auction?.stage}:${next.deadlineAt}`:'normal';
  if(auction){
   const duration=next.auction?.stage==='open'&&!next.auction?.reopens?25000:12000;
   // Translate the server deadline into this browser's clock, including late joins.
   auctionClock={deadline:Date.now()+next.deadlineAt-(next.serverNow||Date.now()),duration};
  }else auctionClock=null;
  if(key!==musicKey){musicKey=key;clearMusicNotes();}
 }
 function auctionFinale(deadline){
  const start=Math.max(ctx.currentTime+.015,deadline-1),span=Math.max(.04,deadline-.16-start);
  [60,62,63,67,69,72,74].forEach((note,i)=>tone(440*2**((note-69)/12),start+span*i/7,.12,.14,'triangle',musicBus));
  const hit=start+span;
  tone(65.41,hit,.22,.23,'sine',musicBus,43.65);
  for(const hz of [261.63,392,523.25])tone(hz,hit,.2,.10,'triangle',musicBus);
 }
 function scheduleAuction(){
  const clock=auctionClock;
  const now=ctx.currentTime,deadline=now+(clock.deadline-Date.now())/1000;
  const remaining=deadline-now;if(remaining<=0)return;
  if(remaining<=1.3&&!finaleScheduled){finaleScheduled=true;auctionFinale(deadline);}
  while(nextBeat<now+.3&&nextBeat<deadline-1){
   const left=deadline-nextBeat,progress=Math.max(0,Math.min(1,1-left/(clock.duration/1000)));
   const bpm=96+progress*92,beat=60/bpm/2,i=musicStep;
   // Repeated minor ostinato, low percussion and denser upper notes toward zero.
   const notes=[48,55,60,62,63,62,60,55],note=notes[i%8]+(progress>.75?12:0);
   tone(440*2**((note-69)/12),nextBeat,.11,.08+progress*.07,'triangle',musicBus);
   if(i%2===0)tone(95,nextBeat,.12,.15,'sine',musicBus,42);
   if(progress>.4)tone(440*2**(((i%2?75:74)-69)/12),nextBeat+beat/2,.065,.025+progress*.025,'sine',musicBus);
   if(progress>.8)tone(1046.5,nextBeat,.035,.035,'sine',musicBus);
   musicStep++;nextBeat+=beat;
  }
 }
 function scheduleMusic(){if(!ctx||ctx.state!=='running')return;
  if(auctionClock){scheduleAuction();return;}
  const beat=60/100/2;while(nextBeat<ctx.currentTime+.3){
   const i=musicStep%32,n=melody[i];
   if(n!==null){const hz=440*2**((n-69)/12);tone(hz,nextBeat,.24,.095,'sine',musicBus);tone(hz*3,nextBeat,.07,.015,'sine',musicBus);}
   if(i%4===0){const bass=[48,45,41,43][Math.floor(i/8)];tone(440*2**((bass-69)/12),nextBeat,.4,.13,'triangle',musicBus);}
   musicStep++;nextBeat+=beat;
  }
 }
 function syncMusic(){
  const shouldPlay=ctx?.state==='running'&&settings.music&&!document.hidden;
  if(shouldPlay&&!musicTimer){nextBeat=ctx.currentTime+.05;musicTimer=setInterval(safe(scheduleMusic),100);scheduleMusic();}
  if(!shouldPlay&&musicTimer){clearInterval(musicTimer);musicTimer=null;clearMusicNotes();}
  volumes();
 }
 let effectTimer=null,effectScope='';
 const soundScope=room=>room?`${room.code}|${room.completed}|${room.activeId}|${room.scenario?.id}|${room.phase}`:'';
 function cancelEffect(){if(effectTimer!==null)clearTimeout(effectTimer);effectTimer=null;effectScope='';}
 function sceneEffect(kind,delay,room){
  cancelEffect();
  if(!delay)return play(kind);
  const scope=soundScope(room);effectScope=scope;
  effectTimer=setTimeout(()=>{effectTimer=null;if(effectScope!==scope)return;effectScope='';play(kind);},delay);
 }
 function transition(previous,next,current){
  if(effectScope&&effectScope!==soundScope(next))cancelEffect();
  updateMusicScene(next);syncMusic();
  if(!previous||previous.code!==next?.code)return;
  const goal=(next.targets||[]).some(g=>g.winnerId&&previous.targets?.some(old=>old.id===g.id&&!old.winnerId));
  if(next.status==='finished'&&previous.status!=='finished')return play('finish');
  const revealDelay=window.IHTable?.revealActive(next)?window.IHCardTiming.turn:0;
  if(goal)return sceneEffect('goal',revealDelay,next);
  if(next.status==='playing'&&previous.status==='waiting')return play('start');
  if(next.phase==='scenario-result'&&(previous.phase!=='scenario-result'||previous.scenario?.id!==next.scenario?.id)){
   const delta=Number(next.result?.dp??(next.result?.reward?.type==='dp'?next.result.reward.amount:0));
   return sceneEffect(delta>0?'positive':delta<0?'negative':'resource',revealDelay,next);
  }
  if(next.phase==='surprise-result'&&previous.phase!=='surprise-result')return play(next.eventResult?.burned?'negative':'positive');
  if(next.phase==='chance'&&previous.phase!=='chance')return sceneEffect('shuffle',window.IHTable?.motionActive(next)?window.IHCardTiming.turn:0,next);
  if(next.phase==='scenario'&&(previous.phase!=='scenario'||previous.scenario?.id!==next.scenario?.id))return play('card');
  if(next.phase==='auction'&&previous.phase!=='auction')return play('surprise');
  if(next.activeId===current?.id&&previous.activeId!==next.activeId)play('turn');
 }
 function tick(room,current,seconds){
  if(room?.status!=='playing'||room.activeId!==current?.id||!['ready','scenario','chance'].includes(room.phase)||seconds<1||seconds>10)return;
  const key=room.code+':'+room.deadlineAt+':'+seconds;if(lastTick===key)return;lastTick=key;play('warning');
 }
 function persist(){try{window.ihStorage.local.setItem(storageKey,JSON.stringify(settings));}catch{}}
 function mount(){
  const header=document.querySelector('.bar-right')||document.querySelector('.bar-inner');if(!header)return;
  const button=document.createElement('button');button.className='rules-link sound-settings-button';button.type='button';button.textContent='Ses';button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','sound-dialog');
  if(header.matches('.bar-right'))header.prepend(button);else header.append(button);
  const dialog=document.createElement('dialog');dialog.id='sound-dialog';dialog.className='sound-dialog';dialog.setAttribute('aria-labelledby','sound-title');
  dialog.innerHTML='<header><h2 id="sound-title">Oyun sesleri</h2><button type="button" class="ui-close" data-sound-close aria-label="Ses ayarlarını kapat">×</button></header><p class="subtle">Kartların, puanların ve başarıların sesi.</p><label class="sound-toggle"><input type="checkbox" id="sound-effects"> Ses efektleri</label><div class="sound-volume-label"><label for="sound-effects-volume">Efekt ses düzeyi</label><output for="sound-effects-volume" id="sound-effects-value"></output></div><input type="range" id="sound-effects-volume" min="0" max="100" step="1"><label class="sound-toggle"><input type="checkbox" id="sound-music"> Arka plan müziği</label><div class="sound-volume-label"><label for="sound-music-volume">Müzik ses düzeyi</label><output for="sound-music-volume" id="sound-music-value"></output></div><input type="range" id="sound-music-volume" min="0" max="100" step="1"><p id="sound-support" class="subtle" role="status"></p>';
  document.body.append(dialog);
  const effect=dialog.querySelector('#sound-effects'),music=dialog.querySelector('#sound-music'),ev=dialog.querySelector('#sound-effects-volume'),mv=dialog.querySelector('#sound-music-volume');
  function updateSliders(){for(const [slider,id] of [[ev,'sound-effects-value'],[mv,'sound-music-value']]){
   slider.style.setProperty('--volume-fill',slider.value+'%');
   slider.setAttribute('aria-valuetext',slider.value+'%');
   dialog.querySelector('#'+id).textContent=slider.value+'%';
  }}
  button.addEventListener('click',()=>{unlock();effect.checked=settings.effects;music.checked=settings.music;ev.value=Math.round(settings.effectsVolume*100);mv.value=Math.round(settings.musicVolume*100);updateSliders();dialog.showModal();if(!ctx)dialog.querySelector('#sound-support').textContent='Bu tarayıcı oyun seslerini desteklemiyor.';});
  dialog.querySelector('[data-sound-close]').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  for(const [element,key] of [[effect,'effects'],[music,'music'],[ev,'effectsVolume'],[mv,'musicVolume']])element.addEventListener('input',()=>{settings[key]=element.type==='checkbox'?element.checked:Number(element.value)/100;updateSliders();persist();volumes();syncMusic();});
 }
 document.addEventListener('visibilitychange',safe(syncMusic));
 window.addEventListener('pageshow',safe(e=>{if(e.persisted&&ctx)unlock();}));
 window.addEventListener('pagehide',()=>{cancelEffect();if(musicTimer)clearInterval(musicTimer);musicTimer=null;if(ctx)ctx.suspend().catch(()=>{});});
 window.ihAudio={unlock:safe(unlock),play:safe(play),transition:safe(transition),tick:safe(tick),setVoiceActive:safe(active=>{voiceActive=!!active;volumes();}),stop:safe(()=>{cancelEffect();updateMusicScene(null);syncMusic();})};
 bindControls(window.ihAudio);
 mount();
})();
