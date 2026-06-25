/**
 * P14: Progress-First UX — unit tests for new helper functions.
 *
 * Tests the pure logic exported from progress-store.js:
 *  - chunkProgressState
 *  - chunkProgressMeta
 *  - sessionRecommendation
 *
 * These helpers feed the timeline indicators, session summary banner,
 * and next-recommended-chunk UI without touching DOM.
 */

import assert from "node:assert/strict";
import {
  chunkProgressMeta,
  chunkProgressState,
  sessionRecommendation,
} from "../apps/web/src/progress-store.js";

// ---------------------------------------------------------------------------
// 1. chunkProgressState — maps chunk progress → semantic state
// ---------------------------------------------------------------------------

{
  // Unseen: no entry at all
  assert.equal(
    chunkProgressState({ version: 1, chunks: {} }, "chunk-1"),
    "unseen",
    "Missing chunk → unseen"
  );

  // Unseen: zero attempts
  assert.equal(
    chunkProgressState(
      { version: 1, chunks: { "chunk-1": { attempts: 0, bestAccuracy: 0, mastered: false } } },
      "chunk-1"
    ),
    "unseen",
    "Zero attempts → unseen"
  );

  // Mastered: bestAccuracy >= 90 and mastered flag true
  assert.equal(
    chunkProgressState(
      { version: 1, chunks: { "chunk-1": { attempts: 3, bestAccuracy: 92, mastered: true } } },
      "chunk-1"
    ),
    "mastered",
    "Mastered chunk → mastered"
  );

  // Good: accuracy >= 65 but not mastered
  assert.equal(
    chunkProgressState(
      { version: 1, chunks: { "chunk-2": { attempts: 2, bestAccuracy: 72, mastered: false } } },
      "chunk-2"
    ),
    "good",
    "72% accuracy → good"
  );

  // Good: accuracy exactly at 65 boundary
  assert.equal(
    chunkProgressState(
      { version: 1, chunks: { "chunk-3": { attempts: 1, bestAccuracy: 65, mastered: false } } },
      "chunk-3"
    ),
    "good",
    "65% accuracy → good (boundary)"
  );

  // Needs practice: accuracy below 65
  assert.equal(
    chunkProgressState(
      { version: 1, chunks: { "chunk-4": { attempts: 3, bestAccuracy: 42, mastered: false } } },
      "chunk-4"
    ),
    "needs-practice",
    "42% accuracy → needs-practice"
  );

  // Needs practice: accuracy exactly at 64
  assert.equal(
    chunkProgressState(
      { version: 1, chunks: { "chunk-5": { attempts: 2, bestAccuracy: 64, mastered: false } } },
      "chunk-5"
    ),
    "needs-practice",
    "64% accuracy → needs-practice (just below 65)"
  );

  // Mastered takes priority over accuracy — already mastered trumps
  assert.equal(
    chunkProgressState(
      { version: 1, chunks: { "chunk-6": { attempts: 5, bestAccuracy: 95, mastered: true } } },
      "chunk-6"
    ),
    "mastered",
    "Mastered flag → mastered regardless of accuracy"
  );

  // Null/undefined progress
  assert.equal(chunkProgressState(null, "chunk-x"), "unseen", "Null progress → unseen");
  assert.equal(chunkProgressState(undefined, "chunk-x"), "unseen", "Undefined progress → unseen");
}

// ---------------------------------------------------------------------------
// 2. chunkProgressMeta — returns label, title, and state
// ---------------------------------------------------------------------------

{
  const progress = {
    version: 1,
    chunks: {
      "c-m": { attempts: 3, bestAccuracy: 92, mastered: true },
      "c-g": { attempts: 2, bestAccuracy: 72, mastered: false },
      "c-n": { attempts: 4, bestAccuracy: 44, mastered: false },
      "c-u": { attempts: 0, bestAccuracy: 0, mastered: false },
    },
  };

  // Mastered
  const mastered = chunkProgressMeta(progress, "c-m", "Фрагмент 1");
  assert.equal(mastered.state, "mastered");
  assert.equal(mastered.label, "освоен");
  assert.ok(mastered.title.includes("освоен"), "Title mentions 'освоен'");
  assert.ok(mastered.title.includes("Фрагмент 1"), "Title includes chunk name");
  assert.ok(mastered.title.includes("92%"), "Title includes accuracy");

  // Good
  const good = chunkProgressMeta(progress, "c-g", "Фрагмент 2");
  assert.equal(good.state, "good");
  assert.equal(good.label, "хорошо");
  assert.ok(good.title.includes("хорошо"), "Title mentions 'хорошо'");
  assert.ok(good.title.includes("72%"), "Title includes accuracy");

  // Needs practice
  const needs = chunkProgressMeta(progress, "c-n", "Фрагмент 3");
  assert.equal(needs.state, "needs-practice");
  assert.equal(needs.label, "нужна практика");
  assert.ok(needs.title.includes("требует практики"), "Title mentions practice needed");
  assert.ok(needs.title.includes("44%"), "Title includes accuracy");

  // Unseen
  const unseen = chunkProgressMeta(progress, "c-u", "Фрагмент 4");
  assert.equal(unseen.state, "unseen");
  assert.equal(unseen.label, "не тренировался");
  assert.ok(unseen.title.includes("ещё не тренировался"), "Title mentions not practiced");

  // Missing chunk entirely
  const missing = chunkProgressMeta(progress, "nonexistent", "Фрагмент X");
  assert.equal(missing.state, "unseen");
  assert.equal(missing.label, "не тренировался");
}

// ---------------------------------------------------------------------------
// 3. sessionRecommendation — maps accuracy → recommendation level + text
// ---------------------------------------------------------------------------

{
  const chunkName = "Фрагмент A";

  // Low accuracy: repeat
  const low = sessionRecommendation(
    { accuracy: 40, hits: 4, misses: 6, extras: 2, tempoPercent: 60 },
    chunkName
  );
  assert.equal(low.level, "repeat");
  assert.ok(low.text.includes("Повторите"), "Low accuracy → 'repeat' recommendation");
  assert.ok(low.text.includes(chunkName), "Recommendation includes chunk name");

  // Borderline low (exactly 64)
  const borderline = sessionRecommendation(
    { accuracy: 64, hits: 6, misses: 4, extras: 1 },
    chunkName
  );
  assert.equal(borderline.level, "repeat");
  assert.ok(borderline.text.includes("Повторите"), "64% → repeat recommendation");

  // Medium: faster/cleaner
  const medium = sessionRecommendation(
    { accuracy: 78, hits: 8, misses: 2, extras: 2 },
    chunkName
  );
  assert.equal(medium.level, "faster");
  assert.ok(medium.text.includes("Хорошо"), "78% → faster recommendation");

  // Medium with many extras
  const extras = sessionRecommendation(
    { accuracy: 82, hits: 8, misses: 2, extras: 7 },
    chunkName
  );
  assert.equal(extras.level, "faster");
  assert.ok(extras.text.includes("Попробуйте"), "82% with 7 extras → faster/cleaner recommendation");

  // Good: next
  const good = sessionRecommendation(
    { accuracy: 88, hits: 9, misses: 1, extras: 1 },
    chunkName
  );
  assert.equal(good.level, "next");
  assert.ok(good.text.includes("Отлично"), "88% → 'next' recommendation");

  // Perfect: next
  const perfect = sessionRecommendation(
    { accuracy: 100, hits: 10, misses: 0, extras: 0 },
    chunkName
  );
  assert.equal(perfect.level, "next");
  assert.ok(perfect.text.includes("Отлично"), "100% → 'next' recommendation");

  // Edge: missing fields default to 0
  const sparse = sessionRecommendation({}, chunkName);
  assert.equal(sparse.level, "repeat", "Empty summary → repeat (0% accuracy)");
  assert.ok(sparse.text.includes(chunkName), "Even edge case includes chunk name");

  // Accuracy exactly at 85 — falls to "next" (not < 85, extras ≤ 5)
  const at85 = sessionRecommendation(
    { accuracy: 85, hits: 8, misses: 2, extras: 2 },
    chunkName
  );
  assert.equal(at85.level, "next", "85% with 2 extras → next (exactly at 85% threshold)");

  // Extras exactly at 6 — should trigger faster
  const extras6 = sessionRecommendation(
    { accuracy: 90, hits: 9, misses: 1, extras: 6 },
    chunkName
  );
  assert.equal(extras6.level, "faster", "90% with 6 extras → faster (extras > 5)");
}

console.log("P14 Progress-First UX tests passed.");
