import {staffNotifications} from './staff-notifications.mjs';
import {canStaff,emailFingerprint} from './staff-policy.mjs';
import {canonicalUsername} from './account-security.mjs';
import {adminGameRequest,broadcastGameRequest} from './game-router.mjs';
export const adminRole=async(db,id)=>(await db.prepare('SELECT role FROM account_admins WHERE account_id=?').bind(id).first())?.role||null;
export async function moderation(db,id){
 return await db.prepare('SELECT suspended_until,muted_until,reason FROM account_moderation WHERE account_id=?').bind(id).first();
}
export async function adminRequest(request,env,s){
 const {query:q,response:json,error,requireUser,bodyJSON,historyFor,rateLimit}=s;
 const db=env.ACCOUNTS_DB,url=new URL(request.url),path=url.pathname,method=request.method;
 const publicPath='/api/account/announcements',reportPath='/api/account/report';
 if(!path.startsWith('/api/account/admin/')&&path!==publicPath&&path!==reportPath&&path!=='/api/account/notices'&&path!=='/api/account/notices/read')return null;
 const rows=async(sql,...args)=>(await q(db,sql,...args).all()).results||[];
 const text=(v,max=500)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw error('Metni ve uzunluğunu kontrol et.');return v.trim();};
 if(path===publicPath&&method==='GET')return json({announcements:await rows('SELECT id,title,body,starts_at,ends_at FROM announcements WHERE starts_at<=? AND ends_at>? ORDER BY starts_at DESC LIMIT 10',Date.now(),Date.now())});
 const user=await requireUser(request,db);
 if(path==='/api/account/notices'&&method==='GET')return json({notices:await rows("SELECT a.id,a.reason,a.created_at FROM admin_audit a LEFT JOIN account_warning_reads r ON r.warning_id=a.id WHERE a.target=? AND a.action='warn' AND r.warning_id IS NULL ORDER BY a.created_at DESC,a.id DESC LIMIT 10",user.id)});
 if(path==='/api/account/notices/read'&&method==='POST'){
  const id=text((await bodyJSON(request)).id,64);
  const warning=await q(db,"SELECT id FROM admin_audit WHERE id=? AND target=? AND action='warn'",id,user.id).first();
  if(!warning)throw error('Bildirim bulunamadı.',404);
  await q(db,"INSERT OR IGNORE INTO account_warning_reads(warning_id,read_at) SELECT id,? FROM admin_audit WHERE id=? AND target=? AND action='warn'",Date.now(),id,user.id).run();
  const receipt=await q(db,'SELECT read_at FROM account_warning_reads WHERE warning_id=?',id).first();
  return json({ok:true,id,readAt:receipt.read_at});
 }
 if(path===reportPath&&method==='POST'){
  await rateLimit(request,db,'report');
  const input=await bodyJSON(request),reason=text(input.reason),stamp=Date.now();
  const code=String(input.roomCode||'').toUpperCase();
  if(code&&!/^[A-Z2-9]{6}$/.test(code))throw error('Geçersiz oda kodu.');
  let target=null,evidence=null;
  if(input.username&&!input.messageId){const k=canonicalUsername(input.username).usernameKey;target=await q(db,'SELECT id FROM accounts WHERE username_key=?',k).first();if(!target)throw error('Oyuncu bulunamadı.',404);}
  // Evidence comes from the room service, never from client-supplied message text.
  if(input.messageId){
   const res=await adminGameRequest(env,url.origin,'report-evidence',{code,reporterId:user.id,messageId:text(input.messageId,64)});
   if(!res.ok)throw error('Mesaj doğrulanamadı.',400);evidence=await res.json();
  }
  const id=crypto.randomUUID();
  // Evidence with an unknown/guest author must not inherit a client-supplied
  // accusation. A deleted author remains unknown without breaking the report.
  const targetId=evidence?evidence.accountId||null:target?.id||null;
  await q(db,'INSERT INTO player_reports(id,reporter_id,target_id,room_code,message_id,message_text,reason,created_at,updated_at) VALUES(?,?,(SELECT id FROM accounts WHERE id=?),?,?,?,?,?,?)',id,user.id,targetId,code||null,evidence?.id||null,evidence?.text||null,reason,stamp,stamp).run();
  return json({ok:true,id},201);
 }
 if(!path.startsWith('/api/account/admin/'))throw error('İşlem bulunamadı.',404);
 const role=await adminRole(db,user.id);if(!role)throw error('Yönetici yetkisi gerekiyor.',403);
 const op=path.slice('/api/account/admin/'.length);
 if(op==='notifications')return staffNotifications(request,db,user,{query:q,response:json,error,bodyJSON});
 const audit=(action,target,reason,details={})=>q(db,'INSERT INTO admin_audit(id,actor_id,action,target,reason,details,created_at) VALUES(?,?,?,?,?,?,?)',crypto.randomUUID(),user.id,action,target,reason,JSON.stringify(details),Date.now());
 const roomCall=async(action,input={})=>{
  const result=await adminGameRequest(env,url.origin,action,input);
  const data=await result.json();if(!result.ok)throw error(data.error||'Oda işlemi başarısız.',result.status);return data;
 };
 if(method==='GET'){
  if(op==='me')return json({username:user.username,role});
  if(!canStaff(role,op))throw error('Bu işlem için yetkin yok.',403);
  if(op==='blocked')return json({blocked:await rows('SELECT id,reason,created_at FROM blocked_emails ORDER BY created_at DESC LIMIT 100')});
  if(op==='overview'){
   const [counts,reports,rooms]=await Promise.all([q(db,'SELECT (SELECT COUNT(*) FROM accounts) AS users,(SELECT COUNT(DISTINCT game_id) FROM account_game_results) AS games').first(),q(db,"SELECT COUNT(*) AS open FROM player_reports WHERE status='open'").first(),roomCall('rooms')]);
   return json({...counts,openReports:reports.open,activeRooms:rooms.rooms.length});
  }
  if(op==='team')return json({team:await rows("SELECT a.id,a.username,a.avatar_id,a.email_verified_at,a.created_at,a.total_exp,r.role FROM account_admins r JOIN accounts a ON a.id=r.account_id ORDER BY CASE r.role WHEN 'founder' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,a.username_key")});
  if(op==='users'){
   const search=(url.searchParams.get('q')||'').trim().toLocaleLowerCase('tr-TR').slice(0,254);
   return json({users:await rows('SELECT a.id,a.username,a.email_verified_at,a.created_at,a.total_exp,r.role,m.suspended_until,m.muted_until,m.reason FROM accounts a LEFT JOIN account_admins r ON r.account_id=a.id LEFT JOIN account_moderation m ON m.account_id=a.id WHERE a.username_key LIKE ? OR a.email_key=? ORDER BY a.created_at DESC LIMIT 50','%'+search+'%',search)});
  }
  if(op==='history'){const id=text(url.searchParams.get('id'),64);return json(await historyFor(db,id));}
  if(op==='rooms')return json(await roomCall('rooms'));
  if(op==='reports')return json({reports:await rows('SELECT r.*,a.username AS reporter,t.username AS target FROM player_reports r LEFT JOIN accounts a ON a.id=r.reporter_id LEFT JOIN accounts t ON t.id=r.target_id ORDER BY r.created_at DESC LIMIT 100')});
  if(op==='announcements')return json({announcements:role==='moderator'?await rows('SELECT * FROM announcements WHERE starts_at<=? AND ends_at>? ORDER BY created_at DESC LIMIT 50',Date.now(),Date.now()):await rows('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 50')});
  if(op==='audit')return json({audit:await rows('SELECT l.*,a.username AS actor,r.read_at AS warning_read_at FROM admin_audit l LEFT JOIN accounts a ON a.id=l.actor_id LEFT JOIN account_warning_reads r ON r.warning_id=l.id ORDER BY l.created_at DESC LIMIT 100')});
 }
 if(method!=='POST')throw error('İşlem bulunamadı.',404);
 await rateLimit(request,db,'admin');
 const input=await bodyJSON(request),reason=text(input.reason),stamp=Date.now();
 if(!canStaff(role,op==='user'?input.action:op==='room'?input.action:op))throw error('Bu işlem için yetkin yok.',403);
 if(op==='unblock'){const id=text(input.id,64);if(!await q(db,'SELECT id FROM blocked_emails WHERE id=?',id).first())throw error('Engel kaydı bulunamadı.',404);await db.batch([q(db,'DELETE FROM blocked_emails WHERE id=?',id),audit('email-unblock',id,reason)]);return json({ok:true});}

 if(op==='user'){
  const id=text(input.id,64),target=await q(db,'SELECT id,username,email_key,email_verified_at FROM accounts WHERE id=?',id).first();
  if(!target)throw error('Oyuncu bulunamadı.',404);
  const targetRole=await adminRole(db,id),action=input.action;
  if(targetRole==='founder'||id===user.id)throw error('Kurucu veya kendi hesabın üzerinde bu işlem yapılamaz.',403);
  if(action==='role'){
   if(!['player','admin','moderator'].includes(input.role))throw error('Geçersiz rol. Kurucu rolü atanamaz.');
   if(input.role!=='player'&&!target.email_verified_at)throw error('Önce hesabın e-postası doğrulanmalı.');
   const change=input.role==='player'?q(db,'DELETE FROM account_admins WHERE account_id=?',id):q(db,'INSERT INTO account_admins(account_id,role) VALUES(?,?) ON CONFLICT(account_id) DO UPDATE SET role=excluded.role',id,input.role);
   await db.batch([change,audit('role-change',id,reason,{username:target.username,before:targetRole||'player',after:input.role})]);
   try{await roomCall('refresh-accounts');}catch{}
   return json({ok:true});
  }
  if(action==='delete'){
   if(input.confirm!==true||input.confirmUsername!==target.username)throw error('Silmek için oyuncunun kullanıcı adını aynen yaz ve kalıcı silmeyi onayla.');
   let fingerprint;try{fingerprint=await emailFingerprint(env,target.email_key);}catch(e){throw error(e.message,503);}
   const blockId=crypto.randomUUID();
   const result=await db.batch([
    q(db,'INSERT INTO blocked_emails(id,fingerprint,reason,created_at) SELECT ?,?,?,? FROM accounts WHERE id=? AND username=? ON CONFLICT(fingerprint) DO NOTHING',blockId,fingerprint,reason,stamp,id,target.username),
    q(db,'INSERT INTO admin_audit(id,actor_id,action,target,reason,details,created_at) VALUES(?,CASE WHEN EXISTS(SELECT 1 FROM accounts WHERE id=? AND username=?) THEN ? ELSE NULL END,?,?,?,?,?)',crypto.randomUUID(),id,target.username,user.id,'account-delete',id,reason,JSON.stringify({username:target.username,blockedEmail:true,blockId}),stamp),
    q(db,'DELETE FROM accounts WHERE id=? AND username=?',id,target.username)
   ]);
   if(Number(result[2]?.meta?.changes||0)<1)throw error('Hesap değişti; listeyi yenile.',409);
   try{await roomCall('refresh-accounts');}catch{/* Tombstones are retried on every room request/alarm. */}
   return json({ok:true,deleted:true});
  }
  if(targetRole)throw error('Ekip hesabına müdahale için önce yetkisini kaldır.',403);
  if(action==='username'){
   const {username,usernameKey}=canonicalUsername(input.username);
   if(await q(db,'SELECT id FROM accounts WHERE username_key=?',usernameKey).first())throw error('Kullanıcı adı kullanımda.',409);
   await db.batch([q(db,'UPDATE accounts SET username=?,username_key=?,updated_at=? WHERE id=?',username,usernameKey,stamp,id),audit(action,id,reason,{before:target.username,after:username})]);
   try{await broadcastGameRequest(env,new Request(url.origin+'/api/internal/account-identity',{method:'POST',body:JSON.stringify({accountId:id,username})}));}catch{/* Canonical identity is reconciled by room upkeep. */}
  }else if(action==='warn')await audit(action,id,reason).run();
  else if(['suspend','mute','restore'].includes(action)){
   const hours=Number(input.hours);if(action!=='restore'&&(!Number.isInteger(hours)||hours<1||hours>720))throw error('Süre 1–720 saat olmalı.');
   const until=action==='restore'?0:stamp+hours*3600000;
   const field=action==='suspend'?'suspended_until':'muted_until';
   const sql=action==='restore'?'INSERT INTO account_moderation(account_id,reason) VALUES(?,?) ON CONFLICT(account_id) DO UPDATE SET suspended_until=0,muted_until=0,reason=excluded.reason':`INSERT INTO account_moderation(account_id,reason,${field}) VALUES(?,?,?) ON CONFLICT(account_id) DO UPDATE SET ${field}=excluded.${field},reason=excluded.reason`;
   const changes=[q(db,sql,...(action==='restore'?[id,reason]:[id,reason,until])),audit(action,id,reason,{until})];
   if(action==='suspend')changes.push(q(db,'DELETE FROM account_sessions WHERE account_id=?',id));
   await db.batch(changes);
   if(action==='suspend')try{await roomCall('refresh-accounts');}catch{/* Room upkeep retries suspension enforcement on the next request/alarm. */}
  }else throw error('Geçersiz işlem.');
  return json({ok:true});
 }
 if(op==='report'){
  if(!['resolved','dismissed'].includes(input.status))throw error('Geçersiz durum.');
  const id=text(input.id,64);if(!await q(db,'SELECT id FROM player_reports WHERE id=?',id).first())throw error('Şikâyet bulunamadı.',404);
  await db.batch([q(db,'UPDATE player_reports SET status=?,resolution=?,updated_at=? WHERE id=?',input.status,reason,stamp,id),audit('report',id,reason,{status:input.status})]);return json({ok:true});
 }
 if(op==='announcement'){
  const id=input.id?text(input.id,64):crypto.randomUUID();
  if(input.remove===true){await db.batch([q(db,'DELETE FROM announcements WHERE id=?',id),audit('announcement-delete',id,reason)]);return json({ok:true});}
  const title=text(input.title,100),body=text(input.body,1000),start=Number(input.startsAt),end=Number(input.endsAt);
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start)throw error('Duyuru tarihlerini kontrol et.');
  await db.batch([q(db,'INSERT INTO announcements(id,title,body,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,starts_at=excluded.starts_at,ends_at=excluded.ends_at,updated_at=excluded.updated_at',id,title,body,start,end,stamp,stamp),audit('announcement',id,reason,{title,start,end})]);return json({ok:true});
 }
 if(op==='room'){
  if(!['close','kick'].includes(input.action))throw error('Geçersiz işlem.');
  const code=text(input.code,6).toUpperCase();if(!/^[A-Z2-9]{6}$/.test(code))throw error('Geçersiz oda kodu.');
  // Write intent before crossing storage systems, then record the actual outcome.
  const operation=crypto.randomUUID();await audit('room-intent',code,reason,{operation,action:input.action,playerId:input.playerId||null}).run();
  try{const result=await roomCall(input.action,{code,playerId:input.playerId});await audit('room-success',code,reason,{operation}).run();return json(result);}
  catch(e){await audit('room-failed',code,reason,{operation}).run();throw e;}
 }
 throw error('İşlem bulunamadı.',404);
}
