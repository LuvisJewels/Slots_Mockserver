'use strict';

const FREE_SPINS = 8;
const BASE_WAYS = '1024';
const FREE_SPIN_WAYS = '3125';
const FREE_SPIN_ROWS = 5;
const POOLS = ['ak', 'qj', 't', 'ak', 'qj'];
const DEAD_SPIN_POOLS = ['ak', 'qj', 'tn', 'ak', 'qj'];
// Four base rows with Scatters on the middle three reels of row 2.
const SCATTER_MATRIX = 'aqtaj;ksssq;aqtaj;kjtkq';
// Zero-based rows per reel. Keep the reference pattern and place three Pirates on each row.
const PIRATE_WIN_ROWS = [[2, 4], [0, 1, 3, 4], [0, 1, 3], [1, 2, 3, 4], [0, 2]];
// Sea Riches PaytableViewUIConfig factors per way.
const PIRATE_FIVE = 25;
const PIRATE_THREE = 8;
const PARROT_FOUR = 10;

function deadFreeSpinMatrix(spin, pools = POOLS, rowCount = FREE_SPIN_ROWS) {
  return Array.from({length: rowCount}, (_, row) => pools.map((pool, reel) => {
    // Cycle through the three bits of the spin index on each reel.
    const bit = (spin >> ((row + reel) % 3)) & 1;
    return pool[(row + bit) % pool.length];
  }).join('')).join(';');
}

function makeWin(coin, symbol, factor, rowsByReel, rowCount = FREE_SPIN_ROWS) {
  const positions = [];
  const matrix = deadFreeSpinMatrix(0, POOLS, rowCount).split(';').map((row, rowIndex) =>
    [...row].map((filler, reel) => {
      if (!rowsByReel[reel]?.includes(rowIndex)) return filler;
      positions.push(rowIndex * POOLS.length + reel);
      return symbol;
    }).join('')).join(';');
  const ways = rowsByReel.reduce((product, rows) => product * rows.length, 1);
  const win = factor * coin * ways;
  const reels = rowsByReel.length;
  const blink = '1'.repeat(reels).padEnd(POOLS.length, '0');
  const details = [1, win, blink, reels, symbol.repeat(reels), positions.join(',')].join(':');
  return {matrix, win, details};
}

function describeFreeSpins(state) {
  return {type: 'freespins', parent_type: 'normal', num_spins: FREE_SPINS,
    spins_left: state.left, multiplier: 1, total_fs_win_amount: state.totalWin};
}

function playFreeSpins(session, round) {
  const state = session.freeSpins;
  const spin = FREE_SPINS - state.left;
  round.spin_type = 'freespin';
  round.parent_type = 'normal';
  round.num_paylines = FREE_SPIN_WAYS;
  // The final stop still uses the five-row matrix, then the game restores the base grid.
  round.bonus_games_won.push({type: 'reel_exp', curren_rows: '5', new_rows: state.left === 1 ? '4' : '5'});
  let result;
  if (spin === 0) result = makeWin(session.coin, 'l', PIRATE_FIVE, PIRATE_WIN_ROWS);
  else if (spin === 1) result = makeWin(session.coin, 'l', PIRATE_THREE, [[2], [1], [0]]);
  else if (spin === 2) result = makeWin(session.coin, 'm', PARROT_FOUR, [[1], [2], [3], [0]]);

  if (result) {
    round.matrix = result.matrix;
    round.win_amount = round.payline_win_amount = result.win;
    round.payline_wins.details = result.details;
    state.totalWin += result.win;
  } else {
    round.matrix = deadFreeSpinMatrix(spin, DEAD_SPIN_POOLS);
  }
  round.total_fs_win_amount = state.totalWin;
  if (--state.left > 0) return describeFreeSpins(state);
  round.freespin_state = 1;
  session.balance += state.totalWin;
  session.freeSpins = null;
  return [];
}

function triggerFreeSpins(session, round) {
  session.freeSpins = {left: FREE_SPINS, totalWin: 0};
  round.matrix = SCATTER_MATRIX;
  const next = describeFreeSpins(session.freeSpins);
  round.bonus_games_won.push({...next, win_amount: 0});
  return next;
}

module.exports = {BASE_WAYS, FREE_SPIN_WAYS, POOLS, makeWin, triggerFreeSpins, playFreeSpins};
