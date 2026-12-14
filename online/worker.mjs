import {visibleStaffRoles} from './staff-policy.mjs';
import { DurableObject } from 'cloudflare:workers';
export {VoiceRoom} from './voice-room.mjs';
import BaseEngine from '../src/engine.js';
import data from '../src/data.json';
import { makeRoom, auth, startRoom, playerAction,
  autoAdvance, advanceBotAuction, settleUncontestedAuction, SETTINGS, publicRoom, roomSummary } from './core.mjs';
import { addMember, leaveRoom, removeMember, members, reconcilePresence,
  expiredMembers, expiryAt, nextRoomAlarm, replaceAfkWithBot } from './membership.mjs';
import {AFK_BOT_PROFILE} from './bot.mjs';
import {postChat,chatEvidence,publicChatEntry} from './chat.mjs';
import {synchronizeRoomIdentity,suspendRoomAccount} from './account-room-state.mjs';
import {handleAccountRequest,verifiedGameIdentity} from './account-api.mjs';
import {beginAccountGame,accountSyncPending,synchronizeAccountGame} from './account-game-events.mjs';
import {addLobbyBot, removeLobbyBot, MAX_LOBBY_BOTS} from './lobby-bots.mjs';
import {ROOM_ALPHABET,allocateRoomCode,routeGameRequest,joinGameRoom,gameRoomDirectory,createGameRoom,GAME_SHARD_COUNT} from './game-router.mjs';
import {membershipFingerprint} from './voice-policy.mjs';

const engine = BaseEngine.createEngine(data);
const json = (body, status=200) => new Response(JSON.stringify(body), {
  status, headers: {'content-type':'application/json; charset=utf-8',
    'cache-control':'no-store','x-content-type-options':'nosniff'}
});
const fail = (message,status=400) => json({error:message},status);
const secret = () => crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
async function requestJSON(request) {
  const raw=await request.text();
  if(raw.length>3500) throw new Error('İstek boyutu çok büyük.');
  try{return JSON.parse(raw||'{}');}catch{throw new Error('Geçersiz veri.');}
}
function tokenOf(request){return request.headers.get('authorization')?.replace(/^Bearer\s+/i,'')||'';}

export class GameRoom extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.adminRoles=new Map();this.roleRefreshAt=0;this.rooms=new Map();this.queue=Promise.resolve();this.accountDb=env.ACCOUNTS_DB||null;this.accountView=null;
    ctx.blockConcurrencyWhile(async()=>{
      const saved=await ctx.storage.list({prefix:'room:'});
      for(const [key,room] of saved){
        if(room.status==='playing'&&!room.afkRulesVersion){
          room.afkRulesVersion=1;room.afkMisses={};room.turnTouch=null;
          // Existing abandoned seats from the previous version become bots;
          // v1.4 engine seats, scores, goals and sources remain unchanged.
          for(const p of room.players){
            if(p.left&&!p.bot){p.bot=true;p.botProfile=AFK_BOT_PROFILE;p.botSince=Date.now();}
          }
          if(['ready','scenario','chance'].includes(room.game?.phase) && Number.isFinite(room.deadlineAt)){
            const actor=room.game?.players?.[room.game.activeIndex]?.id;
            if(room.players.find(p=>p.id===actor)?.bot)
              room.deadlineAt=Math.min(room.deadlineAt,Date.now()+SETTINGS.botTurnMs);
            else room.deadlineAt+=SETTINGS.turnMs-30_000;
          }
          await ctx.storage.put(key,room);
        }
        this.rooms.set(key.slice(5),room);
      }
      // Also migrate pre-fix rooms: no sockets => a single persisted grace period.
      for(const room of this.rooms.values()) {
        if(reconcilePresence(room,this.connected(room.code),Date.now()))
          await ctx.storage.put('room:'+room.code,room);
      }
      await this.schedule();
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  }
  serialized(task){const next=this.queue.then(task,task);this.queue=next.catch(()=>{});return next;}
  roomSockets(code){return this.rooms.get(code)?.socketRoutingVersion===2?this.ctx.getWebSockets(code):this.ctx.getWebSockets();}
  connected(code,exclude=null){const ids=new Set(),room=this.rooms.get(code);
    for(const ws of this.roomSockets(code)){
      if(ws===exclude || ws.readyState!==1)continue;
      const a=ws.deserializeAttachment();
      const p=room?.players.find(p=>p.id===a?.playerId && !p.left);
      if(a?.code===code && p && (!a.token || a.token===p.token))ids.add(p.id);
    }return [...ids];
  }
  snap(room){const snapshot=publicRoom(room,engine,data,this.connected(room.code));
    for(const p of snapshot.players){const member=room.players.find(x=>x.id===p.id);p.left=!!member?.left;if(p.registered){const role=this.adminRoles.get(member?.accountId);if(role)p.role=role;}}
    snapshot.chat=(room.chat||[]).slice(-40).map(publicChatEntry);
    snapshot.chatRevision=room.chatRevision||0;
    return snapshot;
  }
  broadcast(code){const room=this.rooms.get(code);if(!room)return;
    const packet=JSON.stringify({type:'state',room:this.snap(room)});
    for(const ws of this.roomSockets(code))if(ws.readyState===1 && ws.deserializeAttachment()?.code===code){
      try{ws.send(packet);}catch{ /* Remaining players continue. */ }
    }
  }
  closeMemberSockets(code,id=null,type='left'){
    for(const ws of this.roomSockets(code)){
      const a=ws.deserializeAttachment();
      if(a?.code!==code || (id!==null && a.playerId!==id))continue;
      // Detach before closing: stale callbacks must not remove a reused lobby seat.
      ws.serializeAttachment({});
      try{ws.send(JSON.stringify({type,code}));ws.close(1000,'Room left');}catch{}
    }
  }
  async deleteRoom(code){
    this.closeMemberSockets(code,null,'room-closed');
    this.rooms.delete(code);await this.ctx.storage.delete('room:'+code);
  }
  async save(room){
    room.revision=(Number.isSafeInteger(room.revision)?room.revision:0)+1;
    await this.ctx.storage.put('room:'+room.code,room);
    this.broadcast(room.code);
    await this.flushAccountEvents(room,Date.now(),true);
    await this.schedule();
  }
  // A failed D1 write never changes game scoring or breaks room WebSockets.
  // The pending operation remains in Durable Object storage for alarm retries.
  async flushAccountEvents(room,now=Date.now(),force=false){
    if(!accountSyncPending(room))return;
    if(!force && Number.isFinite(room.accountGame.retryAt) &&
      room.accountGame.retryAt>now)return;
    try {
      if(!this.accountDb)throw new Error('D1 binding unavailable');
      await synchronizeAccountGame(room,this.accountDb,now);
      room.accountGame.retryAt=null;
    } catch {
      room.accountGame.retryAt=now+30_000;
    }
    await this.ctx.storage.put('room:'+room.code,room);
  }
  async schedule(){const dates=[...this.rooms.values()].map(nextRoomAlarm);
    for(const room of this.rooms.values()){
      if(accountSyncPending(room))dates.push(Math.max(Date.now()+50,
        room.accountGame.retryAt||Date.now()+30_000));
    }
    if(dates.length)await this.ctx.storage.setAlarm(Math.max(Date.now()+30,Math.min(...dates)));
    else await this.ctx.storage.deleteAlarm();
  }
  invalidateAccountView(){this.accountView=null;}
  async accountRows(now=Date.now(),force=false){
    if(!this.accountDb)return null;
    const ids=[...new Set([...this.rooms.values()].flatMap(room=>room.players.map(player=>player.accountId).filter(Boolean)))].sort(),key=JSON.stringify(ids);
    if(!force&&this.accountView?.key===key&&this.accountView.expiresAt>now)return this.accountView.rows;
    this.accountView=null;
    const rows=new Map();
    try{
      for(let offset=0;offset<ids.length;offset+=80){
        const chunk=ids.slice(offset,offset+80),result=await this.accountDb.prepare('SELECT a.id,a.username,a.avatar_id,m.suspended_until,m.muted_until,m.reason FROM accounts a LEFT JOIN account_moderation m ON m.account_id=a.id WHERE a.id IN ('+chunk.map(()=>'?').join(',')+')').bind(...chunk).all();
        for(const row of result.results||[])rows.set(row.id,row);
      }
    }catch{throw Object.assign(new Error('Hesap bilgileri şu anda doğrulanamıyor.'),{status:503});}
    // Only metadata is cached; every request still runs game upkeep/deadlines.
    // Read-only membership may lag an external account edit by at most 1 second.
    this.accountView={key,rows,expiresAt:Date.now()+1000};return rows;
  }
  async freshAccount(id){
    try{return await this.accountDb.prepare('SELECT a.id,a.username,a.avatar_id,m.suspended_until,m.muted_until,m.reason FROM accounts a LEFT JOIN account_moderation m ON m.account_id=a.id WHERE a.id=?').bind(id).first();}
    catch{throw Object.assign(new Error('Hesap bilgileri şu anda doğrulanamıyor.'),{status:503});}
  }
  applyAccountRecord(room,id,account,now){
    let changed=false;
    if(!account){
      for(const p of [...room.players].filter(player=>player.accountId===id)){
        this.closeMemberSockets(room.code,p.id);removeMember(room,p.id,now,this.connected(room.code));
        p.adminRemoved=true;p.name='Silinen oyuncu';p.token=null;delete p.accountId;delete p.avatarId;
        if(room.chat?.some(message=>message.playerId===p.id)){room.chat=room.chat.filter(message=>message.playerId!==p.id);room.chatRevision=(room.chatRevision||0)+1;}
        const seat=room.game?.players?.find(player=>player.id===p.id);if(seat)seat.name='Silinen oyuncu';changed=true;
      }
    }else{
      changed=synchronizeRoomIdentity(room,{accountId:id,username:account.username,avatarId:account.avatar_id});
      if(account.suspended_until>now){
        const removed=suspendRoomAccount(room,id,now,this.connected(room.code));
        for(const memberId of removed)this.closeMemberSockets(room.code,memberId);
        if(removed.length)changed=true;
      }
    }
    return changed;
  }
  async validateActor(room,token,{strict=false,op=''}={}){
    const actor=auth(room,token);if(!actor.accountId||!this.accountDb)return actor;
    const id=actor.accountId,account=strict?await this.freshAccount(id):(await this.accountRows()).get(id);
    if(strict){
      if(this.accountView){if(account)this.accountView.rows.set(id,account);else this.accountView.rows.delete(id);}
      if(this.applyAccountRecord(room,id,account,Date.now())){
        if(!members(room).length){
          await this.flushAccountEvents(room,Date.now(),true);
          if(!accountSyncPending(room)){await this.deleteRoom(room.code);await this.schedule();}
          else await this.save(room);
        }else await this.save(room);
      }
    }
    if(!account)throw Object.assign(new Error('Oyuncu oturumu bulunamadı.'),{status:401});
    if(account.suspended_until>Date.now())throw Object.assign(new Error('Hesabın geçici olarak uzaklaştırıldı.'),{status:401});
    if(op==='chat'&&account.muted_until>Date.now())throw Object.assign(new Error('Sohbet erişimin geçici olarak kısıtlandı.'),{status:403});
    return actor;
  }
  async upkeep({forceAccountView=false}={}){const now=Date.now();let changedRoles=new Set();
    if(this.accountDb&&now>=this.roleRefreshAt){
      try{
        const roles=await visibleStaffRoles(this.accountDb),previous=this.adminRoles;
        changedRoles=new Set([...new Set([...previous.keys(),...roles.keys()])].filter(id=>previous.get(id)!==roles.get(id)));
        this.adminRoles=roles;this.roleRefreshAt=now+60_000;
      }
      catch{throw Object.assign(new Error('Yönetim bilgileri şu anda doğrulanamıyor.'),{status:503});}
    }
    const existing=await this.accountRows(now,forceAccountView);
    for(const [code,room] of this.rooms){
      let removedAccount=room.players.some(player=>changedRoles.has(player.accountId));
      if(existing)for(const id of new Set(room.players.map(player=>player.accountId).filter(Boolean))){if(this.applyAccountRecord(room,id,existing.get(id),now))removedAccount=true;}
      const online=this.connected(code);
      let changed=reconcilePresence(room,online,now)||removedAccount;
      for(const id of room.status==='waiting'?expiredMembers(room,online,now):[]){
        this.closeMemberSockets(code,id);
        removeMember(room,id,now,online);changed=true;
      }
      if(!members(room).length || expiryAt(room)<=now){
        await this.flushAccountEvents(room,now,true);
        // Never discard a pending award/penalty on a transient D1 outage.
        if(accountSyncPending(room) &&
           now-room.accountGame.startedAt<72*60*60_000)continue;
        await this.deleteRoom(code);continue;
      }
      if(Number.isFinite(room.botNextAt)&&room.botNextAt<=now){
        advanceBotAuction(room,engine,BaseEngine.randomIndex,now);changed=true;
      }
      // Finish sole-eligible bids, including those placed by an AFK bot.
      if(settleUncontestedAuction(room,engine,now))changed=true;
      if(autoAdvance(room,engine,BaseEngine.randomIndex,now,id=>{
        if(replaceAfkWithBot(room,id,now,online,AFK_BOT_PROFILE)){
          this.closeMemberSockets(code,id,'replaced');
        }
      }))changed=true;
      if(!members(room).length){
        await this.flushAccountEvents(room,now,true);
        if(accountSyncPending(room) &&
           now-room.accountGame.startedAt<72*60*60_000)continue;
        await this.deleteRoom(code);continue;
      }
      if(changed){
        room.revision=(Number.isSafeInteger(room.revision)?room.revision:0)+1;
        await this.ctx.storage.put('room:'+code,room);this.broadcast(code);
      }
      await this.flushAccountEvents(room,now);
    }
    await this.schedule();
  }
  async alarm(){return this.serialized(()=>this.upkeep());}
  async fetch(request){return this.serialized(()=>this.route(request));}
  async route(request){
    try{
      const url=new URL(request.url),path=url.pathname;
      if(request.method==='POST'&&request.headers.get('origin')&&request.headers.get('origin')!==url.origin)
        return fail('İstek kaynağı kabul edilmedi.',403);
      if(path==='/api/ws'){
        if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin)return fail('İstek kaynağı kabul edilmedi.',403);
        if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')return fail('WebSocket bağlantısı bekleniyor.',426);
        const hint=url.searchParams.get('room')?.toUpperCase();
        if(hint){
          if(!/^[A-Z2-9]{6}$/.test(hint))return fail('Geçersiz oda kodu.');
          await this.upkeep();if(!this.rooms.has(hint))return fail('Oda bulunamadı.',404);
        }
        if(this.ctx.getWebSockets().length>=400)return fail('Bağlantı sınırına ulaşıldı.',503);
        const pair=new WebSocketPair(),[client,server]=Object.values(pair);
        if(hint&&this.rooms.get(hint)?.socketRoutingVersion===2)this.ctx.acceptWebSocket(server,[hint]);else this.ctx.acceptWebSocket(server);
        if(hint)server.serializeAttachment({hint});server.send(JSON.stringify({type:'hello'}));
        return new Response(null,{status:101,webSocket:client});
      }
      if(path==='/api/internal/admin/refresh-accounts'&&request.method==='POST'){
        await requestJSON(request);this.roleRefreshAt=0;this.invalidateAccountView();await this.upkeep({forceAccountView:true});
        for(const room of this.rooms.values())this.broadcast(room.code);return json({ok:true});
      }
      await this.upkeep();
      if(path==='/api/internal/voice-auth'&&request.method==='POST'){
        const body=await requestJSON(request),code=String(body.code||'').toUpperCase(),room=this.rooms.get(code);
        if(!room)return fail('Oda bulunamadı.',404);
        let actor;try{actor=await this.validateActor(room,tokenOf(request),{strict:body.strict===true});}catch(err){return fail(err.message,err.status||401);}
        const allowed=members(room),identities={};let changed=false;
        for(const member of allowed){
          // Room tokens are immutable for a membership. Reused seats are new
          // member objects; this private derived cache never reaches snapshots.
          if(!/^[a-f0-9]{64}$/.test(member.voiceIdentity||'')){member.voiceIdentity=await membershipFingerprint(member.token);changed=true;}
          identities[member.id]=member.voiceIdentity;
        }
        if(changed)await this.ctx.storage.put('room:'+room.code,room);
        return json({id:actor.id,name:actor.name,host:actor.id===room.hostId,status:room.status,inviteOnly:!!room.inviteOnly,allowed:allowed.map(member=>member.id),identities});
      }
      if(path.startsWith('/api/internal/admin/')&&request.method==='POST'){
        const op=path.slice('/api/internal/admin/'.length),body=await requestJSON(request);
        if(op==='rooms')return json({rooms:[...this.rooms.values()].map(r=>({code:r.code,status:r.status,private:!!r.inviteOnly,createdAt:r.createdAt,players:members(r).map(p=>({id:p.id,name:p.name}))}))});
        if(op==='code-exists')return json({exists:this.rooms.has(String(body.code||'').toUpperCase())});
        const room=this.rooms.get(body.code);if(!room)return fail('Oda bulunamadı.',404);
        if(op==='report-evidence'){
          if(!room.players.some(p=>p.accountId===body.reporterId&&!p.left))return fail('Bu odada değilsin.',403);
          const evidence=chatEvidence(room,body.messageId);if(!evidence)return fail('Mesaj bulunamadı.',404);
          return json(evidence);
        }
        if(op==='close'){
          await this.flushAccountEvents(room,Date.now(),true);
          if(accountSyncPending(room))return fail('Sonuçlar kaydediliyor; tekrar dene.',409);
          await this.deleteRoom(room.code);await this.schedule();return json({ok:true});
        }
        if(op==='kick'){
          const p=room.players.find(p=>p.id===body.playerId&&!p.left&&!p.bot);if(!p)return fail('Oyuncu bulunamadı.',404);
          if(p.accountId&&this.accountDb&&await this.accountDb.prepare('SELECT role FROM account_admins WHERE account_id=?').bind(p.accountId).first())return fail('Yönetici odadan çıkarılamaz.',403);
          removeMember(room,p.id,Date.now(),this.connected(room.code));this.closeMemberSockets(room.code,p.id);
          if(room.status==='playing'){p.adminRemoved=true;p.leftDuringMatch=false;p.afkReplaced=false;}
          await this.save(room);return json({ok:true});
        }
        return fail('İşlem bulunamadı.',404);
      }
      if(['/api/internal/account-avatar','/api/internal/account-identity'].includes(path)&&request.method==='POST'){
        const {accountId,avatarId,username}=await requestJSON(request);
        if(typeof accountId!=='string'||(avatarId!==undefined&&(!Number.isInteger(avatarId)||avatarId<1||avatarId>8))||
          (username!==undefined&&(typeof username!=='string'||username.length<3||username.length>16))||
          (avatarId===undefined&&username===undefined))return fail('Geçersiz oyuncu kimliği.');
        this.invalidateAccountView();
        for(const room of this.rooms.values()){
          if(synchronizeRoomIdentity(room,{accountId,username,avatarId}))await this.save(room);
        }
        return json({ok:true});
      }
      // A private schema probe reaches the GameRoom Durable Object itself.
      if(path==='/api/runtime'&&request.method==='GET'){
        return json({ok:true,gameRoomSchema:'revision-v1',stateRevision:true,chatRevision:true});
      }
      if(path==='/api/rooms'&&request.method==='GET'){
        return json({rooms:[...this.rooms.values()].filter(r=>r.status==='waiting'&&!r.inviteOnly&&members(r).length>0).map(roomSummary).sort((a,b)=>b.createdAt-a.createdAt).slice(0,80)});
      }
      if(path==='/api/rooms'&&request.method==='POST'){
        if(this.rooms.size>=80)return fail('Aktif oda sınırı dolu. Biraz sonra yeniden deneyin.',429);
        const body=await requestJSON(request),now=Date.now();
        const code=request.headers.get('x-ih-room-code')||allocateRoomCode(false);
        if(code.length!==6||![...code].every(character=>ROOM_ALPHABET.includes(character)))return fail('Geçersiz oda kodu.');
        if(this.rooms.has(code))return fail('Oda kodu kullanımda.',409);
        const accountId=request.headers.get('x-ih-account-id')||null;
        const account=accountId&&this.accountDb?await this.freshAccount(accountId):null;
        if(accountId&&this.accountDb&&!account)return fail('Oyuncu oturumu bulunamadı.',401);
        if(account?.suspended_until>Date.now())return fail('Hesabın geçici olarak uzaklaştırıldı.',403);
        const avatarId=account?account.avatar_id:accountId?Number(request.headers.get('x-ih-account-avatar')):null;
        const token=secret(),room=makeRoom({code,token,name:account?.username||body.name,settings:body.settings,
          now,privateRoom:body.private===true,accountId,avatarId});
        if(request.headers.get('x-ih-protocol')==='2')room.socketRoutingVersion=2;
        reconcilePresence(room,[],now);
        this.rooms.set(code,room);await this.save(room);
        return json({code,token,playerId:'p0',room:this.snap(room)},201);
      }
      const matches=/^\/api\/room\/([A-Z2-9]{6})(?:\/(join|lookup|start|action|leave|chat|bots|voice-auth|social-auth))?$/i.exec(path);
      if(!matches)return fail('Adres bulunamadı.',404);
      const code=matches[1].toUpperCase(),op=matches[2]?.toLowerCase(),room=this.rooms.get(code);
      if(!room)return fail('Oda bulunamadı veya süresi doldu.',404);
      // A valid six-character room code works as an invitation even for
      // private rooms. Expose no members, names, tokens or private room details.
      if(op==='lookup'&&request.method==='GET'){
        if(room.status!=='waiting')return fail('Bu odadaki oyun başladı.',409);
        if(room.players.length>=room.settings.seats)return fail('Oda dolu.',409);
        return json({joinable:true});
      }
      if(op!=='join'){
        try{await this.validateActor(room,tokenOf(request),{strict:request.method==='POST',op});}catch(err){return fail(err.message,err.status||401);}
      }
      if(request.method==='GET'&&!op)return json({room:this.snap(room)});
      if(request.method==='GET'&&op==='social-auth'){
        // Server-to-server only: this operation is blocked at the public Worker.
        const p=auth(room,tokenOf(request));
        return json({accountId:p.accountId||null,status:room.status,full:room.players.length>=room.settings.seats,
          accountIds:members(room).map(p=>p.accountId).filter(Boolean)});
      }
      if(request.method==='GET'&&op==='voice-auth'){
        const p=auth(room,tokenOf(request));
        return json({id:p.id,name:p.name,host:p.id===room.hostId,
          status:room.status,inviteOnly:!!room.inviteOnly,allowed:members(room).map(x=>x.id)});
      }
      if(request.method!=='POST')return fail('Yöntem kabul edilmedi.',405);
      const body=await requestJSON(request);
      if(op==='join'){
        const accountId=request.headers.get('x-ih-account-id')||null;
        const account=accountId&&this.accountDb?await this.freshAccount(accountId):null;
        if(accountId&&this.accountDb&&!account)return fail('Oyuncu oturumu bulunamadı.',401);
        if(account?.suspended_until>Date.now())return fail('Hesabın geçici olarak uzaklaştırıldı.',403);
        const avatarId=account?account.avatar_id:accountId?Number(request.headers.get('x-ih-account-avatar')):null;
        const token=secret(),p=addMember(room,{token,name:account?.username||body.name,now:Date.now(),
          accountId,avatarId});
        await this.save(room);return json({code,token,playerId:p.id,room:this.snap(room)},201);
      }
      if(op==='leave'){
        const {id,empty}=leaveRoom(room,tokenOf(request),Date.now(),this.connected(code));
        this.closeMemberSockets(code,id);
        if(empty){
          await this.flushAccountEvents(room,Date.now(),true);
          if(accountSyncPending(room)){
            await this.ctx.storage.put('room:'+code,room);
            await this.schedule();
          }else{await this.deleteRoom(code);await this.schedule();}
        }else await this.save(room);
        return json({ok:true,deleted:empty});
      }
      if(op==='chat'){
        const actor=auth(room,tokenOf(request));
        const entry=postChat(room,actor,body.text,Date.now());
        await this.ctx.storage.put('room:'+room.code,room);
        const message=publicChatEntry(entry);
        const packet=JSON.stringify({type:'chat',code:room.code,message,chatRevision:room.chatRevision});
        for(const ws of this.roomSockets(room.code))
          if(ws.readyState===1 && ws.deserializeAttachment()?.code===room.code)
            try{ws.send(packet);}catch{}
        return json({ok:true,message,chatRevision:room.chatRevision});
      }
      if(op==='bots'){
        if(body.action==='add')addLobbyBot(room,tokenOf(request),Date.now(),BaseEngine.randomIndex);
        else if(body.action==='remove')removeLobbyBot(room,tokenOf(request),body.playerId,Date.now());
        else return fail('Geçersiz bot işlemi.');
        await this.save(room);return json({room:this.snap(room)});
      }
      if(op==='start'){
        const startedAt=Date.now();
        startRoom(room,tokenOf(request),engine,startedAt);
        beginAccountGame(room,startedAt);
      }
      else if(op==='action')playerAction(room,tokenOf(request),body.action,engine,Date.now());
      else return fail('İşlem bulunamadı.',404);
      await this.save(room);return json({room:this.snap(room)});
    }catch(err){return fail(err?.message||'İşlem gerçekleştirilemedi.',err?.status||400);}
  }
  async webSocketMessage(ws,message){return this.serialized(async()=>{
    try{
      if(message==='ping'){ws.send('pong');return;}
      if(typeof message!=='string'||message.length>2000)throw new Error('Geçersiz bağlantı mesajı.');
      const body=JSON.parse(message);
      if(body.type!=='auth')throw new Error('Oturum doğrulaması gerekli.');
      await this.upkeep();
      const code=String(body.code||'').toUpperCase(),room=this.rooms.get(code);
      if(!room)throw new Error('Oda artık mevcut değil.');
      const p=await this.validateActor(room,body.token,{strict:true}),previous=ws.deserializeAttachment();
      if(previous?.hint&&previous.hint!==code)throw new Error('Bağlantı başka bir odaya ait.');
      // One socket belongs to one player for its lifetime.
      if(previous?.code && (previous.code!==code || previous.playerId!==p.id || previous.token!==p.token))
        throw new Error('Bağlantı başka bir oturuma ait.');
      ws.serializeAttachment({code,playerId:p.id,token:p.token});
      delete p.reconnectUntil;
      await this.save(room);
    }catch(err){try{ws.send(JSON.stringify({type:'error',terminal:true,error:err?.message||'Bağlantı hatası.'}));ws.close(1008,'Unauthorized');}catch{}}
  });}
  async socketEnded(ws){return this.serialized(async()=>{
    const a=ws.deserializeAttachment();ws.serializeAttachment({});
    try{ws.close(1000,'Disconnected');}catch{}
    const room=this.rooms.get(a?.code);if(!room)return;
    reconcilePresence(room,this.connected(room.code,ws),Date.now());
    await this.save(room);
  });}
  async webSocketClose(ws){return this.socketEnded(ws);}
  async webSocketError(ws){return this.socketEnded(ws);}
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname.startsWith('/api/internal/'))return fail('Adres bulunamadı.',404);
    if(/\/social-auth\/?$/i.test(url.pathname))return fail('Adres bulunamadı.',404);
    if(url.pathname.startsWith('/api/account/'))return handleAccountRequest(request,env);
    if(url.pathname==='/api/health')return json({ok:true,version:'1.15.3-score-feedback',engine:data.manifest.appVersion,turnSeconds:120,afkLimit:2,botProfile:AFK_BOT_PROFILE,lobbyBots:true,maxLobbyBots:MAX_LOBBY_BOTS,voiceConfigured:!!env.SFU_APP_SECRET});
    const voice=/^\/api\/voice\/([A-Z2-9]{6})$/i.exec(url.pathname);
    if(voice){
      if(!['GET','POST'].includes(request.method))return fail('Yöntem kabul edilmedi.',405);
      if(request.method==='POST'&&request.headers.get('origin')&&request.headers.get('origin')!==url.origin)
        return fail('İstek kaynağı kabul edilmedi.',403);
      // Verify membership through the existing game Durable Object. The voice DO
      // gets the verified identity from this Worker, never from browser-supplied names.
      const code=voice[1].toUpperCase();
      const validated=await routeGameRequest(env,
        new Request(url.origin+'/api/internal/voice-auth',{
          method:'POST',headers:{authorization:request.headers.get('authorization')||''},body:JSON.stringify({code,strict:request.method==='POST'})
        }),code);
      if(!validated.ok)return validated;
      const actor=await validated.json();
      if(!actor?.id||!Array.isArray(actor.allowed)||!actor.allowed.includes(actor.id))return fail('Ses erişimine izin verilmedi.',403);
      if(!actor.identities||typeof actor.identities!=='object'||Array.isArray(actor.identities)||Object.keys(actor.identities).length!==actor.allowed.length||actor.allowed.some(id=>!Object.hasOwn(actor.identities,id)||!/^[a-f0-9]{64}$/.test(actor.identities[id])))return fail('Oda üyeleri doğrulanamadı.',403);
      if(!actor.inviteOnly)return fail('Sesli sohbet yalnızca davet bağlantısıyla oluşturulan özel odalarda kullanılabilir.',403);
      const headers=new Headers({
        'x-voice-player':actor.id,'x-voice-name':encodeURIComponent(actor.name),
        'x-voice-host':actor.host?'yes':'no',
        'x-voice-allowed':JSON.stringify(actor.allowed),
        'x-voice-identities':JSON.stringify(actor.identities),
        'x-voice-lease':request.headers.get('x-voice-lease')||''
      });
      return env.VOICES.getByName(code).fetch(new Request('https://voice.internal/',{
        method:request.method,headers,
        ...(request.method==='POST'?{body:request.body}: {})
      }));
    }
    // Registered room names and account IDs are determined exclusively by the
    // verified session at the public Worker boundary. Any browser-provided
    // identity headers are removed. The existing guest mode still uses a
    // nickname; production without a D1 binding keeps its legacy guest flow.
    const joining=request.method==='POST'&&
      (url.pathname==='/api/rooms' ||
       /^\/api\/room\/[A-Z2-9]{6}\/join$/i.test(url.pathname));
    if(joining){
      if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin)
        return fail('İstek kaynağı kabul edilmedi.',403);
      const identity=await verifiedGameIdentity(request,env);
      if(identity && request.headers.get('origin')!==url.origin)
        return fail('İstek kaynağı kabul edilmedi.',403);
      let body;
      try{body=await request.json();}catch{return fail('Geçersiz istek.',400);}
      if(!body||typeof body!=='object'||Array.isArray(body))return fail('Geçersiz istek.',400);
      const headers=new Headers(request.headers);
      // Session cookie must never reach the game-room DO; only validated
      // account identity is forwarded in internal-only metadata.
      headers.delete('cookie');headers.delete('authorization');headers.delete('content-length');
      headers.delete('x-ih-account-id');headers.delete('x-ih-account-avatar');
      headers.delete('x-ih-room-code');
      headers.set('content-type','application/json');
      if(identity){
        headers.set('x-ih-account-id',identity.id);
        headers.set('x-ih-account-avatar',String(identity.avatarId));
      }
      // Whitelist the only game-room creation/join fields.
      const safeBody=url.pathname==='/api/rooms'?
        {name:identity?.username??body.name,settings:body.settings,private:body.private}:
        {name:identity?.username??body.name};
      const forwarded=new Request(request.url,{
        method:'POST',headers,body:JSON.stringify(safeBody)
      });
      return url.pathname==='/api/rooms'?createGameRoom(env,forwarded):joinGameRoom(env,forwarded);
    }
    if(url.pathname==='/api/rooms'&&request.method==='GET')return request.headers.get('x-ih-protocol')==='2'?gameRoomDirectory(env,url.origin):routeGameRequest(env,request);
    if(url.pathname==='/api/runtime'&&request.method==='GET'){
      const response=await routeGameRequest(env,request);if(!response.ok)return response;
      return json({...await response.json(),roomRouting:'prefix-v2',gameShards:GAME_SHARD_COUNT,legacySupport:true});
    }
    if(url.pathname.startsWith('/api/'))return routeGameRequest(env,request);
    return env.ASSETS.fetch(request);
  }
};

