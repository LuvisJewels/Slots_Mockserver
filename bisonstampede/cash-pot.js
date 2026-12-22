'use strict';

const {ROWS, COLUMNS, samplePositions} = require('./cash-stampede');
const config = require('./cash-pot.config.json');
const bottomRight = ROWS * COLUMNS - 1;

function validate({minCoins, maxCoins, minTraps, maxTraps, bombBlastChance, blastCooldownRounds, trigger}) {
  if (!Number.isInteger(minCoins) || !Number.isInteger(maxCoins) ||
      minCoins < 1 || minCoins > maxCoins || maxCoins > bottomRight) {
    throw new RangeError(`Cash Pot requires 1 <= minCoins <= maxCoins <= ${bottomRight}`);
  }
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

// Enter from the lower right, then walk to the nearest uncollected coin.
// Send each adjacent cell, including empty ones. Ties and turns vary by spin.
function bullPath(positions, random) {
  const pending = new Set(positions);
  const path = [bottomRight];
  const row = pos => Math.floor(pos / COLUMNS);
  const col = pos => pos % COLUMNS;
  const pick = items => items[Math.floor(random() * items.length)];
  let at = bottomRight;
  function walkTo(target) {
    while (at !== target) {
      const steps = [];
      if (col(at) !== col(target)) steps.push(Math.sign(col(target) - col(at)));
      if (row(at) !== row(target)) steps.push(Math.sign(row(target) - row(at)) * COLUMNS);
      at += pick(steps);
      path.push(at);
      pending.delete(at);
    }
  }
  while (pending.size) {
    const distance = pos => Math.abs(row(pos) - row(at)) + Math.abs(col(pos) - col(at));
    const nearest = Math.min(...Array.from(pending, distance));
    walkTo(pick([...pending].filter(pos => distance(pos) === nearest)));
  }
  walkTo(bottomRight);
  return path;
}

function createCashPot(coin, random = Math.random, settings = config) {
  const options = {...config, ...settings};
  validate(options);
  const {minCoins, maxCoins, minTraps, maxTraps, trigger} = options;
  const count = minCoins + Math.floor(random() * (maxCoins - minCoins + 1));
  const positions = samplePositions(count, [bottomRight], random);
  const values = multipliers(count);
  const coins = positions.map((position, i) => ({position, value: coin * values[i]}));
  const path = bullPath(positions, random);
  // Reserve coin cells and the gate before drawing from the available range.
  const max = Math.min(maxTraps, bottomRight - count);
  const min = Math.min(minTraps, max);
  const trapCount = min + Math.floor(random() * (max - min + 1));
  const trapPositions = samplePositions(trapCount, [bottomRight, ...positions], random);
  // Roll once per round so crossing more bombs never increases the loss rate.
  let deathPosition = null;
  if (trapCount && random() < options.bombBlastChance) {
    const empty = cell => cell !== bottomRight && !positions.includes(cell);
    const pick = cells => cells[Math.floor(random() * cells.length)];
    const candidates = [...new Set(path.filter(empty))];
    if (candidates.length) {
      deathPosition = pick(candidates);
      path.length = path.indexOf(deathPosition) + 1;
    } else {
      // A route made entirely of coins needs one adjacent step onto a free tile.
      const steps = [];
      path.forEach((cell, index) => {
        for (const next of [cell - COLUMNS, cell + COLUMNS, cell - 1, cell + 1]) {
          if (next >= 0 && next < bottomRight && empty(next) &&
              Math.abs(cell % COLUMNS - next % COLUMNS) <= 1) steps.push({index, next});
        }
      });
      const {index, next} = pick(steps);
      path.length = index + 1;
      path.push(next);
      deathPosition = next;
    }
    // Keep the configured trap count, even when the original route missed every bomb.
    if (!trapPositions.includes(deathPosition)) trapPositions[0] = deathPosition;
  }
  const groundEffects = trapPositions.map(position => ({
    type: 'bomb', position, blast: position === deathPosition
  }));
  // Fill only after the final bomb placement. The bottom-right gate always gets a royal.
  const occupied = new Set([...positions, ...trapPositions]);
  const royals = [];
  const symbols = 'ajkq';
  for (let position = 0; position <= bottomRight; position++) {
    if (occupied.has(position)) continue;
    royals.push({position, symbol: symbols[Math.floor(random() * symbols.length)]});
  }
  return {mode: 'cashPot', trigger, coins, bullPath: path, groundEffects, royals, deathPosition};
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
  if (deathPosition !== null || bullPath.length < 2 || bullPath.at(-1) !== bottomRight) return 0;
  return coins.reduce((total, item) => total + item.value, 0);
}

module.exports = {createCashPot, nextCashPot, cashPotWin};
