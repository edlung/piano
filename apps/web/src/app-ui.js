/**
 * DOM pieces of the practice-first interface (UX pass, 2026-12).
 *
 * Each function renders one part of the page from plain data and calls back
 * for actions; none of them reads or writes application state.  main.js owns
 * the state and decides what to show; the wording and number formats come
 * from ux-format.js, so they are tested without a DOM.
 *
 * @module app-ui
 */

import { dailySummary, streakDays, todaySummary } from "./practice-history.js";
import { relativeDay } from "./recent-store.js";
import { WORDS, plural, readableTitle } from "./ux-format.js";

/** Build an element with a class and text in one line. */
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text) {
    node.textContent = text;
  }
  return node;
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

/**
 * Short messages at the bottom of the screen, replacing the old habit of
 * writing errors into the song title line.
 *
 * @param {HTMLElement} region a polite live region
 */
export function createToasts(region) {
  const temporary=new Set();
  function clearForPlayback() {
    // A short status left by the previous exercise can cover a touch key.
    // Keep errors, explicit actions and persistent notifications available.
    for(const close of temporary) close();
  }
  /**
   * @param {string} message
   * @param {{type?: "info"|"success"|"error", action?: {label: string, run: () => void},
   *   timeout?: number}} [options] timeout 0 keeps the toast until closed
   * @returns {() => void} closes the toast
   */
  function show(message, { type = "info", action = null, timeout = null } = {}) {
    const toast = el("div", `toast ${type}`);
    toast.setAttribute("role", type === "error" ? "alert" : "status");
    toast.append(el("span", "toastText", message));
    let timer = null;
    const close = () => {
      if (timer !== null) {
        clearTimeout(timer);
      }
      temporary.delete(close);
      toast.remove();
    };
    if (action) {
      const button = el("button", "primaryButton", action.label);
      button.type = "button";
      button.addEventListener("click", () => {
        close();
        action.run();
      });
      toast.append(button);
    }
    const closeButton = el("button", "toastClose", "×");
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Закрыть уведомление");
    closeButton.addEventListener("click", close);
    toast.append(closeButton);
    region.append(toast);
    // Keep at most three on screen; the oldest goes first.
    while (region.children.length > 3) {
      region.firstElementChild?.remove();
    }
    const lifetime = timeout ?? (action ? 0 : type === "error" ? 9000 : 4500);
    if (lifetime > 0) {
      if (type !== "error" && !action) temporary.add(close);
      timer = setTimeout(close, lifetime);
    }
    return close;
  }
  return { show,clearForPlayback };
}

// ---------------------------------------------------------------------------
// Side-panel tabs
// ---------------------------------------------------------------------------

/**
 * WAI-ARIA tabs: click or arrow keys switch, only the selected tab is in the
 * tab order.
 *
 * @param {HTMLButtonElement[]} tabs
 * @param {(id: string) => void} [onChange]
 * @returns {(tabId: string) => void} select a tab by its id
 */
export function initTabs(tabs, onChange = () => {}) {
  function select(tabId, { focus = false } = {}) {
    for (const tab of tabs) {
      const selected = tab.id === tabId;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      const panel = document.getElementById(tab.getAttribute("aria-controls") ?? "");
      if (panel) {
        panel.hidden = !selected;
      }
      if (selected && focus) {
        tab.focus();
      }
    }
    onChange(tabId);
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(tab.id));
    tab.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) {
        return;
      }
      event.preventDefault();
      const next = tabs[(index + step + tabs.length) % tabs.length];
      select(next.id, { focus: true });
    });
  });
  return (tabId) => select(tabId);
}

// ---------------------------------------------------------------------------
// Start screen
// ---------------------------------------------------------------------------

const LEVEL_TEXT = ["", "для начинающих", "немного практики", "посложнее"];

/**
 * @param {HTMLElement} list
 * @param {{id: string, title: string, author: string, level: number, hint: string}[]} examples
 * @param {(id: string) => void} onPick
 */
export function renderExamples(list, examples, onPick) {
  list.replaceChildren();
  for (const example of examples) {
    const item = el("li");
    const button = el("button");
    button.type = "button";
    button.dataset.example = example.id;
    const stars = "★".repeat(example.level) + "☆".repeat(Math.max(0, 3 - example.level));
    const head = el("strong", "", example.title);
    const meta = el("small");
    meta.append(el("span", "exampleStars", stars), document.createTextNode(` ${LEVEL_TEXT[example.level] ?? ""} · ${example.author}`));
    const hint = el("small", "", example.hint);
    button.append(head, meta, hint);
    button.setAttribute("aria-label", `${example.title}, ${example.author}, ${LEVEL_TEXT[example.level] ?? ""}`);
    button.addEventListener("click", () => onPick(example.id));
    item.append(button);
    list.append(item);
  }
}

/**
 * @template T
 * @param {{block: HTMLElement, list: HTMLElement}} els
 * @param {{id: string, title: string, kind: string, openedAt: string,
 *   progress?: {mastered?: number, total?: number}|null}[]} entries newest first
 * @param {{onOpen: (id: string) => void, onForget: (id: string) => Promise<T|null|undefined>,
 *   onRestore: (removed: T) => void, now?: Date}} handlers `onForget` gives what puts
 *   the piece back, null when nothing is left of it, undefined when it stays
 */
export function renderRecent({ block, list }, entries, { onOpen, onForget, onRestore, now = new Date() }) {
  list.replaceChildren();
  block.hidden = entries.length === 0;
  block.querySelector(".recentAll")?.remove();
  // The latest are what one comes for; the rest are a press away.
  const shown = entries.length <= RECENT_SHOWN + 1 ? entries.length : RECENT_SHOWN;
  list.append(...entries.slice(0, shown).map(recentItem));
  if (shown < entries.length) {
    const all = el("button", "recentAll", `Показать все · ${entries.length}`);
    all.type = "button";
    all.addEventListener("click", () => {
      const rest = entries.slice(shown).map(recentItem);
      list.append(...rest);
      all.remove();
      rest[0].querySelector("button")?.focus();
    });
    block.append(all);
  }

  function recentItem(entry) {
    const item = el("li", "recentItem");
    const button = el("button");
    button.type = "button";
    button.dataset.recent = entry.id;
    button.append(el("strong", "", readableTitle(entry.title)));
    const progress = entry.progress;
    const parts = [relativeDay(entry.openedAt, now), KIND_TEXT[entry.kind] ?? ""].filter(Boolean);
    if (progress?.total) {
      parts.push(`освоено ${progress.mastered ?? 0} из ${progress.total}`);
    }
    button.append(el("small", "", parts.join(" · ")));
    if (progress?.total) {
      const bar = el("span", "recentProgress");
      const fill = el("span");
      fill.style.width = `${Math.round(((progress.mastered ?? 0) / progress.total) * 100)}%`;
      bar.append(fill);
      button.append(bar);
    }
    button.addEventListener("click", () => onOpen(entry.id));
    const forget = el("button", "recentForget", "×");
    forget.type = "button";
    forget.title = "Убрать из списка";
    forget.setAttribute("aria-label", `Убрать «${readableTitle(entry.title)}» из недавних`);
    forget.addEventListener("click", async (event) => {
      event.stopPropagation();
      const removed = await onForget(entry.id);
      if (removed === undefined) {
        return;
      }
      // A recording takes minutes to recognise: a slip must not cost it.
      const note = el("p", "recentGone", `«${readableTitle(entry.title)}» убрана.`);
      note.setAttribute("role", "status");
      if (removed) {
        const back = el("button", "linkButton", "Вернуть");
        back.type = "button";
        back.addEventListener("click", () => onRestore(removed));
        note.append(" ", back);
      }
      item.replaceChildren(note);
      note.querySelector("button")?.focus();
    });
    item.append(button, forget);
    return item;
  }
}

const RECENT_SHOWN = 6;

const KIND_TEXT = {
  midi: "MIDI",
  example: "пример",
  audio: "из записи",
  arrangement: "аранжировка",
  project: "проект",
};

// ---------------------------------------------------------------------------
// Fragment list (side panel)
// ---------------------------------------------------------------------------

const MARK = { mastered: "✓", good: "◐", "needs-practice": "!", unseen: "○" };

/**
 * @param {HTMLElement} list
 * @param {{id: string, name: string, state: string, best: number|null, current: boolean}[]} items
 * @param {(id: string) => void} onPick
 */
export function renderFragmentList(list, items, onPick) {
  list.replaceChildren();
  for (const fragment of items) {
    const item = el("li");
    const button = el("button");
    button.type = "button";
    button.dataset.chunk = fragment.id;
    if (fragment.current) {
      button.setAttribute("aria-current", "true");
    }
    const mark = el("span", `fragmentMark ${fragment.state}`, MARK[fragment.state] ?? "○");
    mark.setAttribute("aria-hidden", "true");
    const score = el("span", "fragmentScore", fragment.best === null ? "—" : `${fragment.best} %`);
    button.append(mark, el("span", "", fragment.name), score);
    button.title = STATE_TEXT[fragment.state] ?? "";
    button.setAttribute("aria-label", `${fragment.name}: ${STATE_TEXT[fragment.state] ?? ""}${fragment.best === null ? "" : `, лучший результат ${fragment.best} %`}`);
    button.addEventListener("click", () => onPick(fragment.id));
    item.append(button);
    list.append(item);
  }
}

const STATE_TEXT = {
  mastered: "освоен",
  good: "хорошо, но ещё не освоен",
  "needs-practice": "нужна практика",
  unseen: "ещё не играли",
};

// ---------------------------------------------------------------------------
// History ("Мои занятия")
// ---------------------------------------------------------------------------

/**
 * @param {{summary: HTMLElement, chart: HTMLElement}} els
 * @param {object[]} entries practice-history entries
 * @param {Date} [now]
 */
export function renderHistory({ summary, chart }, entries, now = new Date()) {
  const days = dailySummary(entries, { days: 14, now });
  const today = todaySummary(entries, now);
  const streak = streakDays(entries, now);
  if (entries.length === 0) {
    summary.textContent = "Пока нет занятий — сыграйте первый фрагмент.";
  } else {
    const parts = [];
    parts.push(today.attempts > 0
      ? `Сегодня: ${plural(today.attempts, WORDS.attempt)}${today.minutes > 0 ? `, ${plural(today.minutes, WORDS.minute)}` : ""}`
      : "Сегодня ещё не занимались");
    if (streak > 1) {
      parts.push(`${plural(streak, WORDS.day)} подряд 🔥`);
    }
    summary.textContent = parts.join(" · ");
  }
  chart.replaceChildren();
  const max = Math.max(1, ...days.map((day) => day.attempts));
  days.forEach((day, index) => {
    const bar = el("span", `historyBar${day.attempts > 0 ? " active" : ""}${index === days.length - 1 ? " today" : ""}`);
    bar.style.height = `${Math.max(6, (day.attempts / max) * 100)}%`;
    const accuracy = day.averageAccuracy === null ? "" : `, средняя точность ${day.averageAccuracy} %`;
    bar.title = `${day.day}: ${plural(day.attempts, WORDS.attempt)}${accuracy}`;
    chart.append(bar);
  });
  chart.setAttribute("aria-label", `Занятия за две недели: ${days.filter((day) => day.attempts > 0).length} дней с практикой`);
}

// ---------------------------------------------------------------------------
// Result card and HUD
// ---------------------------------------------------------------------------

/**
 * @param {Record<string, HTMLElement>} els resultCard, resultStars, resultTitle,
 *   resultAccuracy, resultCounts, resultTempo, resultTempoText, resultWeak,
 *   resultWeakText, resultTip, resultNextButton, resultSlowerButton
 * @param {ReturnType<typeof import('./ux-format.js').attemptResultModel>} model
 * @param {{tip?: string, hasNext?: boolean}} [extra]
 */
export function renderResultCard(els, model, { tip = "", hasNext = true } = {}) {
  els.resultStars.replaceChildren();
  for (let star = 1; star <= 3; star += 1) {
    els.resultStars.append(el("span", star <= model.stars ? "" : "off", "★"));
  }
  els.resultStars.setAttribute("aria-label", `${model.stars} из 3 звёзд`);
  els.resultTitle.textContent = model.title;
  els.resultAccuracy.textContent = model.accuracyText;
  els.resultCounts.textContent = model.countsText;
  els.resultTempo.hidden = !model.tempoChange;
  els.resultTempoText.textContent = model.tempoChange?.text ?? "";
  els.resultWeak.hidden = !model.weakText;
  els.resultWeakText.textContent = model.weakText ?? "";
  els.resultTip.textContent = tip;
  els.resultTip.hidden = !tip;
  els.resultNextButton.hidden = !hasNext;
  // The suggested next step is the highlighted one.
  els.resultNextButton.classList.toggle("primaryButton", model.nextAction === "next" && hasNext);
  els.resultSlowerButton.classList.toggle("primaryButton", model.nextAction === "slower");
  els.resultRetryButton.classList.toggle("primaryButton", model.nextAction === "repeat" || (model.nextAction === "next" && !hasNext));
  els.resultCard.hidden = false;
}

/**
 * @param {Record<string, HTMLElement>} els hud, hudAccuracy, hudStreak, hudHits, hudMisses, hudExtras
 * @param {{hits: number, misses: number, extras: number, streak: number}} stats
 */
export function renderHud(els, { hits, misses, extras, streak }) {
  const judged = hits + misses + extras;
  els.hudAccuracy.textContent = judged > 0 ? `${Math.round((hits / judged) * 100)} %` : "—";
  els.hudStreak.textContent = String(streak);
  els.hudHits.textContent = String(hits);
  els.hudMisses.textContent = String(misses);
  els.hudExtras.textContent = String(extras);
}
