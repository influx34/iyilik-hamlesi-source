import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import BaseEngine from '../../src/engine.js';
import data from '../../src/data.json' with {type:'json'};
import { SETTINGS, checkSettings,makeRoom,addPlayer,auth,startRoom,playerAction,
  autoAdvance,settleUncontestedAuction,updateDeadline,publicRoom } from '../core.mjs';

const E=BaseEngine.createEngine(data,()=>0);
const now=1_800_000_000_000;
function roomOf(settings={seats:2,count:4,every:1}) {
  const room=makeRoom({code:'AHK234',token:'h'.repeat(36),name:'Ada',settings,now});
  addPlayer(room,{token:'b'.repeat(36),name:'Mert',now});
  startRoom(room,'h'.repeat(36),E,now);
  return room;
}
function playTurn(room,token='h'.repeat(36),at=now+1){
  playerAction(room,token,{type:'DRAW'},E,at);
  playerAction(room,token,{type:'SHUFFLE'},E,at);
  playerAction(room,token,{type:'CHOOSE',index:0},E,at);
  assert.equal(room.game.phase,'scenario-result');
}

test('Room settings preserve v1.4 equal-turn and event frequency limits',()=>{
  assert.deepEqual(checkSettings({seats:4,count:48,every:2}),{seats:4,count:48,every:2});
  assert.throws(()=>checkSettings({seats:7,count:48,every:2}));
  assert.throws(()=>checkSettings({seats:3,count:49,every:2}));
  assert.throws(()=>checkSettings({seats:3,count:48,every:4}));
});
test('Lobby needs full capacity, preserves seat order and forbids duplicate names',()=>{
  const room=makeRoom({code:'ABC234',name:'Ada',token:'h'.repeat(36),settings:{seats:2,count:4,every:1},now});
  assert.throws(()=>startRoom(room,'h'.repeat(36),E,now));
  assert.throws(()=>addPlayer(room,{name:'ADA',token:'t'.repeat(36),now}));
  addPlayer(room,{name:'Mert',token:'b'.repeat(36),now});
  assert.throws(()=>startRoom(room,'b'.repeat(36),E,now));
  startRoom(room,'h'.repeat(36),E,now);
  assert.equal(room.game.players[0].resources.time,3);
  assert.equal(room.game.players[0].resources.money,3);
  assert.equal(room.game.players[0].resources.knowledge,3);
  assert.equal(room.game.players[0].resources.health,3);
  assert.equal(room.game.players[0].dp,0);
  assert.throws(()=>addPlayer(room,{name:'Ayşe',token:'j'.repeat(36),now}));
});
test('Public state hides both tokens and the shuffled / future card order',()=>{
  const room=roomOf();
  playerAction(room,'h'.repeat(36),{type:'DRAW'},E,now+1);
  playerAction(room,'h'.repeat(36),{type:'SHUFFLE'},E,now+2);
  const v=publicRoom(room,E,data,['p0']);
  assert.equal(v.phase,'chance');
  assert.equal(v.revision,0);
  assert.equal(v.players[0].online,true);
  assert.equal(v.players[1].online,false);
  assert.equal(v.targets.find(g=>g.id==='risk').reward,2);
  assert.equal(v.targets.find(g=>g.id==='save').reward,15);
  assert.equal(v.targets.find(g=>g.id==='spend').reward,4);
  assert.equal(v.targets.find(g=>g.id==='save').threshold,7);
  assert.ok(!JSON.stringify(v).includes('h'.repeat(36)));
  assert.ok(!JSON.stringify(v).includes('b'.repeat(36)));
  assert.ok(!JSON.stringify(v).includes('chanceOrder'));
  assert.ok(!JSON.stringify(v).includes('surpriseDeck'));
  assert.ok(!JSON.stringify(v).includes('deck:'));
});
test('A player cannot take another player’s turn or submit someone else’s bid',()=>{
  const room=roomOf();
  assert.throws(()=>playerAction(room,'b'.repeat(36),{type:'DRAW'},E,now+1),/sıran değil/);
  assert.throws(()=>playerAction(room,'missing',{type:'DRAW'},E,now+1));
  assert.throws(()=>playerAction(room,'h'.repeat(36),{type:'BURN_TIE'},E,now+1));
});
test('Turn timeout always chooses a random A/B/C, never spends resources on PAS',()=>{
  const room=roomOf();
  const prev={...room.game.players[0].resources};
  assert.equal(autoAdvance(room,E,()=>1,now+SETTINGS.turnMs+1),true);
  assert.equal(room.game.phase,'scenario-result');
  assert.equal(room.game.chosen.index,1);
  assert.notEqual(room.game.chosen.letter,'PAS');
  assert.equal(room.game.players[0].turns,1);
  assert.equal(room.game.goals.streaks.p0,1);
  assert.deepEqual(Object.keys(room.game.players[0].resources),Object.keys(prev));
  assert.equal(autoAdvance(room,E,()=>0,now+SETTINGS.turnMs+1),false);
  assert.equal(autoAdvance(room,E,()=>0,now+SETTINGS.turnMs+SETTINGS.resultMs+3),true);
  assert.equal(room.game.activeIndex,1);
});
test('Manual phases cannot extend the overall 30-second scenario deadline',()=>{
  const room=roomOf();const deadline=room.deadlineAt;
  playerAction(room,'h'.repeat(36),{type:'DRAW'},E,now+9000);
  assert.equal(room.deadlineAt,deadline);
  playerAction(room,'h'.repeat(36),{type:'SHUFFLE'},E,now+17000);
  assert.equal(room.deadlineAt,deadline);
});
test('Auction ends at timeout, nobody bids, event burns without penalty',()=>{
  const room=roomOf();
  playTurn(room,'h'.repeat(36),now+1);
  playerAction(room,'h'.repeat(36),{type:'CONTINUE'},E,now+3);
  playTurn(room,'b'.repeat(36),now+4);
  playerAction(room,'b'.repeat(36),{type:'CONTINUE'},E,now+6);
  assert.equal(room.game.phase,'surprise-ready');
  playerAction(room,'h'.repeat(36),{type:'OPEN_SURPRISE'},E,now+10);
  assert.equal(room.game.phase,'auction');
  const balances=room.game.players.map(p=>({...p.resources}));
  assert.equal(autoAdvance(room,E,()=>0,now+SETTINGS.auctionMs+11),true);
  assert.equal(room.game.phase,'surprise-result');
  assert.equal(room.game.eventResult.burned,true);
  assert.deepEqual(room.game.players.map(p=>p.resources),balances);
});
test('Unanswered alliance expires as refusal, never as automatic consent',()=>{
  const room=roomOf();room.game=E.laboratory('pair');room.status='playing';
  room.game=E.apply(room.game,{type:'BID',playerId:'p0',offer:{money:3}});
  room.game=E.apply(room.game,{type:'BID',playerId:'p1',offer:{money:3}});
  room.game=E.apply(room.game,{type:'CLOSE_REQUEST'});
  for(const id of E.eligible(room.game))room.game=E.apply(room.game,{type:'CLOSE_ACK',playerId:id});
  assert.equal(room.game.auction.stage,'tie-two');
  room.deadlineTag=`auction:${room.game.auction.cardId}:tie-two`;
  room.deadlineAt=now+SETTINGS.decisionMs;
  autoAdvance(room,E,()=>0,now+SETTINGS.decisionMs+1);
  assert.equal(room.game.auction.stage,'rejected');
  assert.equal(room.game.players[0].surpriseDP,0);
  assert.equal(room.game.players[1].surpriseDP,0);
  assert.deepEqual(Object.values(room.game.auction.consent),[false,false]);
});
test('Scenario result stays visible for five seconds then auto-continues',()=>{
  const room=roomOf({seats:2,count:4,every:1});
  playerAction(room,'h'.repeat(36),{type:'DRAW'},E,now+1);
  playerAction(room,'h'.repeat(36),{type:'SHUFFLE'},E,now+2);
  playerAction(room,'h'.repeat(36),{type:'CHOOSE',index:0},E,now+3);
  assert.equal(SETTINGS.resultMs,5000);
  assert.equal(room.game.phase,'scenario-result');
  assert.equal(room.deadlineAt,now+3+SETTINGS.resultMs);
  assert.equal(autoAdvance(room,E,()=>0,room.deadlineAt-1),false);
  assert.equal(room.game.phase,'scenario-result');
  assert.equal(autoAdvance(room,E,()=>0,room.deadlineAt),true);
  assert.equal(room.game.phase,'ready');
  assert.equal(room.game.completed,1);
});

test('One eligible bidder is awarded immediately on bidding',()=>{
  const room=roomOf(),s=E.laboratory('single'),at=now+35;
  room.game=s;room.status='playing';
  const cost=E.event(s).cost,k=Object.keys(cost)[0];
  s.players[1].resources[k]=0;s.players[1].earned[k]=0;
  E.validate(s);updateDeadline(room,now,true);
  assert.deepEqual(E.eligible(s),['p0']);
  playerAction(room,'h'.repeat(36),{type:'BID',offer:{[k]:cost[k]}},E,at);
  assert.equal(room.game.phase,'surprise-result');
  assert.equal(room.game.eventResult.burned,false);
  assert.equal(room.game.eventResult.awards.length,1);
  assert.equal(room.game.eventResult.awards[0].playerId,'p0');
  assert.equal(room.deadlineAt,at+SETTINGS.resultMs);
  assert.equal(room.game.players[0].resources[k],5-cost[k]);
});

test('A rival able to match keeps the bidding window open',()=>{
  const room=roomOf(),s=E.laboratory('single');
  room.game=s;room.status='playing';updateDeadline(room,now,true);
  const cost=E.event(s).cost;
  playerAction(room,'h'.repeat(36),{type:'BID',offer:{...cost}},E,now+10);
  assert.equal(room.game.phase,'auction');
  assert.equal(room.game.auction.stage,'open');
  assert.equal(settleUncontestedAuction(room,E,now+11),false);
  assert.equal(room.deadlineAt,now+SETTINGS.auctionMs);
});

test('Unbeatable leader can close early even with two eligible players',()=>{
  const room=roomOf(),s=E.laboratory('single');
  room.game=s;room.status='playing';const k=Object.keys(E.event(s).cost)[0];
  s.players[1].resources[k]=3;s.players[1].earned[k]=3;
  E.validate(s);updateDeadline(room,now,true);
  playerAction(room,'h'.repeat(36),{type:'BID',offer:{[k]:4}},E,now+10);
  assert.equal(room.game.phase,'surprise-result');
  assert.equal(room.game.eventResult.awards[0].playerId,'p0');
});

test('Tied highest bids do not prematurely award the event',()=>{
  const room=roomOf(),s=E.laboratory('single');
  room.game=s;room.status='playing';updateDeadline(room,now,true);
  const cost=E.event(s).cost;
  playerAction(room,'h'.repeat(36),{type:'BID',offer:{...cost}},E,now+10);
  playerAction(room,'b'.repeat(36),{type:'BID',offer:{...cost}},E,now+11);
  assert.equal(room.game.phase,'auction');
  assert.equal(room.game.auction.stage,'open');
  assert.equal(settleUncontestedAuction(room,E,now+12),false);
});

test('The online rulebook exactly matches the current player-facing rule source',()=>{
  const served=JSON.parse(readFileSync(new URL('../public/rules.json',import.meta.url),'utf8'));
  assert.deepEqual(served.sections,data.rules);
  assert.equal(served.sections.length,10);
  assert.doesNotMatch(JSON.stringify(served),/prototip|henüz belirlen|çalışma sürümü/i);
});

import {postChat,CHAT_MAX,CHAT_KEEP} from '../chat.mjs';

test('Room chat is bounded and rate-limited',()=>{
 const room=roomOf(),player=room.players[0];
 const first=postChat(room,player,' Merhaba   arkadaşlar ',now);
 assert.equal(first.text,'Merhaba arkadaşlar');
 assert.equal(room.chatRevision,1);
 assert.throws(()=>postChat(room,player,'again',now+100),/bekleyip/);
 assert.throws(()=>postChat(room,player,'https://example.com',now+2200),/Bağlantı/);
 assert.throws(()=>postChat(room,player,'a'.repeat(CHAT_MAX+1),now+2200),/160/);
 assert.throws(()=>postChat(room,player,'test@example.com',now+2200),/Bağlantı/);
 assert.throws(()=>postChat(room,{...player,bot:true},'bot',now+2200),/Mesaj/);
 for(let i=1;i<CHAT_KEEP+4;i++)postChat(room,player,'Mesaj '+i,now+60001*i);
 assert.equal(room.chat.length,CHAT_KEEP);
});

function tiedAlliance(money=[2,2]){
 const room=roomOf();room.game=E.laboratory('pair');room.status='playing';
 room.game.players.forEach((p,i)=>{p.resources.money=money[i];p.earned.money=money[i];});
 E.validate(room.game);
 for(const id of ['p0','p1'])room.game=E.apply(room.game,{type:'BID',playerId:id,offer:{money:2}});
 room.game=E.apply(room.game,{type:'CLOSE_REQUEST'});
 for(const id of E.eligible(room.game))room.game=E.apply(room.game,{type:'CLOSE_ACK',playerId:id});
 updateDeadline(room,now,true);return room;
}
test('Rejected maximum bids burn immediately without spending resources or awarding points',()=>{
 const room=tiedAlliance(),before=structuredClone(room.game.players);
 playerAction(room,'h'.repeat(36),{type:'CONSENT',yes:true},E,now+1);
 assert.equal(room.game.auction.stage,'tie-two');
 playerAction(room,'b'.repeat(36),{type:'CONSENT',yes:false},E,now+2);
 assert.equal(room.game.phase,'surprise-result');assert.equal(room.game.eventResult.burned,true);
 assert.deepEqual(room.game.players,before);
 assert.equal(room.deadlineAt,now+2+SETTINGS.resultMs,'Only the normal result display remains');
});
test('Rejected alliance retains the decision window if an eligible bidder can raise',()=>{
 const room=tiedAlliance([2,3]);
 playerAction(room,'h'.repeat(36),{type:'CONSENT',yes:true},E,now+1);
 playerAction(room,'b'.repeat(36),{type:'CONSENT',yes:false},E,now+2);
 assert.equal(room.game.phase,'auction');assert.equal(room.game.auction.stage,'rejected');
 assert.equal(room.deadlineAt,now+2+SETTINGS.decisionMs);
 playerAction(room,'b'.repeat(36),{type:'REOPEN'},E,now+3);
 playerAction(room,'b'.repeat(36),{type:'BID',offer:{money:3}},E,now+4);
 assert.equal(room.game.eventResult.burned,false);assert.equal(room.game.eventResult.awards[0].playerId,'p1');
});
test('Consent timeout also skips a futile rejected-alliance countdown',()=>{
 const room=tiedAlliance(),due=room.deadlineAt;
 assert.equal(autoAdvance(room,E,()=>0,due-1),false);
 assert.equal(autoAdvance(room,E,()=>0,due),true);
 assert.equal(room.game.phase,'surprise-result');assert.equal(room.game.eventResult.burned,true);
});
test('Rejected alliance resolves immediately when reopen allowance is exhausted',()=>{
 const room=tiedAlliance([5,5]);room.reopens=SETTINGS.maxReopens;
 playerAction(room,'h'.repeat(36),{type:'CONSENT',yes:true},E,now+1);
 playerAction(room,'b'.repeat(36),{type:'CONSENT',yes:false},E,now+2);
 assert.equal(room.game.phase,'surprise-result');assert.equal(room.game.eventResult.burned,true);
});
