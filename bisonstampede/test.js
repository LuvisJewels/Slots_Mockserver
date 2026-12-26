'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createSession, init, play, SCENARIOS} = require('./server');
const {ROWS, COLUMNS} = require('./cash-stampede');
const {createCashPot, nextCashPot, cashPotWin} = require('./cash-pot');
const potConfig = require('./cash-pot.config.json');
const spin = s => play(s, {coin_value: 10, num_coins: 100});

const preview = 'laqkn;kjmjq;kajkk;qqkma';
const gate = ROWS * COLUMNS - 1;

test('fresh sessions open with mixed base symbols', () => {
  for (const scenario of SCENARIOS) {
    for (const legacy of [false, true]) {
      const s = createSession('launch', scenario, legacy);
      assert.equal(init(s).previous_round.matrix, preview);
    }
  }
});

test('direct Bison settles a single coin grid and reopens without changing the wallet', () => {
  const s = createSession('preview', 'cash-pot');
  for (const coin of [10, 20, 50, 100]) {
    const before = s.balance;
    const r = play(s, {coin_value: coin, num_coins: 100}).current_round;
    const pot = r.extra.bison;
    const cells = r.matrix.replaceAll(';', '');
    assert.equal(cells.length, ROWS * COLUMNS);
    assert.equal(cells.indexOf('v'), pot.trigger);
    assert.equal(cells.lastIndexOf('v'), pot.trigger);
    assert.match(cells.replace('v', ''), /^[ajkqlmnop]+$/);
    assert.equal(pot.coins.length, ROWS * COLUMNS);
    assert.equal(pot.mode, 'cashPot');
    assert.equal(pot.trigger, potConfig.trigger);
    assert.equal(pot.royals, undefined);
    assert.equal(pot.groundEffects, undefined);
    const traps = pot.coins.filter(c => c.trap);
    assert.ok(traps.length >= potConfig.minTraps && traps.length <= potConfig.maxTraps);
    assert.equal(r.win_amount, pot.deathPosition === null ? 200 * coin : 0);
    const reload = init(s);
    assert.equal(reload.previous_round.matrix, preview);
    assert.equal(reload.previous_round.win_amount, 0);
    assert.deepEqual(reload.current_round, []);
    assert.equal(s.balance, before - coin * 100 + r.win_amount);
    assert.equal(s.last.current_round, r);
    assert.equal(s.feature, null);
  }
});

test('the pot pays only after a safe return, even if all coins were already collected', () => {
  const gate = ROWS * COLUMNS - 1;
  const coins = [{position: 18, value: 500}, {position: 13, value: 1500}];
  const win = (bullPath, deathPosition) => cashPotWin({coins, bullPath, deathPosition});
  assert.equal(win([gate, 14], 14), 0);
  assert.equal(win([gate, 18, 17], 17), 0);
  assert.equal(win([gate, 18, 13, 14], 14), 0);
  assert.equal(win([gate, 18, 13, 14], null), 0);
  assert.equal(win([gate, 18, 13, 14, gate], null), 2000);
});

for (const bombBlastChance of [0, 1]) {
  test('every move reaches an adjacent coin and stops at the first trap, chance ' + bombBlastChance, () => {
    for (let count = 0; count <= gate; count++) {
      for (const draw of [Math.random, () => 0, () => 0.99999]) {
        const pot = createCashPot(10, draw, {minTraps: count, maxTraps: count, bombBlastChance});
        const {coins, bullPath, deathPosition} = pot;
        const cells = new Map(coins.map(c => [c.position, c]));
        assert.equal(cells.size, gate + 1);
        assert.equal(coins.length, gate + 1);
        assert.ok(coins.every(c => Number.isInteger(c.position) && c.position >= 0 &&
          c.position <= gate && c.value > 0 && typeof c.trap === 'boolean'));
        assert.equal(coins.filter(c => c.trap).length, count);
        assert.equal(cells.get(gate).trap, false);
        assert.equal(bullPath[0], gate);
        for (let i = 1; i < bullPath.length; i++) {
          const a = bullPath[i - 1], b = bullPath[i];
          assert.equal(cells.get(a).trap, false);
          assert.equal(Math.abs(a % COLUMNS - b % COLUMNS) +
            Math.abs(Math.floor(a / COLUMNS) - Math.floor(b / COLUMNS)), 1);
        }
        if (count && bombBlastChance) {
          assert.equal(deathPosition, bullPath.at(-1));
          assert.equal(cells.get(deathPosition).trap, true);
          assert.equal(cashPotWin(pot), 0);
        } else {
          assert.equal(deathPosition, null);
          assert.equal(bullPath.at(-1), gate);
          assert.ok(coins.every(c => c.trap !== bullPath.includes(c.position)));
          assert.equal(cashPotWin(pot), 2000);
        }
      }
    }
  });
}

test('blast cooldown is per session and expires after the configured safe rounds', () => {
  const session = {};
  const blast = s => nextCashPot(s, 10, () => 0).deathPosition !== null;
  assert.ok(blast(session));
  assert.ok(blast({}));
  for (let i = 0; i < potConfig.blastCooldownRounds; i++) assert.equal(blast(session), false);
  assert.ok(blast(session));
  for (const blastCooldownRounds of [-1, 1.5]) {
    assert.throws(() => createCashPot(10, Math.random, {blastCooldownRounds}), RangeError);
  }
});

test('invalid trap settings are rejected', () => {
  for (const settings of [{minTraps: -1}, {maxTraps: gate + 1}, {minTraps: 6, maxTraps: 4},
    {minTraps: 0.1}, {bombBlastChance: -1}, {bombBlastChance: 1.1}, {trigger: gate}]) {
    assert.throws(() => createCashPot(10, Math.random, settings), RangeError);
  }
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

const {baseScenarios, evaluateWays, payouts} = require('./base-game');

test('serializes the eight reference ways in server order', () => {
  const result = evaluateWays([...'nnjnm;jqnnq;jjnpo;pjaqp'.replaceAll(';', '')], 10);
  assert.equal(result.win_amount, 440);
  assert.equal(result.payline_win_amount, 440);
  assert.equal(result.payline_wins.format, 'betline_number;win;blink;num_repeats;betline;matrix_positions');
  assert.equal(result.payline_wins.details, '1:100:11110:4:nnnn:0,1,7,3;2:100:11110:4:nnnn:0,1,7,8;3:100:11110:4:nnnn:0,1,12,3;4:100:11110:4:nnnn:0,1,12,8;5:10:11100:3:jjj:5,11,2;6:10:11100:3:jjj:5,16,2;7:10:11100:3:jjj:10,11,2;8:10:11100:3:jjj:10,16,2');
});

test('full grid pays all 1024 distinct ways once', () => {
  const result = evaluateWays(Array(ROWS * COLUMNS).fill('l'), 10);
  const paths = result.payline_wins.details.split(';').map(line => line.split(':')[5]);
  assert.equal(paths.length, 1024);
  assert.equal(new Set(paths).size, 1024);
  assert.equal(result.win_amount, 1024 * 250);
});

test('awards only longest runs, keeping each path separate', () => {
  const cells = [...'lllmjllmakkmjjqoqnpm'];
  // l has 2 × 2 × 1 ways, m starts on reel three and cannot pay.
  assert.equal(evaluateWays(cells, 10).win_amount, 4 * 8 * 10);
  assert.equal(evaluateWays([...'ljllmljllmljllmljllm'], 10).win_amount, 0);
});

for (const mode of baseScenarios) {
  test(mode + ' settles every reported way and credits each round once', () => {
    for (const coin of [10, 20, 50, 100]) {
      const s = createSession('qa', mode);
      for (let i = 0; i < 40; i++) {
        s.balance = 100000;
        const {current_round: r, player, next_round} = play(s, {coin_value: coin, num_coins: 100});
        const rows = r.matrix.split(';');
        assert.equal(rows.length, ROWS);
        rows.forEach(row => assert.match(row, /^[ajkqlmnopv]{5}$/));
        const premiumCount = (r.matrix.match(/[lmnop]/g) || []).length;
        const ratio = r.payline_win_amount / (coin * 100);
        const minimum = ratio >= 60 ? 0 : ratio >= 40 ? 1 : ratio >= 20 ? 3 : 4;
        assert.ok(premiumCount >= minimum && premiumCount <= 7, r.matrix);
        const pot = r.extra.bison;
        assert.equal(rows.join('').split('v').length - 1, pot ? 1 : 0);
        assert.deepEqual(next_round, []);
        const lines = r.payline_wins.details.split(';').filter(Boolean);
        let total = 0;
        const paths = new Set();
        for (const [index, detail] of lines.entries()) {
          const [number, amount, blink, length, betline, indices] = detail.split(':');
          const positions = indices.split(',').map(Number);
          const id = betline[0];
          assert.equal(Number(number), index + 1);
          assert.equal(positions.length, Number(length));
          assert.equal(blink, '1'.repeat(positions.length).padEnd(COLUMNS, '0'));
          assert.equal(betline, id.repeat(positions.length));
          assert.ok(!paths.has(indices));
          paths.add(indices);
          positions.forEach((position, column) => {
            assert.equal(position % COLUMNS, column);
            assert.equal(rows[Math.floor(position / COLUMNS)][column], id);
          });
          assert.ok(!rows.some(row => row[positions.length] === id));
          assert.equal(Number(amount), coin * payouts[id][positions.length - 3]);
          total += Number(amount);
        }
        let count = 0;
        for (const id of Object.keys(payouts)) {
          const counts = Array.from({length: COLUMNS}, (_, column) => rows.filter(row => row[column] === id).length);
          const gap = counts.indexOf(0);
          const run = counts.slice(0, gap === -1 ? COLUMNS : gap);
          if (run.length >= 3) count += run.reduce((a, b) => a * b, 1);
        }
        assert.equal(paths.size, count);
        assert.equal(total, r.payline_win_amount);
        assert.equal(r.win_amount, total + (pot ? cashPotWin(pot) : 0));
        assert.equal(player.balance, 100000 - coin * 100 + r.win_amount);
        const ratios = {'no-win': 0, 'stake-win': 1, 'cash-pot-win': 2, 'cash-pot-mine': 0};
        if (mode === 'normal-win') assert.ok(ratio > 1 && ratio < 10);
        if (mode === 'center-win') assert.ok(ratio >= 10 && ratio < 20);
        if (mode === 'big-win') assert.ok(ratio >= 20 && ratio < 40);
        if (mode === 'super-big-win') assert.ok(ratio >= 40 && ratio < 60);
        if (mode === 'mega-win') assert.ok(ratio >= 60);
        if (mode in ratios) assert.equal(r.win_amount, Math.round(ratios[mode] * 100) * coin);
        if (mode === 'multi-win') {
          const winners = lines.map(line => line.split(':')[4][0]);
          const multipleWays = winners.filter((id, index) => winners.indexOf(id) < index);
          assert.ok(multipleWays.some(id => 'lmnop'.includes(id)));
          assert.ok(multipleWays.some(id => 'akqj'.includes(id)));
        }
        if (mode === 'base-only') assert.equal(pot, undefined);
        if (mode.startsWith('cash-pot')) assert.equal(pot.mode, 'cashPot');
        const reels = {'three-reels': 3, 'four-reels': 4, 'five-reels': 5}[mode];
        if (reels) assert.equal(Number(lines[0].split(':')[3]), reels);
      }
    }
  });
}

for (const mode of ['normal', 'random', 'base-only']) {
  test(mode + ' covers every win range in each shuffled cycle', () => {
    const session = createSession('tiers', mode);
    for (let cycle = 0; cycle < 2; cycle++) {
      const wins = [];
      for (let i = 0; i < 40; i++) {
        const {current_round} = spin(session);
        wins.push(current_round.payline_win_amount / 1000);
      }
      assert.ok(wins.includes(0) && wins.includes(1));
      assert.ok(wins.some(x => x > 0 && x < 1));
      assert.ok(wins.some(x => x > 1 && x < 10));
      for (const min of [10, 20, 40, 60]) {
        const max = min === 10 ? 20 : min === 60 ? Infinity : min + 20;
        assert.ok(wins.some(x => x >= min && x < max), 'missing ' + min + 'x tier');
      }
    }
  });
}

test('tier scenarios vary their winning symbol on consecutive spins', () => {
  for (const mode of ['normal-win', 'center-win', 'big-win', 'super-big-win', 'mega-win']) {
    const session = createSession('variety', mode);
    let last;
    for (let i = 0; i < 12; i++) {
      const lines = spin(session).current_round.payline_wins.details.split(';');
      const symbol = lines[lines.length - 1].split(':')[4][0];
      assert.notEqual(symbol, last, mode);
      last = symbol;
    }
  }
});
