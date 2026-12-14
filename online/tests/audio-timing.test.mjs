import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import CARD_TIMING from '../public/card-timing.js';
const source=readFileSync(new URL('../public/game-audio.js',import.meta.url),'utf8');
function fixture(){
 let now=0,id=0;const tasks=new Map(),sounds=[];
 const context={window:{IHCardTiming:CARD_TIMING,IHTable:{motionActive:r=>r.phase==='chance',revealActive:r=>r.phase==='scenario-result'&&r.chosen?.letter!=='PAS'}},
  updateMusicScene(){},syncMusic(){},play:kind=>sounds.push({kind,at:now}),
  setTimeout(fn,delay){tasks.set(++id,{fn,due:now+delay});return id;},clearTimeout:id=>tasks.delete(id)};
 vm.runInNewContext(source.slice(source.indexOf(' let effectTimer='),source.indexOf(' function tick(')),context);
 const room=phase=>({code:'TEST23',completed:phase==='scenario-result'?1:0,activeId:'p0',phase,scenario:{id:'KT-02'},chosen:{letter:'A'},result:{reward:{type:'dp',amount:2}},targets:[]});
 return {context,room,sounds,advance(ms){now+=ms;for(const [key,t]of [...tasks])if(t.due<=now){tasks.delete(key);t.fn();}}};
}
test('Shuffle sound starts after closing, and result sound waits for the revealed face',()=>{
 const f=fixture(),scenario=f.room('scenario'),chance=f.room('chance'),result=f.room('scenario-result');
 f.context.transition(scenario,chance,{id:'p0'});assert.deepEqual(f.sounds,[]);
 f.advance(899);assert.deepEqual(f.sounds,[]);f.advance(1);assert.equal(f.sounds[0].kind,'shuffle');
 f.context.transition(chance,result,{id:'p0'});f.advance(899);assert.equal(f.sounds.length,1);
 f.advance(1);assert.equal(f.sounds[1].kind,'positive');
});
test('Repeated snapshots preserve the sound deadline; another room cancels a queued effect',()=>{
 const f=fixture(),scenario=f.room('scenario'),chance=f.room('chance');
 f.context.transition(scenario,chance,{});f.advance(400);f.context.transition(chance,{...chance,revision:2},{});
 f.advance(500);assert.equal(f.sounds.length,1);
 f.context.transition(scenario,chance,{});f.context.transition(chance,{...chance,code:'OTHER2'},{});
 f.advance(1000);assert.equal(f.sounds.length,1);
});
test('Reduced motion and PAS do not add a visual delay to sounds',()=>{
 const f=fixture();f.context.window.IHTable.motionActive=()=>false;
 f.context.transition(f.room('scenario'),f.room('chance'),{});assert.equal(f.sounds[0].at,0);
 const result={...f.room('scenario-result'),chosen:{letter:'PAS'},result:{dp:1}};
 f.context.transition(f.room('scenario'),result,{});assert.equal(f.sounds[1].at,0);
});
