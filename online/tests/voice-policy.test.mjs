import test from 'node:test';
import assert from 'node:assert/strict';
import {allowVoiceAction,publicVoice} from '../voice-policy.mjs';

test('Voice privileges require existing human membership',()=>{
 assert.throws(()=>allowVoiceAction({id:'p9',host:false},'status',null,['p0','p1']),/bulunamadı/);
 assert.doesNotThrow(()=>allowVoiceAction({id:'p1',host:false},'status',null,['p0','p1']));
});
test('Only game owner can block/unblock another room member',()=>{
 const allowed=['p0','p1','p2'];
 assert.throws(()=>allowVoiceAction({id:'p1',host:false},'block','p2',allowed),/oda sahibi/);
 assert.throws(()=>allowVoiceAction({id:'p0',host:true},'block','p0',allowed),/Geçersiz/);
 assert.throws(()=>allowVoiceAction({id:'p0',host:true},'block','other-room',allowed),/Geçersiz/);
 assert.doesNotThrow(()=>allowVoiceAction({id:'p0',host:true},'block','p2',allowed));
 assert.doesNotThrow(()=>allowVoiceAction({id:'p0',host:true},'unblock','p2',allowed));
});
test('Public snapshot never discloses session IDs or lease tokens',()=>{
 const state={revision:3,blocked:['p2'],members:{
  p0:{name:'Ada',lease:'private-lease-123',publisher:{sessionId:'secret-session',ready:true,muted:false,serial:4}},
  p1:{name:'Mert',lease:'other-lease',publisher:null},
  p2:{name:'Selim',lease:'another-lease',publisher:null}
 }};
 const owner=publicVoice(state,'p0',true,'private-lease-123');
 assert.equal(owner.joined,true);
 assert.equal(owner.peers.length,2);
 assert.deepEqual(owner.blockedIds,['p2']);
 assert.deepEqual(owner.peers[0],{id:'p0',name:'Ada',hasAudio:true,muted:false,pubVersion:4});
 const outsider=publicVoice(state,'p1',false,'wrong-lease');
 assert.equal(outsider.joined,false);
 assert.deepEqual(outsider.blockedIds,[]);
 assert.ok(!JSON.stringify(owner).includes('private-lease-123'));
 assert.ok(!JSON.stringify(owner).includes('secret-session'));
});
