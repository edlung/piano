"""Narrow arrangement language. No free text, filenames or identity fields cross the boundary."""

import json
from functools import partial
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .contract import request

ACTIONS = {
    "simple": "Simplify the phrase to a steady supporting bass, leaving room for rests.",
    "flow": "Play a changing broken chord accompaniment that supports the melodic contour.",
    "concert": "A concert variation with a dynamic arc, varied articulation and more rhythmic movement.",
    "pulse": "Use syncopated attacks and bass accents in the gaps between melody notes.",
    "soft": "Make this part softer and more legato with a gentle diminuendo.",
}

Note = Annotated[list[int], Field(min_length=5, max_length=5)]


class Bar(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    ticks: int = Field(ge=120, le=15360)
    tones: list[int] = Field(max_length=12)
    notes: list[Note] = Field(max_length=96)

    @model_validator(mode="after")
    def check_music(self):
        if any(t not in range(12) for t in self.tones):
            raise ValueError("invalid chord")
        for p, t, d, v, h in self.notes:
            if not (
                21 <= p <= 108 and 0 <= t < self.ticks and 1 <= d <= self.ticks - t and 1 <= v <= 127 and h in (0, 1)
            ):
                raise ValueError("invalid note")
        return self


class Phrase(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    action: Literal["simple", "flow", "concert", "pulse", "soft"]
    hand: Literal["left", "right"]
    level: int = Field(ge=0, le=2)
    span: int = Field(ge=5, le=12)
    bars: list[Bar] = Field(min_length=1, max_length=8)

    @model_validator(mode="after")
    def check_size(self):
        if sum(len(bar.notes) for bar in self.bars) > 240:
            raise ValueError("phrase too long")
        if not any(n[4] == int(self.hand == "right") for bar in self.bars for n in bar.notes):
            raise ValueError("no notes in this hand")
        if self.hand == "right" and self.action in ("flow", "pulse"):
            raise ValueError("left hand only")
        return self


def decode(phrase, reply):
    if not isinstance(reply, dict) or set(reply) != {"bars"} or not isinstance(reply["bars"], list):
        raise ValueError("bad reply")
    rows = reply["bars"]
    if len(rows) != len(phrase.bars):
        raise ValueError("incomplete")
    for i, row in enumerate(rows):
        if not isinstance(row, list) or len(row) != 5 or any(type(v) is not int for v in row):
            raise ValueError("invalid plan")
        j, pattern, offset, change, hold = row
        if (
            i != j
            or pattern not in range(5)
            or offset not in range(3)
            or not -24 <= change <= 18
            or not 50 <= hold <= 100
        ):
            raise ValueError("out of range")
        if (phrase.hand == "right" or phrase.action == "soft") and pattern != 0:
            raise ValueError("melody locked")
    return {"result": rows}


def arrange(phrase: Phrase):
    prompt = (
        "Arrange this piano passage. " + ACTIONS[phrase.action] + " "
        f"Change only the {phrase.hand} hand. Level {phrase.level} (0 easy to 2 advanced), span {phrase.span} semitones. "
        "Read the full phrase, follow harmonic rhythm and dynamics, avoid overplaying. "
        "Return exactly one row [zero-based bar, pattern, rotation 0..2, velocity change -24..18, gate percent 50..100] "
        "per input bar in order. Pattern 0 keeps the pitches and rhythm, 1 single bass, 2 arpeggio, 3 syncopation, "
        "4 alternating bass and chord. Only use pattern 0 for right hand or softer playing. "
        "For left-hand simplification choose pattern 1. For broken chords choose 2. For pulses choose 3. "
        "Rotation sets first chord tone above bass. Use breathing room and coherent variations. "
        "There are exactly " + str(len(phrase.bars)) + " rows. Always use rotation 0, 1 or 2 even for concert. "
        "The local player handles register, ties, and playability. 480 ticks per quarter, tones are pitch classes. "
        "Notes [MIDI pitch, tick, duration, velocity, right=1]. "
        + json.dumps([b.model_dump() for b in phrase.bars], separators=(",", ":"))
    )
    return request(prompt, "bars", limit=1750), partial(decode, phrase)
