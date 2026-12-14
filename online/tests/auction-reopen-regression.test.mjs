import test from 'node:test';
import assert from 'node:assert/strict';
import BaseEngine from '../../src/engine.js';
import data from '../../src/data.json' with {type:'json'};
import {SETTINGS,makeRoom,addPlayer,startRoom,playerAction,updateDeadline}
  from '../core.mjs';

const E=BaseEngine.createEngine(data,()=>0);
const now=1_800_000_000_000;
const hostToken='h'.repeat(36),otherToken='b'.repeat(36);

function exhaustedTieRoom(){
  const room=makeRoom({code:'AHK234',token:hostToken,name:'Ada',settings:{seats:2,count:4,every:1},now});
  addPlayer(room,{token:otherToken,name:'Mert',now});
  startRoom(room,hostToken,E,now);
  room.game=E.laboratory('pair');
  for(const playerId of ['p0','p1'])
    room.game=E.apply(room.game,{type:'BID',playerId,offer:{money:2}});
  room.game=E.apply(room.game,{type:'CLOSE_REQUEST'});
  for(const playerId of E.eligible(room.game))
    room.game=E.apply(room.game,{type:'CLOSE_ACK',playerId});
  assert.equal(room.game.auction.stage,'tie-two');
  updateDeadline(room,now,true);
  room.reopens=SETTINGS.maxReopens;
  return room;
}

test('Rejected host OPEN_SURPRISE leaves an existing auction and its reopen allowance unchanged',()=>{
  const room=exhaustedTieRoom();
  const before=structuredClone(room);
  assert.throws(()=>playerAction(room,hostToken,{type:'OPEN_SURPRISE'},E,now+1),/sürpriz kartı açılamaz/);
  assert.deepEqual(room,before);
});

test('Invalid OPEN_SURPRISE cannot restore a host’s exhausted auction reopen allowance',()=>{
  const room=exhaustedTieRoom();
  assert.throws(()=>playerAction(room,hostToken,{type:'REOPEN'},E,now+1),/yeniden artırma hakkı doldu/);
  assert.throws(()=>playerAction(room,hostToken,{type:'OPEN_SURPRISE'},E,now+2),/sürpriz kartı açılamaz/);
  assert.throws(()=>playerAction(room,hostToken,{type:'REOPEN'},E,now+3),/yeniden artırma hakkı doldu/);
  assert.equal(room.game.auction.stage,'tie-two');
  assert.equal(room.reopens,SETTINGS.maxReopens);
});
