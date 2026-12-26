# Bison Stampede mock

Run `npm start` from Slots_Mockserver, then open http://localhost:8084/start.
**Launch Bison** or `/start?game=bisonstampede` opens the source launcher with `env=lcl`.
The mock serves the sibling `playstudio-slotengine` client on its own port.
Set `MOCK_CLIENT_ORIGIN` to use a separate source server.

The Bison environment selector defaults to `playstudio-slotengine`. Both preview
options use the embedded mock and pass the selected scenario to the game.
- `/start?game=bisonstampede&environment=slots-live&scenario=cash-pot-win` opens
  `http://localhost:82/slots/gameLauncher.html`. Run `node server.js` in slots-live.
- `/start?game=bisonstampede&environment=qa&scenario=cash-pot` opens
  `https://slots-qa.play-studios.ai/slots/gameLauncher.html`.

Bison defaults to English. The normal and random modes mix
natural reel draws, multi-symbol wins, tier examples and Cash Pot. Use base-only
to exclude Cash Pot. The chooser also offers repeated forced outcomes.
The separate legacy chooser retains the older feature scripts.

The mock pays each symbol on its longest consecutive run from the left. Each
matching position on a reel multiplies the number of ways. Each way has its own
number, award, blink mask, reel count, symbol string and position list.
The round total sums the individual ways. Rates in
base-game.js use the client payout rows in coin units for l/m/n/o/p and a/k/q/j.
These are preview rates and frequencies, with no production RTP guarantee.

The embedded slots-live mock uses the same scenario names. Add
`&scenario=multi-win` to a `token=local-preview` launch without an API URL.
Omit the scenario for normal play. A real API URL disables the embedded mock.

All fresh Bison sessions show the same 5×4 preview. Reloading the dedicated Cash Pot demo restores that preview and retains the wallet. Other scenarios resume their last matrix.

Current scripted scenarios remain available by URL, for example `/start?game=bisonstampede&scenario=hns-grand`.
The first paid spin begins the script. Start a fresh launcher session to replay,
or POST to `/bisonstampede/reset` with the session bearer token.

The mock declares game ID `111030002` and slug `bisonstampede`. The existing
client can still send its current request game ID. This isolated handler selects
the game via the launcher/API base path.

- **Cash Pot** — the 5×4 preview shows mixed base symbols. Each paid spin lands one coin at `trigger` among the base symbols. Only after this coin flies to the pot does the feature fill all 20 cells with coins. Each entry in `current_round.extra.bison.coins` has a row-major `position`, a `value` in cents and a hidden `trap` flag. The bottom-right coin at 19 is always safe. The bull follows `bullPath` from 19, collecting safe coins once. A safe return pays 2× stake. A trapped pickup ends the route at `deathPosition` and pays zero. On safe rounds `deathPosition` is null. In `cash-pot.config.json`, set `minTraps` and `maxTraps` from 0 to 19 (default 4–8). With traps enabled, `bombBlastChance` defaults to 0.30 and `blastCooldownRounds` guarantees two safe rounds after a loss. Restart the mock after editing the config.
- **Base Win** — a single 3, 4 or 5 reel way. The legacy launcher retains its scripted 2× win.
- **Coins No Trigger** — all three colour positions, base play continues.
- **Gold Rush** — collect four orbs, then one; the fifth grants two spins.
  Subsequent spins exercise the ladder and its eight-level fixture cap.
- **Mega Grid** — 5×5 with 2× + 3× on a single way and an off-way 5×, then a standalone 5×.
- **Cash Stampede** (also `coin-stampede`) — a cash symbol on the 5×4 base grid
  starts one Cash Stampede free spin. On the 5×4 grid, four landed cells become
  random cash values and two become mines. Bulls bank the cash they carry off
  the grid. Shared cells resolve by arrival time, with ties resolved in route order.
- **Scatter variants** — three scatters start the explicitly selected pot.
- **HNS Five / HNS / HNS Grand** — five COR stay in base; six enter. Miss, then
  land three jackpot symbols and reset to three. The remaining cells land in
  Grand; three misses end the standard HNS script.

Amounts are integer cents. Feature payouts are credited at settlement.
Initialization and last-response reads preserve active sessions. The legacy
play endpoint supports request types 1, 2 and 5. Explicit retry keys can be
provided via the optional Idempotency-Key header; the existing client needs no
transport change. Sessions are stored in memory only.

The `current_round.extra.bison` and recovery
`previous_round.other_details.bison` objects are provisional mock contract
fields until real Bison responses are available. Awards and the ladder are test
fixtures. The legacy envelope carries existing matrix, ways, free spin and HNS fields.

Run `node --test bisonstampede/test.js` from Slots_Mockserver.
