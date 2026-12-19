"""A fixed, original two-phrase piano exercise for the owner-only lab."""

import json
from dataclasses import replace

from .edition import Key, events, propose

MELODIES = {
    "x": ((67, 67, 67, 67), (65, 65, 65, 65), (67, 67, 67, 67), (64, 64, 64, 64)),
    "y": ((72, 76, 79, 76), (74, 77, 79, 71), (72, 76, 79, 76), (74, 71, 72, 72)),
}
BASS = ((48, 55), (43, 50), (48, 55), (43, 50))
CHORDS = ((0, 4, 7), (7, 11, 2), (0, 4, 7), (7, 11, 2))
PROMPT = (
    "Original exercise, 100 BPM, 4/4, 480 ticks per quarter, revision 3. "
    "Choose the more melodic of the two right-hand lines x and y, each in quarter notes. "
    "Label four bars of your chosen line by exact pitch pattern in order of first appearance: A, B, C, D. "
    f"Lines: {json.dumps(MELODIES)}. Bass pitches per bar: {json.dumps(BASS)}. "
    "Edit only the LEFT hand in bars 3 and 4. Left IDs by bar are [a3,b3], [a4,b4] respectively. "
    "Each a is the root at tick 0, each b the fifth at tick 960. Length 850 ticks. "
    "Simplify to a single downbeat bass note in each edited bar. "
    "Give one patch per edited bar. keep only the surviving left ID in that bar. "
    "Do not name any right-hand note or other bars. No additions. No review unless uncertain."
)


def render(answer):
    """Return two comparable studies. No change to the selected melody or the first two bars."""
    line = MELODIES[answer["line"]]
    form = answer["form"]
    if len(form) != 4 or any(label not in "ABCD" or len(label) != 1 for label in form):
        raise ValueError("form")
    if [p["bar"] for p in answer["changes"]] != [3, 4]:
        raise ValueError("selection")
    before, after = [], []
    for bar, pitches in enumerate(line, start=1):
        keys = tuple(Key(f"r{bar}-{n}", "right", p, 480 * n, 405) for n, p in enumerate(pitches))
        keys += tuple(
            Key(f"{letter}{bar}", "left", p, n * 960, 850, 54)
            for n, (letter, p) in enumerate(zip("ab", BASS[bar - 1], strict=True))
        )
        edited = keys
        if bar >= 3:
            patch = answer["changes"][bar - 3]
            edited = propose(patch, keys, revision=3, bar=bar, hand="left", chord=CHORDS[bar - 1], ticks=1920, span=9)
            if [k for k in edited if k.hand == "left"] != [keys[-2]]:
                raise ValueError("downbeat")
        for out, sound in ((before, keys), (after, edited)):
            out.extend(events(replace(k, tick=k.tick + (bar - 1) * 1920) for k in sound))
    return before, after
