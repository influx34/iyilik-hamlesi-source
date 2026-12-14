import {AFK_BOT_PROFILE, shouldPass, offerFor, improveOffer, agreesToAlliance} from './bot.mjs';
import CARD_TIMING from './public/card-timing.js';
// Online orchestration for the canonical v1.4 İyilik Hamlesi engine.
// No scoring, target or auction mathematics is reimplemented here.
export const SETTINGS = Object.freeze({
  minPlayers: 2, maxPlayers: 8, maxScenarios: 48,
  turnMs: 120_000, botTurnMs: 1_300, botReadMs: 2_200,
  botShuffleMs: CARD_TIMING.turn+CARD_TIMING.mix+CARD_TIMING.botGrace,
  botOfferMs: 1_800, auctionMs: 25_000, decisionMs: 12_000,
  resultMs: 5_000, surpriseMs: 2_500, maxReopens: 2,
});
const keys = ['time', 'money', 'knowledge', 'health'];
const guard = (ok, message) => { if (!ok) throw new Error(message); };
const clean = text => String(text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
export const nameKey = text => clean(text).toLocaleLowerCase('tr-TR');

export function checkSettings(settings) {
  const {seats, count, every} = settings || {};
  guard(Number.isInteger(seats) && seats >= 2 && seats <= 8, 'Oda kapasitesi 2–8 kişi olmalı.');
  guard(Number.isInteger(count) && count >= seats && count <= 48 && count % seats === 0,
    'Senaryo sayısı 48’i aşamaz ve oyuncu sayısına tam bölünmelidir.');
  guard([1, 2, 3].includes(every), 'Sürpriz sıklığı 1, 2 veya 3 tam tur olmalı.');
  return {seats, count, every};
}
export function checkName(name) {
  name = clean(name);
  guard(name.length >= 2 && name.length <= 24 && !/[<>\u0000-\u001f]/.test(name),
    'Takma ad 2–24 karakter olmalı.');
  return name;
}
// accountId and avatarId can only originate from the Worker after it has
// validated an HttpOnly session; never read these IDs from client JSON.
export function makeRoom({code, token, name, settings, now, privateRoom=false, accountId=null, avatarId=null}) {
  const config = checkSettings(settings);
  const host = checkName(name);
  const member={id:'p0', name:host, token, joinedAt:now};
  if(accountId){member.accountId=accountId;member.avatarId=avatarId;}
  return {
    code, createdAt: now, touchedAt: now, status: 'waiting', settings: config, revision: 0,
    inviteOnly:!!privateRoom,
    players: [member],
    hostId:'p0', game:null, deadlineAt:null, deadlineTag:null, reopens:0,
  };
}
export function addPlayer(room, {token, name, now, accountId=null, avatarId=null}) {
  guard(room.status === 'waiting', 'Bu odadaki oyun başladı.');
  guard(room.players.length < room.settings.seats, 'Oda dolu.');
  name = checkName(name);
  guard(!room.players.some(p=>nameKey(p.name)===nameKey(name)),
    'Bu takma ad odada kullanılıyor.');
  guard(!accountId || !room.players.some(p=>p.accountId===accountId && !p.left),
    'Bu hesap odada zaten bulunuyor.');
  const p={id:`p${room.players.length}`,name,token,joinedAt:now};
  if(accountId){p.accountId=accountId;p.avatarId=avatarId;}
  room.players.push(p);room.touchedAt=now;
  return p;
}
export function auth(room, token) {
  const p=room?.players.find(p=>p.token===token);
  guard(p && !p.bot && !p.left && typeof token==='string' && token.length>=32,'Oyuncu oturumu bulunamadı; odaya yeniden katılın.');
  return p;
}
export function startRoom(room, token, engine, now) {
  guard(auth(room,token).id===room.hostId,'Oyunu yalnızca oda kurucusu başlatabilir.');
  guard(room.status==='waiting','Bu oyun zaten başladı.');
  guard(room.players.length===room.settings.seats,'Başlamak için odanın dolmasını bekleyin.');
  room.game=engine.newGame({names:room.players.map(p=>p.name),count:room.settings.count,every:room.settings.every});
  room.status='playing';room.reopens=0;
  room.afkRulesVersion=1;room.afkMisses={};room.turnTouch=null;room.botAuction=null;room.botNextAt=null;
  updateDeadline(room, now, true);room.touchedAt=now;
}
function phaseTag(game) {
  if(!game || game.phase==='finished')return null;
  if(['ready','scenario','chance'].includes(game.phase))return `turn:${game.activeIndex}`;
  if(game.phase==='auction')return `auction:${game.auction.cardId}:${game.auction.stage}`;
  return game.phase;
}
export function updateDeadline(room,now,force=false) {
  const s=room.game,tag=phaseTag(s);
  if(!force && tag===room.deadlineTag)return;
  room.deadlineTag=tag;
  if(!tag){room.deadlineAt=null;room.status=s?.phase==='finished'?'finished':room.status;return;}
  const ms=tag.startsWith('turn:')?(room.players.find(p=>p.id===s.players[s.activeIndex].id)?.bot?SETTINGS.botTurnMs:SETTINGS.turnMs):
    tag.endsWith(':open')?(room.reopens?SETTINGS.decisionMs:SETTINGS.auctionMs):
    tag.startsWith('auction:')?SETTINGS.decisionMs:
    tag==='scenario-result'||tag==='surprise-result'?SETTINGS.resultMs:SETTINGS.surpriseMs;
  room.deadlineAt=now+ms;
  if(tag.startsWith('auction:')&&tag.endsWith(':open'))
    room.botAuction={key:tag,tries:{}};
  room.botNextAt=tag.startsWith('auction:') && ['open','tie-two','tie-many'].includes(s.auction?.stage)
    && room.players.some(p=>p.bot)?now+SETTINGS.botOfferMs:null;
}
export function recordTurnPresence(room,actorId,completed,interacted) {
  if(!room.afkMisses)room.afkMisses={};
  const key=`${completed}:${actorId}`;
  if(room.turnTouch?.key!==key)room.turnTouch={key,actorId,interacted:false};
  if(interacted){room.turnTouch.interacted=true;room.afkMisses[actorId]=0;}
}

function run(room,engine,action,now) {
  room.game=engine.apply(room.game,action);
  // A rejected two-player alliance has no remaining decision when no eligible
  // bidder can beat the tied offer (or reopening is exhausted). Resolve now,
  // including rejections made by bots or by the consent timeout.
  const s=room.game;
  if(s.phase==='auction'&&s.auction.stage==='rejected'){
    const costKeys=Object.keys(engine.event(s).cost),highest=engine.high(s);
    const canImprove=room.reopens<SETTINGS.maxReopens&&engine.eligible(s).some(id=>
      costKeys.reduce((sum,key)=>sum+engine.player(s,id).resources[key],0)>highest);
    if(!canImprove)room.game=engine.apply(s,{type:'BURN_TIE'});
  }
  updateDeadline(room,now);
  room.touchedAt=now;
}
// End an auction immediately only if the sole leading bid cannot be
// matched by any other eligible bidder using all their permitted resources.
export function settleUncontestedAuction(room,engine,now) {
  const s=room.game;
  if(room.status!=='playing'||s?.phase!=='auction'||s.auction.stage!=='open')return false;
  const leaders=engine.top(s);
  if(leaders.length!==1)return false;
  const card=engine.event(s),highest=engine.high(s);
  const rivals=engine.eligible(s).filter(id=>id!==leaders[0]);
  if(rivals.some(id=>Object.keys(card.cost).reduce(
    (sum,key)=>sum+engine.player(s,id).resources[key],0)>=highest))return false;
  run(room,engine,{type:'CLOSE_REQUEST'},now);
  if(room.game.phase==='auction'&&room.game.auction.stage==='closing') {
    for(const id of engine.eligible(room.game)) {
      if(room.game.phase!=='auction'||room.game.auction.stage!=='closing')break;
      run(room,engine,{type:'CLOSE_ACK',playerId:id},now);
    }
  }
  return true;
}

export function playerAction(room, token, action,engine,now) {
  const actor=auth(room,token);
  guard(room.status==='playing' && room.game,'Oyun henüz başlamadı veya bitti.');
  guard(action && typeof action.type==='string','İşlem belirtilmedi.');
  const s=room.game, active=s.players[s.activeIndex].id;
  switch(action.type) {
    case 'DRAW':case 'SHUFFLE':case 'CHOOSE':case 'PASS':case 'CONTINUE':
      guard(actor.id===active,'Bu işlem için senin sıran değil.');
      run(room,engine,action.type==='CHOOSE'?{type:'CHOOSE',index:action.index}:{type:action.type},now);
      // AFK warnings reset only when the player completes their own choice.
      // DRAW/SHUFFLE alone cannot evade repeated automatic turn completion.
      if(action.type==='CHOOSE'||action.type==='PASS')recordTurnPresence(room,actor.id,s.completed,true);
      break;
    case 'OPEN_SURPRISE':
      guard(actor.id===room.hostId,'Bu işlemi oda kurucusu başlatabilir.');
      guard(s.phase==='surprise-ready','Şu anda sürpriz kartı açılamaz.');
      room.reopens=0;run(room,engine,{type:'OPEN_SURPRISE'},now);break;
    case 'BID':
      run(room,engine,{type:'BID',playerId:actor.id,offer:action.offer},now);
      if(!settleUncontestedAuction(room,engine,now)
        && room.botAuction && room.players.some(p=>p.bot && (room.botAuction.tries[p.id]||0)<2))
        room.botNextAt=Math.min(room.deadlineAt-250,now+SETTINGS.botOfferMs);
      break;
    case 'CONSENT':
      run(room,engine,{type:'CONSENT',playerId:actor.id,yes:action.yes},now);break;
    case 'WITHDRAW':
      // A player can withdraw only their own offer, never another person's.
      run(room,engine,{type:'WITHDRAW',playerIds:[actor.id]},now);break;
    case 'REOPEN': {
      guard(s.phase==='auction' && ['tie-two','tie-many','rejected'].includes(s.auction.stage),
        'Teklif aşamasına dönmek şu anda mümkün değil.');
      guard(engine.top(s).includes(actor.id),'Yalnızca eşit en yüksek teklif sahipleri yeniden teklif isteyebilir.');
      guard(room.reopens<SETTINGS.maxReopens,'Bu sürprizde yeniden artırma hakkı doldu.');
      room.reopens++;run(room,engine,{type:'REOPEN'},now);break;
    }
    default: throw new Error('Bu oyun işlemi çevrim içi modda desteklenmiyor.');
  }
}
// A disconnected or inactive player does not stall the room. Never auto-spend resources on PAS.
export function autoAdvance(room,engine,randomIndex,now,onAfk=()=>{}) {
  if(room.status!=='playing'||!room.game||room.deadlineAt===null||now<room.deadlineAt)return false;
  const s=room.game;
  if(['ready','scenario','chance'].includes(s.phase)) {
    const actor=s.players[s.activeIndex].id,member=room.players.find(p=>p.id===actor),bot=!!member?.bot;
    recordTurnPresence(room,actor,s.completed,false);
    // Publish each bot phase separately so spectators see the card fronts,
    // the complete shared closing/mixing animation, and then the result.
    if(bot&&s.phase==='ready'){
      run(room,engine,{type:'DRAW'},now);
      room.deadlineAt=now+SETTINGS.botReadMs;
      return true;
    }
    if(s.phase==='ready')run(room,engine,{type:'DRAW'},now);
    if(room.game.phase==='scenario' && bot) {
      const card=engine.scenarioMap.get(room.game.scenarioId);
      if(shouldPass(room.game,actor,card,member.botProfile||AFK_BOT_PROFILE,randomIndex)){
        run(room,engine,{type:'PASS'},now);
        room.turnTouch=null;
      }else{
        run(room,engine,{type:'SHUFFLE'},now);
        room.deadlineAt=now+SETTINGS.botShuffleMs;
      }
      return true;
    }
    if(room.game.phase==='scenario')run(room,engine,{type:'SHUFFLE'},now);
    if(room.game.phase==='chance')run(room,engine,{type:'CHOOSE',index:randomIndex(3)},now);
    if(!bot){
      const misses=(room.afkMisses[actor]||0)+1;
      room.afkMisses[actor]=misses;
      if(misses>=2)onAfk(actor);
    }
    room.turnTouch=null;
  } else if(s.phase==='scenario-result'||s.phase==='surprise-result') {
    run(room,engine,{type:'CONTINUE'},now);
  } else if(s.phase==='surprise-ready') {
    room.reopens=0;run(room,engine,{type:'OPEN_SURPRISE'},now);
  } else if(s.phase==='auction') {
    const stage=s.auction.stage;
    if(stage==='open') {
      run(room,engine,{type:'CLOSE_REQUEST'},now);
      if(room.game.phase==='auction'&&room.game.auction.stage==='closing') {
        for(const id of engine.eligible(room.game))run(room,engine,{type:'CLOSE_ACK',playerId:id},now);
      }
    }else if(stage==='tie-two') {
      const tops=engine.top(s);
      for(const id of tops) {
        if(room.game.phase==='auction' && room.game.auction.stage==='tie-two'
          && !Object.hasOwn(room.game.auction.consent,id))
          run(room,engine,{type:'CONSENT',playerId:id,yes:false},now);
      }
    }else if(stage==='rejected'||stage==='tie-many') {
      run(room,engine,{type:'BURN_TIE'},now);
    }else if(stage==='closing') {
      for(const id of engine.eligible(s)) {
        if(room.game.auction.stage==='closing'&&!room.game.auction.closeAck.includes(id))
          run(room,engine,{type:'CLOSE_ACK',playerId:id},now);
      }
    }
  }
  // The original v1.4 engine handles all scoring and goal rewards.
  return true;
}
// Non-blocking bot bidding: the server also wakes before the human 25-second
// bidding window ends. Bot decisions never use or reveal hidden deck order.
export function advanceBotAuction(room,engine,randomIndex,now) {
  const s=room.game;
  if(room.status!=='playing'||s?.phase!=='auction')return false;
  let changed=false;
  const botIds=room.players.filter(p=>p.bot).map(p=>p.id);
  if(!botIds.length)return false;
  if(s.auction.stage==='open'){
    if(room.botNextAt===null||room.botNextAt===undefined||room.botNextAt>now)return false;
    room.botNextAt=null;
    if(room.botAuction?.key!==room.deadlineTag)room.botAuction={key:room.deadlineTag,tries:{}};
    const card=engine.event(s);
    for(const id of botIds){
      if(!engine.eligible(room.game).includes(id))continue;
      const tries=room.botAuction.tries[id]||0;
      if(tries>=2)continue;
      const prev=room.game.auction.bids[id];
      const profile=room.players.find(p=>p.id===id).botProfile||AFK_BOT_PROFILE;
      let offer;
      if(prev){if(engine.total(prev)>=engine.high(room.game))continue;
        offer=improveOffer(room.game,id,card,profile,randomIndex,prev,engine.high(room.game));
      }else offer=offerFor(room.game,id,card,profile,randomIndex,engine.high(room.game));
      room.botAuction.tries[id]=tries+1;
      if(offer){run(room,engine,{type:'BID',playerId:id,offer},now);changed=true;}
    }
    // Bots may react one more time if a human outbids them; never extend the
    // auction deadline and never schedule in the past.
    return changed;
  }
  if(s.auction.stage==='tie-two'){
    if(!Number.isFinite(room.botNextAt)||now<room.botNextAt)return false;
    room.botNextAt=null;
    for(const id of botIds){
      if(room.game.auction.stage!=='tie-two')break;
      if(!engine.top(room.game).includes(id)||Object.hasOwn(room.game.auction.consent,id))continue;
      const profile=room.players.find(p=>p.id===id).botProfile||AFK_BOT_PROFILE;
      run(room,engine,{type:'CONSENT',playerId:id,yes:agreesToAlliance(profile,randomIndex)},now);
      changed=true;
    }
  }else if(s.auction.stage==='tie-many'){
    if(!Number.isFinite(room.botNextAt)||now<room.botNextAt)return false;
    room.botNextAt=null;
    for(const id of botIds){
      if(room.game.auction.stage!=='tie-many')break;
      if(!engine.top(room.game).includes(id))continue;
      run(room,engine,{type:'WITHDRAW',playerIds:[id]},now);changed=true;
    }
  }
  return changed;
}

export function publicRoom(room, engine, data, onlineIds=[]) {
  const s=room.game;
  const threshold=s?engine.savingTarget(s.config.count,s.players.length):
    engine.savingTarget(room.settings.count,room.settings.seats);
  const claims=s?.goals?.claims||{},streaks=s?.goals?.streaks||{};
  const people=room.players.map((p,i)=>{
    const gp=s?.players[i], resources=gp?.resources||Object.fromEntries(keys.map(k=>[k,3]));
    const highest=Math.max(...keys.map(k=>resources[k]));
    return {id:p.id,name:p.name,registered:!!p.accountId&&!p.bot,avatarId:p.accountId&&!p.bot?p.avatarId:null,host:p.id===room.hostId,online:onlineIds.includes(p.id),
      bot:!!p.bot,afkMisses:room.afkMisses?.[p.id]||0,
      dp:gp?.dp||0,resources:{...resources},turns:gp?.turns||0,
      goals:{riskStreak:streaks[p.id]||0,riskRemaining:Math.max(0,5-(streaks[p.id]||0)),
        saveRemaining:Math.max(0,threshold-highest),saveResource:keys.find(k=>resources[k]===highest),
        spendRemaining:keys.reduce((sum,k)=>sum+resources[k],0)},
      goalBonus:gp?.goalDP||0};
  });
  const current=s?.scenarioId?engine.scenarioMap.get(s.scenarioId):null;
  const event=s?.auction?engine.surpriseMap.get(s.auction.cardId):null;
  const auction=s?.auction?{stage:s.auction.stage,bids:s.auction.bids,withdrawn:s.auction.withdrawn,
    consent:s.auction.consent,leaders:engine.top(s),highest:engine.high(s),
    reopens:room.reopens,maxReopens:SETTINGS.maxReopens}:null;
  return {code:room.code,status:room.status,settings:room.settings,createdAt:room.createdAt,
    inviteOnly:!!room.inviteOnly,
    // Bot added before kick-off disables match EXP; AFK replacement afterwards does not.
    expBlockedByBots:room.status==='waiting'?room.players.some(p=>!!p.bot):
      room.accountGame?.startedWithBot===true,
    revision:Number.isSafeInteger(room.revision)?room.revision:0,
    hostId:room.hostId,players:people,deadlineAt:room.deadlineAt,serverNow:Date.now(),
    phase:s?.phase||'waiting',activeId:s?.players[s.activeIndex]?.id||null,
    startId:s?.players[s.startIndex]?.id||null,turnDurationMs:SETTINGS.turnMs,botProfile:AFK_BOT_PROFILE,
    completed:s?.completed||0,surpriseIndex:s?.surpriseIndex||0,
    scenario:current?{id:current.id,title:current.title,text:current.description,values:current.values,category:current.category,
      options:current.options,pass:current.pass||null}:null,
    chosen:s?.phase==='scenario-result'?s.chosen:null,
    result:s?.phase==='scenario-result'?s.history.filter(h=>h.type==='outcome'||h.type==='pass').at(-1):null,
    event:event?{id:event.id,title:event.title,text:event.description,values:event.values,cost:event.cost,reward:event.reward,special:event.special}:null,
    eventResult:s?.phase==='surprise-result'?s.eventResult:null,auction,
    targets:(data.goals||[]).map(g=>({id:g.id,title:g.title,description:g.description,reward:g.reward,
      threshold:g.id==='save'?threshold:null,winnerId:claims[g.id]?.playerId||null})),
    recent:s?s.history.slice(-8).filter(h=>!['start'].includes(h.type)).map(h=>({type:h.type,playerId:h.playerId||null,cardId:h.cardId||null,letter:h.letter||null,dp:h.dp||null})):[],
  };
}
export function roomSummary(room){return {code:room.code,seats:room.settings.seats,joined:room.players.length,
  count:room.settings.count,every:room.settings.every,createdAt:room.createdAt,status:room.status};}
