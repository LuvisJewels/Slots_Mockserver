# Shared game mock launcher

Shared launcher beside `playstudio-slotengine` (Node 18+). Both mock APIs, all scripted flows, fixtures, payout rules, and tests live in this project. Run `npm ci` here once to install dependencies; the sibling EOR mock folder is no longer required.

## Run

```sh
cd seariches-mock-server
npm start
```

Keep the slot engine's static server running separately on port 82 (`npm run local` in `playstudio-slotengine`). Open **http://localhost:8084/start**, select a flow under either game, and press Launch. Sea Riches offers Free Spins, Hold & Spin, and 5× Wild Multiplier. Eye of the Reels also offers Lock & Respin. Each choice creates a fresh, independent session and configures init, spins and acknowledgments to use the selected mock. Only this one server needs to run; there is no need to start port 8083 separately.

Direct launch links take `game` and `scenario`, such as `/start?game=eyeofthereels&scenario=lock-and-respin`. Use `freespins`, `hns`, or `lock-and-respin` where supported. The bundled EOR implementation is in `eyeofthereels/`. Its Lock & Respin intro data is bundled locally, with no runtime dependency on the slot engine source. Run `npm test` here to check both games.

Click Play/Continue and spin once. Sea Riches lands Scatters at visible positions 6, 7, and 8 on the four-row base grid, awarding eight Fortune Free Spins on a five-row grid. The first free spin keeps the staggered Pirate pattern at rows 3, 2, 1, 2, and 3 across reels 1–5 and lands exactly 15 Pirates, three per row. The 192 winning ways each pay 25 × coin value, for a EUR 48,000 Mega Win at the default EUR 100 bet. Spin 2 pays one three-Pirate way and spin 3 pays one four-Parrot way. Spins 4–8 land distinct losing boards. The final response reports the accumulated win, then paid spins resume the original losing-board behavior. Reload or reset the session to replay.

Sea Riches defaults to a EUR 100 bet (10 coins at EUR 10 each). The test wallet starts at EUR 1,000 and credits the free-spin total once on completion. Spins use the original mock's no-debit wallet behavior. Buy-bonus requests remain unsupported.

## Sea Riches Hold & Spin

Select **Hold & Spin** under **Sea Riches** in the launcher or open `/start?game=seariches&scenario=hns`. The first base spin lands six hearts at positions 6, 8, 10, 12, 14, and 15. The first respin adds regular coins at 0, 2, and 4. The second respin adds a Grand coin at 19 using the client's 1,000× bet jackpot value. Three empty respins then run the counter down to zero. The client receives all ten held coin values for its collection sequence, and the mock credits 1,015× the triggering bet once.

The next paid spin returns to normal losing boards. Reload or reset the session to replay Hold & Spin. The standard Sea Riches launcher still selects Fortune Free Spins.

## Sea Riches 5× Wild Multiplier

Select **5× Wild Multiplier** under **Sea Riches** or open `/start?game=seariches&scenario=wild-multiplier`. The first base spin lands a 5× Wild on reel 3 and completes two four-Parrot ways. Each pays 10 × coin value × 5, for 100 × coin value total. Subsequent spins use normal losing boards. Reset the session to replay.

## Phone testing on the same Wi-Fi

Restart this mock with LAN binding:

```sh
npm run start:lan
```

Open `http://<your-Mac-LAN-IP>:8084/start` on the phone. The chooser and game redirects automatically use that same host on port 82 for the client and on port 8084 for the selected mock API. Both ports must be reachable from the phone. The existing engine static server already binds all interfaces.

Overrides: `MOCK_PORT=8084`, `MOCK_HOST=127.0.0.1`, `MOCK_CLIENT_ORIGIN=http://localhost:82`. Set `MOCK_CLIENT_ORIGIN` only if the game is served from a different origin; it is also allowed by CORS. By default CORS accepts the request host, localhost, loopback and IP addresses assigned to the mock machine on HTTP port 82. For a phone, launch via the LAN IP so the API URL also points to the mock machine.

## Endpoints

- `GET /start`: choose Seariches or Eye of the Reels.
- `GET /start?game=seariches`: create a Seariches session and launch.
- `GET /start?game=eyeofthereels`: route to `/eyeofthereels/start`, create an Eye session and launch.
- `/eyeofthereels/*`: existing Eye mock endpoints, with separate sessions.
- `GET /health`: game/mode health check.
- `POST /api/auth/login`: dummy login compatible with the Eye mock flow.
- `POST /game/launch/:id`: reset session and return Seariches launch data.
- `POST /api/casino/legacy/slots/play`: form/JSON body; `request_type=1` initializes/resets, `2` advances the scenario or returns a normal dead spin, `5` acknowledges/replays the last response without consuming a spin.
- `POST /api/auth/v1/refreshToken`: return current mock token.
- `GET /state`: spin count, balance, accumulated win, and remaining free spins.
- `POST /reset`: reset session.

Except `/start`, `/health`, login and CORS preflight, requests require `Authorization: Bearer <mock token>`. Sessions live in memory and disappear when the server stops.

## Validation

```sh
npm test
```

Tests exercise the full feature and client model, the staggered Pirate pattern, default-bet Big Win and paytable payouts across accepted coin counts, two additional wins and five losing free spins, settlement, return to normal spins, and the shared launcher.

### EOR Cat and Scarab LARS patterns

Symbol Upgrade (F3) upgrades K to Cat (`m`) at visible positions 10, 6, and 12: reel 1 row 3, reel 2 row 2, reel 3 row 3. Only these three winning Cats lock. Mystery (F1) uses Scarab (`n`) at those same positions plus 8 (reel 4 row 2), locking exactly four Scarabs. Each scenario pays only payline 13 and has one cached LARS respin that changes an unlocked cell. Symbol Upgrade pays 7 × coin; Mystery pays 10 × coin × 5 once. Triggers, collection, pot flows, and the normal-spin reset remain as before.

## Promotional Free Spins

Run `node webserver.js` from the sibling `playstudio-slotengine` checkout and
`npm start` from this checkout. Open <http://localhost:8084/start>, select
**Promotional Free Spins** under either title, and launch the game.

The **on first spin** presets trigger a feature on credit 1 of 10. The other
nine promotional spins are losses. Both games offer Free Spins and Hold & Spin.
Sea Riches also offers Wild Multiplier. Eye of the Reels adds Lock & Respin
and four pot features (F1 Mystery Multiplier, F2 Expanding Wilds, F3 Symbol
Upgrade and F4 Random Wilds).

Accept with request type 8. Use type 2 and amount type 1 with a fresh
`request_id` for each spin. Include `award_id` on the promotional base spin
and omit it on feature continuations. Lock & Respin plays from the matrices
in the trigger response. During a feature the award stays in progress with
nine spins remaining. Its winnings settle once after the last feature spin.
Acknowledge completion with type 9 after all ten credits are used.

For the original **Promotional Free Spins** preset:

- Eye of the Reels grants 10 spins. The final spin uses the existing Lock & Respin fixture.
- Sea Riches grants 10 promotional spins. Spin 5 uses the existing 5× Wild Multiplier win fixture.
- Close the grant or completion panel and reload the **game tab** to test
  restoration. The launcher creates a fresh session each time, while a game
  reload uses the existing token.
- After acceptance, try the bet selector and Buy Feature. Spin through the
  grant, wait for settlement, acknowledge completion, and verify cash controls
  return. Settlement is simulated with a delay and the mock does not debit
  the cash balance for a promotional spin.
- Mock sessions are in memory and reset when the mock server restarts.

From the slot-engine checkout, `node scripts/check-promotional-spins.js`
runs the controller regression check with mocked dependencies. It does not
start a browser or connect to this mock server.
