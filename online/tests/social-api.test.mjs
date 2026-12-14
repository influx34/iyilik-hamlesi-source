import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {handleAccountRequest} from '../account-api.mjs';
import {sessionCookie,tokenHash} from '../account-security.mjs';

class D1{
 constructor(){this.sql=new DatabaseSync(':memory:');this.sql.exec('PRAGMA foreign_keys=ON');const root=new URL('../migrations/',import.meta.url);for(const f of readdirSync(root).filter(n=>n.endsWith('.sql')).sort())this.sql.exec(readFileSync(new URL(f,root),'utf8'));}
 prepare(sql){const s=this.sql.prepare(sql);return {bind:(...a)=>({first:async()=>s.get(...a)||null,all:async()=>({results:s.all(...a)}),run:async()=>({meta:{changes:Number(s.run(...a).changes)}})})};}
 async batch(items){this.sql.exec('BEGIN');try{const results=[];for(const s of items)results.push(await s.run());this.sql.exec('COMMIT');return results;}catch(e){this.sql.exec('ROLLBACK');throw e;}}
}
async function fixture(){
 const db=new D1(),cookies={};
 for(const [i,name] of ['Deniz','Ece','Selin','Onaysiz'].entries()){
  const id='user-'+name,token=String(i+1).repeat(64),stamp=Date.now();
  db.sql.prepare('INSERT INTO accounts(id,username,username_key,email,email_key,password_hash,password_algorithm,email_verified_at,avatar_id,total_exp,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,name,name.toLocaleLowerCase('tr-TR'),name+'@private.invalid',(name+'@private.invalid').toLowerCase(),'private-password-hash','scrypt',name==='Onaysiz'?null:stamp,i+1,'26',stamp,stamp);
  db.sql.prepare('INSERT INTO account_sessions(token_hash,account_id,created_at,expires_at) VALUES(?,?,?,?)').run(await tokenHash(token),id,stamp,stamp+1000000);
  cookies[name]=sessionCookie(token).split(';')[0];
 }
 const actor={accountId:'user-Deniz',status:'waiting',full:false,accountIds:['user-Deniz']},checks=[];
 const env={ACCOUNTS_DB:db,GAMES:{getByName(){return {async fetch(r){checks.push(r);return r.url.endsWith('/lookup')?new Response(JSON.stringify({joinable:true})):new Response(JSON.stringify(actor));}};}}};
 return {db,env,actor,checks,cookies,async call(path,user='Deniz',body,origin='https://game.invalid'){
  const method=body===undefined?'GET':'POST';const r=await handleAccountRequest(new Request('https://game.invalid/api/account/'+path,{method,headers:{...(user?{cookie:cookies[user]}:{}),'cf-connecting-ip':'192.0.2.4',...(method==='POST'?{origin,'content-type':'application/json'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
  return {status:r.status,data:await r.json()};
 },close(){db.sql.close();}};
}
async function befriend(f){await f.call('social/request','Deniz',{username:'Ece'});await f.call('social/respond','Ece',{username:'Deniz',accept:true});}
const invite={username:'Ece',code:'ABC234',token:'a'.repeat(64)};

test('public profiles expose progression, stats and history but no email, internal IDs, credentials or legal/session data',async()=>{
 const f=await fixture();try{
  f.db.sql.exec("INSERT INTO completed_games VALUES('g1','ABC234',1,2,0,2); INSERT INTO account_game_results VALUES('g1','user-Ece',1,12,'5',2); INSERT INTO game_winners VALUES('g1','p0','user-Ece','registered');");
  const r=await f.call('profiles/Ece',null);assert.equal(r.status,200);assert.equal(r.data.profile.level,3);assert.equal(r.data.profile.wins,1);assert.equal(r.data.games[0].netDp,12);assert.deepEqual(r.data.games[0].winners,['Ece']);
  const serialized=JSON.stringify(r.data);for(const privateField of ['private.invalid','password','user-Ece','token','email','usernameChangeAvailableAt'])assert.ok(!serialized.includes(privateField),privateField);
  assert.equal(r.data.canAddFriend,false);assert.equal((await f.call('profiles/Onaysiz')).status,404);assert.equal((await f.call('profiles/Ece','Ece')).data.relationship,'self');
 }finally{f.close();}
});
test('friend requests are reciprocal, deduplicated and require recipient acceptance',async()=>{
 const f=await fixture();try{
  assert.equal((await f.call('social/request',null,{username:'Ece'})).status,401);
  assert.equal((await f.call('social/request','Deniz',{username:'Deniz'})).status,400);
  assert.equal((await f.call('social/request','Deniz',{username:'Ece'})).status,200);
  await f.call('social/request','Deniz',{username:'Ece'});assert.equal(f.db.sql.prepare('SELECT COUNT(*) AS n FROM friendships').get().n,1);
  assert.equal((await f.call('social')).data.outgoing[0].username,'Ece');assert.equal((await f.call('social','Ece')).data.incoming[0].username,'Deniz');
  assert.equal((await f.call('profiles/Ece')).data.relationship,'outgoing');assert.equal((await f.call('profiles/Deniz','Ece')).data.relationship,'incoming');
  assert.equal((await f.call('social/respond','Deniz',{username:'Ece',accept:true})).status,409);
  assert.equal((await f.call('social/respond','Selin',{username:'Deniz',accept:true})).status,409);
  await f.call('social/respond','Ece',{username:'Deniz',accept:true});
  assert.equal((await f.call('social')).data.friends[0].username,'Ece');assert.equal((await f.call('social','Ece')).data.friends[0].username,'Deniz');assert.equal((await f.call('profiles/Ece')).data.relationship,'friends');
  await f.call('social/request','Ece',{username:'Deniz'});assert.equal((await f.call('social')).data.friends.length,1);
 }finally{f.close();}
});
test('requests can be rejected or cancelled without creating friends',async()=>{
 const f=await fixture();try{
  await f.call('social/request','Deniz',{username:'Ece'});await f.call('social/respond','Ece',{username:'Deniz',accept:false});
  assert.deepEqual((await f.call('social')).data.outgoing,[]);
  await f.call('social/request','Deniz',{username:'Ece'});await f.call('social/remove','Deniz',{username:'Ece'});
  assert.deepEqual((await f.call('social','Ece')).data.incoming,[]);
 }finally{f.close();}
});
test('room invitations require friendship and a verified account seat in a waiting room with space',async()=>{
 const f=await fixture();try{
  assert.equal((await f.call('social/invite','Deniz',invite)).status,403);await befriend(f);
  f.actor.accountId='user-Selin';assert.equal((await f.call('social/invite','Deniz',invite)).status,403);
  f.actor.accountId='user-Deniz';f.actor.status='playing';assert.equal((await f.call('social/invite','Deniz',invite)).status,409);
  f.actor.status='waiting';f.actor.full=true;assert.equal((await f.call('social/invite','Deniz',invite)).status,409);
  f.actor.full=false;f.actor.accountIds.push('user-Ece');assert.equal((await f.call('social/invite','Deniz',invite)).status,409);f.actor.accountIds.pop();
  assert.equal((await f.call('social/invite','Deniz',{...invite,token:'forged'})).status,400);
  assert.equal((await f.call('social/invite','Deniz',invite)).status,200);assert.equal(f.checks.at(-1).headers.get('authorization'),'Bearer '+invite.token);
  await f.call('social/invite','Deniz',invite);const inbox=(await f.call('social','Ece')).data.invitations;assert.equal(inbox.length,1);assert.equal(inbox[0].sender.username,'Deniz');
  const serialized=JSON.stringify(inbox);assert.ok(!serialized.includes(invite.token)&&!serialized.includes('private.invalid')&&!serialized.includes('user-Deniz'));
  assert.deepEqual((await f.call('social','Selin')).data.invitations,[]);
 }finally{f.close();}
});
test('only the recipient can accept invitations; expiration and full/started rooms are handled',async()=>{
 const f=await fixture();try{
  await befriend(f);await f.call('social/invite','Deniz',invite);const id=(await f.call('social','Ece')).data.invitations[0].id;
  assert.equal((await f.call('social/invitation','Selin',{id,accept:true})).status,410);
  const success=await f.call('social/invitation','Ece',{id,accept:true});assert.equal(success.data.code,'ABC234');assert.ok(f.checks.at(-1).url.endsWith('/lookup'));
  assert.equal((await f.call('social','Ece')).data.invitations.length,0);assert.equal((await f.call('social/invitation','Ece',{id,accept:true})).status,410);
  await f.call('social/invite','Deniz',invite);const next=(await f.call('social','Ece')).data.invitations[0].id;
  f.env.GAMES.getByName=()=>({fetch:async()=>new Response(JSON.stringify({error:'Oda dolu.'}),{status:409})});
  assert.equal((await f.call('social/invitation','Ece',{id:next,accept:true})).data.error,'Oda dolu.');
  f.db.sql.prepare('UPDATE friend_invitations SET expires_at=?,created_at=?').run(Date.now()-1,Date.now()-1000);
  assert.equal((await f.call('social','Ece')).data.invitations.length,0);assert.equal((await f.call('social/invitation','Ece',{id:next,accept:true})).status,410);
 }finally{f.close();}
});
test('removing friendships revokes invitations and deletion cascades social records',async()=>{
 const f=await fixture();try{
  await befriend(f);await f.call('social/invite','Deniz',invite);await f.call('social/remove','Ece',{username:'Deniz'});
  assert.equal((await f.call('social')).data.friends.length,0);assert.equal((await f.call('social','Ece')).data.invitations.length,0);
  await befriend(f);await f.call('social/invite','Deniz',invite);f.db.sql.exec("DELETE FROM accounts WHERE id='user-Ece'");
  assert.equal(f.db.sql.prepare('SELECT COUNT(*) AS n FROM friendships').get().n,0);assert.equal(f.db.sql.prepare('SELECT COUNT(*) AS n FROM friend_invitations').get().n,0);
 }finally{f.close();}
});
test('social actions reject cross-origin writes, invalid payloads and revoked sessions',async()=>{
 const f=await fixture();try{
  assert.equal((await f.call('social/request','Deniz',{username:'Ece'},'https://attacker.invalid')).status,403);
  assert.equal((await f.call('social/request','Deniz',{username:'<script>'})).status,400);
  f.db.sql.exec("DELETE FROM account_sessions WHERE account_id='user-Deniz'");assert.equal((await f.call('social')).status,401);
 }finally{f.close();}
});
