'use strict';
const {baseRound, copy, readStake} = require('./shared');
const {evaluate, noWinMatrix, respinMatrix} = require('../payouts');

module.exports = function mysteryMultiplier(session, input) {
  const d = baseRound();
  const r = d.current_round;
  if (!session.mysteryMultiplier) {
    const {coin, stake} = readStake(session, input);
    r.matrix = 'onqjm;qnqja;qonka;aaooq';
    r.extra.cor_positions = [[], []];
    r.subscript_positions = ['17'];
    r.triggered_feature = 'F1';
    const details = {feature: 'F1', bf_count: 1, spin_type: 'respin', parent_type: 'normal'};
    const award = {type: 'basefeature', num_spins: 1, spins_left: 1,
      win_amount: 0, multiplier: 1, parent_type: 'normal', details};
    r.bonus_games_won = [copy(award)];
    d.next_round = {...copy(award), _defer_award_persist: {
      subGameId: 20, numSpins: 1, multiplier: 1, spinType: 3, details: copy(details)
    }};
    session.balance -= stake;
    session.mysteryMultiplier = {coin, complete: false};
  } else if (!session.mysteryMultiplier.complete) {
    const landing = 'aqtja;antna;nqnja;aqtja';
    r.matrix = 'aqtja;antna;nqnja;aqtjt';
    r.spin_type = 'respin';
    const payout = evaluate(r.matrix, session.mysteryMultiplier.coin, 5);
    const locked = [...new Set(payout.wins.flatMap(win => win.positions))]
      .sort((a, b) => a - b).map(String);
    r.matrix = respinMatrix(landing, locked);
    payout.details = evaluate(r.matrix, session.mysteryMultiplier.coin, 5).details;
    r.lock_and_respin = {lars_active: true, lars_count: 1, lars_matrices: {
      '0': {matrix: landing, locked_positions: locked},
      '1': {matrix: r.matrix, locked_positions: copy(locked)}
    }};
    r.base_features_info = {feature_details: {myst_multiplier: 5, original_matrix: landing},
      triggered_feature: 'F1'};
    r.payline_wins.details = payout.details;
    r.win_amount = r.payline_win_amount = r.total_fs_win_amount = payout.total;
    session.balance += payout.total;
    session.mysteryMultiplier.complete = true;
  } else {
    const {stake} = readStake(session, input);
    r.matrix = noWinMatrix(session.mysteryMultiplier.lastMatrix);
    session.balance -= stake;
  }
  session.mysteryMultiplier.lastMatrix = r.matrix;
  return d;
};
