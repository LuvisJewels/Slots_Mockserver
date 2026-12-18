'use strict';

const ROWS = 4;
const COLUMNS = 5;
const CELL_COUNT = ROWS * COLUMNS;
const LANDING_SYMBOLS = 'ajklmnopq';
const CASH_MULTIPLIERS = [0.25, 0.5, 0.75, 1, 1.5, 2];
const pick = (items, random) => items[Math.floor(random() * items.length)];

function createCashStampedeMatrix(random = Math.random, legacy = false) {
  const symbols = legacy ? LANDING_SYMBOLS + 't' : LANDING_SYMBOLS;
  return Array.from({length: ROWS}, () =>
    Array.from({length: COLUMNS}, () => pick(symbols, random)).join('')
  ).join(';');
}

function samplePositions(count, excluded, random) {
  const available = Array.from({length: CELL_COUNT}, (_, index) => index)
    .filter(index => !excluded.includes(index));
  return Array.from({length: count}, () => available.splice(Math.floor(random() * available.length), 1)[0]);
}

function createRoutes(step, random) {
  // Opening spins deliberately exercise every presentation and settlement branch.
  if (step === 1) return [{entry: 'left', path: [5, 6, 7, 8, 9]}];
  if (step === 2) return [{entry: 'left', path: [0, 1, 2, 3, 4]}, {entry: 'right', path: []}];
  if (step === 3) return [
    {entry: 'left', path: []},
    {entry: 'right', path: [19, 18, 17, 16, 15]},
    {entry: 'left', path: [5, 6, 7, 8, 9]}
  ];
  const count = 1 + Math.floor(random() * 3);
  return Array.from({length: count}, () => {
    const entry = random() < 0.5 ? 'left' : 'right';
    if (random() < 0.25) return {entry, path: []};
    const stride = entry === 'left' ? 1 : -1;
    let row = Math.floor(random() * ROWS);
    const path = [];
    for (let col = entry === 'left' ? 0 : COLUMNS - 1; col >= 0 && col < COLUMNS; col += stride) {
      path.push(row * COLUMNS + col);
      if (col > 0 && col < COLUMNS - 1 && random() < 0.45) {
        row = pick([row - 1, row + 1].filter(next => next >= 0 && next < ROWS), random);
        path.push(row * COLUMNS + col);
      }
    }
    return {entry, path};
  });
}

function timeRoute({entry, path}, index) {
  const exit = entry === 'left' ? 'right' : 'left';
  const track = index % 2 ? 'bottom' : 'top';
  const fromTrack = position => {
    const row = Math.floor(position / COLUMNS);
    return track === 'top' ? row : ROWS - 1 - row;
  };
  if (!path.length) return {entry, exit, track, entryAt: 0, cells: [], exitAt: 1180, finishAt: 1180, banked: 0};

  const entryAt = 170 + fromTrack(path[0]) * 115;
  let at = entryAt;
  const cells = path.map((position, index) => {
    const previous = path[index - 1];
    at += previous === undefined ? 125 : Math.abs(position - previous) === COLUMNS ? 155 : 180;
    return {position, at};
  });
  const exitAt = at + 120;
  const finishAt = exitAt + 170 + fromTrack(path[path.length - 1]) * 115;
  return {entry, exit, track, entryAt, cells, exitAt, finishAt, banked: 0};
}

function playCashStampede(matrix, stake, step, potBefore, random = Math.random) {
  const symbols = [...matrix.replaceAll(';', '')];
  const scriptedCash = step === 1 ? [5, 7, 9] : step === 2 ? [0, 4] : step === 3 ? [5, 6, 19, 15] : [];
  const scriptedMines = step === 1 ? [6] : step === 2 ? [2] : step === 3 ? [8, 17] : [];
  const cashPositions = [...scriptedCash, ...samplePositions(Math.max(0, 4 - scriptedCash.length),
    [...scriptedCash, ...scriptedMines], random)];
  const minePositions = [...scriptedMines, ...samplePositions(2 - scriptedMines.length,
    [...cashPositions, ...scriptedMines, ...(step === 1 ? [8] : step === 2 ? [1, 3] : [])], random)];
  const cash = cashPositions.map(position => ({position, symbol: symbols[position],
    value: Math.max(1, Math.round(stake * pick(CASH_MULTIPLIERS, random)))}));
  const mines = minePositions.map(position => ({position, symbol: symbols[position]}));
  const availableCash = new Map(cash.map(item => [item.position, item.value]));
  const liveMines = new Set(minePositions);
  let pot = potBefore;

  const bulls = createRoutes(step, random).map(timeRoute);
  const carried = bulls.map(() => 0);
  const events = bulls.flatMap((bull, index) => [
    ...bull.cells.map(cell => ({at: cell.at, index, cell})),
    {at: bull.exitAt, index}
  ]).sort((first, second) => first.at - second.at || first.index - second.index);

  // All animals leave together. Resolve shared objects by arrival time, with
  // a stable route order for ties, before crediting each animal at its exit.
  for (const {index, cell} of events) {
    const bull = bulls[index];
    if (bull.deathAt !== undefined) continue;
    if (!cell) {
      bull.banked = carried[index];
      pot += carried[index];
      bull.potAfter = pot;
      continue;
    }
    const {position} = cell;
    const value = availableCash.get(position);
    if (value !== undefined) {
      availableCash.delete(position);
      carried[index] += value;
      Object.assign(cell, {action: 'collect', value});
    } else if (liveMines.has(position)) {
      const blast = scriptedMines.includes(position) ? position === 2 || position === 17 : random() < 0.5;
      cell.action = blast ? 'blast' : 'safe';
      if (blast) {
        cell.lost = carried[index];
        carried[index] = 0;
        liveMines.delete(position);
        bull.deathAt = cell.at;
        bull.finishAt = cell.at + 450;
        bull.exitAt = null;
        bull.cells = bull.cells.filter(waypoint => waypoint.at <= cell.at);
      }
    }
    cell.carried = carried[index];
  }
  return {rows: ROWS, columns: COLUMNS, cash, mines, bulls, potBefore, potAfter: pot, award: pot - potBefore};
}

module.exports = {createCashStampedeMatrix, playCashStampede, samplePositions, ROWS, COLUMNS};
