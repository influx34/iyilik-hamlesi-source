// Pure permission and public-state helpers for the voice room.
const error=(message,status=400)=>Object.assign(new Error(message),{status});
export async function membershipFingerprint(token){
 if(typeof token!=='string'||token.length<32)throw error('Oyuncu oturumu doğrulanamadı.',403);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
export function allowVoiceAction(actor,action,target,activeIds=[]){
 if(!actor?.id||!activeIds.includes(actor.id))throw error('Oda oyuncusu bulunamadı.',403);
 if(['block','unblock'].includes(action)){
   if(!actor.host)throw error('Bu işlemi yalnızca oda sahibi yapabilir.',403);
   if(!target||target===actor.id||!activeIds.includes(target))throw error('Geçersiz oyuncu.',400);
 }
 return true;
}
export function publicVoice(state,viewerId,host,lease){
 const members=state.members||{},blocked=state.blocked||[];
 return {
  enabled:true,joined:!!members[viewerId]&&members[viewerId].lease===lease,
  blocked:blocked.includes(viewerId),revision:state.revision||0,
  blockedIds:host?blocked:[],
  peers:Object.entries(members).filter(([id])=>!blocked.includes(id))
   .map(([id,m])=>({id,name:m.name,hasAudio:!!m.publisher?.ready,
    muted:!!m.publisher?.muted,pubVersion:m.publisher?.serial||0}))
 };
}

