# Bench for `apps/web/src/piano-ear.js`

The ear decides with weights, not with rules written by hand.  This folder is
where the weights come from and where their quality is measured.  Nothing here is
part of the app.

```bash
KEYS=/tmp/piano-keys
.venv/bin/python3 tools/piano-ear/instruments.py $KEYS     # 88 keys of each piano
export PIANO_KEYS=$KEYS
node tools/piano-ear/measure.mjs 0 & node tools/piano-ear/measure.mjs 1 & wait
node tools/piano-ear/octave.mjs 0 & node tools/piano-ear/octave.mjs 1 & wait
```

- `scene.mjs` — the pieces, a player who hurries, skips and slips, a room with an
  echo and a hiss, a small microphone, a piano up to 30 cents out of tune.
- `measure.mjs` — whole pieces through the ear and the app's own evaluator.
  Another second argument gives other random players.
- `octave.mjs` — one key is due, another is struck.
- `collect.mjs` + `fit.py` — the clues for every key with what really happened,
  and the logistic weights fitted to them.  Copy the printed weights into
  `piano-ear.js`, then measure with a seed the fit has not seen.

## How well it hears

Three sampled pianos (one of them at two loudnesses), about 2,270 right notes, a
seed used neither for the fit nor for choosing the clues; both halves:

| | |
| --- | --- |
| right notes heard | 95–96.5 % |
| skipped notes credited all the same | 9–10 % |
| a neighbouring key credited | 4–5 % |
| the same key an octave away credited | 17–26 % of 49 |
| wrong keys named | about 60 % |
| right playing called wrong | 4 times |
| work | about 3 % of one core |

The seed the clues were chosen on gives up to 15 % for skipped notes and up to 38 %
for octaves, so take the numbers as a range.

Skipped notes pass when the rest of the chord contains their overtones; quiet
inner notes of thick chords are what gets lost.  These are sampled pianos with a
simulated room: a real piano and a real microphone have not been measured.

## Changing the clues

`clues()` gives the numbers, in a fixed order; the weights follow the same order
and end with the threshold.  After any change there: `collect.mjs`, `fit.py`, copy,
measure.  `fit.py` knows the places of the two octave clues (`LOWER`, `HIGHER`).
