import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TITLE_THRESHOLDS, parseTotalExp, requirementForLevel, totalExpForLevel,
  titleForLevel, progressForExp, competitionRanking, earnedMatchExp,
  eligibleMatchExp, applyAfkPenalty
} from '../progression.mjs';

test('level 1 starts at zero EXP and level 2 requires ten', () => {
  assert.deepEqual(progressForExp(0), {
    totalExp:'0',level:1,title:null,earnedThisLevel:'0',
    requiredForNextLevel:'10',missingForNextLevel:'10'
  });
  assert.equal(totalExpForLevel(1),0n);
  assert.equal(totalExpForLevel(2),10n);
});

test('each requirement grows by 5% with UP rounding at each step', () => {
  assert.deepEqual(Array.from({length:9},(_,i)=>requirementForLevel(i+1)),
    [10n,11n,12n,13n,14n,15n,16n,17n,18n]);
  assert.equal(requirementForLevel(99),2180n);
  assert.equal(totalExpForLevel(5),46n);
  assert.equal(totalExpForLevel(10),126n);
  assert.equal(totalExpForLevel(25),597n);
  assert.equal(totalExpForLevel(50),3184n);
  assert.equal(totalExpForLevel(75),12531n);
  assert.equal(totalExpForLevel(100),44692n);
});

test('level 100 is available and there is no title beyond Üstad', () => {
  assert.equal(progressForExp('44691').level,99);
  assert.deepEqual(
    {level:progressForExp('44692').level,title:progressForExp('44692').title},
    {level:100,title:'Üstad'}
  );
  assert.equal(progressForExp(totalExpForLevel(101)).level,101);
  assert.equal(titleForLevel(200),'Üstad');
});

test('six exact title thresholds and no title before level 5', () => {
  assert.equal(TITLE_THRESHOLDS.length,6);
  const edges = [
    [1,null],[4,null],[5,'İyilik Yolcusu'],[9,'İyilik Yolcusu'],
    [10,'Gönül Dostu'],[24,'Gönül Dostu'],[25,'Erdem Muhafızı'],
    [49,'Erdem Muhafızı'],[50,'Hikmet Yolcusu'],
    [74,'Hikmet Yolcusu'],[75,'Erdem Bilgesi'],
    [99,'Erdem Bilgesi'],[100,'Üstad']
  ];
  for (const [level,expected] of edges) assert.equal(titleForLevel(level),expected);
});

test('competition ranks share scores and skip occupied ranks', () => {
  assert.deepEqual(competitionRanking([
    {id:'p3',netDp:90},{id:'p0',netDp:120},
    {id:'p2',netDp:60},{id:'p1',netDp:120}
  ]).map(p=>[p.id,p.rank]), [['p0',1],['p1',1],['p3',3],['p2',4]]);
  assert.deepEqual(competitionRanking([
    {id:'a',netDp:0},{id:'b',netDp:0},{id:'c',netDp:0}
  ]).map(p=>p.rank),[1,1,1]);
});

test('approved relative-rank multiplier removes bonus from last-place player', () => {
  // The previous flat rank formula granted second place a 1.2x bonus
  // even when the room contained only two players.
  assert.equal(earnedMatchExp(20,1,2),26n);
  assert.equal(earnedMatchExp(20,2,2),20n);
  assert.equal(earnedMatchExp(20,1,3),26n);
  assert.equal(earnedMatchExp(20,2,3),22n);
  assert.equal(earnedMatchExp(20,3,3),20n);
  assert.equal(earnedMatchExp(20,1,4),26n);
  assert.equal(earnedMatchExp(20,2,4),23n);
  assert.equal(earnedMatchExp(20,3,4),21n);
  assert.equal(earnedMatchExp(20,4,4),20n);
  assert.equal(earnedMatchExp(20,1,8),26n);
  assert.equal(earnedMatchExp(20,2,8),23n);
  assert.equal(earnedMatchExp(20,3,8),21n);
  assert.equal(earnedMatchExp(20,8,8),20n);
});

test('fractional effective bonuses round half-up using exact arithmetic', () => {
  assert.equal(earnedMatchExp(5,1,2),7n); // 6.5 -> 7
  assert.equal(earnedMatchExp(15,2,3),17n); // 16.5 -> 17
  assert.equal(earnedMatchExp(11,3,8),12n); // 11.785... -> 12
  assert.equal(earnedMatchExp(15,3,8),16n); // 16.071... -> 16
  // No premature rounding of the multiplier: exact 1.1333... (4 seats).
  assert.equal(earnedMatchExp(15,2,4),17n); // 17.0 -> 17
});

test('shared positions have identical multipliers regardless of tie size', () => {
  const ranked=competitionRanking([
    {id:'a',netDp:120},{id:'b',netDp:120},
    {id:'c',netDp:90},{id:'d',netDp:60}
  ]);
  assert.deepEqual(ranked.map(p=>p.rank),[1,1,3,4]);
  assert.equal(earnedMatchExp(ranked[0].netDp,ranked[0].rank,4),
    earnedMatchExp(ranked[1].netDp,ranked[1].rank,4));
  assert.equal(earnedMatchExp(ranked[2].netDp,ranked[2].rank,4),93n);
  const tiedSecond=competitionRanking([
    {id:'a',netDp:120},{id:'b',netDp:110},
    {id:'c',netDp:110},{id:'d',netDp:60}
  ]);
  assert.deepEqual(tiedSecond.map(p=>p.rank),[1,2,2,4]);
  assert.equal(earnedMatchExp(110,2,4),125n);
});

test('completed eligible games award at least one EXP', () => {
  for (const dp of [-250,-1,0,1]) assert.ok(earnedMatchExp(dp,4,4)>=1n);
  assert.equal(earnedMatchExp(-200,1,2),1n);
  assert.equal(earnedMatchExp(0,3,3),1n);
});

test('bot at start blocks awards but later AFK replacement does not', () => {
  const input={verifiedAccount:true,startedWithBot:false,finished:true,
    leftAfk:false,leftEarly:false,netDp:20,rank:1,playersAtStart:4};
  assert.equal(eligibleMatchExp(input),26n);
  assert.equal(eligibleMatchExp({...input,startedWithBot:true}),0n);
  assert.equal(eligibleMatchExp({...input,verifiedAccount:false}),0n);
  assert.equal(eligibleMatchExp({...input,finished:false}),0n);
  assert.equal(eligibleMatchExp({...input,leftAfk:true}),0n);
  assert.equal(eligibleMatchExp({...input,leftEarly:true}),0n);
  assert.equal(eligibleMatchExp({...input,rank:4}),20n);
});

test('room size and relative position must be valid, never silently defaulted', () => {
  for (const bad of [undefined,null,0,1,9,3.5,'4',Number.NaN])
    assert.throws(()=>earnedMatchExp(20,1,bad));
  assert.throws(()=>earnedMatchExp(20,0,2));
  assert.throws(()=>earnedMatchExp(20,3,2));
  assert.throws(()=>earnedMatchExp(3.14,1,2));
  assert.throws(()=>earnedMatchExp(Number.MAX_SAFE_INTEGER+1,1,2));
});

test('AFK penalty never makes EXP negative; losing level also loses title', () => {
  assert.equal(applyAfkPenalty(0),0n);
  assert.equal(applyAfkPenalty(1),0n);
  assert.equal(applyAfkPenalty(100),99n);
  const at50=totalExpForLevel(50);
  assert.equal(progressForExp(at50).title,'Hikmet Yolcusu');
  assert.equal(progressForExp(applyAfkPenalty(at50)).title,'Erdem Muhafızı');
});

test('EXP is lossless as decimal strings well beyond Number.MAX_SAFE_INTEGER', () => {
  const big='900719925474099312345678901234567890';
  assert.equal(parseTotalExp(big).toString(),big);
  assert.equal(applyAfkPenalty(big).toString(),
    (BigInt(big)-1n).toString());
  assert.equal(progressForExp(big).totalExp,big);
});

test('malformed or unsafe values are rejected', () => {
  for (const bad of [-1,1.5,'-2','1.2','001',{},null,Number.MAX_SAFE_INTEGER+1]) {
    assert.throws(()=>parseTotalExp(bad));
  }
  assert.throws(()=>earnedMatchExp(3.14,1,2));
  assert.throws(()=>earnedMatchExp(20,0,2));
  assert.throws(()=>requirementForLevel(0));
  assert.throws(()=>competitionRanking([{id:'same',netDp:1},{id:'same',netDp:2}]));
});
