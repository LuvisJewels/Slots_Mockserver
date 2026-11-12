'use strict';
const {baseRound, copy, readStake} = require('./shared');
const {evaluate, noWinMatrix, respinMatrix} = require('../payouts');

const configurations = {
  'expanding-wilds': {
    feature: 'F2', subGameId: 21, trigger: 'kamak;knqoo;jnnnn;jomnn', subscript: '11',
    original: 'oaoko;qlomn;ojoto;mqnlo', landing: 'owowo;qwown;owowo;mwnwo',
    final: 'owowo;jwown;owowo;mwnwo',
    inactiveLarsPositions: ['8', '18'],
    details: {exp_wild_positions: ['1,6,11,16', '3,8,13,18']}
  },
  'symbol-upgrade': {
    feature: 'F3', subGameId: 22, trigger: 'qqktq;ljknq;omsom;taqaa',
    original: 'aqtja;aktka;kqkjk;aqtja', landing: 'aqtja;amtma;mqmjm;aqtja',
    final: 'aqtja;amtma;mqmjm;aqtjt',
    details: {upgraded_symbols: {low: 'k', high: 'm'}, replaced_positions: ['6', '8', '10', '12', '14']}
  },
  'random-wilds': {
    feature: 'F4', subGameId: 23, trigger: 'jqnkj;jmoot;aqmnl;njjjt',
    original: 'atljt;qknjq;ajqjt;qjaja', landing: 'atlww;qwnwq;wjwww;qjawa',
    final: 'atlww;qwnwq;wjwww;qjawk',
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
      r.subscript_positions = [config.subscript || '14'];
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
      if (name === 'random-wilds') {
        // This scripted feature awards only the original five-Wild payline.
        payout.wins = payout.wins.filter(win => win.line === 13);
        payout.details = payout.details.split(';').filter(detail => detail.startsWith('13:')).join(';');
        payout.total = payout.wins.reduce((total, win) => total + win.amount, 0);
      }
      // Only winning payline cells lock, including upgraded symbols/wilds when they contribute.
      const locked = [...new Set(payout.wins.flatMap(win => win.positions))]
        .sort((a, b) => a - b).map(String)
        .filter(position => !config.inactiveLarsPositions?.includes(position));
      r.matrix = respinMatrix(config.landing, locked, name === 'random-wilds' ? [13] : undefined, false);
      const refreshed = evaluate(r.matrix, state.coin);
      payout.details = name === 'random-wilds'
        ? refreshed.details.split(';').filter(detail => detail.startsWith('13:')).join(';')
        : refreshed.details;
      r.lock_and_respin = {lars_active: true, lars_count: 1, lars_matrices: {
        '0': {matrix: config.landing, locked_positions: locked},
        '1': {matrix: r.matrix, locked_positions: copy(locked)}
      }};
      r.base_features_info = {triggered_feature: config.feature,
        feature_details: {...copy(config.details), original_matrix: config.original}};
      r.payline_wins.details = payout.details;
      r.win_amount = r.payline_win_amount = r.total_fs_win_amount = payout.total;
      session.balance += payout.total;
      state.complete = true;
    } else {
      const {stake} = readStake(session, input);
      r.matrix = noWinMatrix(state.lastMatrix);
      session.balance -= stake;
    }
    session.symbolFeature.lastMatrix = r.matrix;
    return d;
  };
};
