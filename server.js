'use strict';
const http = require('node:http');
const os = require('node:os');
const {setTimeout: delay} = require('node:timers/promises');
const {randomBytes, randomInt} = require('node:crypto');
const {languageOptions, launchLanguage} = require('./launch-languages');
const chooser = require('node:fs').readFileSync(require('node:path').join(__dirname, 'start.html'), 'utf8')
  .replaceAll('<!-- LANGUAGE_OPTIONS -->', languageOptions);
const {createApp: createBisonMock} = require('./bisonstampede/server');
const {createApp: createEyeMock} = require('./eyeofthereels/server');
const {BASE_WAYS, FREE_SPIN_WAYS, POOLS, makeWin, triggerFreeSpins, playFreeSpins} = require('./free-spins');
const {triggerHns, playHns} = require('./hold-and-spin');
const {playWildMultiplier, playBaseWin} = require('./wild-multiplier');
const {SEA_PFS_SCENARIOS: PFS_SCENARIOS, getPromotionalRoundFixture, configurePromotionalScenario, awardAfterCashSpin, phase1aInit, phase1aAction, phase1aSpin, playPromotionalAction} = require('./promotional-spins');
const WIN_SCENARIOS = {
  'regular-win': {play: seaWin([1, 1, 1]), mode: 'regular-win'},
  'medium-win': {play: seaWin([2, 4, 1, 1]), mode: 'medium-win'},
  'big-win': {play: seaWin([3, 3, 1, 1, 1]), mode: 'big-win'},
  'super-big-win': {play: seaWin([3, 4, 1, 1, 1]), mode: 'super-big-win'},
  'mega-win': {play: seaWin([4, 4, 1, 1, 1]), mode: 'mega-win'}
};
const SCENARIOS = {
  pfs: {play: (session, round) => { round.matrix = noWinMatrix(); return []; }, mode: 'promotional-spins'},
  normal: {play: playNormalRound, mode: 'normal'},
  ...WIN_SCENARIOS,
  freespins: {play: triggerFreeSpins, mode: 'freespins-then-dead-spins'},
  hns: {play: triggerHns, mode: 'hns-then-dead-spins'},
  'wild-multiplier': {play: playWildMultiplier, mode: 'wild-multiplier-then-dead-spins'}
};
// The portal's HNS responses take about 130–250 ms. Let the reel loop start before the stop data arrives.
const HNS_RESPONSE_DELAY_MS = 200;
const BALANCE = 100000; // Starting test wallet, in cents: EUR 1,000.
const COINS = [10, 20, 50, 75, 100, 200, 500, 1000];
const DEFAULT_COIN_VALUE = 1000;
const GAME = {
  game_id: 126, game_name: 'seariches', num_rows: '4', num_columns: '5',
  min_coins: '10', max_coins: '100', default_coins: '10', num_coins: '10', fixed_coins: '10',
  default_coin_value: String(DEFAULT_COIN_VALUE), coin_values: COINS.join(';'), paylines_type: 'fixed',
  num_paylines: BASE_WAYS, num_paylines_fs: FREE_SPIN_WAYS, extra_info: {curr_multiplier: 2}
};
const copy = value => JSON.parse(JSON.stringify(value));
// Adjacent reels have disjoint normal-symbol sets. No matching adjacent ways
// can form, even in either direction. No scatter, wild, COR or feature symbols.
function noWinMatrix() {
  return Array.from({length: 4}, () => POOLS.map(pool => pool[randomInt(pool.length)]).join('')).join(';');
}
function playNormalRound(session, round, result) {
  const stake = session.coin * session.coins;
  if (stake > session.balance) throw new Error('Insufficient mock balance');
  round.matrix = result?.matrix ?? noWinMatrix();
  round.win_amount = round.payline_win_amount = result?.win ?? 0;
  round.payline_wins.details = result?.details ?? '';
  session.balance += round.win_amount - stake;
  return [];
}

function seaWin(counts) {
  // Pirate awards for three, four and five matching reels.
  const factor = [8, 15, 25][counts.length - 3];
  const rows = counts.map(count => Array.from({length: count}, (_, row) => row));
  return (session, round) => {
    if (session.coins !== Number(GAME.fixed_coins)) {
      throw new Error('Sea Riches win presets require 10 coins per spin');
    }
    return playNormalRound(session, round, makeWin(session.coin, 'l', factor, rows, 4));
  };
}
function createSession(username = 'mock-player', scenario = 'freespins') {
  return {username, scenario, round: 90000000, spinIndex: 0, coin: DEFAULT_COIN_VALUE, coins: Number(GAME.default_coins), matrix: noWinMatrix(), balance: BALANCE, freeSpins: null, hns: null, last: null};
}
function player(s) {
  return {first_name: null, user_name: s.username, account_id: s.username,
    balance: s.balance, cash: s.balance, currency: 'EUR', bonus_amount: 0};
}
function previousRound(s) {
  const last = s.last?.current_round;
  return {round_id: s.round, matrix: s.matrix, win_amount: last?.win_amount ?? 0,
    num_paylines: last?.num_paylines ?? BASE_WAYS, coin_value: String(s.coin), num_coins: String(s.coins),
    bonus_details: last?.bonus_games_won ?? [],
    other_details: {cor_positions: {}, spw_positions: []}};
}
function init(s) {
  return {player: player(s), game: copy(GAME), current_round: [], next_round: [],
    previous_round: previousRound(s), promo_details: [], misc: {rng: 'local_mock_seariches'}};
}
function spin(s, input) {
  const coin = Number(input.coin_value ?? s.coin), coins = Number(input.num_coins ?? s.coins);
  if (!COINS.includes(coin) || !Number.isSafeInteger(coins) || coins < 1 || coins > 100 || coin * coins > BALANCE) {
    throw new Error('Invalid mock coin_value or num_coins');
  }
  const fixture = getPromotionalRoundFixture(s);
  const hnsScenario = s.scenario === 'hns' || fixture === 'hns';
  const previous = hnsScenario ? null : previousRound(s);
  if (!s.freeSpins && !s.hns) { s.coin = coin; s.coins = coins; }
  const round = {
    round_id: s.round + 1, num_paylines: BASE_WAYS, coin_value: String(s.coin), num_coins: String(s.coins),
    spin_type: 'normal', parent_type: null, win_amount: 0, payline_win_amount: 0,
    payline_wins: {format: 'betline_number;win;blink;num_repeats;betline;matrix_positions', details: ''},
    screen_wins: [], cluster_wins: null, bonus_games_won: [], multipliers: [],
    extra: {cor_positions: [], spw_positions: []}, extra_info: {custom_message: ''}, post_matrix_info: [],
    lock_and_respin: {lars_active: false, lars_count: 0, lars_matrices: []}
  };
  let next = [];
  if (s.freeSpins) next = playFreeSpins(s, round);
  else if (s.hns) next = playHns(s, round);
  else if (fixture && fixture === s.promotionalFeature) next = SCENARIOS[fixture].play(s, round);
  else if (fixture === 'win' || fixture === 'big-win') next = playBaseWin(s, round, fixture === 'big-win');
  else if (fixture === 'feature') next = playWildMultiplier(s, round);
  else if (fixture === 'loss') round.matrix = noWinMatrix();
  else if (s.promotion?.status === 'active' && s.promotion.remaining === 6) next = playWildMultiplier(s, round);
  else if (s.scenario === 'normal' || s.spinIndex === 0) next = (SCENARIOS[s.scenario] || SCENARIOS.pfs).play(s, round);
  else if (Object.hasOwn(WIN_SCENARIOS, s.scenario)) next = playNormalRound(s, round);
  else round.matrix = noWinMatrix();
  s.matrix = round.matrix;
  s.round = round.round_id;
  s.spinIndex++;
  // The portal sends full bet settings only on init. Replaying them on an HNS spin
  // can make the client restore the previous bet while it is entering the feature.
  const game = hnsScenario ? {game_id: GAME.game_id, game_name: GAME.game_name} : copy(GAME);
  const data = {player: player(s), game, current_round: round,
    next_round: next, promo_details: [], misc: {rng: 'local_mock_seariches'}};
  if (previous) data.previous_round = previous;
  s.last = copy(data);
  return data;
}
function allowsClientOrigin(origin, apiHost) {
  try {
    const client = new URL(origin);
    if (client.origin !== origin) return false;
    if (origin === process.env.MOCK_CLIENT_ORIGIN?.replace(/\/$/, '')) return true;
    if (client.protocol !== 'http:' || client.port !== '82') return false;
    if ([apiHost, 'localhost', '127.0.0.1', '[::1]'].includes(client.hostname)) return true;
    // The game can use this machine's LAN IP while the API uses loopback.
    // Read current addresses so switching Wi-Fi doesn't leave stale origins allowed.
    return Object.values(os.networkInterfaces()).some(addresses =>
      addresses?.some(({address}) => client.hostname === address || client.hostname === `[${address}]`));
  } catch {
    return false;
  }
}

function createServer() {
  const sessions = new Map();
  const eyeMock = createEyeMock();
  const bisonMock = createBisonMock();
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://' + req.headers.host);
    const origin = req.headers.origin;
    res.setHeader('Vary', 'Origin');
    if (origin && allowsClientOrigin(origin, url.hostname)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
    }
    res.setHeader('Cache-Control', 'no-store');
    const json = (code, data) => {res.writeHead(code, {'Content-Type': 'application/json'});res.end(JSON.stringify(data));};
    const newToken = (username, scenario) => {
      const token = 'mock-' + randomBytes(16).toString('hex');
      const session = createSession(username, scenario);
      configurePromotionalScenario(session, token, GAME.game_id, scenario);
      sessions.set(token, session); return token;
    };
    try {
      if (req.method === 'OPTIONS') {res.writeHead(204); return res.end();}
      if (url.pathname.startsWith('/playstudio-slotengine/')) return bisonMock(req, res);
      if (url.pathname.startsWith('/bisonstampede/')) {
        req.mockApiBasePath = '/bisonstampede';
        req.url = url.pathname.slice('/bisonstampede'.length) + url.search;
        return bisonMock(req, res);
      }
      if (url.pathname.startsWith('/eyeofthereels/')) {
        req.mockApiBasePath = '/eyeofthereels';
        req.url = url.pathname.slice('/eyeofthereels'.length) + url.search;
        return eyeMock(req, res);
      }
      if (req.method === 'GET' && url.pathname === '/health') return json(200, {game: 'seariches', mode: SCENARIOS.freespins.mode, ok: true});
      if (req.method === 'GET' && url.pathname === '/start') {
        const selected = url.searchParams.get('game');
        if (!selected) {
          res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
          return res.end(chooser);
        }
        if (selected === 'eyeofthereels' || selected === 'bisonstampede') {
          const params = new URLSearchParams();
          for (const key of ['scenario', 'language']) {
            const value = url.searchParams.get(key);
            if (value !== null) params.set(key, value);
          }
          if (selected === 'bisonstampede' && url.searchParams.has('environment')) {
            params.set('environment', url.searchParams.get('environment'));
          }
          const query = params.toString();
          res.writeHead(302, {Location: '/' + selected + '/start' + (query ? '?' + query : '')}); return res.end();
        }
        if (selected !== 'seariches') return json(400, {error_message: 'Choose Sea Riches, Eye of the Reels or Bison Stampede'});
        const scenario = url.searchParams.get('scenario') ?? 'freespins';
        if (!Object.hasOwn(SCENARIOS, scenario) && !PFS_SCENARIOS.includes(scenario)) return json(400, {error_message: 'Unknown Sea Riches scenario'});
        const token = newToken('mock-player', scenario);
        const target = new URL('/playstudio-slotengine/gameLauncher.html', process.env.MOCK_CLIENT_ORIGIN || `http://${url.hostname}:82`);
        target.search = new URLSearchParams({amount_type: '1', full_site_code: 'PSDEV', username: 'mock-player',
          category: 'slots', language: launchLanguage(url.searchParams.get('language')), game_name: 'seariches', jurisdiction: 'MGA', env: 'lcl', token,
          psServer: '1', apiUrl: url.origin});
        res.writeHead(302, {Location: target.href}); return res.end();
      }
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 65536) return json(413, {error_number: 1, error_message: 'Request too large'});
      }
      const body = raw ? (String(req.headers['content-type']).includes('application/json') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw))) : {};
      if (req.method === 'POST' && url.pathname === '/api/auth/login') {
        const username = String(body.username || 'mock-player');
        const token = newToken(username);
        return json(200, {data: {access_token: token, refresh_token: token, username, currency: 'EUR', balance: BALANCE}});
      }
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      let s = sessions.get(token);
      if (!s) return json(401, {error_number: 1, error_message: 'Open /start to create a mock session.'});
      if (req.method === 'GET' && url.pathname === '/state') return json(200, {game: 'seariches', mode: SCENARIOS[s.scenario]?.mode || s.scenario, spinIndex: s.spinIndex, balance: s.balance, totalWin: s.freeSpins?.totalWin ?? s.balance - BALANCE, spinsLeft: s.freeSpins?.left ?? s.hns?.left ?? 0});
      if (req.method === 'POST' && url.pathname === '/api/auth/v1/refreshToken') return json(200, {access_token: token, refresh_token: token});
      if (req.method === 'POST' && /^\/game\/launch\/\d+$/.test(url.pathname)) {
        if (body.gameName && body.gameName !== 'seariches') return json(400, {error_number: 1, error_message: 'This mock supports Seariches only'});
        if (!s.promotionalScenario) { s = createSession(s.username, s.scenario); sessions.set(token, s); }
        return json(200, {data: {errorCode: 0, gameSessionId: token, gameName: 'seariches', player: player(s), balance: BALANCE}});
      }
      if (req.method === 'POST' && url.pathname === '/reset') {
        s = createSession(s.username, s.scenario);
        configurePromotionalScenario(s, token, GAME.game_id, s.scenario);
        sessions.set(token, s);
        return json(200, phase1aInit(s, init(s)));
      }
      if (req.method === 'POST' && url.pathname === '/api/casino/legacy/slots/play') {
        if (body.game_name && body.game_name !== 'seariches') return json(400, {error_number: 1, error_message: 'This mock supports Seariches only'});
        const hnsContinuation = s.promotion?.status === 'feature' && s.hns;
        const promotional = body.action ? phase1aAction(s, body) :
          Number(body.request_type) === 2 && phase1aSpin(s, body, () => spin(s, {coin_value: 10, num_coins: 10}));
        if (promotional) {
          if (hnsContinuation && promotional.data.current_round) await delay(HNS_RESPONSE_DELAY_MS);
          return json(promotional.code, promotional.data);
        }
        if (body.pfs_operation) {
          const result = playPromotionalAction(s, body, () => spin(s, {coin_value: 10, num_coins: 10}));
          return json(result.code, result.data);
        }
        if (Number(body.request_type) === 1) {
          if (!s.promotionalScenario) { s = createSession(s.username, s.scenario); sessions.set(token, s); }
          return json(200, phase1aInit(s, init(s), String(body.amount_type) === '3'));
        }
        if (Number(body.request_type) === 5) return json(200, s.last || init(s));
        if (Number(body.request_type) === 2) {
          const isHnsRespin = Boolean(s.hns);
          const result = spin(s, body);
          if (isHnsRespin) await delay(HNS_RESPONSE_DELAY_MS);
          return json(200, awardAfterCashSpin(s, result));
        }
        return json(400, {error_number: 1, error_message: 'Only init, spins and acknowledgments are supported.'});
      }
      json(404, {error_number: 1, error_message: 'Unknown mock endpoint'});
    } catch (error) {json(400, {error_number: 1, error_message: error.message});}
  });
}
module.exports = {createServer, createSession, init, spin, noWinMatrix, BALANCE};
if (require.main === module) {
  const port = Number(process.env.MOCK_PORT || 8084);
  const host = process.env.MOCK_HOST || '127.0.0.1';
  createServer().listen(port, host, () => console.log(`Game mock chooser: http://localhost:${port}/start (${host})`));
}
