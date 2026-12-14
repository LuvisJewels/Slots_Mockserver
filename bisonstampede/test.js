'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createSession, init, play, SCENARIOS} = require('./server');
const {ROWS, COLUMNS} = require('./cash-stampede');
const spin = s => play(s, {coin_value: 10, num_coins: 100});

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
  let pot = 0;
  for (let step = 1; s.feature; step++) {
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
    if (step === 1) assert.ok(stampede.bulls[0].cells.some(cell => cell.action === 'safe'));
    if (step === 2) {
      assert.ok(stampede.bulls[0].cells.some(cell => cell.action === 'blast' && cell.lost > 0));
      assert.equal(stampede.bulls[1].cells.length, 0);
    }
    if (step === 3) {
      assert.equal(stampede.bulls.length, 3);
      assert.ok(stampede.bulls[1].cells.every(cell => Math.floor(cell.position / COLUMNS) === ROWS - 1));
    }
    assert.equal(pot, cashPot);
    assert.equal(round.win_amount, pot - stampede.potBefore);
    assert.equal(round.total_fs_win_amount, pot);
    if (s.feature) assert.equal(init(s).previous_round.other_details.bison.cashPot, pot);
  }
  assert.equal(s.balance, 99000 + pot);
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
