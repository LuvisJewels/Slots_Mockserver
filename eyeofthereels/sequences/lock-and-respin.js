'use strict';
const {evaluate, noWinMatrix} = require('../payouts');
const {baseRound, formatMatrix, readStake} = require('./shared');

function createLockAndRespinSequence() {
  const {landMatrix, lockedPositions, lockedSymbol} = require('../lock-and-respin-intro.json');
  const columns = landMatrix[0].length;
  const cells = Array.from(landMatrix.flat());
  const positions = Array.from(lockedPositions);
  if (positions.length !== 5 || new Set(positions).size !== 5 ||
      cells.length !== 20 || columns !== 5 ||
      positions.some(position => cells[position] !== lockedSymbol) ||
      cells.filter(symbol => symbol === lockedSymbol).length !== positions.length) {
    throw new Error('Expected five Queen cells in the Lock & Respin intro matrix');
  }

  // Land the first three Queens from left to right, then complete the intro payline.
  const firstPositions = [10, 6, 12];
  if (!firstPositions.every(position => positions.includes(position))) {
    throw new Error('The requested Queen positions must be present in the intro matrix');
  }
  const landingCells = [...cells];
  const filler = cells.find(symbol => symbol !== lockedSymbol && symbol !== 'w');
  for (const position of positions.filter(position => !firstPositions.includes(position))) landingCells[position] = filler;

  const landingMatrix = formatMatrix(landingCells, columns);
  const finalMatrix = formatMatrix(cells, columns);
  return function lockAndRespin(session, input) {
    const {coin, stake} = readStake(session, input);
    const d = baseRound();
    const r = d.current_round;
    if (session.lockAndRespinComplete) {
      r.matrix = noWinMatrix();
      session.balance = Math.round((session.balance - stake) * 100) / 100;
      return d;
    }
    const payout = evaluate(finalMatrix, coin);
    r.matrix = finalMatrix;
    r.lock_and_respin = {
      lars_active: true,
      lars_count: 2,
      lars_matrices: {
        '0': {matrix: landingMatrix, locked_positions: firstPositions.map(String)},
        '1': {matrix: finalMatrix, locked_positions: positions.map(String)},
        '2': {matrix: finalMatrix, locked_positions: positions.map(String)}
      }
    };
    r.win_amount = r.payline_win_amount = payout.total;
    r.payline_wins.details = payout.details;
    // The client replays both respins locally from this paid round.
    session.balance = Math.round((session.balance - stake + payout.total) * 100) / 100;
    session.lockAndRespinComplete = true;
    return d;
  };
}

module.exports = createLockAndRespinSequence;
