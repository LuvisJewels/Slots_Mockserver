# Eye of the Reels scripted mock

This implementation is bundled inside the Sea Riches mock project. Install dependencies and run `npm start` from the parent project, then choose EOR at http://localhost:8084/start. Run `npm test` in the parent to test both games. The API is mounted at `/eyeofthereels/`; sessions and scenario selection remain independent of Sea Riches.

## Hold & Spin (default)

The first paid spin lands six bonus symbols at visible positions 6, 8, 10, 12, 14, and 15 (zero-based). HNS spin 1 lands Collect at row 1, column 3 and copies the value of the six held coins. Spin 2 lands regular coins at both ends of row 1. Spin 3 lands the 1000× Grand Jackpot at row 4, column 5. Three empty spins then exhaust the respins. The final response credits 1017× the triggering bet and the next paid spin can replay the feature.

## Lock & Respin scenario

Set `MOCK_SCENARIO=lock-and-respin` before starting the mock. The first paid spin opens a three-frame Lock & Respin using the Queen (`l`) cells from phase 3 in the bundled `lock-and-respin-intro.json` configuration. The base landing locks positions 10, 6, and 12 (reels 1–3, rows 3, 2, and 3). The first respin adds positions 8 and 14 (reel 4 row 2, reel 5 row 3). The second respin adds no Queens and ends the feature.

The game plays both respins from the paid spin's cached response. The mock settles the completed five-Queen payline once per paid spin. Subsequent paid spins return normal losing boards. Reset or reload the session to replay this sequence.

## Free-spin scenario

Set `MOCK_SCENARIO=freespins` in the mock server environment before starting it to run the original scenario below.

| Request | Outcome |
| --- | --- |
| First paid spin | Three scatters on zero-based reels 2, 3, 4 (positions 2, 8, 14); awards 10 free spins |
| Free spin 1 | High-paying L-symbol big win from a live Q-symbol LARS example: landing `lllll;lllll;lllll;lotll` already locks every winning cell. The respin `lllll;lllll;lllll;lmall` changes only unlocked cells 16 and 17, so LARS ends; no upgrade |
| Free spin 2 | Upgrade 1; no win; +2 spins |
| Free spin 3 | Upgrade 2; no win; +3 spins |
| Free spin 4 | Upgrade 3; no win; +3 spins |
| Free spin 5 | Upgrade 4; no win; +4 spins |
| Free spin 6 | Upgrade 5; no win; +5 spins |
| Free spin 7 | Live M-symbol LARS after all five upgrades are collected. Landing `mmmmm;ommmn;mqjkj;jqtol` locks every winning cell; respin `mmmmm;jmmml;manko;lnoak` changes only unlocked cells. Pre-multiplier 15.7x bet stays under the 20x big-win line, so the client shows the blue TOTAL WIN banner and counts the active 5x onto 78.5x bet; no upgrade |
| Remaining free spins | Random matrices verified against all 30 paylines to have no wins; final response ends the feature and settles accumulated winnings |

There are 27 free spins in total. The triggering stake is debited once; free spins are free. Wallet values and line wins are cents: `100000` represents EUR 1,000. Wins scale with the selected coin value. Free-spin wins accumulate and are credited once at completion, as in the HAR. Upgrade multipliers apply on the next spin: level 4 pays the fifth upgrade's win, then subsequent spins use level 5.

Endpoints on `http://localhost:8083`:

- `POST /api/auth/login`: dummy credentials; returns mock access/refresh tokens.
- `POST /game/launch/:id`: resets an Eye of the Reels session and returns launch/session/player data.
- `POST /api/casino/legacy/slots/play`: form body, request types 1 (init and reset), 2 (spin), 6 (trigger scenario), 5 (last response/acknowledgment).
- `POST /api/auth/v1/refreshToken`: returns current mock tokens.
- `GET /state`: scenario index, balance, level, remaining spins, accumulated win.
- `POST /reset`: resets the authenticated session.

All endpoints except login and `/start` require `Authorization: Bearer <mock token>`. State is in memory and lost when the Node server restarts. The HAR reuses `round_code` throughout free spins, so the mock does not treat it as an idempotency key. LARS subspins are replayed by the game's existing cached-response logic and do not consume extra server responses.

The sanitized fixture file contains only response payloads from `fs1.har`, with player identifiers and balances replaced. No HAR authorization headers or real tokens are included. Initialization is constructed from local model requirements because the HAR begins at the bonus trigger and has no init response. This is a deterministic UI test backend, not a general payout evaluator.

Run validation: `npm test`.

## Bets and payout checks

The mock offers coin values `10, 20, 50, 75, 100, 200, 500, 1000`, corresponding to displayed bets of EUR `1, 2, 5, 7.50, 10, 20, 50, 100` with 10 coins. Free spin 1 copies a live Q-symbol LARS round with Q replaced by L: 22 five-of-a-kind L lines pay 50× coin value each (1,100× coin = 110× bet at the 1× free-spin multiplier). Every winning cell is locked on matrix 0; matrix 1 keeps the same `locked_positions` so the feature ends after one respin. `payouts.js` uses the local `rules.json` snapshot of the game's rules configuration for all 30 paylines and symbol payouts: L pays 10×/30×/50× coin value for 3/4/5 symbols. Each detail carries its line payout before the free-spin multiplier; round win is the sum of those payouts times the active multiplier. All five upgrade spins pay zero. Free spin 7 copies a live M-symbol LARS round and applies the fully upgraded 5× multiplier: landing `mmmmm;ommmn;mqjkj;jqtol` already locks winning cells `0,1,2,3,4,6,7,8,10`; the respin `mmmmm;jmmml;manko;lnoak` keeps the same locks so LARS ends after one respin. Seven M lines pay 157× coin value = 15.7× bet before multiplier, then 5× produces a 78.5× bet total. That stays below the 20×-bet big-win threshold (tiers use the pre-multiplier amount), so the client shows the blue TOTAL WIN banner and counts it up to the 5× total rather than a big-win overlay. Subsequent spins return newly generated, verified losing matrices. The random matrices exclude scatter, wild and feature symbols.

`rules.json` contains the paytable and 30 paylines extracted from the game rules at migration time. Update this snapshot if the game rules change. The free-spin and Hold & Spin scenarios can run without the slot engine repository.
