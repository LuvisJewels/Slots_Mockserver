'use strict';

const {ROWS, COLUMNS} = require('./cash-stampede');
const {createCashPot, nextCashPot, cashPotWin} = require('./cash-pot');

// Preview paytable in coin units for 3, 4 and 5 consecutive reels, respectively.
const payouts = {
  l: [8, 15, 25], m: [5, 10, 15], n: [5, 10, 15], o: [3, 8, 12], p: [3, 8, 12],
  a: [2, 5, 8], k: [2, 3, 6], q: [2, 3, 6], j: [1, 2, 5]
};
const symbols = Object.keys(payouts);
const royalSymbolIds = ['a', 'k', 'q', 'j'];
const reels = { royalWeight: 3, premiumWeight: 1, cashPotChance: 1 / 17, extraStopsChance: 0.14, extraStops: 15, openingAttempts: 12 };
const reelStops = weightedStops(symbols);
const tierPatterns = {
  'stake-win': [1, 1, 1, 2, 2],
  'normal-win': [1, 2, 2, 2, 2],
  'center-win': [2, 2, 2, 2, 3],
  'big-win': [2, 2, 3, 3, 3],
  'super-big-win': [2, 3, 3, 3, 4],
  'mega-win': [3, 3, 3, 3, 3]
};
const baseScenarios = ['random', 'normal', 'base-only', 'no-win', 'base-win', 'multi-win',
  'three-reels', 'four-reels', 'five-reels', ...Object.keys(tierPatterns),
  'cash-pot', 'cash-pot-win', 'cash-pot-mine'];

const paylineFormat = 'betline_number;win;blink;num_repeats;betline;matrix_positions';

function wayDetail(number, amount, id, positions) {
  const length = positions.length;
  const blink = '1'.repeat(length).padEnd(COLUMNS, '0');
  return [number, amount, blink, length, id.repeat(length), positions.join(',')].join(':');
}

function evaluateWays(cells, coin) {
  const details = [];
  let total = 0;
  for (const id of symbols) {
    const reels = [];
    for (let column = 0; column < COLUMNS; column++) {
      const matches = [];
      for (let i = column; i < cells.length; i += COLUMNS) {
        if (cells[i] === id) matches.push(i);
      }
      if (!matches.length) break;
      reels.push(matches);
    }
    if (reels.length < 3) continue;
    const award = coin * payouts[id][reels.length - 3];
    // One position per reel. The rightmost reel varies fastest.
    const positions = [];
    function appendWays(column) {
      if (column === reels.length) {
        details.push(wayDetail(details.length + 1, award, id, positions));
        total += award;
        return;
      }
      for (const index of reels[column]) {
        positions[column] = index;
        appendWays(column + 1);
      }
    }
    appendWays(0);
  }
  return {win_amount: total, payline_win_amount: total,
    payline_wins: {format: paylineFormat, details: details.join(';')}};
}

function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function shuffled(items) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// QA presets constrain reel contents only. All awards come from evaluateWays.
function board(patterns) {
  const filler = shuffled(symbols.filter(id => !patterns.some(pattern => pattern.id === id)));
  const split = Math.ceil(filler.length / 2);
  const cells = [];
  for (let column = 0; column < COLUMNS; column++) {
    const pool = weightedStops(column % 2 ? filler.slice(split) : filler.slice(0, split));
    const reel = [];
    for (const {id, counts} of patterns) {
      for (let n = 0; n < counts[column]; n++) reel.push(id);
    }
    while (reel.length < ROWS) reel.push(pick(pool));
    shuffled(reel).forEach((id, row) => { cells[row * COLUMNS + column] = id; });
  }
  return cells;
}

function scenarioBoard(mode) {
  if (mode === 'reels') return drawReels();
  if (tierPatterns[mode]) return board([{id: 'l', counts: shuffled(tierPatterns[mode])}]);
  const [first, second, third] = shuffled(symbols);
  if (mode === 'multi-win') {
    const patterns = [
      {id: first, counts: shuffled([2, 1, 1])},
      {id: second, counts: shuffled([1, 1, 1, 2])}
    ];
    if (patterns[0].counts.every((n, i) => n + patterns[1].counts[i] < ROWS)) {
      patterns.push({id: third, counts: [1, 1, 1, 1, 1]});
    }
    return board(patterns);
  }
  const length = {'three-reels': 3, 'four-reels': 4, 'five-reels': 5}[mode];
  if (length || mode === 'base-win') {
    return board([{id: first, counts: Array(length || pick([3, 4, 5])).fill(1)}]);
  }
  return board([]);
}

function weightedStops(ids) {
  return ids.flatMap(id => Array(royalSymbolIds.includes(id) ? reels.royalWeight : reels.premiumWeight).fill(id));
}

function drawReels() {
  const pool = reelStops.slice();
  if (Math.random() < reels.extraStopsChance) {
    pool.push(...Array(reels.extraStops).fill(pick(symbols)));
  }
  return Array.from({length: ROWS * COLUMNS}, () => pick(pool));
}

function drawNonWinningReels() {
  for (let i = 0; i < reels.openingAttempts; i++) {
    const cells = drawReels();
    if (!evaluateWays(cells, 1).win_amount) return cells;
  }
  return board([]);
}

function chooseMode(scenario) {
  if (scenario === 'base-only') return 'reels';
  if (scenario !== 'normal' && scenario !== 'random') return scenario;
  return Math.random() < reels.cashPotChance ? 'cash-pot' : 'reels';
}

function baseSpin(session, coin) {
  const mode = chooseMode(session.scenario);
  const cells = mode.startsWith('cash-pot') ? drawNonWinningReels() : scenarioBoard(mode);
  const extra = {cor_positions: [], spw_positions: []};
  if (mode.startsWith('cash-pot')) {
    extra.bison = mode === 'cash-pot' ? nextCashPot(session, coin)
      : createCashPot(coin, Math.random, {bombBlastChance: mode === 'cash-pot-mine' ? 1 : 0});
    cells[extra.bison.trigger] = 'v';
  }
  const result = evaluateWays(cells, coin);
  if (extra.bison) result.win_amount += cashPotWin(extra.bison);
  const matrix = Array.from({length: ROWS}, (_, row) =>
    cells.slice(row * COLUMNS, (row + 1) * COLUMNS).join('')).join(';');
  return {...result, matrix, extra};
}

module.exports = {paylineFormat, wayDetail, baseScenarios, baseSpin, evaluateWays, payouts};
