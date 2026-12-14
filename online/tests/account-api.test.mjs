// End-to-end account-route regression tests using real SQLite SQL semantics.
// Node 22's built-in sqlite is used as a D1-shaped local adapter; no remote
// database, user credentials or email provider are required.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleAccountRequest,verifiedGameIdentity} from '../account-api.mjs';
import {applyAccountEvent} from '../account-game-events.mjs';
import {GAME_SERVICES} from '../game-router.mjs';

const root=new URL('../migrations/',import.meta.url);
class LocalD1 {
  constructor() {
    this.db=new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys=ON');
    for(const name of ['0001_accounts.sql','0002_auth_rate_limits.sql','0003_legal_records.sql','0005_admin.sql','0006_staff_controls.sql','0007_staff_notifications.sql','0008_warning_receipts.sql'])
      this.db.exec(readFileSync(new URL(name,root),'utf8'));
  }
  prepare(sql) {
    const stmt=this.db.prepare(sql);
    return {bind:(...args)=>({
      run:async()=>{
        const result=stmt.run(...args);
        return {success:true,meta:{changes:Number(result.changes)}};
      },
      first:async()=>stmt.get(...args)||null,
      all:async()=>({results:stmt.all(...args)})
    })};
  }
  async batch(statements){
    this.db.exec('BEGIN');
    try {
      const result=[];
      for(const statement of statements)result.push(await statement.run());
      this.db.exec('COMMIT');
      return result;
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  close(){this.db.close();}
  run(sql,...args){return this.db.prepare(sql).run(...args);}
  get(sql,...args){return this.db.prepare(sql).get(...args);}
}

function fixture(){
  const db=new LocalD1(),sent=[];
  return {
    db,sent,
    env:{
      EMAIL_BLOCK_HMAC_KEY:'test-only-hmac-key-with-at-least-32-characters',
      ACCOUNTS_DB:db,
      ACCOUNT_MAILER_SHARED_SECRET:'test-only-internal-mailer-key-1234567890',
      ACCOUNT_MAILER:{
        async fetch(request){
          assert.equal(new URL(request.url).hostname,'account-mailer.internal');
          assert.equal(request.headers.get('x-ih-mailer-key'),
            'test-only-internal-mailer-key-1234567890');
          const message=await request.json();
          sent.push(message);
          return new Response(null,{status:204});
        }
      }
    },
    async call(path,method='GET',payload,cookie,ip='203.0.113.9') {
      const headers={'cf-connecting-ip':ip,'sec-fetch-site':'same-origin'};
      if(method!=='GET')headers.origin='https://iyilik.invalid';
      if(cookie)headers.cookie=cookie;
      if(payload!==undefined)headers['content-type']='application/json';
      const request=new Request('https://iyilik.invalid/api/account/'+path,{
        method,headers,...(payload!==undefined?{body:JSON.stringify(payload)}:{})
      });
      const response=await handleAccountRequest(request,this.env);
      const data=await response.json();
      return {status:response.status,data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
    }
  };
}

const REGISTER={
  username:'İyilik_123',email:'PLAYER@example.invalid',
  password:'Doğrulanmış_parola_2026',avatarId:5,
  kvkkAcknowledged:true,privacyAccepted:true
};
const getCode=message=>new URLSearchParams(new URL(message.link).hash.slice(1)).get(
  message.template==='verify_email'?'account_verify':'account_reset'
);

test('avatar updates sync only the verified account identity to the internal room service',async()=>{
 const f=fixture();try{
  await f.call('register','POST',REGISTER);await f.call('verify','POST',{token:getCode(f.sent[0])});
  const signed=await f.call('login','POST',{identifier:REGISTER.username,password:REGISTER.password});
  const accountId=f.db.get('SELECT id FROM accounts').id,requests=[];
  f.env.GAMES={getByName(name){assert.ok(GAME_SERVICES.includes(name));return {async fetch(request){requests.push({name,url:request.url,body:await request.json()});return Response.json({ok:true});}};}};
  const result=await f.call('avatar','PATCH',{avatarId:7,accountId:'forged-id'},signed.cookie);
  assert.equal(result.status,200);assert.equal(f.db.get('SELECT avatar_id FROM accounts').avatar_id,7);
  assert.equal(requests[0].url,'https://iyilik.invalid/api/internal/account-avatar');assert.deepEqual(requests[0].body,{accountId,avatarId:7});
  assert.equal((await f.call('avatar','PATCH',{avatarId:4})).status,401);assert.equal(requests.length,GAME_SERVICES.length);assert.deepEqual(requests.map(request=>request.name),GAME_SERVICES);
 }finally{f.db.close();}
});

test('account API is off when D1 is not bound; mutating requests need Origin',async()=>{
  const response=await handleAccountRequest(
    new Request('https://iyilik.invalid/api/account/me'),{}
  );
  assert.equal(response.status,503);
  const f=fixture();
  try {
    const blocked=await handleAccountRequest(
      new Request('https://iyilik.invalid/api/account/logout',{method:'POST'}),
      f.env
    );
    assert.equal(blocked.status,403);
  } finally {f.db.close();}
});

test('username updates sync only the authenticated identity and remain committed if room service retries',async()=>{
 const f=fixture();try{
  await f.call('register','POST',REGISTER);await f.call('verify','POST',{token:getCode(f.sent[0])});
  const signed=await f.call('login','POST',{identifier:REGISTER.username,password:REGISTER.password}),requests=[];
  const accountId=f.db.get('SELECT id FROM accounts').id;
  f.env.GAMES={getByName(){return {async fetch(request){requests.push({url:request.url,body:await request.json()});throw Error('temporary room outage');}};}};
  const result=await f.call('username','PATCH',{username:'Renamed',accountId:'forged-id'},signed.cookie);
  assert.equal(result.status,200);assert.equal(f.db.get('SELECT username FROM accounts').username,'Renamed');
  assert.equal(requests.length,GAME_SERVICES.length);assert.ok(requests.every(request=>request.url==='https://iyilik.invalid/api/internal/account-identity'&&request.body.accountId===accountId&&request.body.username==='Renamed'));
  assert.equal((await f.call('username','PATCH',{username:'Again'},signed.cookie)).status,429);
 }finally{f.db.close();}
});

test('registration requires both document acknowledgments and mailer; email must be verified before login',async()=>{
  const f=fixture();
  try {
    assert.equal((await f.call('register','POST',{...REGISTER,kvkkAcknowledged:false})).status,400);
    assert.equal((await f.call('register','POST',{...REGISTER,privacyAccepted:false})).status,400);
    assert.equal(f.db.get('SELECT count(*) AS n FROM accounts').n,0);
    const r=await f.call('register','POST',REGISTER);
    assert.equal(r.status,202);
    assert.equal(f.sent.length,1);
    assert.equal(f.sent[0].template,'verify_email');
    assert.equal(f.sent[0].to,REGISTER.email);
    assert.equal(f.db.get('SELECT email_key FROM accounts').email_key,'player@example.invalid');
    const legal=f.db.get('SELECT kvkk_notice_version,privacy_policy_version,kvkk_notice_acknowledged_at,privacy_policy_accepted_at FROM account_legal_records');
    assert.equal(legal.kvkk_notice_version,'2026-10-24-v2');
    assert.equal(legal.privacy_policy_version,'2026-10-24-v2');
    assert.ok(legal.kvkk_notice_acknowledged_at>0);
    assert.ok(legal.privacy_policy_accepted_at>0);
    assert.equal((await f.call('login','POST',{
      identifier:REGISTER.username,password:REGISTER.password
    })).status,403);
    assert.equal((await f.call('verify','POST',{token:getCode(f.sent[0])})).status,200);
    assert.equal((await f.call('verify','POST',{token:getCode(f.sent[0])})).status,400);
    const login=await f.call('login','POST',{
      identifier:'player@EXAMPLE.INVALID',password:REGISTER.password
    });
    assert.equal(login.status,200);
    assert.match(login.cookie,/^__Host-ih-session=[a-f0-9]{64}$/);
    const profile=await f.call('me','GET',undefined,login.cookie);
    assert.equal(profile.data.authenticated,true);
    assert.equal(profile.data.account.username,'İyilik_123');
    assert.equal(profile.data.account.avatarId,5);
    assert.equal(profile.data.account.totalExp,'0');
    assert.equal(profile.data.account.level,1);
    assert.ok(!JSON.stringify(profile.data).includes('password_hash'));
    assert.ok(!JSON.stringify(profile.data).includes('token_hash'));
    const avatar=await f.call('avatar','PATCH',{avatarId:7},login.cookie);
    assert.equal(avatar.status,200);
    const rename=await f.call('username','PATCH',{username:'Yeni_İsim'},login.cookie);
    assert.equal(rename.status,200);
    assert.equal((await f.call('username','PATCH',{username:'Tekrar_İsim'},login.cookie)).status,429);
    assert.equal((await f.call('me','GET',undefined,login.cookie)).data.account.username,'Yeni_İsim');
    assert.equal((await f.call('logout','POST',{},login.cookie)).status,200);
    assert.equal((await f.call('me','GET',undefined,login.cookie)).data.authenticated,false);
  }finally{f.db.close();}
});

test('resending confirmation invalidates previous link; duplicate email refused',async()=>{
  const f=fixture();
  try {
    assert.equal((await f.call('register','POST',REGISTER)).status,202);
    const first=getCode(f.sent.at(-1));
    assert.equal((await f.call('register','POST',{
      ...REGISTER,username:'Farklı_Ad'
    })).status,409);
    assert.equal((await f.call('resend','POST',{email:REGISTER.email})).status,200);
    const second=getCode(f.sent.at(-1));
    assert.notEqual(first,second);
    assert.equal((await f.call('verify','POST',{token:first})).status,400);
    assert.equal((await f.call('verify','POST',{token:second})).status,200);
  }finally{f.db.close();}
});

test('password reset invalidates old token and active session; deletion cascades',async()=>{
  const f=fixture();
  try {
    assert.equal((await f.call('register','POST',REGISTER)).status,202);
    assert.equal((await f.call('verify','POST',{token:getCode(f.sent.at(-1))})).status,200);
    const login=await f.call('login','POST',{
      identifier:REGISTER.username,password:REGISTER.password
    });
    assert.equal(login.status,200);
    assert.equal((await f.call('password/reset-request','POST',{
      email:REGISTER.email
    })).status,200);
    const code=getCode(f.sent.at(-1));
    assert.equal((await f.call('password/reset-confirm','POST',{
      token:code,password:'DahaGüçlü_Şifre_2027'
    })).status,200);
    assert.equal((await f.call('password/reset-confirm','POST',{
      token:code,password:'DahaGüçlü_Şifre_2028'
    })).status,400);
    assert.equal((await f.call('me','GET',undefined,login.cookie)).data.authenticated,false);
    assert.equal((await f.call('login','POST',{
      identifier:REGISTER.username,password:REGISTER.password
    })).status,401);
    const updated=await f.call('login','POST',{
      identifier:REGISTER.username,password:'DahaGüçlü_Şifre_2027'
    });
    assert.equal(updated.status,200);
    assert.equal((await f.call('delete','POST',{
      password:'wrong-password',confirm:true
    },updated.cookie)).status,403);
    assert.equal((await f.call('delete','POST',{
      password:'DahaGüçlü_Şifre_2027',confirm:true
    },updated.cookie)).status,200);
    assert.equal(f.db.get('SELECT count(*) AS n FROM accounts').n,0);
    assert.equal(f.db.get('SELECT count(*) AS n FROM account_sessions').n,0);
    assert.equal(f.db.get('SELECT count(*) AS n FROM account_links').n,0);
    assert.equal(f.db.get('SELECT count(*) AS n FROM account_legal_records').n,0);
  }finally{f.db.close();}
});

test('history shows only personal summary and includes shared winners',async()=>{
  const f=fixture();
  try {
    await f.call('register','POST',REGISTER);
    await f.call('verify','POST',{token:getCode(f.sent[0])});
    const login=await f.call('login','POST',{
      identifier:REGISTER.username,password:REGISTER.password
    });
    const account=f.db.get('SELECT id FROM accounts');
    f.db.run(
      'INSERT INTO completed_games(id,room_code,started_at,finished_at,started_with_bot,player_count) '+
      "VALUES ('game1','ABCDEF',1,20,0,3)"
    );
    f.db.run(
      'INSERT INTO account_game_results(game_id,account_id,place,net_dp,earned_exp,finished_at) '+
      "VALUES ('game1',?,1,20,'26',20)",account.id
    );
    f.db.run(
      "INSERT INTO game_winners(game_id,seat_id,account_id,role) VALUES ('game1','p0',?,'registered')",account.id
    );
    f.db.run(
      "INSERT INTO game_winners(game_id,seat_id,account_id,role) VALUES ('game1','p1',NULL,'guest')"
    );
    const history=await f.call('history','GET',undefined,login.cookie);
    assert.equal(history.status,200);
    assert.equal(history.data.games.length,1);
    assert.deepEqual(history.data.games[0].winners,['İyilik_123','Misafir oyuncu']);
    assert.equal(history.data.games[0].netDp,20);
    assert.ok(!('email' in history.data.games[0]));
    const profile=(await f.call('me','GET',undefined,login.cookie)).data.account;
    assert.equal(profile.played,1);assert.equal(profile.wins,1);
  }finally{f.db.close();}
});

test('history API exposes only ten newest matches, without older-page access',async()=>{
  const f=fixture();
  try{
    await f.call('register','POST',REGISTER);
    await f.call('verify','POST',{token:getCode(f.sent[0])});
    const login=await f.call('login','POST',{
      identifier:REGISTER.username,password:REGISTER.password
    });
    const id=f.db.get('SELECT id FROM accounts').id;
    for(let i=0;i<12;i++){
      const gameId='game'+i;
      f.db.run('INSERT INTO completed_games(id,room_code,started_at,finished_at,started_with_bot,player_count) VALUES (?,?,?,?,?,?)',
        gameId,'ABCDEF',1,100+i,0,2);
      f.db.run('INSERT INTO account_game_results(game_id,account_id,place,net_dp,earned_exp,finished_at) VALUES (?,?,?,?,?,?)',
        gameId,id,1,i,String(i+1),100+i);
    }
    const history=await f.call('history','GET',undefined,login.cookie);
    assert.equal(history.status,200);
    assert.equal(history.data.games.length,10);
    assert.equal(history.data.games[0].gameId,'game11');
    assert.equal(history.data.games.at(-1).gameId,'game2');
    const older=await f.call('history?offset=10','GET',undefined,login.cookie);
    assert.deepEqual(older.data.games.map(g=>g.gameId),history.data.games.map(g=>g.gameId));
    const profile=(await f.call('me','GET',undefined,login.cookie)).data.account;
    assert.equal(profile.played,12); // Lifetime stats remain separate from the ten-item display.
  }finally{f.db.close();}
});

test('per-IP request rate limit rejects repetitive login attempts',async()=>{
  const f=fixture();
  try {
    for(let i=0;i<10;i++){
      const r=await f.call('login','POST',{identifier:'Yok123',password:'some-secret'},null,'198.51.100.44');
      assert.equal(r.status,401);
    }
    assert.equal((await f.call('login','POST',{
      identifier:'Yok123',password:'some-secret'
    },null,'198.51.100.44')).status,429);
  }finally{f.db.close();}
});

test('game seat identity derives from verified session cookie, never a spoofed client header',async()=>{
  const f=fixture();
  try {
    await f.call('register','POST',REGISTER);
    assert.equal(await verifiedGameIdentity(
      new Request('https://iyilik.invalid/api/rooms',{
        headers:{'x-ih-account-id':'attacker-controlled'}
      }),f.env),null);
    await f.call('verify','POST',{token:getCode(f.sent[0])});
    const signed=await f.call('login','POST',{
      identifier:REGISTER.username,password:REGISTER.password
    });
    assert.equal(signed.status,200);
    const authenticated=new Request('https://iyilik.invalid/api/rooms',{
      method:'POST',headers:{
        cookie:signed.cookie,
        'x-ih-account-id':'fake-account-id',
        'x-ih-account-avatar':'9'
      },body:'{}'
    });
    const identity=await verifiedGameIdentity(authenticated,f.env);
    assert.equal(identity.username,'İyilik_123');
    assert.equal(identity.avatarId,5);
    assert.notEqual(identity.id,'fake-account-id');
    assert.ok(identity.id.length>10);
    assert.equal(await verifiedGameIdentity(
      new Request('https://iyilik.invalid/api/rooms',{headers:{cookie:'fake=1'}}),f.env),null);
  }finally{f.db.close();}
});


test('profile reconciles a credited match versus an invalid AFK cut without altering history or real penalties',async()=>{
  const f=fixture();
  try{
    await f.call('register','POST',REGISTER);
    await f.call('verify','POST',{token:getCode(f.sent[0])});
    const login=await f.call('login','POST',{
      identifier:REGISTER.username,password:REGISTER.password
    });
    const id=f.db.get('SELECT id FROM accounts').id;
    f.db.run('INSERT INTO completed_games(id,room_code,started_at,finished_at,started_with_bot,player_count) VALUES (?,?,?,?,?,?)',
      'game14','ABC234',1,20,0,2);
    f.db.run('INSERT INTO account_game_results(game_id,account_id,place,net_dp,earned_exp,finished_at) VALUES (?,?,?,?,?,?)',
      'game14',id,1,11,'14',20);
    await applyAccountEvent(f.db,{accountId:id,gameId:'game14',kind:'match_award',amount:14n,now:21});
    await applyAccountEvent(f.db,{accountId:id,gameId:'game14',kind:'afk_penalty',now:22});
    await applyAccountEvent(f.db,{accountId:id,gameId:'abandoned-game',kind:'afk_penalty',now:23});
    assert.equal(f.db.get('SELECT total_exp FROM accounts').total_exp,'12');
    const response=await f.call('me','GET',undefined,login.cookie);
    assert.equal(response.status,200);
    assert.equal(response.data.account.totalExp,'13');
    assert.equal(response.data.account.level,2);
    assert.equal(response.data.account.afkPenaltyCount,1);
    assert.equal(f.db.get("SELECT delta FROM exp_events WHERE game_id='game14' AND kind='afk_penalty'").delta,'0');
    assert.equal(f.db.get("SELECT delta FROM exp_events WHERE game_id='abandoned-game' AND kind='afk_penalty'").delta,'-1');
    const history=await f.call('history','GET',undefined,login.cookie);
    assert.equal(history.data.games[0].earnedExp,'14');
    assert.equal((await f.call('me','GET',undefined,login.cookie)).data.account.totalExp,'13');
  }finally{f.db.close();}
});
