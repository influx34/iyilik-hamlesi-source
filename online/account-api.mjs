import {emailFingerprint} from './staff-policy.mjs';
import {checkTurnstile,turnstileConfig} from './turnstile.mjs';
// Account-only API for İyilik Hamlesi (Cloudflare D1).
// Keeps temporary game-room tokens and the game engine untouched.
// Binding requirements: ACCOUNTS_DB (D1), ACCOUNT_MAILER (service binding).
// The API fails closed until both required integrations are configured.
// Never log plaintext passwords, raw session tokens, or email link tokens.

import {
  canonicalUsername, canonicalEmail, checkPassword, checkAvatar,
  SESSION_MS, VERIFICATION_MS, PASSWORD_RESET_MS, USERNAME_CHANGE_MS,
  hashPassword, verifyPassword, randomToken, tokenHash,
  sessionCookie, expiredSessionCookie, cookieToken, sameOriginWrite
} from './account-security.mjs';
import {progressForExp} from './progression.mjs';
import {repairCompletedMatchAfkPenalties} from './account-game-events.mjs';
import {adminRequest,adminRole,moderation} from './admin-api.mjs';
import {socialRequest} from './social-api.mjs';
import {broadcastGameRequest} from './game-router.mjs';

class AccountError extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
const response=(value,status=200,headers={})=>new Response(JSON.stringify(value),{
  status,headers:{
    'content-type':'application/json; charset=utf-8',
    'cache-control':'no-store',
    'x-content-type-options':'nosniff',
    'referrer-policy':'no-referrer',
    ...headers
  }
});
const error=(message,status)=>new AccountError(message,status);
const now=()=>Date.now();
const KVKK_NOTICE_VERSION='2026-10-24-v2';
const PRIVACY_POLICY_VERSION='2026-10-24-v2';

async function bodyJSON(request) {
  const raw=await request.text();
  if(raw.length>6000)throw error('İstek çok büyük.',413);
  try {
    const value=JSON.parse(raw);
    if(value===null||typeof value!=='object'||Array.isArray(value))
      throw Error();
    return value;
  }catch{throw error('Geçersiz istek.',400);}
}
const query=(db,sql,...args)=>db.prepare(sql).bind(...args);
const sqlWrite=(db,sql,...args)=>query(db,sql,...args).run();
const sha=async text=>{
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
};

const LIMITS=Object.freeze({
  register:3,login:10,verify:12,resend:3,resetRequest:3,
  resetConfirm:8,changePassword:6,changeUsername:6,avatar:30,delete:4,
  friendRequest:30,friendRespond:90,friendInvite:60,admin:60,report:5
});

// In addition to Cloudflare WAF/Turnstile protections at public launch,
// throttle account actions by client address using hashed 15-minute buckets.
async function rateLimit(request,db,action) {
  const limit=LIMITS[action];
  if(!limit)return;
  const ip=request.headers.get('cf-connecting-ip')||'unknown';
  const windowStart=Math.floor(now()/900000)*900000;
  const bucket=await sha([action,ip,windowStart].join('|'));
  const row=await query(db,
    'INSERT INTO auth_rate_limits(bucket,window_start,hits) VALUES (?,?,1) '+
    'ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits',
    bucket,windowStart).first();
  if(!row || row.hits>limit) throw error('Çok fazla deneme yapıldı. Daha sonra tekrar dene.',429);
}

function requireMailer(env) {
  if(!env.ACCOUNT_MAILER || typeof env.ACCOUNT_MAILER.fetch!=='function' ||
     typeof env.ACCOUNT_MAILER_SHARED_SECRET!=='string' ||
     env.ACCOUNT_MAILER_SHARED_SECRET.length<32)
    throw error('E-posta doğrulama hizmeti henüz ayarlanmadı.',503);
}

// Service-binding contract deliberately independent of the email provider.
// Only the mailer Worker has access to provider credentials. Do not expose
// generated links in API responses, analytics, logs, or the game lobby.
async function sendEmail(env,{to,kind,link}) {
  requireMailer(env);
  const kindName=kind==='verify_email'?'Doğrulama':'Şifre sıfırlama';
  const transport=await env.ACCOUNT_MAILER.fetch(
    new Request('https://account-mailer.internal/send',{
      method:'POST',headers:{
        'content-type':'application/json',
        'x-ih-mailer-key':env.ACCOUNT_MAILER_SHARED_SECRET
      },
      body:JSON.stringify({
        to,template:kind,link,
        subject:'İyilik Hamlesi — '+kindName
      })
    })
  );
  if(!transport.ok)throw error('E-posta gönderilemedi; daha sonra yeniden dene.',503);
}

async function issueLink(db,accountId,purpose,ttlMs,creationTime) {
  const token=randomToken(),hashed=await tokenHash(token);
  await db.batch([
    query(db,'DELETE FROM account_links WHERE account_id=? AND purpose=?',
      accountId,purpose),
    query(db,
      'INSERT INTO account_links(token_hash,account_id,purpose,created_at,expires_at) '+
      'VALUES (?,?,?,?,?)',
      hashed,accountId,purpose,creationTime,creationTime+ttlMs)
  ]);
  return token;
}

async function activeSession(request,db) {
  const token=cookieToken(request);
  if(!token)return null;
  const hashed=await tokenHash(token);
  const user=await query(db,
    'SELECT a.id,a.username,a.email,a.email_verified_at,a.avatar_id,'+
    'a.total_exp,a.username_changed_at,a.password_hash '+
    'FROM account_sessions s JOIN accounts a ON a.id=s.account_id '+
    'WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>?',
    hashed,now()).first();
  if(user && (await moderation(db,user.id))?.suspended_until>now())return null;
  return user;
}

// The game Worker reads only minimal verified identity from the HttpOnly
// session cookie. The client cannot supply or override account IDs/names.
export async function verifiedGameIdentity(request,env) {
  if (!env.ACCOUNTS_DB) return null; // Older production worker keeps guest flow.
  const account=await activeSession(request,env.ACCOUNTS_DB);
  if (!account || !account.email_verified_at) return null;
  return {id:account.id,username:account.username,avatarId:account.avatar_id};
}

async function requireUser(request,db) {
  const user=await activeSession(request,db);
  if(!user||!user.email_verified_at)throw error('Giriş yapman gerekiyor.',401);
  return user;
}

async function authenticate(request,db) {
  const input=await bodyJSON(request);
  const identifier=input.identifier,pass=input.password;
  if(typeof identifier!=='string'||identifier.length>254||
     typeof pass!=='string'||[...pass].length>256||new TextEncoder().encode(pass).length>1024)throw error('Kullanıcı bilgileri hatalı.',401);
  const key=identifier.includes('@')?
    canonicalEmail(identifier).emailKey:canonicalUsername(identifier).usernameKey;
  const account=await query(db,
    'SELECT id,password_hash,email_verified_at FROM accounts '+
    'WHERE username_key=? OR email_key=? LIMIT 1',key,key).first();
  if(!account || !await verifyPassword(pass,account.password_hash))
    throw error('Kullanıcı bilgileri hatalı.',401);
  if(!account.email_verified_at)
    throw error('Hesabını kullanmadan önce e-posta adresini doğrula.',403);
  if((await moderation(db,account.id))?.suspended_until>now())throw error('Hesabın geçici olarak uzaklaştırıldı.',403);
  const token=randomToken(),hashed=await tokenHash(token),created=now();
  await sqlWrite(db,
    'INSERT INTO account_sessions(token_hash,account_id,created_at,expires_at) VALUES (?,?,?,?)',
    hashed,account.id,created,created+SESSION_MS);
  return response({ok:true,authenticated:true},200,{'set-cookie':sessionCookie(token)});
}

async function register(request,db,env) {
  requireMailer(env);
  const input=await bodyJSON(request);
  const {username,usernameKey}=canonicalUsername(input.username);
  const {email,emailKey}=canonicalEmail(input.email);
  let fingerprint;try{fingerprint=await emailFingerprint(env,emailKey);}catch(e){throw error(e.message,503);}
  if(await query(db,'SELECT id FROM blocked_emails WHERE fingerprint=?',fingerprint).first())throw error('Bu bilgilerle kayıt oluşturulamıyor.',403);
  const pass=checkPassword(input.password);
  if(input.kvkkAcknowledged!==true || input.privacyAccepted!==true)
    throw error('KVKK bilgilendirmesini okuduğunu ve Gizlilik Politikası’nı kabul ettiğini işaretle.');
  const avatar=checkAvatar(input.avatarId);
  const hashed=await hashPassword(pass);
  const id=crypto.randomUUID(),stamp=now();
  try {
    // Persist account and document versions in one D1 transaction. If the
    // legal migration is missing, registration fails closed and creates no user.
    await db.batch([
      query(db,'INSERT INTO accounts (id,username,username_key,email,email_key,'+
        'password_hash,password_algorithm,email_verified_at,avatar_id,total_exp,'+
        'created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM blocked_emails WHERE fingerprint=?)',
        id,username,usernameKey,email,emailKey,hashed,'scrypt',null,
        avatar,'0',stamp,stamp,fingerprint),
      query(db,'INSERT INTO account_legal_records ('+
        'account_id,kvkk_notice_version,kvkk_notice_acknowledged_at,'+
        'privacy_policy_version,privacy_policy_accepted_at) VALUES (?,?,?,?,?)',
        id,KVKK_NOTICE_VERSION,stamp,PRIVACY_POLICY_VERSION,stamp)
    ]);
  }catch(err){
    if(String(err?.message||'').includes('UNIQUE') ||
       String(err?.message||'').includes('constraint'))
      throw error('Kullanıcı adı veya e-posta adresi kullanılıyor.',409);
    throw err;
  }
  const token=await issueLink(db,id,'verify_email',VERIFICATION_MS,stamp);
  // Fragment tokens are not transmitted in HTTP requests or referrer headers;
  // the future UI must require explicit confirmation before posting them.
  await sendEmail(env,{to:email,kind:'verify_email',
    link:new URL('/#account_verify='+token,request.url).href});
  return response({ok:true,message:'E-posta doğrulama bağlantısı gönderildi.'},202);
}

async function verifyEmail(request,db) {
  const {token}=await bodyJSON(request);
  const hashed=await tokenHash(token),stamp=now();
  const result=await db.batch([
    query(db,'UPDATE accounts SET email_verified_at=?,updated_at=? '+
      'WHERE id=(SELECT account_id FROM account_links WHERE token_hash=? '+
      "AND purpose='verify_email' AND used_at IS NULL AND expires_at>?) "+
      'AND email_verified_at IS NULL',stamp,stamp,hashed,stamp),
    query(db,'UPDATE account_links SET used_at=? WHERE token_hash=? '+
      "AND purpose='verify_email' AND used_at IS NULL AND expires_at>?",
      stamp,hashed,stamp)
  ]);
  if(result[0]?.meta?.changes!==1||result[1]?.meta?.changes!==1)
    throw error('Doğrulama bağlantısı geçersiz veya süresi dolmuş.',400);
  return response({ok:true,message:'E-posta doğrulandı. Giriş yapabilirsin.'});
}

async function resendVerification(request,db,env) {
  requireMailer(env);
  const {emailKey}=canonicalEmail((await bodyJSON(request)).email);
  const account=await query(db,
    'SELECT id,email FROM accounts WHERE email_key=? AND email_verified_at IS NULL',
    emailKey).first();
  if(account){
    const stamp=now(),token=await issueLink(db,account.id,'verify_email',VERIFICATION_MS,stamp);
    await sendEmail(env,{to:account.email,kind:'verify_email',
      link:new URL('/#account_verify='+token,request.url).href});
  }
  // Identical response, including when email does not exist.
  return response({ok:true,message:'Uygun bir hesap varsa doğrulama bağlantısı gönderildi.'});
}

async function resetRequest(request,db,env) {
  requireMailer(env);
  const {emailKey}=canonicalEmail((await bodyJSON(request)).email);
  const account=await query(db,
    'SELECT id,email FROM accounts WHERE email_key=?',emailKey).first();
  if(account){
    const stamp=now(),token=await issueLink(db,account.id,'reset_password',PASSWORD_RESET_MS,stamp);
    await sendEmail(env,{to:account.email,kind:'reset_password',
      link:new URL('/#account_reset='+token,request.url).href});
  }
  return response({ok:true,message:'Uygun bir hesap varsa şifre sıfırlama bağlantısı gönderildi.'});
}

async function resetConfirm(request,db) {
  const {token,password}=await bodyJSON(request);
  const hashed=await tokenHash(token),newHash=await hashPassword(checkPassword(password));
  const stamp=now();
  const link=await query(db,
    'SELECT account_id FROM account_links WHERE token_hash=? '+
    "AND purpose='reset_password' AND used_at IS NULL AND expires_at>?",
    hashed,stamp).first();
  if(!link)throw error('Şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş.');
  const results=await db.batch([
    query(db,
      'UPDATE accounts SET password_hash=?,updated_at=? '+
      'WHERE id=? AND EXISTS (SELECT 1 FROM account_links WHERE token_hash=? '+
      "AND purpose='reset_password' AND used_at IS NULL AND expires_at>?)",
      newHash,stamp,link.account_id,hashed,stamp),
    query(db,'UPDATE account_links SET used_at=? WHERE token_hash=? '+
      "AND purpose='reset_password' AND used_at IS NULL AND expires_at>?",
      stamp,hashed,stamp),
    query(db,'DELETE FROM account_sessions WHERE account_id=?',link.account_id)
  ]);
  if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)
    throw error('Şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş.');
  return response({ok:true,message:'Şifre değiştirildi. Yeniden giriş yap.'},
    200,{'set-cookie':expiredSessionCookie()});
}

async function changePassword(request,db) {
  const user=await requireUser(request,db);
  const {currentPassword,newPassword}=await bodyJSON(request);
  if(!await verifyPassword(currentPassword,user.password_hash))
    throw error('Mevcut şifre hatalı.',403);
  const newHash=await hashPassword(checkPassword(newPassword)),stamp=now();
  await db.batch([
    query(db,'UPDATE accounts SET password_hash=?,updated_at=? WHERE id=?',
      newHash,stamp,user.id),
    query(db,'DELETE FROM account_sessions WHERE account_id=?',user.id)
  ]);
  return response({ok:true,message:'Şifre değiştirildi. Yeniden giriş yap.'},
    200,{'set-cookie':expiredSessionCookie()});
}

async function changeUsername(request,db,env) {
  const user=await requireUser(request,db);
  const {username,usernameKey}=canonicalUsername((await bodyJSON(request)).username);
  const stamp=now();
  try {
    const result=await sqlWrite(db,
      'UPDATE accounts SET username=?,username_key=?,username_changed_at=?,updated_at=? '+
      'WHERE id=? AND (username_changed_at IS NULL OR username_changed_at<=?)',
      username,usernameKey,stamp,stamp,user.id,stamp-USERNAME_CHANGE_MS);
    if(result?.meta?.changes!==1)
      throw error('Kullanıcı adı yalnızca 30 günde bir değiştirilebilir.',429);
    if(env.GAMES)try{
      await broadcastGameRequest(env,new Request(new URL('/api/internal/account-identity',request.url),{
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({accountId:user.id,username})
      }));
    }catch{/* Room upkeep reconciles the committed canonical name after a retry. */}
    return response({ok:true,username});
  }catch(err){
    if(String(err?.message||'').includes('UNIQUE') ||
       String(err?.message||'').includes('constraint'))
      throw error('Bu kullanıcı adı zaten kullanılıyor.',409);
    throw err;
  }
}

async function changeAvatar(request,db,env) {
  const user=await requireUser(request,db);
  const avatarId=checkAvatar((await bodyJSON(request)).avatarId);
  await sqlWrite(db,'UPDATE accounts SET avatar_id=?,updated_at=? WHERE id=?',
    avatarId,now(),user.id);
  if(env.GAMES){
    const result=await broadcastGameRequest(env,new Request(new URL('/api/internal/account-avatar',request.url),{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({accountId:user.id,avatarId})
    }));
    if(!result.ok)throw error('Avatar değişti; odadaki görünümün henüz güncellenemedi. Yeniden deneyebilirsin.',503);
  }
  return response({ok:true,avatarId});
}

async function deleteAccount(request,db) {
  const user=await requireUser(request,db);
  if(await adminRole(db,user.id)==='founder')throw error('Kurucu hesabı bu ekrandan silinemez.',403);
  const {password,confirm}=await bodyJSON(request);
  if(confirm!==true)throw error('Hesap silme işlemini onayla.');
  if(!await verifyPassword(password,user.password_hash))
    throw error('Şifre hatalı.',403);
  await sqlWrite(db,'DELETE FROM accounts WHERE id=?',user.id);
  return response({ok:true,deleted:true},200,{'set-cookie':expiredSessionCookie()});
}

async function logout(request,db) {
  const token=cookieToken(request);
  if(token){
    await sqlWrite(db,'DELETE FROM account_sessions WHERE token_hash=?',
      await tokenHash(token));
  }
  return response({ok:true},200,{'set-cookie':expiredSessionCookie()});
}

async function getProfile(request,db) {
  const user=await activeSession(request,db);
  if(!user || !user.email_verified_at)return response({authenticated:false});
  // Heal only historic -1 AFK events that conflict with an awarded finished
  // game. Do not block profile viewing during a temporary D1 write failure.
  try{await repairCompletedMatchAfkPenalties(db,user.id,now());}catch{}
  const latest=await query(db,'SELECT total_exp FROM accounts WHERE id=?',user.id).first();
  const afk=await query(db,
    "SELECT COUNT(*) AS count FROM exp_events WHERE account_id=? AND kind='afk_penalty' AND delta='-1'",
    user.id).first();
  const stats=await query(db,
    'SELECT COUNT(*) AS played,'+
    'SUM(CASE WHEN place=1 THEN 1 ELSE 0 END) AS wins,'+
    'SUM(CASE WHEN place=2 THEN 1 ELSE 0 END) AS second,'+
    'SUM(CASE WHEN place=3 THEN 1 ELSE 0 END) AS third '+
    'FROM account_game_results WHERE account_id=?',user.id).first();
  const played=stats?.played||0,wins=stats?.wins||0;
  return response({
    authenticated:true,
    account:{
      id:user.id,username:user.username,email:user.email,role:await adminRole(db,user.id),
      avatarId:user.avatar_id,...progressForExp(latest?.total_exp??user.total_exp),
      afkPenaltyCount:afk?.count||0,
      played,wins,second:stats?.second||0,third:stats?.third||0,
      winRate:played?Math.round((wins/played)*1000)/10:0,
      usernameChangeAvailableAt:user.username_changed_at?
        user.username_changed_at+USERNAME_CHANGE_MS:null
    }
  });
}

async function getHistory(request,db) {
  const user=await requireUser(request,db);
  return response(await historyFor(db,user.id));
}
async function historyFor(db,accountId) {
  // Only the ten most recent completed matches are visible in the profile.
  const limit=10;
  const rows=await query(db,
    'WITH selected AS (SELECT game_id,finished_at,place,net_dp,earned_exp '+
    'FROM account_game_results WHERE account_id=? '+
    'ORDER BY finished_at DESC,game_id DESC LIMIT ?) '+
    'SELECT r.game_id,r.finished_at,r.place,r.net_dp,r.earned_exp,'+
    'w.seat_id AS winner_seat,w.role AS winner_role,w.account_id AS winner_account,'+
    'a.username AS winner_username '+
    'FROM selected r LEFT JOIN game_winners w ON w.game_id=r.game_id '+
    'LEFT JOIN accounts a ON a.id=w.account_id '+
    'ORDER BY r.finished_at DESC,r.game_id DESC,w.seat_id ASC',
    accountId,limit).all();
  const byGame=new Map();
  for(const row of rows.results||[]){
    let game=byGame.get(row.game_id);
    if(!game){
      game={gameId:row.game_id,date:row.finished_at,rank:row.place,
        netDp:row.net_dp,earnedExp:row.earned_exp,winners:[]};
      byGame.set(row.game_id,game);
    }
    if(row.winner_seat){
      const name=row.winner_role==='registered'?
        (row.winner_username||'Silinen oyuncu'):
        row.winner_role==='bot'?'Bot':'Misafir oyuncu';
      game.winners.push(name);
    }
  }
  return {games:[...byGame.values()].slice(0,limit)};
}

export async function handleAccountRequest(request,env) {
  const route=new URL(request.url).pathname;
  if(!route.startsWith('/api/account/'))
    return response({error:'Hesap işlemi bulunamadı.'},404);
  try {
    if(request.method==='GET'&&route==='/api/account/security-config'){
      const config=turnstileConfig(env);
      return response(config,config.status||200);
    }
    if(!env.ACCOUNTS_DB)throw error('Hesap sistemi henüz etkinleştirilmedi.',503);
    if(!sameOriginWrite(request))throw error('İstek kaynağı geçersiz.',403);
    const db=env.ACCOUNTS_DB,method=request.method;
    const admin=await adminRequest(request,env,{query,response,error,requireUser,bodyJSON,historyFor,rateLimit});
    if(admin)return admin;
    const social=await socialRequest(request,env,{query,response,error,requireUser,activeSession,bodyJSON,historyFor,rateLimit});
    if(social)return social;
    if(method==='GET'&&route==='/api/account/me')return await getProfile(request,db);
    if(method==='GET'&&route==='/api/account/history')return await getHistory(request,db);
    const actions={
      'POST /api/account/register':['register',()=>register(request,db,env)],
      'POST /api/account/verify':['verify',()=>verifyEmail(request,db)],
      'POST /api/account/resend':['resend',()=>resendVerification(request,db,env)],
      'POST /api/account/login':['login',()=>authenticate(request,db)],
      'POST /api/account/logout':[null,()=>logout(request,db)],
      'POST /api/account/password/reset-request':['resetRequest',()=>resetRequest(request,db,env)],
      'POST /api/account/password/reset-confirm':['resetConfirm',()=>resetConfirm(request,db)],
      'POST /api/account/password/change':['changePassword',()=>changePassword(request,db)],
      'PATCH /api/account/username':['changeUsername',()=>changeUsername(request,db,env)],
      'PATCH /api/account/avatar':['avatar',()=>changeAvatar(request,db,env)],
      'POST /api/account/delete':['delete',()=>deleteAccount(request,db)]
    };
    const matched=actions[method+' '+route];
    if(!matched)return response({error:'Hesap işlemi bulunamadı.'},404);
    await rateLimit(request,db,matched[0]);
    const challenge=await checkTurnstile(request,env);
    if(challenge)return response({error:challenge.error},challenge.status);
    return await matched[1]();
  }catch(err) {
    if(err instanceof AccountError)return response({error:err.message},err.status);
    if(err instanceof TypeError||err instanceof RangeError)
      return response({error:'Geçersiz hesap bilgisi.'},400);
    if(err instanceof Error && /^(Kullanıcı adı |Geçerli bir e-posta|Şifre |Bu şifre |Lütfen 8 avatar|Geçersiz doğrulama)/.test(err.message))
      return response({error:err.message},400);
    // No internals, tokens or credential data are returned to the client.
    return response({error:'Hesap işlemi gerçekleştirilemedi.'},500);
  }
}
