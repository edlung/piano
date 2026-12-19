"""Only generated spectra and bounded numerical scores are accepted."""

import base64
import json
from functools import partial

from .plots import diagram

MODEL = "gpt-6.3-astra"
ROLES = ("lead", "bass", "pad")
STYLES = {
    "flow": "Flowing broken chords with gentle bass motion",
    "sparse": "Spacious sustained bass, rests between gestures",
    "pulse": "Rhythmic syncopated pulses with clear downbeats",
}
LEVELS = (
    "single notes only, no faster than one note every two beats",
    "one or two simultaneous keys, a moderate pace",
    "up to three simultaneous keys and varied passagework",
)


def request(text, field, media=(), limit=3600):
    array = {"type": "array", "items": {"type": "array", "items": {"type": "integer"}}}
    schema = {"type": "object", "additionalProperties": False, "required": [field], "properties": {field: array}}
    return dict(
        model=MODEL,
        store=False,
        service_tier="default",
        max_output_tokens=limit,
        reasoning={"effort": "medium"},
        input=[dict(role="user", content=[dict(type="input_text", text=text), *media])],
        text={"format": dict(type="json_schema", name="piano", schema=schema, strict=True)},
    )


def decode(duration, field, reply):
    if not isinstance(reply, dict) or set(reply) != {field}:
        raise ValueError("fields")
    rows = reply[field]
    if not isinstance(rows, list) or len(rows) > 240:
        raise ValueError("length")
    notes = []
    for row in rows:
        if not isinstance(row, list) or len(row) != 4 or any(type(v) is not int for v in row):
            raise ValueError("shape")
        pitch, t, d, value = row
        if not (21 <= pitch <= 108 and 0 <= t < duration and 1 <= d <= duration):
            raise ValueError("note")
        if field == "events":
            if value not in range(3):
                raise ValueError("role")
            value = ROLES[value]
        elif not (1 <= value <= 127 and pitch <= 60):
            raise ValueError("left")
        notes.append([pitch, t, min(duration - t, d), value])
    return {"result": notes}


def vision(samples, w):
    ms = w.hi - w.lo
    chart = diagram(samples[w.lo * 16 : w.hi * 16])
    image = dict(
        type="input_image", detail="high", image_url="data:image/png;base64," + base64.b64encode(chart).decode("ascii")
    )
    prompt = (
        "Transcribe the pitched attacks shown on these spectrogram and chromagram panels of one recording. "
        "Read horizontal bands on the MIDI pitch axis and starts on the ms axis. C4=60, A4=69. "
        "Check pitch classes against the lower panel. Estimate real starts after allowing for the analysis window. "
        "Separate bass harmonics from genuine independent upper tones. Ignore noise, percussion and vibrato. "
        "Follow the main melodic line across any changes of timbre, through rests and syncopation. "
        "Respect the original timing. Do not add attacks for notes continuing from before the view. "
        f"View duration {ms} ms. Return integer rows [pitch, onset ms from left edge, duration ms, role]. "
        "Role is 0 main melody, 1 bass, 2 backing. If silent return an empty array."
    )
    return request(prompt, "events", [image]), partial(decode, ms, "events")


def arranger(events, w, bpm, style, level, span, chords, drums=()):
    ms = w.end - w.start
    if type(level) is not int or level not in range(3) or not 5 <= span <= 12 or style not in STYLES:
        raise ValueError("settings")
    # All data inserted into the prompt are numbers, never lyrics, titles or user text.
    values = [
        [int(p), int(t - w.start), int(min(d, w.end - t)), ROLES.index(r)]
        for p, t, d, r in events
        if w.start <= t < w.end
    ]
    harmony = [
        [int(t - w.start), int(root), int(minor)] for t, end, root, minor in chords if t < w.end and end > w.start
    ]
    accents = [int(t - w.start) for t in drums if type(t) is int and w.start <= t < w.end][:120]
    if len(values) > 240:
        raise ValueError("busy")
    prompt = (
        f"Compose only the LEFT-hand accompaniment for this {ms} ms piano passage. "
        "The right hand will play the supplied melody unchanged. "
        f"Style: {STYLES[style]}. Difficulty: {LEVELS[level]}. Maximum simultaneous span {int(span)} semitones. "
        f"Tempo estimate {int(bpm)} quarter notes per minute. "
        "Use pitches 36..59 below melody, with chord tones and smooth voice leading. Avoid rapid leaps, "
        "crossings and overlap of repeated keys. Keep rests and the rhythmic character. Stay inside the window. "
        "Output integer rows [MIDI pitch, onset in ms, duration in ms, velocity 30..78]. "
        "Input [pitch, attack ms, duration ms, role 0 melody, 1 bass, 2 other]. "
        "Harmonic hints [millisecond,root C=0,minor=1] may contain mistakes. "
        + ("Use drum accents in ms as rhythmic hints only. " if accents else "")
        + json.dumps(
            {"notes": values, "harmony": harmony[:40], **({"accentsMs": accents} if accents else {})},
            separators=(",", ":"),
        )
    )
    return request(prompt, "left", limit=2600), partial(decode, ms, "left")
