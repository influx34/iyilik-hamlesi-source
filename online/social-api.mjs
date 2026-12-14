import {adminRole} from './admin-api.mjs';
import {canonicalUsername} from './account-security.mjs';
import {progressForExp} from './progression.mjs';
import {routeGameRequest} from './game-router.mjs';

// Use explicit public fields; never serialize an account/session database row.
const person=a=>({username:a.username,avatarId:a.avatar_id,...(a.admin_role?{role:a.admin_role}:{}),...progressForExp(a.total_exp)});
const pair=(a,b)=>a<b?[a,b]:[b,a];
const INVITE_MS=5*60_000;

export async function socialRequest(request,env,services){
 const {query:q,response:json,error,requireUser,activeSession,bodyJSON,historyFor,rateLimit}=services;
 const db=env.ACCOUNTS_DB,url=new URL(request.url),path=url.pathname;
 const profile=/^\/api\/account\/profiles\/([^/]+)$/.exec(path);
 const action=path.startsWith('/api/account/social')?path.slice('/api/account/social'.length):null;
 if(!profile&&action===null)return null;
 const stamp=Date.now();
 const find=async username=>{
  const {usernameKey}=canonicalUsername(username);
  const account=await q(db,'SELECT id,username,avatar_id,total_exp FROM accounts WHERE username_key=? AND email_verified_at IS NOT NULL',usernameKey).first();
  if(!account)throw error('Oyuncunun hesabı bulunamadı.',404);
  return account;
 };
 const relation=async(a,b)=>a===b?null:q(db,'SELECT * FROM friendships WHERE account_low=? AND account_high=?',...pair(a,b)).first();
 if(profile&&request.method==='GET'){
  const target=await find(decodeURIComponent(profile[1])),viewer=await activeSession(request,db);
  const stats=await q(db,'SELECT COUNT(*) AS played,SUM(CASE WHEN place=1 THEN 1 ELSE 0 END) AS wins,SUM(CASE WHEN place=2 THEN 1 ELSE 0 END) AS second,SUM(CASE WHEN place=3 THEN 1 ELSE 0 END) AS third FROM account_game_results WHERE account_id=?',target.id).first();
  const afk=await q(db,"SELECT COUNT(*) AS count FROM exp_events WHERE account_id=? AND kind='afk_penalty' AND delta='-1'",target.id).first();
  const friendship=viewer?await relation(viewer.id,target.id):null;
  return json({profile:{...person(target),role:await adminRole(db,target.id),played:stats?.played||0,wins:stats?.wins||0,second:stats?.second||0,third:stats?.third||0,
   winRate:stats?.played?Math.round((stats.wins||0)/stats.played*1000)/10:0,afkPenaltyCount:afk?.count||0},
   games:(await historyFor(db,target.id)).games,
   relationship:viewer?.id===target.id?'self':friendship?.status==='accepted'?'friends':friendship?friendship.requested_by===viewer.id?'outgoing':'incoming':'none',
   canAddFriend:!!viewer?.email_verified_at});
 }
 if(profile)throw error('Yöntem kabul edilmedi.',405);
 const user=await requireUser(request,db);
 if(action===''&&request.method==='GET'){
  const rows=await q(db,'SELECT a.username,a.avatar_id,a.total_exp,(SELECT role FROM account_admins WHERE account_id=a.id) AS admin_role,f.status,f.requested_by FROM friendships f JOIN accounts a ON a.id=CASE WHEN f.account_low=? THEN f.account_high ELSE f.account_low END WHERE (f.account_low=? OR f.account_high=?) AND a.email_verified_at IS NOT NULL ORDER BY a.username_key',user.id,user.id,user.id).all();
  const friends=[],incoming=[],outgoing=[];
  for(const row of rows.results||[])(row.status==='accepted'?friends:row.requested_by===user.id?outgoing:incoming).push(person(row));
  const invitations=await q(db,'SELECT i.id,i.room_code,i.created_at,i.expires_at,a.username,a.avatar_id,a.total_exp,(SELECT role FROM account_admins WHERE account_id=a.id) AS admin_role FROM friend_invitations i JOIN accounts a ON a.id=i.sender_id JOIN friendships f ON f.account_low=MIN(i.sender_id,i.recipient_id) AND f.account_high=MAX(i.sender_id,i.recipient_id) AND f.status=\'accepted\' WHERE i.recipient_id=? AND i.expires_at>? ORDER BY i.created_at DESC LIMIT 50',user.id,stamp).all();
  return json({friends,incoming,outgoing,invitations:(invitations.results||[]).map(i=>({id:i.id,code:i.room_code,createdAt:i.created_at,expiresAt:i.expires_at,sender:person(i)}))});
 }
 if(request.method!=='POST')throw error('Yöntem kabul edilmedi.',405);
 const actions={'/request':'friendRequest','/respond':'friendRespond','/remove':'friendRespond','/invite':'friendInvite','/invitation':'friendRespond'};
 if(!actions[action])throw error('Arkadaşlık işlemi bulunamadı.',404);
 await rateLimit(request,db,actions[action]);
 const input=await bodyJSON(request);
 if(action==='/invitation'){
  if(typeof input.id!=='string'||input.id.length>64||typeof input.accept!=='boolean')throw error('Geçersiz davet.');
  const invite=await q(db,'SELECT i.* FROM friend_invitations i JOIN friendships f ON f.account_low=MIN(i.sender_id,i.recipient_id) AND f.account_high=MAX(i.sender_id,i.recipient_id) AND f.status=\'accepted\' WHERE i.id=? AND i.recipient_id=? AND i.expires_at>?',input.id,user.id,stamp).first();
  if(!invite)throw error('Davetin süresi dolmuş veya davet kaldırılmış.',410);
  if(input.accept){
   const check=await routeGameRequest(env,new Request(url.origin+'/api/room/'+invite.room_code+'/lookup'));
   if(!check.ok){const result=await check.json();throw error(result.error||'Odaya artık katılınamıyor.',409);}
  }
  await q(db,'DELETE FROM friend_invitations WHERE id=? AND recipient_id=?',input.id,user.id).run();
  return json({ok:true,...(input.accept?{code:invite.room_code}:{})});
 }
 const target=await find(input.username);
 if(target.id===user.id)throw error('Kendini arkadaş olarak ekleyemezsin.');
 const keys=pair(user.id,target.id),old=await relation(user.id,target.id);
 if(action==='/request'){
  await q(db,"INSERT INTO friendships(account_low,account_high,requested_by,status,created_at,updated_at) VALUES (?,?,?,'pending',?,?) ON CONFLICT(account_low,account_high) DO NOTHING",...keys,user.id,stamp,stamp).run();
  return json({ok:true});
 }
 if(action==='/respond'){
  if(typeof input.accept!=='boolean')throw error('Geçersiz arkadaşlık yanıtı.');
  if(!old||old.status!=='pending'||old.requested_by===user.id)throw error('Yanıtlanacak arkadaşlık isteği bulunamadı.',409);
  if(input.accept)await q(db,"UPDATE friendships SET status='accepted',updated_at=? WHERE account_low=? AND account_high=? AND status='pending' AND requested_by<>?",stamp,...keys,user.id).run();
  else await q(db,"DELETE FROM friendships WHERE account_low=? AND account_high=? AND status='pending' AND requested_by<>?",...keys,user.id).run();
  return json({ok:true});
 }
 if(action==='/remove'){
  await db.batch([q(db,'DELETE FROM friendships WHERE account_low=? AND account_high=?',...keys),q(db,'DELETE FROM friend_invitations WHERE (sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)',user.id,target.id,target.id,user.id)]);
  return json({ok:true});
 }
 if(!old||old.status!=='accepted')throw error('Yalnızca arkadaşlarını davet edebilirsin.',403);
 if(typeof input.code!=='string'||!/^([A-Z2-9]{6})$/.test(input.code)||typeof input.token!=='string'||!/^[a-f0-9]{64}$/.test(input.token))throw error('Geçersiz oda bilgisi.');
 const checked=await routeGameRequest(env,new Request(url.origin+'/api/room/'+input.code+'/social-auth',{headers:{authorization:'Bearer '+input.token}}));
 if(!checked.ok)throw error('Bu odaya davet gönderme yetkin yok.',403);
 const actor=await checked.json();
 if(actor.accountId!==user.id)throw error('Odadaki hesabın doğrulanamadı.',403);
 if(actor.status!=='waiting'||actor.full)throw error('Davet için odanın başlamamış ve boş yerinin olması gerekiyor.',409);
 if(actor.accountIds?.includes(target.id))throw error('Arkadaşın zaten bu odada.',409);
 await db.batch([
  q(db,'DELETE FROM friend_invitations WHERE expires_at<=?',stamp),
  q(db,'INSERT INTO friend_invitations(id,sender_id,recipient_id,room_code,created_at,expires_at) VALUES (?,?,?,?,?,?) ON CONFLICT(sender_id,recipient_id,room_code) DO UPDATE SET created_at=excluded.created_at,expires_at=excluded.expires_at',crypto.randomUUID(),user.id,target.id,input.code,stamp,stamp+INVITE_MS)
 ]);
 return json({ok:true});
}
