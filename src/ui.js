/* Tek cihazlı arayüz. Kural ve kartların tek kaynağı src/data.json'dır. */
(function(){
'use strict';
const DATA=JSON.parse(document.getElementById('game-data').textContent);
const E=OyunEngine.createEngine(DATA), R=OyunEngine.RES;
const labels={time:'Zaman',money:'Para',knowledge:'İlim',health:'Sağlık',dp:'DP'};
const iconNames={time:'clock',money:'coins',knowledge:'book',health:'heart',dp:'star'};
const palette=[['#dbe9df','#36624e'],['#efe0d4','#9a5f42'],['#dce9ee','#3d7488'],['#e8e0ee','#7b6594'],['#eee7c9','#887027'],['#f0dfe2','#a05d6f'],['#e1e9cd','#627d39'],['#e0e4ed','#5d6d92']];
const svgPaths={
star:'<path d="m12 2 2.7 6.5 7 .6-5.3 4.6 1.6 6.9-6-3.6-6 3.6 1.6-6.9-5.3-4.6 7-.6Z"/>',
rosette:'<path d="m12 1 3.2 4.3 5.3-.8-.8 5.3L24 13l-4.3 3.2.8 5.3-5.3-.8L12 25l-3.2-4.3-5.3.8.8-5.3L0 13l4.3-3.2-.8-5.3 5.3.8Z" transform="translate(1 0) scale(.92)"/><path d="m12 6 6 6-6 6-6-6Z"/><circle cx="12" cy="12" r="2"/>',
book:'<path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Z"/><path d="M12 5v15M6 8h3m-3 4h3m6-4h3m-3 4h3"/>',
home:'<path d="m2 11 10-8 10 8M5 9v12h14V9M10 21v-7h4v7"/><path d="M8 10h.01M16 10h.01"/>',
people:'<circle cx="9" cy="7" r="3"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M16 4a3 3 0 0 1 0 6M18 13a6 6 0 0 1 4 6v2"/>',
building:'<path d="M3 21V8h8v13m0 0V3h10v18M1 21h22M6 11h2m-2 4h2m6-8h3m-3 4h3m-3 4h3m-3 6v-3h3v3"/>',
leaf:'<path d="M20 3C12 1 3 5 3 12a8 8 0 0 0 8 9c7 0 10-10 9-18Z"/><path d="M4 21 16 8M9 16v-6m0 6h6"/>',
moon:'<path d="M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z"/><path d="m18 2 .7 2.3L21 5l-2.3.7L18 8l-.7-2.3L15 5l2.3-.7Z"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
coins:'<ellipse cx="10" cy="6" rx="7" ry="3"/><path d="M3 6v5c0 4 14 4 14 0V6M3 11v5c0 3 9 4 13 1M20 9v8c0 4-13 5-13 2"/>',
heart:'<path d="M20.8 5a5.5 5.5 0 0 0-8.8 1 5.5 5.5 0 0 0-8.8-1C-1 10 6 17 12 21c6-4 13-11 8.8-16Z"/><path d="M5 12h4l2-4 3 7 2-3h3"/>',
arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
back:'<path d="M20 12H4m6-6-6 6 6 6"/>',
check:'<path d="m5 12 4 4L20 5"/>',
x:'<path d="m6 6 12 12M6 18 18 6"/>',
shuffle:'<path d="m3 5 15 14h3m-3-3 3 3-3 3M3 19l5-5M14 9l4-4h3m-3-3 3 3-3 3"/>',
gift:'<path d="M3 9h18v4H3zm2 4v9h14v-9M12 9v13"/><path d="M12 9C0 9 6-2 12 9c6-11 12 0 0 0Z"/>',
shield:'<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Z"/><path d="m8 12 3 3 5-6"/>',
menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
list:'<path d="M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01"/>',
save:'<path d="M20 8v12H4V4h12ZM8 4v6h8V4M8 20v-6h8v6"/>',
download:'<path d="M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5"/>',
upload:'<path d="M12 16V4m-5 5 5-5 5 5M3 16v5h18v-5"/>',
flask:'<path d="M9 2h6M10 2v7L4 20c-.5 1 0 2 1 2h14c1 0 1.5-1 1-2L14 9V2M7 15h10"/><circle cx="11" cy="18" r=".5"/>',
trophy:'<path d="M7 3h10v7c0 4-3 6-5 6s-5-2-5-6V3ZM7 5H3v3c0 3 2 4 5 4m9-7h4v3c0 3-2 4-5 4M12 16v5m-5 0h10"/>',
search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
flame:'<path d="M13 2c0 6 6 7 6 13a7 7 0 0 1-14 0c0-4 3-6 4-8 0 5 4 4 4-5Z"/>',
handshake:'<path d="m3 7 4-3 5 2 5-2 4 3-2 8-4 4-3-1-3 1-4-4ZM7 4l-1 6m11-6 1 6M12 6l-4 4 2 2 3-2 5 5M8 13l5 5M6 15l4 3"/>',
print:'<path d="M6 8V2h12v6M6 18H3V8h18v10h-3M6 14h12v8H6ZM17 11h.01"/>',
reset:'<path d="M3 10a9 9 0 1 1 1 8M3 3v7h7"/>',
play:'<path d="m8 3 13 9-13 9Z"/>',
expand:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
layers:'<path d="m12 2 10 5-10 5L2 7Zm-10 10 10 5 10-5M2 17l10 5 10-5"/>'
};
const icon=(name,extra='')=>`<svg class="icon ${extra}" viewBox="0 0 24 24" aria-hidden="true">${svgPaths[name]||svgPaths.rosette}</svg>`;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const signed=n=>n>0?`+${n}`:n<0?`−${Math.abs(n)}`:'0';
const fmtTime=ms=>`${Math.floor(ms/60000).toString().padStart(2,'0')}:${Math.floor(ms/1000%60).toString().padStart(2,'0')}`;
const paras=text=>String(text).split('\n\n').map(p=>`<p>${esc(p)}</p>`).join('');
const btn=(action,text,cls='',attrs='')=>`<button type="button" class="btn ${cls}" data-action="${action}" ${attrs}>${text}</button>`;
const avatar=p=>`<span class="avatar" style="--player:${palette[p.seat][0]};--player-ink:${palette[p.seat][1]}">${p.seat+1}</span>`;
const reward=o=>`<span class="reward ${o.type==='dp'?(o.amount<0?'neg':''):'resource'}" ${o.type!=='dp'?`style="--res:var(--${o.type})"`:''}>${icon(iconNames[o.type])}${signed(o.amount)} ${labels[o.type]}</span>`;
const costText=cost=>Object.entries(cost).map(([k,n])=>`${n} ${labels[k]}`).join(' + ');
const costHTML=cost=>Object.entries(cost).map(([k,n])=>`<span class="cost-token" style="--res:var(--${k})">${icon(iconNames[k])}${n} ${labels[k]}</span>`).join('');
const app=document.getElementById('app'), dialog=document.getElementById('dialog');
const STORAGE='iyilik-hamlesi:1:'+DATA.manifest.sourceSHA256.slice(0,12);
let regular=null, lab=null, view='home', storageOK=true, lastTick=Date.now(), lastSaved=0, toastTimer=null, priorFocus=null, modalType=null, importCandidate=null, pendingGame=null, shuffleBusy=false;
let setup={n:4,names:Array.from({length:8},(_,i)=>`Oyuncu ${i+1}`),count:48,every:2};
let libraryQuery='', libraryFilter='all';
const game=()=>lab||regular;
try{const saved=localStorage.getItem(STORAGE);if(saved){const x=JSON.parse(saved);E.validate(x);checkNormal(x);regular=x;}localStorage.setItem(STORAGE+':probe','1');localStorage.removeItem(STORAGE+':probe');}catch(err){storageOK=false; console.warn('Kayıt kullanılamıyor:',err.message);}
function checkNormal(s){if(s.mode!=='normal')throw new Error('Alıştırma alanı kaydı asıl oyun olarak yüklenemez.');}
function save(){if(!regular)return;try{localStorage.setItem(STORAGE,JSON.stringify(regular));storageOK=true;lastSaved=Date.now();}catch(err){storageOK=false;}updateSaveLabel();}
function updateSaveLabel(){document.querySelectorAll('[data-save-status]').forEach(el=>{el.textContent=lab?'Alıştırma oturumu • Asıl kayıt değişmez':storageOK?'Bu tarayıcıya otomatik kaydediliyor':'Otomatik kayıt kullanılamıyor · JSON yedeği alın';});}
function toast(text){clearTimeout(toastTimer);let node=document.getElementById('toast');node.textContent=text;node.classList.remove('hidden');toastTimer=setTimeout(()=>node.classList.add('hidden'),4500);}
function dispatch(action,scroll=false){
 try{
   const next=E.apply(game(),action);if(lab)lab=next;else regular=next;save();render();
   const entry=next.history[next.history.length-1];document.getElementById('announcer').textContent=historyText(entry,next);
   if(scroll)document.getElementById('play-area')?.scrollIntoView({behavior:'smooth',block:'start'});
   return true;
 }catch(err){toast(err.message);return false;}
}
function header(){document.getElementById('topbar-content').innerHTML=`
 <button class="brand" data-action="home" aria-label="İyilik Hamlesi ana sayfa"><img class="brand-logo" src="@@LOGO_DATA_URI@@" alt="İyilik Hamlesi logosu"><span class="brand-copy"><span class="brand-sub">Dijital oyun masası</span></span></button>
 <nav class="nav" aria-label="Ana menü">
 <button class="catalog-nav" data-action="catalog">${icon('grid')}<span>Kart arşivi</span></button>
 <button data-action="rules">${icon('book')}<span>Kurallar</span></button>
 <button class="menu-button" data-action="menu" aria-label="Oyun menüsü">${icon('menu')}<span>Menü</span></button></nav>`;}
function render(){
 header();app.innerHTML=view==='home'?homeHTML():game()?.phase==='finished'?finishedHTML():gameHTML();updateSaveLabel();
 if(view==='game'&&!dialog.open){
  const focusTarget=document.getElementById('stage-heading')||app;focusTarget.setAttribute('tabindex','-1');focusTarget.focus({preventScroll:true});
  const list=document.querySelector('.player-score-list'),active=list?.querySelector('.current');
  if(list&&active&&list.scrollWidth>list.clientWidth){const delta=active.getBoundingClientRect().left-list.getBoundingClientRect().left;list.scrollLeft+=delta-5;}
 }
}
function summaryInfo(){const interval=setup.n*setup.every,desired=Math.floor(setup.count/interval),events=Math.min(12,desired);return{interval,desired,events};}
function homeHTML(){const info=summaryInfo();return`
 ${regular?`<div class="saved-banner"><div><h3>${regular.phase==='finished'?'Son oyun kaydınız hazır':'Masanız sizi bekliyor'}</h3><p>${regular.players.length} oyuncu · ${regular.completed}/${regular.deck.length} senaryo · ${fmtTime(regular.elapsedMs)}</p></div>${btn('resume',`${icon('play')}${regular.phase==='finished'?'Sonuçları görüntüle':'Kaldığım yerden devam et'}`,'small')}</div>`:''}
 <section class="hero">
 <div class="hero-copy"><div class="hero-logo-wrap"><img class="hero-logo" src="@@LOGO_DATA_URI@@" alt="İyilik Hamlesi"></div><span class="pill">${icon('people')}7–13 YAŞ · AYNI MASADA 2–8 OYUNCU</span>
 <h1>Bir masa.<br>Birçok ihtimal.<br><em>Senin hamlen.</em></h1>
 <p class="lead">Günlük hayatın içinden bir kart aç. Kaynaklarını biriktir, fırsatları değerlendir. Bazen yarış, bazen birlikte kazan.</p>
 <div class="hero-facts"><div class="fact"><strong>48</strong><span>senaryo</span></div><div class="fact"><strong>12</strong><span>sürpriz olay</span></div><div class="fact"><strong>4</strong><span>kaynak türü</span></div><div class="fact"><strong>1</strong><span>ortak ekran</span></div></div>
 <div class="hero-deck" aria-hidden="true"><div class="mini-card"><span class="mini-label">ÖĞREN & BİRİKTİR</span>${icon('book')}<span class="mini-title">Yeni bir<br>şey öğren.</span><span class="mini-detail">İlim · Gelecek için bir kaynak</span></div><div class="mini-card"><span class="mini-label">HER TUR YENİ BİR İHTİMAL</span>${icon('rosette')}<span class="mini-title">Kartını<br>keşfet.</span><span class="mini-detail">A · B · C</span></div><div class="mini-card"><span class="mini-label">FIRSATI DEĞERLENDİR</span>${icon('handshake')}<span class="mini-title">Birlikte<br>kazan.</span><span class="mini-detail">Kaynaklarını doğru anda kullan</span></div></div>
 </div>
 <section class="setup" aria-labelledby="setup-heading"><span class="eyebrow">YENİ BİR OYUN</span><h2 id="setup-heading">Masayı hazırlayalım.</h2><p class="small muted">Cihazı sırayla kullanın; açık artırmaya birlikte katılın.</p>
 <div class="field"><label class="setup-label">Kaç kişi oynuyorsunuz?</label><div class="player-count">${Array.from({length:7},(_,i)=>i+2).map(n=>`<button class="count-button ${setup.n===n?'selected':''}" data-action="player-count" data-count="${n}" aria-label="${n} oyuncu" aria-pressed="${setup.n===n}">${n}</button>`).join('')}</div></div>
 <div class="names">${setup.names.slice(0,setup.n).map((name,i)=>`<label class="name-field"><span class="avatar" style="--player:${palette[i][0]};--player-ink:${palette[i][1]}">${i+1}</span><span class="sr-only">${i+1}. oyuncunun adı</span><input id="name-${i}" data-name-index="${i}" maxlength="28" value="${esc(name)}" aria-label="${i+1}. oyuncu adı" autocomplete="off"></label>`).join('')}</div>
 <p class="help-note">Adları masadaki oturma sırasıyla girin. İlk oyuncu kura ile seçilir.</p>
 <div class="two-fields"><div class="field"><label for="count-select" class="setup-label">Oyun uzunluğu</label><select id="count-select" class="select-field">${Array.from({length:Math.floor(48/setup.n)},(_,i)=>(i+1)*setup.n).map(n=>`<option value="${n}" ${setup.count===n?'selected':''}>${n} kart · Kişi başı ${n/setup.n}</option>`).join('')}</select></div>
 <div class="field"><label for="frequency-select" class="setup-label">Sürpriz sıklığı</label><select id="frequency-select" class="select-field">${[1,2,3].map(n=>`<option value="${n}" ${setup.every===n?'selected':''}>${n} tam tur${n===2?' · Önerilen':''}</option>`).join('')}</select></div></div>
 <div id="setup-info">${setupInfoHTML(info)}</div>
 <div id="setup-error" class="error" role="alert"></div>
 ${btn('start',`Oyunu başlat ${icon('arrow')}`,'full')}
 <p class="help-note" style="text-align:center;margin-top:12px">0 DP ve her kaynaktan 3 birimle başlarsınız. Kullanılmayan kaynaklar puan kazandırmaz.</p>
 </section></section>
 <section class="home-bottom"><div><p class="eyebrow" style="margin-bottom:12px">ALTI KATEGORİ, TEK DESTE</p><div class="category-ribbon">${Object.values(DATA.categories).map(c=>`<span>${icon(c.icon)}${esc(c.name)}</span>`).join('')}</div></div>${btn('labs',`${icon('flask')}Alıştırma alanı`,'secondary small')}</section>
 <p class="page-note">Davranış puanları yalnızca kurgusal oyun sonuçlarıdır; gerçek sevap, günah veya kişilik ölçümü değildir. Oyuncu adı yerine takma ad kullanabilirsiniz. Oyun kaydı bu tarayıcıda tutulur; başka bir oyuncunun cihazına gönderilmez.</p>`;}
function setupInfoHTML(info){return`
 <div class="setup-summary"><div><strong>${setup.count/setup.n} tam tur</strong>Herkese eşit senaryo</div><div><strong>${info.interval} senaryoda 1</strong>Sürpriz açılma aralığı</div><div><strong>${info.events} sürpriz</strong>Bu oyun boyunca</div></div>
 <p class="help-note"><strong>Birikim Yarışı:</strong> Herhangi bir kaynak türünde <strong>${E.savingTarget(setup.count,setup.n)} kaynak</strong> biriktiren ilk oyuncu oyun sonunda <strong>+15 DP</strong> kazanır.</p>
 ${setup.count/setup.n===1?'<p class="notice warn">Bu düzende kişi başı 1 senaryo oynandığı için Birikim Yarışı hedefi 7 kaynaktır ve tamamlanamaz.</p>':''}
 ${info.desired>12?'<p class="notice warn" style="margin-bottom:16px">Bu düzende sürpriz destesi senaryolardan önce biter. İlk 12 sürprizden sonra yalnızca senaryolar oynanır; sürpriz kartları tekrar kullanılmaz.</p>':''}
 ${info.events===0?'<p class="notice warn" style="margin-bottom:16px">Bu kadar kısa oyunda sürpriz açılmaz; kaynaklar PAS seçeneklerinde yine kullanılabilir.</p>':''}
 ${setup.count%info.interval!==0?'<p class="help-note" style="margin:-5px 0 15px">Son '+setup.count%info.interval+' senaryo sürpriz aralığını tamamlamaz; bu kartların ardından ek sürpriz açılmaz.</p>':''}`;}
function scoreboardHTML(s){return`<aside class="score-aside" aria-label="Oyuncu puan ve kaynak cetveli"><section class="score-panel"><div class="panel-heading"><h2>Puan cetveli</h2>${icon('trophy')}</div><div class="player-score-list">${s.players.map(p=>`<div class="player-score ${p.id===s.players[s.activeIndex].id&&!s.phase.includes('surprise')&&s.phase!=='auction'?'current':''}" data-player-score="${p.id}"><div class="row">${avatar(p)}<div><span class="name" title="${esc(p.name)}">${esc(p.name)}</span><span class="turns">${p.turns} senaryo tamamladı</span></div><span class="dp-display ${p.dp<0?'negative':''}" data-dp="${p.id}">${p.dp}<small>DP</small></span></div><div class="resource-row">${R.map(k=>`<span class="resource-mini" style="--res:var(--${k})" title="${labels[k]}: ${p.resources[k]}" aria-label="${labels[k]} ${p.resources[k]}">${icon(iconNames[k])}<span>${p.resources[k]}</span></span>`).join('')}</div></div>`).join('')}</div><div class="resources-legend">${R.map(k=>`<span style="color:var(--${k})">${icon(iconNames[k])}${labels[k]}</span>`).join('')}</div></section><div class="aside-actions">${btn('ledger',`${icon('list')}Ayrıntılar`,'secondary small')}${btn('history',`${icon('clock')}Geçmiş`,'secondary small')}</div><p class="save-status" data-save-status></p></aside>`;}
function remainingSurprise(s){const interval=s.config.every*s.players.length,next=(Math.floor(s.completed/interval)+1)*interval;
 if(['surprise-ready','auction','surprise-result'].includes(s.phase))return s.phase==='surprise-result'?'Sürpriz tamamlandı':'Sürpriz zamanı';
 if(s.surpriseIndex>=12||next>s.deck.length)return 'Yeni sürpriz yok';
 return `${next-s.completed} senaryo sonra`;
}
function goalRaceHTML(s){
 const claims=s.goals?.claims||{},streaks=s.goals?.streaks||{};
 const available=DATA.goals.filter(g=>!claims[g.id]),owned=DATA.goals.filter(g=>claims[g.id]);
 function progress(g){
   if(g.id==='risk')return 'En uzun mevcut seri: '+Math.max(0,...s.players.map(p=>streaks[p.id]||0))+' / 5';
   if(g.id==='save')return 'En yüksek kaynak: '+Math.max(0,...s.players.flatMap(p=>R.map(k=>p.resources[k])))+' / '+E.savingTarget(s.config.count,s.players.length);
   return 'En az toplam kaynak: '+Math.min(...s.players.map(p=>R.reduce((a,k)=>a+p.resources[k],0)))+' (hedef: 0)';
 }
 const tiles=available.map(g=>{
  const description=g.id==='save'
    ?'Zaman, Para, İlim veya Sağlık kaynaklarından birinde '+E.savingTarget(s.config.count,s.players.length)+' birime ilk ulaşan ol. Kaynaklar sende kalır.'
    :g.description;
  return `<article class="race-tile"><div class="race-top"><span>${icon(g.id==='risk'?'shuffle':g.id==='save'?'coins':'trophy')}</span><strong>+${g.reward} DP</strong></div><h3>${esc(g.title)}</h3><p>${esc(description)}</p><small>${esc(progress(g))}</small></article>`;
 }).join('');
 const prizes=owned.map(g=>`<span>${esc(g.title)} · ${esc(s.players.find(p=>p.id===claims[g.id].playerId)?.name||'Oyuncu')} · +${claims[g.id].dp} DP (oyun sonu)</span>`).join('');
 return `<section class="goal-race" aria-label="Ortak hedef yarışı"><div class="goal-race-heading"><div><span class="eyebrow">ORTAK HEDEF YARIŞI</span><h2>İlk tamamlayan kartı alır</h2></div><strong>${available.length} / 3 açık</strong></div><p class="goal-race-desc">Kazanılan kart bonusları yalnızca oyun sonu net DP'ye eklenir.</p><div class="goal-cards">${tiles||'<p>Üç hedef kartının tamamı kazanıldı.</p>'}</div>${prizes?`<div class="goal-taken"><strong>Kazanılmış kartlar:</strong> ${prizes}</div>`:''}</section>`;
}
function goalEndHTML(s){
 const prizes=DATA.goals.map(g=>{
  const winner=s.goals?.claims?.[g.id],name=winner?s.players.find(p=>p.id===winner.playerId)?.name:'Kazanan yok';
  return `<p><strong>${esc(g.title)}</strong> · ${esc(name)} · ${winner?'+'+winner.dp+' DP':'0 DP'}${g.id==='save'?' · hedef '+E.savingTarget(s.config.count,s.players.length)+' kaynak':''}</p>`;
 }).join('');
 return `<section class="goal-end"><h2>Ortak hedef bonusları</h2><p>Hedef bonusları sadece oyun sonunda toplam DP'ye eklendi.</p>${prizes}</section>`;
}
function gameHTML(){const s=game();if(!s){view='home';return homeHTML();}
 const finalEvent=s.phase==='surprise-ready'&&Math.floor(s.deck.length/(s.config.every*s.players.length))===s.surpriseIndex+1;
 return `${lab?`<div class="lab-banner"><span><strong>Alıştırma alanı · Deneme oturumu</strong><small>Başlangıç kaynakları yalnızca bu deneme için verilmiştir. Asıl oyununuz değişmez.</small></span>${btn('exit-lab','Asıl oyuna dön','secondary small')}</div>`:''}
 <div class="game-top"><div><span class="eyebrow">TEK CİHAZ · ${s.players.length} OYUNCU</span><h1>Oyun masası</h1><span class="round-pill">${Math.min(Math.floor(s.completed/s.players.length)+1,s.deck.length/s.players.length)} / ${s.deck.length/s.players.length} tam tur</span></div><div class="game-meta"><div class="metric"><strong>${s.completed} / ${s.deck.length}</strong><span>Senaryo tamamlandı</span><div class="progress-track"><span style="width:${s.completed/s.deck.length*100}%"></span></div></div><div class="metric"><strong>${s.surpriseIndex} / 12</strong><span>Sürpriz açıldı</span></div><div class="metric duration-metric"><strong data-timer>${fmtTime(s.elapsedMs)}</strong><span>Aktif oturum</span></div></div></div>
 ${!lab?goalRaceHTML(s):''}
 <div class="table-layout"><section class="play-area" id="play-area" aria-label="Oyun alanı">${stageHTML(s)}<p class="status-line">${icon('gift')} ${remainingSurprise(s)}${finalEvent?' · Bu oyunun son sürprizi':''}</p></section>${scoreboardHTML(s)}</div>
 <p class="page-note">Puanlar ve kaynaklar otomatik işlenir. Şansla gelen senaryo sonucu, oyuncunun gerçek davranışı değildir. Kart metinleri: ${esc(DATA.manifest.sourceFile)}.</p>`;}
function deckHTML(gold=false){return`<div class="deck-object ${gold?'gold-deck':''}" aria-hidden="true"><div class="deck-layer"></div><div class="deck-layer"></div><div class="deck-face">${icon(gold?'gift':'rosette')}<span class="deck-word">${gold?'SÜRPRİZ':'SENARYO'}</span><span class="deck-number">${gold?'?':'A · B · C'}</span></div></div>`;}
function turnBanner(s,step){const p=s.players[s.activeIndex];return`<div class="turn-banner">${avatar(p)}<div><strong>${esc(p.name)} oynuyor</strong><p>${step===1?'Sıradaki kartı aç ve olayı sesli oku.':step===2?(E.scenarioMap.get(s.scenarioId)?.pass?'PAS ile garanti mi, A-B-C ile risk mi?':'Bu kartta PAS yok; A-B-C kartlarından birini seç.'):step===3?'Üç kapalı karttan birini seç.':'Sonuç puan cetveline işlendi.'}</p></div><span class="step">${step} / 4 ADIM</span></div>`;}
function scenarioCard(c,selected=null){const cat=DATA.categories[c.category],pass=c.pass;return`<article class="story-card" style="--accent:${cat.color}" aria-label="${esc(c.id+' '+c.title)}"><header class="card-masthead"><span class="card-emblem">${icon(cat.icon)}</span><div><p class="card-category">${esc(cat.name)}</p><h2 id="stage-heading">${esc(c.title)}</h2></div><span class="card-id">${esc(c.id)}</span></header><div class="card-inner"><div class="scenario-description">${paras(c.description)}</div>${c.options.map(o=>`<div class="option ${selected?(selected===o.letter?`chosen ${o.type==='dp'&&o.amount<0?'negative-outcome':''}`:'not-chosen'):''}"><span class="option-letter">${o.letter}</span><p>${esc(o.text)}</p>${reward(o)}</div>`).join('')}${pass?`<div class="pass-card ${selected==='PAS'?'pass-selected':selected?'pass-muted':''}"><div class="pass-head"><strong>PAS · GARANTİ</strong><span>${costText(pass.cost)} → +${pass.reward} DP</span></div><p>${esc(pass.text)}</p></div>`:''}</div><footer class="card-values"><strong>TEMEL DEĞER</strong>${esc(c.values)}</footer></article>`;}
function surpriseCard(c){return`<article class="story-card surprise-card ${c.special?'special':''}" aria-label="${esc(c.id+' '+c.title)}"><header class="card-masthead"><span class="card-emblem">${icon(c.special?'rosette':'gift')}</span><div><p class="card-category">${c.special?'ÖZEL SÜRPRİZ · İKİ KAYNAK TÜRÜ':'NORMAL SÜRPRİZ'}</p><h2 id="stage-heading">${esc(c.title)}</h2></div><span class="card-id">${esc(c.id)}</span></header><div class="card-inner"><div class="scenario-description">${paras(c.description)}</div><p class="eyebrow">HER OYUNCU İÇİN ASGARİ TEKLİF</p><div class="cost-strip">${costHTML(c.cost)}<span class="event-reward">${icon('star')}<span><strong>+${c.reward} DP</strong><small>Her kazanana tam ödül</small></span></span></div></div><footer class="card-values"><strong>TEMEL DEĞER</strong>${esc(c.values)}</footer></article>`;}
function stageHTML(s){
 if(s.phase==='ready')return`${turnBanner(s,1)}<div class="stage-empty">${deckHTML()}<h2>Sıradaki hikâye seni bekliyor.</h2><p>Kartını aç. Negatif DP riski içeren kartlarda PAS seçebilir, diğer kartlarda A-B-C şansını deneyebilirsin.</p>${btn('draw',`Senaryo kartını aç ${icon('arrow')}`)}</div>`;
 if(['scenario','chance','scenario-result'].includes(s.phase)){
 const c=E.scenarioMap.get(s.scenarioId), step=s.phase==='scenario'?2:s.phase==='chance'?3:4;
 const chosen=s.chosen?.letter, p=s.players[s.activeIndex];
 let controls='';
 if(s.phase==='scenario'&&!c.pass){
 controls=`<section class="chance-panel"><h3>A-B-C şans kartlarını seç</h3><p>Bu senaryoda negatif DP sonucu olmadığı için PAS seçeneği yok. Diğer oyuncu şans kartlarını karıştırsın.</p><div style="margin-top:17px">${btn('shuffle',`${icon('shuffle')}Şans kartlarını karıştır`)}</div></section>`;
}
else if(s.phase==='scenario'){
 const canPass=Object.entries(c.pass.cost).every(([k,n])=>p.resources[k]>=n);
 controls=`<section class="pass-choice-panel"><h3>Şans mı, garanti mi?</h3><p>PAS seçersen ${costText(c.pass.cost)} harcayıp kesin +${c.pass.reward} DP kazanırsın. Sürpriz Olaylar için kaynağını saklamak da mümkün.</p>${btn('pass','PAS kullan · '+costText(c.pass.cost)+' → +'+c.pass.reward+' DP','pass-button',canPass?'':'disabled aria-disabled="true"')}${canPass?'':'<p class="help-note">PAS için yeterli kaynağın yok.</p>'}</section><section class="chance-panel"><h3>A-B-C şansını dene</h3><p>Diğer oyuncu karıştırsın. Sonrasında PAS kullanamazsın.</p><div style="margin-top:17px">${btn('shuffle',`${icon('shuffle')}Şans kartlarını karıştır`)}</div></section>`;
}
else if(s.phase==='scenario-result'&&chosen==='PAS'){
 const recorded=s.history[s.history.length-1];
 const previousPass=c.pass || {reward:recorded?.dp??1,cost:recorded?.cost??{}};
 controls=`<div class="result-box" role="status">${icon('check','large')}<div class="result-copy"><h3>${esc(p.name)}: +${previousPass.reward} DP · PAS</h3><p>${costText(previousPass.cost)} harcandı. Güncel DP: ${p.dp}. Şans kartı çekilmedi.${!c.pass?' Bu hamle önceki sürümde tamamlanmıştı.':''}</p></div></div><div class="result-action">${btn('continue',`${s.completed%(s.config.every*s.players.length)===0&&s.surpriseIndex<12?'Sürpriz olayına geç':s.completed===s.deck.length?'Sonuçları gör':'Sıradaki oyuncuya geç'} ${icon('arrow')}`)}</div>`;
}
 else {controls=`<section class="chance-panel ${shuffleBusy?'shuffling':''}"><h3>${chosen?'Şans kartları açıldı.':'Hangi kart senin?'}</h3><p>${chosen?'Yalnızca seçtiğin kartın sonucu uygulandı.':'Harfler kapalı. Bir karta dokun; sonuç cetvele otomatik işlensin.'}</p><div class="chance-hand">${[0,1,2].map(i=>`<button class="chance-card ${chosen?'open':''} ${chosen&&s.chosen.index===i?'selected':''}" data-action="choose" data-index="${i}" ${chosen||shuffleBusy?'disabled':''} aria-label="${chosen?`${s.chanceOrder[i]} kartı${s.chosen.index===i?', seçilen sonuç':''}`:`${['Soldaki','Ortadaki','Sağdaki'][i]} kapalı kart`}">${chosen?esc(s.chanceOrder[i]):icon('rosette')}</button>`).join('')}</div></section>`;
 if(chosen){const o=c.options.find(o=>o.letter===chosen);controls+=`<div class="result-box ${o.type==='dp'&&o.amount<0?'negative':''}" role="status">${icon(o.type==='dp'?(o.amount<0?'info':'check'):iconNames[o.type],'large')}<div class="result-copy"><h3>${esc(p.name)}: ${signed(o.amount)} ${labels[o.type]}</h3><p>${chosen} sonucu uygulandı. ${o.type==='dp'?`Güncel puan: ${p.dp} DP.`:`Güncel ${labels[o.type]}: ${p.resources[o.type]} birim. Davranış puanı değişmedi.`}</p></div></div><div class="result-action">${btn('continue',`${s.completed%(s.config.every*s.players.length)===0&&s.surpriseIndex<12?'Sürpriz olayına geç':s.completed===s.deck.length?'Sonuçları gör':'Sıradaki oyuncuya geç'} ${icon('arrow')}`)}</div>`;}
 }
 return turnBanner(s,step)+scenarioCard(c,chosen)+controls;
 }
 if(s.phase==='surprise-ready')return`<div class="stage-empty"><span class="event-tag">${icon('people')}BÜTÜN OYUNCULAR KATILABİLİR</span><div style="margin-top:23px">${deckHTML(true)}</div><h2>Sürpriz zamanı!</h2><p>Herkes ${s.config.every} senaryo daha tamamladı. Kaynaklarını kullanacak mısın, yoksa sonraki fırsatı mı bekleyeceksin?</p>${btn('open-surprise',`Sürpriz kartını aç ${icon('gift')}`,'gold')}</div>`;
 if(s.phase==='auction')return surpriseCard(E.event(s))+auctionHTML(s);
 if(s.phase==='surprise-result'){const c=E.event(s),r=s.eventResult;return surpriseCard(c)+`<section class="auction-section"><div class="row"><span class="history-dot">${icon(r.burned?'flame':r.awards.length===2?'handshake':'check')}</span><h3>${r.burned?'Sürpriz kartı yandı':r.awards.length===2?'İttifak tamamlandı':'Fırsat değerlendirildi'}</h3></div><p class="auction-caption">${r.burned?esc(r.reason)+' Kimsenin puanı veya kaynağı değişmedi.':'Her kazanan kendi teklifini ödedi. Kaybeden teklifler kaynak harcamadı.'}</p>${r.awards.map(x=>{const p=E.player(s,x.playerId);return`<div class="auction-row">${avatar(p)}<div class="row-copy"><strong>${esc(p.name)}</strong><p>${costText(x.cost)} harcadı.</p></div>${reward({type:'dp',amount:x.dp})}</div>`;}).join('')}<div class="result-action">${btn('continue',`${s.completed===s.deck.length?'Oyun sonuçlarını gör':'Senaryolara devam et'} ${icon('arrow')}`)}</div></section>`;}
 return '<div class="notice danger">Bilinmeyen oyun aşaması. Menüden kaydınızı dışa aktarabilirsiniz.</div>';
}
function auctionHTML(s){const a=s.auction,c=E.event(s),tops=E.top(s),highest=E.high(s),eligible=E.eligible(s);
 const header=(title,caption)=>`<div class="row between"><h3>${title}</h3><span class="highest">En yüksek: ${highest||'—'}${highest?' birim':''}</span></div><p class="auction-caption">${caption}</p>`;
 let html='';
 if(a.stage==='open'){
 html=header('Açık artırma başladı.','Teklifler bireysel ve açıktır. En yüksek teklifi eşitleyebilir veya geçebilirsiniz. Ödül değişmez; yalnızca kazananlar kaynak harcar.');
 html+=s.players.map(p=>{const offer=a.bids[p.id],enough=eligible.includes(p.id),max=Object.keys(c.cost).reduce((n,k)=>n+p.resources[k],0),canBid=enough&&(!offer||max>E.total(offer));return`<div class="auction-row ${tops.includes(p.id)?'leading':''} ${!enough?'ineligible':''}">${avatar(p)}<div class="row-copy"><strong>${esc(p.name)}${a.withdrawn.includes(p.id)?' · Çekildi':''}</strong><p>Elinde: ${Object.keys(c.cost).map(k=>p.resources[k]+' '+labels[k]).join(' · ')}</p>${offer?`<p>Teklif: ${costText(offer)}</p>`:''}</div><div class="auction-amount">${offer?E.total(offer):'—'}<small>${offer?'birim':'teklif yok'}</small></div>${btn('offer',offer?'Artır':'Teklif ver','small '+(tops.includes(p.id)?'':'secondary'),`data-id="${p.id}" ${canBid?'':'disabled'}`)}</div>`;}).join('');
 html+=`<div class="auction-footer"><p>${c.special?'Her teklif, istenen iki kaynağın da asgari miktarını karşılamalıdır. Toplam birimler karşılaştırılır.':'Kaynaklarını saklayabilirsin. Teklif vermemek puan kaybettirmez.'}</p>${btn('close-request',`${icon('check')}Artırmayı bitir`,'secondary')}</div>`;
 }else if(a.stage==='closing'){
 html=header('Son teklifler kontrol ediliyor.','Yeni teklif veya eşitleme yapmak isteyen varsa artırmaya dönün. Kapanış için katılabilecek herkes kendi satırından onay versin.');
 html+=s.players.map(p=>{const needed=eligible.includes(p.id),done=a.closeAck.includes(p.id);return`<div class="auction-row">${avatar(p)}<div class="row-copy"><strong>${esc(p.name)}</strong><p>${!needed?(a.withdrawn.includes(p.id)?'Bu olaydan çekildi.':'Asgari kaynakları yok.'):(a.bids[p.id]?'Teklif: '+costText(a.bids[p.id]):'Henüz teklif vermedi.')}</p></div>${needed?btn('close-ack',done?`${icon('check')}Onaylandı`:'Yeni teklifim yok','small '+(done?'soft':'secondary'),`data-id="${p.id}" ${done?'disabled':''}`):'<span class="small muted">Onay gerekmiyor</span>'}</div>`;}).join('');
 html+=`<div class="result-action">${btn('reopen',`${icon('back')}Tekliflere dön`,'secondary')}</div>`;
 }else if(a.stage==='tie-two'){
 html=header('İkinize de kazandıran bir karar.','En yüksek toplam teklifte iki oyuncu eşit. Her biri kendi teklifinin tamamını öder; ikisi de karttaki tam ödülü kazanır. İttifak için iki onay gerekir.');
 html+=tops.map(id=>{const p=E.player(s,id),v=a.consent[id];return`<div class="consent-card"><div class="row">${avatar(p)}<div><strong>${esc(p.name)}</strong><p class="small muted">${costText(a.bids[id])} öder → +${c.reward} DP kazanır.</p></div></div>${v===undefined?`<div class="consent-buttons">${btn('consent-yes',`${icon('handshake')}İttifakı kabul ediyorum`,'small',`data-id="${id}"`)}${btn('consent-no','Kabul etmiyorum','secondary small',`data-id="${id}"`)}</div>`:`<p class="small" style="margin-top:12px;color:${v?'var(--green)':'var(--red)'}">${icon(v?'check':'x')} ${v?'İttifakı kabul etti.':'İttifakı kabul etmedi.'}</p>`}</div>`;}).join('');
 html+=`<p class="help-note">Ret durumunda eşitlik teklif artırılarak bozulabilir. Kimse artırmazsa kart yanar.</p>${!Object.keys(a.consent).length?`<div class="result-action">${btn('reopen','Teklif artırmaya dön','secondary small')}</div>`:''}`;
 }else if(a.stage==='rejected'){
 html=header('İttifak kurulmadı.','Oyunculardan biri teklifi artırarak tek başına kazanabilir. Kimse artırmazsa sürpriz kartı yanar; kaynaklar kimsenin elinden alınmaz.');
 html+=`<div class="notice warn">${tops.map(id=>esc(E.player(s,id).name)).join(' ve ')} eşit en yüksek teklifte: ${highest} birim.</div><div class="result-action wrap">${btn('reopen','Teklif artırmaya dön','secondary')}${btn('burn-confirm','Kimse artırmıyor · Kartı yak','danger')}</div>`;
 }else if(a.stage==='tie-many'){
 html=header(`${tops.length} oyuncu eşit teklifte.`,'Teklif artırılabilir veya en yüksek teklif sahipleri gönüllü çekilebilir. Bir kişi kalırsa o kazanır; iki kişi kalırsa ittifak sorulur. Anlaşma olmazsa kart yanar.');
 html+=`<p class="setup-label">Gönüllü çekilmek isteyenler kendi adını işaretlesin:</p><div id="withdraw-list">${tops.map(id=>{const p=E.player(s,id);return`<label class="check-row"><input type="checkbox" name="withdraw" value="${id}">${avatar(p)}<span><strong>${esc(p.name)}</strong><br><span class="small muted">${costText(a.bids[id])} · Bu fırsattan gönüllü çekiliyorum.</span></span></label>`;}).join('')}</div><p class="help-note">Kimsenin adına izin almadan çekilme seçmeyin. En az bir en yüksek teklif sahibi kalmalıdır.</p><div class="result-action wrap">${btn('withdraw',`${icon('check')}Çekilmeleri uygula`)}${btn('reopen','Tekliflere dön','secondary')}${btn('burn-confirm','Uzlaşma yok · Kartı yak','danger')}</div>`;
 }
 return`<section class="auction-section" aria-label="Açık artırma">${html}</section>`;
}
function ledgerTable(s,detail=false){const ranked=E.ranking(s);return`<div class="table-scroll"><table class="data-table"><thead><tr><th>Sıra / Oyuncu</th><th class="num">Senaryo +</th><th class="num">Senaryo −</th><th class="num">Sürpriz +</th><th class="num">Hedef +</th><th class="num">Net DP</th>${detail?R.map(k=>`<th class="num">${labels[k]}</th>`).join(''):''}</tr></thead><tbody>${ranked.map(p=>`<tr class="${p.winner?'winner-row':''}"><td class="name-cell">${p.winner?`<span class="leader-badge">${icon('trophy')}</span>`:`${p.rank}. `}${esc(p.name)}</td><td class="num">${signed(p.positive)}</td><td class="num">${signed(p.negative)}</td><td class="num">${signed(p.surpriseDP)}</td><td class="num">${signed(s.phase==='finished'?(p.goalDP||0):0)}</td><td class="num"><strong>${p.dp}</strong></td>${detail?R.map(k=>`<td class="num">${p.resources[k]}</td>`).join(''):''}</tr>`).join('')}</tbody></table></div>`;}
function finishedHTML(){const s=game(),ranked=E.ranking(s),winners=ranked.filter(p=>p.winner),burned=s.history.filter(x=>x.type==='burn').length,awarded=s.history.filter(x=>x.type==='award').length;return`
 ${lab?`<div class="lab-banner"><span>Bu bir alıştırma oturumunun sonucudur.</span>${btn('exit-lab','Asıl oyuna dön','secondary small')}</div>`:''}
 <section class="end-hero"><div class="end-medal">${icon('trophy')}</div><span class="eyebrow">OYUN TAMAMLANDI</span><h1>${winners.map(p=>esc(p.name)).join(' & ')}</h1><p>${winners.length>1?'Liderliği ve galibiyeti paylaşıyor.':'Oyunun lideri.'} <strong>${winners[0].dp} net davranış puanı.</strong></p></section>
 <section class="stats-grid" aria-label="Oyun özeti"><div class="stat-box"><strong>${s.completed}</strong><span>Oynanan senaryo</span></div><div class="stat-box"><strong>${awarded}</strong><span>Tamamlanan sürpriz</span></div><div class="stat-box"><strong>${burned}</strong><span>Yanan sürpriz</span></div><div class="stat-box"><strong>${fmtTime(s.elapsedMs)}</strong><span>Aktif oturum süresi</span></div></section>
 ${ledgerTable(s,true)}
 ${!lab?goalEndHTML(s):''}
 <p class="help-note" style="margin-top:13px">Son dört sütun elde kalan kaynaklardır. Bu kaynaklar DP'ye çevrilmedi ve eşitliği bozmak için kullanılmadı. Her oyuncu ${s.config.count/s.players.length} senaryo oynadı.</p>
 <div class="end-actions">${btn('new-game',`${icon('reset')}Yeni oyun`)}${btn('report',`${icon('download')}Oyun raporunu indir`,'secondary')}${btn('history',`${icon('list')}Oyun geçmişi`,'secondary')}${btn('print',`${icon('print')}Cetveli yazdır`,'secondary')}</div>
 <p class="page-note">Bu sıralama yalnızca oyun puanlarını gösterir. Oyuncuların gerçek davranışlarını, kişiliklerini veya dinî sorumluluklarını ölçmez.</p>`;}
function openModal(title,body,foot='',type='general'){
 const alreadyOpen=dialog.open;
 if(!alreadyOpen)priorFocus=document.activeElement;
 modalType=type;
 dialog.innerHTML=`<div class="modal-shell"><header class="modal-head"><h2 id="modal-title">${esc(title)}</h2><button class="modal-close" data-action="close-modal" aria-label="Pencereyi kapat">${icon('x')}</button></header><div class="modal-body">${body}</div>${foot?`<footer class="modal-foot">${foot}</footer>`:''}</div>`;
 dialog.setAttribute('aria-labelledby','modal-title');
 if(!alreadyOpen)dialog.showModal();
 setTimeout(()=>dialog.querySelector('input:not([type=checkbox]),select,button')?.focus({preventScroll:true}),30);
}
function closeModal(){dialog.close();modalType=null;const target=priorFocus?.isConnected?priorFocus:app;target?.focus?.({preventScroll:true});}
function showRules(){
 const extras=`<details class="rule-section"><summary>Tek cihazda oynarken</summary><div class="rule-content">
 <p>Oyuncular aynı ekrandan sırayla oynar. Şans kartlarını masadaki başka bir oyuncu karıştırabilir.</p>
 <p>Çevrim içi süre sınırları yalnızca internet üzerinden oynanan odalarda geçerlidir.</p>
 </div></details>`;
 const source=DATA.rules.map(sec=>`<details class="rule-section"><summary>${esc(sec.title)}</summary><div class="rule-content">${sec.blocks.map(b=>{
  if(b.type==='table')return`<div class="table-scroll"><table class="data-table">${b.rows.map((r,i)=>`<tr>${r.map(v=>`<${i===0?'th':'td'}>${esc(v)}</${i===0?'th':'td'}>`).join('')}</tr>`).join('')}</table></div>`;
  if(b.type==='h3'||b.type==='h4')return`<${b.type}>${esc(b.text)}</${b.type}>`;
  return`<p class="${b.type==='bullet'?'bullet':''}">${esc(b.text)}</p>`;
 }).join('')}</div></details>`).join('');
 openModal('İyilik Hamlesi — Kurallar',extras+source,'','rules');
}
function showOffer(id){const s=game(),p=E.player(s,id),c=E.event(s),old=s.auction.bids[id],highest=E.high(s),offer={...c.cost};
 if(old)Object.assign(offer,old);
 let goal=Math.max(old?E.total(old)+1:E.total(offer),highest);
 for(const k of Object.keys(offer)){const inc=Math.max(0,Math.min(p.resources[k]-offer[k],goal-E.total(offer)));offer[k]+=inc;}
 const body=`<div class="bid-info">${avatar(p)}<div><h3>${esc(p.name)} teklif veriyor</h3><p class="small muted">${esc(c.title)} · Ödül her kazanana +${c.reward} DP</p></div></div><form id="bid-form" data-player="${id}">
 ${Object.entries(c.cost).map(([k,min])=>`<div class="bid-input-row"><div><label for="bid-${k}" class="label" style="--res:var(--${k})">${icon(iconNames[k])}${labels[k]}</label><small>Asgari ${min} · Elinde ${p.resources[k]}${old?' · Önceki '+old[k]:''}</small></div><div class="stepper"><button type="button" data-action="bid-step" data-key="${k}" data-dir="-1" aria-label="${labels[k]} teklifini azalt">−</button><input id="bid-${k}" name="${k}" type="number" inputmode="numeric" min="${min}" max="${p.resources[k]}" step="1" value="${offer[k]}" required aria-label="${labels[k]} teklif miktarı"><button type="button" data-action="bid-step" data-key="${k}" data-dir="1" aria-label="${labels[k]} teklifini artır">+</button></div></div>`).join('')}
 <div class="bid-total"><span>TOPLAM TEKLİF<br>En yüksek mevcut teklif: ${highest||'yok'}${highest?' birim':''}</span><strong id="bid-total-value">${E.total(offer)} birim</strong></div><p class="bid-feedback" id="bid-feedback"></p><p id="bid-error" class="error" role="alert"></p><button type="submit" class="btn full" id="bid-submit">${icon('check')}Teklifimi ilan et</button><p class="help-note" style="text-align:center;margin-top:12px">Kaynaklar şimdi değil, yalnızca kazanırsan harcanır.</p></form>`;
 openModal('Kaynak teklifin',body,'','offer');updateBid();}
function readOffer(){const form=document.getElementById('bid-form');return Object.fromEntries([...form.querySelectorAll('input[name]')].map(i=>[i.name,i.value===''?NaN:Number(i.value)]));}
function updateBid(){const form=document.getElementById('bid-form');if(!form)return;
 const s=game(),p=E.player(s,form.dataset.player),c=E.event(s),offer=readOffer(),n=E.total(offer),old=s.auction.bids[p.id],high=E.high(s);
 let message='',valid=Object.entries(c.cost).every(([k,min])=>Number.isSafeInteger(offer[k])&&offer[k]>=min&&offer[k]<=p.resources[k]);
 if(!valid)message='Her kaynak, asgari miktarla elindeki birikim arasında bir tam sayı olmalıdır.';
 else if(old&&n<=E.total(old)){valid=false;message='Yeni toplam teklifin, kendi önceki teklifinden daha yüksek olmalıdır.';}
 else if(n<high)message='Bu teklif mevcut lider tekliften düşük. Şu anda en yüksek teklif sahibi olmayacaksın.';
 else if(n===high)message='Bu toplam, lider teklifle eşit. Açık artırma sonunda iki kişi eşit kalırsa ittifak sorulacak.';
 else message='Şu anda en yüksek toplam teklifi vereceksin. Diğer oyuncular eşitleyebilir veya artırabilir.';
 document.getElementById('bid-total-value').textContent=Number.isFinite(n)?`${n} birim`:'—';
 const f=document.getElementById('bid-feedback');f.textContent=message;f.style.color=valid?'var(--muted)':'var(--red)';document.getElementById('bid-submit').disabled=!valid;
}
function historyText(h,s){if(!h)return'';const name=id=>s.players.find(p=>p.id===id)?.name||'Oyuncu',card=id=>E.scenarioMap.get(id)||E.surpriseMap.get(id);switch(h.type){
 case'start':return`Oyun başladı. İlk oyuncu: ${name(h.playerId)}. ${h.count} senaryo; her ${h.interval} senaryoda bir sürpriz.`;
 case'draw':return`${name(h.playerId)}: ${card(h.cardId)?.title||h.cardId} kartını açtı.`;
 case'outcome':return`${name(h.playerId)} · ${card(h.cardId)?.title||h.cardId} · ${h.letter} sonucu: ${signed(h.reward.amount)} ${labels[h.reward.type]}.`;
 case'pass':return`${name(h.playerId)} PAS kullandı: ${costText(h.cost)} harcadı, +${h.dp} DP kazandı.`;
 case'goal':return`${name(h.playerId)} ${DATA.goals.find(g=>g.id===h.goalId)?.title||'ortak hedef'} kartını ilk tamamlayan olarak aldı${h.goalId==='save'&&h.threshold?' (hedef: '+h.threshold+' kaynak)':''}; +${h.dp} DP oyun sonunda eklenecek.`;
 case'goal-score':return`Oyun sonunda ortak hedef DP'leri eklendi: ${h.awards.length?h.awards.map(x=>name(x.playerId)+' +'+x.dp+' DP').join(', '):'Kazanan yok'}.`;
 case'surprise':return`${h.number}. sürpriz: ${card(h.cardId)?.title||h.cardId}.`;
 case'bid':return`${name(h.playerId)} ${costText(h.offer)} teklif etti. Toplam ${h.total} birim.`;
 case'tie':return`${h.players.map(name).join(', ')} en yüksek toplam teklifte eşit: ${h.amount} birim.`;
 case'consent':return`${name(h.playerId)} ittifakı ${h.yes?'kabul etti':'reddetti'}.`;
 case'withdraw':return`${h.players.map(name).join(', ')} gönüllü olarak bu açık artırmadan çekildi.`;
 case'reopen':return'Teklif artırmaya geri dönüldü.';
 case'award':return`${card(h.cardId)?.title||h.cardId}: ${h.awards.map(x=>`${name(x.playerId)} ${costText(x.cost)} harcadı, +${x.dp} DP kazandı`).join('; ')}.`;
 case'burn':return`${card(h.cardId)?.title||h.cardId} yandı. ${h.reason}`;
 case'finish':return`Oyun bitti. ${h.winners.map(name).join(' ve ')} ${h.dp} DP ile ${h.winners.length>1?'liderliği paylaştı':'kazandı'}.`;
 case'lab':return h.description;
 default:return'Oyun işlemi.';
}}
function showHistory(){const s=game();if(!s)return toast('Önce bir oyun başlatın.');
 openModal('Oyun geçmişi',`<p class="rules-intro">En yeni işlem en üstte. Puan değişimleri, kaynak teklifleri, ittifaklar ve yanan kartlar kayıtlıdır.</p>${s.history.slice().reverse().map(h=>`<div class="history-item"><span class="history-dot">${icon(h.type==='bid'?'coins':h.type==='award'?'star':h.type==='burn'?'flame':h.type==='goal'?'trophy':h.type==='outcome'||h.type==='pass'?'layers':h.type==='finish'?'trophy':'clock')}</span><div><p>${esc(historyText(h,s))}</p>${h.cardId?`<small>${esc(h.cardId)}</small>`:''}</div><span class="history-seq">#${h.seq}</span></div>`).join('')}`,'','history');}
function showLedger(){const s=game();if(!s)return toast('Önce bir oyun başlatın.');openModal('Puan ve kaynak cetveli',`${ledgerTable(s,true)}<p class="help-note" style="margin:14px 0 20px">Net DP = senaryo ve Sürpriz Olay puanları + oyun sonunda eklenen ortak hedef bonusları. Kaynaklar doğrudan puana dahil değildir.</p><h3>Kaynak hareketleri</h3><p class="help-note">Kazanılan miktarlara başlangıçta verilen 3 kaynak dahildir.</p>${s.players.map(p=>`<div style="margin-top:19px"><p class="row" style="margin-bottom:8px">${avatar(p)}<strong>${esc(p.name)}</strong></p><div class="table-scroll"><table class="data-table"><thead><tr><th>Kaynak</th><th class="num">Kazanılan</th><th class="num">Harcanan</th><th class="num">Kalan</th></tr></thead><tbody>${R.map(k=>`<tr><td>${labels[k]}</td><td class="num">${p.earned[k]}</td><td class="num">${p.spent[k]}</td><td class="num">${p.resources[k]}</td></tr>`).join('')}</tbody></table></div></div>`).join('')}`,'','ledger');}
function showCatalog(){openModal('Kart arşivi',`<div class="catalog-controls"><label class="search-field">${icon('search')}<span class="sr-only">Kartlarda ara</span><input type="search" id="catalog-search" placeholder="Kart adı, olay veya değer ara…" value="${esc(libraryQuery)}"></label><select class="select-field" id="catalog-filter" aria-label="Kart kategorisi"><option value="all">Bütün kartlar · 60</option>${Object.entries(DATA.categories).map(([k,c])=>`<option value="${k}">${esc(c.name)}</option>`).join('')}<option value="normal">Normal sürprizler · 8</option><option value="special">Özel sürprizler · 4</option></select></div><p class="help-note" style="margin:0 0 14px">Arşiv bütün kartları gösterir; oynanan oyunun kapalı deste sırasını göstermez.</p><div id="catalog-results"></div>`,'','catalog');document.getElementById('catalog-filter').value=libraryFilter;updateCatalog();}
function fold(s){return s.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');}
function updateCatalog(){const q=fold(libraryQuery),cards=[...DATA.scenarios,...DATA.surprises].filter(c=>(libraryFilter==='all'||c.category===libraryFilter||libraryFilter==='special'&&c.special||libraryFilter==='normal'&&c.cost&&!c.special)&&fold(c.id+' '+c.title+' '+c.description+' '+c.values).includes(q));const result=document.getElementById('catalog-results');if(!result)return;result.innerHTML=`<p class="catalog-count">${cards.length} kart</p><div class="catalog-grid">${cards.map(c=>{const cat=c.category?DATA.categories[c.category]:{color:'#986e28',icon:c.special?'rosette':'gift',name:c.special?'Özel Sürpriz':'Normal Sürpriz'};return`<button class="catalog-tile" data-action="view-card" data-id="${esc(c.id)}" style="--accent:${cat.color}"><div class="tile-top">${icon(cat.icon)}<span>${esc(c.id)}</span></div><div class="tile-bottom"><h3>${esc(c.title)}</h3><p>${esc(cat.name)}</p><div class="tile-outcomes">${c.options?c.options.map(reward).join(''):reward({type:'dp',amount:c.reward})}</div></div></button>`;}).join('')}</div>${!cards.length?'<p class="empty-list">Bu aramaya uygun kart bulunamadı.</p>':''}`;}
function viewCard(id){const c=E.scenarioMap.get(id)||E.surpriseMap.get(id);if(!c)return;openModal(c.id+' · Kart detayı',`${btn('catalog',`${icon('back')}Arşive dön`,'secondary small list-back')}${c.options?scenarioCard(c):surpriseCard(c)}`,'','card');}
function showMenu(){const s=game();openModal('Masa menüsü',`<div class="menu-grid">
 <button class="menu-item" data-action="catalog">${icon('grid')}<span><strong>Kart arşivi</strong><small>48 senaryo ve 12 sürpriz</small></span></button><button class="menu-item" data-action="rules">${icon('book')}<span><strong>Kural kitapçığı</strong><small>17 bölüm ve 38 soru-cevap</small></span></button>
 ${s?`<button class="menu-item" data-action="ledger">${icon('list')}<span><strong>Puan cetveli</strong><small>Kazanılan ve harcanan kaynaklar</small></span></button><button class="menu-item" data-action="history">${icon('clock')}<span><strong>Oyun geçmişi</strong><small>Tüm işlemleri incele</small></span></button><button class="menu-item" data-action="backup">${icon('download')}<span><strong>Kayıt yedeğini indir</strong><small>Kaldığın yerden sürdürmek için JSON</small></span></button><button class="menu-item" data-action="report">${icon('list')}<span><strong>Oyun raporunu indir</strong><small>Test değerlendirmesi için JSON</small></span></button>`:''}
 <button class="menu-item" data-action="import">${icon('upload')}<span><strong>Kayıt yükle</strong><small>Bu sürüme ait bir JSON yedeği</small></span></button><button class="menu-item" data-action="labs">${icon('flask')}<span><strong>Alıştırma alanı</strong><small>İttifak ve açık artırma denemeleri</small></span></button>
 ${document.fullscreenEnabled?`<button class="menu-item" data-action="fullscreen">${icon('expand')}<span><strong>Tam ekran</strong><small>Masada daha geniş oyun alanı</small></span></button>`:''}
 <button class="menu-item" data-action="new-game">${icon('reset')}<span><strong>Yeni oyun hazırlığı</strong><small>Mevcut oyun yeni oyun başlayana dek saklanır</small></span></button></div>
 <label class="check-row" style="margin-top:20px"><input type="checkbox" id="reduce-motion" ${document.body.classList.contains('reduce-motion')?'checked':''}><span>Kart animasyonlarını azalt</span></label>
 <p class="notice ${storageOK?'':'warn'}">${storageOK?'Oyun aynı tarayıcıya otomatik kaydedilir. Tarayıcı verileri silinirse kayıt kaybolabilir; önemli denemelerde JSON yedeği alın.':'Bu tarayıcıda otomatik kayıt kullanılamıyor. Sekmeyi kapatmadan önce JSON yedeği alın.'}</p><p class="source-note">${esc(DATA.manifest.sourceFile)} · İçerik kimliği: ${DATA.manifest.sourceSHA256.slice(0,12)} · Web sürümü ${DATA.manifest.appVersion}. Bu uygulama oyun verilerinizi bir sunucuya göndermez.</p>`,'','menu');}
function showLabs(){openModal('Alıştırma alanı',`<p class="notice warn">Bu alan gerçek oyundan ayrıdır. Denemeler için başlangıç kaynakları verilir. Asıl oyunun puanları ve otomatik kaydı değişmez.</p><div class="lab-list">${[
 ['single','Tek kazanan ve fazla teklif','2 Para isteyen kart; iki oyuncuda beşer kaynak. Biri daha yüksek teklif verebilir.','coins'],
 ['pair','İkili eşitlik ve ittifak','Eşit teklif verin. Ayrı ayrı kabul edin veya reddedip artırmayı / kartın yanmasını deneyin.','handshake'],
 ['many','Üç veya dört kişilik eşitlik','Dört oyuncuda üçer kaynak. Gönüllü çekilme veya uzlaşma olmadan yanma.','people'],
 ['special','Karma kaynaklı özel sürpriz','2 İlim + 1 Para gerekir. Farklı bileşimlerde eşit toplam teklifi deneyin.','rosette'],
 ['empty','Kaynaklar yetmiyor','Herkes sıfır kaynakla; sürpriz hiç harcama olmadan yanar.','flame']
 ].map(([id,title,description,ico])=>`<button class="lab-case" data-action="start-lab" data-kind="${id}">${icon(ico)}<span><strong>${title}</strong><small>${description}</small></span></button>`).join('')}</div>${lab?`<div style="margin-top:18px">${btn('exit-lab','Asıl oyuna dön','secondary full')}</div>`:''}`,'','labs');}
function downloadJSON(obj,name){const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function backup(){const s=game();if(!s)return toast('Yedeklenecek oyun yok.');if(s.mode==='lab')return toast('Deneme oturumu asıl oyun kaydı olarak dışa aktarılmaz.');save();downloadJSON({format:'iyilik-hamlesi-save',version:1,exportedAt:new Date().toISOString(),state:s},'iyilik-hamlesi-kayit.json');toast('Oyun yedeği hazırlandı.');}
function report(){const s=game();if(!s)return toast('Raporlanacak oyun yok.');downloadJSON({format:'iyilik-hamlesi-report',source:DATA.manifest,exportedAt:new Date().toISOString(),mode:s.mode,finished:s.phase==='finished',settings:s.config,savingGoalThreshold:E.savingTarget(s.config.count,s.players.length),players:E.ranking(s),goals:s.goals||null,goalCards:DATA.goals.map(g=>g.id==='save'?{...g,threshold:E.savingTarget(s.config.count,s.players.length)}:g),completedScenarios:s.completed,openedSurprises:s.surpriseIndex,elapsedMs:s.elapsedMs,history:s.history.map(x=>({...x,description:historyText(x,s)}))},'iyilik-hamlesi-rapor.json');toast('Puan cetveli ve işlem geçmişi rapora eklendi.');}
function captureSetup(){document.querySelectorAll('[data-name-index]').forEach(el=>setup.names[Number(el.dataset.nameIndex)]=el.value);const c=document.getElementById('count-select'),f=document.getElementById('frequency-select');if(c)setup.count=Number(c.value);if(f)setup.every=Number(f.value);}
function startGame(){captureSetup();try{const candidate=E.newGame({names:setup.names.slice(0,setup.n),count:setup.count,every:setup.every});if(regular&&regular.phase!=='finished'){openModal('Yeni masa açılsın mı?',`<p>Devam eden oyun kaydının yerine yeni oyun kaydedilecek. Mevcut oyunu korumak için önce JSON yedeği alabilirsiniz.</p>`,btn('backup','Önce yedek indir','secondary')+btn('confirm-start','Yeni oyunu başlat'),'confirm-start');pendingGame=candidate;}else activateGame(candidate);}catch(err){const el=document.getElementById('setup-error');if(el)el.textContent=err.message;else toast(err.message);}}
function activateGame(s){regular=s;lab=null;view='game';if(dialog.open)closeModal();lastTick=Date.now();save();render();window.scrollTo({top:0,behavior:'smooth'});}
function goHome(){if(dialog.open)closeModal();save();lab=null;view='home';render();window.scrollTo({top:0,behavior:'smooth'});}
// UI delegates controls rather than embedding executable code in player or card text.
document.addEventListener('click',event=>{const target=event.target.closest('[data-action]');if(!target||target.disabled)return;const action=target.dataset.action;
 try{
 switch(action){
 case'home':case'new-game':goHome();break;
 case'resume':if(regular){lab=null;view='game';lastTick=Date.now();render();}break;
 case'player-count':captureSetup();setup.n=Number(target.dataset.count);setup.count=Math.floor(48/setup.n)*setup.n;render();break;
 case'start':startGame();break;
 case'confirm-start':{const pending=pendingGame;pendingGame=null;if(pending)activateGame(pending);break;}
 case'draw':dispatch({type:'DRAW'});break;
 case'shuffle':if(shuffleBusy)break;shuffleBusy=true;if(dispatch({type:'SHUFFLE'})){setTimeout(()=>{shuffleBusy=false;if(view==='game'&&game()?.phase==='chance')render();},document.body.classList.contains('reduce-motion')?30:560);}else shuffleBusy=false;break;
 case'pass':if(!shuffleBusy)dispatch({type:'PASS'});break;
 case'choose':if(!shuffleBusy)dispatch({type:'CHOOSE',index:Number(target.dataset.index)});break;
 case'continue':dispatch({type:'CONTINUE'},true);break;
 case'open-surprise':dispatch({type:'OPEN_SURPRISE'});break;
 case'offer':showOffer(target.dataset.id);break;
 case'bid-step':{const i=document.getElementById('bid-'+target.dataset.key);i.value=Math.max(Number(i.min),Math.min(Number(i.max),(Number(i.value)||Number(i.min))+Number(target.dataset.dir)));updateBid();break;}
 case'close-request':dispatch({type:'CLOSE_REQUEST'});break;
 case'close-ack':dispatch({type:'CLOSE_ACK',playerId:target.dataset.id});break;
 case'reopen':dispatch({type:'REOPEN'});break;
 case'consent-yes':case'consent-no':dispatch({type:'CONSENT',playerId:target.dataset.id,yes:action==='consent-yes'});break;
 case'withdraw':{const ids=[...document.querySelectorAll('input[name=withdraw]:checked')].map(el=>el.value);dispatch({type:'WITHDRAW',playerIds:ids});break;}
 case'burn-confirm':openModal('Bu sürpriz kartı yansın mı?',`<p>Masada artırma veya gerekli uzlaşma sağlanmadığını doğrulayın. Kart bir daha kullanılmayacak; hiçbir oyuncunun puanı veya kaynağı değişmeyecek.</p>`,btn('close-modal','Geri dön','secondary')+btn('burn-tie','Evet, kartı yak','danger'),'burn');break;
 case'burn-tie':closeModal();dispatch({type:'BURN_TIE'});break;
 case'catalog':showCatalog();break;
 case'view-card':viewCard(target.dataset.id);break;
 case'rules':showRules();break;
 case'menu':showMenu();break;
 case'close-modal':closeModal();break;
 case'ledger':showLedger();break;
 case'history':showHistory();break;
 case'labs':showLabs();break;
 case'start-lab':save();lab=E.laboratory(target.dataset.kind);view='game';closeModal();lastTick=Date.now();render();window.scrollTo({top:0,behavior:'smooth'});break;
 case'exit-lab':lab=null;view=regular?'game':'home';if(dialog.open)closeModal();lastTick=Date.now();render();break;
 case'backup':backup();break;
 case'report':report();break;
 case'import':document.getElementById('import-file').click();break;
 case'confirm-import':if(importCandidate){activateGame(importCandidate);importCandidate=null;toast('Kayıt yüklendi; kaldığınız aşama ve kart sırası korundu.');}break;
 case'fullscreen':if(document.fullscreenElement)document.exitFullscreen().catch(()=>toast('Tam ekran kapatılamadı.'));else document.documentElement.requestFullscreen().catch(()=>toast('Bu ortam tam ekrana izin vermiyor.'));break;
 case'print':window.print();break;
 }
 }catch(err){console.error(err);toast('İşlem uygulanmadı: '+err.message);}
});
document.addEventListener('input',event=>{
 if(event.target.closest('#bid-form'))updateBid();
 if(event.target.id==='catalog-search'){libraryQuery=event.target.value;updateCatalog();}
});
document.addEventListener('change',event=>{
 if(['count-select','frequency-select'].includes(event.target.id)){captureSetup();document.getElementById('setup-info').innerHTML=setupInfoHTML(summaryInfo());}
 if(event.target.id==='catalog-filter'){libraryFilter=event.target.value;updateCatalog();}
 if(event.target.id==='reduce-motion')document.body.classList.toggle('reduce-motion',event.target.checked);
});
document.addEventListener('submit',event=>{if(event.target.id!=='bid-form')return;event.preventDefault();const form=event.target,offer=readOffer(),id=form.dataset.player;try{const next=E.apply(game(),{type:'BID',playerId:id,offer});if(lab)lab=next;else regular=next;save();closeModal();render();document.getElementById('announcer').textContent=`${E.player(next,id).name}: ${costText(offer)} teklif edildi.`;}catch(err){document.getElementById('bid-error').textContent=err.message;}});
dialog.addEventListener('click',event=>{if(event.target===dialog)closeModal();});
dialog.addEventListener('cancel',()=>{modalType=null;});
document.getElementById('import-file').addEventListener('change',async event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;try{if(file.size>5*1024*1024)throw new Error('Kayıt dosyası 5 MB sınırını aşıyor.');const payload=JSON.parse(await file.text());if(payload.format!=='iyilik-hamlesi-save'||payload.version!==1)throw new Error('Bu dosya bir oyun yedeği değil. Oyun raporu yerine kayıt JSON dosyasını seçin.');E.validate(payload.state);checkNormal(payload.state);importCandidate=payload.state;openModal('Kayıt yüklensin mi?',`<p><strong>${importCandidate.players.length} oyuncu</strong> · ${importCandidate.completed}/${importCandidate.deck.length} senaryo tamamlanmış.</p><p class="help-note">${importCandidate.players.map(p=>esc(p.name)).join(', ')}</p><p class="notice warn" style="margin-top:16px">Yükleme bu tarayıcıdaki mevcut oyun kaydının yerine geçer.</p>`,btn('close-modal','Vazgeç','secondary')+btn('confirm-import','Kaydı yükle'),'import');}catch(err){toast('Kayıt yüklenemedi: '+err.message);}});
setInterval(()=>{const now=Date.now(),dt=now-lastTick;lastTick=now;const s=game();if(view==='game'&&s&&s.phase!=='finished'&&!document.hidden&&dt<5000){s.elapsedMs+=dt;document.querySelectorAll('[data-timer]').forEach(el=>el.textContent=fmtTime(s.elapsedMs));if(!lab&&now-lastSaved>15000)save();}},1000);
document.addEventListener('visibilitychange',()=>{lastTick=Date.now();if(document.hidden)save();});
window.addEventListener('pagehide',save);
// No gameplay cheat controls are exposed. The isolated lab uses the same engine.
render();
if(!storageOK)setTimeout(()=>toast('Otomatik kayıt kullanılamıyor. Menüden JSON yedeği alabilirsiniz.'),1000);
})();
