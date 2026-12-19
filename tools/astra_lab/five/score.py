"""Original lead sheets. Timing is in sixteenths, all pitch values are MIDI."""

from dataclasses import dataclass

ROOTS = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def tones(symbol):
    root = ROOTS[symbol[0]]
    return (root, (root + (3 if symbol.endswith("m") else 4)) % 12, (root + 7) % 12)


@dataclass(frozen=True)
class Study:
    title: str
    bpm: int
    meter: int
    key: str
    chords: list[str]
    # Per-bar sequence of (pitch, length); a zero pitch explicitly holds a rest.
    melody: tuple[tuple[int, ...], ...]
    style: str

    @property
    def step(self):
        return 15000 / self.bpm

    @property
    def bar(self):
        return self.meter * 4

    @property
    def length(self):
        return self.bar * len(self.chords)

    @property
    def duration(self):
        return round(self.length * self.step) + 400

    def ms(self, tick):
        return round(200 + self.step * tick)

    def lead(self):
        notes = []
        at = 0
        for row in self.melody:
            for p, n in zip(row[::2], row[1::2], strict=True):
                if p:
                    notes.append([p, at, n])
                at += n
            assert at % self.bar == 0 and sum(row[1::2]) == self.bar
        assert at == self.length
        return notes


STUDIES = (
    Study(
        "Первый снег",
        100,
        4,
        "C",
        ["C", "F", "G", "C"],
        ((72, 4, 76, 4, 79, 8), (77, 6, 76, 2, 74, 4, 72, 4), (71, 4, 74, 4, 79, 4, 77, 4), (76, 4, 74, 4, 72, 8)),
        "piano",
    ),
    Study(
        "Фонари",
        88,
        3,
        "Am",
        ["Am", "Dm", "E", "Am"],
        ((69, 4, 72, 2, 71, 2, 69, 4), (74, 6, 77, 2, 76, 4), (71, 4, 68, 4, 71, 4), (72, 4, 69, 8)),
        "piano",
    ),
    Study(
        "Письмо",
        96,
        4,
        "D",
        ["D", "G", "A", "D"],
        ((0, 2, 74, 6, 78, 4, 81, 4), (79, 8, 76, 4, 74, 4), (73, 6, 76, 2, 81, 6, 79, 2), (78, 4, 76, 4, 74, 8)),
        "voice",
    ),
    Study(
        "Прибой",
        112,
        4,
        "G",
        ["G", "Em", "C", "D"],
        ((71, 3, 74, 3, 79, 6, 0, 4), (0, 2, 76, 4, 74, 4, 71, 6), (72, 3, 76, 3, 79, 6, 0, 4), (78, 4, 76, 2, 74, 10)),
        "band",
    ),
    Study(
        "Мосты",
        108,
        4,
        "F",
        ["F", "Dm", "Gm", "C"],
        (
            (77, 4, 81, 4, 84, 6, 81, 2),
            (81, 4, 77, 4, 74, 4, 72, 4),
            (70, 6, 74, 2, 77, 4, 79, 4),
            (76, 4, 74, 4, 72, 8),
        ),
        "dense",
    ),
    Study(
        "Город в окне",
        120,
        4,
        "Em",
        ["Em", "C", "D", "B"],
        (
            (76, 2, 79, 4, 83, 6, 79, 4),
            (76, 6, 72, 4, 0, 2, 74, 4),
            (78, 2, 81, 4, 78, 6, 74, 4),
            (71, 4, 75, 4, 78, 4, 83, 4),
        ),
        "dense",
    ),
    Study(
        "Утренний свет",
        92,
        4,
        "G",
        ["G", "C", "D", "G"],
        ((67, 4, 71, 4, 74, 8), (76, 4, 79, 4, 76, 8), (74, 4, 72, 4, 69, 8), (71, 4, 69, 4, 67, 8)),
        "piano",
    ),
    Study(
        "Листопад",
        105,
        3,
        "Dm",
        ["Dm", "Gm", "A", "Dm"],
        ((74, 4, 77, 4, 81, 4), (79, 4, 77, 2, 74, 2, 70, 4), (69, 6, 73, 2, 76, 4), (77, 4, 74, 8)),
        "voice",
    ),
    Study(
        "Переулок",
        84,
        4,
        "Am",
        ["Am", "F", "G", "Am"],
        ((69, 8, 72, 4, 76, 4), (77, 6, 76, 2, 72, 4, 0, 4), (71, 2, 74, 4, 79, 6, 76, 4), (72, 6, 71, 2, 69, 8)),
        "voice",
    ),
    Study(
        "Прогулка",
        128,
        4,
        "C",
        ["C", "Am", "Dm", "G"],
        (
            (76, 2, 79, 2, 76, 4, 72, 4, 0, 4),
            (69, 4, 72, 6, 76, 6),
            (77, 2, 81, 2, 77, 4, 74, 4, 0, 4),
            (71, 4, 74, 6, 79, 6),
        ),
        "band",
    ),
    Study(
        "Отражения",
        114,
        3,
        "Em",
        ["Em", "Am", "B", "Em"],
        ((71, 4, 76, 4, 79, 4), (81, 6, 79, 2, 76, 4), (75, 2, 78, 4, 83, 4, 78, 2), (79, 4, 76, 8)),
        "band",
    ),
    Study(
        "Северная линия",
        104,
        4,
        "D",
        ["D", "Bm", "G", "A"],
        (
            (74, 3, 78, 3, 81, 8, 0, 2),
            (83, 4, 81, 2, 78, 6, 74, 4),
            (71, 3, 74, 3, 79, 8, 0, 2),
            (76, 4, 73, 2, 69, 6, 73, 4),
        ),
        "dense",
    ),
)
# Sixteen bars, A-B-A-C. The returned arrangement is evaluated as one piece.
LONG = Study(
    "Поезд домой",
    100,
    4,
    "C",
    ["C", "F", "G", "C", "Am", "F", "Dm", "G", "C", "F", "G", "C", "F", "G", "C", "C"],
    STUDIES[0].melody
    + ((69, 4, 72, 4, 76, 6, 72, 2), (77, 6, 76, 2, 72, 8), (74, 4, 77, 4, 81, 8), (79, 6, 77, 2, 74, 8))
    + STUDIES[0].melody
    + ((77, 4, 81, 4, 84, 8), (83, 4, 79, 4, 74, 4, 71, 4), (72, 6, 76, 2, 79, 4, 76, 4), (72, 16)),
    "piano",
)


def study(i):
    if type(i) is not int or not 0 <= i <= len(STUDIES):
        raise ValueError("Unknown fixture")
    return LONG if i == len(STUDIES) else STUDIES[i]
