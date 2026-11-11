'use strict';
const fixtures = require('../fixtures.json');
const {evaluate, noWinMatrix} = require('../payouts');
const {copy, baseRound, readStake} = require('./shared');

function spinFreeSpins(s, input) {
  const state = s.fs ??= {spin: 0, level: 0, totalSpins: 10, left: 0, totalWin: 0, coin: 1000};
  if (state.complete) {
    const {stake} = readStake(s, input);
    const d = baseRound();
    d.current_round.matrix = noWinMatrix();
    s.balance = Math.round((s.balance - stake) * 100) / 100;
    return d;
  }
  // HAR reuses round_code across the whole feature, so it is NOT an idempotency key.
  const coin = state.spin ? state.coin : Number(input.coin_value || 1000);
  if (!Number.isFinite(coin) || coin <= 0) throw new Error('Invalid coin_value');
  let d;
  if (state.spin === 0) {
    d = copy(fixtures.trigger);
    // Zero-based reels 2,3,4: one scatter on each of the last three reels.
    d.current_round.matrix = 'kasno;amnso;jmnqs;notam';
    delete d.current_round.buy_bonus_spin; delete d.current_round.buy_bonus_cost;
    delete d.current_round.buy_bonus_sub_game_id;
    delete d.current_round.bonus_games_won[0]._defer_award_persist;
    s.balance = Math.round((s.balance - coin * Number(input.num_coins || 10)) * 100) / 100;
    state.coin = coin; state.left = 10;
  } else {
    const n = state.spin;
    const upgrade = n >= 2 && n <= 6 ? n - 1 : 0;
    d = copy(upgrade ? fixtures['upgrade' + upgrade] : fixtures.blank);
    let r = d.current_round;
    r.extra.current_fs_level = state.level;
    r.extra.current_fs_multiplier = Math.max(1, state.level);
    r.bonus_games_won = [];
    delete r.extra.upgrade_position;
    r.lock_and_respin = {lars_active: false, lars_count: 0, lars_matrices: []};
    r.win_amount = r.payline_win_amount = 0; r.payline_wins.details = '';
    r.matrix = noWinMatrix();
    if (n === 1) {
      // Live Q-symbol LARS example with Q replaced by high-paying L.
      // Landing already holds every winning lock; respin changes only unlocked cells 16 and 17.
      r.matrix = 'lllll;lllll;lllll;lmall';
    }
    // After all five upgrades are collected: live M-symbol LARS. Pre-multiplier 15.7x bet
    // stays under the 20x big-win line, so the client shows the blue TOTAL WIN banner and
    // counts the active 5x multiplier onto that total.
    if (n === 7) r.matrix = 'mmmmm;jmmml;manko;lnoak';
    if (upgrade) {
      const award = [0,2,3,3,4,5][upgrade];
      r.extra.upgrade_position = [0,12,3,5,3,11][upgrade];
      r.bonus_games_won = [{type:'freespins', num_spins:award, spins_left:award,
        win_amount:0, parent_type:'normal', fs_level:upgrade, fs_multiplier:Math.max(1,upgrade)}];
      state.level = upgrade; state.totalSpins += award; state.left += award;
    }
    const payout = evaluate(r.matrix, coin, r.extra.current_fs_multiplier);
    r.payline_wins.details = payout.details;
    r.win_amount = r.payline_win_amount = payout.total;
    if (n === 1) {
      const locked = [...new Set(payout.wins.flatMap(w => w.positions))].sort((a, b) => a - b).map(String);
      r.lock_and_respin = {lars_active: true, lars_count: 1, lars_matrices: {
        '0': {matrix: 'lllll;lllll;lllll;lotll', locked_positions: locked},
        '1': {matrix: r.matrix, locked_positions: copy(locked)}
      }};
    }
    if (n === 7) {
      const locked = ['0','1','2','3','4','6','7','8','10'];
      r.lock_and_respin = {lars_active: true, lars_count: 1, lars_matrices: {
        '0': {matrix: 'mmmmm;ommmn;mqjkj;jqtol', locked_positions: copy(locked)},
        '1': {matrix: r.matrix, locked_positions: copy(locked)}
      }};
    }
    state.left--;
    state.totalWin += r.win_amount;
    r.total_fs_win_amount = state.totalWin;
    d.next_round = state.left > 0 ? {type:'freespins', num_spins:state.totalSpins,
      spins_left:state.left, multiplier:Math.max(1,state.level), parent_type:'normal',
      coin_value:String(coin.toFixed(2)), total_fs_win_amount:state.totalWin} : [];
    if (!state.left) {
      r.freespin_state = 1;
      s.balance += state.totalWin;
      state.complete = true;
    }
  }
  state.spin = state.complete ? 0 : state.spin + 1;
  return d;
}

module.exports = spinFreeSpins;
