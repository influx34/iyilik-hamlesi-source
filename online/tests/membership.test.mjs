import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRoom,auth,startRoom} from '../core.mjs';
import {addMember,leaveRoom,removeMember,members,reconcilePresence,expiredMembers,nextRoomAlarm,RECONNECT_MS} from '../membership.mjs';
const now=1800000000000,t=n=>String(n).repeat(36);
function lobby(seats=4){return makeRoom({code:'TEST23',token:t(0),name:'Kurucu',settings:{seats,count:seats*6,every:3},now});}
function join(r,n){return addMember(r,{name:`Oyuncu ${n}`,token:t(n),now:now+n});}
test('Host departure transfers ownership without changing the other session IDs or settings',()=>{
 const r=lobby();join(r,1);join(r,2);const settings={...r.settings};
 assert.deepEqual(leaveRoom(r,t(0),now+5,['p1','p2']),{id:'p0',empty:false});
 assert.equal(r.hostId,'p1');assert.equal(auth(r,t(1)).id,'p1');assert.deepEqual(r.settings,settings);
 assert.throws(()=>auth(r,t(0)));assert.equal(r.players.length,2);
});
test('Ordinary departure does not replace the owner',()=>{
 const r=lobby();join(r,1);join(r,2);leaveRoom(r,t(1),now+5,['p0','p2']);
 assert.equal(r.hostId,'p0');assert.equal(r.players.length,2);
});
test('Last member departure signals room deletion',()=>{
 const r=lobby(2);join(r,1);leaveRoom(r,t(0),now+5,['p1']);
 assert.equal(leaveRoom(r,t(1),now+6,[]).empty,true);assert.equal(members(r).length,0);assert.equal(r.hostId,null);
});
test('Vacant IDs are reused without duplicates and full lobbies match engine seat order',()=>{
 const r=lobby(3);join(r,1);join(r,2);leaveRoom(r,t(0),now+5,['p1','p2']);
 const replacement=join(r,3);assert.equal(replacement.id,'p0');assert.equal(r.hostId,'p1');
 assert.deepEqual(r.players.map(p=>p.id),['p0','p1','p2']);assert.equal(auth(r,t(1)).name,'Oyuncu 1');
 const fakeEngine={newGame:({names,count,every})=>({phase:'ready',activeIndex:0,config:{count,every},players:names.map((name,i)=>({id:`p${i}`,name}))})};
 startRoom(r,t(1),fakeEngine,now+10);
 assert.deepEqual(r.game.players.map(p=>[p.id,p.name]),r.players.map(p=>[p.id,p.name]));
 assert.equal(r.game.config.count,18);assert.equal(r.game.config.every,3);
});
test('Running-game departures preserve immutable seats, scores and engine state',()=>{
 const r=lobby(2);join(r,1);r.status='playing';r.game={marker:'unchanged'};
 const game=r.game;leaveRoom(r,t(0),now+6,['p1']);
 assert.equal(r.players.length,2);assert.equal(r.players[0].left,true);assert.equal(r.players[0].token,null);
 assert.throws(()=>auth(r,t(0)));assert.equal(r.game,game);assert.equal(r.hostId,'p1');
 assert.equal(leaveRoom(r,t(1),now+7).empty,true);
});
test('An unauthenticated leave cannot change membership',()=>{
 const r=lobby();join(r,1);const before=JSON.stringify(r);
 assert.throws(()=>leaveRoom(r,'invalid',now));assert.equal(JSON.stringify(r),before);
});
test('A refresh has a fixed grace period; a reconnect cancels it',()=>{
 const r=lobby(2);join(r,1);reconcilePresence(r,['p0','p1'],now+1);
 reconcilePresence(r,['p1'],now+1000);const due=r.players[0].reconnectUntil;
 assert.equal(due,now+1000+RECONNECT_MS);assert.equal(nextRoomAlarm(r),due);
 reconcilePresence(r,['p1'],now+5000);assert.equal(r.players[0].reconnectUntil,due);
 assert.deepEqual(expiredMembers(r,['p1'],due-1),[]);
 reconcilePresence(r,['p0','p1'],due-1);assert.deepEqual(expiredMembers(r,['p0','p1'],due+1),[]);
 assert.equal(r.hostId,'p0');
});
test('Grace expiry transfers ownership and two disconnected members empty the room',()=>{
 const r=lobby(2);join(r,1);reconcilePresence(r,['p0','p1'],now);
 reconcilePresence(r,['p1'],now+10);const due=r.players[0].reconnectUntil;
 for(const id of expiredMembers(r,['p1'],due))removeMember(r,id,due,['p1']);
 assert.equal(r.hostId,'p1');reconcilePresence(r,[],due+1);
 for(const id of expiredMembers(r,[],due+1+RECONNECT_MS))removeMember(r,id,due+1+RECONNECT_MS);
 assert.equal(members(r).length,0);
});
test('Existing ghost rooms acquire a persisted deadline, not another six-hour TTL',()=>{
 const r=lobby();reconcilePresence(r,[],now+3);const deadline=r.players[0].reconnectUntil;
 const restored=JSON.parse(JSON.stringify(r));reconcilePresence(restored,[],now+9000);
 assert.equal(restored.players[0].reconnectUntil,deadline);
 assert.deepEqual(expiredMembers(restored,[],deadline),['p0']);
});
test('Two simultaneous browser connections keep a membership online',()=>{
 const r=lobby();reconcilePresence(r,[],now);reconcilePresence(r,['p0'],now+2);
 assert.equal(r.players[0].reconnectUntil,undefined);assert.deepEqual(expiredMembers(r,['p0'],now+100000),[]);
});
