// Durable, idempotent account progress records for a completed online game.
// Only the GameRoom Durable Object invokes these functions. Never trust client
// supplied scores, account identifiers, ranks or EXP values.
import {
  competitionRanking, eligibleMatchExp, parseTotalExp, applyAfkPenalty
} from './progression.mjs';

const q=(db,sql,...values)=>db.prepare(sql).bind(...values);
const changes=result=>Number(result?.meta?.changes||0);

export function beginAccountGame(room,now){
  // The match identity and bot eligibility are fixed at the moment it starts.
  room.accountGame={
    id:crypto.randomUUID(),
    startedAt:now,
    startedWithBot:room.players.some(p=>!!p.bot),
    playerCount:room.players.length,
    participants:room.players.filter(p=>p.accountId).map(p=>({
      seatId:p.id,accountId:p.accountId
    })),
    penalized:[],
    finishedSynced:false,
    finishedAt:null,
    retryAt:null
  };
}

function formerPlayer(room,seatId){
  return room.players.find(p=>p.id===seatId);
}
function abandoned(room,seatId){
  const player=formerPlayer(room,seatId);
  if(player?.adminRemoved)return false;
  // A finished-game departure must never cancel a completed reward or
  // create an AFK penalty. Keep the pre-fix fallback for active old rooms.
  return !!(player?.afkReplaced || player?.leftDuringMatch ||
    (player?.left && (room.status==='playing' ||
      (player.accountId && room.accountGame?.penalized?.includes(player.accountId)))));
}
export function accountSyncPending(room){
  const m=room.accountGame;
  if(!m||!m.participants.length)return false;
  // Only matches that STARTED with all-human seats are eligible for EXP.
  // Therefore bot-start matches cannot charge an AFK/early-leave penalty.
  const unfinishedPenalty=m.startedWithBot===false &&
    m.participants.some(p=>abandoned(room,p.seatId)&&!m.penalized.includes(p.accountId));
  const legacyBotPenalty=m.startedWithBot===true &&
    m.penalized.length>0 && !m.botPenaltiesRefunded;
  return unfinishedPenalty || legacyBotPenalty ||
    (room.status==='finished'&&!m.finishedSynced);
}

// SQLite/D1 batch executes as one transaction. A conditional CAS update is
// followed by an INSERT that is permitted only when the CAS version advanced.
// A repeated event never advances EXP. Decimal TEXT preserves BigInt precision.
export async function applyAccountEvent(db,{accountId,gameId,kind,amount=0n,now}){
  if(!['match_award','afk_penalty'].includes(kind))throw Error('Bad event kind');
  const previous=await q(db,
    'SELECT id FROM exp_events WHERE account_id=? AND game_id=? AND kind=?',
    accountId,gameId,kind).first();
  if(previous)return false;
  const current=await q(db,
    'SELECT total_exp,exp_version FROM accounts WHERE id=?',accountId).first();
  if(!current)return false; // The owner has permanently deleted the account.
  const old=parseTotalExp(current.total_exp);
  const newer=kind==='afk_penalty'?applyAfkPenalty(old):old+BigInt(amount);
  if(newer<0n)throw Error('Invalid EXP');
  const version=current.exp_version;
  if(!Number.isSafeInteger(version)||version<0)throw Error('Invalid EXP version');
  const delta=(newer-old).toString();
  const eventId=crypto.randomUUID();
  const results=await db.batch([
    q(db,'UPDATE accounts SET total_exp=?,exp_version=exp_version+1,updated_at=? '+
      'WHERE id=? AND total_exp=? AND exp_version=? AND NOT EXISTS ('+
      'SELECT 1 FROM exp_events WHERE account_id=? AND game_id=? AND kind=?)',
      newer.toString(),now,accountId,old.toString(),version,accountId,gameId,kind),
    // SQLite changes() refers to THIS transaction's immediately prior UPDATE.
    // If CAS failed, NULL violates account_id NOT NULL and D1 rolls the entire
    // batch back. Merely checking the new version is unsafe: a competing
    // match may have advanced it and could otherwise create an unpaid event.
    q(db,'INSERT INTO exp_events(id,account_id,game_id,kind,delta,created_at) '+
      'SELECT ?,CASE WHEN changes()=1 THEN ? ELSE NULL END,?,?,?,?',
      eventId,accountId,gameId,kind,delta,now)
  ]);
  if(changes(results[0])!==1||changes(results[1])!==1){
    const exists=await q(db,
      'SELECT id FROM exp_events WHERE account_id=? AND game_id=? AND kind=?',
      accountId,gameId,kind).first();
    if(exists)return false;
    throw Error('Concurrent account update; retry required');
  }
  return true;
}

async function archiveFinishedGame(room,db,now){
  const m=room.accountGame;
  const finishedAt=m.finishedAt||now;
  m.finishedAt=finishedAt;
  if(room.game?.phase!=='finished')throw Error('Cannot archive unfinished game');
  const scores=competitionRanking(room.game.players.map(p=>({
    id:p.id,netDp:p.dp
  })));
  const rows=scores.map(p=>({
    ...p,member:formerPlayer(room,p.id)
  }));
  const statements=[
    q(db,'INSERT OR IGNORE INTO completed_games('+
      'id,room_code,started_at,finished_at,started_with_bot,player_count) '+
      'VALUES (?,?,?,?,?,?)',
      m.id,room.code,m.startedAt,finishedAt,m.startedWithBot?1:0,m.playerCount)
  ];
  for(const p of rows.filter(p=>p.rank===1)){
    const role=p.member?.bot?'bot':p.member?.accountId?'registered':'guest';
    statements.push(q(db,
      'INSERT OR IGNORE INTO game_winners(game_id,seat_id,account_id,role) '+
      'VALUES (?,?,(SELECT id FROM accounts WHERE id=?),?)',
      m.id,p.id,role==='registered'?p.member.accountId:null,role));
  }
  const eligible=[];
  for(const p of rows){
    const participant=m.participants.find(x=>x.seatId===p.id);
    if(!participant||abandoned(room,p.id))continue;
    const earned=eligibleMatchExp({
      verifiedAccount:true,startedWithBot:m.startedWithBot!==false,
      finished:true,leftAfk:false,leftEarly:false,
      netDp:p.netDp,rank:p.rank,playersAtStart:m.playerCount
    });
    eligible.push({accountId:participant.accountId,earned});
    statements.push(q(db,
      'INSERT OR IGNORE INTO account_game_results('+
      'game_id,account_id,place,net_dp,earned_exp,finished_at) '+
      'SELECT ?,id,?,?,?,? FROM accounts WHERE id=?',
      m.id,p.rank,p.netDp,earned.toString(),finishedAt,participant.accountId));
  }
  await db.batch(statements);
  return eligible;
}

export async function synchronizeAccountGame(room,db,now){
  if(!accountSyncPending(room))return false;
  const m=room.accountGame;
  if(m.startedWithBot===true){
    // Compensate historical penalties still attached to a persisted bot-start
    // room. Existing per-game event records make refunds idempotent.
    if(m.penalized.length && !m.botPenaltiesRefunded){
      for(const p of m.participants.filter(p=>m.penalized.includes(p.accountId)))
        await refundBotStartAfkPenalty(db,{accountId:p.accountId,gameId:m.id,now});
      m.botPenaltiesRefunded=true;
    }
  }else if(m.startedWithBot===false){
    // An AFK bot replacing a human AFTER the start does not change eligibility.
    for(const p of m.participants){
      if(abandoned(room,p.seatId)&&!m.penalized.includes(p.accountId)){
        await applyAccountEvent(db,{
          accountId:p.accountId,gameId:m.id,kind:'afk_penalty',now
        });
        m.penalized.push(p.accountId);
      }
    }
  }
  if(room.status==='finished'&&!m.finishedSynced){
    const eligible=await archiveFinishedGame(room,db,now);
    for(const p of eligible){
      if(p.earned>0n)await applyAccountEvent(db,{
        accountId:p.accountId,gameId:m.id,kind:'match_award',
        amount:p.earned,now
      });
    }
    m.finishedSynced=true;
  }
  return true;
}


// Repair provably invalid historical penalties: leaving AFTER a completed
// game is not AFK, nor is leaving a game that started with bots. A completed
// bot-start game may have no personal result because the player left early.
// Preserve valid deductions from other unfinished, initially all-human games.
export async function repairCompletedMatchAfkPenalties(db,accountId,now){
  let repaired=0;
  for(let n=0;n<20;n++){
    const penalty=await q(db,
      'SELECT p.id,p.game_id FROM exp_events p '+
      "WHERE p.account_id=? AND p.kind='afk_penalty' AND p.delta='-1' "+
      'AND (EXISTS(SELECT 1 FROM account_game_results r '+
      'WHERE r.game_id=p.game_id AND r.account_id=p.account_id) '+
      'OR EXISTS(SELECT 1 FROM completed_games g '+
      'WHERE g.id=p.game_id AND g.started_with_bot=1)) '+
      'ORDER BY p.created_at ASC LIMIT 1',accountId).first();
    if(!penalty)return repaired;
    let resolved=false;
    for(let retry=0;retry<3;retry++){
      const current=await q(db,
        'SELECT total_exp,exp_version FROM accounts WHERE id=?',accountId).first();
      if(!current)return repaired;
      const total=parseTotalExp(current.total_exp);
      if(!Number.isSafeInteger(current.exp_version)||current.exp_version<0)
        throw Error('Invalid EXP version');
      const result=await db.batch([
        q(db,'UPDATE accounts SET total_exp=?,exp_version=exp_version+1,updated_at=? '+
          'WHERE id=? AND total_exp=? AND exp_version=? '+
          "AND EXISTS(SELECT 1 FROM exp_events WHERE id=? AND account_id=? AND delta='-1') "+
          'AND (EXISTS(SELECT 1 FROM account_game_results WHERE game_id=? AND account_id=?) '+
          'OR EXISTS(SELECT 1 FROM completed_games WHERE id=? AND started_with_bot=1))',
          (total+1n).toString(),now,accountId,current.total_exp,current.exp_version,
          penalty.id,accountId,penalty.game_id,accountId,penalty.game_id),
        q(db,"UPDATE exp_events SET delta='0' WHERE id=? AND account_id=? AND delta='-1' AND changes()=1",
          penalty.id,accountId)
      ]);
      if(changes(result[0])===1&&changes(result[1])===1){
        repaired++;resolved=true;break;
      }
      if(changes(result[0])!==0||changes(result[1])!==0)
        throw Error('Incomplete EXP correction');
      const stillWrong=await q(db,
        "SELECT id FROM exp_events WHERE id=? AND account_id=? AND delta='-1'",
        penalty.id,accountId).first();
      if(!stillWrong){resolved=true;break;} // Another request repaired it.
    }
    if(!resolved)throw Error('Concurrent EXP correction; retry later');
  }
  return repaired;
}


// Only GameRoom calls this with a persisted accountGame.startedWithBot=true.
// For old bot-start rooms still in Durable Object storage, undo a previously
// applied -1 without depending on a completed_games row (match may be abandoned).
// Never create a bonus or duplicate a refund: the original ledger row is
// atomically neutralized and total_exp is updated in the same D1 transaction.
export async function refundBotStartAfkPenalty(db,{accountId,gameId,now}){
  for(let attempt=0;attempt<4;attempt++){
    const penalty=await q(db,
      "SELECT id FROM exp_events WHERE account_id=? AND game_id=? AND kind='afk_penalty' AND delta='-1'",
      accountId,gameId).first();
    if(!penalty)return false;
    const current=await q(db,
      'SELECT total_exp,exp_version FROM accounts WHERE id=?',accountId).first();
    if(!current)return false;
    const total=parseTotalExp(current.total_exp);
    if(!Number.isSafeInteger(current.exp_version)||current.exp_version<0)
      throw Error('Invalid EXP version');
    const results=await db.batch([
      q(db,'UPDATE accounts SET total_exp=?,exp_version=exp_version+1,updated_at=? '+
        'WHERE id=? AND total_exp=? AND exp_version=? '+
        "AND EXISTS(SELECT 1 FROM exp_events WHERE id=? AND account_id=? AND game_id=? AND delta='-1')",
        (total+1n).toString(),now,accountId,current.total_exp,current.exp_version,
        penalty.id,accountId,gameId),
      q(db,"UPDATE exp_events SET delta='0' WHERE id=? AND account_id=? AND game_id=? AND delta='-1' AND changes()=1",
        penalty.id,accountId,gameId)
    ]);
    if(changes(results[0])===1 && changes(results[1])===1)return true;
    if(changes(results[0])!==0 || changes(results[1])!==0)
      throw Error('Incomplete bot-match EXP refund');
  }
  throw Error('Concurrent bot-match EXP refund; retry required');
}
