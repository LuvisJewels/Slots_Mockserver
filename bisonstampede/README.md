# Bison Stampede mock

Run `npm start` from Slots_Mockserver, then open http://localhost:8084/start.
Click **Launch Bison** for the English base game, or open `/start?game=bisonstampede`.
The **Bison Stampede** scenario picker between Sea Riches and Eye of the Reels
launches the legacy mock with the original spin results, Spanish default and ten
Cash Stampede spins. Use `/bisonstampede/start?version=legacy&scenario=normal`
to launch it directly. Both launchers use the installed Bison client.

All fresh Bison sessions show the same 5×4 preview. Reloading the direct normal demo restores that preview and retains the wallet. Other scenarios resume their last matrix.

Current scripted scenarios remain available by URL, for example `/start?game=bisonstampede&scenario=hns-grand`.
The first paid spin begins the script. Start a fresh launcher session to replay,
or POST to `/bisonstampede/reset` with the session bearer token.

The mock declares game ID `111030002` and slug `bisonstampede`. The existing
client can still send its current request game ID. This isolated handler selects
the game via the launcher/API base path.

- **Normal** — the original 5×4 preview on launch. Every paid spin lands one v bonus coin at position 12 with bulls at zero-based positions 3, 5, 14 and 15. The centre pot collects it and returns 5–8 coins by default. Set inclusive minCoins and maxCoins (1–19) and the zero-based trigger in cash-pot.config.json, then restart the mock. Each spin samples distinct row-major cells 0–18 for current_round.extra.bison.coins. Cell 19 is reserved for entry and exit. `current_round.extra.bison.bullPath` starts there and lists every cell in travel order, including empty cells and revisits. After the last pickup the route returns to cell 19, where the client moves the bull back onto the track. The bull collects each award on first arrival, after all coin values appear. The award remains 2× the stake. The rest of the grid fades away. Values are in cents and their sum is credited once on the paid spin.
- **Base Win** — a 2× scripted ways win.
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
