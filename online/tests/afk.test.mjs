import test from 'node:test';
import assert from 'node:assert/strict';
import BaseEngine from '../../src/engine.js';
import data from '../../src/data.json' with {type:'json'};
import {makeRoom,addPlayer,startRoom,playerAction,autoAdvance,advanceBotAuction,
  updateDeadline,SETTINGS,publicRoom} from '../core.mjs';
import {members,replaceAfkWithBot,RECONNECT_MS,expiredMembers,nextRoomAlarm,reconcilePresence} from '../membership.mjs';
import {AFK_BOT_PROFILE} from '../bot.mjs';
import CARD_TIMING from '../public/card-timing.js';
const T=1_800_000_000_000, A='a'.repeat(36), B='b'.repeat(36);
const E=BaseEngine.createEngine(data,()=>0);
test('Bot selection waits for both visible card stages and a delivery margin',()=>{
 const r=roomOf();const actor=r.game.players[r.game.activeIndex].id;
 r.players.find(p=>p.id===actor).bot=true;r.players.find(p=>p.id===actor).botProfile='tam_biriktir';
 autoAdvance(r,E,()=>0,r.deadlineAt);assert.equal(r.game.phase,'scenario');
 const started=r.deadlineAt;autoAdvance(r,E,()=>0,started);assert.equal(r.game.phase,'chance');
 const visibleEnd=started+CARD_TIMING.turn+CARD_TIMING.mix;
 assert.equal(autoAdvance(r,E,()=>0,visibleEnd),false,'Bot must not cut off the visual mix');
 assert.equal(r.game.phase,'chance');assert.ok(r.deadlineAt>visibleEnd);
 autoAdvance(r,E,()=>0,r.deadlineAt);assert.equal(r.game.phase,'scenario-result');
});
function roomOf(){const room=makeRoom({code:'TT2345',token:A,name:'Ada',settings:{seats:2,count:12,every:3},now:T});
  addPlayer(room,{token:B,name:'Bora',now:T});startRoom(room,A,E,T);return room;}
function activeToken(room){return room.game.players[room.game.activeIndex].id==='p0'?A:B;}
function playHuman(room,at){const token=activeToken(room);
  playerAction(room,token,{type:'DRAW'},E,at);
  playerAction(room,token,{type:'SHUFFLE'},E,at+1);
  playerAction(room,token,{type:'CHOOSE',index:0},E,at+2);
  assert.equal(room.game.phase,'scenario-result');
  playerAction(room,token,{type:'CONTINUE'},E,at+3);
}
test('120-second timer is shared across draw/shuffle and cannot be extended',()=>{
  assert.equal(SETTINGS.turnMs,120_000);
  const r=roomOf(),actor=activeToken(r),due=r.deadlineAt;
  playerAction(r,actor,{type:'DRAW'},E,T+80_000);
  playerAction(r,actor,{type:'SHUFFLE'},E,T+100_000);
  assert.equal(r.deadlineAt,due);
  assert.equal(autoAdvance(r,E,()=>0,due+1),true);
  assert.equal(r.afkMisses.p0,1); // the turn was automatically completed despite opening the card
});
test('Two wholly inactive personal turns replace a player without touching engine seats or score',()=>{
  const r=roomOf(),idleId=r.game.players[r.game.activeIndex].id;
  assert.equal(idleId,'p0');
  const firstDue=r.deadlineAt+1;
  autoAdvance(r,E,()=>0,firstDue,()=>assert.fail('Cannot replace on first absence'));
  assert.equal(r.afkMisses[idleId],1);assert.equal(r.game.phase,'scenario-result');
  const firstPoint=r.game.players[0].dp,firstRes={...r.game.players[0].resources};
  autoAdvance(r,E,()=>0,r.deadlineAt+1);
  playHuman(r,firstDue+4000); // p1 completes a normal turn
  const secondDue=r.deadlineAt+1;
  const events=[];
  autoAdvance(r,E,()=>0,secondDue,id=>{events.push(id);replaceAfkWithBot(r,id,secondDue,['p1'],AFK_BOT_PROFILE);});
  assert.deepEqual(events,['p0']);assert.equal(r.players[0].bot,true);
  assert.equal(r.players[0].botProfile,'agresif_ihale');
  assert.equal(r.players[0].token,null);assert.equal(r.hostId,'p1');
  assert.equal(members(r).length,1);assert.equal(r.game.players[0].turns,2);
  assert.equal(r.game.phase,'scenario-result');assert.ok(Number.isFinite(r.game.players[0].dp));
  assert.deepEqual(publicRoom(r,E,data,['p1']).players[0].bot,true);
  assert.throws(()=>playerAction(r,A,{type:'CONTINUE'},E,secondDue+1),/oturumu bulunamadı/);
  assert.equal(r.game.config.count,12);assert.equal(r.game.players[0].id,'p0');
  // The same seat now plays automatically in seconds, not another 120s.
  autoAdvance(r,E,()=>0,r.deadlineAt+1); // continue to p1
  playHuman(r,secondDue+4000); // p1 plays
  assert.equal(r.game.players[r.game.activeIndex].id,'p0');
  assert.equal(r.deadlineAt-(secondDue+4003),SETTINGS.botTurnMs);
  autoAdvance(r,E,()=>0,r.deadlineAt+1);
  assert.equal(r.game.phase,'scenario');
  autoAdvance(r,E,()=>0,r.deadlineAt+1);
  if(r.game.phase==='chance')autoAdvance(r,E,()=>0,r.deadlineAt+1);
  assert.equal(r.game.phase,'scenario-result');assert.equal(r.game.players[0].turns,3);
});
test('A successfully completed personal turn resets the AFK warning',()=>{
  const r=roomOf();
  autoAdvance(r,E,()=>1,r.deadlineAt+1);
  assert.equal(r.afkMisses.p0,1);
  autoAdvance(r,E,()=>0,r.deadlineAt+1); // continue to p1
  playHuman(r,r.deadlineAt-1000);
  playHuman(r,r.deadlineAt-1000); // p0 successfully chooses
  assert.equal(r.afkMisses.p0,0);
  assert.equal(r.players[0].bot,undefined);
  // After an active turn the next automatic choice is warning 1, not a kick.
  playHuman(r,r.deadlineAt-1000); // p1 again
  let kicked=false;
  autoAdvance(r,E,()=>0,r.deadlineAt+1,()=>{kicked=true;});
  assert.equal(r.afkMisses.p0,1);assert.equal(kicked,false);
});
test('Agresif İhale bot bids before auction deadline and pays canonical v1.4 cost',()=>{
  const r=roomOf();replaceAfkWithBot(r,'p0',T+50,['p1'],AFK_BOT_PROFILE);
  r.game=E.laboratory('single');r.status='playing';updateDeadline(r,T+100,true);
  assert.ok(Number.isFinite(r.botNextAt));
  assert.ok(r.botNextAt<r.deadlineAt);
  assert.equal(advanceBotAuction(r,E,()=>0,r.botNextAt+1),true);
  assert.deepEqual(r.game.auction.bids.p0,{money:2});
  const balance=r.game.players[0].resources.money;
  autoAdvance(r,E,()=>0,r.deadlineAt+1);
  assert.equal(r.game.phase,'surprise-result');
  assert.equal(r.game.eventResult.burned,false);
  assert.equal(r.game.players[0].resources.money,balance-2);
  E.validate(r.game);
});
test('Disconnected playing user retains session until actual 2-turn AFK decision, but waiting rooms keep grace',()=>{
  const r=roomOf();
  reconcilePresence(r,[],T+100);
  const grace=r.players[0].reconnectUntil;
  assert.equal(grace,T+100+RECONNECT_MS);
  assert.equal(nextRoomAlarm(r),Math.min(r.deadlineAt,r.touchedAt+48*60*60_000));
  assert.ok(expiredMembers(r,[],grace).length>0); // intentionally ignored during live game
  assert.equal(members(r).length,2);
});
