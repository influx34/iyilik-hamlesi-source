import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {
  beginAccountGame,accountSyncPending,applyAccountEvent,synchronizeAccountGame,
  repairCompletedMatchAfkPenalties
} from '../account-game-events.mjs';
import {removeMember} from '../membership.mjs';

class LocalD1 {
  constructor(){
    this.db=new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys=ON');
    this.db.exec(readFileSync(new URL('../migrations/0001_accounts.sql',import.meta.url),'utf8'));
  }
  prepare(sql){
    const statement=this.db.prepare(sql);
    return {bind:(...params)=>({
      run:async()=>{
        const r=statement.run(...params);
        return {success:true,meta:{changes:Number(r.changes)}};
      },
      first:async()=>statement.get(...params)||null
    })};
  }
  async batch(statements){
    this.db.exec('BEGIN');
    try {
      const out=[];
      for(const s of statements)out.push(await s.run());
      this.db.exec('COMMIT');return out;
    }catch(err){this.db.exec('ROLLBACK');throw err;}
  }
  get(sql,...args){return this.db.prepare(sql).get(...args);}
  run(sql,...args){return this.db.prepare(sql).run(...args);}
  close(){this.db.close();}
}
function account(db,id,total='0'){
  db.run('INSERT INTO accounts (id,username,username_key,email,email_key,'+
    'password_hash,password_algorithm,email_verified_at,total_exp,created_at,updated_at) '+
    'VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    id,id,id,id+'@example.invalid',id+'@example.invalid','fake','test',1,total,1,1);
}
function room(players,scores){
  const value={code:'ABCD23',status:'playing',players:players.map((x,i)=>({
    id:'p'+i,...x
  }))};
  beginAccountGame(value,10);
  value.status='finished';
  value.game={phase:'finished',players:scores.map((dp,i)=>({id:'p'+i,dp}))};
  return value;
}

test('completed human match archives both results, winners and correct EXP exactly once',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0');account(db,'u1');
    const r=room([{accountId:'u0'},{accountId:'u1'}],[20,10]);
    assert.equal(accountSyncPending(r),true);
    await synchronizeAccountGame(r,db,20);
    assert.equal(accountSyncPending(r),false);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'26');
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u1').total_exp,'10');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM completed_games').n,1);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM account_game_results').n,2);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM game_winners').n,1);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM exp_events').n,2);
    r.accountGame.finishedSynced=false; // simulate a crash before saving outbox ack
    await synchronizeAccountGame(r,db,25);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'26');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM exp_events').n,2);
  }finally{db.close();}
});

test('shared first place records two winners, same EXP and untouched guest privacy',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0');account(db,'u2');
    const r=room([{accountId:'u0'},{},{accountId:'u2'}],[20,11,20]);
    await synchronizeAccountGame(r,db,20);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM game_winners').n,2);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'26');
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u2').total_exp,'26');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM account_game_results').n,2);
    assert.equal(db.get('SELECT place FROM account_game_results WHERE account_id=?','u2').place,1);
  }finally{db.close();}
});

test('starting with a bot archives a zero-EXP human result without award',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0');
    const r=room([{accountId:'u0'},{bot:true}],[20,10]);
    assert.equal(r.accountGame.startedWithBot,true);
    await synchronizeAccountGame(r,db,20);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'0');
    assert.equal(db.get('SELECT earned_exp FROM account_game_results').earned_exp,'0');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM exp_events').n,0);
  }finally{db.close();}
});

test('AFK or early leave loses exactly one EXP, never gets finished reward',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','10');account(db,'u1','0');
    const r=room([{accountId:'u0'},{accountId:'u1'}],[100,20]);
    r.players[0].left=true;r.players[0].bot=true; // bot replacement AFTER match start
    r.status='playing';r.game.phase='scenario';
    await synchronizeAccountGame(r,db,15);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'9');
    await synchronizeAccountGame(r,db,16);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM exp_events WHERE kind=?','afk_penalty').n,1);
    r.status='finished';r.game.phase='finished';
    await synchronizeAccountGame(r,db,20);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM account_game_results').n,1);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'9');
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u1').total_exp,'20');
  }finally{db.close();}
});

test('EXP is lossless as decimal text; repeated zero-balance penalties are idempotent',async()=>{
  const db=new LocalD1();
  try{
    const big='900719925474099312345678901234567890';
    account(db,'u0',big);account(db,'u1');
    await applyAccountEvent(db,{accountId:'u0',gameId:'g1',kind:'match_award',amount:26n,now:10});
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,
      (BigInt(big)+26n).toString());
    await applyAccountEvent(db,{accountId:'u0',gameId:'g1',kind:'match_award',amount:26n,now:11});
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,
      (BigInt(big)+26n).toString());
    await applyAccountEvent(db,{accountId:'u1',gameId:'g2',kind:'afk_penalty',now:12});
    await applyAccountEvent(db,{accountId:'u1',gameId:'g2',kind:'afk_penalty',now:13});
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u1').total_exp,'0');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM exp_events').n,2);
  }finally{db.close();}
});

test('failed SQL transaction leaves balance and event ledger unchanged for retry',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','100');
    const original=db.batch.bind(db);
    let failOnce=true;
    db.batch=async statements=>{
      if(!failOnce)return original(statements);
      failOnce=false;
      db.db.exec('BEGIN');
      try{
        await statements[0].run();
        throw new Error('simulated D1 outage');
      }finally{db.db.exec('ROLLBACK');}
    };
    await assert.rejects(applyAccountEvent(db,{
      accountId:'u0',gameId:'g1',kind:'afk_penalty',now:15
    }),/simulated/);
    assert.equal(db.get('SELECT total_exp FROM accounts').total_exp,'100');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM exp_events').n,0);
    await applyAccountEvent(db,{accountId:'u0',gameId:'g1',kind:'afk_penalty',now:20});
    assert.equal(db.get('SELECT total_exp FROM accounts').total_exp,'99');
  }finally{db.close();}
});

test('concurrent different-game award never logs an event without updating EXP',async()=>{
  const db=new LocalD1();
  try {
    account(db,'u0','0');
    const original=db.batch.bind(db);
    let interleave=true;
    db.batch=async statements=>{
      if(interleave){
        interleave=false;
        // A competing match committed after our read, before our CAS.
        db.run('UPDATE accounts SET total_exp=?,exp_version=exp_version+1 WHERE id=?','7','u0');
        db.run('INSERT INTO exp_events(id,account_id,game_id,kind,delta,created_at) '+
          'VALUES (?,?,?,?,?,?)','event-other','u0','other-game','match_award','7',8);
      }
      return original(statements);
    };
    await assert.rejects(
      applyAccountEvent(db,{accountId:'u0',gameId:'our-game',kind:'match_award',amount:26n,now:10}),
      /constraint|NOT NULL/i
    );
    assert.equal(db.get('SELECT total_exp FROM accounts').total_exp,'7');
    assert.equal(db.get('SELECT exp_version FROM accounts').exp_version,1);
    assert.equal(db.get('SELECT count(*) AS n FROM exp_events').n,1);
    assert.equal(db.get('SELECT count(*) AS n FROM exp_events WHERE game_id=?','our-game').n,0);
    db.batch=original;
    assert.equal(await applyAccountEvent(db,{
      accountId:'u0',gameId:'our-game',kind:'match_award',amount:26n,now:11
    }),true);
    assert.equal(db.get('SELECT total_exp FROM accounts').total_exp,'33');
    assert.equal(db.get('SELECT count(*) AS n FROM exp_events').n,2);
  }finally{db.close();}
});


test('leaving an already-finished room cannot cancel an unsynced reward or create an AFK penalty',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0');account(db,'u1');
    const r=room([{accountId:'u0'},{accountId:'u1'}],[11,8]);
    // Before D1 has archived the finished game, the winner leaves the room.
    removeMember(r,'p0',25);
    assert.equal(r.players[0].left,true);
    assert.equal(r.players[0].bot,undefined);
    assert.equal(r.players[0].leftDuringMatch,undefined);
    await synchronizeAccountGame(r,db,30);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'14');
    assert.equal(db.get('SELECT earned_exp FROM account_game_results WHERE account_id=?','u0').earned_exp,'14');
    assert.equal(db.get('SELECT role FROM game_winners WHERE seat_id=?','p0').role,'registered');
    assert.equal(db.get("SELECT COUNT(*) AS n FROM exp_events WHERE kind='afk_penalty'").n,0);
    removeMember(r,'p1',31);
    assert.equal(accountSyncPending(r),false);
    await synchronizeAccountGame(r,db,32);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'14');
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u1').total_exp,'8');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM exp_events').n,2);
  }finally{db.close();}
});

test('leaving while the game is actually running still incurs a single penalty',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','14');account(db,'u1','0');
    const r=room([{accountId:'u0'},{accountId:'u1'}],[11,8]);
    r.status='playing';r.game.phase='scenario';
    removeMember(r,'p0',25);
    assert.equal(r.players[0].leftDuringMatch,true);
    assert.equal(accountSyncPending(r),true);
    await synchronizeAccountGame(r,db,26);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'13');
    r.status='finished';r.game.phase='finished';
    await synchronizeAccountGame(r,db,30);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM account_game_results WHERE account_id=?','u0').n,0);
    assert.equal(db.get("SELECT COUNT(*) AS n FROM exp_events WHERE kind='afk_penalty'").n,1);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'13');
  }finally{db.close();}
});

test('historic false penalty on an awarded match is refunded once; unrelated real AFK stays',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0');account(db,'u1');
    const r=room([{accountId:'u0'},{accountId:'u1'}],[11,8]);
    await synchronizeAccountGame(r,db,20);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'14');
    await applyAccountEvent(db,{accountId:'u0',gameId:r.accountGame.id,kind:'afk_penalty',now:25});
    await applyAccountEvent(db,{accountId:'u0',gameId:'other-unfinished-game',kind:'afk_penalty',now:26});
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'12');
    assert.equal(await repairCompletedMatchAfkPenalties(db,'u0',30),1);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'13');
    assert.equal(db.get("SELECT delta FROM exp_events WHERE account_id='u0' AND game_id=? AND kind='afk_penalty'",r.accountGame.id).delta,'0');
    assert.equal(db.get("SELECT delta FROM exp_events WHERE account_id='u0' AND game_id='other-unfinished-game'").delta,'-1');
    assert.equal(await repairCompletedMatchAfkPenalties(db,'u0',31),0);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'13');
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u1').total_exp,'8');
  }finally{db.close();}
});

test('completed zero-EXP bot match is also immune to historic false departure penalties',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','5');
    const r=room([{accountId:'u0'},{bot:true}],[11,8]);
    await synchronizeAccountGame(r,db,20);
    assert.equal(db.get('SELECT earned_exp FROM account_game_results WHERE account_id=?','u0').earned_exp,'0');
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'5');
    await applyAccountEvent(db,{accountId:'u0',gameId:r.accountGame.id,kind:'afk_penalty',now:25});
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'4');
    assert.equal(await repairCompletedMatchAfkPenalties(db,'u0',26),1);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'5');
    assert.equal(db.get("SELECT COUNT(*) AS n FROM exp_events WHERE kind='match_award'").n,0);
    assert.equal(await repairCompletedMatchAfkPenalties(db,'u0',27),0);
  }finally{db.close();}
});


test('a room started with bots never deducts EXP when a verified human leaves early',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','14');account(db,'u1','30');
    const r=room([{accountId:'u0'},{accountId:'u1'},{bot:true}],[20,15,10]);
    assert.equal(r.accountGame.startedWithBot,true);
    r.status='playing';r.game.phase='scenario';
    r.players[0].left=true;r.players[0].leftDuringMatch=true;
    r.players[0].bot=true;r.players[0].afkReplaced=true;
    // Even a two-turn AFK replacement is free in a match ineligible for EXP.
    assert.equal(accountSyncPending(r),false);
    assert.equal(await synchronizeAccountGame(r,db,25),false);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'14');
    assert.equal(db.get("SELECT COUNT(*) AS n FROM exp_events WHERE kind='afk_penalty'").n,0);
    r.status='finished';r.game.phase='finished';
    assert.equal(accountSyncPending(r),true);
    await synchronizeAccountGame(r,db,30);
    assert.equal(db.get('SELECT started_with_bot FROM completed_games').started_with_bot,1);
    assert.equal(db.get('SELECT earned_exp FROM account_game_results WHERE account_id=?','u1').earned_exp,'0');
    assert.equal(db.get('SELECT count(*) AS n FROM account_game_results WHERE account_id=?','u0').n,0);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'14');
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u1').total_exp,'30');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM exp_events').n,0);
  }finally{db.close();}
});

test('a bot-start match that is abandoned before finishing does not deduct EXP',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','5');
    const r=room([{accountId:'u0'},{bot:true}],[10,8]);
    r.status='playing';r.game.phase='scenario';
    r.players[0].left=true;r.players[0].leftDuringMatch=true;r.players[0].bot=true;
    assert.equal(accountSyncPending(r),false);
    assert.equal(await synchronizeAccountGame(r,db,50),false);
    assert.equal(db.get('SELECT total_exp FROM accounts').total_exp,'5');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM exp_events').n,0);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM completed_games').n,0);
  }finally{db.close();}
});

test('a match started with humans still penalizes AFK and rewards other humans after bot replacement',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','14');account(db,'u1','2');
    const r=room([{accountId:'u0'},{accountId:'u1'}],[20,11]);
    assert.equal(r.accountGame.startedWithBot,false);
    r.status='playing';r.game.phase='scenario';
    r.players[0].left=true;r.players[0].bot=true;r.players[0].afkReplaced=true;
    assert.equal(accountSyncPending(r),true);
    await synchronizeAccountGame(r,db,25);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'13');
    assert.equal(db.get("SELECT COUNT(*) AS n FROM exp_events WHERE kind='afk_penalty'").n,1);
    r.status='finished';r.game.phase='finished';
    await synchronizeAccountGame(r,db,30);
    assert.equal(db.get('SELECT started_with_bot FROM completed_games').started_with_bot,0);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'13');
    assert.equal(db.get('SELECT earned_exp FROM account_game_results WHERE account_id=?','u1').earned_exp,'11');
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u1').total_exp,'13');
  }finally{db.close();}
});

test('a recorded bot-start penalty in a still-persisted room is refunded exactly once',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','14');
    const r=room([{accountId:'u0'},{bot:true}],[12,9]);
    r.status='playing';r.game.phase='scenario';
    r.players[0].left=true;r.players[0].bot=true;r.players[0].leftDuringMatch=true;
    // A stored penalty from a previous Worker release, with room still alive.
    await applyAccountEvent(db,{accountId:'u0',gameId:r.accountGame.id,kind:'afk_penalty',now:20});
    r.accountGame.penalized.push('u0');
    assert.equal(db.get('SELECT total_exp FROM accounts').total_exp,'13');
    assert.equal(accountSyncPending(r),true);
    await synchronizeAccountGame(r,db,25);
    assert.equal(db.get('SELECT total_exp FROM accounts').total_exp,'14');
    assert.equal(db.get("SELECT delta FROM exp_events WHERE kind='afk_penalty'").delta,'0');
    assert.equal(r.accountGame.botPenaltiesRefunded,true);
    assert.equal(accountSyncPending(r),false);
    await synchronizeAccountGame(r,db,30);
    assert.equal(db.get('SELECT total_exp FROM accounts').total_exp,'14');
  }finally{db.close();}
});

test('historic abandoned bot-start game with no personal finished result can be refunded when its completed-game proof exists',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','10');account(db,'u1','0');
    const r=room([{accountId:'u0'},{accountId:'u1'},{bot:true}],[20,11,5]);
    r.players[0].left=true;r.players[0].leftDuringMatch=true;r.players[0].bot=true;
    await synchronizeAccountGame(r,db,20);
    assert.equal(db.get('SELECT started_with_bot FROM completed_games').started_with_bot,1);
    assert.equal(db.get('SELECT count(*) AS n FROM account_game_results WHERE account_id=?','u0').n,0);
    await applyAccountEvent(db,{accountId:'u0',gameId:r.accountGame.id,kind:'afk_penalty',now:22});
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'9');
    assert.equal(await repairCompletedMatchAfkPenalties(db,'u0',25),1);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'10');
    assert.equal(db.get("SELECT delta FROM exp_events WHERE kind='afk_penalty'").delta,'0');
    assert.equal(await repairCompletedMatchAfkPenalties(db,'u0',26),0);
  }finally{db.close();}
});

test('old real-human AFK penalty without a completed record is not refunded',async()=>{
  const db=new LocalD1();
  try{
    account(db,'u0','10');
    await applyAccountEvent(db,{accountId:'u0',gameId:'incomplete-human-match',kind:'afk_penalty',now:15});
    assert.equal(await repairCompletedMatchAfkPenalties(db,'u0',20),0);
    assert.equal(db.get('SELECT total_exp FROM accounts WHERE id=?','u0').total_exp,'9');
    assert.equal(db.get("SELECT delta FROM exp_events WHERE kind='afk_penalty'").delta,'-1');
  }finally{db.close();}
});
