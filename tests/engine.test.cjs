'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const Data=JSON.parse(fs.readFileSync(path.join(__dirname,'../src/data.json'),'utf8'));
const {createEngine,shuffle}=require('../src/engine.js');
function seeded(seed=42){return n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};}
const engine=()=>createEngine(Data,seeded());
function close(E,s){s=E.apply(s,{type:'CLOSE_REQUEST'});if(s.phase==='auction'&&s.auction.stage==='closing'){const ids=E.eligible(s);for(const id of ids)s=E.apply(s,{type:'CLOSE_ACK',playerId:id});}return s;}
function chooseCard(E,s,id,letter){const at=s.deck.indexOf(id);[s.deck[0],s.deck[at]]=[s.deck[at],s.deck[0]];s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});return E.apply(s,{type:'CHOOSE',index:s.chanceOrder.indexOf(letter)});}
const bid=(E,s,id,offer)=>E.apply(s,{type:'BID',playerId:id,offer});
function setResources(s,id,values){for(const [k,v]of Object.entries(values)){s.players[id].resources[k]=v;s.players[id].earned[k]=v;}}
test('Content: 48 scenarios, 12 surprises, 144 options, 13 of each resource',()=>{
 assert.equal(Data.scenarios.length,48);assert.equal(Data.surprises.length,12);assert.equal(Data.scenarios.flatMap(c=>c.options).length,144);
 assert.equal(Data.manifest.negativeCards,41);assert.deepEqual(Object.values(Data.manifest.resourceOptionCounts),[13,13,13,13]);
 assert.equal(Data.scenarios.find(c=>c.id==='OK-07').options[0].amount,-2);assert.equal(Data.scenarios.find(c=>c.id==='AH-01').options[1].amount,1);
 assert.equal(Data.surprises.filter(c=>c.special).length,4);assert.ok(Data.surprises.filter(c=>!c.special).every(c=>Object.keys(c.cost).length===1&&[3,4].includes(c.reward)));
 assert.ok(Data.surprises.filter(c=>c.special).every(c=>Object.keys(c.cost).length>=2&&c.reward===5));
});
test('Player rulebook names İyilik Hamlesi and contains ten concise sections',()=>{
 assert.equal(Data.rules.length,10);
 assert.equal(Data.rules[0].title,'1. Oyunun amacı');
 assert.equal(Data.rules.at(-1).title,'10. Oyun nasıl biter?');
 const book=JSON.stringify(Data.rules);
 assert.doesNotMatch(book,/prototip|henüz belirlen|çalışma sürümü|ilk testler|38 soruluk/i);
 assert.ok(book.includes('İyilik Hamlesi'));
});
for(let n=2;n<=8;n++)test(`Setup ${n} players: equal rounds, zero points and three of each resource`,()=>{const E=engine(),s=E.newGame({names:Array.from({length:n},(_,i)=>`O${i}`)});assert.equal(s.config.count,Math.floor(48/n)*n);assert.equal(s.config.every,2);assert.equal(s.deck.length%s.players.length,0);assert.equal(new Set(s.deck).size,s.deck.length);for(const p of s.players){assert.equal(p.dp,0);assert.ok(Object.values(p.resources).every(x=>x===3));}E.validate(s);});
test('Invalid player count, unequal deck, duplicate names rejected',()=>{const E=engine();assert.throws(()=>E.newGame({names:['a']}));assert.throws(()=>E.newGame({names:['a','b','c','d','e'],count:48}));assert.throws(()=>E.newGame({names:['Ada','ada']}));assert.throws(()=>E.newGame({names:['a','b'],every:0}));});
test('Scenario selection applies once and A/B/C reshuffles each turn',()=>{const E=engine();let s=E.newGame({names:['a','b'],count:48});s=chooseCard(E,s,'OK-07','A');assert.equal(s.players[s.activeIndex].dp,-2);assert.equal(s.completed,1);assert.throws(()=>E.apply(s,{type:'CHOOSE',index:0}));assert.throws(()=>E.apply(s,{type:'SHUFFLE'}));assert.equal(s.players[s.activeIndex].dp,-2);s=E.apply(s,{type:'CONTINUE'});assert.equal(s.phase,'ready');});
test('Resource outcome does not change behavior points',()=>{const E=engine();let s=E.newGame({names:['a','b'],count:48});s=chooseCard(E,s,'İK-01','B');const p=s.players[s.activeIndex];assert.equal(p.resources.knowledge,6);assert.equal(p.earned.knowledge,6);assert.equal(p.dp,0);});
test('Source-defined positive score can be +3',()=>{const E=engine();let s=E.newGame({names:['a','b'],count:48});s=chooseCard(E,s,'ÇS-07','C');assert.equal(s.players[s.activeIndex].dp,3);});
test('Individual winner pays full bid; loser pays nothing',()=>{const E=engine();let s=E.laboratory('single');s=bid(E,s,'p0',{money:3});s=bid(E,s,'p1',{money:2});assert.equal(s.players[0].resources.money,5);s=close(E,s);assert.equal(s.phase,'surprise-result');assert.equal(s.players[0].resources.money,2);assert.equal(s.players[0].dp,4);assert.equal(s.players[1].resources.money,5);assert.equal(s.players[1].dp,0);assert.throws(()=>E.apply(s,{type:'CLOSE_REQUEST'}));});
test('Invalid, fractional, missing, wrong-type and unaffordable bids are transactional',()=>{const E=engine();let s=E.laboratory('single');const before=JSON.stringify(s);for(const offer of [{money:1},{money:6},{money:2.5},{money:-1},{money:NaN},{health:2},{money:2,health:1},{}])assert.throws(()=>bid(E,s,'p0',offer));assert.equal(JSON.stringify(s),before);s=bid(E,s,'p0',{money:3});assert.throws(()=>bid(E,s,'p0',{money:3}));assert.throws(()=>bid(E,s,'p0',{money:2}));});
test('Two highest equals may ally; each pays their entire bid and gets full reward',()=>{const E=engine();let s=E.laboratory('pair');s=bid(E,s,'p0',{money:3});s=bid(E,s,'p1',{money:3});s=close(E,s);assert.equal(s.auction.stage,'tie-two');s=E.apply(s,{type:'CONSENT',playerId:'p0',yes:true});assert.equal(s.players[0].dp,0);assert.equal(s.players[0].resources.money,5);s=E.apply(s,{type:'CONSENT',playerId:'p1',yes:true});assert.equal(s.phase,'surprise-result');for(const p of s.players){assert.equal(p.dp,4);assert.equal(p.resources.money,2);}});
test('One refusal is enough to reject alliance; unresolved pair burns without charges',()=>{const E=engine();let s=E.laboratory('pair');s=bid(E,s,'p0',{money:3});s=bid(E,s,'p1',{money:3});s=close(E,s);s=E.apply(s,{type:'CONSENT',playerId:'p0',yes:false});s=E.apply(s,{type:'CONSENT',playerId:'p1',yes:true});assert.equal(s.auction.stage,'rejected');s=E.apply(s,{type:'BURN_TIE'});assert.ok(s.eventResult.burned);for(const p of s.players){assert.equal(p.dp,0);assert.equal(p.resources.money,5);}});
test('Rejected alliance can be resolved by a higher bid',()=>{const E=engine();let s=E.laboratory('pair');s=bid(E,s,'p0',{money:3});s=bid(E,s,'p1',{money:3});s=close(E,s);s=E.apply(s,{type:'CONSENT',playerId:'p0',yes:false});s=E.apply(s,{type:'CONSENT',playerId:'p1',yes:false});s=E.apply(s,{type:'REOPEN'});s=bid(E,s,'p0',{money:4});s=close(E,s);assert.deepEqual(s.eventResult.awards.map(x=>x.playerId),['p0']);assert.equal(s.players[0].resources.money,1);});
test('Rejected alliance does not loop if auction reopens but no bid changes',()=>{const E=engine();let s=E.laboratory('pair');for(const p of s.players)s=bid(E,s,p.id,{money:3});s=close(E,s);for(const p of s.players)s=E.apply(s,{type:'CONSENT',playerId:p.id,yes:false});s=E.apply(s,{type:'REOPEN'});s=close(E,s);assert.equal(s.phase,'surprise-result');assert.ok(s.eventResult.burned);});
test('Three-way unresolved tie burns; lower bidder does not get the card',()=>{const E=engine();let s=E.laboratory('many');for(let i=0;i<3;i++)s=bid(E,s,`p${i}`,{money:3});s=bid(E,s,'p3',{money:2});s=close(E,s);assert.equal(s.auction.stage,'tie-many');s=E.apply(s,{type:'BURN_TIE'});assert.ok(s.eventResult.burned);assert.ok(s.players.every(p=>p.dp===0&&p.resources.money===3));});
test('Four-way tie -> two voluntary withdrawals -> two consent checks',()=>{const E=engine();let s=E.laboratory('many');for(const p of s.players)s=bid(E,s,p.id,{money:3});s=close(E,s);s=E.apply(s,{type:'WITHDRAW',playerIds:['p2','p3']});assert.equal(s.auction.stage,'tie-two');for(const id of ['p0','p1'])s=E.apply(s,{type:'CONSENT',playerId:id,yes:true});assert.equal(s.players[0].resources.money,0);assert.equal(s.players[1].dp,4);assert.equal(s.players[2].resources.money,3);});
test('Voluntary withdrawal may leave one winner; removing all is rejected',()=>{const E=engine();let s=E.laboratory('many');for(const p of s.players)s=bid(E,s,p.id,{money:3});s=close(E,s);assert.throws(()=>E.apply(s,{type:'WITHDRAW',playerIds:['p0','p1','p2','p3']}));s=E.apply(s,{type:'WITHDRAW',playerIds:['p0','p1','p2']});assert.equal(s.phase,'surprise-result');assert.equal(s.players[3].dp,4);});
test('Special: every minimum is required, sums compared, only allowed resources',()=>{const E=engine();let s=E.laboratory('special');assert.throws(()=>bid(E,s,'p0',{knowledge:1,money:5}));assert.throws(()=>bid(E,s,'p0',{knowledge:3,money:1,time:1}));s=bid(E,s,'p0',{knowledge:2,money:2});s=bid(E,s,'p1',{knowledge:3,money:1});s=close(E,s);assert.equal(s.auction.stage,'tie-two');s=E.apply(s,{type:'CONSENT',playerId:'p0',yes:true});s=E.apply(s,{type:'CONSENT',playerId:'p1',yes:true});assert.equal(s.players[0].dp,5);assert.equal(s.players[0].resources.knowledge,3);assert.equal(s.players[0].resources.money,3);assert.equal(s.players[1].resources.knowledge,2);assert.equal(s.players[1].resources.money,4);});
test('Special higher total wins, not individual resource maximum',()=>{const E=engine();let s=E.laboratory('special');s=bid(E,s,'p0',{knowledge:2,money:2});s=bid(E,s,'p1',{knowledge:2,money:3});s=close(E,s);assert.equal(s.players[1].dp,5);assert.equal(s.players[0].dp,0);});
test('No bidder and no affordable player both burn without any penalty',()=>{const E=engine();let s=close(E,E.laboratory('single'));assert.ok(s.eventResult.burned);assert.ok(s.players.every(p=>p.resources.money===5));s=E.laboratory('empty');assert.ok(s.eventResult.burned);assert.ok(s.players.every(p=>p.dp===0));});
test('Everyone can reconsider during close checks; no forced timer',()=>{const E=engine();let s=E.laboratory('pair');s=bid(E,s,'p0',{money:2});s=E.apply(s,{type:'CLOSE_REQUEST'});s=E.apply(s,{type:'CLOSE_ACK',playerId:'p0'});assert.equal(s.phase,'auction');assert.equal(s.players[0].resources.money,5);s=E.apply(s,{type:'REOPEN'});s=bid(E,s,'p1',{money:3});s=close(E,s);assert.equal(s.players[1].dp,4);});
test('Cannot pool resources before bidding',()=>{const E=engine();let s=E.laboratory('pair');for(let i=0;i<2;i++)setResources(s,i,{money:1});E.validate(s);for(const p of s.players)assert.throws(()=>bid(E,s,p.id,{money:2}));assert.equal(E.eligible(s).length,0);});
test('Negative top score can win; resource holdings never break a final tie',()=>{const E=engine(),s=E.newGame({names:['a','b','c'],count:6});for(const p of s.players){p.dp=-2;p.negative=-2;}s.players[2].dp=-3;s.players[2].negative=-3;setResources(s,0,{money:12});const ranking=E.ranking(s);assert.deepEqual(ranking.filter(p=>p.winner).map(p=>p.id),['p0','p1']);assert.deepEqual(ranking.map(p=>p.rank),[1,1,3]);});
test('Save/restore preserves pre-shuffled cards; inconsistent saves rejected',()=>{const E=engine();let s=E.newGame({names:['a','b'],count:4});s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});const restored=JSON.parse(JSON.stringify(s));E.validate(restored);assert.deepEqual(E.apply(s,{type:'CHOOSE',index:1}).chosen,E.apply(restored,{type:'CHOOSE',index:1}).chosen);for(const mutate of [s=>s.contentHash='x',s=>s.players[0].dp=9,s=>s.players[0].resources.money=-1,s=>s.deck[1]=s.deck[0],s=>s.chanceOrder=['A','A','C']]){const bad=JSON.parse(JSON.stringify(s));mutate(bad);assert.throws(()=>E.validate(bad));}});
function playFull(n,every,seed,count){const E=createEngine(Data,seeded(seed));let s=E.newGame({names:Array.from({length:n},(_,i)=>`O${i}`),every,count}),steps=0,random=seeded(seed+99);while(s.phase!=='finished'&&steps++<1200){
 switch(s.phase){case'ready':s=E.apply(s,{type:'DRAW'});break;case'scenario':s=E.apply(s,{type:'SHUFFLE'});break;case'chance':s=E.apply(s,{type:'CHOOSE',index:random(3)});break;case'scenario-result':case'surprise-result':s=E.apply(s,{type:'CONTINUE'});break;case'surprise-ready':s=E.apply(s,{type:'OPEN_SURPRISE'});break;case'auction':{
 if(s.auction.stage==='open'){const card=E.event(s);for(const id of E.eligible(s)){if(random(3)!==0)s=bid(E,s,id,{...card.cost});}s=close(E,s);}
 else if(s.auction.stage==='tie-many'){const ids=E.top(s);if(random(2))s=E.apply(s,{type:'WITHDRAW',playerIds:ids.slice(2)});else s=E.apply(s,{type:'BURN_TIE'});}
 else if(s.auction.stage==='tie-two'){for(const id of E.top(s))s=E.apply(s,{type:'CONSENT',playerId:id,yes:true});}
 else throw Error(s.auction.stage);break;}
 }
 E.validate(s);
 }
 assert.equal(s.phase,'finished');assert.ok(s.players.every(p=>p.turns===s.deck.length/n));assert.equal(s.surpriseIndex,Math.min(12,Math.floor(s.deck.length/(n*every))));assert.equal(s.history.filter(x=>x.type==='outcome').length,s.deck.length);assert.equal(s.history.filter(x=>['award','burn'].includes(x.type)).length,s.surpriseIndex);assert.equal(new Set(s.history.filter(x=>x.type==='draw').map(x=>x.cardId)).size,s.deck.length);return s;
}
for(let n=2;n<=8;n++)for(const every of [1,2,3])test(`Complete game: ${n} players / surprise every ${every} rounds`,()=>{playFull(n,every,311+n*every);});
test('Last scheduled surprise resolves before final scores',()=>{const s=playFull(4,2,88,16);const significant=s.history.filter(x=>['finish','award','burn'].includes(x.type));assert.equal(significant.length,3);assert.equal(significant.at(-1).type,'finish');});
test('Partial final surprise interval does not add a bonus event (5 players / 45 cards)',()=>{const s=playFull(5,2,17,45);assert.equal(s.surpriseIndex,4);});
test('Fast mode exhausts 12 surprises without recycling them',()=>{const s=playFull(2,1,987,48);assert.equal(s.surpriseIndex,12);assert.equal(new Set(s.history.filter(x=>x.type==='surprise').map(x=>x.cardId)).size,12);});
test('Short mode can finish without any surprise',()=>{const s=playFull(4,3,454,4);assert.equal(s.surpriseIndex,0);});
test('100 complete randomized games maintain points, resources and equal turns',()=>{for(let i=0;i<100;i++)playFull(2+i%7,1+i%3,929+i*379);});

test('Exactly the 41 scenarios with negative DP have PAS; seven nonnegative scenarios do not',()=>{
 const noLoss=Data.scenarios.filter(c=>!c.options.some(o=>o.type==='dp'&&o.amount<0));
 assert.deepEqual(noLoss.map(c=>c.id).sort(),["AH-08","AS-08","KT-08","OK-09","OK-10","ÇS-07","İK-07"]);
 assert.equal(Data.scenarios.filter(c=>c.pass).length,41);
 for(const c of Data.scenarios){
   const hasLoss=c.options.some(o=>o.type==='dp'&&o.amount<0);
   assert.equal(!!c.pass,hasLoss,'PAS eligibility mismatch: '+c.id);
   if(c.pass){assert.ok(c.pass.text.length>20);assert.equal(c.pass.reward,1);
     const entries=Object.entries(c.pass.cost);assert.equal(entries.length,1);
     assert.ok(['time','money','knowledge','health'].includes(entries[0][0]));assert.ok([1,2].includes(entries[0][1]));
   }
 }
});
test('PAS spends knowledge, grants +1 DP and skips chance draw',()=>{const E=engine();let s=E.newGame({names:['A','B'],count:48});const at=s.deck.indexOf('OK-01');[s.deck[0],s.deck[at]]=[s.deck[at],s.deck[0]];s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'PASS'});assert.equal(s.players[s.activeIndex].dp,1);assert.equal(s.players[s.activeIndex].resources.knowledge,2);assert.equal(s.players[s.activeIndex].spent.knowledge,1);assert.equal(s.chosen.letter,'PAS');assert.equal(s.chanceOrder,null);assert.throws(()=>E.apply(s,{type:'PASS'}));E.validate(s);s=E.apply(s,{type:'CONTINUE'});assert.equal(s.phase,'ready');});
test('PAS requires resource and is forbidden after shuffle',()=>{const E=engine();let s=E.newGame({names:['A','B'],count:48});const at=s.deck.indexOf('OK-04');[s.deck[0],s.deck[at]]=[s.deck[at],s.deck[0]];s=E.apply(s,{type:'DRAW'});let copy=JSON.parse(JSON.stringify(s));copy.players[copy.activeIndex].resources.time=1;copy.players[copy.activeIndex].earned.time=1;E.validate(copy);assert.throws(()=>E.apply(copy,{type:'PASS'}));s=E.apply(s,{type:'SHUFFLE'});assert.throws(()=>E.apply(s,{type:'PASS'}));});

test('No-loss cards reject PAS without any state mutation; A/B/C still works',()=>{
 const E=engine(); const cards=Data.scenarios.filter(c=>!c.options.some(o=>o.type==='dp'&&o.amount<0));
 for(const card of cards){
  let s=E.newGame({names:['A','B'],count:48});const index=s.deck.indexOf(card.id);[s.deck[0],s.deck[index]]=[s.deck[index],s.deck[0]];
  s=E.apply(s,{type:'DRAW'});const prev=JSON.stringify(s);
  assert.throws(()=>E.apply(s,{type:'PASS'}),/PAS seçeneği bulunmuyor/);
  assert.equal(JSON.stringify(s),prev);
  s=E.apply(s,{type:'SHUFFLE'});s=E.apply(s,{type:'CHOOSE',index:0});
  assert.equal(s.completed,1);assert.ok(s.chosen.letter!=='PAS');E.validate(s);
 }
});
test('Existing save on a formerly PAS-enabled card remains valid, but new PAS attempt is rejected',()=>{
 const E=engine();let s=E.newGame({names:['A','B'],count:48});const id='OK-09';
 const index=s.deck.indexOf(id);[s.deck[0],s.deck[index]]=[s.deck[index],s.deck[0]];
 s=E.apply(s,{type:'DRAW'});const saved=JSON.parse(JSON.stringify(s));E.validate(saved);
 assert.throws(()=>E.apply(saved,{type:'PASS'}));
 saved.phase='scenario-result';saved.completed=1;saved.players[saved.activeIndex].turns=1;
 saved.players[saved.activeIndex].resources.time-=1;saved.players[saved.activeIndex].spent.time+=1;
 saved.players[saved.activeIndex].dp=1;saved.players[saved.activeIndex].positive=1;
 saved.chosen={index:null,letter:'PAS',playerId:saved.players[saved.activeIndex].id};
 saved.history.push({seq:saved.history.length+1,type:'pass',cardId:id,playerId:saved.players[saved.activeIndex].id,cost:{time:1},dp:1});
 E.validate(saved); const continued=E.apply(saved,{type:'CONTINUE'});assert.equal(continued.phase,'ready');
});

test('The three shared goals have the requested point values',()=>{
 assert.deepEqual(Data.goals.map(g=>[g.id,g.reward]),[['risk',2],['save',15],['spend',4]]);
});
test('Five consecutive personal A/B/C turns win exactly one +2 goal card, without immediate points',()=>{
 const E=engine();let s=E.newGame({names:['A','B'],count:48,every:3}),first=s.players[s.activeIndex].id;
 for(let j=0;j<10;j++){
  if(s.phase==='surprise-ready'){s=E.apply(s,{type:'OPEN_SURPRISE'});if(s.phase==='auction')s=close(E,s);s=E.apply(s,{type:'CONTINUE'});}
  s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});s=E.apply(s,{type:'CHOOSE',index:0});
  if(j===7)assert.equal(s.goals.claims.risk,undefined);
  if(j===9){assert.equal(s.goals.claims.risk.playerId,first);assert.equal(s.goals.claims.risk.dp,2);assert.ok(s.players.every(p=>p.goalDP===0));}
  s=E.apply(s,{type:'CONTINUE'});
 }
 assert.equal(s.history.filter(h=>h.type==='goal'&&h.goalId==='risk').length,1);
});
test('PAS resets the personal five-A/B/C streak',()=>{
 const E=engine();let s=E.newGame({names:['A','B'],count:48}),first=s.players[s.activeIndex].id;
 for(let j=0;j<2;j++){s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});s=E.apply(s,{type:'CHOOSE',index:0});s=E.apply(s,{type:'CONTINUE'});}
 assert.equal(s.goals.streaks[first],1);
 const at=s.deck.indexOf('OK-01');[s.deck[s.completed],s.deck[at]]=[s.deck[at],s.deck[s.completed]];
 s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'PASS'});assert.equal(s.goals.streaks[first],0);
});
test('Dynamic saving +15 DP at 2 players and 48 cards requires 11 resources',()=>{
 for(const before of [8,9]){
  const E=engine();let s=E.newGame({names:['A','B'],count:48});
  const ix=s.deck.indexOf('OK-01');[s.deck[0],s.deck[ix]]=[s.deck[ix],s.deck[0]];
  const playerId=s.players[s.activeIndex].id,p=s.players[s.activeIndex];
  p.resources.knowledge=before;p.earned.knowledge=before;
  s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});s=E.apply(s,{type:'CHOOSE',index:s.chanceOrder.indexOf('A')});
  assert.equal(s.players[s.activeIndex].resources.knowledge,before+2);
  assert.equal(!!s.goals.claims.save,before===9);
  if(before===9){
    assert.equal(s.goals.claims.save.playerId,playerId);
    assert.equal(s.goals.claims.save.dp,15);
    assert.equal(s.goals.claims.save.threshold,11);
    const p=s.players[s.activeIndex];p.resources.knowledge=0;p.spent.knowledge=11;E.validate(s);
    assert.equal(s.goals.claims.save.playerId,playerId);
  }
 }
});
test('Spending all four resources to zero via PAS claims +4 but holds it until finish',()=>{
 const E=engine();let s=E.newGame({names:['A','B'],count:48});
 const ix=s.deck.indexOf('OK-01');[s.deck[0],s.deck[ix]]=[s.deck[ix],s.deck[0]];
 const p=s.players[s.activeIndex],id=p.id;
 for(const k of ['time','money','health']){p.resources[k]=0;p.earned[k]=0;}
 p.resources.knowledge=1;p.earned.knowledge=1;
 s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'PASS'});
 assert.equal(s.goals.claims.spend.playerId,id);assert.equal(s.goals.claims.spend.dp,4);
 assert.equal(s.players.find(x=>x.id===id).goalDP,0);
});
test('Joint auction completing zero simultaneously has one starter-ordered goal winner',()=>{
 const E=engine();let s=E.laboratory('pair');s.mode='normal';s.startIndex=1;
 for(const p of s.players){p.resources={time:0,money:2,knowledge:0,health:0};p.earned={time:0,money:2,knowledge:0,health:0};p.spent={time:0,money:0,knowledge:0,health:0};}
 E.validate(s);s=bid(E,s,'p0',{money:2});s=bid(E,s,'p1',{money:2});s=close(E,s);
 s=E.apply(s,{type:'CONSENT',playerId:'p0',yes:true});
 s=E.apply(s,{type:'CONSENT',playerId:'p1',yes:true});
 assert.equal(s.goals.claims.spend.playerId,'p1');
 assert.equal(s.history.filter(h=>h.type==='goal'&&h.goalId==='spend').length,1);
});
test('Goal DP is credited to the final score exactly once and changes the final ranking',()=>{
 const E=engine();let s=E.newGame({names:['A','B'],count:48,every:2});
 const ix=s.deck.indexOf('OK-01');[s.deck[0],s.deck[ix]]=[s.deck[ix],s.deck[0]];
 s.deck=s.deck.slice(0,2);s.config.count=2;
 const p=s.players[s.activeIndex],id=p.id;
 for(const k of ['time','money','health']){p.resources[k]=0;p.earned[k]=0;}p.resources.knowledge=1;p.earned.knowledge=1;E.validate(s);
 s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'PASS'});
 assert.equal(s.players.find(x=>x.id===id).goalDP,0);assert.equal(s.goals.claims.spend.dp,4);
 s=E.apply(s,{type:'CONTINUE'});s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});s=E.apply(s,{type:'CHOOSE',index:0});s=E.apply(s,{type:'CONTINUE'});
 assert.equal(s.phase,'finished');
 const done=s.players.find(x=>x.id===id);
 assert.equal(done.goalDP,4);assert.equal(done.dp,done.positive+done.negative+done.surpriseDP+4);
 assert.equal(s.history.filter(x=>x.type==='goal-score').length,1);E.validate(s);
});
test('Legacy game save validates and gets target tracking only from its next action',()=>{
 const E=engine();let s=E.newGame({names:['A','B'],count:4});delete s.goals;
 for(const p of s.players)delete p.goalDP;
 E.validate(s);s=E.apply(s,{type:'DRAW'});E.validate(s);
 assert.ok(s.goals.claims);assert.ok(s.goals.streaks);assert.ok(s.players.every(p=>p.goalDP===0));
});
test('Awarded goal is exclusive; later resource gain cannot award a second copy',()=>{
 const E=engine();let s=E.newGame({names:['A','B'],count:48});
 const ix=s.deck.indexOf('OK-01');[s.deck[0],s.deck[ix]]=[s.deck[ix],s.deck[0]];
 const p=s.players[s.activeIndex];p.resources.knowledge=11;p.earned.knowledge=11;
 s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});s=E.apply(s,{type:'CHOOSE',index:s.chanceOrder.indexOf('A')});
 assert.equal(s.history.filter(h=>h.type==='goal'&&h.goalId==='save').length,1);
 s=E.apply(s,{type:'CONTINUE'});
 s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});s=E.apply(s,{type:'CHOOSE',index:0});
 assert.equal(s.history.filter(h=>h.type==='goal'&&h.goalId==='save').length,1);
});

test('Dynamic resource threshold follows six plus ceiling of personal scenarios divided by five',()=>{
 const E=engine();
 for(const [n,count,expected] of [[2,48,11],[3,48,10],[4,48,9],[6,48,8],[8,48,8],[4,24,8],[2,16,8],[4,4,7],[2,2,7]]){
  assert.equal(E.savingTarget(count,n),expected);
  const s=E.newGame({names:Array.from({length:n},(_,i)=>'P'+i),count});
  assert.equal(E.savingTarget(s.config.count,s.players.length),expected);
 }
 assert.throws(()=>E.savingTarget(47,4));
});
test('Four players with forty-eight cards require nine units, not eight',()=>{
 for(const before of [6,7]){
  const E=engine();let s=E.newGame({names:['A','B','C','D'],count:48});
  const idx=s.deck.indexOf('OK-01');[s.deck[0],s.deck[idx]]=[s.deck[idx],s.deck[0]];
  const p=s.players[s.activeIndex];p.resources.knowledge=before;p.earned.knowledge=before;
  s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});
  s=E.apply(s,{type:'CHOOSE',index:s.chanceOrder.indexOf('A')});
  assert.equal(s.players[s.activeIndex].resources.knowledge,before+2);
  assert.equal(!!s.goals.claims.save,before===7);
  if(before===7){assert.equal(s.goals.claims.save.dp,15);assert.equal(s.goals.claims.save.threshold,9);}
 }
});
test('Legacy already claimed +6 DP save goal stays valid in pre-v1.4 saved game',()=>{
 const E=engine();let s=E.newGame({names:['A','B'],count:4});
 const id=s.players[s.activeIndex].id;
 s.goals.claims.save={playerId:id,dp:6,seq:s.history.length+1};
 s.history.push({seq:s.history.length+1,type:'goal',goalId:'save',playerId:id,dp:6});
 E.validate(s);
 s=E.apply(s,{type:'DRAW'});
 assert.equal(s.goals.claims.save.dp,6);
 assert.equal(s.history.filter(x=>x.type==='goal'&&x.goalId==='save').length,1);
});
test('Concise rulebook preserves the three shared goals and the online timers',()=>{
 const sections=Data.rules;
 const goal=sections.find(r=>r.title.startsWith('8.')),online=sections.find(r=>r.title.startsWith('9.'));
 assert.ok(goal?.blocks.some(b=>b.type==='table'&&b.rows.length===4));
 assert.deepEqual(Data.goals.map(g=>g.reward),[2,15,4]);
 const text=JSON.stringify(online);
 for(const token of ['120','25','12','5','bot'])assert.ok(text.includes(token),token);
 assert.doesNotMatch(JSON.stringify(sections),/\b(?:prototip|formül|sürüm)\b/i);
});

test('The +15 dynamic savings card is added only at final scoring after a genuine resource streak',()=>{
 const E=engine();let s=E.newGame({names:['A','B'],count:4,every:3});
 s.deck=['OK-01','AH-03','ÇS-07','OK-09'];s.startIndex=0;s.activeIndex=0;E.validate(s);
 const act=(letter)=>{s=E.apply(s,{type:'DRAW'});s=E.apply(s,{type:'SHUFFLE'});s=E.apply(s,{type:'CHOOSE',index:s.chanceOrder.indexOf(letter)});s=E.apply(s,{type:'CONTINUE'});};
 act('A');assert.equal(s.players[0].resources.knowledge,5);
 act('A');
 act('A');assert.equal(s.players[0].resources.knowledge,7);
 assert.equal(s.goals.claims.save.dp,15);assert.equal(s.goals.claims.save.threshold,7);
 assert.equal(s.players[0].goalDP,0);
 act('A');assert.equal(s.phase,'finished');
 assert.equal(s.players[0].goalDP,15);
 assert.equal(s.players[0].dp,s.players[0].positive+s.players[0].negative+s.players[0].surpriseDP+15);
 assert.equal(s.history.filter(h=>h.type==='goal-score').length,1);E.validate(s);
});
