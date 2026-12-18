'use strict';

const {ROWS, COLUMNS, samplePositions} = require('./cash-stampede');
const config = require('./cash-pot.config.json');
const bottomRight = ROWS * COLUMNS - 1;

function validate({minCoins, maxCoins, trigger}) {
  if (!Number.isInteger(minCoins) || !Number.isInteger(maxCoins) ||
      minCoins < 1 || minCoins > maxCoins || maxCoins > bottomRight) {
    throw new RangeError(`Cash Pot requires 1 <= minCoins <= maxCoins <= ${bottomRight}`);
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
  validate(settings);
  const {minCoins, maxCoins, trigger} = settings;
  const count = minCoins + Math.floor(random() * (maxCoins - minCoins + 1));
  const positions = samplePositions(count, [bottomRight], random);
  const values = multipliers(count);
  const coins = positions.map((position, i) => ({position, value: coin * values[i]}));
  return {mode: 'cashPot', trigger, coins, bullPath: bullPath(positions, random)};
}

module.exports = {createCashPot};
