import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSION_MS, VERIFICATION_MS, PASSWORD_RESET_MS, USERNAME_CHANGE_MS,
  SCRYPT_N, SCRYPT_R, SCRYPT_P, canonicalUsername, canonicalEmail,
  checkPassword, checkAvatar, randomToken, tokenHash, hashPassword,
  verifyPassword, sessionCookie, expiredSessionCookie, cookieToken,
  sameOriginWrite
} from '../account-security.mjs';

test('account TTL choices are exactly the agreed 30 days, 24 h and 1 h',()=>{
  assert.equal(SESSION_MS,2592000000);
  assert.equal(VERIFICATION_MS,86400000);
  assert.equal(PASSWORD_RESET_MS,3600000);
  assert.equal(USERNAME_CHANGE_MS,2592000000);
});

test('Turkish Latin characters, digits and underscore in 3–16 char usernames',()=>{
  assert.deepEqual(canonicalUsername('İyilik_123'),{username:'İyilik_123',usernameKey:'iyilik_123'});
  assert.equal(canonicalUsername('Şule').usernameKey,'şule');
  assert.equal(canonicalUsername('CAN').usernameKey,canonicalUsername('can').usernameKey);
  for(const bad of ['ab','abcdefghijklmnopq','iki kelime','user!','✨Deniz','桜太郎','x\nx','a\u200Bb','']) {
    assert.throws(()=>canonicalUsername(bad));
  }
});

test('email normalization and unique lookup keys',()=>{
  assert.equal(canonicalEmail('  HELLO@Example.COM  ').emailKey,'hello@example.com');
  for(const bad of ['not_an_email','foo@','@example.com','two words@example.com','a@b',42,''])
    assert.throws(()=>canonicalEmail(bad));
});

test('password length / unsafe popular password checks',()=>{
  assert.equal(checkPassword('güzelBİRparola!'),'güzelBİRparola!');
  for(const bad of ['12345678','password123','qwerty123','short','bad\nvalue',123])
    assert.throws(()=>checkPassword(bad));
});

test('only avatars 1 through 8 are selectable',()=>{
  for(let n=1;n<=8;n++)assert.equal(checkAvatar(n),n);
  for(const bad of [0,9,-1,1.5,'3',null])assert.throws(()=>checkAvatar(bad));
});

test('cryptographically random 256-bit tokens and hashed-at-rest lookups',async()=>{
  const a=randomToken(), b=randomToken();
  assert.match(a,/^[a-f0-9]{64}$/);assert.notEqual(a,b);
  assert.match(await tokenHash(a),/^[a-f0-9]{64}$/);
  assert.notEqual(await tokenHash(a),a);
  assert.notEqual(await tokenHash(a),await tokenHash(b));
  await assert.rejects(tokenHash('short'));
});

test('password is salted, memory-hard scrypt with stored algorithm parameters',async()=>{
  assert.ok(SCRYPT_N>=16384);
  assert.equal(SCRYPT_R,8);
  assert.equal(SCRYPT_P,1);
  const pass='TesT_şifre_2026';
  const hashed=await hashPassword(pass);
  assert.match(hashed,/^scrypt\$16384\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  assert.equal(await verifyPassword(pass,hashed),true);
  assert.equal(await verifyPassword('wrongPass123',hashed),false);
  assert.equal(await verifyPassword(pass,'badformat'),false);
  assert.notEqual(await hashPassword(pass),hashed);
});

test('session cookie uses __Host HttpOnly Secure SameSite and 30-day max age',()=>{
  const token=randomToken(), header=sessionCookie(token);
  assert.match(header,/^__Host-ih-session=[a-f0-9]{64}; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal(cookieToken(new Request('https://example.com/',{headers:{cookie:'a=1; '+header.split(';')[0]}})),token);
  assert.equal(cookieToken(new Request('https://example.com/',{headers:{cookie:'a=1'}})),null);
  assert.match(expiredSessionCookie(),/Max-Age=0/);
});

test('mutating account endpoints require same-site, same-origin Origin header',()=>{
  const url='https://example.com/api/account/login';
  const local=new Request(url,{method:'POST',headers:{origin:'https://example.com','sec-fetch-site':'same-origin'}});
  assert.equal(sameOriginWrite(local),true);
  assert.equal(sameOriginWrite(new Request(url,{method:'POST',headers:{origin:'https://evil.example'}})),false);
  assert.equal(sameOriginWrite(new Request(url,{method:'POST'})),false);
  assert.equal(sameOriginWrite(new Request(url,{method:'GET'})),true);
});
