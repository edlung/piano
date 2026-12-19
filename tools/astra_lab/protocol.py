"""Bounded tasks for the synthetic-only experiment. The model cannot call tools."""

import base64
import json
import struct
import zlib

from . import phrase
from .edition import trial
from .fixtures import score, wav

INT = {"type": "integer"}
STR = {"type": "string"}


def array(values):
    return {"type": "array", "items": values}


def record(**fields):
    return {"type": "object", "additionalProperties": False, "required": list(fields), "properties": fields}


EVENTS = record(
    events=array(
        record(
            pitch=INT,
            ms=INT,
            length=INT,
            role={"type": "string", "enum": ["lead", "bass", "pad"]},
            uncertain={"type": "boolean"},
        )
    )
)
PATCH = record(
    revision=INT,
    bar=INT,
    keep=array(STR),
    add=array(record(hand=STR, pitch=INT, tick=INT, length=INT, velocity=INT, role=STR)),
    review=array(STR),
)
PHRASE = record(line={"type": "string", "enum": ["x", "y"]}, form=array(STR), changes=array(PATCH))
REPORT = record(
    bar=INT,
    issue={"type": "string", "enum": ["octave", "accidental", "rhythm", "balance", "late", "early", "unknown"]},
    pitch=INT,
)
PROMPT = (
    "Transcribe this music for a two-hand piano study. Return actual notes only, not a new accompaniment. "
    "Use MIDI pitch, onset ms and length in ms, role, uncertainty. Zero is clip start. Include rests in timing. "
    "If unsure mark uncertain. No other output."
)
SPECIAL = ("photo", "performance", "phrase", "edit")
REVISION = "v1"


def image():
    """Two bars in treble clef, first phrase of this synthetic reading exercise."""
    width, height = 600, 175
    pixels = [bytearray([255] * width) for _ in range(height)]
    for y in range(55, 120, 16):
        pixels[y][10:590] = bytes(580)
    for x in (10, 300, 590):
        for y in range(55, 120):
            pixels[y][x] = 0
    for j, step in enumerate([0, 1, 2, 3, 4, 5, 6, 4]):
        x, y = 49 + j * 72, 119 - step * 8
        for row in range(y - 6, y + 7):
            for col in range(x - 9, x + 10):
                if ((col - x) / 9) ** 2 + ((row - y) / 6) ** 2 <= 1:
                    pixels[row][col] = 0
        for row in range(y - 42, y):
            pixels[row][x + 8] = 0

    def chunk(name, content):
        return struct.pack(">I", len(content)) + name + content + struct.pack(">I", zlib.crc32(name + content))

    header = struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(b"".join(b"\0" + row for row in pixels)))
        + chunk(b"IEND", b"")
    )


def data(kind, content):
    return "data:" + kind + ";base64," + base64.b64encode(content).decode("ascii")


def request(mode, i=-1, candidates=None):
    if mode not in ("C", "D", "E", *SPECIAL) or (mode in SPECIAL and i != -1):
        raise ValueError("case")
    _, duration = score(i)
    prompt = PROMPT + f" Duration {duration} ms."
    body = []
    schema = EVENTS
    if mode in ("D", "E"):
        if candidates is None:
            raise ValueError("Missing local pass")
        events, chords, *grid = candidates
        prompt += (
            " Local hypotheses [pitch,ms,length,hand] and harmony [name,ms,end], followed by estimated beat times (ms). Correct dubious events. "
            + json.dumps([events[:110], chords[:60], *grid], separators=(",", ":"))
        )
    if mode in ("C", "E", "performance"):
        body.append(dict(type="input_audio", audio_url=data("audio/wav", wav(i, performance=mode == "performance"))))
    if mode == "edit":
        prompt = (
            "Revision 1 bar 1. 4/4, 480 ticks/quarter. Left-hand notes l1 C3 0:850, l2 G3 960:850. "
            "Melody in the right hand r1 C5 0:1200, r2 E5 1440:420 must not be touched. "
            "Remove the second note to leave one bass note. Keep by exact id. Add no notes. Empty review if sure."
        )
        schema = PATCH
    if mode == "phrase":
        prompt = phrase.PROMPT
        schema = PHRASE
    if mode == "photo":
        prompt = (
            "Photo of 2 bars in treble clef, C major. Compare to MIDI quarters [64,65,67,69 | 71,73,74,71]. "
            "Locate the first disagreement and expected MIDI pitch in the photo. Say unknown if unclear."
        )
        schema = REPORT
        body.append(dict(type="input_image", detail="low", image_url=data("image/png", image())))
    if mode == "performance":
        prompt = (
            "4 bars at 100 bpm, first downbeat at 250 ms. A student plays a melody over a bass. "
            "Attacks matched, measured left-hand MIDI velocity 100 vs 70 right. Identify first bar and main issue, "
            "pitch 0 for a general issue. Mark unknown if inconclusive."
        )
        schema = REPORT
    body.insert(0, dict(type="input_text", text=prompt))
    limit = 750 if mode in SPECIAL else (1650 if i < 0 else 2700)
    return dict(
        model="gpt-6.3-astra",
        store=False,
        service_tier="default",
        max_output_tokens=limit,
        reasoning=dict(effort="low"),
        input=[dict(role="user", content=body)],
        text=dict(format=dict(type="json_schema", name="piano", schema=schema, strict=True)),
    )


def ceiling(payload):
    # Microdollars. Count even a cache write, a full token per byte of ASCII
    # instruction/schema, at least 1200 per WAV and 4096 for each lab PNG.
    content = payload["input"][0]["content"]
    units = 1024 + len(json.dumps(payload["text"])) + len(content[0]["text"].encode())
    for part in content[1:]:
        if part["type"] == "input_image":
            units += 4096
        elif part["type"] == "input_audio":
            # Upper bound at 20 tokens/s for the fixed 16 kHz mono s16 WAVs.
            units += max(1200, len(part["audio_url"]) // 1600 + 1)
        else:
            raise ValueError("Unexpected content")
    if units > 24000:
        raise ValueError("Oversized experiment")
    return units * 20 + payload["max_output_tokens"] * 40


def check(value, schema):
    kind = schema["type"]
    if kind == "array":
        if not isinstance(value, list) or len(value) > 200:
            raise ValueError("array")
        for item in value:
            check(item, schema["items"])
    elif kind == "object":
        if not isinstance(value, dict) or set(value) != set(schema["required"]):
            raise ValueError("shape")
        for key, v in value.items():
            check(v, schema["properties"][key])
    elif type(value) is not {"integer": int, "string": str, "boolean": bool}[kind] or (
        "enum" in schema and value not in schema["enum"]
    ):
        raise ValueError("field")


def validate(mode, i, reply):
    if mode == "phrase":
        check(reply, PHRASE)
        phrase.render(reply)
        return reply
    if mode in ("performance", "photo"):
        check(reply, REPORT)
        if reply["bar"] not in range(1, (3 if mode == "photo" else 5)) or not 0 <= reply["pitch"] <= 108:
            raise ValueError("range")
        return reply
    if mode == "edit":
        check(reply, PATCH)
        trial(reply)
        return reply
    check(reply, EVENTS)
    _, duration = score(i)
    notes = []
    ends = {}
    for n in sorted(reply["events"], key=lambda e: e["ms"]):
        p, t, length = n["pitch"], n["ms"], n["length"]
        if not (21 <= p <= 108 and 0 <= t < duration and 10 <= length <= duration - t and t >= ends.get(p, 0)):
            raise ValueError("timing")
        ends[p] = t + length
        notes.append([p, t, length, n["role"], n["uncertain"]])
    if not notes:
        raise ValueError("empty")
    return notes
