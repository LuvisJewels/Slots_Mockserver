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

## Mystery Multiplier scenario

Choose Mystery Multiplier on the launcher or open `/start?game=eyeofthereels&scenario=mystery-multiplier`. The first paid spin returns the F1 trigger matrix `onqjm;qnqja;qonka;aaooq` and awards one basefeature respin. The second response lands three high-paying L symbols (`lllna;attja;jankj;taqmn`), locks every winning position, and supplies one cached LARS respin (`lllna;attja;jankj;taqmq`). The locks stay unchanged, ending LARS with `lars_count: 1`. The mystery multiplier is 5×: one three-symbol line pays 1× bet before the multiplier and 5× bet in total, below the big-win threshold. The feature respin is free and credits the payout once. Later paid spins lose; reset or reload to replay.

Eye of the Reels defaults to a displayed EUR 100 bet (coin value `1000` cents × 10 coins), including fresh initialization and requests without a coin value.

## Symbol Upgrade and Random Wilds

Choose `symbol-upgrade` or `random-wilds` in the launcher. Each starts with the supplied F3/F4 trigger matrix and position 14, awarding one basefeature respin (subgame 22/23). The second response supplies two cached LARS frames (`lars_count: 1`): a landing with a five-M-symbol winning line for Symbol Upgrade or a five-Wild line for Random Wilds and one terminating respin with unchanged locks. The payout is 3× bet for Symbol Upgrade and 5× bet for Random Wilds, below the big-win threshold, credited once without another stake deduction. Later paid spins lose; reset to replay.

Symbol Upgrade changes every K in `original_matrix` to M, with `replaced_positions` listing exactly those changes. Random Wilds replaces exactly the nine `rdm_wild_positions` with W. Feature metadata includes all affected cells; only cells contributing to winning paylines enter `locked_positions`. Random Wilds includes four affected cells outside the winning line. The terminating respin changes an unlocked cell without introducing wins or locks. Default bet remains EUR 100.

Random Wilds scripts only the original five-Wild award on payline 13 at visible positions `10,6,12,8,14`. All nine Wild positions remain `3,4,6,8,10,12,13,14,18`. All filler cells use regular low- and high-paying symbols, with no COR or Scatter symbols. Only the five awarded Wild cells lock. Additional regular-symbol substitution matches are excluded from this scripted feature award.

Symbol Upgrade uses payline 10: the first and third M symbols sit on row 2 (positions `5,7`), and the middle M sits one row lower on row 3 (position `11`). K symbols at `7,11,18` upgrade to M; only `7,11` contribute to the winning line, so the off-line upgrade at 18 stays unlocked.

### EOR Cat and Scarab LARS patterns

Symbol Upgrade (F3) upgrades K to Cat (`m`) at visible positions 10, 6, and 12: reel 1 row 3, reel 2 row 2, reel 3 row 3. Only these three winning Cats lock. Mystery (F1) uses Scarab (`n`) at those same positions plus 8 (reel 4 row 2), locking exactly four Scarabs. Each scenario pays only payline 13 and has one cached LARS respin that changes an unlocked cell. Symbol Upgrade pays 7 × coin; Mystery pays 10 × coin × 5 once. Triggers, collection, pot flows, and the normal-spin reset remain as before.

## Expanding Wilds

Choose `expanding-wilds` in the launcher or open `/start?game=eyeofthereels&scenario=expanding-wilds`. The paid spin returns the supplied F2 trigger matrix `kamak;knqoo;jnnnn;jomnn`, subscript position `11`, and one basefeature award (subgame 21). The free feature response expands reels 2 and 4 in full, recorded as `exp_wild_positions: ["1,6,11,16", "3,8,13,18"]`. Applying those expansions to `original_matrix` reproduces LARS frame 0 exactly.

The landing `owowo;qwown;owowo;mwnwo` pays thirteen five-symbol O lines: 195× coin value, or **19.5× bet**, below the 20× big-win threshold. Reel 2 stays fully locked. The second tall wild (reel 4) shows active LARS cells only on rows 1 and 3 (positions `3,13`); rows 2 and 4 (`8,18`) stay wild and contribute to the 19.5× payout but are excluded from `locked_positions` for this visual fixture. One cached respin changes only unlocked position 5, producing `owowo;jwown;owowo;mwnwo` with identical wins and locks, ending LARS (`lars_count: 1`). The payout is credited once; later paid spins lose, and resetting replays the trigger. Default bet remains EUR 100.

## Stuck Issue Replay

Choose **Stuck Issue Replay** on the launcher or open
`/start?game=eyeofthereels&scenario=stuck-issue`. Initialization resumes a
level-4 free-spin feature with one spin remaining and €103.20 already won.
The scenario defaults to a €2 bet.

| Play response | Outcome at €2 |
| --- | --- |
| 1 | Final free spin, one cached Lock & Respin, €1.60 won at 4×, €104.80 total free-spin win credited |
| 2 | Paid spin loses |
| 3 | Paid spin wins €14.80, plays six cached Lock & Respins and awards an F3 Symbol Upgrade respin |
| 4 | Free F3 respin upgrades J to N, plays five cached Lock & Respins and credits €42.00 |

The play endpoint returns the regular game response with the captured matrices
and lock positions. Further paid spins lose. Reset or relaunch to replay.
