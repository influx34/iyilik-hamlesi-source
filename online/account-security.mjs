// Pure validation and security primitives for İyilik Hamlesi account prototype.
// Workers compatibility date 2026-10 enables node:crypto; WebCrypto remains for tokens.
import {scrypt, timingSafeEqual} from 'node:crypto';
export const SESSION_MS = 30*24*60*60*1000;
export const VERIFICATION_MS = 24*60*60*1000;
export const PASSWORD_RESET_MS = 60*60*1000;
export const USERNAME_CHANGE_MS = 30*24*60*60*1000;
// Workerd rejects WebCrypto PBKDF2 iteration counts above 100,000.
// Use a memory-hard, versioned scrypt encoding instead of silently weakening it.
export const SCRYPT_N = 1 << 14;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

const utf8 = new TextEncoder();
const COMMON_PASSWORDS = new Set([
  'password','password123','12345678','123456789','1234567890',
  'qwerty123','qwertyuiop','abcdefgh','11111111','00000000',
  'admin123','letmein123','sifre1234','şifre1234','iyilik123'
]);

export function canonicalUsername(value) {
  if (typeof value !== 'string') throw Error('Kullanıcı adı 3–16 karakter olmalı.');
  const username = value.normalize('NFC');
  if (!/^[\p{Script=Latin}0-9_]{3,16}$/u.test(username))
    throw Error('Kullanıcı adı 3–16 karakter olmalı; harf, rakam ve _ kullanılabilir.');
  return {username,usernameKey:username.toLocaleLowerCase('tr-TR')};
}

export function canonicalEmail(value) {
  if (typeof value !== 'string') throw Error('Geçerli bir e-posta adresi gerekli.');
  const email = value.trim();
  if (email.length > 254 || !/^[^\s@]{1,64}@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(email))
    throw Error('Geçerli bir e-posta adresi gerekli.');
  return {email,emailKey:email.toLowerCase()};
}

export function checkPassword(value) {
  if (typeof value !== 'string' || [...value].length < 8 ||
      [...value].length > 256 || utf8.encode(value).length > 1024 ||
      /[\u0000-\u001f\u007f]/u.test(value))
    throw Error('Şifre 8–256 karakter olmalı.');
  if (COMMON_PASSWORDS.has(value.toLocaleLowerCase('tr-TR')))
    throw Error('Bu şifre çok yaygın. Daha güçlü bir şifre seç.');
  return value;
}

export function checkAvatar(value) {
  if (!Number.isInteger(value) || value < 1 || value > 8)
    throw Error('Lütfen 8 avatardan birini seç.');
  return value;
}

const toHex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const fromHex = hex => {
  if (typeof hex !== 'string' || hex.length%2 !== 0 || !/^[a-f0-9]*$/.test(hex))
    throw Error('Geçersiz kod.');
  return Uint8Array.from(hex.match(/../g)||[],pair=>parseInt(pair,16));
};

export function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export async function tokenHash(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token))
    throw Error('Geçersiz doğrulama bağlantısı.');
  const digest = await crypto.subtle.digest('SHA-256',utf8.encode(token));
  return toHex(new Uint8Array(digest));
}

// Cloudflare Workers supports node:crypto.scrypt, but caps WebCrypto PBKDF2 at
// 100,000 iterations; the original 600,000-iteration implementation failed on
// deployment before the account INSERT. scrypt derives a memory-hard 256-bit key.
// N/r/p are embedded in the stored hash for future upgrades.
async function derive(password,salt) {
  return new Promise((resolve,reject) => {
    scrypt(password,salt,32,{
      N:SCRYPT_N,r:SCRYPT_R,p:SCRYPT_P,maxmem:SCRYPT_MAXMEM
    },(err,key)=>err?reject(err):resolve(key));
  });
}

export async function hashPassword(password) {
  checkPassword(password);
  const salt=new Uint8Array(16);
  crypto.getRandomValues(salt);
  const hashed=await derive(password,salt);
  return 'scrypt$'+SCRYPT_N+'$'+SCRYPT_R+'$'+SCRYPT_P+'$'+
    toHex(salt)+'$'+toHex(hashed);
}

export async function verifyPassword(password,encoded) {
  if (typeof password!=='string' || typeof encoded!=='string' ||
      utf8.encode(password).length>1024) return false;
  const fields=encoded.split('$');
  if (fields.length!==6 || fields[0]!=='scrypt' ||
    fields[1]!==String(SCRYPT_N) || fields[2]!==String(SCRYPT_R) ||
    fields[3]!==String(SCRYPT_P) ||
    !/^[0-9a-f]{32}$/.test(fields[4]) ||
    !/^[0-9a-f]{64}$/.test(fields[5]))
    return false;
  const actual=await derive(password,fromHex(fields[4]));
  return timingSafeEqual(actual,fromHex(fields[5]));
}

export const SESSION_COOKIE='__Host-ih-session';

export function sessionCookie(token) {
  if (typeof token!=='string' || !/^[0-9a-f]{64}$/.test(token))
    throw Error('Geçersiz oturum.');
  return SESSION_COOKIE+'='+token+'; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax';
}

export function expiredSessionCookie() {
  return SESSION_COOKIE+'=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax';
}

export function cookieToken(request) {
  const source=request.headers.get('cookie')||'';
  const matches=source.split(';').map(x=>x.trim()).filter(x=>x.startsWith(SESSION_COOKIE+'='));
  if(matches.length!==1) return null;
  const token=matches[0].slice(SESSION_COOKIE.length+1);
  return /^[0-9a-f]{64}$/.test(token)?token:null;
}

export function sameOriginWrite(request) {
  const method=request.method.toUpperCase();
  if (!['POST','PATCH','PUT','DELETE'].includes(method)) return true;
  const url=new URL(request.url);
  const origin=request.headers.get('origin');
  const fetchSite=request.headers.get('sec-fetch-site');
  return origin===url.origin && (!fetchSite || fetchSite==='same-origin');
}
