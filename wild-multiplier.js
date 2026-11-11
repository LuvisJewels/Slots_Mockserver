'use strict';

const MATRIX = 'mqtaq;kjxkq;amtmj;mjtkq';
const MULTIPLIER = 5;
const PARROT_FOUR = 10; // Sea Riches paytable factor per four-Parrot way.
const COLUMNS = 5;

function playWildMultiplier(session, round) {
  const cells = [...MATRIX.replaceAll(';', '')];
  const winningReels = Array.from({length: 4}, (_, reel) =>
    cells.flatMap((symbol, position) =>
      position % COLUMNS === reel && (symbol === 'm' || symbol === 'x') ? [position] : []));
  const winningWays = winningReels.reduce((ways, reelPositions) =>
    ways.flatMap(way => reelPositions.map(position => [...way, position])), [[]]);
  const winPerWay = PARROT_FOUR * session.coin * MULTIPLIER;
  const win = winningWays.length * winPerWay;
  const wildPosition = cells.indexOf('x');

  round.matrix = MATRIX;
  round.parent_type = '';
  round.screen_wins = {};
  // The base reels add a hidden row above the visible matrix.
  round.extra.spw_positions = [[wildPosition + COLUMNS], [MULTIPLIER]];
  round.win_amount = round.payline_win_amount = win;
  round.payline_wins.details = winningWays.map((positions, index) => {
    const symbols = positions.map(position => cells[position]).join('');
    return [index + 1, winPerWay, '11110', positions.length, symbols, positions.join(',')].join(':');
  }).join(';');
  session.balance += win;
  return [];
}

module.exports = {playWildMultiplier};
