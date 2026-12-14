/* İyilik Hamlesi — rules engine. No UI or storage dependencies.
   All mutations are transactional: an invalid action leaves the old game untouched. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OyunEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const RES = ['time', 'money', 'knowledge', 'health'];
  const PHASES = ['ready', 'scenario', 'chance', 'scenario-result', 'surprise-ready', 'auction', 'surprise-result', 'finished'];
  const STAGES = ['open', 'closing', 'tie-two', 'rejected', 'tie-many'];
  const copy = value => JSON.parse(JSON.stringify(value));
  const zeros = () => Object.fromEntries(RES.map(k => [k, 0]));
  const total = value => Object.values(value || {}).reduce((a, b) => a + b, 0);
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const int = x => Number.isSafeInteger(x);
  function randomIndex(n) {
    check(int(n) && n > 0 && n <= 4294967296, 'Rastgele seçim aralığı geçersiz.');
    check(typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues, 'Bu tarayıcı güvenli rastgele kart karıştırmayı desteklemiyor. Güncel bir tarayıcı açın.');
    const word = new Uint32Array(1), ceiling = Math.floor(4294967296 / n) * n;
    do { globalThis.crypto.getRandomValues(word); } while (word[0] >= ceiling);
    return word[0] % n;
  }
  function shuffle(list, rng = randomIndex) {
    const result = [...list];
    for (let i = result.length - 1; i > 0; i--) {
      const j = rng(i + 1);
      check(int(j) && j >= 0 && j <= i, 'Rastgele seçim üreticisi geçersiz.');
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  function createEngine(data, rng = randomIndex) {
    const scenarioMap = new Map(data.scenarios.map(c => [c.id, c]));
    const surpriseMap = new Map(data.surprises.map(c => [c.id, c]));
    const goalMap=new Map((data.goals||[]).map(g=>[g.id,g]));
    function savingTarget(count,playerCount){
      check(int(count)&&int(playerCount)&&playerCount>0&&count>0&&count%playerCount===0,
        'Birikim hedefi için geçerli bir oyun düzeni gereklidir.');
      return 6+Math.ceil((count/playerCount)/5);
    }
    const goalTarget=s=>savingTarget(s.config.count,s.players.length);
    const player = (s, id) => { const p = s.players.find(p => p.id === id); check(p, 'Oyuncu bulunamadı.'); return p; };
    const event = s => surpriseMap.get(s.auction?.cardId || s.eventResult?.cardId);
    const log = (s, type, details = {}) => { s.history.push({seq: s.history.length + 1, type, at: Date.now(), ...copy(details)}); };
    const affordable = (p, card) => Object.entries(card.cost).every(([k, n]) => p.resources[k] >= n);
    function top(s) {
      if (!s.auction) return [];
      const all = Object.entries(s.auction.bids).filter(([id]) => !s.auction.withdrawn.includes(id));
      const high = Math.max(0, ...all.map(([, v]) => total(v)));
      return all.filter(([, v]) => total(v) === high).map(([id]) => id);
    }
    const high = s => top(s).length ? total(s.auction.bids[top(s)[0]]) : 0;
    const tieKey = s => `${high(s)}:${top(s).slice().sort().join(',')}`;
    const eligible = s => s.players.filter(p => affordable(p, event(s)) && !s.auction.withdrawn.includes(p.id)).map(p => p.id);

    function initGoals(s){
      if(!s.goals)s.goals={claims:{},streaks:{}};
      for(const p of s.players){
        if(!int(s.goals.streaks[p.id]))s.goals.streaks[p.id]=0;
        if(!int(p.goalDP))p.goalDP=0;
      }
      return s.goals;
    }
    function claimGoal(s,id,p){
      if(s.mode==='lab')return;
      const def=goalMap.get(id),state=initGoals(s);
      if(!def||Object.hasOwn(state.claims,id))return;
      const threshold=id==='save'?goalTarget(s):undefined;
      state.claims[id]={playerId:p.id,dp:def.reward,seq:s.history.length+1,...(threshold===undefined?{}:{threshold})};
      log(s,'goal',{goalId:id,playerId:p.id,dp:def.reward,...(threshold===undefined?{}:{threshold})});
    }
    function evaluateGoals(s,p,method,resourceGained=false){
      if(s.mode==='lab')return;
      const state=initGoals(s);
      if(method==='chance')state.streaks[p.id]++;
      if(method==='pass')state.streaks[p.id]=0;
      if(method==='chance'&&state.streaks[p.id]>=5)claimGoal(s,'risk',p);
      if(resourceGained&&RES.some(k=>p.resources[k]>=goalTarget(s)))claimGoal(s,'save',p);
      if(RES.every(k=>p.resources[k]===0))claimGoal(s,'spend',p);
    }
    function newGame(config) {
      check(Array.isArray(config.names) && config.names.length >= 2 && config.names.length <= 8, '2–8 oyuncu gereklidir.');
      const n = config.names.length;
      const names = config.names.map((name, i) => typeof name === 'string' && name.trim() ? name.trim() : `Oyuncu ${i + 1}`);
      check(names.every(x => x.length <= 28 && !/[\u0000-\u001f]/.test(x)), 'Oyuncu adları en fazla 28 karakter olmalıdır.');
      check(new Set(names.map(x => x.toLocaleLowerCase('tr-TR'))).size === n, 'Oyuncu adları birbirinden farklı olmalıdır.');
      const count = config.count ?? Math.floor(48 / n) * n;
      check(int(count) && count >= n && count <= 48 && count % n === 0, 'Senaryo sayısı oyuncu sayısına tam bölünmeli ve en fazla 48 olmalıdır.');
      const every = config.every ?? 2;
      check([1, 2, 3].includes(every), 'Sürpriz sıklığı oyuncu başına 1, 2 veya 3 senaryo olmalıdır.');
      const first = rng(n);
      const s = {
        schema: 1, contentHash: data.manifest.sourceSHA256, mode: 'normal',
        config: {count, every}, phase: 'ready', startedAt: Date.now(), finishedAt: null, elapsedMs: 0,
        players: names.map((name, i) => ({id:`p${i}`, seat:i, name, dp:0, positive:0, negative:0, surpriseDP:0, goalDP:0, turns:0, resources:Object.fromEntries(RES.map(k=>[k,3])), earned:Object.fromEntries(RES.map(k=>[k,3])), spent:zeros()})),
        startIndex: first, activeIndex: first, completed:0, surpriseIndex:0,
        deck: shuffle(data.scenarios.map(c=>c.id), rng).slice(0,count),
        surpriseDeck: shuffle(data.surprises.map(c=>c.id), rng),
        scenarioId:null, chanceOrder:null, chosen:null, auction:null, eventResult:null, goals:{claims:{},streaks:Object.fromEntries(names.map((_,i)=>[`p${i}`,0]))}, history:[]
      };
      log(s, 'start', {playerId:s.players[first].id, count, every, interval:every*n});
      validate(s); return s;
    }
    function finish(s){
      const g=initGoals(s);
      for(const p of s.players){
        p.goalDP=Object.values(g.claims).filter(c=>c.playerId===p.id).reduce((a,c)=>a+c.dp,0);
        p.dp+=p.goalDP;
      }
      s.phase='finished';s.finishedAt=Date.now();
      log(s,'goal-score',{awards:s.players.filter(p=>p.goalDP>0).map(p=>({playerId:p.id,dp:p.goalDP}))});
      const top=Math.max(...s.players.map(p=>p.dp));
      log(s,'finish',{winners:s.players.filter(p=>p.dp===top).map(p=>p.id),dp:top});
    }
    function burn(s, reason) {
      const card = event(s);
      s.eventResult = {cardId:card.id, burned:true, reason, awards:[]};
      s.auction.stage = 'closed'; s.phase = 'surprise-result';
      log(s, 'burn', {cardId:card.id, reason});
    }
    function award(s, ids) {
      check(ids.length >= 1 && ids.length <= 2, 'Bir veya iki kazanan olmalıdır.');
      const leaders = top(s);
      check(ids.every(id=>leaders.includes(id)), 'Yalnızca eşit en yüksek teklif sahipleri kazanabilir.');
      if (ids.length === 2) check(ids.every(id=>s.auction.consent[id] === true), 'İttifak için iki oyuncunun da onayı gerekir.');
      const card=event(s),awards=[];
      // Eş zamanlı ortak açık artırma sonrasında hedefi yalnızca tek kişi kazanır:
      // Kura ile belirlenen başlangıç oyuncusundan itibaren masa sırası önceliklidir.
      const order=ids.slice().sort((a,b)=>
        ((player(s,a).seat-s.startIndex+s.players.length)%s.players.length)-
        ((player(s,b).seat-s.startIndex+s.players.length)%s.players.length));
      for(const id of order) {
        const p = player(s,id), offer = s.auction.bids[id];
        check(affordable({resources:offer}, card), 'Asgari kaynak şartı eksik.');
        for (const [k,n] of Object.entries(offer)) {
          check(p.resources[k] >= n, 'Kaynak yetersiz.');
          p.resources[k] -= n; p.spent[k] += n;
        }
        p.dp += card.reward; p.surpriseDP += card.reward;
        awards.push({playerId:id, cost:copy(offer), dp:card.reward});
        evaluateGoals(s,p,'auction');
      }
      s.eventResult = {cardId:card.id, burned:false, awards, reason:ids.length===2?'İttifak':'Tek kazanan'};
      log(s, 'award', {cardId:card.id, awards});
      s.auction.stage = 'closed'; s.phase='surprise-result';
    }
    function resolve(s) {
      const ids = top(s);
      if (!ids.length) return burn(s, 'Hiçbir oyuncu teklif vermedi.');
      if (ids.length === 1) return award(s, ids);
      s.auction.consent = {};
      if (ids.length === 2) {
        if (s.auction.rejectedKey === tieKey(s)) return burn(s, 'İttifak reddedildi ve eşit teklif artırılarak bozulmadı.');
        s.auction.stage = 'tie-two';
      } else s.auction.stage = 'tie-many';
      log(s, 'tie', {players:ids, amount:high(s)});
    }
    function apply(old, action) {
      check(old && action && typeof action.type === 'string', 'İşlem geçersiz.');
      const s = copy(old);
      initGoals(s); // Eski oyun kaydı mevcut turdan itibaren hedef izlemesine katılır.
      const a = s.auction;
      switch(action.type) {
        case 'DRAW':
          check(s.phase==='ready' && s.completed<s.deck.length, 'Şu anda senaryo çekilemez.');
          s.scenarioId = s.deck[s.completed]; s.chosen = null; s.chanceOrder = null; s.eventResult = null; s.auction = null;
          s.phase='scenario'; log(s,'draw',{cardId:s.scenarioId,playerId:s.players[s.activeIndex].id}); break;
        case 'SHUFFLE':
          check(s.phase==='scenario', 'Şans kartları yalnızca yeni senaryo için karıştırılabilir.');
          s.chanceOrder=shuffle(['A','B','C'],rng); s.phase='chance'; break;
        case 'PASS': {
          check(s.phase==='scenario','PAS, şans kartları karıştırılmadan önce kullanılabilir.');
          const card=scenarioMap.get(s.scenarioId),p=s.players[s.activeIndex],pass=card.pass;
          check(pass, 'Bu senaryo kartında PAS seçeneği bulunmuyor.');
          check(pass.cost && int(pass.reward) && pass.reward>0,'PAS seçeneği geçersiz.');
          for(const [k,n] of Object.entries(pass.cost))check(RES.includes(k)&&int(n)&&n>0&&p.resources[k]>=n,'PAS için yeterli kaynak yok.');
          for(const [k,n] of Object.entries(pass.cost)){p.resources[k]-=n;p.spent[k]+=n;}
          p.dp+=pass.reward;p.positive+=pass.reward;p.turns++;s.completed++;
          s.chosen={index:null,letter:'PAS',playerId:p.id};s.phase='scenario-result';
          log(s,'pass',{cardId:card.id,playerId:p.id,cost:copy(pass.cost),dp:pass.reward,completed:s.completed});
          evaluateGoals(s,p,'pass');break;
        }
        case 'CHOOSE': {
          check(s.phase==='chance' && int(action.index) && action.index>=0 && action.index<3, 'Geçerli bir kapalı kart seçin.');
          const letter=s.chanceOrder[action.index], card=scenarioMap.get(s.scenarioId), o=card.options.find(x=>x.letter===letter), p=s.players[s.activeIndex];
          if (o.type==='dp') { p.dp+=o.amount; if(o.amount>0) p.positive+=o.amount; else p.negative+=o.amount; }
          else { p.resources[o.type]+=o.amount; p.earned[o.type]+=o.amount; }
          p.turns++; s.completed++; s.chosen={index:action.index,letter,playerId:p.id}; s.phase='scenario-result';
          log(s,'outcome',{cardId:card.id,playerId:p.id,letter,reward:{type:o.type,amount:o.amount},completed:s.completed});
          evaluateGoals(s,p,'chance',o.type!=='dp');break;
        }
        case 'CONTINUE':
          if (s.phase==='scenario-result') {
            s.activeIndex=(s.activeIndex+1)%s.players.length;
            s.scenarioId=null; s.chanceOrder=null; s.chosen=null;
            if(s.completed%(s.players.length*s.config.every)===0 && s.surpriseIndex<s.surpriseDeck.length) s.phase='surprise-ready';
            else if(s.completed===s.deck.length) finish(s);
            else s.phase='ready';
          } else if (s.phase==='surprise-result') {
            s.auction=null; s.eventResult=null;
            if(s.completed===s.deck.length) finish(s); else s.phase='ready';
          } else throw new Error('Önce mevcut adımı tamamlayın.');
          break;
        case 'OPEN_SURPRISE':
          check(s.phase==='surprise-ready' && s.surpriseIndex<s.surpriseDeck.length, 'Şu anda sürpriz kartı açılamaz.');
          s.auction={cardId:s.surpriseDeck[s.surpriseIndex++],stage:'open',bids:{},withdrawn:[],consent:{},closeAck:[],rejectedKey:null};
          s.eventResult=null;s.phase='auction';
          log(s,'surprise',{cardId:s.auction.cardId,number:s.surpriseIndex});
          if(!eligible(s).length) burn(s,'Asgari kaynak şartını tek başına karşılayabilen oyuncu yok.');
          break;
        case 'BID': {
          check(s.phase==='auction' && a.stage==='open','Önce teklif aşamasına dönün.');
          const p=player(s,action.playerId), card=event(s), offer=action.offer;
          check(!a.withdrawn.includes(p.id),'Bu açık artırmadan çekilen oyuncu teklif veremez.');
          check(offer && typeof offer==='object' && !Array.isArray(offer),'Kaynak teklifini girin.');
          check(Object.keys(offer).length===Object.keys(card.cost).length && Object.keys(offer).every(k=>Object.hasOwn(card.cost,k)),'Yalnızca kartın istediği kaynak türleri teklif edilebilir.');
          for(const [k,min] of Object.entries(card.cost)) {
            check(int(offer[k]) && offer[k]>=min,`Her kaynak türünün asgari miktarı karşılanmalıdır.`);
            check(offer[k]<=p.resources[k],'Elinizde bulunmayan kaynağı teklif edemezsiniz.');
          }
          check(int(total(offer)),'Teklif toplamı geçersiz.');
          check(!a.bids[p.id] || total(offer)>total(a.bids[p.id]),'Yeni teklifiniz önceki teklifinizden daha yüksek olmalıdır.');
          a.bids[p.id]=copy(offer);a.closeAck=[];a.consent={};
          log(s,'bid',{cardId:card.id,playerId:p.id,offer,total:total(offer)});break;
        }
        case 'CLOSE_REQUEST':
          check(s.phase==='auction' && a.stage==='open','Teklif aşaması açık değil.');
          a.stage='closing';a.closeAck=[];
          if(!eligible(s).length) resolve(s); break;
        case 'CLOSE_ACK':
          check(s.phase==='auction' && a.stage==='closing','Kapanış onayı şu anda alınmıyor.');
          check(eligible(s).includes(action.playerId),'Bu oyuncunun kapanış onayı beklenmiyor.');
          check(!a.closeAck.includes(action.playerId),'Onay zaten verildi.');
          a.closeAck.push(action.playerId);
          if(eligible(s).every(id=>a.closeAck.includes(id))) resolve(s); break;
        case 'REOPEN':
          check(s.phase==='auction' && ['closing','tie-two','tie-many','rejected'].includes(a.stage),'Teklif aşamasına dönülemez.');
          a.stage='open';a.closeAck=[];a.consent={}; log(s,'reopen',{cardId:a.cardId}); break;
        case 'CONSENT': {
          check(s.phase==='auction' && a.stage==='tie-two','İkili ittifak kararı beklenmiyor.');
          const ids=top(s);
          check(ids.length===2 && ids.includes(action.playerId),'Yalnızca eşit en yüksek iki teklif sahibi oy verebilir.');
          check(typeof action.yes==='boolean' && !Object.hasOwn(a.consent,action.playerId),'Karar geçersiz veya zaten verilmiş.');
          a.consent[action.playerId]=action.yes;
          log(s,'consent',{cardId:a.cardId,playerId:action.playerId,yes:action.yes});
          if(ids.every(id=>Object.hasOwn(a.consent,id))) {
            if(ids.every(id=>a.consent[id])) award(s,ids);
            else {a.rejectedKey=tieKey(s);a.stage='rejected';}
          }break;
        }
        case 'WITHDRAW': {
          check(s.phase==='auction' && a.stage==='tie-many','Gönüllü çekilme yalnızca üç veya daha fazla eşit en yüksek teklif için uygulanır.');
          const ids=top(s), leaving=action.playerIds;
          check(Array.isArray(leaving) && leaving.length>0 && new Set(leaving).size===leaving.length && leaving.length<ids.length && leaving.every(id=>ids.includes(id)),'En az bir en yüksek teklif sahibi kalmalıdır.');
          a.withdrawn.push(...leaving);a.consent={};
          log(s,'withdraw',{cardId:a.cardId,players:leaving});
          const remaining=top(s);
          if(remaining.length===1) award(s,remaining);
          else if(remaining.length===2) a.stage='tie-two';
          break;
        }
        case 'BURN_TIE':
          check(s.phase==='auction' && (a.stage==='rejected' || a.stage==='tie-many'),'Kart yalnızca çözülemeyen eşitlikte bu yolla yanabilir.');
          burn(s,a.stage==='rejected'?'İttifak kabul edilmedi; kimse teklifini artırmadı.':'Eşit en yüksek teklif sayısı ikinin altına indirilemedi; artırma veya yeterli gönüllü çekilme olmadı.');break;
        default: throw new Error('Bilinmeyen oyun işlemi.');
      }
      validate(s); return s;
    }
    function validate(s) {
      check(s && s.schema===1 && s.contentHash===data.manifest.sourceSHA256,'Bu kayıt oyunun mevcut içerik sürümüyle uyuşmuyor.');
      check(['normal','lab'].includes(s.mode) && PHASES.includes(s.phase),'Oyun durumu geçersiz.');
      check(Array.isArray(s.players) && s.players.length>=2 && s.players.length<=8,'Oyuncu sayısı geçersiz.');
      const n=s.players.length;
      check(s.config && [1,2,3].includes(s.config.every) && int(s.config.count) && s.config.count>=n && s.config.count<=48 && s.config.count%n===0,'Oyun ayarları geçersiz.');
      check(Array.isArray(s.deck) && s.deck.length===s.config.count && new Set(s.deck).size===s.deck.length && s.deck.every(id=>scenarioMap.has(id)),'Senaryo destesi bozuk.');
      check(Array.isArray(s.surpriseDeck) && s.surpriseDeck.length===12 && new Set(s.surpriseDeck).size===12 && s.surpriseDeck.every(id=>surpriseMap.has(id)),'Sürpriz destesi bozuk.');
      check(int(s.completed) && s.completed>=0 && s.completed<=s.deck.length && int(s.surpriseIndex) && s.surpriseIndex>=0 && s.surpriseIndex<=12,'Tur sayacı bozuk.');
      check(int(s.activeIndex) && s.activeIndex>=0 && s.activeIndex<n && int(s.startIndex) && s.startIndex>=0 && s.startIndex<n,'Oyuncu sırası bozuk.');
      check(Number.isFinite(s.elapsedMs) && s.elapsedMs>=0,'Süre kaydı geçersiz.');
      check(Array.isArray(s.history) && s.history.length<=50000 && s.history.every((x,i)=>x && x.seq===i+1 && typeof x.type==='string'),'Oyun geçmişi bozuk.');
      if(s.goals){
        check(s.goals.claims && s.goals.streaks && typeof s.goals.claims==='object','Hedef kayıtları geçersiz.');
        for(const [id,c] of Object.entries(s.goals.claims)){
          const legacySaving=(id==='save'&&c.dp===6&&c.threshold===undefined);
          check(goalMap.has(id)&&c&&s.players.some(p=>p.id===c.playerId)&&
            (c.dp===goalMap.get(id).reward||legacySaving)&&int(c.seq)&&c.seq>=1&&c.seq<=s.history.length,
            'Hedef kazananı kaydı geçersiz.');
          if(id==='save'&&c.threshold!==undefined)
            check(c.threshold===goalTarget(s),'Birikim Yarışı kayıtlı hedef eşiği geçersiz.');
          check(s.history.some(h=>h.type==='goal'&&h.goalId===id&&h.playerId===c.playerId&&h.dp===c.dp),
            'Hedef geçmişi bulunamadı.');
        }
        for(const p of s.players)check(int(s.goals.streaks[p.id])&&s.goals.streaks[p.id]>=0&&
          s.goals.streaks[p.id]<=p.turns,'Hedef seri sayacı bozuk.');
      }
      for(let i=0;i<n;i++) {
        const p=s.players[i];
        check(p.id===`p${i}` && p.seat===i && typeof p.name==='string' && p.name.length>=1 && p.name.length<=28,'Oyuncu kaydı bozuk.');
        check([p.dp,p.positive,p.negative,p.surpriseDP,p.turns].every(int)&&
          (p.goalDP===undefined||int(p.goalDP))&&(p.goalDP??0)>=0&&
          p.positive>=0&&p.negative<=0&&p.surpriseDP>=0&&p.turns>=0&&p.turns<=s.config.count/n,'Puan kaydı bozuk.');
        check(p.dp===p.positive+p.negative+p.surpriseDP+(s.phase==='finished'?(p.goalDP||0):0),'Puan cetveli toplamı uyuşmuyor.');
        if(s.phase==='finished'&&s.goals){
          const bonus=Object.values(s.goals.claims).filter(c=>c.playerId===p.id).reduce((a,c)=>a+c.dp,0);
          check((p.goalDP||0)===bonus,'Oyun sonu hedef puanı hatalı.');
        }
        for(const key of RES) {
          check([p.resources?.[key],p.earned?.[key],p.spent?.[key]].every(x=>int(x)&&x>=0),'Kaynak kaydı geçersiz.');
          check(p.resources[key]===p.earned[key]-p.spent[key],'Kaynak cetveli toplamı uyuşmuyor.');
        }
      }
      check(s.players.reduce((x,p)=>x+p.turns,0)===s.completed,'Oyuncu tur sayıları uyuşmuyor.');
      const isScenario=['scenario','chance','scenario-result'].includes(s.phase);
      if(isScenario) {
        check(scenarioMap.has(s.scenarioId),'Aktif senaryo bulunamadı.');
        check(s.scenarioId===s.deck[s.completed-(s.phase==='scenario-result'?1:0)],'Aktif kart deste sırasıyla uyuşmuyor.');
      }
      if(s.phase==='chance'||(s.phase==='scenario-result'&&s.chosen?.letter!=='PAS')) check(Array.isArray(s.chanceOrder) && s.chanceOrder.length===3 && [...s.chanceOrder].sort().join('')==='ABC','Şans kartları kaydı bozuk.');
      if(s.phase==='scenario-result'){if(s.chosen?.letter==='PAS')check(s.chosen.index===null&&s.chanceOrder===null&&s.chosen.playerId===s.players[s.activeIndex].id,'PAS sonucu kaydı bozuk.');else check(s.chosen && int(s.chosen.index) && s.chosen.letter===s.chanceOrder[s.chosen.index] && s.chosen.playerId===s.players[s.activeIndex].id,'Şans sonucu kaydı bozuk.');}
      if(s.phase==='auction' || s.phase==='surprise-result') {
        const a=s.auction;check(a && surpriseMap.has(a.cardId),'Aktif sürpriz kaydı bozuk.');
        check(a.cardId===s.surpriseDeck[s.surpriseIndex-1],'Aktif sürpriz deste sırasıyla uyuşmuyor.');
        check(s.phase==='auction'?STAGES.includes(a.stage):a.stage==='closed','Açık artırma aşaması geçersiz.');
        check(a.bids && a.consent && Array.isArray(a.closeAck) && Array.isArray(a.withdrawn),'Teklif kaydı bozuk.');
        check(a.withdrawn.every(id=>s.players.some(p=>p.id===id)),'Çekilme kaydı bozuk.');
        const card=surpriseMap.get(a.cardId);
        for(const [id,offer] of Object.entries(a.bids)) {
          const p=player(s,id);
          check(offer && Object.keys(offer).length===Object.keys(card.cost).length && Object.keys(offer).every(k=>Object.hasOwn(card.cost,k)),'Teklif kaynakları geçersiz.');
          check(Object.entries(card.cost).every(([k,min])=>int(offer[k]) && offer[k]>=min),'Teklif asgari şartı eksik.');
          if(s.phase==='auction')check(Object.entries(offer).every(([k,x])=>x<=p.resources[k]),'Teklif oyuncunun kaynağını aşıyor.');
        }
        if(s.phase==='surprise-result')check(s.eventResult && s.eventResult.cardId===a.cardId && typeof s.eventResult.burned==='boolean' && Array.isArray(s.eventResult.awards),'Sürpriz sonucu bozuk.');
      }
      if(s.phase==='finished')check(s.completed===s.deck.length && s.players.every(p=>p.turns===s.deck.length/n),'Oyun tüm eşit turlar bitmeden tamamlanamaz.');
      return true;
    }
    function ranking(s) {
      const sorted=s.players.slice().sort((a,b)=>b.dp-a.dp||a.seat-b.seat);
      return sorted.map((p,i)=>({...copy(p),rank:sorted.findIndex(x=>x.dp===p.dp)+1,winner:p.dp===sorted[0].dp}));
    }
    function laboratory(kind) {
      const n=kind==='many'?4:kind==='special'?3:2;
      const s=newGame({names:['Deniz','Ece','Mert','Ada'].slice(0,n),count:n*2,every:2});
      s.mode='lab';s.labKind=kind;s.activeIndex=0;s.startIndex=0;s.phase='auction';
      const id=kind==='special'?'SÖ-11':'SÖ-01';
      s.surpriseDeck=[id,...s.surpriseDeck.filter(x=>x!==id)];s.surpriseIndex=1;
      s.auction={cardId:id,stage:'open',bids:{},withdrawn:[],consent:{},closeAck:[],rejectedKey:null};
      for(const p of s.players) {
        const balance=kind==='empty'?0:kind==='many'?3:5;
        for(const key of RES){p.resources[key]=balance;p.earned[key]=balance;}
      }
      log(s,'lab',{kind,description:'Yalnızca kural denemesi. Verilen başlangıç kaynakları gerçek oyun kuralı değildir.'});
      if(kind==='empty')burn(s,'Asgari kaynak şartını tek başına karşılayabilen oyuncu yok.');
      validate(s);return s;
    }
    return {newGame,apply,validate,ranking,laboratory,top,high,eligible,affordable,total,player,event,scenarioMap,surpriseMap,savingTarget};
  }
  return {createEngine,randomIndex,shuffle,RES,copy,total};
});
