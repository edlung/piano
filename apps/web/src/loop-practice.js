export function normalizeRepeatCount(value) {
  if (value === true || value === "loop" || value === "infinite" || value === Infinity) {
    return Infinity;
  }
  const count = Number(value);
  if (!Number.isFinite(count)) {
    return 1;
  }
  return Math.max(1, Math.min(8, Math.trunc(count)));
}

export function shouldContinueLoop(currentRepeat, repeatCount) {
  const count = normalizeRepeatCount(repeatCount);
  return count === Infinity || currentRepeat < count;
}

export function loopStatus(currentRepeat, repeatCount) {
  const total = normalizeRepeatCount(repeatCount);
  if (total === Infinity) {
    return `Цикл ${currentRepeat}/∞`;
  }
  return total <= 1 ? "Один проход" : `Повтор ${currentRepeat}/${total}`;
}
