import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import data from '../../src/data.json' with {type:'json'};
import BaseEngine from '../../src/engine.js';
import {makeRoom,addPlayer,startRoom,playerAction,publicRoom} from '../core.mjs';
const require=createRequire(import.meta.url);
const UI=require('../public/table-ui.js');
const icons=name=>`<svg data-icon="${name}"></svg>`;
const fixture=(card=data.scenarios[0],phase='scenario')=>({code:'TEST23',completed:phase==='scenario-result'?1:0,activeId:'p0',phase,scenario:{...card,text:card.description},players:[{id:'p0',name:'Ada',dp:1,resources:{time:8,money:8,knowledge:8,health:8},goals:{riskRemaining:4,saveRemaining:2,spendRemaining:32}},{id:'p1',name:'Mert',dp:1,resources:{time:2,money:2,knowledge:2,health:2},goals:{riskRemaining:4,saveRemaining:2,spendRemaining:8}}]});
const me={id:'p0'};
test('Live ranking uses common ranks and stable seats for ties, without mutating game turn order',()=>{
 const players=[{id:'a',dp:0},{id:'b',dp:9},{id:'c',dp:9},{id:'d',dp:-2}];
 const old=JSON.stringify(players);
 assert.deepEqual(UI.rankPlayers(players).map(x=>[x.player.id,x.rank]),[['b',1],['c',1],['a',3],['d',4]]);
 assert.equal(JSON.stringify(players),old);
 players[0].dp=12;
 assert.deepEqual(UI.rankPlayers(players).map(x=>x.player.id),['a','b','c','d']);
});
test('All players including self appear once in the same semantic table, names are escaped',()=>{
 const r=fixture();r.players[0].name='<img onerror=x>';
 const html=UI.scoreboard(r,me,icons);
 assert.equal((html.match(/class="score-row/g)||[]).length,2);
 assert.equal((html.match(/<table /g)||[]).length,1);
 assert.ok(html.includes('is-you'));assert.ok(html.includes('&lt;img onerror=x&gt;'));
 assert.ok(!html.includes('<img onerror=x>'));assert.ok(!html.includes('BENİM MASAM'));
});
test('144 canonical choices map to 59 approved WebP assets without SVG scenes',()=>{
 const dir=new URL('../public/option-art/',import.meta.url);
 const manifest=JSON.parse(readFileSync(new URL('manifest.json',dir)));
 assert.equal(manifest.count,144);assert.equal(manifest.choices.length,144);
 assert.equal(manifest.assetCount,59);assert.equal(manifest.assets.length,59);
 assert.equal(readdirSync(dir).filter(x=>x.endsWith('.webp')).length,59);
 assert.equal(readdirSync(dir).filter(x=>x.endsWith('.svg')).length,0);
 const paths=new Set();
 for(const asset of manifest.assets){
  const bytes=readFileSync(new URL(asset.file,dir));
  assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.equal(bytes.subarray(8,12).toString(),'WEBP');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256);
  assert.ok(asset.source_width>=asset.width&&asset.source_height>=asset.height,'No upscaled previews sold as HD');
 }
 for(const c of data.scenarios){
  const scenarioPaths=new Set();
  for(const o of c.options){
   const e=manifest.choices.find(x=>x.id===c.id+'-'+o.letter);assert.ok(e);
   assert.equal(e.text,o.text);assert.equal(e.amount,o.amount);assert.equal(e.type,o.type);
   const asset=manifest.assets.find(x=>x.id===e.asset);assert.ok(asset);
   assert.equal(e.sha256,asset.sha256);assert.equal(e.file,asset.file);
   assert.equal(UI.artPath(c.id,o.letter),'/option-art/'+e.file);
   paths.add(e.file);scenarioPaths.add(e.file);
  }
  assert.equal(scenarioPaths.size,3,'All three choices must have distinct artwork keys');
 }
 assert.equal(paths.size,59);
 assert.equal(typeof manifest.provenance,'string');
 assert.ok(manifest.provenance.trim().length>0);
 assert.equal(manifest.choices.find(x=>x.id==='ÇS-01-B').asset,'S39-litter');
 assert.equal(UI.artPath('../../bad','D'),'/option-art/S03-main.webp');
 assert.equal(UI.artPath('__proto__','A'),'/option-art/S03-main.webp');
});
test('Open illustrated choices contain all three outcomes but no selectable buttons',()=>{
 for(const c of data.scenarios){
  const html=UI.deck(fixture(c),true,icons);
  assert.equal((html.match(/class="choice-face/g)||[]).length,3);
  assert.equal((html.match(/<img /g)||[]).length,3);
  assert.ok(!html.includes('<button'));assert.ok(!html.includes('data-click="choose"'));
 }
});
test('Closed cards have byte-identical backs and do not disclose A/B/C, image or reward mappings',()=>{
 for(const c of data.scenarios){
  const html=UI.deck(fixture(c,'chance'),true,icons);
  assert.equal((html.match(/data-click="choose"/g)||[]).length,3);
  assert.ok(!html.includes('choice-face'));assert.ok(!html.includes('<img'));assert.ok(!html.includes('option-copy'));assert.ok(!html.includes('data-letter'));
  const backs=html.match(/<span class="card-back">.*?<\/span><\/span>/g);assert.equal(backs.length,3);assert.equal(new Set(backs).size,1);
 }
});
test('Only the selected result is revealed, using the server letter and slot (not original order)',()=>{
 const r=fixture(undefined,'scenario-result');r.chosen={letter:'C',index:0};r.result={reward:r.scenario.options[2]};
 const html=UI.deck(r,true,icons);
 assert.equal((html.match(/class="choice-face/g)||[]).length,1);
 assert.ok(html.includes('is-closed is-revealed'),'Selected result must use full-size reading layout');
 assert.ok(html.includes('open-choice chance-card revealed'),'Selected result uses the original front styling');
 assert.ok(html.includes(r.scenario.options[2].text));assert.ok(!html.includes(r.scenario.options[0].text));
 assert.equal((html.match(/class="card-back"/g)||[]).length,2);
});
test('Selected CHOOSE flips only the server-confirmed slot and preserves the original face',()=>{
 const scenario=fixture(),chance=fixture(undefined,'chance'),result=fixture(undefined,'scenario-result');
 result.chosen={index:2,letter:'A'};result.result={reward:result.scenario.options[0]};
 UI.transition(scenario,chance);UI.transition(chance,result);
 const html=UI.deck(result,true,icons);
 assert.equal(UI.revealActive(result),true);
 assert.ok(html.includes('is-revealing'));
 assert.equal((html.match(/reveal-turning/g)||[]).length,1);
 assert.equal((html.match(/class="reveal-back"/g)||[]).length,1);
 assert.equal((html.match(/class="card-back"/g)||[]).length,2);
 assert.ok(html.includes(result.scenario.options[0].text));
 assert.ok(!html.includes(result.scenario.options[2].text));
 UI.cancelMotion();
 assert.equal(UI.revealActive(result),false);
 assert.ok(!UI.deck(result,true,icons).includes('is-revealing'));
});
test('Real engine CHOOSE increments completed and still animates the same selected card',()=>{
 const E=BaseEngine.createEngine(data,()=>0),now=1800000000000,token='h'.repeat(36);
 const room=makeRoom({code:'ABC234',name:'Ada',token,settings:{seats:2,count:4,every:1},now});
 addPlayer(room,{name:'Mert',token:'b'.repeat(36),now});startRoom(room,token,E,now);
 playerAction(room,token,{type:'DRAW'},E,now+1);
 const scenario=publicRoom(room,E,data,[]);
 playerAction(room,token,{type:'SHUFFLE'},E,now+2);
 const chance=publicRoom(room,E,data,[]);
 playerAction(room,token,{type:'CHOOSE',index:1},E,now+3);
 const result=publicRoom(room,E,data,[]);
 assert.equal(result.completed,chance.completed+1);
 UI.transition(scenario,chance);UI.transition(chance,result);
 assert.equal(UI.revealActive(result),true,'The real result must animate despite completing the scenario');
 assert.match(UI.deck(result,true,icons),/reveal-turning/);
 // A newer snapshot of the same outcome keeps the turn; another round cannot.
 UI.transition(result,{...result,revision:2});
 assert.equal(UI.revealActive(result),true);
 assert.equal(UI.revealActive({...result,completed:result.completed+1}),false);
 UI.cancelMotion();
});
test('Closing locks choices through the full turn and following mix; opening uses the same turn duration',()=>{
 const original=Date.now;let now=1800000000000;Date.now=()=>now;
 try{
  const scenario=fixture(),chance=fixture(undefined,'chance'),result=fixture(undefined,'scenario-result');
  result.chosen={index:0,letter:'A'};
  UI.transition(scenario,chance);
  const closed=UI.deck(chance,true,icons);
  assert.match(closed,/--card-turn-duration:900ms/);
  now+=901;assert.equal(UI.motionActive(chance),true,'Mix must finish before a card can be chosen');
  now+=898;assert.equal(UI.motionActive(chance),true);
  now+=2;assert.equal(UI.motionActive(chance),false);
  UI.transition(chance,result);
  assert.match(UI.deck(result,true,icons),/--card-turn-duration:900ms/);
  now+=899;assert.equal(UI.revealActive(result),true);
  now+=2;assert.equal(UI.revealActive(result),false);
 }finally{UI.cancelMotion();Date.now=original;}
});
test('PAS and reconnect result do not replay a card flip',()=>{
 const scenario=fixture(),chance=fixture(undefined,'chance'),pass=fixture(undefined,'scenario-result');
 pass.chosen={letter:'PAS',index:null};pass.result={dp:1};
 UI.transition(scenario,chance);UI.transition(chance,pass);
 assert.ok(!UI.deck(pass,true,icons).includes('is-revealing'));
 const direct=fixture(undefined,'scenario-result');direct.chosen={letter:'B',index:0};
 UI.transition(null,direct);
 assert.ok(!UI.deck(direct,true,icons).includes('is-revealing'));
 UI.cancelMotion();
});
test('PAS preserves open fronts; no shuffle, closed buttons or selected outcome is manufactured',()=>{
 const r=fixture(undefined,'scenario-result');r.chosen={letter:'PAS',index:null};r.result={dp:1};
 const html=UI.deck(r,true,icons);
 assert.equal((html.match(/open-choice/g)||[]).length,3);assert.ok(!html.includes('closed-choice'));assert.ok(!html.includes('revealed'));
});
test('VEYA appears only on cards supporting PAS; controls follow phase, ownership and resources',()=>{
 for(const c of data.scenarios){
  const r=fixture(c);let html=UI.actions(r,me,icons);
  assert.equal(html.includes('class="choice-or"'),!!c.pass);
  if(c.pass){assert.ok(html.includes('data-click="pass" data-choice-enabled="true"'));r.players[0].resources={time:0,money:0,knowledge:0,health:0};assert.ok(UI.actions(r,me,icons).includes('data-click="pass" data-choice-enabled="false"'));}
  r.phase='chance';html=UI.actions(r,me,icons);
  assert.ok(html.includes('data-click="shuffle" data-choice-enabled="false"'));
  if(c.pass)assert.ok(html.includes('data-click="pass" data-choice-enabled="false"'));
  r.phase='scenario';r.activeId='p1';html=UI.actions(r,me,icons);assert.ok(!html.includes('data-choice-enabled="true"'));
 }
});
test('Server rejects PASS after SHUFFLE and SHUFFLE after PASS, preserving one-time scoring',()=>{
 const E=BaseEngine.createEngine(data,()=>0),now=1800000000000;
 const build=()=>{const r=makeRoom({code:'ABC234',name:'Ada',token:'h'.repeat(36),settings:{seats:2,count:4,every:1},now});addPlayer(r,{name:'Mert',token:'b'.repeat(36),now});startRoom(r,'h'.repeat(36),E,now);playerAction(r,'h'.repeat(36),{type:'DRAW'},E,now+1);return r;};
 const r=build();playerAction(r,'h'.repeat(36),{type:'SHUFFLE'},E,now+2);
 assert.throws(()=>playerAction(r,'h'.repeat(36),{type:'PASS'},E,now+3));
 assert.ok(!JSON.stringify(publicRoom(r,E,data,[])).includes('chanceOrder'));
 const p=build();assert.ok(publicRoom(p,E,data,[]).scenario.pass);
 playerAction(p,'h'.repeat(36),{type:'PASS'},E,now+2);const score=p.game.players[0].dp;
 assert.throws(()=>playerAction(p,'h'.repeat(36),{type:'SHUFFLE'},E,now+3));assert.equal(p.game.players[0].dp,score);
});
