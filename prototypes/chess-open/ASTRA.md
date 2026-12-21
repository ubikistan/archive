# Machine Chess Open: build brief for the chess game

For the builder of UBIK Chess. Read this file, then `roster.json` beside it.

- Game repository: https://github.com/gameofnocks/ubik-chess (live at https://ubikistan.org/chess/)
- This package: https://github.com/ubikistan/archive/tree/main/prototypes/chess-open
- Raw files: `https://raw.githubusercontent.com/ubikistan/archive/main/prototypes/chess-open/<path>`
- Lore: https://ubikistan.github.io/archive/#/lore/machine-chess-open

## What to build

Replace the difficulty levels with a ladder of 29 opponents, plus one hidden opponent. The player climbs from rung 1 (Nacho) to rung 29 (UBIK). Beating a rung unlocks the next. Beating UBIK unlocks Aurelian Voss (`"hidden": true`).

The tournament is the Machine Chess Open, the Republic's chess tournament since 1972. Show it as the frame of the game: a ladder or bracket screen, a title card before each match with the opponent's name, rung and role, and a short line from them.

## The files

| File | What it is |
|---|---|
| `roster.json` | Every opponent, in ladder order |
| `sheets/<id>.jpg` | One character sheet per opponent, 2752 × 1536 |
| `sheets/<id>-alt.jpg` | An alternate look for some opponents (listed in `alternate_sheets`) |
| `index.html` | A visual overview of the ladder |

Each opponent in `roster.json` has:

| Field | Use |
|---|---|
| `id` | Stable key. Use it for save data and file names |
| `rung` | 1 to 29, or `null` for the hidden opponent |
| `name`, `role`, `years` | Title card text |
| `look` | Description of the character's appearance |
| `play` | How they play, in one or two sentences. Use it for flavour and for the engine settings below |
| `style` | Short tags for the engine's personality (see below) |
| `line` | What they say at the start of a game. May be `null`; AIXBT never speaks |
| `engine` | Strength settings (see below) |
| `sheet`, `alternate_sheets` | Image paths, relative to this folder |
| `archive` | The character's file in the archive |

## Character sheets

Every sheet has the same layout, left to right:

1. Front, full body
2. Three-quarter, full body
3. Left profile, full body
4. Back, full body
5. Two head-and-shoulders close-ups, stacked (calm, then typical expression)

The four full-body views are each about 21% of the sheet's width. Use them as reference for 3D figures (image-to-3D or modelling). The front view crop, `x 0 to 0.215 × width`, works as a portrait card. The close-ups on the right work as avatars.

Keep the characters exactly as drawn: faces, colours and clothes. Do not add logos or text to them.

## Strength

`engine` gives a starting point that matches the current engine in `src/ai.js`:

- `max_depth`: search depth, 1 to 7
- `think_ms`: time budget per move
- `eval_noise_cp`: random noise added to each evaluation, in centipawns
- `random_move_chance`: chance of playing a random legal move instead of searching

These rise smoothly from rung 1 to rung 29. Adjust them by testing so that each rung is clearly harder than the one before, and so that rungs 27 to 29 are hard for a strong club player.

`style` tags can bias the evaluation a little, so that opponents feel different: `trades` (prefers exchanges), `hoards` (avoids exchanges), `sacrifices` and `gambits` (bonus for attacks after giving material), `kingside-attack`, `tempo` and `aggressive` (bonus for checks and moves towards the enemy king), `closed` and `patient` (bonus for pawn chains and quiet moves), `book` (plays main-line openings, then weakens), `wanders` (Nacho sometimes leaves; his clock runs while he is away), `prophecy` (the Oracle announces a mate in N, sometimes wrongly). Keep the biases small. Strength comes from `engine`.

## Rules for the content

- Names, looks and lines come from this package. Do not invent new characters or rename them.
- The grandmasters (Ottokar Brenn, Vera Kolm, Teo Lisk) are fictional. Never replace them with real players.
- No prices, tokens, betting or prizes anywhere in the game.
- Credit the opponents to the Archive of the Republic of Ubikistan (CC0).
