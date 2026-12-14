export const roleLabel=role=>({founder:'Kurucu / Admin',admin:'Yönetici',moderator:'Moderatör',player:'Oyuncu'}[role]||'Oyuncu');
export const STAFF_ROLES=['founder','admin','moderator'];
// Cosmetic room badges must not block guest-only, unprovisioned dev servers.
// Administrative authorization still uses adminRole(), which fails closed.
export async function visibleStaffRoles(db){
 try{
  const rows=await db.prepare('SELECT account_id,role FROM account_admins').all();
  return new Map((rows.results||[]).map(r=>[r.account_id,r.role]));
 }catch(err){
  if(/no such table:\s*account_admins\b/i.test(String(err?.message)))return new Map();
  throw err;
 }
}
export function canStaff(role,action){
 if(role==='founder')return true;
 const common=['overview','users','team','history','rooms','reports','report','announcements','warn','mute','kick'];
 if(role==='moderator')return common.includes(action);
 if(role==='admin')return [...common,'username','suspend','restore','close','announcements','announcement','audit'].includes(action);
 return false;
}
export async function emailFingerprint(env,emailKey){
 const secret=env.EMAIL_BLOCK_HMAC_KEY;
 if(typeof secret!=='string'||secret.length<32)throw Object.assign(new Error('E-posta engelleme anahtarı yapılandırılmalı.'),{status:503});
 const bytes=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',bytes.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const digest=await crypto.subtle.sign('HMAC',key,bytes.encode(emailKey));
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
