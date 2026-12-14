// Full local register/verification/login regression; never contacts real users or mail services.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {scryptSync} from 'node:crypto';
import {handleAccountRequest} from '../account-api.mjs';
import {SCRYPT_N,SCRYPT_R,SCRYPT_P} from '../account-security.mjs';

function fixture(){
  const db=new DatabaseSync(':memory:'),sent=[];
  db.exec('PRAGMA foreign_keys=ON');
  const root=new URL('../migrations/',import.meta.url);
  for(const name of readdirSync(root).filter(name=>/^\d+.*\.sql$/.test(name)).sort())
    db.exec(readFileSync(new URL(name,root),'utf8'));
  const adapter={
    prepare(sql){
      const stmt=db.prepare(sql);
      return {bind:(...args)=>({
        run:async()=>({success:true,meta:{changes:Number(stmt.run(...args).changes)}}),
        first:async()=>stmt.get(...args)||null,
        all:async()=>({results:stmt.all(...args)})
      })};
    },
    async batch(statements){
      db.exec('BEGIN');
      try{const results=[];for(const statement of statements)results.push(await statement.run());db.exec('COMMIT');return results;}
      catch(error){db.exec('ROLLBACK');throw error;}
    }
  };
  const env={ACCOUNTS_DB:adapter,EMAIL_BLOCK_HMAC_KEY:'test-only-hmac-key-with-at-least-32-characters',
    ACCOUNT_MAILER_SHARED_SECRET:'test-only-mailer-key-with-at-least-32-characters',
    ACCOUNT_MAILER:{async fetch(request){sent.push(await request.json());return new Response(null,{status:204});}}};
  return {db,sent,
    async call(path,payload,cookie){
      const method=path==='me'?'GET':'POST';
      const headers={origin:'https://iyilik.invalid','sec-fetch-site':'same-origin','cf-connecting-ip':'203.0.113.8','content-type':'application/json'};
      if(cookie)headers.cookie=cookie;
      const response=await handleAccountRequest(new Request('https://iyilik.invalid/api/account/'+path,{
        method,headers,...(payload===undefined?{}:{body:JSON.stringify(payload)})
      }),env);
      return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
    }
  };
}

const registration=password=>({username:'UnicodeTest',email:'unicode@example.invalid',password,avatarId:3,kvkkAcknowledged:true,privacyAccepted:true});
async function registerAndVerify(f,password){
  const registered=await f.call('register',registration(password));
  assert.equal(registered.status,202,JSON.stringify(registered.data));
  const token=new URLSearchParams(new URL(f.sent[0].link).hash.slice(1)).get('account_verify');
  assert.equal((await f.call('verify',{token})).status,200);
}

test('256-codepoint passwords containing supplementary Unicode characters register, verify and log in',async()=>{
  // These are accepted by checkPassword but exceed 256 UTF-16 code units.
  for(const password of ['🧡'.repeat(256),'A'.repeat(127)+'🧡'.repeat(129)]){
    assert.equal([...password].length,256);
    assert.ok(password.length>256);
    assert.ok(new TextEncoder().encode(password).length<=1024);
    const f=fixture();
    try{
      await registerAndVerify(f,password);
      for(const identifier of ['UnicodeTest','unicode@example.invalid']){
        const signed=await f.call('login',{identifier,password});
        assert.equal(signed.status,200,JSON.stringify(signed.data));
        assert.ok(signed.cookie);
        assert.equal((await f.call('me',undefined,signed.cookie)).data.authenticated,true);
      }
      assert.equal((await f.call('login',{identifier:'UnicodeTest',password:password.slice(0,-2)+'💙'})).status,401);
    }finally{f.db.close();}
  }
});

test('login preserves compatibility with an existing stored password that current signup rules reject',async()=>{
  const f=fixture();
  try{
    await registerAndVerify(f,'Current_Valid_123');
    const password='password123',salt=Buffer.alloc(16,7);
    const key=scryptSync(password,salt,32,{N:SCRYPT_N,r:SCRYPT_R,p:SCRYPT_P,maxmem:64*1024*1024});
    const encoded=['scrypt',SCRYPT_N,SCRYPT_R,SCRYPT_P,salt.toString('hex'),key.toString('hex')].join('$');
    f.db.prepare('UPDATE accounts SET password_hash=?').run(encoded);
    const signed=await f.call('login',{identifier:'UnicodeTest',password});
    assert.equal(signed.status,200,JSON.stringify(signed.data));
    assert.equal((await f.call('me',undefined,signed.cookie)).data.authenticated,true);
  }finally{f.db.close();}
});
