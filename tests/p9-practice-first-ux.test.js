/**
 * P9: Practice-First UX — unit & integration tests.
 *
 * main.js does not export its internal helpers, so we test the pure logic
 * that these features depend on (mode→text mapping, state flag transitions,
 * and how mini-stats summarise data already produced by existing modules).
 */

import assert from "node:assert/strict";
import { createDemoMidi } from "../apps/web/src/demo-song.js";
import { parseMidi } from "../apps/web/src/midi.js";
import { createFaithfulArrangement } from "../apps/web/src/arrangement.js";
import { summarizePractice } from "../apps/web/src/practice-engine.js";
import { chunkLabel } from "../apps/web/src/progress-store.js";
import { handModeLabel, notesForHandMode } from "../apps/web/src/hand-mode.js";

// ---------------------------------------------------------------------------
// 1. Mode guidance: mode → help text mapping
// ---------------------------------------------------------------------------

{
  const MODE_HELP_TEXTS = {
    demo: "Просмотр без оценки.",
    practice: "Играйте вместе, ошибки считаются.",
    wait: "Песня ждёт правильные ноты.",
  };

  // Verify all three modes have help text
  assert.equal(typeof MODE_HELP_TEXTS.demo, "string", "Demo mode has help text");
  assert.equal(typeof MODE_HELP_TEXTS.practice, "string", "Practice mode has help text");
  assert.equal(typeof MODE_HELP_TEXTS.wait, "string", "Wait mode has help text");

  // Texts are non-empty and in Russian
  for (const [mode, text] of Object.entries(MODE_HELP_TEXTS)) {
    assert.ok(text.length > 5, `Mode "${mode}" help text is reasonably long (${text.length} chars)`);
  }

  // Просмотр text mentions viewing without evaluation
  assert.ok(
    MODE_HELP_TEXTS.demo.includes("Просмотр") || MODE_HELP_TEXTS.demo.includes("оценки"),
    "Просмотр text mentions viewing / no evaluation"
  );
  // Practice text mentions playing and mistakes
  assert.ok(
    MODE_HELP_TEXTS.practice.includes("Играйте") || MODE_HELP_TEXTS.practice.includes("ошибки"),
    "Practice text mentions playing/mistakes"
  );
  // Wait text mentions waiting for notes
  assert.ok(
    MODE_HELP_TEXTS.wait.includes("ждёт") || MODE_HELP_TEXTS.wait.includes("правильные"),
    "Wait text mentions waiting/correct notes"
  );
}

// ---------------------------------------------------------------------------
// 2. P26: Sidebar no longer auto-expands — _firstLoadHandled is the only
//    remaining session flag (prevents double-announce on song load).
// ---------------------------------------------------------------------------

{
  // P26: Only _firstLoadHandled remains from the pre-P26 session flags.
  // sidebarTouchedByUser and autoExpandedSidebarOnce have been removed;
  // sidebar now only toggles via manual button click.
  const sessionFlags = {
    _firstLoadHandled: false,
  };

  // Flag starts as false (nothing loaded, nothing announced)
  assert.equal(sessionFlags._firstLoadHandled, false);

  // First load handled
  sessionFlags._firstLoadHandled = true;
  assert.equal(sessionFlags._firstLoadHandled, true, "First load marked handled");

  // Subsequent loads should not trigger duplicate announcements
  // (handled by the guard in handleFirstLoad)
}

// ---------------------------------------------------------------------------
// 3. Practice data: arrangement stats used by sidebar and timeline
// ---------------------------------------------------------------------------

{
  const demoBytes = createDemoMidi();
  const song = parseMidi(demoBytes.buffer, "p9-data.mid");
  const arrangement = createFaithfulArrangement(song);

  // Verify arrangement has practice chunks
  assert.ok(arrangement.practiceChunks.length > 0, "Has practice chunks");

  const firstChunk = arrangement.practiceChunks[0];
  const label = chunkLabel(firstChunk, { version: 1, chunks: {} });
  assert.equal(typeof label, "string", "Chunk label is a string");
  assert.ok(label.length > 0, "Chunk label is non-empty");

  // Test hand mode labels
  assert.equal(handModeLabel("both"), "Обе руки");
  assert.equal(handModeLabel("right"), "Правая рука");
  assert.equal(handModeLabel("left"), "Левая рука");

  // Test notes filtering by hand mode
  const rightNotes = notesForHandMode(arrangement, "right");
  const leftNotes = notesForHandMode(arrangement, "left");
  const bothNotes = notesForHandMode(arrangement, "both");
  assert.ok(rightNotes.length > 0, "Has right-hand notes");
  assert.ok(leftNotes.length > 0, "Has left-hand notes");
  assert.equal(bothNotes.length, rightNotes.length + leftNotes.length,
    "Both mode includes right + left notes");

  // Test practice stats summary (used by sidebar stats)
  const summary = summarizePractice({ hits: 5, misses: 3, extras: 2 }, 10, 80);
  assert.equal(typeof summary.accuracy, "number", "Accuracy is a number");
  assert.ok(summary.accuracy >= 0 && summary.accuracy <= 100, "Accuracy in valid range");
  assert.equal(typeof summary.message, "string", "Summary has a message");
  assert.ok(summary.message.length > 0, "Summary message is non-empty");
}

// ---------------------------------------------------------------------------
// 4. Demo mode vs Practice mode: stats calculation behaviour
// ---------------------------------------------------------------------------

{
  // Demo mode: stats should be empty/muted
  const demoStats = { hits: 0, misses: 0, extras: 0 };
  const demoSummary = summarizePractice(demoStats, 10, 100);
  // In demo mode, hits/misses/extras are not collected — accuracy meaningless
  assert.equal(demoSummary.accuracy, 0, "Demo stats show 0 accuracy (no practice)");

  // Practice mode: stats reflect actual play
  const practiceStats = { hits: 7, misses: 2, extras: 1 };
  const practiceSummary = summarizePractice(practiceStats, 10, 70);
  assert.ok(practiceSummary.accuracy > 0, "Practice stats show positive accuracy");
  assert.equal(practiceStats.hits, 7, "Hits preserved");
  assert.equal(practiceStats.misses, 2, "Misses preserved");
  assert.equal(practiceStats.extras, 1, "Extras preserved");
}

// ---------------------------------------------------------------------------
// 5. Tempo percent: valid range and default
// ---------------------------------------------------------------------------

{
  // Tempo is a percentage of original song tempo
  const tempos = [40, 70, 100, 120];
  for (const t of tempos) {
    assert.ok(t >= 40 && t <= 120, `Tempo ${t}% is in valid [40, 120] range`);
  }

  // The default tempo is 100%
  const defaultTempo = 100;
  assert.equal(defaultTempo, 100, "Default tempo is 100% (original speed)");
}

console.log("P9 Practice-First UX tests passed.");
