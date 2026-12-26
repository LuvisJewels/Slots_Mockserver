'use strict';

const { randomUUID } = require('node:crypto');
const SETTLEMENT_DELAY = 1600;

const ACTION_ERROR_SCENARIOS = Object.freeze({
  'pfs-error-invalid-request': {status:400, code:'PFS_INVALID_REQUEST', message:'Invalid promotional player action.'},
  'pfs-error-auth-required': {status:401, code:'PFS_AUTH_REQUIRED', message:'The player session has expired.'},
  'pfs-error-award-not-found': {status:404, code:'PFS_AWARD_NOT_FOUND', message:'Award not found.'},
  'pfs-error-invalid-transition': {status:409, code:'PFS_INVALID_TRANSITION', message:'Action is unavailable for this award.'},
  'pfs-error-request-conflict': {status:409, code:'PFS_REQUEST_CONFLICT', message:'Request ID was used for another action.'},
  'pfs-error-stale-version': {status:409, code:'PFS_STALE_VERSION', message:'Award state has changed.'}
});
const EXPIRED_SPIN_SCENARIO = 'pfs-error-expired-spin';
// Round numbers are campaign-local and start at one.
const PFS_ROUND_PLANS = Object.freeze({
  'pfs-no-wins': {},
  'pfs-last-spin-win': {10:'win'},
  'pfs-multiple-wins': {1:'win', 3:'win', 4:'big-win', 7:'win', 10:'big-win'},
  'pfs-feature-wins': {2:'feature', 5:'win', 6:'big-win', 10:'feature'}
});

const COMMON_FEATURES = ['freespins', 'hns'];
const SEA_FEATURES = [...COMMON_FEATURES, 'wild-multiplier'];
const EOR_FEATURES = [...COMMON_FEATURES, 'lock-and-respin', 'mystery-multiplier',
  'expanding-wilds', 'symbol-upgrade', 'random-wilds'];

function getPromotionalRoundFixture(session) {
  const promo = session.promotion;
  if (promo?.status === 'feature') return session.promotionalFeature;
  if (promo?.status !== 'active') return null;
  if (session.promotionalFeature) return promo.remaining === promo.total ? session.promotionalFeature : 'loss';
  const plan = PFS_ROUND_PLANS[session.promotionalScenario];
  return plan ? plan[promo.total - promo.remaining + 1] || 'loss' : null;
}

const PFS_SCENARIOS = Object.freeze([
  'pfs', 'pfs-midgame', 'pfs-queue', 'pfs-expiry', 'pfs-expired-offer', 'pfs-cancel', 'pfs-timeout',
  ...Object.keys(ACTION_ERROR_SCENARIOS), ...Object.keys(PFS_ROUND_PLANS), EXPIRED_SPIN_SCENARIO
]);
const SEA_PFS_SCENARIOS = [...PFS_SCENARIOS, ...SEA_FEATURES.map(name => 'pfs-' + name)];
const EOR_PFS_SCENARIOS = [...PFS_SCENARIOS, ...EOR_FEATURES.map(name => 'pfs-' + name)];
const SCENARIO_EXPIRY_MS = 45_000;

function configurePromotionalScenario(session, token, gameId, scenario, now = Date.now()) {
  if (!PFS_SCENARIOS.includes(scenario)) {
    const scenarios = String(gameId) === '126' ? SEA_PFS_SCENARIOS : EOR_PFS_SCENARIOS;
    if (!scenarios.includes(scenario)) return;
    session.promotionalFeature = scenario.slice(4);
  }
  session.promotionalScenario = scenario;
  session.promoExpiry = new Date(now + (scenario === 'pfs-expiry' ? SCENARIO_EXPIRY_MS :
    scenario === 'pfs-expired-offer' ? -1 : 86_400_000)).toISOString();
  if (scenario === 'pfs-midgame') {
    session.pendingPromotion = createPromotion(token, gameId, 10, now);
    session.cashSpinsBeforeAward = 0;
    return;
  }
  session.promotion = createPromotion(token, gameId, 10, now);
  if (scenario === 'pfs-queue') {
    session.queuedPromotion = createPromotion(token + '-second', gameId, 10, now + 1);
  }
}

function awardAfterCashSpin(session, response) {
  if (session.pendingPromotion && ++session.cashSpinsBeforeAward === 2) {
    session.promotion = session.pendingPromotion;
    session.pendingPromotion = null;
  }
  return session.promotion ? withAwardInfo(session, response) : response;
}

function createPromotion(token, gameId, total, allocatedAt = Date.now()) {
  return {
    awardId: randomUUID(), allocatedAt: new Date(allocatedAt).toISOString(), actions: new Map(), gameId, total, remaining: total, winnings: 0, version: 1, status: 'offer',
    campaignId: token + '-grant', sessionId: token + '-pfs', requests: new Map()
  };
}

function promotionalRequest(session, input, play) {
  const promo = session.promotion;
  if (!promo || String(input.gameId) !== String(promo.gameId)) {
    return { code: 404, data: { error: 'PFS_SESSION_NOT_FOUND' } };
  }
  if (promo.status === 'reporting' && Date.now() >= promo.settlesAt) {
    promo.status = promo.remaining ? 'active' : 'completion';
    session.balance += promo.lastWin;
    promo.version++;
  }
  const operation = input.operation;
  const replay = promo.requests.get(input.requestId);
  if (operation !== 'status' && replay) {
    return replay.operation === operation ? { code: 200, data: replay.response } :
      { code: 409, data: { error: 'PFS_REQUEST_CONFLICT' } };
  }

  let gameResponse;
  const reject = () => ({ code: 409, data: { error: 'PFS_ACTION_NOT_ALLOWED' } });
  if (operation !== 'status' && (typeof input.requestId !== 'string' || !input.requestId ||
      input.version !== promo.version)) { return reject(); }
  switch (operation) {
    case 'status':
      if (promo.status === 'reporting' || promo.requests.get(input.originalRequestId)?.operation === 'spin') {
        gameResponse = promo.lastResult;
      }
      break;
    case 'accept':
      if (promo.status !== 'offer' || input.campaignId !== promo.campaignId) { return reject(); }
      promo.status = 'active';
      promo.version++;
      break;
    case 'spin':
    case 'continue': {
      const continuing = operation === 'continue';
      if (promo.status !== (continuing ? 'feature' : 'active') || input.sessionId !== promo.sessionId) return reject();
      const cash = session.balance;
      try {
        gameResponse = play();
      } finally {
        session.balance = cash;
      }
      gameResponse.player.balance = cash;
      gameResponse.player.cash = cash;
      const win = Math.round(Number(gameResponse.current_round.win_amount) || 0);
      // A feature consumes only its trigger credit. Settle the accumulated win once.
      promo.lastWin = continuing ? promo.lastWin + win : win;
      promo.winnings += win;
      if (!continuing) promo.remaining--;
      const pending = session.promotionalFeature && gameResponse.next_round?.type;
      promo.status = pending ? 'feature' : 'reporting';
      if (!pending) promo.settlesAt = Date.now() + SETTLEMENT_DELAY;
      promo.roundId = String(gameResponse.current_round.round_id);
      promo.lastResult = gameResponse;
      promo.version++;
      break;
    }
    case 'acknowledge':
      if (promo.status !== 'completion' || input.sessionId !== promo.sessionId) { return reject(); }
      promo.status = 'cash';
      promo.version++;
      break;
    default:
      return reject();
  }
  const allowedActions = {
    offer: ['accept'], active: ['spin', 'autoplay'], completion: ['acknowledge']
  };
  const snapshot = {
    gameId: promo.gameId, status: promo.status, version: promo.version,
    campaignId: promo.campaignId, sessionId: promo.sessionId, expiresAt: session.promoExpiry,
    currency: 'EUR', total: promo.total, remaining: promo.remaining, stake: 100,
    winnings: promo.winnings, allowedActions: allowedActions[promo.status] || [],
    roundId: ['reporting', 'completion'].includes(promo.status) || gameResponse ? promo.roundId : undefined,
    cashBalance: session.balance, defaultBetIndex: 7
  };
  const response = { snapshot, gameResponse };
  if (operation !== 'status') { promo.requests.set(input.requestId, { operation, response }); }
  return { code: 200, data: response };
}

function withPromotionalInit(session, normalInit) {
  if (!session.promotion) return normalInit;
  const { data } = promotionalRequest(session, { gameId: session.promotion.gameId, operation: 'status' });
  return data.gameResponse
    ? { ...normalInit, pfs: data.snapshot, current_round: data.gameResponse.current_round,
        next_round: data.gameResponse.next_round, previous_round: data.gameResponse.previous_round || normalInit.previous_round }
    : { ...normalInit, pfs: data.snapshot };
}

function promotionalSpin(session, input, play) {
  const { code, data } = promotionalRequest(session, { ...input, operation: 'spin' }, play);
  if (code !== 200) return { code, data };
  return { code, data: { ...data.gameResponse,
    current_round: { ...data.gameResponse.current_round, pfs: data.snapshot } } };
}

function playPromotionalAction(session, body, play) {
  const input = {
    operation: body.pfs_operation, gameId: body.game_id, version: Number(body.pfs_version),
    requestId: body.pfs_request_id, originalRequestId: body.pfs_original_request_id,
    sessionId: body.pfs_session_id, campaignId: body.campaign_id
  };
  return input.operation === 'spin'
    ? promotionalSpin(session, input, play)
    : promotionalRequest(session, input, play);
}

module.exports = { createPromotion, withPromotionalInit, playPromotionalAction };

function awardState(session) {
  const promo = session.promotion;
  if (promo.status === 'reporting' && Date.now() >= promo.settlesAt) {
    promotionalRequest(session, {gameId: promo.gameId, operation: 'status'});
  }
  const expired = ['offer', 'active'].includes(promo.status) && Date.parse(session.promoExpiry) <= Date.now();
  const cancelled = session.promotionalScenario === 'pfs-cancel' && promo.status === 'active' &&
    promo.total - promo.remaining >= 2;
  if (expired || cancelled) {
    promo.status = expired ? 'expired' : 'forfeited';
    promo.forfeitedSpins = promo.remaining;
    promo.remaining = 0;
    promo.version++;
  }
  const status = {
    offer: 'ALLOCATED', active: 'ACTIVE', feature: 'ACTIVE', reporting: 'ACTIVE',
    completion: 'COMPLETED', cash: 'COMPLETED', expired: 'EXPIRED', forfeited: 'FORFEITED'
  }[promo.status];
  return {
    award_id: promo.awardId, allocated_at: promo.allocatedAt, status, accepted: !!promo.acceptedAt,
    accepted_at: promo.acceptedAt ?? null, total_spins: promo.total,
    used_spins: promo.total - promo.remaining - (promo.forfeitedSpins || 0),
    forfeited_spins: promo.forfeitedSpins || 0, remaining_spins: promo.remaining,
    playable_spins: promo.status === 'active' ? promo.remaining : 0,
    currency: 'EUR', bet_per_spin_minor: 100, total_win_minor: promo.winnings,
    max_win_minor: null, expires_at: session.promoExpiry, game_ids: [promo.gameId],
    active_game_id: promo.acceptedAt ? promo.gameId : null,
    in_progress: promo.status === 'feature' || promo.status === 'reporting',
    completion_acknowledged: !!promo.acknowledgedAt,
    completion_acknowledged_at: promo.acknowledgedAt ?? null, state_version: promo.version,
    ...(promo.expiryAcknowledgementRequired === false && {completion_acknowledgement_required: false})
  };
}

function withAwardInfo(session, response) {
  const award = awardState(session);
  return {...response, pfs_info: {
    schema_version: 1, lookup_status: 'OK', as_of: new Date().toISOString(),
    game_id: session.promotion.gameId,
    awards: session.queuedPromotion
      ? [award, awardState({...session, promotion: session.queuedPromotion})]
      : [award]
  }};
}

function phase1aInit(session, response, recovery) {
  if (!session.promotion) return response;
  if (session.queuedPromotion && session.promotion.acknowledgedAt) {
    session.previousPromotion = session.promotion;
    session.promotion = session.queuedPromotion;
    session.queuedPromotion = null;
  }
  const result = withAwardInfo(session, response);
  if (result.player) result.player = {...result.player, balance: session.balance, cash: session.balance};
  const last = session.promotion.lastResult;
  if (!last || (!result.pfs_info.awards[0].in_progress && !recovery)) return result;
  return {...result, current_round: last.current_round, next_round: last.next_round,
    previous_round: last.previous_round || response.previous_round, ...(recovery && {gameResponse: last})};
}

function commandError(status, code, message, award) {
  return {code:status, data:{success:false, error:{code,message}, ...(award && {award})}};
}

function simulateActionError(session, promotion) {
  const preset = ACTION_ERROR_SCENARIOS[session.promotionalScenario];
  if (!preset || session.actionErrorTriggered) return null;
  session.actionErrorTriggered = true;
  if (preset.code === 'PFS_STALE_VERSION') {
    promotion.version++;
    return commandError(preset.status, preset.code, preset.message, awardState(session));
  }
  return commandError(preset.status, preset.code, preset.message);
}

function phase1aAction(session, body) {
  const promo = session.promotion;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const version = body.expected_state_version == null ? undefined : Number(body.expected_state_version);
  if (!['ACCEPT', 'ACKNOWLEDGE_COMPLETION'].includes(body.action) ||
      !uuid.test(body.award_id) || !uuid.test(body.request_id) ||
      (version !== undefined && (!/^\d+$/.test(String(body.expected_state_version)) || !Number.isSafeInteger(version)))) {
    return commandError(400, 'PFS_INVALID_REQUEST', 'Invalid promotional player action.');
  }
  const key = JSON.stringify([body.action, version]);
  if (body.award_id === session.previousPromotion?.awardId) {
    const previousReplay = session.previousPromotion.actions.get(body.request_id);
    if (previousReplay?.key === key) return previousReplay.result;
    return commandError(409, 'PFS_INVALID_TRANSITION', 'This award has already ended.');
  }
  if (!promo || body.award_id !== promo.awardId) return commandError(404, 'PFS_AWARD_NOT_FOUND', 'Award not found.');
  const award = awardState(session);
  const replay = promo.actions.get(body.request_id);
  if (replay) return replay.key === key ? replay.result :
    commandError(409, 'PFS_REQUEST_CONFLICT', 'Request ID was used for another action.', award);
  if (body.action === 'ACCEPT') {
    const simulated = simulateActionError(session, promo);
    if (simulated) return simulated;
  }
  if (version !== undefined && version !== promo.version) {
    return commandError(409, 'PFS_STALE_VERSION', 'Award state has changed.', award);
  }
  const accepting = body.action === 'ACCEPT';
  if (accepting ? promo.status !== 'offer' : !['completion', 'expired', 'forfeited'].includes(promo.status) ||
      !promo.acceptedAt || !!promo.acknowledgedAt) {
    return commandError(409, 'PFS_INVALID_TRANSITION', 'Action is unavailable for this award.', award);
  }
  if (accepting) {
    promo.status = 'active';
    promo.acceptedAt = new Date().toISOString();
  } else {
    if (promo.status === 'completion') promo.status = 'cash';
    promo.acknowledgedAt = new Date().toISOString();
  }
  promo.version++;
  const result = {code: 200, data: {success: true, action: body.action, action_result: 'APPLIED',
    award_id: promo.awardId, award: awardState(session)}};
  promo.actions.set(body.request_id, {key, result});
  if (session.promotionalScenario === 'pfs-timeout' && accepting) {
    return commandError(503, 'PFS_TEMPORARY_UNAVAILABLE', 'Acceptance was saved, but the response was interrupted.');
  }
  return result;
}

function phase1aSpin(session, body, play) {
  const promo = session.promotion;
  const legacy = String(body.amount_type) === '3';
  const hasAward = body.award_id != null;
  const continuing = promo?.status === 'feature';
  const replay = promo?.requests.get(body.request_id);
  if (!hasAward && !continuing && !replay?.roundResponse && (!legacy || !promo)) return null;
  if (!promo || String(body.game_id) !== String(promo.gameId) || (hasAward && body.award_id !== promo.awardId)) {
    return commandError(404, 'PFS_AWARD_NOT_FOUND', 'Award not found.');
  }
  if (!legacy && (String(body.amount_type) !== '1' || !body.request_id)) {
    return commandError(400, 'PFS_INVALID_REQUEST', 'Expected amount_type 1 and a request ID.');
  }
  const operation = hasAward || (legacy && !continuing) ? 'spin' : 'continue';
  if (replay) return replay.operation === operation && replay.roundResponse ? replay.roundResponse :
    commandError(409, 'PFS_REQUEST_CONFLICT', 'Request ID was used for another spin.');
  if (continuing && hasAward) {
    return commandError(409, 'PFS_INVALID_TRANSITION', 'Continue the feature without an award ID.', awardState(session));
  }
  const expiredSpin = session.promotionalScenario === EXPIRED_SPIN_SCENARIO && promo.status === 'active';
  if (expiredSpin) session.promoExpiry = new Date(Date.now() - 1).toISOString();
  let award = awardState(session);
  if (!continuing && promo.status !== 'active') {
    if (award.status === 'EXPIRED' && !session.queuedPromotion) {
      promo.expiryAcknowledgementRequired = false;
      award = awardState(session);
    }
    const result = commandError(409, 'PFS_INVALID_TRANSITION', 'No promotional spin is currently available.', award);
    if (award.status === 'EXPIRED') result.data.player = {balance: session.balance};
    return result;
  }
  const requestId = body.request_id || randomUUID();
  const result = promotionalRequest(session, {operation: continuing ? 'continue' : 'spin',
    gameId: promo.gameId, requestId, version: promo.version, sessionId: promo.sessionId}, play);
  if (result.code !== 200) return result;
  const response = {code: 200, data: withAwardInfo(session, result.data.gameResponse)};
  promo.requests.get(requestId).roundResponse = response;
  return response;
}

Object.assign(module.exports, {PFS_SCENARIOS, SEA_PFS_SCENARIOS, EOR_PFS_SCENARIOS, getPromotionalRoundFixture, configurePromotionalScenario, awardAfterCashSpin, phase1aAction, phase1aInit, phase1aSpin});
