'use strict';

const COLUMNS = 5;
const ROWS = 4;
const RESPINS = 3;
const BONUS_GAME_ID = 126004;
const SUB_GAME_ID = 34;
const TRIGGER_POSITIONS = [6, 8, 10, 12, 14, 15];
const BASE_FILL = 'aqtaj;kjtkq;aqtaj;kjtkq';
const LANDINGS = [
  [[0, 2], [2, 3], [4, 4]],
  [[19, 1000]]
];

function matrixWithCoins(fill, positions) {
  const cells = [...fill.replaceAll(';', '')];
  for (const position of positions) cells[position] = 'c';
  return Array.from({length: ROWS}, (_, row) =>
    cells.slice(row * COLUMNS, (row + 1) * COLUMNS).join('')).join(';');
}

function describeHns(state) {
  const emptyRow = 'b'.repeat(COLUMNS);
  const visibleMatrix = matrixWithCoins(emptyRow.repeat(ROWS), state.coins.keys());
  // Wire matrices contain a hidden top row followed by the four visible rows.
  const cellIds = [...state.coins.keys()].map(position => position + COLUMNS);
  return {
    type: 'holdnspin', parent_type: 'normal',
    bonus_game_id: state.spin === 0 ? BONUS_GAME_ID : state.respinGameId, sub_game_id: SUB_GAME_ID,
    coin_value: state.spin === 0 ? state.coin : state.coin.toFixed(2),
    ...(state.spin === 0 ? {num_spins: RESPINS, spins_left: state.left} : {}),
    hns_fs_count: state.left, curren_rows: ROWS, new_rows: ROWS,
    hns_matrix: [emptyRow, visibleMatrix].join(';'),
    cor_info: [cellIds, [...state.coins.values()]],
    original_matrix: state.originalMatrix, original_cor: state.originalCor
  };
}

function triggerHns(session, round) {
  const bet = session.coin * session.coins;
  round.matrix = matrixWithCoins(BASE_FILL, TRIGGER_POSITIONS);
  round.parent_type = '';
  round.screen_wins = {};
  session.hns = {
    bet, coin: session.coin, spin: 0, left: RESPINS, respinGameId: round.round_id + 1,
    coins: new Map(TRIGGER_POSITIONS.map(position => [position, bet])),
    originalMatrix: round.matrix,
    originalCor: [TRIGGER_POSITIONS.map(position => position + COLUMNS), TRIGGER_POSITIONS.map(() => bet)]
  };
  const hns = describeHns(session.hns);
  round.extra = {cor_positions: hns.cor_info};

  const mainMatrix = round.matrix.split(';').map(row => [...row]);
  round.bonus_games_won.push({
    ...hns,
    _defer_award_persist: {
      subGameId: SUB_GAME_ID, numSpins: RESPINS, multiplier: 1, spinType: 3,
      details: {
        spin_type: 'respin', id: round.round_id, parent_type: 'normal',
        fs_game_id: SUB_GAME_ID, hns_game_id: SUB_GAME_ID, fs_multiplier: 1, active_rows: ROWS,
        cor_positions: hns.cor_info, main_matrix: mainMatrix, hns_matrix: mainMatrix.flat(),
        original_matrix: round.matrix, original_cor: hns.original_cor, coin_value: session.coin
      }
    }
  });
  return hns;
}

function playHns(session, round) {
  const state = session.hns;
  const previous = describeHns(state).hns_matrix;
  const landings = LANDINGS[state.spin] ?? [];
  for (const [position, multiplier] of landings) {
    state.coins.set(position, multiplier * state.bet);
  }
  state.spin++;
  state.left = landings.length ? RESPINS : state.left - 1;

  const win = state.left === 0 ? [...state.coins.values()].reduce((sum, value) => sum + value, 0) : 0;
  const hns = {...describeHns(state), hns_matrix_old: previous};
  // HNS uses its own state; omit base-game and generic respin metadata, as on the portal.
  for (const field of ['num_paylines', 'coin_value', 'num_coins', 'post_matrix_info', 'lock_and_respin']) {
    delete round[field];
  }
  round.spin_type = 'respin';
  round.parent_type = '';
  round.screen_wins = {};
  round.matrix = hns.hns_matrix.split(';').slice(1).join(';');
  round.extra = {cor_positions: state.originalCor};
  round.total_fs_win_amount = win;
  round.bonus_games_won.push(hns);
  if (state.left > 0) return hns;

  round.win_amount = win;
  round.respin_state = 1;
  session.balance += win;
  session.hns = null;
  return [];
}

module.exports = {triggerHns, playHns};
