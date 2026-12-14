// Pure, account-independent progression rules for İyilik Hamlesi.
// Store EXP as a decimal string in durable storage to avoid JS precision loss.
// No game engine score or room state is modified by this module.

export const TITLE_THRESHOLDS = Object.freeze([
  Object.freeze({level:5, title:'İyilik Yolcusu'}),
  Object.freeze({level:10, title:'Gönül Dostu'}),
  Object.freeze({level:25, title:'Erdem Muhafızı'}),
  Object.freeze({level:50, title:'Hikmet Yolcusu'}),
  Object.freeze({level:75, title:'Erdem Bilgesi'}),
  Object.freeze({level:100, title:'Üstad'})
]);

function safePositiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new RangeError(field + ' pozitif bir tam sayı olmalı.');
  return value;
}

export function parseTotalExp(value) {
  let result;
  if (typeof value === 'bigint') result = value;
  else if (typeof value === 'number' && Number.isSafeInteger(value)) result = BigInt(value);
  else if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) result = BigInt(value);
  else throw new TypeError('EXP negatif olmayan bir tam sayı olmalı.');
  if (result < 0n) throw new RangeError('Toplam EXP negatif olamaz.');
  return result;
}

// Rounding is applied after EACH level: ceil(previous * 1.05), exactly.
function nextRequirement(current) {
  return (current * 105n + 99n) / 100n;
}

export function requirementForLevel(level) {
  safePositiveInteger(level, 'Level');
  let required = 10n;
  for (let currentLevel = 1; currentLevel < level; currentLevel++)
    required = nextRequirement(required);
  return required;
}

export function totalExpForLevel(level) {
  safePositiveInteger(level, 'Level');
  let total = 0n, required = 10n;
  for (let currentLevel = 1; currentLevel < level; currentLevel++) {
    total += required;
    required = nextRequirement(required);
  }
  return total;
}

export function titleForLevel(level) {
  safePositiveInteger(level, 'Level');
  let title = null;
  for (const threshold of TITLE_THRESHOLDS)
    if (level >= threshold.level) title = threshold.title;
  return title;
}

export function progressForExp(value) {
  const totalExp = parseTotalExp(value);
  let level = 1, required = 10n, earnedThisLevel = totalExp;
  while (earnedThisLevel >= required) {
    earnedThisLevel -= required;
    if (!Number.isSafeInteger(level + 1))
      throw new RangeError('Level güvenli tam sayı sınırını aştı.');
    level += 1;
    required = nextRequirement(required);
  }
  return {
    totalExp: totalExp.toString(),
    level,
    title: titleForLevel(level),
    earnedThisLevel: earnedThisLevel.toString(),
    requiredForNextLevel: required.toString(),
    missingForNextLevel: (required - earnedThisLevel).toString()
  };
}

export function competitionRanking(players) {
  if (!Array.isArray(players)) throw new TypeError('Oyuncu listesi gerekli.');
  const seen = new Set();
  const ranked = players.map(player => {
    if (typeof player?.id !== 'string' || !player.id || seen.has(player.id))
      throw new TypeError('Oyuncu kimlikleri benzersiz olmalı.');
    seen.add(player.id);
    if (!Number.isSafeInteger(player.netDp)) throw new TypeError('Net DP tam sayı olmalı.');
    return {id:player.id, netDp:player.netDp};
  }).sort((a,b) => a.netDp === b.netDp ? 0 : a.netDp > b.netDp ? -1 : 1);
  let lastScore = null, lastRank = 0;
  return ranked.map((player,index) => {
    if (lastScore !== player.netDp) lastRank = index + 1;
    lastScore = player.netDp;
    return {...player, rank:lastRank};
  });
}

// Base rank bonuses (tenths): 1st +.3, 2nd +.2, 3rd +.1, rest +0.
// The approved effective multiplier scales only that BONUS by relative place:
//   1 + (baseMultiplier - 1) * (playersAtStart - rank)/(playersAtStart - 1)
// Count the real room seats at MATCH START; later AFK-to-bot replacements do
// not alter the multiplier. Tied DP => tied rank => identical multiplier.
// Exact integer arithmetic prevents floating-point half-rounding errors.
export function earnedMatchExp(netDp, rank, playersAtStart) {
  if (!Number.isSafeInteger(netDp)) throw new TypeError('Net DP tam sayı olmalı.');
  safePositiveInteger(playersAtStart, 'Oyuncu sayısı');
  if (playersAtStart < 2 || playersAtStart > 8)
    throw new RangeError('Oyuncu sayısı 2–8 arasında olmalı.');
  safePositiveInteger(rank, 'Sıralama');
  if (rank > playersAtStart)
    throw new RangeError('Sıralama oyuncu sayısını aşamaz.');
  if (netDp <= 0) return 1n;
  const bonusTenths = rank === 1 ? 3n : rank === 2 ? 2n : rank === 3 ? 1n : 0n;
  const denominator = 10n * BigInt(playersAtStart - 1);
  const numerator = denominator + bonusTenths * BigInt(playersAtStart - rank);
  const scaled = BigInt(netDp) * numerator;
  // Round to nearest integer, with exactly .5 going up.
  const rounded = (scaled * 2n + denominator) / (2n * denominator);
  return rounded > 0n ? rounded : 1n;
}

// A room with bots when the match STARTED never grants EXP. An AFK
// replacement bot joining later does not invalidate other players' awards.
// The player count must be the immutable match-start headcount.
export function eligibleMatchExp({
  verifiedAccount, startedWithBot, finished, leftAfk, leftEarly,
  netDp, rank, playersAtStart
}) {
  if (!verifiedAccount || startedWithBot || !finished || leftAfk || leftEarly) return 0n;
  return earnedMatchExp(netDp, rank, playersAtStart);
}

export function applyAfkPenalty(currentTotalExp) {
  const exp = parseTotalExp(currentTotalExp);
  return exp === 0n ? 0n : exp - 1n;
}
