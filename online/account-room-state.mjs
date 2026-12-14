// Pure operations for applying trusted account updates to active room seats.
import {removeMember} from './membership.mjs';

export function synchronizeRoomIdentity(room,{accountId,username,avatarId}){
 let changed=false;
 for(const member of room.players.filter(player=>player.accountId===accountId)){
  if(typeof username==='string'&&member.name!==username){
   member.name=username;changed=true;
  }
  if(Number.isInteger(avatarId)&&member.avatarId!==avatarId){
   member.avatarId=avatarId;changed=true;
  }
  const seat=room.game?.players?.find(player=>player.id===member.id);
  if(seat&&typeof username==='string'&&seat.name!==username){
   seat.name=username;changed=true;
  }
 }
 return changed;
}

export function suspendRoomAccount(room,accountId,now,onlineIds=[]){
 const removed=[];
 for(const member of [...room.players]){
  if(member.accountId!==accountId||member.left||member.bot)continue;
  removeMember(room,member.id,now,onlineIds);
  // A moderation decision must not become a false voluntary-leave/AFK cut.
  if(room.status==='playing'){
   member.adminRemoved=true;member.leftDuringMatch=false;member.afkReplaced=false;
  }
  removed.push(member.id);
 }
 return removed;
}
