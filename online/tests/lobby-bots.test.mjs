import test from 'node:test';
import assert from 'node:assert/strict';
import BaseEngine from '../../src/engine.js';
import data from '../../src/data.json' with {type:'json'};
import tournament from '../research/bot_tournament_2800.json' with {type:'json'};
import {makeRoom, auth, nameKey, startRoom, publicRoom, autoAdvance,
  advanceBotAuction, settleUncontestedAuction,updateDeadline,SETTINGS} from '../core.mjs';
import {addMember, removeMember, members, reconcilePresence, expiredMembers} from '../membership.mjs';
import {addLobbyBot, removeLobbyBot, LOBBY_BOT_PROFILES, BOT_NAMES, MAX_LOBBY_BOTS} from '../lobby-bots.mjs';
import {postChat} from '../chat.mjs';

const hostToken='h'.repeat(64),guestToken='g'.repeat(64),now=1_800_000_000_000;
const engine=BaseEngine.createEngine(data,()=>0);
const roomOf=(seats=8,name='Kurucu')=>makeRoom({code:'BOTS23',token:hostToken,name,
  settings:{seats,count:seats*2,every:1},now});
const add=(room,roll=()=>0)=>addLobbyBot(room,hostToken,now+1,roll);

test('Lobby bot order uses the recorded 2800-game tournament top seven',()=>{
  assert.equal(MAX_LOBBY_BOTS,7);
  assert.deepEqual(LOBBY_BOT_PROFILES,['agresif_ihale','hedef_sifirlama','rakip_takip',
    'abc_odakli','denge','geri_donus','firsatci_biriktir']);
  assert.deepEqual(LOBBY_BOT_PROFILES,tournament.ranked.slice(0,7).map(x=>x.name));
  const room=roomOf();
  for(const expected of LOBBY_BOT_PROFILES){
    const bot=add(room);assert.equal(bot.botProfile,expected);
    assert.ok(BOT_NAMES.includes(bot.name));assert.equal(bot.token,null);
    assert.equal(bot.reconnectUntil,undefined);
  }
  assert.equal(room.players.length,8);
  assert.equal(new Set(room.players.map(p=>nameKey(p.name))).size,8);
  const before=JSON.stringify(room);
  assert.throws(()=>add(room),/en fazla 7/);
  assert.equal(JSON.stringify(room),before);
});

test('Only the current human host can add or remove bots; rejected requests do not mutate',()=>{
  const room=roomOf();const guest=addMember(room,{token:guestToken,name:'Arkadaş',now});
  const bot=add(room),before=JSON.stringify(room);
  assert.throws(()=>addLobbyBot(room,guestToken,now),{status:403});
  assert.throws(()=>removeLobbyBot(room,guestToken,bot.id,now),{status:403});
  assert.throws(()=>addLobbyBot(room,'x'.repeat(64),now));
  assert.throws(()=>auth(room,null));assert.throws(()=>auth(room,undefined));
  assert.throws(()=>removeLobbyBot(room,hostToken,guest.id,now),{status:400});
  assert.throws(()=>removeLobbyBot(room,hostToken,room.hostId,now),{status:400});
  assert.throws(()=>removeLobbyBot(room,hostToken,'missing',now),{status:404});
  assert.equal(JSON.stringify(room),before);
});

test('Three friends in a four-seat room can add exactly one bot',()=>{
  const room=roomOf(4);
  addMember(room,{token:guestToken,name:'Arkadaş Bir',now});
  addMember(room,{token:'j'.repeat(64),name:'Arkadaş İki',now});
  const bot=add(room);assert.equal(bot.botProfile,'agresif_ihale');
  assert.throws(()=>add(room),/Oda dolu/);
  startRoom(room,hostToken,engine,now);
  assert.equal(room.game.players.length,4);
  assert.throws(()=>add(room),{status:409});
  assert.throws(()=>removeLobbyBot(room,hostToken,bot.id,now),{status:409});
  room.status='finished';assert.throws(()=>add(room),{status:409});
});

test('Removal reuses the best missing profile without duplicating IDs or changing human sessions',()=>{
  const room=roomOf(),first=add(room),second=add(room),third=add(room);
  removeLobbyBot(room,hostToken,second.id,now);
  const guest=addMember(room,{token:guestToken,name:'Arkadaş',now});
  assert.equal(guest.id,second.id);
  const replacement=add(room);
  assert.equal(replacement.botProfile,second.botProfile);
  assert.notEqual(replacement.id,guest.id);
  assert.equal(first.botProfile,'agresif_ihale');assert.equal(third.botProfile,'rakip_takip');
  assert.equal(auth(room,guestToken).id,guest.id);
  while(room.players.length<8)add(room);
  startRoom(room,hostToken,engine,now);
  assert.deepEqual(room.game.players.map(p=>p.id),room.players.map(p=>p.id));
  assert.deepEqual(room.game.players.map(p=>p.name),room.players.map(p=>p.name));
});

test('Names avoid humans and bots with Turkish case and Unicode normalization',()=>{
  assert.equal(nameKey('I\u0307BRAHİM'),nameKey('İbrahim'));
  assert.equal(nameKey(' O\u0308MER '),nameKey('Ömer'));
  const room=roomOf(8,'AHMET');
  addMember(room,{token:guestToken,name:'Mehmet',now});
  addMember(room,{token:'i'.repeat(64),name:'I\u0307brahim',now});
  while(room.players.length<8)add(room);
  assert.equal(new Set(room.players.map(p=>nameKey(p.name))).size,8);
  const other=roomOf(4,'Ömer');
  assert.throws(()=>addMember(other,{token:guestToken,name:'O\u0308MER',now}),/kullanılıyor/);
  const a=add(roomOf(),()=>0),b=add(roomOf(),n=>n-1);
  assert.notEqual(a.name,b.name);
});

test('Bots persist across serialization, never expire for missing sockets, and cannot keep an empty room alive',()=>{
  const room=roomOf(),bot=add(room);
  reconcilePresence(room,['p0'],now+100);
  assert.deepEqual(expiredMembers(room,['p0'],now+60_000),[]);
  assert.equal(bot.reconnectUntil,undefined);
  const restored=JSON.parse(JSON.stringify(room));
  assert.equal(restored.players[1].botProfile,'agresif_ihale');
  assert.equal(restored.players[1].name,bot.name);
  const view=publicRoom(restored,engine,data,['p0']);
  assert.equal(view.players[1].bot,true);
  assert.ok(!JSON.stringify(view).includes(hostToken));
  assert.equal(removeMember(restored,'p0',now),true);
  assert.equal(members(restored).length,0);assert.equal(restored.hostId,null);
});

test('Host migration gives bot controls to the remaining human, never to a bot',()=>{
  const room=roomOf();add(room);
  const guest=addMember(room,{token:guestToken,name:'Yeni Yönetici',now});
  removeMember(room,'p0',now,[guest.id]);
  assert.equal(room.hostId,guest.id);
  const bot=addLobbyBot(room,guestToken,now,()=>0);
  assert.equal(bot.botProfile,'hedef_sifirlama');
  removeLobbyBot(room,guestToken,bot.id,now);
  assert.throws(()=>addLobbyBot(room,hostToken,now));
});

test('Scenario automation uses each assigned strategy; legacy AFK bots retain the default',()=>{
  for(const [profile,passes] of [['agresif_ihale',false],['hedef_sifirlama',true],['abc_odakli',false],[undefined,false]]){
    const room=roomOf(2);const bot=add(room);bot.botProfile=profile;
    const resources={time:3,money:3,knowledge:3,health:3};
    room.status='playing';room.deadlineAt=now;room.deadlineTag='turn:1';
    room.game={phase:'scenario',activeIndex:1,completed:0,scenarioId:'TEST',goals:{claims:{},streaks:{}},
      players:[{id:'p0',seat:0,dp:0,resources:{...resources}},{id:bot.id,seat:1,dp:0,resources:{...resources}}]};
    const calls=[];
    const fake={scenarioMap:new Map([['TEST',{pass:{cost:{time:1}},options:[{type:'dp',amount:-3}]}]]),
      apply(s,a){calls.push(a.type);return {...s,phase:a.type==='SHUFFLE'?'chance':'scenario-result'};}};
    autoAdvance(room,fake,n=>Math.floor(n/2),now);
    assert.equal(calls.includes('PASS'),passes,String(profile));
    assert.equal(calls.includes('SHUFFLE'),!passes,String(profile));
    assert.equal(calls.includes('CHOOSE'),false,'Choosing must wait for the shuffle animation');
    if(!passes){
      assert.equal(room.game.phase,'chance');
      assert.equal(autoAdvance(room,fake,n=>Math.floor(n/2),room.deadlineAt-1),false);
      autoAdvance(room,fake,n=>Math.floor(n/2),room.deadlineAt);
    }
    assert.equal(calls.includes('CHOOSE'),!passes,String(profile));
  }
});

test('Bot card draw, reading, shuffle and choice are separate observable phases',()=>{
  const room=roomOf(2);const bot=add(room);
  bot.botProfile='abc_odakli';
  startRoom(room,hostToken,engine,now);
  room.game.activeIndex=1;updateDeadline(room,now,true);
  const drawAt=room.deadlineAt;
  assert.equal(autoAdvance(room,engine,()=>0,drawAt),true);
  let snapshot=publicRoom(room,engine,data,['p0']);
  assert.equal(snapshot.phase,'scenario');assert.equal(snapshot.activeId,bot.id);
  assert.equal(snapshot.scenario.options.length,3);
  assert.equal(room.deadlineAt,drawAt+SETTINGS.botReadMs);
  const shuffleAt=room.deadlineAt;
  assert.equal(autoAdvance(room,engine,()=>0,shuffleAt-1),false);
  autoAdvance(room,engine,()=>0,shuffleAt);
  snapshot=publicRoom(room,engine,data,['p0']);
  assert.equal(snapshot.phase,'chance');assert.equal(snapshot.chosen,null);
  assert.ok(SETTINGS.botShuffleMs>=1800,'Both 900 ms visual stages must finish before bot selection');
  assert.equal(room.deadlineAt,shuffleAt+SETTINGS.botShuffleMs);
  assert.equal(autoAdvance(room,engine,()=>0,room.deadlineAt-1),false);
  autoAdvance(room,engine,()=>0,room.deadlineAt);
  snapshot=publicRoom(room,engine,data,['p0']);
  assert.equal(snapshot.phase,'scenario-result');assert.equal(snapshot.chosen.playerId,bot.id);
  assert.equal(room.afkMisses[bot.id]||0,0,'Staging bot motion must not count as human inactivity');
});

test('A full canonical game with seven ranked bots completes with valid resource balances',()=>{
  const room=roomOf();for(let i=0;i<7;i++)add(room);
  startRoom(room,hostToken,engine,now);
  let seed=173,steps=0;
  const roll=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  while(room.status!=='finished'&&steps++<2000){
    const at=Math.min(...[room.deadlineAt,room.botNextAt].filter(Number.isFinite));
    assert.ok(Number.isFinite(at),'a game alarm must remain scheduled');
    advanceBotAuction(room,engine,roll,at);
    settleUncontestedAuction(room,engine,at);
    autoAdvance(room,engine,roll,at);
  }
  assert.equal(room.status,'finished');assert.equal(room.game.completed,16);
  for(const p of room.game.players)for(const value of Object.values(p.resources))
    assert.ok(Number.isInteger(value)&&value>=0);
});

test('Adding bots preserves human chat and does not authorize bot messages',()=>{
  const room=roomOf(),bot=add(room);
  postChat(room,auth(room,hostToken),'Merhaba',now);
  assert.throws(()=>postChat(room,bot,'Merhaba',now));
  removeLobbyBot(room,hostToken,bot.id,now);
  assert.equal(room.chat.length,1);assert.equal(room.chat[0].text,'Merhaba');
});
