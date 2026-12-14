'use strict';
const {evaluate, noWinMatrix} = require('../payouts');
const {baseRound, copy, readStake} = require('./shared');

const referenceCoin = 20;
const freeSpinTotal = 10480;
const pendingFreeSpin = {
  type: 'freespins', num_spins: 22, spins_left: 1, multiplier: 4,
  parent_type: 'normal', coin_value: referenceCoin.toFixed(2),
  total_fs_win_amount: 10320, fs_level: 4, fs_multiplier: 4
};

function lars(frames) {
  return {
    lars_active: true,
    lars_count: frames.length - 1,
    lars_matrices: Object.fromEntries(frames.map(([matrix, positions], index) =>
      [index, {matrix, locked_positions: positions.split(',')}]))
  };
}

const freeSpin = lars([
  ['kajjn;knnjk;kttkk;mkkok', '10,16,17'],
  ['ooalk;tqkkt;klnmt;jkkto', '10,16,17']
]);
const trigger = lars([
  ['lskjj;kjajm;katkj;aatal', '7,11,15'],
  ['matko;ojaam;maoan;akoan', '7,11,13,15'],
  ['qqqln;qoakk;aaoak;atoto', '0,1,2,5,7,10,11,13,15'],
  ['qqqmq;qkaoq;aaoam;aoata', '0,1,2,5,7,10,11,13,15,17,19'],
  ['qqqqj;qoaqm;aajaj;ataaa', '0,1,2,3,5,7,10,11,13,15,17,19'],
  ['qqqqa;qqaqq;aaqaq;amaja', '0,1,2,3,5,6,7,8,9,10,11,12,13,15,17,19'],
  ['qqqql;qqaqq;aaqat;atama', '0,1,2,3,5,6,7,8,9,10,11,12,13,15,17,19']
]);
const upgrade = lars([
  ['nqnnt;wnloo;knlta;kwmal', '0,2,5,6'],
  ['nonqq;wnnnq;ntllq;lnakm', '0,2,5,6,7,8,10'],
  ['nanot;wnnnt;nlooo;okwaw', '0,2,5,6,7,8,10,11,17'],
  ['nnnka;wnnnt;nlqnn;oawln', '0,1,2,5,6,7,8,10,11,13,14,17'],
  ['nnntq;wnnnn;nlnnn;nownq', '0,1,2,5,6,7,8,9,10,11,12,13,14,17,18'],
  ['nnnoa;wnnnn;nlnnn;kqwnt', '0,1,2,5,6,7,8,9,10,11,12,13,14,17,18']
]);
const upgradeDetails = {
  upgraded_symbols: {high: 'n', low: 'j'},
  replaced_positions: ['0', '2', '6'],
  original_matrix: 'jqjnt;wjloo;knlta;kwmal'
};

function applyLars(round, sequence, coin, multiplier = 1) {
  round.lock_and_respin = copy(sequence);
  round.matrix = sequence.lars_matrices[sequence.lars_count].matrix;
  const payout = evaluate(round.matrix, coin, multiplier);
  round.payline_wins.details = payout.details;
  round.win_amount = round.payline_win_amount = payout.total;
}

function spinStuckIssue(session, input) {
  const response = baseRound();
  const round = response.current_round;
  const bet = {...input, coin_value: input.coin_value || referenceCoin};
  const step = session.index;
  let balanceDelta;

  if (step === 0) {
    round.spin_type = 'freespin';
    round.extra.current_fs_level = 4;
    round.extra.current_fs_multiplier = 4;
    applyLars(round, freeSpin, referenceCoin, pendingFreeSpin.multiplier);
    round.freespin_state = 1;
    // The capture starts at completion. Include the winnings from the earlier free spins.
    round.total_fs_win_amount = freeSpinTotal;
    balanceDelta = round.total_fs_win_amount;
  } else if (step === 1 || step === 2) {
    const {coin, stake} = readStake(session, bet);
    round.extra.cor_positions = [[], []];
    if (step === 1) {
      round.matrix = 'okktn;qkotq;qsask;ajamk';
      round.subscript_positions = ['4'];
      round.triggered_feature = '';
    } else {
      applyLars(round, trigger, coin);
      round.subscript_positions = ['9'];
      round.triggered_feature = 'F3';
      const details = {feature: 'F3', bf_count: 1, spin_type: 'respin', parent_type: 'normal'};
      const award = {type: 'basefeature', num_spins: 1, spins_left: 1, win_amount: 0,
        multiplier: 1, parent_type: 'normal', details};
      round.bonus_games_won = [copy(award)];
      response.next_round = {...award, _defer_award_persist: {subGameId: 22,
        numSpins: 1, multiplier: 1, spinType: 3, details: copy(details)}};
      session.stuckIssueFeatureCoin = coin;
    }
    balanceDelta = round.win_amount - stake;
  } else if (step === 3) {
    round.spin_type = 'respin';
    applyLars(round, upgrade, session.stuckIssueFeatureCoin);
    round.base_features_info = {triggered_feature: 'F3', feature_details: copy(upgradeDetails)};
    round.total_fs_win_amount = round.win_amount;
    balanceDelta = round.win_amount;
  } else {
    const {stake} = readStake(session, bet);
    round.matrix = noWinMatrix(session.last?.current_round.matrix);
    balanceDelta = -stake;
  }

  session.balance = Math.round((session.balance + balanceDelta) * 100) / 100;
  return response;
}

module.exports = {spinStuckIssue, pendingFreeSpin};
