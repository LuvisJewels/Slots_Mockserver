'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createServer, createSession, init, spin, noWinMatrix, BALANCE} = require('./server');
function assertDead(matrix, rowCount = 4) {
  const rows = matrix.split(';');
  assert.equal(rows.length, rowCount);
  const regularSymbols = rowCount === 5 ? /^[akqjtn]{5}$/ : /^[akqjt]{5}$/;
  assert(rows.every(row => regularSymbols.test(row)));
  const reels = Array.from({length: 5}, (_, col) => new Set(rows.map(row => row[col])));
  for (let col = 0; col < 4; col++) {
    assert([...reels[col]].every(symbol => !reels[col + 1].has(symbol)), 'adjacent reels must have no matching symbols');
  }
}
test('10,000 generated spins have no adjacent ways or feature symbols', () => {
  for (let i = 0; i < 10000; i++) assertDead(noWinMatrix());
});
test('one eight-spin feature per session, with three paytable wins and normal play afterward', () => {
  for (let coins = 1; coins <= 100; coins++) {
    const s = createSession();
    const coin = 75;
    const trigger = spin(s, {coin_value: coin, num_coins: coins});
    const base = trigger.current_round;
    const scatterPositions = [...base.matrix.replaceAll(';', '')]
      .flatMap((symbol, position) => symbol === 's' ? [position] : []);
    assert.deepEqual(scatterPositions, [6, 7, 8]);
    assertDead(base.matrix.replace('sss', 'jtk'));
    assert.equal(base.win_amount, 0);
    assert.equal(base.bonus_games_won[0].type, 'freespins');
    assert.equal(trigger.next_round.spins_left, 8);

    let total = 0;
    const deadMatrices = new Set();
    let previousDeadRows;
    for (let n = 1; n <= 8; n++) {
      const response = spin(s, {coin_value: 1000, num_coins: 100});
      const r = response.current_round;
      assert.equal(r.spin_type, 'freespin');
      assert.equal(r.coin_value, String(coin));
      assert.equal(r.num_coins, String(coins));
      assert.equal(r.num_paylines, '3125');
      const rows = r.matrix.split(';');
      assert.equal(rows.length, 5);
      assert(r.bonus_games_won.every(bonus => bonus.type === 'reel_exp'));
      if (n <= 3) {
        const [symbol, factor, reelCount] = [['l', 25, 5], ['l', 8, 3], ['m', 10, 4]][n - 1];
        const positions = [...rows.join('')].flatMap((cell, index) => cell === symbol ? [index] : []);
        const counts = Array.from({length: reelCount}, (_, reel) => rows.filter(row => row[reel] === symbol).length);
        const win = factor * coin * counts.reduce((product, count) => product * count, 1);
        if (n === 1) {
          assert([2, 1, 0, 1, 2].every((row, reel) => rows[row][reel] === 'l'));
          assert.deepEqual(counts, [2, 4, 3, 4, 2]);
          assert(rows.every(row => [...row].filter(cell => cell === 'l').length === 3));
          assert.deepEqual(positions, [1, 2, 4, 6, 7, 8, 10, 13, 14, 16, 17, 18, 20, 21, 23]);
          assert.equal(win, 192 * 25 * coin);
        } else {
          assert.deepEqual(positions, n === 2 ? [2, 6, 10] : [3, 5, 11, 17]);
        }
        assert.equal(r.win_amount, win);
        assert.equal(r.payline_win_amount, win);
        const [, amount, blink, repeats, symbols, winningPositions] = r.payline_wins.details.split(':');
        assert.deepEqual([Number(amount), blink, Number(repeats), symbols],
          [win, '1'.repeat(reelCount).padEnd(5, '0'), reelCount, symbol.repeat(reelCount)]);
        assert.deepEqual(winningPositions.split(',').map(Number), positions);
        assertDead(rows.map(row => [...row].map((cell, reel) =>
          cell === symbol ? 'aqtaq'[reel] : cell).join('')).join(';'), 5);
        total += win;
      } else {
        assertDead(r.matrix, 5);
        assert(!deadMatrices.has(r.matrix), 'Each dead spin must have a distinct matrix');
        if (previousDeadRows) {
          for (let reel = 0; reel < rows[0].length; reel++) {
            assert(rows.some((row, index) => row[reel] !== previousDeadRows[index][reel]),
              'Every reel must change between dead spins');
          }
        }
        deadMatrices.add(r.matrix);
        previousDeadRows = rows;
        assert.equal(r.win_amount, 0);
        assert.equal(r.payline_wins.details, '');
      }
      assert.equal(r.total_fs_win_amount, total);
      assert.equal(response.player.balance, n === 8 ? BALANCE + total : BALANCE);
      if (n < 8) assert.equal(response.next_round.spins_left, 8 - n);
      else {
        assert.equal(r.freespin_state, 1);
        assert.deepEqual(response.next_round, []);
      }
    }
    assert.equal(s.freeSpins, null);
    for (let n = 0; n < 10; n++) {
      const response = spin(s, {coin_value: 10, num_coins: 10});
      assertDead(response.current_round.matrix);
      assert.equal(response.current_round.spin_type, 'normal');
      assert.equal(response.current_round.win_amount, 0);
      assert.deepEqual(response.next_round, []);
      assert.equal(response.player.balance, BALANCE + total);
    }
  }
});
test('Bison defaults to source and sends preview scenarios to the selected slots host', async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function launch(query) {
    const first = await fetch(origin + '/start?game=bisonstampede' + query, {redirect: 'manual'});
    return fetch(new URL(first.headers.get('location'), origin), {redirect: 'manual'});
  }
  const source = new URL((await launch('')).headers.get('location'));
  assert.equal(source.pathname, '/playstudio-slotengine/gameLauncher.html');
  assert.equal(source.searchParams.get('env'), 'lcl');
  assert.equal(source.searchParams.get('apiUrl'), origin + '/bisonstampede');
  for (const [environment, host] of [['slots-live', 'http://localhost:82'], ['qa', 'https://slots-qa.play-studios.ai']]) {
    const response = await launch('&environment=' + environment + '&scenario=cash-pot-win');
    const url = new URL(response.headers.get('location'));
    assert.equal(url.origin + url.pathname, host + '/slots/gameLauncher.html');
    assert.equal(url.searchParams.get('scenario'), 'cash-pot-win');
    assert.equal(url.searchParams.get('token'), 'local-preview');
    assert.equal(url.searchParams.get('language'), 'en');
    assert.equal(url.searchParams.has('apiUrl'), false);
  }
  assert.equal((await launch('&environment=unknown')).status, 400);
});

test('Bison accepts the local LAN game origin on loopback and rejects unrelated origins', async t => {
  const os = require('node:os');
  t.mock.method(os, 'networkInterfaces', () => ({lan: [{address: '192.168.50.20'}]}));
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
  const api = `http://127.0.0.1:${server.address().port}/bisonstampede/api/auth/login`;
  const origin = 'http://192.168.50.20:82';
  const preflight = await fetch(api, {method: 'OPTIONS', headers: {
    Origin: origin, 'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'authorization,content-type'
  }});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.match(preflight.headers.get('access-control-allow-headers'), /authorization/i);
  const login = await fetch(api, {method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json'}, body: '{}'});
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('access-control-allow-origin'), origin);
  for (const other of ['http://192.168.50.21:82', 'http://192.168.50.20:8080', 'null']) {
    const denied = await fetch(api, {method: 'OPTIONS', headers: {Origin: other}});
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  }
});

test('HTTP launch, init, spin, acknowledgment, reset, CORS and isolation', async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
  const base = `http://127.0.0.1:${server.address().port}`;
  const launch = await fetch(base + '/start?game=seariches', {redirect: 'manual'});
  assert.equal(launch.status, 302);
  const target = new URL(launch.headers.get('location'));
  assert.equal(target.searchParams.get('game_name'), 'seariches');
  assert.equal(target.searchParams.get('apiUrl'), base);
  const token = target.searchParams.get('token');
  const send = (path, input) => fetch(base + path, {method: 'POST', headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(input)});
  assert.equal((await fetch(base + '/state')).status, 401);
  const preflight = await fetch(base + '/api/casino/legacy/slots/play', {method: 'OPTIONS', headers: {Origin: 'http://localhost:82'}});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:82');
  const api = '/api/casino/legacy/slots/play';
  const initialized = await (await send(api, {request_type: 1, game_name: 'seariches'})).json();
  assert.equal(initialized.game.game_id, 126);
  assert.equal(initialized.game.default_coin_value, '1000');
  assert.equal(Number(initialized.previous_round.coin_value) * Number(initialized.previous_round.num_coins), 10000);
  assertDead(initialized.previous_round.matrix);
  let response;
  for (let i = 0; i < 100; i++) {
    response = await (await send(api, {request_type: 2, game_name: 'seariches', coin_value: 10, num_coins: 10})).json();
    if (i === 0) assert.equal(response.next_round.spins_left, 8);
    else if (i <= 3) assert.equal(response.current_round.win_amount, [48000, 80, 100][i - 1]);
    else { assertDead(response.current_round.matrix, i <= 8 ? 5 : 4); assert.equal(response.current_round.win_amount, 0); }
  }
  assert.deepEqual(await (await send(api, {request_type: 5})).json(), response);
  const completed = await (await fetch(base + '/state', {headers: {Authorization: 'Bearer ' + token}})).json();
  assert.equal(completed.spinsLeft, 0);
  assert.equal(completed.totalWin, 48180);
  assert.equal(completed.balance, BALANCE + 48180);
  assert.equal((await send(api, {request_type: 6})).status, 400);
  assert.equal((await send(api, {request_type: 2, game_name: 'eyeofthereels'})).status, 400);
  assert.equal((await send(api, {request_type: 2, coin_value: 'bad'})).status, 400);
  assert.equal((await send(api, {request_type: 2, num_coins: -1})).status, 400);
  assert.equal((await send('/api/auth/v1/refreshToken', {})).status, 200);
  const fresh = await (await send(api, {request_type: 1})).json();
  assert.equal(fresh.previous_round.round_id, 90000000);
  assert.equal(fresh.player.balance, BALANCE);
  const replay = await (await send(api, {request_type: 2})).json();
  assert.equal(replay.next_round.spins_left, 8);
  const login = await (await fetch(base + '/api/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({username: 'second-player'})})).json();
  const state = await (await fetch(base + '/state', {headers: {Authorization: 'Bearer ' + login.data.access_token}})).json();
  assert.equal(state.spinIndex, 0);
});


test('HTTP Hold & Spin locks the scripted coins, collects once and returns to normal play', async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const launch = await fetch(origin + '/start?game=seariches&scenario=hns', {redirect: 'manual'});
  assert.equal(launch.status, 302);
  const token = new URL(launch.headers.get('location')).searchParams.get('token');
  const headers = {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'};
  async function play(request_type, coin_value = 75) {
    const response = await fetch(origin + '/api/casino/legacy/slots/play', {
      method: 'POST', headers, body: JSON.stringify({request_type, coin_value, num_coins: 10})
    });
    assert.equal(response.status, 200);
    return response.json();
  }

  assert.equal((await play(1)).game.game_name, 'seariches');
  const positions = matrix => [...matrix.replaceAll(';', '')]
    .flatMap((symbol, index) => symbol === 'c' ? [index] : []);
  const trigger = await play(2);
  assert.deepEqual(trigger.game, {game_id: 126, game_name: 'seariches'});
  assert.equal(trigger.previous_round, undefined);
  const initialPositions = [6, 8, 10, 12, 14, 15];
  assert.deepEqual(positions(trigger.current_round.matrix), initialPositions);
  assertDead(trigger.current_round.matrix.replaceAll('c', 't').split(';').map(row =>
    [...row].map((symbol, reel) => symbol === 't' ? 'aqtaq'[reel] : symbol).join('')).join(';'));
  assert.equal(trigger.next_round.type, 'holdnspin');
  const entry = trigger.current_round.bonus_games_won[0];
  assert.equal(entry.type, 'holdnspin');
  assert.equal(entry.hns_fs_count, 3);
  assert.equal(entry.bonus_game_id, 126004);
  assert.equal(entry.sub_game_id, 34);
  assert.equal(entry.coin_value, 75);
  assert.equal(entry.original_matrix, trigger.current_round.matrix);
  assert.deepEqual(entry.original_cor, entry.cor_info);
  assert.deepEqual(trigger.current_round.extra.cor_positions, entry.cor_info);
  const {_defer_award_persist: deferred, ...nextRound} = entry;
  assert.deepEqual(trigger.next_round, nextRound);
  assert.equal(deferred.details.id, trigger.current_round.round_id);
  assert.deepEqual(deferred.details.cor_positions, entry.cor_info);
  assert.equal(deferred.details.main_matrix.map(row => row.join('')).join(';'), entry.original_matrix);
  assert.equal(entry.hns_matrix.split(';').length, 5);
  assert.deepEqual(entry.cor_info, [initialPositions.map(index => index + 5), Array(6).fill(750)]);
  assert.deepEqual(positions(entry.hns_matrix), entry.cor_info[0]);
  let previous = entry.hns_matrix;
  let result;
  const landings = [[5, 7, 9], [24], [], [], []];
  const counters = [3, 3, 2, 1, 0];
  for (const [index, landed] of landings.entries()) {
    result = await play(2, 1000);
    assert.deepEqual(result.game, trigger.game);
    assert.equal(result.previous_round, undefined);
    const round = result.current_round;
    const hns = round.bonus_games_won[0];
    assert.equal(round.spin_type, 'respin');
    assert.equal(round.coin_value, undefined);
    assert.deepEqual(Object.keys(round).sort(), [
      'round_id', 'matrix', 'payline_wins', 'win_amount', 'screen_wins', 'parent_type',
      'extra', 'multipliers', 'cluster_wins', 'bonus_games_won', 'payline_win_amount',
      'spin_type', 'extra_info', 'total_fs_win_amount', ...(index === 4 ? ['respin_state'] : [])
    ].sort());
    assert.deepEqual(Object.keys(hns).sort(), [
      'type', 'bonus_game_id', 'sub_game_id', 'curren_rows', 'new_rows', 'hns_fs_count',
      'hns_matrix', 'hns_matrix_old', 'original_matrix', 'cor_info', 'original_cor',
      'coin_value', 'parent_type'
    ].sort());
    assert.equal(hns.hns_fs_count, counters[index]);
    assert.equal(hns.hns_matrix_old, previous);
    assert.equal(hns.hns_matrix.split(';').length, 5);
    assert.equal(hns.hns_matrix.split(';').slice(1).join(';'), round.matrix);
    assert.equal(hns.bonus_game_id, trigger.current_round.round_id + 1);
    assert.equal(hns.coin_value, '75.00');
    assert.equal(hns.original_matrix, entry.original_matrix);
    assert.deepEqual(hns.original_cor, entry.cor_info);
    assert.deepEqual(round.extra.cor_positions, entry.cor_info);
    const before = positions(previous);
    const after = positions(hns.hns_matrix);
    assert(before.every(position => after.includes(position)));
    assert.deepEqual(after.filter(position => !before.includes(position)), landed);
    const [ids, values] = hns.cor_info;
    assert.deepEqual([...ids].sort((a, b) => a - b), after);
    if (index >= 1) assert.equal(values[ids.indexOf(24)], 750000);
    if (index < 4) {
      assert.equal(round.win_amount, 0);
      assert.equal(result.player.balance, BALANCE);
      assert.deepEqual(result.next_round, hns);
      assert.equal(result.next_round.hns_fs_count, counters[index]);
      assert.equal(round.total_fs_win_amount, 0);
    }
    previous = hns.hns_matrix;
  }

  assert.deepEqual(result.next_round, []);
  assert.equal(result.current_round.win_amount, 1015 * 750);
  assert.equal(result.current_round.total_fs_win_amount, result.current_round.win_amount);
  assert.equal(result.current_round.respin_state, 1);
  assert.equal(result.current_round.payline_win_amount, 0);
  assert.equal(result.player.balance, BALANCE + 1015 * 750);
  assert.deepEqual(await play(5), result);
  const normal = await play(2);
  assertDead(normal.current_round.matrix);
  assert.equal(normal.player.balance, result.player.balance);
  assert.deepEqual(normal.next_round, []);
  assert.deepEqual(normal.current_round.bonus_games_won, []);
  await play(1);
  assert.deepEqual(positions((await play(2)).current_round.matrix), initialPositions);
});

test('local Seariches source loads completely and parses mock init/spins', t => {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
  const engine = path.join(__dirname, '../playstudio-slotengine');
  if (!fs.existsSync(engine)) return t.skip('Optional integration check requires sibling slot engine');
  const c = {console, ViewContainer: function () {}, _mediator: {publish() {}},
    _viewInfoUtil: {}, coreApp: {gameModel: {isFreeSpinActive: () => false, getCoinValue: () => 10,
      getCoinArray: () => [10, 20, 50, 75, 100, 200, 500, 1000]}, gameController: {}}, pixiLib: {countDecimals: () => 0}};
  vm.createContext(c);
  for (const file of ['app/games/seariches/src/configs/GameConfig.js', 'app/games/seariches/src/configs/ReelViewUIConfig.js',
    'app/slot/models/PanelModel.js', 'app/slot/models/FreeSpinModel.js', 'app/slot/models/SpinData.js', 'app/games/seariches/src/model/GData.js',
    'app/slot/views/ReelView.js', 'app/games/seariches/src/views/GReelView.js',
    'app/games/seariches/src/views/RespinView.js']) {
    vm.runInContext(fs.readFileSync(path.join(engine, file), 'utf8'), c, {filename: file});
  }
  assert.equal(typeof c.ReelView.prototype.updateReelViewOnPersistance, 'function');
  c._ps.GameConfig.ReelViewUiConfig = c._ps.ReelViewUiConfig;
  const s = createSession(), data = new c.SpinData(), freeSpins = new c.FreeSpinModel();
  c.coreApp.gameModel.isFreeSpinActive = () => freeSpins.isFreeSpinActive;
  c.coreApp.gameModel.spinData = data;
  c.coreApp.gameModel.obj = init(s); data.saveInitData(c.coreApp.gameModel.obj);
  for (let i = 0; i < 100; i++) {
    const response = spin(s, {coin_value: 10, num_coins: 10});
    c.coreApp.gameModel.obj = response; data.saveSpinData(response); freeSpins.saveSpinData(response);
    assert.equal(data.isRespinActive, false);
    assert.equal(data.anticipatingScatterCount, i === 0 ? 3 : 0);
    assert.equal(data.reels.length, 5);
    assert.equal(data.reelGrowthInfo.new_rows, i > 0 && i < 8 ? '5' : '4');
    assert.equal(freeSpins.remainingFreeSpins, Math.max(8 - i, 0));
    if (i === 0) assert.equal(freeSpins.isFreeSpinTriggered, true);
    if (i === 1) {
      assert.equal(data.totalLineWins.length, 1);
      assert.equal(Number(data.totalLineWins[0].win), 48000);
      assert(data.totalWin >= 100 * c._ps.GameConfig.specialWins.bigWin.multiplier);
    }
    if (i === 8) {
      assert.equal(freeSpins.isFreeSpinEnded, true);
      assert.equal(freeSpins.isFreeSpinActive, false);
      assert.equal(freeSpins.getFreeSpinTotalWin(), 48180);
    }
  }
  const wildSession = createSession('wild-model', 'wild-multiplier');
  const wildResult = spin(wildSession, {coin_value: 75});
  c.coreApp.gameModel.obj = wildResult;
  data.saveSpinData(wildResult);
  assert.equal(data.totalWin, 7500);
  assert.equal(data.totalLineWins.length, 2);
  assert(data.totalLineWins.every(way => Number(way.win) === 3750));
  assert.equal(data.totalLineWins.reduce((total, way) => total + Number(way.win), 0), data.totalWin);
  const wildCell = data.coinIndicesSpecialWild[0];
  assert.equal(data.coinValuesSpecialWild[0], 5);
  assert.equal(data.reels[wildCell % 5][Math.floor(wildCell / 5)], 'x');
  assert.deepEqual(Array.from(data.totalLineWins, way => Array.from(way.pos)), [
    ['5', '16', '12', '18'], ['20', '16', '12', '18']
  ]);
  assert.equal(wildResult.player.balance, BALANCE + 7500);
  const nextBase = spin(wildSession, {});
  assertDead(nextBase.current_round.matrix);
  assert.equal(nextBase.player.balance, wildResult.player.balance);
  const hnsSession = createSession('hns-model', 'hns');
  const hnsView = new c.RespinView();
  const panel = new c.PanelModel();
  panel.saveInitData(init(hnsSession));
  assert.equal(panel.getTotalBet(), 10000);
  panel.setBetIndex(3);
  assert.equal(panel.getTotalBet(), 750);
  const hnsRounds = [3, 3, 3, 2, 1, 0];
  for (const [i, count] of hnsRounds.entries()) {
    const response = spin(hnsSession, {coin_value: panel.getCoinValue()});
    panel.saveInitData(response);
    assert.equal(panel.getTotalBet(), 750, 'HNS must retain the selected bet from the panel');
    c.coreApp.gameModel.obj = response;
    data.saveSpinData(response);
    freeSpins.saveSpinData(response);
    assert.equal(data.isRespinActive, count > 0);
    assert.equal(data.isRespinTriggered, false);
    assert.equal(data.hnsInfo.hns_fs_count, count);
    const hnsGrid = hnsView.getMatrixToHandleRespinsView();
    assert.equal(hnsGrid.length, 5);
    assert(hnsGrid.every(column => column.length === 5));
    for (const id of data.hnsInfo.cor_info[0]) assert.equal(hnsGrid[id % 5][Math.floor(id / 5)], 'c');
    assert.equal(freeSpins.isFreeSpinActive, false);
  }
  c.coreApp.gameModel.getTotalBet = () => panel.getTotalBet();
  const [ids, values] = data.hnsInfo.cor_info;
  assert.equal(hnsView.checkJPWin(values[ids.indexOf(24)] / 100, false), 'grandStart');
});

test('shared /start chooser launches both games on their respective mock APIs', async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const chooser = await fetch(origin + '/start');
  assert.equal(chooser.status, 200);
  const html = await chooser.text();
  assert.match(html, /name="game" value="seariches"/);
  assert.match(html, /name="game" value="eyeofthereels"/);
  assert.equal([...html.matchAll(/name="scenario" value="pfs"/g)].length, 2);
  assert.match(html, /name="scenario" value="stuck-issue"/);
  assert.equal([...html.matchAll(/<select name="language">/g)].length, 2);
  assert.equal([...html.matchAll(/<option value="es_es" selected>/g)].length, 2);
  for (const game of ['seariches', 'eyeofthereels']) {
    for (const [language, expected] of [[null, 'es_es'], ['fr', 'fr'], ['unknown', 'es_es']]) {
      const params = new URLSearchParams({game, scenario: 'normal'});
      if (language !== null) params.set('language', language);
      let response = await fetch(origin + '/start?' + params, {redirect: 'manual'});
      if (game === 'eyeofthereels') {
        response = await fetch(origin + response.headers.get('location'), {redirect: 'manual'});
      }
      assert.equal(response.status, 302);
      const launch = new URL(response.headers.get('location'));
      assert.equal(launch.searchParams.get('game_name'), game);
      assert.equal(launch.searchParams.get('language'), expected);
    }
  }
  assert.equal((await fetch(origin + '/start?game=invalid')).status, 400);
  const select = await fetch(origin + '/start?game=eyeofthereels', {redirect: 'manual'});
  assert.equal(select.headers.get('location'), '/eyeofthereels/start');
  const eyeLaunch = await fetch(origin + '/eyeofthereels/start', {redirect: 'manual'});
  const target = new URL(eyeLaunch.headers.get('location'));
  assert.equal(target.hostname, '127.0.0.1');
  assert.equal(target.searchParams.get('game_name'), 'eyeofthereels');
  assert.equal(target.searchParams.get('language'), 'es_es');
  assert.equal(target.searchParams.get('apiUrl'), origin + '/eyeofthereels');
  const token = target.searchParams.get('token');
  const headers = {Authorization: 'Bearer ' + token, 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'http://127.0.0.1:82'};
  const play = input => fetch(origin + '/eyeofthereels/api/casino/legacy/slots/play', {method: 'POST', headers, body: new URLSearchParams(input)});
  const initResponse = await play({request_type: 1});
  assert.equal(initResponse.headers.get('access-control-allow-origin'), 'http://127.0.0.1:82');
  assert.equal((await initResponse.json()).game.game_name, 'eyeofthereels');
  const firstSpin = await (await play({request_type: 2, coin_value: 10, num_coins: 10})).json();
  assert.equal(firstSpin.game.game_name, 'eyeofthereels');
  const ack = await (await play({request_type: 5})).json();
  assert.deepEqual(ack, firstSpin);
  const wrongApi = await fetch(origin + '/state', {headers: {Authorization: 'Bearer ' + token}});
  assert.equal(wrongApi.status, 401, 'Eye token must not authorize a Seariches session');

  const wildLaunch = await fetch(origin + '/start?game=seariches&scenario=wild-multiplier', {redirect: 'manual'});
  assert.equal(wildLaunch.status, 302);
  const wildToken = new URL(wildLaunch.headers.get('location')).searchParams.get('token');
  const playWild = request_type => fetch(origin + '/api/casino/legacy/slots/play', {
    method: 'POST', headers: {...headers, Authorization: 'Bearer ' + wildToken},
    body: new URLSearchParams({request_type})
  });
  assert.equal((await playWild(1)).status, 200);
  const wild = await (await playWild(2)).json();
  assert.deepEqual(wild.current_round.extra.spw_positions, [[12], [5]]);
  assert.equal(wild.current_round.win_amount, 100000);
  assert.equal(wild.current_round.payline_win_amount, 100000);
  assert.equal(wild.current_round.payline_wins.details, '1:50000:11110:4:mmxm:0,11,7,13;2:50000:11110:4:mmxm:15,11,7,13');
  assert.deepEqual(wild.current_round.multipliers, []);
  assert.deepEqual(wild.current_round.screen_wins, {});
  assert.equal(wild.current_round.parent_type, '');
  assert.deepEqual(wild.next_round, []);
  assert.deepEqual(await (await playWild(5)).json(), wild);

  const selectedFlows = ['freespins', 'hns', 'lock-and-respin', 'mystery-multiplier', 'symbol-upgrade', 'random-wilds', 'expanding-wilds'];
  const players = await Promise.all(selectedFlows.map(async scenario => {
    const selected = await fetch(origin + '/start?game=eyeofthereels&scenario=' + scenario, {redirect: 'manual'});
    assert.equal(selected.headers.get('location'), '/eyeofthereels/start?scenario=' + scenario);
    const launched = await fetch(origin + selected.headers.get('location'), {redirect: 'manual'});
    assert.equal(launched.status, 302);
    const selectedToken = new URL(launched.headers.get('location')).searchParams.get('token');
    const send = (path, body) => fetch(origin + '/eyeofthereels' + path, {
      method: 'POST', headers: {...headers, Authorization: 'Bearer ' + selectedToken},
      body: new URLSearchParams(body)
    });
    assert.equal((await send('/game/launch/111030001', {gameName: 'eyeofthereels'})).status, 200);
    assert.equal((await send('/api/casino/legacy/slots/play', {request_type: 1})).status, 200);
    return send;
  }));
  const selectedSpins = await Promise.all(players.map(async send =>
    (await send('/api/casino/legacy/slots/play', {request_type: 2})).json()));
  assert.equal(selectedSpins[0].next_round.type, 'freespins');
  assert.equal(selectedSpins[1].next_round.type, 'holdnspin');
  assert.equal(selectedSpins[2].current_round.lock_and_respin.lars_count, 2);
  assert.equal(selectedSpins[3].next_round.type, 'basefeature');
  for (const i of [4, 5]) {
    assert.equal(selectedSpins[i].next_round.details.feature, i === 4 ? 'F3' : 'F4');
    const result = await (await players[i]('/api/casino/legacy/slots/play', {request_type: 2})).json();
    assert.equal(result.current_round.lock_and_respin.lars_count, 1);
    assert.equal(result.current_round.win_amount, i === 4 ? 30000 : 50000);
  }
  assert.equal(selectedSpins[6].next_round.details.feature, 'F2');
  const expanding = await (await players[6]('/api/casino/legacy/slots/play', {request_type: 2})).json();
  assert.equal(expanding.current_round.win_amount, 195000);
  assert.equal(expanding.current_round.lock_and_respin.lars_count, 1);
  assert.deepEqual(await (await players[6]('/api/casino/legacy/slots/play', {request_type: 5})).json(), expanding);
  const mystery = await (await players[3]('/api/casino/legacy/slots/play', {request_type: 2})).json();
  assert.equal(mystery.current_round.base_features_info.feature_details.myst_multiplier, 5);
  assert.equal(mystery.current_round.lock_and_respin.lars_count, 1);
  assert.equal(mystery.current_round.win_amount, 50000);
  assert.deepEqual(await (await players[3]('/api/casino/legacy/slots/play', {request_type: 5})).json(), mystery);

  assert.equal((await fetch(origin + '/eyeofthereels/start?scenario=invalid')).status, 400);
  assert.equal((await fetch(origin + '/start?game=seariches&scenario=lock-and-respin')).status, 400);
});

test('All EOR pot-feature respins refresh unlocked regular cells and keep their wins', () => {
  const symbolFeature = require('./eyeofthereels/sequences/symbol-features');
  const mystery = require('./eyeofthereels/sequences/mystery-multiplier');
  const {evaluate} = require('./eyeofthereels/payouts');
  for (const name of ['mystery-multiplier', 'expanding-wilds', 'symbol-upgrade', 'random-wilds']) {
    for (let run = 0; run < 30; run++) {
      const play = name === 'mystery-multiplier' ? mystery : symbolFeature(name);
      const session = {balance:100000};
      play(session, {coin_value:10,num_coins:10});
      const result = play(session, {coin_value:10,num_coins:10});
      const frames = result.current_round.lock_and_respin.lars_matrices;
      const before = [...frames[0].matrix.replaceAll(';','')];
      const after = [...frames[1].matrix.replaceAll(';','')];
      const locked = frames[0].locked_positions;
      before.forEach((symbol, position) => {
        if (locked.includes(String(position))) assert.equal(after[position], symbol, name);
        else assert.notEqual(after[position], symbol, name + ' unlocked cell ' + position);
      });
      const signature = matrix => evaluate(matrix, 10).wins
        .filter(win => name !== 'random-wilds' || win.line === 13)
        .map(win => [win.line, win.amount, win.positions]);
      assert.deepEqual(signature(frames[1].matrix), signature(frames[0].matrix), name);
      const normal = play(session, {coin_value:10,num_coins:10});
      assert.equal(normal.current_round.lock_and_respin.lars_active, false);
      assert.notEqual(normal.current_round.matrix, frames[1].matrix);
      assert.equal(evaluate(normal.current_round.matrix,10).total,0);
    }
  }
});

test('Every paid spin after every EOR pot feature changes all 20 symbols', () => {
  const createFeature = require('./eyeofthereels/sequences/symbol-features');
  const mystery = require('./eyeofthereels/sequences/mystery-multiplier');
  const {evaluate} = require('./eyeofthereels/payouts');
  for (const name of ['mystery-multiplier','expanding-wilds','symbol-upgrade','random-wilds']) {
    const play = name === 'mystery-multiplier' ? mystery : createFeature(name);
    const session = {balance:1000000};
    const input = {coin_value:10,num_coins:10};
    play(session,input);
    let previous = play(session,input).current_round.matrix.replaceAll(';','');
    for (let spin=0;spin<100;spin++) {
      const response=play(session,input);
      const round=response.current_round;
      const current=round.matrix.replaceAll(';','');
      assert.equal(current.includes('w'),false,name+' must not carry Wilds into a normal spin');
      assert.deepEqual(round.multipliers,[]);
      for (let cell=0;cell<20;cell++) assert.notEqual(current[cell],previous[cell],name+' spin '+spin+' cell '+cell);
      assert.equal(evaluate(round.matrix,10).total,0);
      assert.equal(round.lock_and_respin.lars_active,false);
      assert.equal(round.base_features_info,undefined);
      assert.equal(round.triggered_feature,undefined);
      assert.deepEqual(round.bonus_games_won,[]);
      assert.deepEqual(response.next_round,[]);
      previous=current;
    }
  }
});

test('normal rounds and each win preset launch with the expected payout', async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const scenarios = {
    seariches: {normal: 0, 'regular-win': 0.8, 'medium-win': 12, 'big-win': 22.5, 'super-big-win': 30, 'mega-win': 40},
    eyeofthereels: {normal: 0, tier1: 1, tier2: 9, tier3: 14, tier4: 17, 'big-win': 27, 'super-big-win': 43, 'mega-win': 64}
  };
  const chooser = await (await fetch(origin + '/start')).text();
  const forms = [...chooser.matchAll(/<form\b[\s\S]*?<\/form>/g)].map(match => match[0]);
  for (const [game, presets] of Object.entries(scenarios)) {
    const form = forms.find(html => html.includes(`name="game" value="${game}"`));
    for (const section of ['Normal Rounds', 'Features', 'Wins', 'PFS Scenarios']) {
      assert.ok(form.includes(`<legend>${section}</legend>`), `${game} has ${section}`);
    }
    for (const [scenario, ratio] of Object.entries(presets)) {
      assert.ok(form.includes(`name="scenario" value="${scenario}"`), `${game}/${scenario} is in the chooser`);
      let launch = await fetch(`${origin}/start?game=${game}&scenario=${scenario}`, {redirect: 'manual'});
      if (game === 'eyeofthereels') {
        launch = await fetch(origin + launch.headers.get('location'), {redirect: 'manual'});
      }
      assert.equal(launch.status, 302);
      const target = new URL(launch.headers.get('location'));
      const api = target.searchParams.get('apiUrl');
      const headers = {Authorization: 'Bearer ' + target.searchParams.get('token')};
      const post = (path, body = {}) => fetch(api + path, {
        method: 'POST', headers, body: new URLSearchParams(body)
      });
      const play = request_type => post('/api/casino/legacy/slots/play', {request_type, coin_value: 75, num_coins: 10});
      assert.equal((await play(1)).status, 200);
      for (const expected of [ratio, 0]) {
        const response = await play(2);
        assert.equal(response.status, 200);
        const {current_round: round, next_round: next} = await response.json();
        assert.equal(round.spin_type, 'normal');
        assert.equal(round.win_amount, expected * 750, `${game}/${scenario}`);
        assert.equal(round.payline_win_amount, round.win_amount);
        const lineTotal = round.payline_wins.details.split(';').filter(Boolean)
          .reduce((sum, line) => sum + Number(line.split(':')[1]), 0);
        assert.equal(lineTotal, round.win_amount);
        const lars = round.lock_and_respin;
        if (game === 'eyeofthereels' && expected > 0) {
          const {evaluate} = require('./eyeofthereels/payouts');
          const payout = evaluate(round.matrix, 75);
          const locks = [...new Set(payout.wins.flatMap(win => win.positions))]
            .sort((a, b) => a - b).map(String);
          assert.equal(lars.lars_active, true);
          assert.equal(lars.lars_count, 1);
          assert.deepEqual(Object.keys(lars.lars_matrices), ['0', '1']);
          const {0: landing, 1: final} = lars.lars_matrices;
          assert.equal(final.matrix, round.matrix);
          assert.equal(round.payline_wins.details, payout.details);
          assert.equal(evaluate(landing.matrix, 75).total, round.win_amount);
          assert.deepEqual(landing.locked_positions, locks);
          assert.deepEqual(final.locked_positions, locks);
          const landingCells = landing.matrix.replaceAll(';', '');
          const finalCells = final.matrix.replaceAll(';', '');
          assert.ok(locks.length > 0 && locks.length < finalCells.length);
          for (let position = 0; position < finalCells.length; position++) {
            assert.equal(landingCells[position] === finalCells[position], locks.includes(String(position)));
          }
        } else {
          assert.equal(lars.lars_active, false);
        }
        assert.deepEqual(round.bonus_games_won, []);
        assert.deepEqual(next, []);
      }
      assert.equal((await post('/reset')).status, 200);
      const reset = await (await play(2)).json();
      assert.equal(reset.current_round.win_amount, ratio * 750);
    }
  }
});
