import { generateExercises } from "./exercise-generator.js";
import { isLearned } from "./ux-format.js";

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

/** @param {(chunk: {id: string, name: string}) => string} [nameOf] display name of a chunk */
export function tutorMessage(chunks, progress, nameOf = null) {
  const plan = buildTutorPlan(chunks, progress);
  if (chunks.length === 0) {
    return "Откройте песню — я подскажу, с какого фрагмента начать.";
  }
  if (plan.length === 0) {
    return isLearned(progress, chunks)
      ? "Пьеса выучена. Возвращайтесь к ней иногда — пальцы забывают быстрее головы."
      : "Все фрагменты освоены! Осталось сыграть пьесу целиком при 100 %.";
  }
  const next = plan[0];
  const chunk = chunks.find((candidate) => candidate.id === next.chunkId);
  const name = nameOf && chunk ? nameOf(chunk) : next.name;
  return `${name}: ${next.reason}.`;
}

export function tutorExercises(chunkId, progress, arrangement, options) {
  return generateExercises(chunkId, progress, arrangement, options);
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
    return "новый фрагмент — начните медленно";
  }
  if (bestAccuracy < 65) {
    return "самое трудное место — сыграйте медленнее";
  }
  if (bestAccuracy < 85) {
    return "почти получается — закрепите ритм";
  }
  return "доведите до 90 %, и фрагмент будет освоен";
}

