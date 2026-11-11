'use strict';
const express = require('express');
const crypto = require('crypto');
const {copy} = require('./sequences/shared');
const spinFreeSpins = require('./sequences/freespins');
const spinHns = require('./sequences/hns');
const createLockAndRespinSequence = require('./sequences/lock-and-respin');
const spinMysteryMultiplier = require('./sequences/mystery-multiplier');
const createSymbolFeature = require('./sequences/symbol-features');
const spinSymbolUpgrade = createSymbolFeature('symbol-upgrade');
const spinRandomWilds = createSymbolFeature('random-wilds');
const spinExpandingWilds = createSymbolFeature('expanding-wilds');
const game = {
  game_id: 111030001, game_name: 'eyeofthereels', num_rows: '4', num_columns: '5',
  min_coins: '10', max_coins: '10', default_coins: '10', num_coins: '10', fixed_coins: '10',
  default_coin_value: '1000', coin_values: '10;20;50;75;100;200;500;1000', paylines_type: 'fixed',
  num_paylines: '30', num_paylines_fs: '30', extra_info: { curr_multiplier: 2 }
};
function createSession(username, scenario) {
  return { username: username || 'mock-player', scenario, balance: 100000, index: 0,
    round: 90000000, last: null };
}
function player(s) { return {first_name: null, user_name: s.username, account_id: s.username,
  balance: s.balance, cash: s.balance, currency: 'EUR', bonus_amount: 0}; }
function init(s) {
  return {player: player(s), game: copy(game), current_round: s.last ? copy(s.last.current_round) : [],
    next_round: s.last ? copy(s.last.next_round) : [], previous_round: {
      round_id: s.round, matrix: s.last ? s.last.current_round.matrix : 'kamqo;aamno;anmmm;jotmn',
      win_amount: 0, num_paylines: '30', coin_value: game.default_coin_value, num_coins: '10', bonus_details: [], other_details: {cor_positions: []}
    }, promo_details: [], misc: {rng: 'local_mock'}};
}

function spin(s, input) {
  const countSpin = !s.fs?.complete;
  return finishSpin(s, spinFreeSpins(s, input), countSpin);
}

function finishSpin(s, d, countSpin = true) {
  d.current_round.round_id = ++s.round;
  d.player = player(s); d.misc.rng = 'local_mock';
  if (countSpin) s.index++;
  s.last = copy(d);
  return d;
}
function createRouter(defaultScenario = process.env.MOCK_SCENARIO || 'hns') {
  let lockAndRespin;
  const sequences = {
    freespins: spin,
    'expanding-wilds': (s, input) => finishSpin(s, spinExpandingWilds(s, input)),
    'symbol-upgrade': (s, input) => finishSpin(s, spinSymbolUpgrade(s, input)),
    'random-wilds': (s, input) => finishSpin(s, spinRandomWilds(s, input)),
    'mystery-multiplier': (s, input) => finishSpin(s, spinMysteryMultiplier(s, input)),
    hns: (s, input) => finishSpin(s, spinHns(s, input, game)),
    'lock-and-respin': (s, input) => {
      lockAndRespin ??= createLockAndRespinSequence();
      return finishSpin(s, lockAndRespin(s, input));
    }
  };
  if (!Object.hasOwn(sequences, defaultScenario)) {
    throw new Error('Unknown mock scenario: ' + defaultScenario);
  }
  const router = express.Router();
  const sessions = new Map();
  router.use(express.json()); router.use(express.urlencoded({extended:false}));
  const newToken = (username, scenario = defaultScenario) => {
    const token = 'mock-' + crypto.randomBytes(16).toString('hex');
    sessions.set(token, createSession(username, scenario));
    return token;
  };
  router.post('/api/auth/login', (req,res) => {
    const token = newToken(req.body.username);
    res.json({data:{access_token:token,refresh_token:token,username:req.body.username || 'mock-player',currency:'EUR',balance:100000}});
  });
  router.get('/start', (req,res) => {
    const scenario = req.query.scenario ?? defaultScenario;
    if (typeof scenario !== 'string' || !Object.hasOwn(sequences, scenario)) {
      return res.status(400).json({error_message: 'Choose freespins, hns, lock-and-respin, mystery-multiplier, symbol-upgrade, random-wilds or expanding-wilds'});
    }
    const token = newToken('mock-player', scenario);
    res.redirect((process.env.MOCK_CLIENT_ORIGIN || (req.protocol + '://' + req.hostname + ':82')) + '/playstudio-slotengine/gameLauncher.html?' + new URLSearchParams({
      amount_type:'1',full_site_code:'PSDEV',username:'mock-player',category:'slots',language:'en',
      game_name:'eyeofthereels',jurisdiction:'MGA',env:'lcl',token,psServer:'1',
      apiUrl:req.protocol + '://' + req.get('host') + (req.mockApiBasePath || '')
    }));
  });
  router.use((req,res,next) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i,'');
    const session = sessions.get(token);
    if (!session) return res.status(401).json({error:{message:'Mock session missing. Open http://localhost:8083/start or log in again.'}});
    req.mockSession = session; req.mockToken = token; next();
  });
  router.post('/game/launch/:id', (req,res) => {
    if (req.body.gameName && req.body.gameName !== 'eyeofthereels') return res.status(400).json({error:{message:'This mock supports Eye of the Reels only'}});
    sessions.set(req.mockToken, createSession(req.mockSession.username, req.mockSession.scenario));
    res.json({data:{errorCode:0,gameSessionId:req.mockToken,gameName:'eyeofthereels',player:player(sessions.get(req.mockToken)),balance:100000}});
  });
  router.post('/api/auth/v1/refreshToken', (req,res) => res.json({access_token:req.mockToken,refresh_token:req.mockToken}));
  router.post('/reset', (req,res) => {const s=createSession(req.mockSession.username, req.mockSession.scenario);sessions.set(req.mockToken,s);res.json(init(s));});
  router.get('/state', (req,res) => {
    const s = req.mockSession;
    res.json({balance: s.balance, spinIndex: s.index, level: s.fs?.level ?? 0,
      spinsLeft: s.fs?.left ?? s.hns?.left ?? 0,
      totalWin: s.fs?.totalWin ?? s.last?.current_round?.win_amount ?? 0});
  });
  router.post('/api/casino/legacy/slots/play', (req,res) => {
    const s=req.mockSession, type=Number(req.body.request_type);
    if (type === 1) {
      const fresh = createSession(s.username, s.scenario);
      sessions.set(req.mockToken, fresh);
      return res.json(init(fresh));
    }
    if (type === 5) return res.json(s.last || init(s));
    if (![2,6].includes(type)) return res.status(400).json({error_message:'Unsupported mock request_type',error_number:1});
    try {res.json(sequences[s.scenario](s,req.body));} catch(e) {res.status(400).json({error_number:1,error_message:e.message});}
  });
  return router;
}
module.exports = {createRouter,createSession,init,spin};

// Standalone API instance. The game/static web server remains independent on port 82.
function createApp() {
  const app = express();
  app.use(function (req, res, next) {
    const origin = req.headers.origin;
    if (origin && (origin === 'http://' + req.hostname + ':82' || /^http:\/\/(localhost|127\.0\.0\.1):82$/.test(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(createRouter());
  return app;
}
module.exports.createApp = createApp;
if (require.main === module) {
  const port = Number(process.env.MOCK_PORT || 8083);
  createApp().listen(port, process.env.MOCK_HOST || '0.0.0.0', function () {
    console.log('Eye of the Reels mock API: http://localhost:' + port + '/start');
  });
}
