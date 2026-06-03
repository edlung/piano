export function assignFingering(arrangement) {
  if (!arrangement) {
    return arrangement;
  }
  return {
    ...arrangement,
    rightHand: assignHandFingers(arrangement.rightHand, "right"),
    leftHand: assignHandFingers(arrangement.leftHand, "left"),
  };
}

function assignHandFingers(notes, hand) {
  const sorted = [...notes].sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
  const assigned = [];
  for (const note of sorted) {
    assigned.push({
      ...note,
      finger: note.finger ?? estimateFinger(note, assigned.at(-1), hand),
    });
  }
  return assigned;
}

function estimateFinger(note, previous, hand) {
  if (!previous) {
    return hand === "right" ? 1 : 5;
  }
  const delta = note.pitch - previous.pitch;
  const previousFinger = previous.finger ?? (hand === "right" ? 1 : 5);

  if (Math.abs(delta) >= 7) {
    return hand === "right" ? (delta > 0 ? 5 : 1) : (delta > 0 ? 1 : 5);
  }
  if (delta === 0) {
    return previousFinger;
  }
  if (hand === "right") {
    return clamp(previousFinger + Math.sign(delta), 1, 5);
  }
  return clamp(previousFinger - Math.sign(delta), 1, 5);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
