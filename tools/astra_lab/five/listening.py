"""All inference prompts in this module are independent of the score labels."""

import io
import wave
from functools import partial

import numpy as np

from ..fixtures import NAMES, wav
from ..protocol import INT, array, check, data, record
from .audio import RATE, encode, mix, separated, tracks
from .score import STUDIES
from .workshop import payload

EVENTS = record(events=array(array(INT)))
ROLES = ("lead", "bass", "pad")
TASK = (
    "Act as a meticulous transcriptionist. Reconstruct the actual pitched note attacks across all voices, "
    "not a simplified arrangement. Calibrate pitch with A4=440 Hz=MIDI 69, C4=MIDI 60. "
    "Locate the first attack relative to absolute file start including any leading silence. "
    "Find the pulse, rests and syncopation, then follow the highest tune, moving bass and any sustained backing. "
    "Separate fundamentals from overtones, echoes and vibrato. Do not count percussion or invent missing chords. "
    "Recheck repeated attacks, pitch octaves, simultaneity and releases. Do not normalize to another key or tempo. "
)
FORMAT = (
    "Return events as integer rows [MIDI pitch, onset in ms, duration in ms, role]. "
    "Use role 0 for lead, 1 for bass, 2 for any other backing tone. "
    "All onsets relative to time 0. One row per attack."
)


def sound(blob):
    return {"type": "input_audio", "audio_url": data("audio/wav", blob)}


def length(blob):
    with wave.open(io.BytesIO(blob)) as f:
        return round(1000 * f.getnframes() / f.getframerate())


def audio_strip(i, clean=False):
    # Independent tracks, separated in time so that the model sees only one source
    # at a time. The scored onsets always refer to the beginning of a track.
    stems = [encode(tracks(i)[role]) for role in ROLES] if clean else separated(i)
    sections = []
    for blob in stems:
        samples = np.frombuffer(blob[44:], dtype="<i2").astype(float) / 32768
        assert len(samples) <= RATE * 12
        sections.append(np.pad(samples, (0, 12 * RATE - len(samples))))
    return encode(np.concatenate(sections))


def read_events(ms, reply):
    check(reply, EVENTS)
    out = []
    for entry in reply["events"]:
        if len(entry) != 4:
            raise ValueError("shape")
        p, t, d, h = entry
        if not (21 <= p <= 108 and 0 <= t < ms and 0 < d <= ms and 0 <= h <= 2):
            raise ValueError("bounds")
        out.append([p, t, d, ROLES[h]])
    return {"result": out}


def recognition(mode, i):
    long = mode in ("transfer", "transfer_chart")
    audio = wav(i) if long else mix(i)
    ms = length(audio)
    media = [sound(audio)]
    prompt = TASK
    if mode == "plain":
        prompt = "Transcribe the pitched notes actually played in this audio. "
    elif mode in ("vision", "chart") or long:
        from .plots import graph

        if mode in ("chart", "transfer_chart"):
            media = []
        media.append(dict(type="input_image", detail="high", image_url=data("image/png", graph(i, transfer=long))))
        prompt += (
            "Inspect both panels of the plot of the same audio. Read bright horizontal bands against the MIDI "
            "pitch axis and their starts against the ms ticks. Check pitch class against the lower panel. "
            "Allow for the window around each onset and do not transcribe harmonics. "
        )
    elif mode in ("stems", "isolated"):
        media = [sound(audio_strip(i, mode == "isolated"))]
        prompt += (
            "Three isolated tracks of one piece follow one another, each padded to exactly 12000 ms. "
            "Track 1 vocals or lead at 0 ms, track 2 bass at 12000 ms, track 3 remaining instruments at 24000 ms. "
            "Some are silent. A melody may be in track 3. Ignore bleed across tracks. "
            "Merge as simultaneous layers. Subtract 12000 or 24000 from later onsets before output. "
        )
    elif mode != "solo":
        raise ValueError("mode")
    return (mode, i, payload(prompt + f"Original duration {ms} ms. " + FORMAT, EVENTS, media), partial(read_events, ms))


SEPARATE = ("vocals", "bass", "other")


def single_tracks():
    for i in range(len(STUDIES)):
        ms = length(mix(i))
        batch = []
        for name, blob in zip(SEPARATE, separated(i), strict=True):
            prompt = (
                TASK + f"This is ONLY the {name} track from a separator. Ignore leakage. "
                "Return an empty array if no pitched voice is audible. The other track may contain the main melody. "
                f"File duration {ms} ms. " + FORMAT
            )
            batch.append((name, i, payload(prompt, EVENTS, [sound(blob)]), partial(read_events, ms)))
        yield batch


def merge_tracks(tracks):
    # Deduplicate only across stems. Repeated attacks within a track survive.
    out = []
    for track in tracks:
        out.extend([n for n in track if not any(n[0] == other[0] and abs(n[1] - other[1]) <= 60 for other in out)])
    return sorted(out, key=lambda n: n[1])


def experiments(stage):
    if stage == "listen":
        for mode in ("solo", "vision", "stems", "isolated", "plain"):
            for start in range(0, len(STUDIES), 3):
                yield [recognition(mode, i) for i in range(start, start + 3)]
    elif stage in ("transfer", "transfer_chart"):
        for start in range(12, len(NAMES), 3):
            yield [recognition(stage, i) for i in range(start, start + 3)]
    elif stage == "separate":
        yield from single_tracks()
    elif stage == "mix":
        from .hybrid import controls

        yield from controls()
    elif stage == "pipeline":
        from .multipass import stages

        yield from stages()
    else:
        raise ValueError("stage")
