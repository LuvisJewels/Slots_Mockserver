'use strict';
const {baseRound, copy, readStake} = require('./shared');
const {evaluate, noWinMatrix} = require('../payouts');

const configurations = {
  'symbol-upgrade': {
    feature: 'F3', subGameId: 22, trigger: 'qqktq;ljknq;omsom;taqaa',
    original: 'aqtja;aktja;kqkja;aqtja', landing: 'aqtja;amtja;mqmja;aqtja',
    final: 'aqtja;amtja;mqmja;aqtjt',
    details: {upgraded_symbols: {low: 'k', high: 'm'}, replaced_positions: ['6', '10', '12']}
  },
  'random-wilds': {
    feature: 'F4', subGameId: 23, trigger: 'jqnkj;jmoot;aqmnl;njjjt',
    original: 'ctsjt;cksjq;acqjt;qcaja', landing: 'ctsww;cwswq;wcwww;qcawa',
    final: 'ctsww;cwswq;wcwww;qcawt',
    corPositions: [0, 5, 11, 16],
    details: {wild_count: 9, rdm_wild_positions: ['3', '4', '6', '8', '10', '12', '13', '14', '18']}
  }
};

module.exports = function createSymbolFeature(name) {
  const config = configurations[name];
  if (!config) throw new Error('Unknown symbol feature: ' + name);
  return function symbolFeature(session, input) {
    const d = baseRound();
    const r = d.current_round;
    const state = session.symbolFeature;
    if (!state) {
      const {coin, stake} = readStake(session, input);
      r.matrix = config.trigger;
      r.extra.cor_positions = [[], []];
      r.subscript_positions = ['14'];
      r.triggered_feature = config.feature;
      const details = {feature: config.feature, bf_count: 1, spin_type: 'respin', parent_type: 'normal'};
      const award = {type: 'basefeature', num_spins: 1, spins_left: 1, win_amount: 0,
        multiplier: 1, parent_type: 'normal', details};
      r.bonus_games_won = [copy(award)];
      d.next_round = {...copy(award), _defer_award_persist: {subGameId: config.subGameId,
        numSpins: 1, multiplier: 1, spinType: 3, details: copy(details)}};
      session.balance -= stake;
      session.symbolFeature = {coin, complete: false};
    } else if (!state.complete) {
      r.spin_type = 'respin';
      r.matrix = config.final;
      const payout = evaluate(r.matrix, state.coin);
      // Only winning payline cells lock, including upgraded symbols/wilds when they contribute.
      const locked = [...new Set(payout.wins.flatMap(win => win.positions))]
        .sort((a, b) => a - b).map(String);
      r.lock_and_respin = {lars_active: true, lars_count: 1, lars_matrices: {
        '0': {matrix: config.landing, locked_positions: locked},
        '1': {matrix: r.matrix, locked_positions: copy(locked)}
      }};
      r.base_features_info = {triggered_feature: config.feature,
        feature_details: {...copy(config.details), original_matrix: config.original}};
      if (config.corPositions) {
        // Four COR and two Scatters are non-triggering filler; only the Wild line pays.
        r.extra.cor_positions = [config.corPositions.map(position => position + 5),
          config.corPositions.map(() => state.coin)];
      }
      r.payline_wins.details = payout.details;
      r.win_amount = r.payline_win_amount = r.total_fs_win_amount = payout.total;
      session.balance += payout.total;
      state.complete = true;
    } else {
      const {stake} = readStake(session, input);
      r.matrix = noWinMatrix();
      session.balance -= stake;
    }
    return d;
  };
};
