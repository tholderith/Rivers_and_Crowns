# Rivers & Crowns

A turn-based strategy game in the spirit of Heroes of Might and Magic II, set in a fictional
river basin inspired by northeastern North America around 1700. Lead a faction's expeditions,
grow settlements, recruit troops, sign agreements, and fight compact hex battles over the
crossings and trade routes that hold the map together.

**Explore → find an opportunity → fight or negotiate → gain resources → upgrade the settlement → recruit something exciting.**

## What's here

| Path | What it is |
|---|---|
| `docs/design.html` | Design direction, with working town-screen and battle mock-ups. Open it in a browser. |
| `docs/art-list.html` | Every art asset (84 cards), each with its full image prompt. |
| `art/prompts.json` | The same cards as data, read by the generation script. |
| `art/reference/` | Concept art R1–R5. The prompts refer to these by ID. |
| `art/incoming/` | Raw generated images, one per card, with cost and settings. Its README has the status of every card. |
| `art/towns/` | How each town screen is split into building layers. |
| `public/assets/` | Game-ready art: sprites, portraits, seamless textures and layered town screens. |
| `tools/` | The art pipeline (below). |
| `docs/STATUS.md` · `docs/ROADMAP.md` | Where development stands, and what comes next. |

Online copies: [design](https://claude.ai/artifact/HhqbjSYEn2YR5BNLxdP8Aj) ·
[art list](https://claude.ai/artifact/NEckq8AxSLxcsDtNkmwdJi)

## Factions

| Faction | Plays as | Status |
|---|---|---|
| French expedition | Connected river outposts, trade agreements, flexible armies | Prototype |
| Haudenosaunee nation | Political coordination, strong inland towns, control of interior routes | Prototype |
| English colony | Productive ports, organized infantry, expensive artillery | Release 1 |
| Wabanaki | Coastal and river mobility, spread-out settlements | Later |

## Prototype scope

One 30–45 minute scenario: two playable factions and one independent community, three heroes
per side, five unit types and eight buildings per faction, and one river map with a ford, a
portage, a trading settlement and a fort. You win by holding the key routes or taking the enemy
headquarters. Local hotseat play plus a basic AI.

1. **Combat slice.** Fire, reload, maneuver, cover and morale.
2. **River map.** Hero movement, boats, ford, portage, fog of war.
3. **Settlement.** Town screen, eight buildings, branching upgrades, recruitment.
4. **Playable scenario.** Both factions, agreements, victory conditions, hotseat, AI.

## Art workflow

New art is generated locally on a Mac Studio with the Osprey Studio `studio_image` tool: no
keys and no per-image cost. It must match the game's existing painterly look (the S-01 style
anchor, the references in `art/reference/` and the style text in `art/prompts.json`), seen from
the game's 3/4 overhead view. Full guide: [docs/art-pipeline.md](docs/art-pipeline.md).

The main model is **Qwen-Image 2.1** (the Studio's `game` style), under a research licence:
personal, non-commercial use only. Every asset made with it is listed in
`art/model-provenance.json` and must be redone before any commercial release.

1. **Fix existing art with an edit** (~30 s): the sprite on parchment as the reference,
   `transparent: true`, and a prompt that says what to remove, what goes in its place and what must
   stay. Check for what the removal left behind, and do a second pass if needed.
2. **New assets in the style of one tight crop** of the closest existing asset (~50 s), then an
   edit pass to fix one or two details. Text-only drafts (~15 s) are for trying out subjects.
3. **Into the game:** `python tools/fit_sprite.py <studio png> public/assets/sprites/<ID>/<ID>-NN.webp`
   keeps the old sprite's canvas, writes the WebP and a full-size copy, and records the passes in
   the provenance file. Then `python tools/map_masks.py`, `npm test`, and look in place with
   `tools/map_inplace.py`.
4. **Fallback: MOSS** (~60–80 s) with an edit to clear the scene it paints and
   `tools/cutout.py` to remove the parchment. Sprite sheets still go through
   `tools/cut_sprites.py`, textures through `tools/make_seamless.py`, and town screens through
   `python tools/town_layers.py art/towns/french.json`.

**Legacy.** The first 84 cards came from Google's Nano Banana 2.1 through OpenRouter (about
$0.06 an image, $5.50 in all). `tools/gen_art.py <IDs> --budget <usd>` (needs
`OPENROUTER_API_KEY`; spend logged in `art/incoming/_spend.json`) and `tools/cut_all.py` still
work, and are the way to go when an asset must be generated against a reference image.

## Running the game

```bash
npm install
npm run dev        # play at http://localhost:5173
npm run check      # typecheck + tests
BALANCE=1 npx vitest run tests/balance.test.ts --reporter=verbose   # AI-vs-AI win rates
```

**As an app.** A production build is an installable web app that plays offline:

```bash
npm run build
npm run preview    # then open http://localhost:4173 in Chrome or Edge
```

Click **Install as an app** on the title screen (or the install icon in the address bar). The game opens in its
own window, keeps its saves, and plays with no server or network once the title screen says *Ready to play
offline* (it downloads the whole game, about 67 MB, the first time). After a new build, the title screen offers
**Restart to update**; only changed files are downloaded again. The service worker is `pwa/sw.js`; the build adds
its file list (`pwa/vitePlugin.ts`). Icons: `python tools/make_icons.py`.

Stack: TypeScript, Vite and PixiJS. The battle rules live in `src/sim/` as pure, deterministic
TypeScript (seeded dice, no DOM), so a battle replays exactly from its seed and actions.
`src/render/` draws it with Pixi and `src/main.ts` runs the HTML interface and turn loop.

## Status

Playable prototype: [play it in the browser](https://claude.ai/artifact/FueUfCZq7Kuejc8hN91gi8).

| Milestone | State |
|---|---|
| M1 Combat slice | Done. Hex battles with fire / reload / maneuver, woods as cover, morale, strike-backs, hero Command abilities, a scoring AI. 145–155 over 300 AI-vs-AI battles. |
| M2 River map | Done. The painted basin as a tile map, where the ford and the portage are the only river crossings. Heroes with movement and pathing, guards, mines with daily income, pickups, lookouts, fog of war, a map AI. |
| M3 Settlements | Done. Ten buildings per faction drawn onto the town painting as they are built: dwellings, income, movement, sight and walls, plus either/or upgrades. Weekly recruits. |
| M4 Playable scenario | Done. Up to three heroes per side with levels and skills, the Riverside Village (alliance, guides, trade), town-capture and river-routes victories, save/load, hotseat and AI. |
| Polish | Recorded sound effects, HoMM-style map and battle cursors, six more units (19 in all). |

Full status, test results and known issues: [docs/STATUS.md](docs/STATUS.md).
What's next: [docs/ROADMAP.md](docs/ROADMAP.md).

Test reports: `BALANCE=1 npx vitest run tests/balance.test.ts --reporter=verbose` (battles) and
`CAMPAIGN=1 GAMES=30 npx vitest run tests/campaign.test.ts --reporter=verbose` (whole campaigns).
