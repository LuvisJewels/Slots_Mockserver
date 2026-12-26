'use strict';
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { createServer } = require('./server');

(async () => {
  const server = createServer().listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const root = 'http://127.0.0.1:' + server.address().port;
    for (const [game, gameId, credits] of [['eyeofthereels', 111030001, 10], ['seariches', 126, 10]]) {
      let launch = await fetch(root + '/start?game=' + game + '&scenario=pfs', {redirect: 'manual'});
      if (game === 'eyeofthereels') launch = await fetch(new URL(launch.headers.get('location'), root), {redirect: 'manual'});
      const target = new URL(launch.headers.get('location'));
      assert(!target.searchParams.has('mockPfs'));
      const base = target.searchParams.get('apiUrl');
      const headers = {Authorization: 'Bearer ' + target.searchParams.get('token'), 'Content-Type': 'application/x-www-form-urlencoded'};
      const request = async (path, input, status = 200) => {
        const response = await fetch(base + path, {method: 'POST', headers, body: new URLSearchParams(input)});
        const data = await response.json();
        assert.equal(response.status, status, JSON.stringify(data));
        return data;
      };
      const play = (fields, status) => request('/api/casino/legacy/slots/play', {game_id: gameId, ...fields}, status);
      const init = (amountType = 1) => play({request_type: 1, amount_type: amountType});
      const state = (response) => {
        assert.equal(response.pfs_info.schema_version, 1);
        assert.equal(response.pfs_info.lookup_status, 'OK');
        assert.equal(response.pfs_info.game_id, gameId);
        return response.pfs_info.awards[0];
      };
      const offer = state(await init());
      assert.equal(offer.status, 'ALLOCATED');
      assert.equal(offer.remaining_spins, credits);
      assert.equal(offer.playable_spins, 0);
      const action = (name, version, fields = {}, code) => play({
        request_type: 1, action: name, award_id: offer.award_id,
        request_id: randomUUID(), expected_state_version: version, ...fields
      }, code);
      const acceptanceId = randomUUID();
      const accepted = await action('ACCEPT', offer.state_version, {request_id: acceptanceId});
      assert.equal(accepted.action_result, 'APPLIED');
      assert.equal(accepted.award.status, 'ACTIVE');
      assert.equal(accepted.award.used_spins, 0);
      assert.deepEqual(await action('ACCEPT', offer.state_version, {request_id: acceptanceId}), accepted);
      assert.equal((await action('ACKNOWLEDGE_COMPLETION', offer.state_version,
        {request_id: acceptanceId}, 409)).error.code, 'PFS_REQUEST_CONFLICT');
      assert.equal((await action('ACCEPT', offer.state_version, {}, 409)).error.code, 'PFS_STALE_VERSION');
      assert.equal((await action('ACKNOWLEDGE_COMPLETION', accepted.award.state_version, {}, 409)).error.code,
        'PFS_INVALID_TRANSITION');
      assert.equal((await action('ACCEPT', offer.state_version, {award_id: randomUUID()}, 404)).award, undefined);
      const cash = await play({request_type: 2, amount_type: 1, coin_value: 10, num_coins: 10});
      assert.equal(state(cash).used_spins, 0);
      assert.equal(state(cash).total_win_minor, 0);
      let award = state(await init());
      for (let i = 0; i < credits; i++) {
        const round = await play({request_type: 2, amount_type: 3, coin_value: 10, num_coins: 10});
        award = state(round);
        assert(award.in_progress);
        assert.equal(award.used_spins, i + 1);
        assert.equal(award.remaining_spins, credits - i - 1);
        assert.equal((await init()).current_round.round_id, round.current_round.round_id);
        await delay(1650);
        award = state(await init(3));
      }
      assert.equal(award.status, 'COMPLETED');
      const acknowledgement = await action('ACKNOWLEDGE_COMPLETION', award.state_version);
      assert(acknowledgement.award.completion_acknowledged);
      assert.equal(acknowledgement.award.total_win_minor, award.total_win_minor);
      assert.equal(state(await play({request_type: 2, amount_type: 1})).used_spins, credits);
      const realNow = Date.now;
      let offset = 0;
      Date.now = () => realNow() + offset;
      try {
        const openScenario = async (scenario) => {
          let response = await fetch(root + '/start?game=' + game + '&scenario=' + scenario, {redirect:'manual'});
          if (game === 'eyeofthereels') {
            response = await fetch(new URL(response.headers.get('location'), root), {redirect:'manual'});
          }
          const launch = new URL(response.headers.get('location'));
          headers.Authorization = 'Bearer ' + launch.searchParams.get('token');
        };
        const command = (name, current, requestId = randomUUID(), status) => play({
          request_type: name === 'ACCEPT' ? 8 : 9, amount_type: 1, action: name, award_id: current.award_id,
          request_id: requestId, expected_state_version: current.state_version
        }, status);
        const cashSpin = () => play({request_type: 2, amount_type: 1, coin_value: 10, num_coins: 10});
        const promoSpin = () => play({request_type: 2, amount_type: 3, coin_value: 10, num_coins: 10});
        const settle = async () => { offset += 1700; return state(await init(3)); };

        const features = game === 'seariches' ? ['freespins', 'hns', 'wild-multiplier'] :
          ['freespins', 'hns', 'lock-and-respin', 'mystery-multiplier', 'expanding-wilds', 'symbol-upgrade', 'random-wilds'];
        for (const feature of features) {
          await openScenario('pfs-' + feature);
          const initial = await init();
          const offer = state(initial);
          await command('ACCEPT', offer);
          const spin = {request_type: 2, amount_type: 1, coin_value: 10, num_coins: 10};
          const trigger = {...spin, award_id: offer.award_id, request_id: randomUUID()};
          let round = await play(trigger);
          assert.deepEqual(await play(trigger), round);
          if (feature === 'freespins') assert.equal(round.next_round.type, 'freespins');
          else if (feature === 'hns') assert.equal(round.next_round.type, 'holdnspin');
          else if (feature === 'lock-and-respin') assert(round.current_round.lock_and_respin.lars_active);
          else if (feature === 'wild-multiplier') assert(round.current_round.win_amount > 0);
          else {
            assert.equal(round.next_round.type, 'basefeature');
            assert.equal(round.current_round.triggered_feature, 'F' + (features.indexOf(feature) - 2));
          }
          let win = 0;
          for (let step = 0; ; step++) {
            assert(step < 60, feature);
            assert.equal(state(round).remaining_spins, 9);
            assert.equal(state(round).used_spins, 1);
            assert.equal(round.player.balance, initial.player.balance);
            win += round.current_round.win_amount;
            if (!round.next_round.type) break;
            offset += 2000;
            const recovery = await init(3);
            assert(state(recovery).in_progress);
            assert.equal(recovery.current_round.round_id, round.current_round.round_id);
            assert.equal(state(recovery).playable_spins, 0);
            await play({...trigger, request_id: randomUUID()}, 409);
            const continuation = {...spin, request_id: randomUUID()};
            round = await play(continuation);
            assert.deepEqual(await play(continuation), round);
          }
          offset += 2000;
          const settled = await init(3);
          assert.equal(state(settled).total_win_minor, win);
          assert.equal(state(settled).playable_spins, 9);
          assert.equal(settled.player.balance, initial.player.balance + win);
          for (let remaining = 8; remaining >= 0; remaining--) {
            const next = await play({...trigger, request_id: randomUUID()});
            assert.equal(state(next).remaining_spins, remaining);
            assert.deepEqual(next.next_round, []);
            award = await settle();
          }
          assert.equal(award.status, 'COMPLETED');
          assert((await command('ACKNOWLEDGE_COMPLETION', award)).award.completion_acknowledged);
        }

        const winScenarios = [
          ['pfs-no-wins', [], []],
          ['pfs-last-spin-win', [10], []],
          ['pfs-multiple-wins', [1, 3, 4, 7, 10], []],
          ['pfs-feature-wins', [2, 5, 6, 10], [2, 10]]
        ];
        for (const [scenario, wins, features] of winScenarios) {
          await openScenario(scenario);
          const launchState = await init();
          const balance = launchState.player.balance;
          await command('ACCEPT', state(launchState));
          let cumulative = 0;
          for (let roundNumber = 1; roundNumber <= 10; roundNumber++) {
            const result = await promoSpin();
            const round = result.current_round;
            const feature = game === 'eyeofthereels' ? round.lock_and_respin?.lars_active :
              round.extra?.spw_positions?.length > 0;
            assert.equal(round.win_amount > 0, wins.includes(roundNumber), scenario + ' win at ' + roundNumber);
            assert.equal(Boolean(feature), features.includes(roundNumber), scenario + ' feature at ' + roundNumber);
            assert.equal(state(result).used_spins, roundNumber);
            assert.equal(result.player.balance, balance + cumulative);
            cumulative += Math.round(round.win_amount);
            award = await settle();
            assert.equal(award.total_win_minor, cumulative);
          }
          assert.equal(award.status, 'COMPLETED');
          assert.equal(award.remaining_spins, 0);
          assert.equal((await command('ACKNOWLEDGE_COMPLETION', award)).award.total_win_minor, cumulative);
        }

        await openScenario('pfs-midgame');
        assert.equal((await init()).pfs_info, undefined);
        assert.equal((await cashSpin()).pfs_info, undefined);
        const midgame = await cashSpin();
        assert(midgame.current_round.round_id);
        assert.equal(state(midgame).status, 'ALLOCATED');
        assert.equal(state(await init()).award_id, state(midgame).award_id);

        await openScenario('pfs-queue');
        const queued = (await init()).pfs_info.awards;
        assert.equal(queued.length, 2);
        assert(queued[0].allocated_at < queued[1].allocated_at);
        await command('ACCEPT', queued[0]);
        for (let i = 0; i < 10; i++) { await promoSpin(); award = await settle(); }
        assert.equal(award.status, 'COMPLETED');
        await command('ACKNOWLEDGE_COMPLETION', award);
        const next = state(await init(3));
        assert.equal(next.award_id, queued[1].award_id);
        assert.equal(next.status, 'ALLOCATED');
        assert.equal(next.total_win_minor, 0);
        assert.equal(next.remaining_spins, 10);

        await openScenario('pfs-expiry');
        const expiring = state(await init());
        await command('ACCEPT', expiring);
        await promoSpin();
        offset += 45_001;
        const expired = state(await init(3));
        assert.equal(expired.status, 'EXPIRED');
        assert.equal(expired.used_spins, 1);
        assert.equal(expired.forfeited_spins, 9);
        assert.equal(expired.playable_spins, 0);
        assert.equal((await command('ACKNOWLEDGE_COMPLETION', expired)).award.completion_acknowledged, true);

        await openScenario('pfs-expired-offer');
        const expiredOffer = state(await init());
        assert.equal(expiredOffer.status, 'EXPIRED');
        assert.equal(expiredOffer.accepted, false);

        await openScenario('pfs-cancel');
        await command('ACCEPT', state(await init()));
        for (let i = 0; i < 2; i++) { await promoSpin(); award = await settle(); }
        assert.equal(award.status, 'FORFEITED');
        assert.equal(award.forfeited_spins, 8);

        const acceptanceErrors = [
          ['invalid-request', 400, 'PFS_INVALID_REQUEST'],
          ['auth-required', 401, 'PFS_AUTH_REQUIRED'],
          ['award-not-found', 404, 'PFS_AWARD_NOT_FOUND'],
          ['invalid-transition', 409, 'PFS_INVALID_TRANSITION'],
          ['request-conflict', 409, 'PFS_REQUEST_CONFLICT'],
          ['stale-version', 409, 'PFS_STALE_VERSION']
        ];
        for (const [scenario, status, code] of acceptanceErrors) {
          await openScenario('pfs-error-' + scenario);
          const allocated = state(await init());
          const failure = await command('ACCEPT', allocated, randomUUID(), status);
          assert.equal(failure.success, false);
          assert.equal(failure.error.code, code);
          const current = state(await init());
          assert.equal(current.status, 'ALLOCATED');
          assert.equal(current.used_spins, 0);
          if (scenario === 'stale-version') {
            assert.equal(failure.award.state_version, allocated.state_version + 1);
            assert.equal((await command('ACCEPT', current)).award.status, 'ACTIVE');
          } else {
            assert.equal(failure.award, undefined);
            assert.equal(current.state_version, allocated.state_version);
          }
        }

        await openScenario('pfs-error-expired-spin');
        await command('ACCEPT', state(await init()));
        const expiredSpin = await play({request_type: 2, amount_type: 3}, 409);
        assert.equal(expiredSpin.error.code, 'PFS_INVALID_TRANSITION');
        assert.equal(expiredSpin.award.status, 'EXPIRED');
        assert.equal(expiredSpin.award.total_spins, 10);
        assert.equal(expiredSpin.award.forfeited_spins, 10);
        assert.equal(expiredSpin.award.used_spins, 0);
        assert.equal(expiredSpin.award.total_win_minor, 0);
        assert.equal(expiredSpin.award.currency, 'EUR');
        assert.equal(expiredSpin.award.playable_spins, 0);
        assert.equal(expiredSpin.award.completion_acknowledgement_required, false);
        assert(Number.isSafeInteger(expiredSpin.player.balance));
        assert.equal(state(await cashSpin()).completion_acknowledgement_required, false);
        assert.equal(expiredSpin.current_round, undefined);

        await openScenario('pfs-timeout');
        const interrupted = state(await init());
        const replayId = randomUUID();
        await command('ACCEPT', interrupted, replayId, 503);
        const replay = await command('ACCEPT', interrupted, replayId);
        assert.equal(replay.award.status, 'ACTIVE');
        assert.equal(replay.award.state_version, interrupted.state_version + 1);
      } finally {
        Date.now = realNow;
      }
      console.log(game + ' promotional HTTP flow passed');
    }
  } finally {
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
