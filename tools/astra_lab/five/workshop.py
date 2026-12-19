"""Separate the arranging task (source melody supplied) from listening trials."""

import json

from ..protocol import INT, array, check, record
from .score import study

ARRANGEMENT = record(notes=array(array(INT)))


def payload(prompt, schema, media=(), limit=2800, effort="medium"):
    return dict(
        model="gpt-6.3-astra",
        store=False,
        service_tier="default",
        max_output_tokens=limit,
        reasoning=dict(effort=effort),
        input=[dict(role="user", content=[dict(type="input_text", text=prompt), *media])],
        text=dict(format=dict(type="json_schema", name="piano", schema=schema, strict=True)),
    )


def arranger(i):
    s = study(i)
    prompt = (
        "Arrange this original lead sheet into a lyrical intermediate solo piano miniature for two hands. "
        f"{s.meter}/4, {s.bpm} BPM. Units are sixteenth notes. Time starts at 0, ends at {s.length}. "
        f"Chord symbols in bar order: {json.dumps(s.chords)}. "
        "Melody [MIDI pitch, absolute onset, length]: " + json.dumps(s.lead(), separators=(",", ":")) + ". "
        "Return ALL notes including melody as [MIDI pitch, absolute onset, duration, hand 0 left or 1 right, velocity]. "
        "Preserve every melody pitch, onset, length and rest exactly in the right hand. No additional right-hand notes. "
        "Compose the left hand yourself. Keep left pitches 36..59, each a chord tone of its bar. "
        "Give the bass harmonic direction, varied inversions, breathing space, an identifiable rhythmic motif. "
        "Use two to five LH attacks per bar. Vary dynamics to shape the phrase, with the melody above the accompaniment. "
        "At most two simultaneous keys per hand counting holds, no duplicated pitches while held, "
        "no reach or jump over nine semitones. Integer fields, durations positive. Check bar totals before answering."
    )
    if i == 12:
        prompt += " Four sections of 4 bars. Keep the returning A accompaniment recognizable. Make the close quieter."
    return payload(prompt, ARRANGEMENT, limit=6000 if i == 12 else 2300)


def read_arrangement(reply):
    check(reply, ARRANGEMENT)
    notes = reply["notes"]
    if not notes or any(len(n) != 5 for n in notes):
        raise ValueError("arrangement shape")
    for p, t, d, h, v in notes:
        if not (21 <= p <= 108 and 0 <= t < 512 and 0 < d <= 128 and h in (0, 1) and 1 <= v <= 127):
            raise ValueError("arrangement range")
    return {"result": notes}
