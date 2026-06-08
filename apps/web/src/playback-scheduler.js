export function notesDueSince(notes, previousBeat, currentBeat, scheduledIds, epsilon = 0.001) {
  if (!Number.isFinite(currentBeat)) {
    return [];
  }
  const fromBeat = Number.isFinite(previousBeat) ? previousBeat : currentBeat - epsilon;
  const lower = Math.min(fromBeat, currentBeat);
  const upper = Math.max(fromBeat, currentBeat);
  return notes.filter((note) => {
    if (scheduledIds?.has(note.id)) {
      return false;
    }
    const startBeat = Number(note.startBeat);
    if (!Number.isFinite(startBeat)) {
      return false;
    }
    return startBeat > lower && startBeat <= upper + epsilon;
  });
}
