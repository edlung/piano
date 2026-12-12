export function summarizePractice(stats, expectedCount, tempoPercent) {
  const totalExpected = Math.max(0, expectedCount);
  const hits = Math.max(0, stats.hits ?? 0);
  const misses = Math.max(0, stats.misses ?? 0);
  const extras = Math.max(0, stats.extras ?? 0);
  const attempted = hits + misses;
  const accuracy = totalExpected === 0 ? 0 : Math.min(100, Math.round((hits / totalExpected) * 100));
  const timingGrade = extras > hits * 0.35 ? "messy" : misses > hits * 0.25 ? "unstable" : "steady";
  const nextTempoPercent = recommendTempo(tempoPercent, accuracy, extras);

  return {
    expected: totalExpected,
    hits,
    misses,
    extras,
    attempted,
    accuracy,
    timingGrade,
    nextTempoPercent,
    message: recommendationMessage(accuracy, extras, nextTempoPercent, tempoPercent),
  };
}

export function recommendTempo(tempoPercent, accuracy, extras) {
  const current = Number(tempoPercent);
  if (accuracy >= 90 && extras <= 2) {
    return Math.min(120, current + 5);
  }
  if (accuracy < 65 || extras > 8) {
    return Math.max(40, current - 10);
  }
  if (accuracy < 80) {
    return Math.max(40, current - 5);
  }
  return current;
}

function recommendationMessage(accuracy, extras, nextTempo, currentTempo) {
  if (accuracy >= 90 && extras <= 2 && nextTempo > currentTempo) {
    return "Хорошо — можно поднять темп.";
  }
  if (accuracy < 65) {
    return "Сыграйте этот фрагмент ещё раз, медленнее.";
  }
  if (extras > 8) {
    return "Лишних нот многовато — сыграйте медленнее и аккуратнее.";
  }
  if (accuracy < 80) {
    return "Почти получилось. Повторите медленнее, держите ритм.";
  }
  return "Темп подходит — закрепите ещё одним повтором.";
}

