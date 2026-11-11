'use strict';
const {baseRound, formatMatrix, readStake} = require('./shared');

const HNS_TRIGGER_POSITIONS = [6, 8, 10, 12, 14, 15];
const HNS_RESPINS = 3;
const GRAND_MULTIPLIER = 1000;

function spinHns(s, input, game) {
  const rows = Number(game.num_rows);
  const columns = Number(game.num_columns);
  const cellCount = rows * columns;
  // The client's four visible rows begin after a hidden top row.
  const toCellId = position => position + columns;
  const hnsMatrix = coins => formatMatrix(Array.from({length: cellCount + columns},
    (_, cellId) => coins.has(cellId - columns) ? 'c' : 'b'), columns);

  const d = baseRound();
  const r = d.current_round;
  const entering = !s.hns;
  const oldMatrix = entering ? null : hnsMatrix(s.hns.coins);
  let collect;
  if (entering) {
    const {stake: bet} = readStake(s, input);
    s.balance -= bet;
    s.hns = {bet, spin: 0, left: HNS_RESPINS,
      coins: new Map(HNS_TRIGGER_POSITIONS.map(position => [position, bet]))};

    const baseCells = [...r.matrix.replace(/;/g, '')];
    HNS_TRIGGER_POSITIONS.forEach(position => { baseCells[position] = 'c'; });
    r.matrix = formatMatrix(baseCells, columns);
    r.spin_type = 'normal';
  } else {
    const {bet, coins} = s.hns;
    let landings = [];
    switch (++s.hns.spin) {
      case 1: {
        const position = 2;
        const value = [...coins.values()].reduce((sum, amount) => sum + amount, 0);
        collect = {collect_position: toCellId(position), collect_value: value};
        landings = [[position, value]];
        break;
      }
      case 2:
        landings = [[0, 2 * bet], [columns - 1, 3 * bet]];
        break;
      case 3:
        landings = [[cellCount - 1, GRAND_MULTIPLIER * bet]];
        break;
    }
    for (const [position, value] of landings) {
      if (coins.has(position)) throw new Error('Scripted HNS landing overlaps a locked cell');
      coins.set(position, value);
    }
    s.hns.left = landings.length ? HNS_RESPINS : s.hns.left - 1;
    r.matrix = hnsMatrix(coins);
    r.spin_type = 'respin';
  }

  const {coins} = s.hns;
  const positions = [...coins.keys()].map(toCellId);
  const values = [...coins.values()];
  const hns = {
    type: 'holdnspin', parent_type: 'normal',
    num_spins: HNS_RESPINS, spins_left: s.hns.left, hns_fs_count: s.hns.left,
    curren_rows: rows, new_rows: rows, hns_matrix: hnsMatrix(coins),
    cor_info: [positions, values], win_amount: 0
  };
  r.bonus_games_won = [{...hns, ...collect}];
  if (entering) {
    r.extra.cor_positions = hns.cor_info;
    r.extra.symbol_index = positions;
  } else {
    r.bonus_games_won[0].hns_matrix_old = oldMatrix;
  }
  d.next_round = s.hns.left > 0 ? hns : [];
  if (!s.hns.left) {
    const totalWin = values.reduce((sum, value) => sum + value, 0);
    r.win_amount = totalWin;
    r.bonus_games_won[0].win_amount = totalWin;
    s.balance += totalWin;
    s.hns = null;
  }
  r.total_fs_win_amount = r.win_amount;
  return d;
}

module.exports = spinHns;
