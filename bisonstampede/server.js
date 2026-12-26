'use strict';

const express = require('express');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {launchLanguage} = require('../launch-languages');
const {createCashStampedeMatrix, playCashStampede, ROWS, COLUMNS} = require('./cash-stampede');

const {baseSpin, baseScenarios, paylineFormat, wayDetail} = require('./base-game');

const GAME_ID = 111030002;
const BALANCE = 100000;
// l = Swagger, m = Knockout, n = Thinker. Each segment is one visible row.
const PREVIEW = 'laqkn;kjmjq;kajkk;qqkma';
const BASE = 'jklmn;klmnj;lmnjk;mnjkl';
const BASE_WAYS = String(ROWS ** COLUMNS);
const WIN = 'mmmnj;kljmk;ljnjl;mnjkl';
const SCATTERS = 'sklmn;ksmnj;lmsjk;mnjkl';
const POT_COINS = 'jalmn;klanj;lmnjk;mnjal';
const MODES = {
  'gold-rush': 'goldRush',
  'mega-grid': 'megaGrid',
  'cash-stampede': 'cashStampede',
  'coin-stampede': 'cashStampede'
};
const SCENARIOS = [...baseScenarios, 'coins-no-trigger', ...Object.keys(MODES),
  ...Object.keys(MODES).map(mode => 'scatter-' + mode), 'hns-five', 'hns', 'hns-grand'];
const POT_TRIGGERS = {
  goldRush: {position: 1, symbol: 'g'},
  megaGrid: {position: 7, symbol: 'u'},
  cashStampede: {position: 18, symbol: 'v'}
};
const LADDER = ['n', 'm', 'l', 'k', 'j', 'o', 'p', 'q'];
const COINS = [10, 20, 50, 100];

const matrix = cells => cells.join('').match(/.{5}/g).join(';');
function replace(board, positions, symbol) {
  const cells = [...board.replaceAll(';', '')];
  for (const position of positions) cells[position] = symbol;
  return matrix(cells);
}
function player(s) {
  return {user_name: s.username, account_id: s.username, balance: s.balance,
    cash: s.balance, currency: 'EUR', bonus_amount: 0};
}
function game() {
  return {game_id: GAME_ID, game_name: 'bisonstampede', num_rows: String(ROWS), num_columns: String(COLUMNS),
    min_coins: '100', max_coins: '100', default_coins: '100', num_coins: '100',
    fixed_coins: '100', default_coin_value: '10', coin_values: COINS.join(';'),
    paylines_type: 'fixed', num_paylines: BASE_WAYS, num_paylines_fs: BASE_WAYS, extra_info: {}};
}
function session(username, scenario, legacy = false) {
  return {username, scenario, legacy, balance: BALANCE, sequence: 0, roundId: 90000000,
    feature: null, last: null, retries: new Map()};
}
function baseMatrix(s) {
  return s.scenario === 'cash-pot' ? PREVIEW : BASE;
}
function init(s) {
  // Reopen the direct cash-pot demo on its preview without resetting the wallet or retry history.
  const preview = s.scenario === 'cash-pot';
  const last = preview ? undefined : s.last?.current_round;
  return {player: player(s), game: game(), current_round: last ?? [],
    next_round: preview ? [] : s.last?.next_round ?? [], promo_details: [], misc: {rng: 'local_mock'},
    previous_round: {round_id: s.roundId, matrix: last?.matrix ?? PREVIEW,
      win_amount: last?.win_amount ?? 0, coin_value: s.last?.current_round.coin_value ?? '10',
      num_coins: '100', num_paylines: BASE_WAYS, bonus_details: [],
      other_details: {cor_positions: last?.extra.cor_positions ?? [],
        bison: s.feature ? last?.extra.bison : undefined,
        holdnspin: s.feature?.mode === 'holdnspin' ? last?.bonus_games_won[0] : undefined}}};
}
function createRound(s, coin, spinType) {
  return {round_id: s.roundId + 1, matrix: baseMatrix(s), spin_type: spinType, parent_type: null,
    coin_value: String(coin), num_coins: '100', num_paylines: BASE_WAYS, win_amount: 0,
    payline_win_amount: 0, payline_wins: {format: paylineFormat, details: ''}, bonus_games_won: [],
    screen_wins: [], multipliers: [], post_matrix_info: [], lock_and_respin: {lars_active: false},
    extra: {cor_positions: [], spw_positions: []}, extra_info: {custom_message: ''}};
}
function ways(round, amount, positions, symbol = 'm') {
  round.win_amount = round.payline_win_amount = amount;
  round.payline_wins.details = wayDetail(1, amount, symbol, positions);
}
function start(s, r, coin, stake) {
  if (!s.legacy && baseScenarios.includes(s.scenario)) {
    Object.assign(r, baseSpin(s, coin));
    s.balance += r.win_amount;
    return [];
  }
  const scenario = s.sequence === 0 ? s.scenario : 'normal';
  const scatter = scenario.startsWith('scatter-');
  const mode = MODES[scenario.replace(/^scatter-/, '')];
  if (mode || scenario === 'coins-no-trigger') {
    r.matrix = scatter ? SCATTERS : POT_COINS;

    r.extra.bison = {status: mode ? 'TRIGGERED' : 'NONE', mode,
      source: scatter ? 'scatter' : 'pot', landedCoins: scatter ? [] : [
        {position: 1, color: 'green'}, {position: 7, color: 'blue'}, {position: 18, color: 'red'}]};
    if (mode) {
      if (!scatter) {
        const trigger = POT_TRIGGERS[mode];
        r.matrix = replace(r.matrix, [trigger.position], trigger.symbol);
        r.extra.bison.potTrigger = trigger;
      }
      const awarded = mode === 'cashStampede' && !s.legacy ? 1 : 10;
      s.feature = {id: randomUUID(), mode, source: r.extra.bison.source, coin, stake,
        left: awarded, awarded, step: 0, total: 0, orbs: 0};
      if (mode === 'cashStampede') {
        Object.assign(r.extra.bison, {featureId: s.feature.id, rows: ROWS, cashPot: 0});
      }
      const next = freeSummary(s.feature);
      r.bonus_games_won.push(next);
      return next;
    }
  }
  if (scenario.startsWith('hns')) {
    const cells = Array.from({length: scenario === 'hns-five' ? 5 : 6}, (_, index) => index);
    r.matrix = replace(BASE, cells, 'c');
    r.extra.cor_positions = [cells, cells.map(() => stake)];
    if (scenario !== 'hns-five') {
      s.feature = {id: randomUUID(), mode: 'holdnspin', coin, stake, left: 3, step: 0,
        cells: new Map(cells.map(position => [position, {value: stake}]))};
      return writeHns(s, r);
    }
  }
  if (scenario === 'base-win') {
    r.matrix = WIN;
    ways(r, stake * 2, [0, 1, 2]);
  }
  s.balance += r.win_amount;
  return [];
}
function freeSummary(f) {
  return {type: 'freespins', feature_name: f.mode, source: f.source, parent_type: 'normal',
    num_spins: f.awarded, spins_left: f.left, multiplier: 1, coin_value: String(f.coin),
    total_fs_win_amount: f.total};
}
function playFree(s, r) {
  const f = s.feature;
  f.step++;
  f.left--;
  const bison = {status: f.left ? 'ACTIVE' : 'COMPLETE', mode: f.mode, source: f.source,
    featureId: f.id, rows: f.mode === 'megaGrid' ? 5 : ROWS};
  r.extra.bison = bison;
  if (f.mode === 'goldRush') {
    const oldLevel = Math.floor(f.orbs / 5);
    const count = Math.min(f.step === 1 ? 4 : f.step === 2 ? 1 : 5, LADDER.length * 5 - f.orbs);
    f.orbs += count;
    const level = Math.floor(f.orbs / 5);
    const added = (level - oldLevel) * 2;
    const orbPositions = Array.from({length: count}, (_, position) => position);
    f.left += added;
    f.awarded += added;
    r.matrix = replace(BASE, orbPositions, 'm');
    const transformedSymbols = LADDER.slice(0, level);
    r.matrix = [...r.matrix].map(symbol => transformedSymbols.includes(symbol) ? 'm' : symbol).join('');
    Object.assign(bison, {orbPositions, collectedOrbs: f.orbs, level, transformedSymbols, extraSpins: added});
  } else if (f.mode === 'megaGrid') {
    r.matrix = (f.step <= 2 ? WIN : BASE) + ';klmnj';
    if (f.step <= 2) {
      bison.wildMultipliers = f.step === 1
        ? [{position: 0, multiplier: 2}, {position: 1, multiplier: 3}, {position: 19, multiplier: 5}]
        : [{position: 0, multiplier: 5}];
      r.matrix = replace(r.matrix, bison.wildMultipliers.map(item => item.position), 'w');
      ways(r, f.stake * 5, [0, 1, 2]);
    }
  } else if (f.mode === 'cashStampede') {
    r.matrix = createCashStampedeMatrix();
    const stampede = playCashStampede(r.matrix, f.stake, f.step, f.total);
    bison.stampede = stampede;
    bison.cashPot = stampede.potAfter;
    r.win_amount = stampede.award;
  }
  bison.status = f.left ? 'ACTIVE' : 'COMPLETE';
  f.total += r.win_amount;
  r.total_fs_win_amount = f.total;
  if (f.left) return freeSummary(f);
  s.balance += f.total;
  r.freespin_state = 1;
  s.feature = null;
  return [];
}
function hnsMatrix(f) {
  return matrix(Array.from({length: 15}, (_, i) => f.cells.has(i) ? 'c' : 'b'));
}
function writeHns(s, r, previousMatrix) {
  const f = s.feature;
  const full = f.cells.size === 15;
  const complete = full || f.left === 0;
  const positions = [...f.cells.keys()];
  const values = [...f.cells.values()].map(cell => cell.value);
  const jackpots = [...f.cells.entries()].filter(([, cell]) => cell.tier)
    .map(([position, cell]) => ({position, tier: cell.tier, value: cell.value}));
  const grand = full ? 1000 * f.stake : 0;
  const total = values.reduce((sum, value) => sum + value, grand);
  const result = {type: 'holdnspin', parent_type: 'normal', curren_rows: 3, new_rows: 3,
    num_spins: 3, spins_left: complete ? 0 : f.left, hns_fs_count: complete ? 0 : f.left,
    hns_matrix: 'bbbbb;bbbbb;' + hnsMatrix(f),
    hns_matrix_old: previousMatrix ? 'bbbbb;bbbbb;' + previousMatrix : undefined,
    cor_info: [positions.map(position => position + 10), values],
    win_amount: complete ? total : 0};
  r.bonus_games_won = [result];
  r.extra.bison = {status: complete ? 'COMPLETE' : f.step ? 'ACTIVE' : 'TRIGGERED',
    mode: 'holdnspin', featureId: f.id, rows: 3, lockedPositions: positions, jackpotAwards: jackpots,
    grandAward: grand, remainingRespins: result.spins_left, total};
  if (previousMatrix) r.matrix = hnsMatrix(f).replaceAll('b', 'a');
  if (!complete) return result;
  r.win_amount = total;
  s.balance += total;
  s.feature = null;
  return [];
}
function playHns(s, r) {
  const f = s.feature;
  const previousMatrix = hnsMatrix(f);
  f.step++;
  if (f.step === 2) {
    f.cells.set(6, {tier: 'minor', value: 15 * f.stake});
    f.cells.set(7, {tier: 'major', value: 50 * f.stake});
    f.cells.set(8, {tier: 'mega', value: 100 * f.stake});
    f.left = 3;
  } else if (f.step === 3 && s.scenario === 'hns-grand') {
    for (let position = 9; position < 15; position++) f.cells.set(position, {value: f.stake});
  } else {
    f.left--;
  }
  return writeHns(s, r, previousMatrix);
}
function play(s, input) {
  const feature = s.feature;
  const coin = feature?.coin ?? Number(input.coin_value || 10);
  const stake = coin * 100;
  if (!feature && (!COINS.includes(coin) || Number(input.num_coins || 100) !== 100 || stake > s.balance)) {
    throw new Error('Invalid bet or insufficient balance');
  }
  const r = createRound(s, coin, feature ? feature.mode === 'holdnspin' ? 'respin' : 'freespin' : 'normal');
  let next;
  if (!feature) {
    s.balance -= stake;
    next = start(s, r, coin, stake);
  } else {
    next = feature.mode === 'holdnspin' ? playHns(s, r) : playFree(s, r);
  }
  s.sequence++;
  s.roundId++;
  s.last = {player: player(s), game: game(), current_round: r, next_round: next,
    promo_details: [], misc: {rng: 'local_mock'}};
  return s.last;
}

const previewOrigins = {
  'slots-live': 'http://localhost:82',
  qa: 'https://slots-qa.play-studios.ai'
};

function createApp() {
  const app = express();
  const clientRoot = path.resolve(__dirname, '../../playstudio-slotengine');
  const client = express.Router();
  for (const folder of ['js', 'app/core', 'app/slot', 'app/common', 'app/libs', 'app/games/bisonstampede']) {
    client.use('/' + folder, express.static(path.join(clientRoot, folder), {index: false}));
  }
  client.use('/common/dist', express.static(path.join(clientRoot, 'app/common/dist'), {index: false}));
  client.get(['/app/games/favicon.png', '/gameLauncher.html', '/main.js', '/versionConfig.js', '/style.css', '/favicon.png', '/closebutton.png'],
    (req, res) => res.sendFile(req.path.slice(1), {root: clientRoot}));
  app.use('/playstudio-slotengine', client, (req, res) => res.sendStatus(404));
  const sessions = new Map();
  const newSession = (username, scenario, legacy) => {
    const token = 'mock-' + randomUUID();
    sessions.set(token, session(username || 'mock-player', scenario, legacy));
    return token;
  };
  app.use(express.json(), express.urlencoded({extended: false}));
  app.get('/scenarios', (req, res) => res.json({gameId: GAME_ID, scenarios: SCENARIOS}));
  app.get('/start', (req, res) => {
    const legacy = req.query.version === 'legacy';
    const scenario = req.query.scenario ?? (legacy ? 'normal' : 'random');
    if (!SCENARIOS.includes(scenario)) return res.status(400).json({error_message: 'Unknown Bison scenario'});
    const environment = req.query.environment ?? 'playstudio-slotengine';
    const params = {game_name: 'bisonstampede', amount_type: '1', psServer: '1',
      full_site_code: 'PSDEV', username: 'mock-player', category: 'slots',
      language: launchLanguage(req.query.language ?? 'en'), jurisdiction: 'MGA'};
    if (environment !== 'playstudio-slotengine') {
      if (typeof environment !== 'string' || !Object.hasOwn(previewOrigins, environment)) {
        return res.status(400).json({error_message: 'Unknown Bison environment'});
      }
      if (legacy || !baseScenarios.includes(scenario)) {
        return res.status(400).json({error_message: 'This scenario requires playstudio-slotengine'});
      }
      const preview = new URL('/slots/gameLauncher.html', previewOrigins[environment]);
      preview.search = new URLSearchParams({...params, token: 'local-preview', scenario});
      return res.redirect(preview.href);
    }
    const origin = req.protocol + '://' + req.get('host');
    const url = new URL('/playstudio-slotengine/gameLauncher.html', process.env.MOCK_CLIENT_ORIGIN || origin);
    url.search = new URLSearchParams({...params, env: 'lcl', token: newSession(params.username, scenario, legacy),
      apiUrl: origin + (req.mockApiBasePath || '')});
    return res.redirect(url.href);
  });
  app.post('/api/auth/login', (req, res) => {
    const scenario = req.body.scenario ?? 'random';
    if (!SCENARIOS.includes(scenario)) return res.status(400).json({error_message: 'Unknown Bison scenario'});
    const token = newSession(req.body.username, scenario);
    return res.json({data: {...player(sessions.get(token)), access_token: token, refresh_token: token}});
  });
  app.use((req, res, next) => {
    req.mockToken = (req.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    req.mockSession = sessions.get(req.mockToken);
    if (!req.mockSession) return res.status(401).json({error_message: 'Open the Bison mock launcher first'});
    return next();
  });
  app.post('/api/auth/v1/refreshToken', (req, res) => res.json({
    access_token: req.mockToken, refresh_token: req.mockToken}));
  app.post('/game/launch/:id', (req, res) => res.json({data: {errorCode: 0,
    gameSessionId: req.mockToken, gameName: 'bisonstampede', gameId: GAME_ID,
    player: player(req.mockSession), balance: req.mockSession.balance}}));
  app.post('/reset', (req, res) => {
    const fresh = session(req.mockSession.username, req.mockSession.scenario, req.mockSession.legacy);
    sessions.set(req.mockToken, fresh);
    res.json(init(fresh));
  });
  app.get('/state', (req, res) => res.json(init(req.mockSession)));
  app.post('/api/casino/legacy/slots/play', (req, res) => {
    const s = req.mockSession;
    const type = Number(req.body.request_type);
    if (type === 1) return res.json(init(s));
    if (type === 5) return res.json(s.last ?? init(s));
    if (type !== 2) return res.status(400).json({error_message: 'Unsupported Bison request type'});
    const key = req.get('Idempotency-Key');
    if (key && s.retries.has(key)) return res.json(s.retries.get(key));
    try {
      const response = play(s, req.body);
      if (key) s.retries.set(key, response);
      return res.json(response);
    } catch (error) {
      return res.status(400).json({error_number: 1, error_message: error.message});
    }
  });
  return app;
}
module.exports = {createApp, createSession: session, init, play, SCENARIOS, GAME_ID};
