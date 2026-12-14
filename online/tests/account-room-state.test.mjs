import test from 'node:test';
import assert from 'node:assert/strict';
import BaseEngine from '../../src/engine.js';
import data from '../../src/data.json' with {type:'json'};
import {makeRoom,startRoom,auth,publicRoom} from '../core.mjs';
import {addMember,members} from '../membership.mjs';
import {beginAccountGame,accountSyncPending} from '../account-game-events.mjs';
import {synchronizeRoomIdentity,suspendRoomAccount} from '../account-room-state.mjs';
import {postChat,chatEvidence,publicChatEntry} from '../chat.mjs';

const engine=BaseEngine.createEngine(data,()=>0),stamp=Date.now();
function roomOf(){
 const room=makeRoom({code:'TEST34',token:'a'.repeat(64),name:'Original',accountId:'original',avatarId:1,settings:{seats:3,count:6,every:1},now:stamp});
 addMember(room,{token:'b'.repeat(64),name:'Other',accountId:'other',avatarId:2,now:stamp});
 addMember(room,{token:'c'.repeat(64),name:'Guest',now:stamp});
 return room;
}

test('chat evidence follows the immutable author when a lobby seat is reused',()=>{
 const room=roomOf(),author=room.players[0];
 const entry=postChat(room,author,'Original message',stamp);
 suspendRoomAccount(room,'original',stamp+1,['p1','p2']);
 const replacement=addMember(room,{token:'d'.repeat(64),name:'Replacement',accountId:'replacement',now:stamp+2});
 assert.equal(replacement.id,entry.playerId);
 assert.deepEqual(chatEvidence(room,entry.id),{id:entry.id,text:entry.text,accountId:'original'});
 const stored=structuredClone(room),restoredEntry=stored.chat[0];
 assert.equal(chatEvidence(stored,entry.id).accountId,'original');
 assert.equal(restoredEntry.senderAccountId,'original');
 assert.deepEqual(publicChatEntry(restoredEntry),{id:entry.id,playerId:entry.playerId,name:'Original',text:'Original message',at:stamp});
 assert.equal(restoredEntry.senderAccountId,'original');
});

test('guest and legacy chat are not attributed to the current registered occupant',()=>{
 const room=roomOf(),guest=room.players[2],message=postChat(room,guest,'Guest message',stamp);
 room.players=room.players.filter(player=>player!==guest);
 const replacement=addMember(room,{token:'d'.repeat(64),name:'Replacement',accountId:'replacement',now:stamp+1});
 assert.equal(replacement.id,message.playerId);
 assert.equal(chatEvidence(room,message.id).accountId,null);
 room.chat.push({id:'legacy',playerId:replacement.id,name:'Former',text:'Old message',at:stamp-1});
 assert.equal(chatEvidence(room,'legacy').accountId,null);
 assert.equal(chatEvidence(room,'missing'),null);
});

test('lobby suspension releases its seat and transfers ownership without touching other people',()=>{
 const room=roomOf(),other=structuredClone(room.players.slice(1));
 assert.deepEqual(suspendRoomAccount(room,'original',stamp+1,['p1','p2']),['p0']);
 assert.deepEqual(room.players,other);
 assert.equal(room.hostId,'p1');
 assert.equal(members(room).length,2);
 assert.throws(()=>auth(room,'a'.repeat(64)),/oturumu/);
 assert.deepEqual(suspendRoomAccount(room,'original',stamp+2),[]);
});

test('playing suspension preserves engine seats, scoring and other players, with no false AFK penalty',()=>{
 const room=roomOf();startRoom(room,'a'.repeat(64),engine,stamp);beginAccountGame(room,stamp);
 const game=structuredClone(room.game),other=structuredClone(room.players.slice(1));
 assert.deepEqual(suspendRoomAccount(room,'original',stamp+1,['p1','p2']),['p0']);
 assert.deepEqual(room.game,game);
 assert.deepEqual(room.players.slice(1),other);
 const removed=room.players[0];
 assert.equal(removed.left,true);assert.equal(removed.bot,true);assert.equal(removed.token,null);
 assert.equal(removed.adminRemoved,true);assert.equal(removed.leftDuringMatch,false);assert.equal(removed.afkReplaced,false);
 assert.equal(accountSyncPending(room),false);
 assert.equal(room.hostId,'p1');assert.equal(members(room).length,2);
});

test('canonical identity updates both room and engine names while keeping unrelated seats unchanged',()=>{
 const room=roomOf();startRoom(room,'a'.repeat(64),engine,stamp);
 const other=structuredClone(room.players.slice(1)),scores=room.game.players.map(player=>({dp:player.dp,resources:structuredClone(player.resources)}));
 assert.equal(synchronizeRoomIdentity(room,{accountId:'original',username:'Renamed',avatarId:7}),true);
 assert.equal(room.players[0].name,'Renamed');assert.equal(room.players[0].avatarId,7);
 assert.equal(room.game.players[0].name,'Renamed');
 assert.deepEqual(room.players.slice(1),other);
 assert.deepEqual(room.game.players.map(player=>({dp:player.dp,resources:player.resources})),scores);
 const snapshot=publicRoom(room,engine,data);
 assert.equal(snapshot.players[0].name,'Renamed');assert.equal(snapshot.players[0].registered,true);
 assert.equal(synchronizeRoomIdentity(room,{accountId:'original',username:'Renamed',avatarId:7}),false);
 assert.equal(synchronizeRoomIdentity(room,{accountId:'nonexistent',username:'Ignored'}),false);
});
