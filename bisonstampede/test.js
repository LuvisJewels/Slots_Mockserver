'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createSession, init, play, SCENARIOS} = require('./server');
const {ROWS, COLUMNS} = require('./cash-stampede');
const {createCashPot} = require('./cash-pot');
const potConfig = require('./cash-pot.config.json');
const spin = s => play(s, {coin_value: 10, num_coins: 100});

test('every fresh Bison mock session starts with the same visible rows', () => {
  for (const scenario of SCENARIOS) {
    for (const legacy of [false, true]) {
      const s = createSession('launch', scenario, legacy);
      assert.equal(init(s).previous_round.matrix, 'laqkn;kjmjq;najkk;aqkma');
    }
  }
});

test('direct Bison keeps the preview and settles one cash pot per spin', () => {
  const s = createSession('preview', 'normal');
  assert.equal(init(s).previous_round.matrix, 'laqkn;kjmjq;najkk;aqkma');
  for (const coin of [10, 20, 50, 100]) {
    const before = s.balance;
    const r = play(s, {coin_value: coin, num_coins: 100}).current_round;
    assert.equal(r.matrix, 'qjklj;mjqka;akvjn;lqakj');
    const {mode, trigger, coins} = r.extra.bison;
    assert.equal(mode, 'cashPot');
    assert.match(r.matrix, /^[ajkqlmnv]{5}(;[ajkqlmnv]{5}){3}$/);
    const cells = r.matrix.replaceAll(';', '');
    assert.equal(cells.indexOf('v'), trigger);
    assert.equal(cells.lastIndexOf('v'), trigger);
    assert.ok(coins.length >= potConfig.minCoins && coins.length <= potConfig.maxCoins);
    assert.ok(coins.every(c => c.position < ROWS * COLUMNS - 1));
    assert.equal(new Set(coins.map(c => c.position)).size, coins.length);
    assert.ok(coins.every(c => cells[c.position] && c.value > 0));
    assert.equal(r.win_amount, coins.reduce((sum, c) => sum + c.value, 0));
    assert.equal(s.balance, before - coin * 100 + r.win_amount);
    const reload = init(s);
    assert.equal(reload.previous_round.matrix, 'laqkn;kjmjq;najkk;aqkma');
    assert.equal(reload.previous_round.win_amount, 0);
    assert.deepEqual(reload.current_round, []);
    assert.equal(s.balance, before - coin * 100 + r.win_amount);
    assert.equal(s.last.current_round, r);
    assert.equal(s.feature, null);
    assert.equal(r.win_amount, 200 * coin);
  }
});

test('cash pot supports both count limits, unique positions and no bottom-right coin', () => {
  const limit = ROWS * COLUMNS - 1;
  const settings = {minCoins: 1, maxCoins: limit, trigger: 12};
  for (let n = 1; n <= limit; n++) {
    const {coins} = createCashPot(10, () => (n - 0.5) / limit, settings);
    assert.equal(coins.length, n);
    assert.equal(new Set(coins.map(c => c.position)).size, n);
    assert.ok(coins.every(c => c.position >= 0 && c.position < limit && c.value > 0));
    assert.equal(coins.reduce((sum, c) => sum + c.value, 0), 2000);
  }
  assert.equal(createCashPot(10, () => 0, settings).coins[0].position, 0);
  assert.equal(createCashPot(10, () => 0.999, settings).coins[0].position, limit - 1);
  for (const invalid of [{minCoins: 0}, {maxCoins: limit + 1}, {minCoins: 5, maxCoins: 4}, {trigger: limit}]) {
    assert.throws(() => createCashPot(10, Math.random, {...settings, ...invalid}), RangeError);
  }
});

test('cash-pot bull enters from bottom right and walks through every award', () => {
  const paths = new Set();
  for (let count = 1; count < ROWS * COLUMNS; count++) {
    for (const draw of [0, 0.37, 0.999]) {
      const settings = {minCoins: count, maxCoins: count, trigger: 12};
      const {coins, bullPath} = createCashPot(10, () => draw, settings);
      const remaining = new Set(coins.map(c => c.position));
      assert.equal(bullPath[0], ROWS * COLUMNS - 1);
      for (let i = 1; i < bullPath.length; i++) {
        const a = bullPath[i - 1], b = bullPath[i];
        assert.ok(Number.isInteger(b) && b >= 0 && b < ROWS * COLUMNS);
        const dx = Math.abs(a % COLUMNS - b % COLUMNS);
        const dy = Math.abs(Math.floor(a / COLUMNS) - Math.floor(b / COLUMNS));
        assert.equal(dx + dy, 1);
        remaining.delete(b);
        if (!remaining.size) assert.equal(i, bullPath.length - 1);
      }
      assert.equal(remaining.size, 0);
      if (count === 5) paths.add(bullPath.join(','));
    }
  }
  assert.ok(paths.size > 1);
});

test('legacy Bison keeps its original spin result and ten-spin Cash Stampede', () => {
  const normal = createSession('classic', 'normal', true);
  const grid = 'jklmn;klmnj;lmnjk;mnjkl';
  assert.equal(spin(normal).current_round.matrix, grid);
  for (const scenario of ['cash-stampede', 'scatter-cash-stampede']) {
    const classic = createSession('classic', scenario, true);
    spin(classic);
    for (let left = 10; left > 0; left--) {
      assert.equal(classic.feature.left, left);
      spin(classic);
    }
    assert.equal(classic.feature, null);
  }
});

for (const scenario of SCENARIOS) {
  test(scenario + ' finishes once and returns to base', () => {
    const s = createSession('qa', scenario);
    const first = spin(s);
    assert.equal(first.current_round.matrix.split(';').length, ROWS);
    assert.equal(s.balance, 99000 + first.current_round.win_amount);
    let response = first;
    let total = 0;
    for (let step = 0; s.feature && step < 40; step++) {
      assert.deepEqual(init(s).next_round, response.next_round);
      response = spin(s);
      total += response.current_round.win_amount;
      if (s.feature) assert.equal(s.balance, 99000);
    }
    assert.equal(s.feature, null);
    assert.equal(s.balance, 99000 + first.current_round.win_amount + total);
    assert.equal(spin(s).current_round.matrix.split(';').length, ROWS);
  });
}
test('feature-specific outcomes', () => {
  const gold = createSession('qa', 'gold-rush');
  spin(gold);
  assert.equal(spin(gold).current_round.extra.bison.collectedOrbs, 4);
  const rung = spin(gold);
  assert.equal(rung.current_round.extra.bison.extraSpins, 2);
  assert.equal(rung.next_round.spins_left, 10);

  const mega = createSession('qa', 'mega-grid');
  spin(mega);
  const expanded = spin(mega).current_round;
  assert.equal(expanded.matrix.split(';').length, 5);
  assert.equal(expanded.win_amount, 5000);

  const hns = createSession('qa', 'hns-grand');
  assert.equal(spin(hns).next_round.spins_left, 3);
  assert.equal(spin(hns).next_round.spins_left, 2);
  assert.equal(spin(hns).next_round.spins_left, 3);
  const jackpot = spin(hns).current_round.extra.bison;
  assert.equal(jackpot.jackpotAwards.length, 3);
  assert.equal(jackpot.grandAward, 1000000);
  assert.equal(jackpot.total, 1177000);
});

test('Cash Stampede banks only what each bull carries off the fixed grid', () => {
  const s = createSession('qa', 'cash-stampede');
  assert.equal(Number(init(s).game.num_rows), ROWS);
  assert.equal(Number(init(s).game.num_columns), COLUMNS);
  const trigger = spin(s);
  assert.equal(trigger.current_round.matrix.split(';')[3][3], 'v');
  assert.equal(trigger.current_round.extra.bison.cashPot, 0);
  assert.equal(trigger.next_round.num_spins, 1);
  assert.equal(trigger.next_round.spins_left, 1);
  let pot = 0;
  const response = spin(s);
  const round = response.current_round;
  const {stampede, cashPot} = round.extra.bison;
  const symbols = round.matrix.replaceAll(';', '');
  assert.equal(round.matrix.split(';').length, ROWS);
  assert.equal(stampede.rows, ROWS);
  assert.equal(stampede.columns, COLUMNS);
  assert.equal(stampede.potBefore, pot);
  assert.equal(stampede.cash.length, 4);
  assert.equal(stampede.mines.length, 2);
  assert.equal(new Set([...stampede.cash, ...stampede.mines].map(item => item.position)).size, 6);
  assert.ok([...stampede.cash, ...stampede.mines].every(item => item.symbol === symbols[item.position]));
  assert.ok(stampede.bulls.length >= 1 && stampede.bulls.length <= 3);
  const cash = new Map(stampede.cash.map(item => [item.position, item.value]));
  const mines = new Set(stampede.mines.map(item => item.position));
  const carried = stampede.bulls.map(() => 0);
  const arrivals = stampede.bulls.flatMap((bull, index) => {
    if (bull.deathAt !== undefined) {
      assert.equal(bull.exitAt, null);
      assert.equal(bull.banked, 0);
      assert.equal(bull.cells.at(-1).action, 'blast');
      assert.equal(bull.cells.at(-1).at, bull.deathAt);
    } else {
      assert.ok(bull.entryAt < bull.exitAt && bull.exitAt <= bull.finishAt);
    }
    let previous;
    for (const cell of bull.cells) {
      assert.ok(cell.position >= 0 && cell.position < ROWS * COLUMNS);
      assert.ok(cell.at > (previous?.at ?? bull.entryAt) && cell.at <= (bull.deathAt ?? bull.exitAt));
      if (previous) {
        const distance = Math.abs(Math.floor(previous.position / COLUMNS) - Math.floor(cell.position / COLUMNS))
          + Math.abs(previous.position % COLUMNS - cell.position % COLUMNS);
        assert.equal(distance, 1);
      }
      previous = cell;
    }
    return [...bull.cells.map(cell => ({index, cell, at: cell.at})), ...(bull.exitAt === null ? [] : [{index, at: bull.exitAt}])];
  }).sort((first, second) => first.at - second.at || first.index - second.index);
  for (const {index, cell} of arrivals) {
    const bull = stampede.bulls[index];
    if (!cell) {
      assert.equal(bull.banked, carried[index]);
      pot += bull.banked;
      assert.equal(bull.potAfter, pot);
      continue;
    }
    if (cell.action === 'collect') {
      assert.equal(cash.get(cell.position), cell.value);
      carried[index] += cell.value;
      cash.delete(cell.position);
    }
    if (cell.action === 'safe' || cell.action === 'blast') assert.ok(mines.has(cell.position));
    if (cell.action === 'blast') {
      assert.equal(cell.lost, carried[index]);
      mines.delete(cell.position);
      carried[index] = 0;
    }
    assert.equal(cell.carried, carried[index]);
  }
  assert.ok(stampede.bulls[0].cells.some(cell => cell.action === 'safe'));
  assert.equal(pot, cashPot);
  assert.equal(round.win_amount, pot);
  assert.equal(round.total_fs_win_amount, pot);
  assert.equal(round.freespin_state, 1);
  assert.equal(round.extra.bison.status, 'COMPLETE');
  assert.deepEqual(response.next_round, []);
  assert.equal(s.feature, null);
  assert.equal(s.balance, 99000 + pot);
  assert.equal(spin(s).current_round.spin_type, 'normal');
});

test('Cash Stampede aliases and scatter trigger award one free spin', () => {
  for (const scenario of ['coin-stampede', 'scatter-cash-stampede', 'scatter-coin-stampede']) {
    const s = createSession('qa', scenario);
    const award = spin(s).next_round;
    assert.equal(award.num_spins, 1, scenario);
    assert.equal(award.spins_left, 1, scenario);
    assert.equal(spin(s).current_round.extra.bison.status, 'COMPLETE', scenario);
  }
});

test('Three simultaneous bulls cannot collect the same coin twice', () => {
  const {createCashStampedeMatrix, playCashStampede} = require('./cash-stampede');
  const random = () => 0.9;
  const result = playCashStampede(createCashStampedeMatrix(random), 100, 4, 0, random);
  assert.equal(result.bulls.length, 3);
  assert.ok(new Set(result.bulls.map(bull => bull.track)).size > 1);
  const collected = result.bulls.flatMap(bull => bull.cells.filter(cell => cell.action === 'collect'));
  assert.ok(collected.length);
  assert.equal(new Set(collected.map(cell => cell.position)).size, collected.length);
  assert.equal(result.bulls.filter(bull => bull.cells.some(cell => cell.action === 'collect')).length, 1);
});

test('Each pot trigger lands its own bull symbol', () => {
  for (const [scenario, mode, symbol] of [
    ['gold-rush', 'goldRush', 'g'], ['mega-grid', 'megaGrid', 'u'], ['coin-stampede', 'cashStampede', 'v']
  ]) {
    const round = spin(createSession('qa', scenario)).current_round;
    const trigger = round.extra.bison.potTrigger;
    assert.equal(round.extra.bison.mode, mode);
    assert.equal(trigger.symbol, symbol);
    assert.equal(round.matrix.replaceAll(';', '')[trigger.position], symbol);
  }
});
