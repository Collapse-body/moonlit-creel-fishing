# Moonlit Creel — a fishing day

[![make.fun](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![rank](https://make.fun/badge/best-fishing-game-20261213-1200/Collapse-body/moonlit-creel-fishing/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![reward](https://make.fun/badge/best-fishing-game-20261213-1200/Collapse-body/moonlit-creel-fishing/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)

Entry for the [make.fun bounty "Make the best fishing game"](https://make.fun/bounty/best-fishing-game-20261213-1200)
($100 shared by the top 50). MIT licensed.

One boat, one rod, one long golden day. You fish from the lantern skiff
*Moonlit* over a cutaway lake — sky, mountains and lighthouse above the
surface, weed beds, coral and circling fish below it. Charge a cast into
four depth zones (Shallows, Reed Bed, Deep Pool, The Gloam), watch a real
fish circle your bobber, hook inside the bite window, then reel against a
tension bar: green gains line, red snaps it, slack lets the fish shake
free. Every catch is counted into your creel and species log; sell the day
at the dock shop, upgrade rod, bait and skiff, and beat the coin goal
before your casts — and the daylight — run out. Ten original species from
Pale Minnow to the Creel Leviathan, each with its own colours, weight range,
price and fight.

## Play

No build step and no network: serve `game/` with any static server, or

```sh
node serve.ts        # then open http://localhost:8080
```

- Hold **SPACE / mouse** to charge the cast (power sweeps 0–100%),
  release to throw; **← → / A D** aim the rod. Farther casts reach
  deeper zones and rarer, stronger fish
- Wait for the bobber — yank too early and you scare the fish; when the
  **!** pops you have 1.2 s to hook
- Reeling: hold to pull (tension climbs), release to give slack. Keep
  tension in the green 30–70 band to gain line; 100 snaps the line,
  0 loses the fish. Fish surge on their own schedule
- **S** opens the dock shop: sell the creel, buy rod / bait / skiff
  upgrades (keys 1–3, V sells), and check the 10-species log
- A day is 12 casts (more with a better skiff); the sun crosses the sky
  as you fish. Beat the coin goal, then face a richer goal tomorrow.
  `?seed=<n>` replays a day; `?shot=title|cast|catch|shop&seed=7`
  stages the screenshots

## How it is built

Plain ES modules, no libraries and no assets: the lake, boat, fisher,
ten fish species and every panel are drawn in code on one canvas, and all
sounds (cast, splash, bite alarm, line snap, coin) are synthesised with
WebAudio. A seeded mulberry32 PRNG drives species, weights and struggles.

- `game/index.html` + `game/src/` — the playable game (`main.js` engine
  and rendering, `data.js` species/zones/shop tables, `audio.js` synth)
- `main.ts` — hands the game in: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via `vendor/makefun-game.ts`
  (locally: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`)
- `screenshots/` — four real renders of the game (title, a cast waiting
  in the Deep Pool, a Moon Sturgeon on the line mid-reel, the dock shop
  with creel, species log and upgrades)
