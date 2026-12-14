export const CHAT_MAX=160,CHAT_KEEP=40;
// Account evidence is immutable and internal. Lobby seats may be reused by a
// different person after departure; their current occupant cannot identify an
// old message's author. Old records without evidence remain unattributed.
export function chatEvidence(room,messageId){
 const entry=room.chat?.find(message=>message.id===messageId);
 return entry?{id:entry.id,text:entry.text,accountId:entry.senderAccountId||null}:null;
}
export function publicChatEntry(entry){
 return {id:entry.id,playerId:entry.playerId,name:entry.name,text:entry.text,at:entry.at};
}
export function postChat(room,actor,text,now){
 if(!room||!['waiting','playing','finished'].includes(room.status)||actor.bot||actor.left)
   throw Error('Mesaj gönderemezsin.');
 if(typeof text!=='string')throw Error('Geçersiz mesaj.');
 const msg=text.normalize('NFC').replace(/\s+/g,' ').trim();
 if(!msg||msg.length>CHAT_MAX||/[\u0000-\u001f\u007f-\u009f<>]/u.test(msg))throw Error('Mesaj 1–160 karakter olmalı.');
 if(/(?:https?:\/\/|www\.|\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b|\b(?:\+?\d[\d\s().-]{8,}\d)\b)/iu.test(msg))
   throw Error('Bağlantı ve iletişim bilgileri paylaşılmaz.');
 room.chatRate??={};
 const times=(room.chatRate[actor.id]||[]).filter(t=>now-t<60_000);
 if(times.length>=10||(times.length&&now-times.at(-1)<2000))throw Error('Biraz bekleyip tekrar yazabilirsin.');
 times.push(now);room.chatRate[actor.id]=times;
 room.chat??=[];
 const entry={id:crypto.randomUUID(),playerId:actor.id,name:actor.name,text:msg,at:now,senderAccountId:actor.accountId||null};
 room.chat.push(entry);if(room.chat.length>CHAT_KEEP)room.chat=room.chat.slice(-CHAT_KEEP);
 room.chatRevision=(room.chatRevision||0)+1;
 room.touchedAt=now;return entry;
}
