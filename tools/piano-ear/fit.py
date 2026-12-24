"""Fit the weights of piano-ear.js to what collect.mjs wrote.

    .venv/bin/python3 tools/piano-ear/fit.py DIR

Prints, for each rule, how well weights fitted on the other pianos do on one
they have not heard, and then the weights fitted on all of them.
"""
import json
import sys
from pathlib import Path

import numpy as np

DIR = Path(sys.argv[1])


# Where two clues of piano-ear.js say that another octave was struck.
LOWER, HIGHER = 5, 7


def fit(clues, struck, strength=0.5):
    """Logistic regression; the last weight is the threshold."""
    # A slip of the bench spoils one note.  A hand that sits an octave off spoils
    # them all, so letting that pass is counted as three mistakes.
    octave = (struck == 0) & ((clues[:, LOWER] >= 0.5) | (clues[:, HIGHER] >= 0.5))
    cost = np.where(octave, 3.0, 1.0)
    middle, spread = clues.mean(0), clues.std(0) + 1e-9
    z = np.c_[(clues - middle) / spread, np.ones(len(clues))]
    w = np.zeros(z.shape[1])
    for _ in range(40):
        p = 1 / (1 + np.exp(-z @ w))
        slope = z.T @ (cost * (p - struck)) + strength * np.r_[w[:-1], 0]
        bend = (z * (cost * p * (1 - p))[:, None]).T @ z + strength * np.eye(len(w))
        w -= np.linalg.solve(bend, slope)
    return np.r_[w[:-1] / spread, w[-1] - (w[:-1] * middle / spread).sum()]


for rule in ("due", "ringing", "wrong"):
    rows = np.array([row for lane in (0, 1) for row in json.loads((DIR / f"{rule}{lane}.json").read_text())], float)
    # A string that was still sounding has a rule of its own.
    if rule != "ringing":
        rows = rows[rows[:, 3] == 0]
    piano, struck, clues = rows[:, 0], rows[:, 1], rows[:, 4:]
    print(f"{rule}: {int(struck.sum())} struck, {int((struck == 0).sum())} not")
    score = np.zeros(len(rows))
    for unheard in np.unique(piano):
        w = fit(clues[piano != unheard], struck[piano != unheard])
        score[piano == unheard] = clues[piano == unheard] @ w[:-1] + w[-1]
    for missed in (0.02, 0.05, 0.1) if rule != "wrong" else (0.3, 0.5):
        threshold = np.quantile(score[struck == 1], missed)
        print(f"  on an unheard piano: {missed:.0%} missed, {np.mean(score[struck == 0] >= threshold):.1%} taken for struck")
    print("  weights", [round(float(v), 2) for v in fit(clues, struck)])
