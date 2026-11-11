'use strict';
const fixtures = require('../fixtures.json');

const copy = value => JSON.parse(JSON.stringify(value));

function baseRound() {
  const d = copy(fixtures.blank);
  d.current_round.spin_type = 'normal';
  d.current_round.extra = {cor_positions: [], spw_positions: []};
  delete d.current_round.total_fs_win_amount;
  d.next_round = [];
  return d;
}

function formatMatrix(cells, columns) {
  const rows = [];
  for (let i = 0; i < cells.length; i += columns) {
    rows.push(cells.slice(i, i + columns).join(''));
  }
  return rows.join(';');
}

function readStake(session, input) {
  const coin = Number(input.coin_value || 1000);
  const stake = coin * Number(input.num_coins || 10);
  if (!Number.isFinite(stake) || coin <= 0 || stake <= 0 || stake > session.balance) {
    throw new Error('Invalid stake or insufficient mock balance');
  }
  return {coin, stake};
}

module.exports = {copy, baseRound, formatMatrix, readStake};
