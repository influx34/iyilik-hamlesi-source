// Full canonical-engine tournament of the twelve documented strategies.
// Independent from the balance-only 100k target simulation. Reproducible with:
// node online/tests/bot-tournament.mjs [game-count]
import BaseEngine from '../../src/engine.js';
import data from '../../src/data.json' with {type:'json'};
import {BOT_PROFILES,shouldPass,offerFor,improveOffer,agreesToAlliance} from '../bot.mjs';

const seedRoll=(seed)=>{
  let state=seed>>>0;
  return n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state%n;};
};
const shuffle=(arr,rng)=>{const out=[...arr];for(let i=out.length-1;i>0;i--){const j=rng(i+1);[out[i],out[j]]=[out[j],out[i]];}return out;};
function game(index){
  const n=2+index%7,every=1+Math.floor(index/7)%3,rand=seedRoll(37491+index*104729);
  const profiles=shuffle(BOT_PROFILES,rand).slice(0,n);
  const E=BaseEngine.createEngine(data,rand);
  let s=E.newGame({names:profiles.map((p,i)=>p+'_'+i),count:Math.floor(48/n)*n,every});
  let steps=0;
  while(s.phase!=='finished'&&steps++<1600){
    const current=s.players[s.activeIndex],profile=profiles[current.seat];
    switch(s.phase){
      case 'ready':s=E.apply(s,{type:'DRAW'});break;
      case 'scenario':{
        const card=E.scenarioMap.get(s.scenarioId);
        if(shouldPass(s,current.id,card,profile,rand))s=E.apply(s,{type:'PASS'});
        else s=E.apply(s,{type:'SHUFFLE'});
        break;
      }
      case 'chance':s=E.apply(s,{type:'CHOOSE',index:rand(3)});break;
      case 'scenario-result':case 'surprise-result':s=E.apply(s,{type:'CONTINUE'});break;
      case 'surprise-ready':s=E.apply(s,{type:'OPEN_SURPRISE'});break;
      case 'auction':{
        const a=s.auction,card=E.event(s);
        if(a.stage==='open'){
          for(const p of shuffle(s.players,rand)){
            if(!E.eligible(s).includes(p.id))continue;
            const previous=s.auction.bids[p.id];
            let offer;
            if(previous)offer=improveOffer(s,p.id,card,profiles[p.seat],rand,previous,E.high(s));
            else offer=offerFor(s,p.id,card,profiles[p.seat],rand);
            if(offer)s=E.apply(s,{type:'BID',playerId:p.id,offer});
          }
          s=E.apply(s,{type:'CLOSE_REQUEST'});
        }
        else if(a.stage==='closing'){
          for(const id of E.eligible(s))if(!s.auction.closeAck.includes(id))s=E.apply(s,{type:'CLOSE_ACK',playerId:id});
        }
        else if(a.stage==='tie-two'){
          for(const id of E.top(s)){
            if(s.auction.stage!=='tie-two')break;
            s=E.apply(s,{type:'CONSENT',playerId:id,yes:agreesToAlliance(profiles[E.player(s,id).seat],rand)});
          }
        }
        else if(a.stage==='tie-many'){
          const top=E.top(s);
          // Mirror the simulator's voluntary withdrawal probability.
          if(rand(5)!==0)s=E.apply(s,{type:'WITHDRAW',playerIds:shuffle(top,rand).slice(2)});
          else s=E.apply(s,{type:'BURN_TIE'});
        }
        else if(a.stage==='rejected')s=E.apply(s,{type:'BURN_TIE'});
        else throw Error(`Unexpected auction phase ${a.stage}`);
        break;
      }
      default:throw Error('Unexpected phase '+s.phase);
    }
  }
  if(s.phase!=='finished')throw Error('Game did not terminate');
  E.validate(s);
  const top=Math.max(...s.players.map(p=>p.dp));const tie=s.players.filter(p=>p.dp===top).length;
  return s.players.map(p=>({policy:profiles[p.seat],dp:p.dp,win:p.dp===top?1/tie:0}));
}
const games=Math.max(1,Math.min(8000,Number(process.argv[2]||2800)));
const results=Object.fromEntries(BOT_PROFILES.map(name=>[name,{name,games:0,wins:0,points:0}]));
for(let i=0;i<games;i++)for(const row of game(i)){
  const x=results[row.policy];x.games++;x.wins+=row.win;x.points+=row.dp;
}
const ranked=Object.values(results).map(x=>({name:x.name,games:x.games,winRate:+(100*x.wins/x.games).toFixed(2),meanDP:+(x.points/x.games).toFixed(2)}))
  .sort((a,b)=>b.winRate-a.winRate||b.meanDP-a.meanDP);
console.log(JSON.stringify({type:'12-policy-v1.4-full-engine',games,seed:37491,ranked,winner:ranked[0].name},null,2));