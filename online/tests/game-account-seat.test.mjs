import test from 'node:test';
import assert from 'node:assert/strict';
import BaseEngine from '../../src/engine.js';
import data from '../../src/data.json' with {type:'json'};
import {makeRoom,addPlayer,publicRoom,startRoom} from '../core.mjs';
import {addMember} from '../membership.mjs';
import {beginAccountGame} from '../account-game-events.mjs';

const now=1800000000000;
const engine=BaseEngine.createEngine(data,()=>0);
const key=value=>value.repeat(36);
const settings={seats:3,count:6,every:1};

test('registered identity binds to a seat, but does not leak account IDs in public snapshots',()=>{
  const room=makeRoom({
    code:'TEST34',token:key('a'),name:'İyilik_Elçisi',settings,now,
    accountId:'account-private-uuid',avatarId:5
  });
  assert.equal(room.players[0].accountId,'account-private-uuid');
  assert.equal(room.players[0].avatarId,5);
  const guest=addMember(room,{token:key('b'),name:'Misafir',now});
  assert.equal(guest.accountId,undefined);
  assert.equal(guest.name,'Misafir');
  const signed=addMember(room,{
    token:key('c'),name:'Ayşe_123',accountId:'another-account-id',avatarId:2,now
  });
  assert.equal(signed.accountId,'another-account-id');
  const snapshot=publicRoom(room,engine,data,['p0']);
  assert.equal(snapshot.players[0].name,'İyilik_Elçisi');
  assert.equal(snapshot.players[0].registered,true);
  assert.equal(snapshot.players[0].avatarId,5);
  assert.equal(snapshot.players[1].registered,false);
  assert.equal(snapshot.players[1].name,'Misafir');
  assert.equal(snapshot.players[2].name,'Ayşe_123');
  const serialized=JSON.stringify(snapshot);
  assert.ok(!serialized.includes('account-private-uuid'));
  assert.ok(!serialized.includes('another-account-id'));
  assert.ok(!serialized.includes(key('a')));
  assert.ok(!serialized.includes(key('c')));
  startRoom(room,key('a'),engine,now);
  assert.deepEqual(room.game.players.map(x=>x.name),
    ['İyilik_Elçisi','Misafir','Ayşe_123']);
});

test('the same registered account cannot occupy two seats in one lobby',()=>{
  const room=makeRoom({
    code:'TEST35',token:key('a'),name:'Birinci',settings,now,
    accountId:'user-1',avatarId:1
  });
  assert.throws(()=>addMember(room,{
    name:'İkinci',token:key('b'),now,
    accountId:'user-1',avatarId:1
  }),/zaten bulunuyor/);
  assert.equal(room.players.length,1);
});

test('guest lobby behavior and names remain unchanged',()=>{
  const room=makeRoom({code:'TEST36',token:key('a'),name:'Kullanıcı',settings,now});
  const guest=addMember(room,{token:key('b'),name:'Arkadaş',now});
  assert.equal(guest.name,'Arkadaş');
  assert.equal(guest.accountId,undefined);
  assert.equal(room.players[0].accountId,undefined);
  assert.throws(()=>addMember(room,{
    token:key('c'),name:'ARKADAŞ',now
  }),/kullanılıyor/);
});

test('bot EXP flag follows waiting bots and freezes at match start, not AFK replacements',()=>{
  const config={seats:2,count:4,every:1};
  function newRoom(code){
    return makeRoom({code,token:key('a'),name:'İyilik_Elçisi',settings:config,now,
      accountId:'account-test',avatarId:2});
  }
  const lobby=newRoom('BOT123');
  const bot=addMember(lobby,{token:key('b'),name:'Bot',now});
  assert.equal(publicRoom(lobby,engine,data).expBlockedByBots,false);
  bot.bot=true;
  assert.equal(publicRoom(lobby,engine,data).expBlockedByBots,true);
  startRoom(lobby,key('a'),engine,now);
  beginAccountGame(lobby,now);
  assert.equal(publicRoom(lobby,engine,data).expBlockedByBots,true);

  const afk=newRoom('AFK123');
  const other=addMember(afk,{token:key('b'),name:'Arkadaş',now});
  startRoom(afk,key('a'),engine,now);
  beginAccountGame(afk,now);
  assert.equal(publicRoom(afk,engine,data).expBlockedByBots,false);
  other.bot=true;
  other.afkReplaced=true;
  assert.equal(publicRoom(afk,engine,data).expBlockedByBots,false);
});
