// The 12 documented profiles come from research/dengeleme_simulator.js on
// analysis/dinamik-hedef-adalet-2026. Only the resulting strategy's decisions
// are used here; the canonical v1.4 engine still settles every action.
export const BOT_PROFILES = Object.freeze([
  'tam_biriktir','sabit_kaynak','esnek_koruyucu','firsatci_biriktir',
  'agresif_ihale','tutumlu_ihale','pas_odakli','abc_odakli',
  'hedef_sifirlama','denge','rakip_takip','geri_donus',
]);
// Set from a repeatable full-engine head-to-head tournament, not from the
// resource-goal fairness analysis. See online/tests/bot-tournament.mjs.
export const AFK_BOT_PROFILE = 'agresif_ihale';
const RES = ['time','money','knowledge','health'];
const sum=o=>Object.values(o||{}).reduce((s,n)=>s+n,0);
const rollPct=(roll,p)=>roll(10000)<Math.round(Math.max(0,Math.min(1,p))*10000);
const policyIndex=name=>Math.max(0,BOT_PROFILES.indexOf(name));
const player=(s,id)=>s.players.find(x=>x.id===id);
const lead=s=>Math.max(...s.players.map(p=>p.dp));
const resourceFocus=(p,policy)=>policy===1?p.seat%4:RES.reduce((best,k,i)=>p.resources[k]>p.resources[RES[best]]?i:best,0);
export function shouldPass(s,id,card,profile,roll) {
  const p=player(s,id),pass=card?.pass;if(!p||!pass)return false;
  if(!Object.entries(pass.cost).every(([k,n])=>p.resources[k]>=n))return false;
  const policy=policyIndex(profile),key=RES.indexOf(Object.keys(pass.cost)[0]);
  const expectedDP=card.options.filter(o=>o.type==='dp').reduce((v,o)=>v+o.amount,0)/3;
  const focus=resourceFocus(p,policy);
  let probability=0;
  switch(policy) {
    case 0:case 7:probability=0;break;
    case 1:case 2:probability=key===focus?0:.13;break;
    case 3:probability=key===focus?.03:.25;break;
    case 4:probability=.04;break;
    case 5:probability=.18;break;
    case 6:probability=.89;break;
    case 8:probability=.76;break;
    case 9:probability=expectedDP<0?.46:.12;break;
    case 10:probability=expectedDP<0?.34:.16;break;
    case 11:probability=p.dp+5<lead(s)?.08:.42;break;
  }
  if(s.goals?.claims?.risk===undefined && s.goals?.streaks?.[id]>=3 && policy!==6 && policy!==8)
    probability*=.35; // finish a nearly complete Cesur Adımlar streak
  if(s.goals?.claims?.save===undefined && RES.some(k=>p.resources[k]>=6) && key===focus)
    probability*=.3;
  return rollPct(roll,probability);
}
export function offerFor(s,id,card,profile,roll,minimumToBeat=0) {
  const p=player(s,id),policy=policyIndex(profile);
  if(!p||!card||!Object.entries(card.cost).every(([k,n])=>p.resources[k]>=n))return null;
  const focus=resourceFocus(p,policy);
  const protectedResource=[1,2,3].includes(policy) && Object.keys(card.cost).some(k=>RES.indexOf(k)===focus);
  const odds=[0,.45,.45,.70,.94,.63,.45,.62,.82,.62,.73,p.dp<lead(s)?.85:.47];
  let probability=odds[policy]||0;
  if(protectedResource)probability=policy===3?.09:.015;
  if(!rollPct(roll,probability))return null;
  const offer={...card.cost};
  let extra=policy===4||policy===8?roll(4):policy===10?roll(3):policy===5?0:roll(2);
  const keys=Object.keys(card.cost);
  function addOne(){const available=keys.filter(k=>offer[k]<p.resources[k]);if(!available.length)return false;
    let choices=available;
    if(s.goals?.claims?.save===undefined && [0,1,2,3].includes(policy)){
      const avoid=available.filter(k=>RES.indexOf(k)!==focus);if(avoid.length)choices=avoid;
    }
    offer[choices[roll(choices.length)]]++;return true;
  }
  while(extra-->0)if(!addOne())break;
  while(sum(offer)<=minimumToBeat)if(!addOne())return null;
  if(minimumToBeat>0&&sum(offer)>card.reward+2)return null;
  return offer;
}
export function improveOffer(s,id,card,profile,roll,current,highest) {
  const p=player(s,id);if(!p||!current||sum(current)>highest)return null;
  const policy=policyIndex(profile),odds=policy===4?.62:policy===8?.56:policy===10?.54:policy===3?.29:policy===0?0:.27;
  if(!rollPct(roll,odds))return null;
  const offer={...current},keys=Object.keys(card.cost);
  while(sum(offer)<=highest){const eligible=keys.filter(k=>offer[k]<p.resources[k]);if(!eligible.length)return null;
    offer[eligible[roll(eligible.length)]]++;
  }
  return sum(offer)<=card.reward+2?offer:null;
}
export function agreesToAlliance(profile,roll){return rollPct(roll,profile==='agresif_ihale'?.73:.89);}