// Host-managed waiting-room bots. Gameplay still uses the canonical engine.
import tournament from './research/bot_tournament_2800.json' with {type:'json'};
import {BOT_PROFILES} from './bot.mjs';
import {auth, nameKey} from './core.mjs';
import {addMember, removeMember} from './membership.mjs';

export const MAX_LOBBY_BOTS = 7;
export const LOBBY_BOT_PROFILES = Object.freeze([...tournament.ranked]
  .sort((a,b)=>b.winRate-a.winRate).slice(0,MAX_LOBBY_BOTS).map(p=>p.name));
if(new Set(LOBBY_BOT_PROFILES).size!==MAX_LOBBY_BOTS ||
   LOBBY_BOT_PROFILES.some(p=>!BOT_PROFILES.includes(p)))
  throw new Error('Bot turnuvası ile strateji listesi uyumsuz.');

export const BOT_NAMES = Object.freeze([
  'Ahmet','Mehmet','Mustafa','Ali','Ömer','Yusuf','Emre','Kerem',
  'Burak','Mert','Arda','Efe','Can','Furkan','Onur','Selim',
  'İbrahim','Hasan','Hüseyin','Osman','Enes','Halil','Barış','Kaan',
  'Ilgaz','Erhan','Sinan','Serkan','Orhan','Utku','Tolga','Alper',
]);
function requireCondition(ok,message,status=409){
  if(!ok){const error=new Error(message);error.status=status;throw error;}
}
function requireHost(room,token){
  const actor=auth(room,token);
  requireCondition(!actor.bot && !actor.left && actor.id===room.hostId,
    'Botları yalnızca oda sahibi yönetebilir.',403);
  requireCondition(room.status==='waiting','Botlar yalnızca oyun başlamadan önce değiştirilebilir.');
}
export function addLobbyBot(room,token,now,randomIndex=n=>Math.floor(Math.random()*n)){
  requireHost(room,token);
  const bots=room.players.filter(p=>p.bot);
  requireCondition(bots.length<MAX_LOBBY_BOTS,'Bir odaya en fazla 7 bot eklenebilir.');
  requireCondition(room.players.length<room.settings.seats,'Oda dolu.');
  const used=new Set(bots.map(p=>p.botProfile));
  const profile=LOBBY_BOT_PROFILES.find(p=>!used.has(p));
  requireCondition(!!profile,'Eklenebilecek bot stratejisi kalmadı.');
  const names=new Set(room.players.map(p=>nameKey(p.name)));
  const available=BOT_NAMES.filter(name=>!names.has(nameKey(name)));
  requireCondition(available.length>0,'Kullanılabilir bot adı kalmadı.');
  const index=randomIndex(available.length);
  requireCondition(Number.isInteger(index)&&index>=0&&index<available.length,'Bot adı seçilemedi.',500);
  const p=addMember(room,{token:null,name:available[index],now});
  p.bot=true;p.botProfile=profile;p.botSince=now;p.lobbyBot=true;
  delete p.reconnectUntil;
  return p;
}
export function removeLobbyBot(room,token,playerId,now){
  requireHost(room,token);
  const p=room.players.find(p=>p.id===playerId);
  requireCondition(!!p,'Bot bulunamadı.',404);
  requireCondition(p.bot && p.id!==room.hostId,'Bu işlemle yalnızca bot çıkarılabilir.',400);
  removeMember(room,p.id,now);
  return p;
}
