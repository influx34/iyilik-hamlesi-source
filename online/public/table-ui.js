/* Illustrated choices and live score table. Presentation only: the server still
 * owns shuffle order, turn identity, DP, resources, PASS and all game rules. */
(function(root){
 'use strict';
 const resources=['time','money','knowledge','health'];
 const names={time:'Zaman',money:'Para',knowledge:'İlim',health:'Sağlık',dp:'DP'};
 const glyph={time:'clock',money:'coins',knowledge:'book',health:'heart'};
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const feedbackDuration=1800;
 let feedbackRoom='',feedback=[],feedbackTimer=null;
 function clearFeedback(){
   if(feedbackTimer)root.clearTimeout(feedbackTimer);
   feedbackTimer=null;feedbackRoom='';feedback=[];
 }
 function trackFeedback(previous,next){
   const now=Date.now();
   if(!previous||!next||previous.code!==next.code||next.status==='waiting'||previous.status==='waiting'){
     clearFeedback();return;
   }
   if(feedbackRoom!==next.code)clearFeedback();
   feedbackRoom=next.code;feedback=feedback.filter(e=>e.until>now);
   // Match seats by identity, never by their changing DP rank. A fresh/reconnected
   // page has no previous snapshot and must not replay earlier gains or losses.
   const before=new Map(previous.players.map(p=>[p.id,p]));
   for(const p of next.players){
     const old=before.get(p.id);if(!old)continue;
     for(const key of ['dp',...resources]){
       const a=key==='dp'?old.dp:old.resources?.[key],b=key==='dp'?p.dp:p.resources?.[key];
       if(Number.isFinite(a)&&Number.isFinite(b)&&a!==b)
         feedback.push({id:p.id,key,amount:b-a,start:now,until:now+feedbackDuration});
     }
   }
 }
 function statValue(room,p,key){
   const value=key==='dp'?p.dp:p.resources[key],now=Date.now();
   const changes=feedbackRoom===room.code?feedback.filter(e=>e.id===p.id&&e.key===key&&e.until>now):[];
   return `<span class="score-value">${value}${changes.map((e,i)=>`<span class="score-delta ${e.amount>0?'gain':'loss'}" data-stat="${key}" data-expires="${e.until}" style="--delta-elapsed:-${now-e.start}ms;--delta-stack:${i}"><b>${e.amount>0?'+':'−'}${Math.abs(e.amount)}</b> <span>${names[key]}</span></span>`).join('')}</span>`;
 }
 function scheduleFeedback(){
   if(feedbackTimer)root.clearTimeout(feedbackTimer);
   feedbackTimer=null;feedback=feedback.filter(e=>e.until>Date.now());
   if(feedback.length&&root.document)feedbackTimer=root.setTimeout(()=>{
     root.document.querySelectorAll('.score-delta').forEach(el=>{
       if(Number(el.dataset.expires)<=Date.now())el.remove();
     });
     scheduleFeedback();
   },Math.max(1,Math.min(...feedback.map(e=>e.until))-Date.now()));
 }
 function playerLabel(p){
   const name=p?.name||p?.username||'Oyuncu',id=Number(p?.avatarId);
   const avatar=Number.isInteger(id)&&id>=1&&id<=8?`<img class="player-avatar" src="/avatars/${id}.png" alt="" width="28" height="28" decoding="async">`:`<span class="player-avatar player-avatar-fallback" aria-hidden="true">${p?.bot?'B':esc([...name][0].toLocaleUpperCase('tr-TR'))}</span>`;
   const staff=['founder','admin','moderator'].includes(p?.role)&&p?.registered&&!p?.bot,crowned=staff&&p.role==='founder';
   const content=(staff?'<span class="avatar-role role-'+p.role+(crowned?' avatar-crowned':'')+'" title="'+({founder:'Kurucu / Admin',admin:'Yönetici',moderator:'Moderatör'}[p.role])+'">'+avatar+'</span>':avatar)+`<span class="player-identity-name">${esc(name)}</span>`;
   return p?.registered?`<button type="button" class="player-profile-link player-identity" data-profile="${esc(name)}" aria-label="${esc(name)} profilini görüntüle">${content}</button>`:`<span class="player-identity">${content}</span>`;
 }
 const rankPlayers=players=>{
   const sorted=players.map((p,seat)=>({player:p,seat})).sort((a,b)=>b.player.dp-a.player.dp||a.seat-b.seat);
   let rank=0;
   return sorted.map((entry,i)=>{if(i===0||entry.player.dp!==sorted[i-1].player.dp)rank=i+1;return {...entry,rank};});
 };
 // Approved raster artwork is explicitly mapped; it never depends on score or slot.
 const cardArt=Object.freeze({"OK-01":["S01-main","S05-main","S04-main"],"OK-02":["S13-queue","S10-main","S11-main"],"OK-03":["S02-library-tidy","S02-book-reading","S39-paper"],"OK-04":["S06-main","S07-main","S08-main"],"OK-05":["S14-main","S24-sport","S16-main"],"OK-06":["S10-main","S09-main","S12-food"],"OK-07":["S16-main","S03-main","S17-main"],"OK-08":["S01-main","S05-main","S08-main"],"OK-09":["S15-main","S03-main","S09-main"],"OK-10":["S24-sport","S09-main","S04-main"],"AH-01":["S31-greeting","S01-main","S07-main"],"AH-02":["S12-money","S10-main","S11-main"],"AH-03":["S27-main","S12-food","S31-chores"],"AH-04":["S17-main","S24-walk","S29-main"],"AH-05":["S12-money","S32-main","S10-main"],"AH-06":["S31-chores","S19-main","S08-main"],"AH-07":["S28-main","S26-main","S34-main"],"AH-08":["S33-groceries","S10-main","S11-main"],"AS-01":["S17-main","S20-main","S03-main"],"AS-02":["S08-main","S07-main","S18-main"],"AS-03":["S16-main","S44-handmade-card","S44-party-surprise"],"AS-04":["S22-main","S23-main","S24-sport"],"AS-05":["S18-main","S08-main","S19-main"],"AS-06":["S06-main","S10-main","S12-money"],"AS-07":["S15-main","S25-main","S21-main"],"AS-08":["S03-main","S04-main","S18-main"],"KT-01":["S33-moving-boxes","S08-main","S19-main"],"KT-02":["S26-main","S34-main","S35-main"],"KT-03":["S13-blocked-seat","S02-book-reading","S36-bus-seat"],"KT-04":["S03-main","S04-main","S19-main"],"KT-05":["S37-main","S12-toy","S10-main"],"KT-06":["S10-main","S02-library-tidy","S12-book"],"KT-07":["S16-main","S24-walk","S36-park-bench"],"KT-08":["S14-main","S15-main","S08-main"],"ÇS-01":["S38-main","S39-litter","S24-walk"],"ÇS-02":["S39-water-waste","S40-main","S08-main"],"ÇS-03":["S41-main","S45-main","S24-walk"],"ÇS-04":["S38-main","S39-food-waste","S10-main"],"ÇS-05":["S37-main","S39-paper","S03-main"],"ÇS-06":["S37-main","S10-main","S29-main"],"ÇS-07":["S03-main","S08-main","S42-main"],"İK-01":["S43-mosque","S01-main","S19-main"],"İK-02":["S08-main","S19-main","S43-home"],"İK-03":["S19-main","S03-main","S17-main"],"İK-04":["S04-main","S10-main","S16-main"],"İK-05":["S29-main","S30-main","S18-main"],"İK-06":["S07-main","S08-main","S15-main"],"İK-07":["S27-main","S10-main","S31-chores"]});
 const artPath=(id,letter)=>{
   const i=['A','B','C'].indexOf(letter);
   const row=Object.hasOwn(cardArt,id)?cardArt[id]:null;
   return '/option-art/'+(row&&i>=0?row[i]:'S03-main')+'.webp';
 };
 const reward=o=>`${o.amount>0?'+':''}${o.amount} ${names[o.type]||'DP'}`;
 const tone=o=>o.type==='dp'?(o.amount<0?'negative':'positive'):'resource';
 function face(card,o,selected=false){
   return `<div class="choice-face${selected?' selected':''}"><div class="choice-illustration"><img src="${artPath(card.id,o.letter)}" alt="" width="390" height="196" decoding="async" draggable="false"><span class="letter">${esc(o.letter)}</span></div><div class="choice-content"><p class="option-copy">${esc(o.text)}</p><span class="detail ${tone(o)}">${esc(reward(o))}</span>${selected?'<span class="choice-selected-label">Seçilen kart</span>':''}</div></div>`;
 }
 function scoreboard(room,current,icon){
   const rows=rankPlayers(room.players);
   const mine=room.players.find(p=>p.id===current.id);
   return `<aside class="table-sidebar live-scoreboard" aria-label="Canlı puan cetveli"><section class="score-panel"><header class="score-heading"><h2>${icon('trophy')}Canlı puan cetveli</h2><span>${rows.length} oyuncu</span></header><div class="score-table-wrap"><table class="score-table"><caption class="visually-hidden">Anlık DP'ye göre azalan sıralama. Eşit DP aynı sırayı paylaşır. Kaynaklar ek puan değildir.</caption><colgroup><col class="rank-col"><col class="name-col"><col class="dp-col">${resources.map(()=>'<col class="resource-col">').join('')}</colgroup><thead><tr><th scope="col" aria-label="Sıra">#</th><th scope="col">Oyuncu</th><th scope="col" aria-sort="descending"><abbr title="Davranış Puanı">DP</abbr></th>${resources.map(k=>`<th scope="col" class="score-resource" data-resource="${k}" title="${names[k]}">${icon(glyph[k])}<span aria-hidden="true" class="resource-initial">${names[k][0]}</span><span class="visually-hidden">${names[k]}</span></th>`).join('')}</tr></thead><tbody>${rows.map(({player:p,rank})=>{
      const own=p.id===current.id,active=p.id===room.activeId;
      const goals=p.goals?`Cesur Adımlar: ${p.goals.riskRemaining} tur; Birikim: ${p.goals.saveRemaining} kaynak; Sıfırlama: ${p.goals.spendRemaining} kaynak` : '';
      return `<tr class="score-row${own?' is-you':''}${active?' is-active':''}" data-player-id="${esc(p.id)}"${active?' aria-current="true"':''}><td class="score-rank"><span>${rank}</span></td><th scope="row" class="score-name" title="${esc(p.name)}${goals?' · '+esc(goals):''}"><span class="score-name-line">${active?'<span class="turn-indicator" aria-label="Sıra bu oyuncuda">▸</span>':''}<span class="player-name">${playerLabel(p)}</span>${p.host?'<span class="host-indicator" aria-label="Oda sahibi">♛</span>':''}</span><span class="score-tags">${own?'<span class="you-tag">SEN</span>':''}${p.bot?'<span class="bot-tag">BOT</span>':''}${p.online===false&&!p.bot?'<span class="offline-tag">ÇEVRİMDIŞI</span>':''}</span></th><td class="score-dp${p.dp<0?' negative':''}">${statValue(room,p,'dp')}</td>${resources.map(k=>`<td class="score-resource" data-resource="${k}">${statValue(room,p,k)}</td>`).join('')}</tr>`;
   }).join('')}</tbody></table></div><footer class="score-note"><span><i class="self-key"></i>Senin satırın</span><span>▸ Oynayan oyuncu</span></footer>${mine?.afkMisses===1?'<p class="notice warn score-warning">Süre aşıldı · 1/2</p>':''}</section></aside>`;
 }
 const motionTiming=root.IHCardTiming||(typeof module!=='undefined'?require('./card-timing.js'):null);
 let motion=null,timer=null,reveal=null,revealTimer=null;
 // CHOOSE/PASS completes the scenario before publishing its result. Keep
 // that result attached to the same physical card as the preceding chance.
 const turnKey=r=>r?`${r.code}|${r.completed-(r.phase==='scenario-result'?1:0)}|${r.activeId}|${r.scenario?.id}`:'';
 const reduced=()=>!!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const motionActive=r=>!!(motion&&motion.key===turnKey(r)&&r?.phase==='chance'&&Date.now()<motion.until);
 const revealActive=r=>!!(reveal&&reveal.key===turnKey(r)&&r?.phase==='scenario-result'&&r?.chosen?.index===reveal.index&&r?.chosen?.letter===reveal.letter&&Date.now()<reveal.until);
 function cancelReveal(){if(revealTimer)root.clearTimeout(revealTimer);revealTimer=null;reveal=null;}
 function cancelShuffle(){if(timer)root.clearTimeout(timer);timer=null;motion=null;}
 function cancelMotion(){cancelShuffle();cancelReveal();clearFeedback();}
 function transition(previous,next){
   trackFeedback(previous,next);
   if(!next||next.phase!=='chance'||motion?.key!==turnKey(next))cancelShuffle();
   if(previous?.phase==='scenario'&&next?.phase==='chance'&&turnKey(previous)===turnKey(next)&&!reduced()){
     cancelShuffle();
     const start=Date.now();
     motion={key:turnKey(next),start,until:start+motionTiming.turn+motionTiming.mix,
       fronts:previous.scenario.options.map(o=>face(previous.scenario,o))};
   }
   if(!next||next.phase!=='scenario-result'||reveal?.key!==turnKey(next)||next.chosen?.index!==reveal?.index||next.chosen?.letter!==reveal?.letter)cancelReveal();
   // The reveal is triggered only by a newly received, server-confirmed
   // CHOOSE outcome. No animation for PAS, reconnects or reduced motion.
   if(previous?.phase==='chance'&&next?.phase==='scenario-result'&&
      turnKey(previous)===turnKey(next)&&next.chosen?.letter!=='PAS'&&
      Number.isInteger(next.chosen?.index)&&next.chosen.index>=0&&next.chosen.index<3&&
      next.scenario?.options.some(o=>o.letter===next.chosen.letter)&&!reduced()){
     cancelReveal();
     const start=Date.now();
     reveal={key:turnKey(next),index:next.chosen.index,letter:next.chosen.letter,start,until:start+motionTiming.turn};
   }
 }
 function deck(room,mine,icon){
   const phase=room.phase,card=room.scenario,passed=room.chosen?.letter==='PAS';
   const showAll=phase==='scenario'||(phase==='scenario-result'&&passed);
   // The selected result must use the SAME full-size, text-first card layout
   // as its original pre-shuffle front; the other two slots stay facedown.
   const revealed=phase==='scenario-result'&&!passed&&Number.isInteger(room.chosen?.index)&&room.chosen.index>=0&&room.chosen.index<3;
   const animating=motionActive(room),revealing=revealActive(room);
   const slots=[0,1,2].map(i=>{
     if(showAll)return `<article class="choice-card open-choice${passed?' passed-choice':''}" aria-label="${esc(card.options[i].letter)} seçeneği">${face(card,card.options[i])}</article>`;
     const chosen=phase==='scenario-result'&&!passed&&room.chosen?.index===i;
     const o=chosen?card.options.find(o=>o.letter===room.chosen.letter):null;
     if(o){
       const turning=revealing&&reveal.index===i;
       // Preserve the original readable front in document flow throughout.
       // This overlay never determines which card or reward the server chose.
       const overlay=turning?`<span class="reveal-back" aria-hidden="true"><span class="reveal-back-face"><span class="card-back-frame">${icon('rosette')}</span></span></span>`:'';
       return `<article class="choice-card open-choice chance-card revealed${turning?' reveal-turning':''}" aria-label="${esc(o.letter)} kartı açıldı"${turning?` style="--reveal-elapsed:-${Date.now()-reveal.start}ms"`:''}>${face(card,o,true)}${overlay}</article>`;
     }
     // Identical backs: no letter, reward, image or outcome class is associated
     // with a closed slot. The shuffled order is never supplied to this module.
     const back=`<span class="card-back"><span class="card-back-frame">${icon('rosette')}</span></span>`;
     const ghost=animating?`<span class="flip-front" aria-hidden="true" inert>${motion.fronts[i]}</span>`:'';
     const inner=ghost+`<span class="back-turn">${back}</span>`;
     return phase==='chance'?`<button type="button" class="choice-card closed-choice" data-click="choose" data-index="${i}" data-choice-enabled="${mine}" ${!mine||animating?'disabled':''} aria-label="${i+1}. kapalı kartı seç">${inner}</button>`:
       `<div class="choice-card chance-card closed-choice" role="img" aria-label="${i+1}. kapalı kart">${inner}</div>`;
   }).join('');
   return `<div class="choice-deck ${showAll?'is-open':'is-closed'}${revealed?' is-revealed':''}${animating?' is-shuffling':''}${revealing?' is-revealing':''}" data-turn="${esc(turnKey(room))}" style="--card-turn-duration:${motionTiming.turn}ms;--card-mix-duration:${motionTiming.mix}ms;--motion-elapsed:-${animating?Date.now()-motion.start:0}ms"${animating||revealing?' aria-busy="true"':''}>${slots}</div>`;
 }
 function actions(room,current,icon){
   const s=room.phase,mine=room.activeId===current.id,pass=room.scenario?.pass;
   const me=room.players.find(p=>p.id===current.id);
   const enough=!!pass&&Object.entries(pass.cost).every(([k,n])=>(me?.resources[k]||0)>=n);
   const allowShuffle=s==='scenario'&&mine;
   const allowPass=allowShuffle&&enough;
   const isResult=s==='scenario-result',passed=room.chosen?.letter==='PAS',res=room.result;
   const value=passed?`PAS · +${res?.dp||pass?.reward||1} DP`:`${room.chosen?.letter||'?'} kartı · ${res?.reward?reward(res.reward):''}`;
   let hint=s==='scenario'?(mine?'Kartlar önce kapanır, sonra karışır. Ardından bir kapalı kart seçersin.':'Sırası gelen oyuncunun karıştırma veya PAS kararı bekleniyor.'):
     s==='chance'?(mine?'Kartlar karıştırıldı. Bir kapalı kart seç.':'Oyuncunun kapalı kart seçmesi bekleniyor.'):'Sıradaki tur hazırlanıyor…';
   if(motionActive(room))hint='Kartlar kapanıyor ve karıştırılıyor…';
   return `<section class="luck-slot decision-actions${pass?' has-pass':' no-pass'}" aria-label="${pass?'Karıştır veya PAS: yalnızca birini seçebilirsin':'Kartları karıştır'}"><div class="luck-copy shuffle-action">${isResult?`<div class="luck-result result result-${passed?'positive':res?.reward?tone(res.reward):'positive'}" role="status"><h3>${esc(value)}</h3><p>Sıradaki tur hazırlanıyor…</p></div>`:`<button class="btn primary" type="button" data-click="shuffle" data-choice-enabled="${allowShuffle}" ${allowShuffle?'':'disabled'}>${icon('shuffle')} ${s==='chance'?'Kartlar karıştırıldı':'Kartları karıştır'}</button><p class="choice-hint subtle" role="status">${hint}</p>`}</div>${pass?`<div class="choice-or" aria-hidden="true"><span>VEYA</span></div><aside class="chance-pass" aria-label="PAS seçeneği"><button class="btn gold chance-pass-button" type="button" data-click="pass" data-choice-enabled="${allowPass}" ${allowPass?'':'disabled'}>${passed&&isResult?'PAS kullanıldı':'PAS kullan'}</button><p class="chance-pass-text">${esc(pass.text)}</p><p class="chance-pass-cost">Bedel: ${Object.entries(pass.cost).map(([k,n])=>`${n} ${names[k]}`).join(' + ')}</p><strong class="chance-pass-reward">+${pass.reward} DP kazanırsın.</strong>${s==='chance'?'<span class="pass-lock">Karıştırma seçildi; PAS kapalı.</span>':s==='scenario'&&!enough?'<span class="pass-lock">PAS için yeterli kaynağın yok.</span>':''}</aside>`:''}</section>`;
 }
 function syncButtons(room,current,busy){
   if(!root.document)return;
   const animating=motionActive(room);
   for(const button of root.document.querySelectorAll('[data-choice-enabled]')){
     button.disabled=!!busy||button.dataset.choiceEnabled!=='true'||(button.dataset.click==='choose'&&animating);
   }
 }
 function afterRender(room,current,busy){
   scheduleFeedback();
   syncButtons(room,current,busy);
   if(timer){root.clearTimeout(timer);timer=null;}
   if(revealTimer){root.clearTimeout(revealTimer);revealTimer=null;}
   if(motionActive(room)){
     const key=turnKey(room),mine=room.activeId===current?.id;
     timer=root.setTimeout(()=>{
       timer=null;
       const deck=root.document.querySelector('.choice-deck');
       if(!deck||deck.dataset.turn!==key)return;
       const shouldFocus=mine&&(!root.document.activeElement||root.document.activeElement===root.document.body||root.document.activeElement.dataset?.click==='shuffle');
       deck.querySelectorAll('.flip-front').forEach(el=>el.remove());
       deck.classList.remove('is-shuffling');deck.removeAttribute('aria-busy');motion=null;
       syncButtons(room,current,!!root.ihGameActionBusy?.());
       const hint=root.document.querySelector('.choice-hint');
       if(hint)hint.textContent=mine?'Kartlar karıştırıldı. Bir kapalı kart seç.':'Oyuncunun kapalı kart seçmesi bekleniyor.';
       if(shouldFocus)deck.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
     },Math.max(0,motion.until-Date.now()));
   }
   if(revealActive(room)){
     const key=turnKey(room),index=reveal.index;
     revealTimer=root.setTimeout(()=>{
       revealTimer=null;
       const deck=root.document?.querySelector('.choice-deck');
       if(!deck||deck.dataset.turn!==key)return;
       const selected=deck.querySelector('.revealed');
       if(!selected||!selected.classList.contains('reveal-turning')||room.chosen?.index!==index)return;
       selected.classList.remove('reveal-turning');
       selected.querySelector('.reveal-back')?.remove();
       selected.style.removeProperty('--reveal-elapsed');
       deck.classList.remove('is-revealing');deck.removeAttribute('aria-busy');
       reveal=null;
     },Math.max(0,reveal.until-Date.now()));
   }
 }
 const api={rankPlayers,artPath,face,scoreboard,statValue,clearFeedback,playerLabel,deck,actions,transition,motionTiming,motionActive,revealActive,cancelMotion,syncButtons,afterRender};
 root.IHTable=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
