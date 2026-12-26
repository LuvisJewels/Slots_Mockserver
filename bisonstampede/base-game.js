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
const reels = {
  cycleSpins: 40, minPremium: 4, maxPremium: 7, mixedWinChance: 0.16,
  cashPotChance: 1 / 17, extraStopsChance: 0.14, extraStops: 15
};
const premiumIds = symbols.filter(id => !royalSymbolIds.includes(id));
const tierRanges = {
  'stake-win': [1, 1], 'normal-win': [1, 10], 'center-win': [10, 20],
  'big-win': [20, 40], 'super-big-win': [40, 60], 'mega-win': [60, Infinity]
};

// Build each distinct five-reel shape once. Reel order is shuffled at spin time.
function reelShapes(counts = [], minimum = 1) {
  if (counts.length === COLUMNS) return [counts];
  const shapes = [];
  for (let n = minimum; n <= ROWS; n++) shapes.push(...reelShapes([...counts, n], n));
  return shapes;
}

const shapes = reelShapes();
const tierPatterns = {};
for (const [mode, [min, max]] of Object.entries(tierRanges)) {
  tierPatterns[mode] = {};
  for (const id of symbols) {
    const premium = premiumIds.includes(id);
    const options = shapes.filter(counts => {
      const filled = counts.reduce((sum, n) => sum + n, 0);
      if (filled === ROWS * COLUMNS && min < 60) return false;
      if (!premium && min === 20 && filled > ROWS * COLUMNS - 3) return false;
      if (premium && filled > reels.maxPremium) return false;
      if (!premium && min < 20 && filled > ROWS * COLUMNS - reels.minPremium) return false;
      const ways = counts.reduce((product, n) => product * n, 1);
      const ratio = ways * payouts[id][COLUMNS - 3] / 100;
      if (mode === 'stake-win') return ratio === 1;
      return ratio > 1 && ratio >= min && ratio < max;
    });
    if (options.length) tierPatterns[mode][id] = options;
  }
}

function tierBoard(session, mode) {
  const options = tierPatterns[mode];
  const ids = Object.keys(options);
  const last = session.lastTierSymbols || (session.lastTierSymbols = {});
  const candidates = ids.filter(id => id !== last[mode]);
  const id = pick(candidates.length ? candidates : ids);
  last[mode] = id;
  const counts = pick(options[id]);
  // Leave a matching premium on the first three reels when it fits beside a royal win.
  if (mode === 'big-win' && counts[2] < ROWS && Math.random() < reels.mixedWinChance) {
    const royalCounts = shuffled(counts.slice(0, 3)).concat(shuffled(counts.slice(3)));
    return board([{id, counts: royalCounts}, {id: pick(premiumIds), counts: [1, 1, 1]}]);
  }
  return board([{id, counts: shuffled(counts)}]);
}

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

// Patterns constrain the grid. All awards come from evaluateWays.
function board(patterns, reservedIndex) {
  const available = id => !patterns.some(pattern => pattern.id === id);
  const royals = shuffled(royalSymbolIds.filter(available));
  const premiums = shuffled(premiumIds.filter(available));
  const cells = [];
  const empty = [];
  let placed = 0;
  for (let column = 0; column < COLUMNS; column++) {
    const reel = [];
    for (const {id, counts} of patterns) {
      for (let n = 0; n < counts[column]; n++) reel.push(id);
    }
    placed += reel.filter(id => premiumIds.includes(id)).length;
    while (reel.length < ROWS) reel.push(null);
    shuffled(reel).forEach((id, row) => {
      const index = row * COLUMNS + column;
      if (id) cells[index] = id;
      else if (index !== reservedIndex) empty.push(index);
    });
  }
  // Separate the first two reels' filler symbols to avoid accidental extra ways.
  const extras = premiumCount() - placed;
  shuffled(empty).forEach((index, i) => {
    const column = index % COLUMNS;
    const choices = i < extras ? premiums : royals;
    cells[index] = pick(column < 2 ? choices.filter((_, n) => n % 2 === column) : choices);
  });
  return cells;
}

const multiWayPatterns = [
  [2, 1, 1], [2, 2, 1], [2, 1, 1, 1], [2, 2, 1, 1],
  [2, 1, 1, 1, 1], [2, 2, 1, 1, 1]
];
const premiumPatterns = multiWayPatterns.filter(counts =>
  counts.reduce((total, count) => total + count, 0) <= reels.maxPremium);

function mixedWinBoard() {
  const [royal, extraRoyal] = shuffled(royalSymbolIds);
  const premiumCounts = shuffled(pick(premiumPatterns));
  const royalCounts = shuffled(pick(multiWayPatterns));
  const patterns = [
    {id: pick(premiumIds), counts: premiumCounts},
    {id: royal, counts: royalCounts}
  ];
  if (premiumCounts.every((count, i) => count + (royalCounts[i] || 0) < ROWS)) {
    patterns.push({id: extraRoyal, counts: Array(COLUMNS).fill(1)});
  }
  return board(patterns);
}

function scenarioBoard(mode, session) {
  if (mode === 'reels') return Math.random() < reels.mixedWinChance ? mixedWinBoard() : drawReels();
  if (mode === 'multi-win') return mixedWinBoard();
  if (tierPatterns[mode]) return tierBoard(session, mode);
  const length = {'three-reels': 3, 'four-reels': 4, 'five-reels': 5}[mode];
  if (length || mode === 'base-win') {
    return board([{id: pick(symbols), counts: Array(length || pick([3, 4, 5])).fill(1)}]);
  }
  return board([]);
}

function premiumCount() {
  return reels.minPremium + Math.floor(Math.random() * (reels.maxPremium - reels.minPremium + 1));
}

function drawReels() {
  const premiums = premiumIds.slice();
  const royals = royalSymbolIds.slice();
  if (Math.random() < reels.extraStopsChance) {
    const id = pick(symbols);
    const pool = premiumIds.includes(id) ? premiums : royals;
    pool.push(...Array(reels.extraStops).fill(id));
  }
  const count = premiumCount();
  return shuffled(Array.from({length: ROWS * COLUMNS}, (_, i) => pick(i < count ? premiums : royals)));
}

function chooseMode(session) {
  const {scenario} = session;
  if (!['normal', 'random', 'base-only'].includes(scenario)) return scenario;
  if (!session.spinModes || !session.spinModes.length) {
    const examples = ['no-win', 'base-win', 'multi-win', ...Object.keys(tierPatterns)];
    const remaining = Math.max(0, reels.cycleSpins - examples.length);
    session.spinModes = shuffled([...examples, ...Array(remaining).fill('reels')]);
  }
  const mode = session.spinModes.pop();
  if (mode === 'reels' && scenario !== 'base-only' && Math.random() < reels.cashPotChance) {
    return 'cash-pot';
  }
  return mode;
}

function baseSpin(session, coin) {
  const mode = chooseMode(session);
  let cells;
  const extra = {cor_positions: [], spw_positions: []};
  if (mode.startsWith('cash-pot')) {
    extra.bison = mode === 'cash-pot' ? nextCashPot(session, coin)
      : createCashPot(coin, Math.random, {bombBlastChance: mode === 'cash-pot-mine' ? 1 : 0});
    cells = board([], extra.bison.trigger);
    cells[extra.bison.trigger] = 'v';
  } else {
    cells = scenarioBoard(mode, session);
  }
  const result = evaluateWays(cells, coin);
  if (extra.bison) result.win_amount += cashPotWin(extra.bison);
  const matrix = Array.from({length: ROWS}, (_, row) =>
    cells.slice(row * COLUMNS, (row + 1) * COLUMNS).join('')).join(';');
  return {...result, matrix, extra};
}

module.exports = {paylineFormat, wayDetail, baseScenarios, baseSpin, evaluateWays, payouts};
