'use strict';

const {ROWS, COLUMNS, samplePositions} = require('./cash-stampede');
const config = require('./cash-pot.config.json');
const bottomRight = ROWS * COLUMNS - 1;

function validate({minTraps, maxTraps, bombBlastChance, blastCooldownRounds, trigger}) {
  if (!Number.isInteger(minTraps) || !Number.isInteger(maxTraps) ||
      minTraps < 0 || minTraps > maxTraps || maxTraps > bottomRight) {
    throw new RangeError(`Cash Pot requires 0 <= minTraps <= maxTraps <= ${bottomRight}`);
  }
  if (!Number.isFinite(bombBlastChance) || bombBlastChance < 0 || bombBlastChance > 1) {
    throw new RangeError('Cash Pot bombBlastChance must be between 0 and 1');
  }
  if (!Number.isInteger(blastCooldownRounds) || blastCooldownRounds < 0) {
    throw new RangeError('Cash Pot blastCooldownRounds must be a non-negative integer');
  }
  if (!Number.isInteger(trigger) || trigger < 0 || trigger >= bottomRight) {
    throw new RangeError('Cash Pot trigger must be an eligible zero-based cell');
  }
}
validate(config);

// Preserve the existing five-coin awards and total (200 coin units) at any count.
// Merge small awards or split the largest in multiples of five units.
function multipliers(count) {
  const values = [25, 25, 25, 50, 75];
  while (values.length !== count) {
    values.sort((a, b) => a - b);
    if (values.length > count) {
      values.push(values.shift() + values.shift());
    } else {
      const largest = values.pop();
      const half = Math.floor(largest / 10) * 5;
      values.push(half, largest - half);
    }
  }
  return values;
}

function neighbors(cell) {
  return [cell - COLUMNS, cell + COLUMNS, cell - 1, cell + 1].filter(next =>
    next >= 0 && next <= bottomRight && Math.abs(next % COLUMNS - cell % COLUMNS) <= 1);
}

function createCashPot(coin, random = Math.random, settings = config) {
  const options = {...config, ...settings};
  validate(options);
  const {minTraps, maxTraps, trigger, bombBlastChance} = options;
  const trapCount = minTraps + Math.floor(random() * (maxTraps - minTraps + 1));
  const safeCount = bottomRight + 1 - trapCount;
  const pick = items => items[Math.floor(random() * items.length)];

  // Grow a connected safe region from the gate. Retrace steps only at dead ends.
  const safe = new Set([bottomRight]);
  const stack = [bottomRight];
  const path = [bottomRight];
  while (safe.size < safeCount) {
    const available = neighbors(stack.at(-1)).filter(cell => !safe.has(cell));
    if (available.length) {
      const next = pick(available);
      safe.add(next);
      stack.push(next);
    } else {
      stack.pop();
    }
    path.push(stack.at(-1));
  }
  stack.pop();
  path.push(...stack.reverse());

  // Roll once per round. A fatal route ends on its first trapped coin.
  let deathPosition = null;
  if (trapCount && random() < bombBlastChance) {
    const exits = [];
    path.forEach((cell, index) => {
      for (const next of neighbors(cell)) {
        if (!safe.has(next)) exits.push({index, next});
      }
    });
    const exit = pick(exits);
    deathPosition = exit.next;
    path.length = exit.index + 1;
    path.push(deathPosition);
  }

  const awards = multipliers(safeCount);
  const remaining = [...awards];
  const coins = samplePositions(bottomRight + 1, [], random).map(position => {
    const trap = !safe.has(position);
    const value = coin * (trap ? pick(awards) : remaining.pop());
    return {position, value, trap};
  });
  return {mode: 'cashPot', trigger, coins, bullPath: path, deathPosition};
}

function nextCashPot(session, coin, random = Math.random) {
  const remaining = session.safeRoundsLeft ?? 0;
  const pot = createCashPot(coin, random, remaining > 0 ? {bombBlastChance: 0} : config);
  session.safeRoundsLeft = pot.deathPosition === null
    ? Math.max(0, remaining - 1) : config.blastCooldownRounds;
  return pot;
}

// Coin values drive the meter, but the entire pot is at risk until the exit.
function cashPotWin({bullPath, deathPosition, coins}) {
  if (deathPosition !== null || bullPath[0] !== bottomRight || bullPath.at(-1) !== bottomRight) return 0;
  return coins.reduce((total, item) => total + (item.trap ? 0 : item.value), 0);
}

module.exports = {createCashPot, nextCashPot, cashPotWin};
