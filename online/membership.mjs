// Room membership is separate from v1.4's immutable game seats and scoring.
import {addPlayer, auth} from './core.mjs';
export const RECONNECT_MS = 30_000;
export const members = room => room.players.filter(p => !p.left && !p.bot);

export function addMember(room, options) {
  // Fill a vacant lobby seat without changing anybody else's session/player ID.
  let seat = 0;
  while (room.players.some(p => p.id === `p${seat}`)) seat++;
  const p = addPlayer(room, options);
  p.id = `p${seat}`;
  p.reconnectUntil = options.now + RECONNECT_MS;
  room.players.sort((a,b) => Number(a.id.slice(1))-Number(b.id.slice(1)));
  return p;
}
export function removeMember(room, id, now, onlineIds = []) {
  const p = room.players.find(p => p.id === id && !p.left);
  if (!p) return members(room).length === 0;
  // Once a game has started, keep the seat and its scores for automatic turns.
  // Removing it from the engine would change turn order and goal thresholds.
  if (room.status === 'waiting') room.players = room.players.filter(x => x !== p);
  else {
    p.left = true; p.token = null; delete p.reconnectUntil;
    // Leaving after the match is finished is not an AFK abandonment.
    // Preserve the original player identity for any pending results sync.
    if (room.status === 'playing') {
      p.leftDuringMatch = true;
      p.bot = true; p.botSince = now;
      if(room.game?.players?.[room.game.activeIndex]?.id===id &&
        ['ready','scenario','chance'].includes(room.game.phase) && Number.isFinite(room.deadlineAt))
        room.deadlineAt=Math.min(room.deadlineAt,now+1_300);
    }
  }
  const remaining = members(room);
  if (!remaining.some(x => x.id === room.hostId)) {
    room.hostId = (remaining.find(x => onlineIds.includes(x.id)) || remaining[0])?.id || null;
  }
  room.touchedAt = now;
  return remaining.length === 0;
}
export function replaceAfkWithBot(room,id,now,onlineIds=[],profile) {
  const p=room.players.find(p=>p.id===id && !p.left && !p.bot);
  if(!p||room.status!=='playing')return false;
  removeMember(room,id,now,onlineIds);
  p.botProfile=profile;
  p.afkReplaced=true;
  return true;
}
export function leaveRoom(room, token, now, onlineIds = []) {
  const p = auth(room, token);
  const id = p.id;
  return {id, empty: removeMember(room, id, now, onlineIds)};
}
export function reconcilePresence(room, onlineIds, now) {
  let changed = false;
  for (const p of members(room)) {
    if (onlineIds.includes(p.id)) {
      if (p.reconnectUntil !== undefined) { delete p.reconnectUntil; changed = true; }
    } else if (!Number.isFinite(p.reconnectUntil)) {
      p.reconnectUntil = now + RECONNECT_MS;
      changed = true;
    }
  }
  return changed;
}
export function expiredMembers(room, onlineIds, now) {
  return members(room).filter(p => !onlineIds.includes(p.id) &&
    Number.isFinite(p.reconnectUntil) && p.reconnectUntil <= now).map(p => p.id);
}
export function expiryAt(room) {
  const ttl = room.status === 'waiting' ? 6*60*60_000 :
    room.status === 'finished' ? 60*60_000 : 48*60*60_000;
  return room.touchedAt + ttl;
}
export function nextRoomAlarm(room) {
  return Math.min(expiryAt(room),
    ...(room.status === 'playing' && room.deadlineAt !== null ? [room.deadlineAt] : []),
    ...(room.status === 'playing' && Number.isFinite(room.botNextAt) ? [room.botNextAt] : []),
    ...(room.status === 'waiting' ? members(room).map(p=>p.reconnectUntil).filter(Number.isFinite) : []));
}