"""Check the owner's isolated test edit before offering it for listening."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Key:
    id: str
    hand: str
    pitch: int
    tick: int
    length: int
    velocity: int = 70


DEMO = (
    Key("l1", "left", 48, 0, 850),
    Key("l2", "left", 55, 960, 850),
    Key("r1", "right", 72, 0, 1200),
    Key("r2", "right", 76, 1440, 420),
)


def propose(change, notes, *, revision, bar, hand, chord, ticks, span):
    """Apply one proposed bar to a copy. Inputs other than change are trusted local state."""
    if change["revision"] != revision or change["bar"] != bar:
        raise ValueError("revision")
    permitted = {k.id for k in notes if k.hand == hand and k.tick >= 0 and k.tick + k.length <= ticks}
    kept = set(change["keep"])
    if not permitted or not kept <= permitted or len(kept) != len(change["keep"]) or len(change["add"]) > 32:
        raise ValueError("scope")
    if change["review"]:
        if not set(change["review"]) <= permitted:
            raise ValueError("unknown note")
        raise ValueError("manual review needed")
    output = [k for k in notes if k.id not in permitted or k.id in kept]
    for i, n in enumerate(change["add"]):
        if n["hand"] != hand or n["role"] not in ("arranged_bass", "arranged_chord", "harmony"):
            raise ValueError("role")
        if n["tick"] < 0 or n["length"] <= 0 or n["tick"] + n["length"] > ticks:
            raise ValueError("bar boundary")
        if not (21 <= n["pitch"] <= 108 and n["pitch"] % 12 in chord and 1 <= n["velocity"] <= 127):
            raise ValueError("voice")
        output.append(Key(f"extra-{i}", hand, n["pitch"], n["tick"], n["length"], n["velocity"]))
    if not kept and not change["add"]:
        raise ValueError("empty voice")
    held = []
    last = {}
    for k in sorted(output, key=lambda k: k.tick):
        held = [v for v in held if v.tick + v.length > k.tick]
        if any(v.pitch == k.pitch or (k.hand != v.hand and (v.pitch < k.pitch) == (k.hand == "left")) for v in held):
            raise ValueError("collision")
        pitches = [k.pitch, *[v.pitch for v in held if v.hand == k.hand]]
        if len(pitches) > 2 or max(pitches) - min(pitches) > span:
            raise ValueError("reach")
        prior = last.get(k.hand)
        if prior and k.tick - prior.tick < 240 and abs(prior.pitch - k.pitch) > span:
            raise ValueError("leap")
        last[k.hand] = k
        held.append(k)
    return tuple(output)


def trial(patch):
    return propose(patch, DEMO, revision=1, bar=1, hand="left", chord={0, 4, 7}, ticks=1920, span=9)


def events(keys):
    # The example is at 100 bpm, 480 ticks/quarter.
    return [[k.pitch, round(1.25 * k.tick), round(1.25 * k.length), k.hand] for k in keys]
