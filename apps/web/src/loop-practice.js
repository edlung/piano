export function normalizeRepeatCount(value) {
  const count = Number(value);
  if (!Number.isFinite(count)) {
    return 1;
  }
  return Math.max(1, Math.min(8, Math.trunc(count)));
}

export function shouldContinueLoop(currentRepeat, repeatCount) {
  return currentRepeat < normalizeRepeatCount(repeatCount);
}

export function loopStatus(currentRepeat, repeatCount) {
  const total = normalizeRepeatCount(repeatCount);
  return total <= 1 ? "Single pass" : `Repeat ${currentRepeat}/${total}`;
}

