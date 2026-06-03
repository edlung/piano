import { generateExercises } from "./exercise-generator.js";

export function buildTutorPlan(chunks, progress) {
  const chunkProgress = progress?.chunks ?? {};
  const items = chunks.map((chunk) => {
    const saved = chunkProgress[chunk.id] ?? {};
    const attempts = saved.attempts ?? 0;
    const bestAccuracy = saved.bestAccuracy ?? 0;
    const mastered = Boolean(saved.mastered);
    const priority = scorePriority(attempts, bestAccuracy, mastered);
    return {
      chunkId: chunk.id,
      name: chunk.name,
      attempts,
      bestAccuracy,
      mastered,
      priority,
      reason: reasonFor(attempts, bestAccuracy, mastered),
    };
  });

  return items
    .filter((item) => !item.mastered)
    .sort((a, b) => b.priority - a.priority || a.bestAccuracy - b.bestAccuracy);
}

export function nextTutorChunk(chunks, progress) {
  return buildTutorPlan(chunks, progress)[0] ?? null;
}

export function tutorMessage(chunks, progress) {
  const plan = buildTutorPlan(chunks, progress);
  if (chunks.length === 0) {
    return "Загрузи песню, и я предложу следующий фрагмент.";
  }
  if (plan.length === 0) {
    return "Все chunks освоены. Можно поднять темп или выбрать сложнее левую руку.";
  }
  const next = plan[0];
  return `${next.name}: ${next.reason}`;
}

export function tutorExercises(chunkId, progress, arrangement) {
  return generateExercises(chunkId, progress, arrangement);
}

function scorePriority(attempts, bestAccuracy, mastered) {
  if (mastered) {
    return 0;
  }
  if (attempts === 0) {
    return 70;
  }
  if (bestAccuracy < 65) {
    return 100;
  }
  if (bestAccuracy < 85) {
    return 90;
  }
  return 75;
}

function reasonFor(attempts, bestAccuracy, mastered) {
  if (mastered) {
    return "освоено";
  }
  if (attempts === 0) {
    return "новый фрагмент, начни медленно";
  }
  if (bestAccuracy < 65) {
    return "самое проблемное место, снизь темп";
  }
  if (bestAccuracy < 85) {
    return "почти получается, закрепи ритм";
  }
  return "доведи до 90% и отметь как освоенный";
}

