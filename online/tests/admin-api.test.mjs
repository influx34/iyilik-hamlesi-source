import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {handleAccountRequest,verifiedGameIdentity} from '../account-api.mjs';
import {sessionCookie,tokenHash} from '../account-security.mjs';
import {emailFingerprint} from '../staff-policy.mjs';
import {GAME_SERVICES} from '../game-router.mjs';
class D1{
 constructor(){this.sql=new DatabaseSync(':memory:');this.sql.exec('PRAGMA foreign_keys=ON');const root=new URL('../migrations/',import.meta.url);for(const f of readdirSync(root).filter(n=>n.endsWith('.sql')).sort())this.sql.exec(readFileSync(new URL(f,root),'utf8'));}
 prepare(sql){const s=this.sql.prepare(sql);return {bind:(...a)=>({first:async()=>s.get(...a)||null,all:async()=>({results:s.all(...a)}),run:async()=>{const before=this.sql.prepare('SELECT total_changes() AS n').get().n;s.run(...a);return {meta:{changes:this.sql.prepare('SELECT total_changes() AS n').get().n-before}};}})};}
 async batch(items){this.sql.exec('BEGIN');try{const out=[];for(const s of items)out.push(await s.run());this.sql.exec('COMMIT');return out;}catch(e){this.sql.exec('ROLLBACK');throw e;}}
}
async function fixture(){const db=new D1(),cookies={},requests=[];
for(const [i,name] of ['Founder','Player','Admin','Moderator'].entries()){
 const token=String(i+1).repeat(64),stamp=Date.now();
 db.sql.prepare('INSERT INTO accounts(id,username,username_key,email,email_key,password_hash,password_algorithm,email_verified_at,avatar_id,total_exp,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(name,name,name.toLowerCase(),name+'@private.invalid',name.toLowerCase()+'@private.invalid','private-hash','scrypt',stamp,1,'0',stamp,stamp);
 db.sql.prepare('INSERT INTO account_sessions VALUES(?,?,?,?,NULL)').run(await tokenHash(token),name,stamp,stamp+1000000);cookies[name]=sessionCookie(token).split(';')[0];
}
db.sql.exec("INSERT INTO account_admins VALUES('Founder','founder'),('Admin','admin'),('Moderator','moderator')");
const env={EMAIL_BLOCK_HMAC_KEY:'test-only-hmac-key-with-at-least-32-characters',ACCOUNTS_DB:db,GAMES:{getByName(){return {async fetch(r){requests.push({path:new URL(r.url).pathname,body:await r.json()});return Response.json(r.url.endsWith('/rooms')?{rooms:[]}:{ok:true});}};}}};
return {db,requests,env,cookies,async call(path,user='Founder',body,origin='https://game.invalid'){
 const r=await handleAccountRequest(new Request('https://game.invalid/api/account/'+path,{method:body===undefined?'GET':'POST',headers:{...(user?{cookie:cookies[user]}:{}),...(body===undefined?{}:{origin,'content-type':'application/json'}),'cf-connecting-ip':'192.0.2.2'},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);return {status:r.status,data:await r.json()};},close(){db.sql.close();}};}
test('admin routes require verified server-side role; headers or payload cannot elevate a player',async()=>{const f=await fixture();try{
assert.equal((await f.call('admin/me',null)).status,401);assert.equal((await f.call('admin/me','Player')).status,403);
assert.equal((await f.call('admin/user','Player',{id:'Player',action:'restore',role:'founder',reason:'forged'})).status,403);
assert.equal((await f.call('admin/me')).data.role,'founder');assert.equal((await f.call('me')).data.account.role,'founder');
const identity=await verifiedGameIdentity(new Request('https://game.invalid',{headers:{cookie:f.cookies.Founder}}),f.env);assert.equal(identity.id,'Founder');
assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'warn',reason:'x'},'https://evil.invalid')).status,403);
}finally{f.close();}});
test('warnings reach only their recipient; moderation is audited and protects admins',async()=>{const f=await fixture();try{
assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'warn',reason:'Lütfen saygılı yaz.'})).status,200);
assert.equal((await f.call('notices','Player')).data.notices.length,1);assert.equal((await f.call('notices')).data.notices.length,0);
assert.equal((await f.call('admin/user','Founder',{id:'Founder',action:'suspend',hours:24,reason:'x'})).status,403);
assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'mute',hours:0,reason:'x'})).status,400);
assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'mute',hours:24,reason:'x'})).status,200);
assert.ok(f.db.sql.prepare("SELECT muted_until FROM account_moderation WHERE account_id='Player'").get().muted_until>Date.now());
assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'suspend',hours:24,reason:'x'})).status,200);
assert.equal((await f.call('me','Player')).data.authenticated,false);
assert.equal(f.db.sql.prepare("SELECT COUNT(*) AS n FROM account_sessions WHERE account_id='Player'").get().n,0);
assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'restore',reason:'x'})).status,200);
assert.equal(f.db.sql.prepare("SELECT COUNT(*) AS n FROM admin_audit").get().n,4);
}finally{f.close();}});
test('database failure rolls back moderation and audit together',async()=>{const f=await fixture();try{
f.db.sql.exec("CREATE TRIGGER reject_audit BEFORE INSERT ON admin_audit BEGIN SELECT RAISE(ABORT,'test'); END");
assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'suspend',hours:24,reason:'test'})).status,500);
assert.equal(f.db.sql.prepare('SELECT COUNT(*) AS n FROM account_moderation').get().n,0);
assert.equal(f.db.sql.prepare("SELECT COUNT(*) AS n FROM account_sessions WHERE account_id='Player'").get().n,1);
}finally{f.close();}});

test('administrative room directory fans out only after server-side staff authorization',async()=>{const f=await fixture();try{
 assert.equal((await f.call('admin/rooms',null)).status,401);assert.equal((await f.call('admin/rooms','Player')).status,403);assert.equal(f.requests.length,0);
 assert.equal((await f.call('admin/rooms','Moderator')).status,200);assert.equal(f.requests.length,GAME_SERVICES.length);
}finally{f.close();}});

test('committed suspension promptly refreshes room access and forced renames sync canonical identity',async()=>{const f=await fixture();try{
 assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'username',username:'Renamed',reason:'Name correction'})).status,200);
 assert.ok(f.requests.some(request=>request.path==='/api/internal/account-identity'&&request.body.accountId==='Player'&&request.body.username==='Renamed'));
 assert.equal(f.db.sql.prepare("SELECT username FROM accounts WHERE id='Player'").get().username,'Renamed');
 assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'suspend',hours:24,reason:'Test suspension'})).status,200);
 assert.ok(f.requests.some(request=>request.path==='/api/internal/admin/refresh-accounts'));
 assert.equal(f.db.sql.prepare("SELECT COUNT(*) AS n FROM account_sessions WHERE account_id='Player'").get().n,0);
}finally{f.close();}});
test('reports require a user, validate evidence, are rate limited and resolve with audit',async()=>{const f=await fixture();try{
assert.equal((await f.call('report',null,{reason:'x'})).status,401);
assert.equal((await f.call('report','Player',{reason:'x',roomCode:'invalid'})).status,400);
const r=await f.call('report','Player',{username:'Founder',reason:'Oyun dondu.',message_text:'forged'});assert.equal(r.status,201);
const report=(await f.call('admin/reports')).data.reports[0];assert.equal(report.message_text,null);assert.equal(report.target,'Founder');
assert.equal((await f.call('admin/report','Founder',{id:r.data.id,status:'resolved',reason:'Çözüldü.'})).status,200);
assert.equal((await f.call('admin/reports')).data.reports[0].resolution,'Çözüldü.');
for(let i=0;i<3;i++)await f.call('report','Player',{reason:'Test'});
assert.equal((await f.call('report','Player',{reason:'Test'})).status,429);
}finally{f.close();}});
test('announcements respect schedule; search does not expose passwords; room operations record intent and result',async()=>{const f=await fixture();try{
const stamp=Date.now();for(const startsAt of [stamp-10000,stamp+100000])assert.equal((await f.call('admin/announcement','Founder',{title:'Duyuru',body:'Merhaba <script>',startsAt,endsAt:stamp+200000,reason:'Etkinlik'})).status,200);
assert.equal((await f.call('announcements',null)).data.announcements.length,1);
const users=await f.call('admin/users?q=player@private.invalid');assert.equal(users.data.users.length,1);assert.ok(!JSON.stringify(users).includes('private-hash'));
assert.equal((await f.call('admin/room','Founder',{code:'ABC234',action:'close',reason:'Sorunlu oda'})).status,200);
assert.ok(f.requests.some(r=>r.path==='/api/internal/admin/close'));const log=(await f.call('admin/audit')).data.audit;assert.ok(log.some(r=>r.action==='room-intent'));assert.ok(log.some(r=>r.action==='room-success'));
}finally{f.close();}});

test('message report attribution is authoritative and tolerates guest, legacy or deleted authors',async()=>{const f=await fixture();try{
 for(const accountId of ['Admin',null,'deleted-account']){
  f.env.GAMES={getByName(){return {async fetch(){return Response.json({id:'message',text:'Actual evidence',accountId});}};}};
  const result=await f.call('report','Player',{username:'Founder',roomCode:'ABC234',messageId:'message',reason:'Test evidence'});
  assert.equal(result.status,201);
  const stored=f.db.sql.prepare('SELECT target_id,message_text FROM player_reports WHERE id=?').get(result.data.id);
  assert.equal(stored.target_id,accountId==='Admin'?'Admin':null);assert.equal(stored.message_text,'Actual evidence');
 }
}finally{f.close();}});

test('role permission matrix rejects forged requests, including hidden destructive actions',async()=>{const f=await fixture();try{
 for(const user of ['Admin','Moderator','Player'])for(const action of ['role','delete'])assert.equal((await f.call('admin/user',user,{id:'Player',action,role:'admin',confirm:true,confirmUsername:'Player',reason:'Test'})).status,403,user+action);
 for(const path of ['audit','blocked'])assert.equal((await f.call('admin/'+path,'Moderator')).status,403,path);
 assert.equal((await f.call('admin/announcement','Moderator',{title:'x',body:'x',reason:'Test'})).status,403);
 assert.equal((await f.call('admin/room','Moderator',{code:'ABC234',action:'close',reason:'Test'})).status,403);
 assert.equal((await f.call('admin/user','Moderator',{id:'Player',action:'suspend',hours:24,reason:'Test'})).status,403);
 assert.equal((await f.call('admin/user','Moderator',{id:'Player',action:'mute',hours:24,reason:'Test'})).status,200);
 assert.equal((await f.call('admin/room','Moderator',{code:'ABC234',action:'kick',playerId:'p1',reason:'Test'})).status,200);
 assert.equal((await f.call('admin/user','Admin',{id:'Player',action:'suspend',hours:24,reason:'Test'})).status,200);
 assert.equal((await f.call('admin/blocked','Admin')).status,403);
 assert.equal((await f.call('admin/unblock','Admin',{id:'x',reason:'Test'})).status,403);
}finally{f.close();}});

test('founder can assign and revoke staff, while founder and own account are protected',async()=>{const f=await fixture();try{
 for(const role of ['moderator','admin','player']){assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'role',role,reason:'Ekip değişikliği'})).status,200);assert.equal(f.db.sql.prepare("SELECT role FROM account_admins WHERE account_id='Player'").get()?.role||'player',role);}
 assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'role',role:'founder',reason:'Test'})).status,400);
 assert.equal((await f.call('admin/user','Founder',{id:'Founder',action:'role',role:'player',reason:'Test'})).status,403);
 assert.equal((await f.call('admin/user','Founder',{id:'Founder',action:'delete',confirm:true,confirmUsername:'Founder',reason:'Test'})).status,403);
 assert.throws(()=>f.db.sql.exec("DELETE FROM accounts WHERE id='Founder'"),/founder_protected/);
 assert.throws(()=>f.db.sql.exec("UPDATE account_admins SET role='admin' WHERE account_id='Founder'"),/founder_protected/);
 assert.equal(f.db.sql.prepare("SELECT COUNT(*) AS n FROM admin_audit WHERE action='role-change'").get().n,3);
}finally{f.close();}});

test('permanent deletion requires exact confirmation and atomically blocks normalized email, revokes sessions and cascades history',async()=>{const f=await fixture();try{
 const input={id:'Player',action:'delete',reason:'Test hesabı'};
 assert.equal((await f.call('admin/user','Founder',input)).status,400);
 assert.equal((await f.call('admin/user','Founder',{...input,confirm:true,confirmUsername:'player'})).status,400);
 f.db.sql.exec("INSERT INTO player_reports(id,reporter_id,target_id,reason,created_at,updated_at) VALUES('report','Player','Player','test',1,1)");
 assert.equal((await f.call('admin/user','Founder',{...input,confirm:true,confirmUsername:'Player'})).status,200);
 assert.equal(f.db.sql.prepare("SELECT id FROM accounts WHERE id='Player'").get(),undefined);
 assert.equal(f.db.sql.prepare("SELECT COUNT(*) AS n FROM account_sessions WHERE account_id='Player'").get().n,0);
 assert.ok(f.db.sql.prepare("SELECT account_id FROM deleted_accounts WHERE account_id='Player'").get());
 assert.equal(f.db.sql.prepare("SELECT target_id FROM player_reports WHERE id='report'").get().target_id,null);
 const block=f.db.sql.prepare('SELECT * FROM blocked_emails').get();assert.equal(block.fingerprint,await emailFingerprint(f.env,'player@private.invalid'));assert.ok(!JSON.stringify(block).includes('private.invalid'));
 assert.equal((await f.call('me','Player')).data.authenticated,false);assert.ok(f.requests.some(r=>r.path.endsWith('refresh-accounts')));
 f.env.ACCOUNT_MAILER_SHARED_SECRET='test-mailer-secret-at-least-32-characters';f.env.ACCOUNT_MAILER={fetch:async()=>new Response(null,{status:204})};
 const registration={username:'NewPlayer',email:'  PLAYER@private.invalid  ',password:'New_safe_password_2026!',avatarId:1,kvkkAcknowledged:true,privacyAccepted:true};
 assert.equal((await f.call('register',null,registration)).status,403);
 const list=(await f.call('admin/blocked')).data.blocked;assert.equal(list.length,1);assert.ok(!JSON.stringify(list).includes(block.fingerprint));
 assert.equal((await f.call('admin/unblock','Founder',{id:block.id,reason:'Engel kaldırıldı'})).status,200);
 assert.equal((await f.call('register',null,registration)).status,202);
}finally{f.close();}});

test('failed deletion audit rolls back account, email block and session changes',async()=>{const f=await fixture();try{
 f.db.sql.exec("CREATE TRIGGER fail_delete_audit BEFORE INSERT ON admin_audit BEGIN SELECT RAISE(ABORT,'test'); END");
 assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'delete',confirm:true,confirmUsername:'Player',reason:'Test'})).status,500);
 assert.ok(f.db.sql.prepare("SELECT id FROM accounts WHERE id='Player'").get());assert.equal(f.db.sql.prepare('SELECT COUNT(*) AS n FROM blocked_emails').get().n,0);
 assert.equal((await f.call('me','Player')).data.authenticated,true);
}finally{f.close();}});

test('email-block key is required and different keys do not expose a raw email hash',async()=>{const f=await fixture();try{
 const a=await emailFingerprint(f.env,'player@private.invalid'),b=await emailFingerprint({...f.env,EMAIL_BLOCK_HMAC_KEY:'a-different-test-secret-with-32-characters'},'player@private.invalid');assert.notEqual(a,b);
 delete f.env.EMAIL_BLOCK_HMAC_KEY;
 assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'delete',confirm:true,confirmUsername:'Player',reason:'Test'})).status,503);
 assert.ok(f.db.sql.prepare("SELECT id FROM accounts WHERE id='Player'").get());
}finally{f.close();}});

test('team directory lists only current staff in role order and respects access and revocation',async()=>{const f=await fixture();try{
 assert.equal((await f.call('admin/team',null)).status,401);
 assert.equal((await f.call('admin/team','Player')).status,403);
 for(const viewer of ['Founder','Admin','Moderator']){
  const r=await f.call('admin/team',viewer);assert.equal(r.status,200);
  assert.deepEqual(r.data.team.map(p=>p.role),['founder','admin','moderator']);
  assert.ok(!r.data.team.some(p=>p.username==='Player'));
  assert.ok(!JSON.stringify(r.data).includes('private.invalid'));assert.ok(!JSON.stringify(r.data).includes('private-hash'));
 }
 assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'role',role:'moderator',reason:'Ekip listesi testi'})).status,200);
 assert.equal((await f.call('admin/team')).data.team.length,4);
 assert.equal((await f.call('admin/user','Founder',{id:'Player',action:'role',role:'player',reason:'Ekipten çıkarma testi'})).status,200);
 assert.equal((await f.call('admin/team')).data.team.length,3);
}finally{f.close();}});

test('notification counts are staff-only and read state belongs to each account',async()=>{const f=await fixture();try{
 const stamp=Date.now();f.db.sql.prepare("INSERT INTO player_reports(id,reporter_id,reason,created_at,updated_at) VALUES('n1','Player','test',?,?)").run(stamp,stamp);
 f.db.sql.prepare("INSERT INTO announcements VALUES('a1','test','body',?,?,?,?)").run(stamp-100,stamp+100000,stamp-100,stamp-100);
 assert.equal((await f.call('admin/notifications',null)).status,401);assert.equal((await f.call('admin/notifications','Player')).status,403);
 for(const user of ['Founder','Admin','Moderator'])assert.deepEqual((await f.call('admin/notifications',user)).data,{reports:1,announcements:1,total:2});
 assert.deepEqual((await f.call('admin/notifications','Founder',{kind:'reports',items:[{id:'n1',revision:stamp}]})).data,{reports:0,announcements:1,total:1});
 assert.equal((await f.call('admin/notifications','Admin')).data.reports,1);
 assert.equal((await f.call('admin/notifications','Player',{kind:'reports',items:[{id:'n1',revision:stamp}]})).status,403);
 assert.equal((await f.call('admin/notifications','Founder',{kind:'reports',items:[{id:'n1',revision:stamp}]},'https://evil.invalid')).status,403);
 assert.equal((await f.call('admin/notifications','Founder',{kind:'other',items:[]})).status,400);
}finally{f.close();}});

test('acknowledgements cannot swallow new reports or newer announcement revisions',async()=>{const f=await fixture();try{
 const stamp=Date.now();for(const id of ['n1','n2'])f.db.sql.prepare("INSERT INTO player_reports(id,reason,created_at,updated_at) VALUES(?,'test',?,?)").run(id,stamp,stamp);
 assert.equal((await f.call('admin/notifications','Founder',{kind:'reports',items:[{id:'n1',revision:stamp}]})).data.reports,1);
 assert.equal((await f.call('admin/notifications','Founder',{kind:'reports',items:[{id:'n2',revision:stamp+99999}]})).data.reports,1);
 f.db.sql.prepare("INSERT INTO announcements VALUES('a1','test','body',?,?,?,?)").run(stamp-100,stamp+100000,stamp-100,stamp-100);
 f.db.sql.prepare("UPDATE announcements SET updated_at=? WHERE id='a1'").run(stamp);
 assert.equal((await f.call('admin/notifications','Founder',{kind:'announcements',items:[{id:'a1',revision:stamp-100}]})).data.announcements,1);
 assert.equal((await f.call('admin/notifications','Founder',{kind:'announcements',items:[{id:'a1',revision:stamp}]})).data.announcements,0);
 f.db.sql.prepare("UPDATE announcements SET updated_at=? WHERE id='a1'").run(stamp+1);
 assert.equal((await f.call('admin/notifications')).data.announcements,1);
}finally{f.close();}});

test('future and expired announcements and resolved reports do not count; moderators read published announcements without editing',async()=>{const f=await fixture();try{
 const stamp=Date.now();for(const [id,start,end]of [['past',stamp-10000,stamp-1],['future',stamp+100000,stamp+200000],['active',stamp-10,stamp+100000]])f.db.sql.prepare('INSERT INTO announcements VALUES(?,?,?,?,?,?,?)').run(id,id,'test',start,end,stamp-10000,stamp-10000);
 f.db.sql.exec("INSERT INTO player_reports(id,reason,status,created_at,updated_at) VALUES('done','test','resolved',1,1)");
 assert.deepEqual((await f.call('admin/notifications')).data,{reports:0,announcements:1,total:1});
 const list=await f.call('admin/announcements','Moderator');assert.equal(list.status,200);assert.deepEqual(list.data.announcements.map(x=>x.id),['active']);
 assert.equal((await f.call('admin/announcement','Moderator',{id:'active',remove:true,reason:'not allowed'})).status,403);
 await f.call('admin/notifications','Founder',{kind:'announcements',items:[{id:'future',revision:stamp+100000}]});
 assert.equal(f.db.sql.prepare("SELECT COUNT(*) AS n FROM staff_notification_reads WHERE item_id='future'").get().n,0);
}finally{f.close();}});

test('only a warning recipient can acknowledge it; the first read timestamp persists in history',async()=>{const f=await fixture();try{
 await f.call('admin/user','Founder',{id:'Player',action:'warn',reason:'Okuma testi'});
 const warning=(await f.call('notices','Player')).data.notices[0];assert.ok(warning.id);
 assert.equal((await f.call('notices/read',null,{id:warning.id})).status,401);
 assert.equal((await f.call('notices/read','Admin',{id:warning.id})).status,404);
 assert.equal((await f.call('notices/read','Player',{id:'missing'})).status,404);
 assert.equal((await f.call('notices/read','Player',{id:warning.id},'https://evil.invalid')).status,403);
 assert.equal((await f.call('notices','Player')).data.notices.length,1);
 const start=Date.now(),read=await f.call('notices/read','Player',{id:warning.id,readAt:1});
 assert.equal(read.status,200);assert.ok(read.data.readAt>=start);assert.ok(read.data.readAt<=Date.now());
 assert.equal((await f.call('notices','Player')).data.notices.length,0);
 const repeat=await f.call('notices/read','Player',{id:warning.id});assert.equal(repeat.data.readAt,read.data.readAt);
 const audit=(await f.call('admin/audit')).data.audit.find(a=>a.id===warning.id);assert.equal(audit.reason,'Okuma testi');assert.equal(audit.warning_read_at,read.data.readAt);assert.equal(audit.created_at,warning.created_at);
 await f.call('admin/user','Founder',{id:'Player',action:'warn',reason:'Yeni uyarı'});
 assert.equal((await f.call('notices','Player')).data.notices[0].reason,'Yeni uyarı');
}finally{f.close();}});

test('viewing a warning never acknowledges it, and failed receipt writes keep it unread',async()=>{const f=await fixture();try{
 await f.call('admin/user','Founder',{id:'Player',action:'warn',reason:'Hata testi'});
 const warning=(await f.call('notices','Player')).data.notices[0];
 assert.equal((await f.call('notices','Player')).data.notices.length,1);
 assert.equal(f.db.sql.prepare('SELECT COUNT(*) AS n FROM account_warning_reads').get().n,0);
 f.db.sql.exec("CREATE TRIGGER reject_warning_receipt BEFORE INSERT ON account_warning_reads BEGIN SELECT RAISE(ABORT,'test'); END");
 assert.equal((await f.call('notices/read','Player',{id:warning.id})).status,500);
 assert.equal((await f.call('notices','Player')).data.notices.length,1);
 assert.equal((await f.call('admin/audit')).data.audit.find(a=>a.id===warning.id).warning_read_at,null);
}finally{f.close();}});

