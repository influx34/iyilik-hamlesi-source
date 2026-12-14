import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import BaseEngine from '../../src/engine.js';
import data from '../../src/data.json' with {type:'json'};
import {makeRoom,addPlayer,startRoom,publicRoom} from '../core.mjs';
const require=createRequire(new URL('../public/table-ui.js',import.meta.url));
function setup(){
 let now=1800000000000;
 const context=vm.createContext({module:{exports:{}},require,
   Date:class extends Date{static now(){return now;}}});
 vm.runInContext(readFileSync(new URL('../public/table-ui.js',import.meta.url),'utf8'),context);
 return {UI:context.module.exports,advance:ms=>now+=ms};
}
const fixture=()=>({code:'TEST23',status:'playing',phase:'auction',players:['Ali','Mert'].map((name,i)=>({id:'p'+i,name,dp:0,resources:{time:3,money:3,knowledge:3,health:3}}))});
const render=(UI,r)=>UI.scoreboard(r,{id:'p0'},()=>'<svg></svg>');
const count=html=>(html.match(/class="score-delta /g)||[]).length;

test('Two auction winners each receive their own cost and DP labels; snapshots stay immutable',()=>{
 const {UI}=setup(),a=fixture(),b=structuredClone(a);
 for(const p of b.players){p.dp=4;p.resources.health=1;}
 const saved=JSON.stringify([a,b]);UI.transition(a,b);
 const html=render(UI,b);assert.equal(count(html),4);
 for(const p of b.players){
  assert.match(UI.statValue(b,p,'dp'),/<b>\+4<\/b> <span>DP/);
  assert.match(UI.statValue(b,p,'health'),/<b>−2<\/b> <span>Sağlık/);
 }
 assert.equal(JSON.stringify([a,b]),saved);
});

test('All four resources and negative DP are tracked together after rank and seat changes',()=>{
 const {UI}=setup(),a=fixture(),b=structuredClone(a);b.players.reverse();
 b.players[0].dp=-2;b.players[0].resources={time:4,money:1,knowledge:5,health:0};
 UI.transition(a,b);assert.equal(count(render(UI,b)),5);
 assert.equal(count(UI.statValue(b,b.players[1],'dp')),0);
 assert.match(UI.statValue(b,b.players[0],'dp'),/<b>−2/);
 assert.match(UI.statValue(b,b.players[0],'time'),/<b>\+1/);
});

test('Initial snapshots, joins, room switches and game restarts do not invent feedback',()=>{
 const {UI}=setup(),a=fixture();UI.transition(null,a);assert.equal(count(render(UI,a)),0);
 const b=structuredClone(a);b.players.push({id:'new',name:'Yeni',dp:99,resources:{time:9,money:9,knowledge:9,health:9}});
 UI.transition(a,b);assert.equal(count(render(UI,b)),0);
 const c=structuredClone(b);c.code='OTHER2';c.players[0].dp=50;
 UI.transition(b,c);assert.equal(count(render(UI,c)),0);
 const d=structuredClone(c);d.status='waiting';d.players[0].dp=0;
 UI.transition(c,d);assert.equal(count(render(UI,d)),0);
});

test('Repeated render/same balances keep original lifetime; expired and exit feedback disappear',()=>{
 const {UI,advance}=setup(),a=fixture(),b=structuredClone(a);b.players[0].dp=1;UI.transition(a,b);
 advance(500);UI.transition(b,structuredClone(b));
 assert.equal(count(render(UI,b)),1);assert.match(render(UI,b),/--delta-elapsed:-500ms/);
 advance(1301);assert.equal(count(render(UI,b)),0);
 b.players[0].dp=2;UI.transition(a,b);assert.equal(count(render(UI,b)),1);
 UI.cancelMotion();assert.equal(count(render(UI,b)),0);
});

test('Consecutive opposite changes to one stat both remain visible instead of cancelling',()=>{
 const {UI,advance}=setup(),a=fixture(),b=structuredClone(a);b.players[0].dp=4;UI.transition(a,b);
 advance(400);const c=structuredClone(b);c.players[0].dp=3;UI.transition(b,c);
 const html=UI.statValue(c,c.players[0],'dp');assert.equal(count(html),2);
 assert.match(html,/<b>\+4/);assert.match(html,/<b>−1/);
 advance(1401);assert.equal(count(UI.statValue(c,c.players[0],'dp')),1);
});

test('Final target bonuses use the same feedback renderer',()=>{
 const {UI}=setup(),a=fixture(),b=structuredClone(a);b.status='finished';b.players[0].dp=15;
 UI.transition(a,b);assert.match(UI.statValue(b,b.players[0],'dp'),/<b>\+15/);
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(app,/IHTable\.statValue\(room,p,'dp'\)/);
});

test('Real engine alliance resolution generates four labels only when both players consent',()=>{
 const {UI}=setup(),E=BaseEngine.createEngine(data,()=>0),at=1800000000000;
 const r=makeRoom({code:'REAL23',token:'h'.repeat(36),name:'Ali',settings:{seats:2,count:4,every:1},now:at});
 addPlayer(r,{token:'b'.repeat(36),name:'Mert',now:at});startRoom(r,'h'.repeat(36),E,at);
 r.game=E.laboratory('pair');r.status='playing';
 for(const p of r.game.players)r.game=E.apply(r.game,{type:'BID',playerId:p.id,offer:{money:3}});
 r.game=E.apply(r.game,{type:'CLOSE_REQUEST'});
 for(const id of E.eligible(r.game))r.game=E.apply(r.game,{type:'CLOSE_ACK',playerId:id});
 const a=publicRoom(r,E,at);r.game=E.apply(r.game,{type:'CONSENT',playerId:'p0',yes:true});
 const b=publicRoom(r,E,at);UI.transition(a,b);assert.equal(count(render(UI,b)),0);
 r.game=E.apply(r.game,{type:'CONSENT',playerId:'p1',yes:true});const c=publicRoom(r,E,at);
 UI.transition(b,c);assert.equal(count(render(UI,c)),4);
 for(const p of c.players){assert.match(UI.statValue(c,p,'dp'),/<b>\+4/);assert.match(UI.statValue(c,p,'money'),/<b>−3/);}
});
