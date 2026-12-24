import {lessonEntry} from "./lesson-entry.js";
import { installMarkup } from "./markup.js";
import {createDesk} from "./desk.js";
import { coverFor } from "./covers.js";
import { icon } from "./icons.js";
import { installTimeline } from "./timeline.js";
import { createSheets } from "./sheets.js";
import { savePreferences } from "./preferences.js";
import { readableTitle } from "../ux-format.js";

const $ = (id) => document.getElementById(id);
const speedText = (value) => value + " %";
const landscape = new URL("./art/nocturne.webp", import.meta.url).href;

function symbol(id, name, label, shortcut = "") {
  const node = $(id);
  if (node.dataset.symbol === name) return;
  node.dataset.symbol = name;
  node.innerHTML = icon(name);
  node.setAttribute("aria-label", label);
  node.title = label + shortcut;
}

function menus() {
  function close() {
    for (const menu of document.querySelectorAll(".ms .popup")) menu.setAttribute("hidden", "");
    for (const id of ["speed", "loop"]) $(id).setAttribute("aria-expanded", "false");
  }
  function setup(id, menuId, title, options, pick) {
    const opener = $(id),
      menu = $(menuId);
    opener.onclick = (event) => {
      const opening = menu.hidden;
      close();
      if (!opening) return;
      opener.setAttribute("aria-expanded", "true");
      menu.hidden = false;
      menu.innerHTML = "<strong>" + title + "</strong>";
      for (const [text, value, selected] of options()) {
        const button = document.createElement("button");
        button.innerHTML = text + (selected ? icon("check") : "");
        button.setAttribute("aria-pressed", String(selected));
        button.onclick = () => {
          close();
          pick(value);
          opener.focus({ preventScroll: true });
        };
        menu.append(button);
      }
      // Opened from the keyboard, the menu takes the arrows at once.
      const chosen = /** @type {HTMLElement} */ (menu.querySelector('[aria-pressed="true"]') ?? menu.querySelector("button"));
      if (event.detail === 0) chosen?.focus();
    };
    menu.onkeydown = (event) => {
      const items = [...menu.querySelectorAll("button")];
      const at = items.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
      const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      items[(to + items.length) % items.length].focus();
    };
  }
  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element) || !e.target.closest(".popup-anchor")) close();
  });
  document.addEventListener("keydown", (e) => {
    const open = document.querySelector(".ms .popup:not([hidden])");
    if (e.key === "Escape" && open) {
      e.preventDefault();
      if (open.contains(document.activeElement)) {
        /** @type {HTMLElement} */ (open.closest(".popup-anchor").querySelector("[aria-haspopup]")).focus();
      }
      close();
    }
  });
  return setup;
}

export function installMotion(app) {
  const { doc, state, prefs, elements: el } = app;
  installMarkup();
  const entry=lessonEntry(app);
  const desk=createDesk(app);
  const track = installTimeline(app, seek);
  const sheets = createSheets(app, { volume, apply, changeView, sidebar, midiConnected: () => midiLinked });
  const importAnchor = document.createComment("import progress");
  el.importPill.before(importAnchor);
  let oldVolume = prefs.volume || 70;
  let lastSong;
  let focus = false;
  let midiLinked = false;
  let sidebarOpener = null;
  const systemMotion = matchMedia("(prefers-reduced-motion: reduce)");
  systemMotion.addEventListener("change", () => {
    if (prefs.motionOverride != null) return;
    prefs.reduced = systemMotion.matches;
    apply();
  });
  function apply() {
    document.body.classList.toggle("motion", prefs.enabled);
    document.body.classList.toggle("plain", !prefs.bg);
    document.body.classList.toggle("reduced", prefs.reduced);
    document.body.classList.toggle("solfege", prefs.naming === "solfege");
    savePreferences(prefs);
    app.renderer.invalidateLayout();
    app.renderer.invalidateTheme();
    app.draw();
  }
  function volume(value) {
    prefs.volume = Number(value);
    if (prefs.volume) oldVolume = prefs.volume;
    app.audio.setVolume(prefs.volume / 100);
    const slider = /** @type {HTMLInputElement} */ ($("volume"));
    slider.value = String(value);
    slider.style.setProperty("--volume", value + "%");
    symbol("mute", prefs.volume ? "loud" : "mute", prefs.volume ? "Выключить звук" : "Включить звук");
    savePreferences(prefs);
  }
  function entrance() {
    if (prefs.reduced || !prefs.enabled) return;
    const easing = "cubic-bezier(.18,.78,.19,1)";
    const keys = [...el.keyboard.children];
    keys.forEach((key, i) => {
      key.animate(
        [
          { translate: "0 -11px", opacity: 0.54 },
          { translate: "0 0", opacity: 1 },
        ],
        { duration: 400, delay: (220 * i) / keys.length, easing, fill: "backwards" },
      );
    });
    el.canvas.animate(
      [
        { opacity: 0.26, translate: "0 -45px" },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: 760, easing },
    );
    $("wave").animate([{ scale: "1 .16" }, { scale: "1 1" }], { duration: 650, easing });
  }
  function songChanged() {
    if (!prefs.enabled || !doc.song) return;
    const example = app.examples.find((item) => item.title === doc.song.title);
    $("title").textContent = readableTitle(doc.song.title);
    $("composer").textContent = example?.id === "clair" ? "Учебная обработка" : example?.author || el.songMeta.textContent;
    /** @type {HTMLImageElement} */ (document.querySelector(".ms .cover")).src = coverFor(doc.song.title);
    if (doc.song !== lastSong) {
      lastSong = doc.song;
      queueMicrotask(entry.refresh);
      sheets.close();
      requestAnimationFrame(entrance);
    }
    track.measure();
    desk.refresh();
    sync();
  }
  function sync() {
    entry.sync();
    if (!prefs.enabled) return;
    const on = state.playing;
    desk.transport();
    symbol("play", on ? "pause" : "play", on ? "Пауза" : "Воспроизвести", " (Пробел)");
    for (const side of ["left", "right"]) {
      const selected = el.handModeSelect.value;
      $(side).setAttribute("aria-pressed", String(selected === "both" || selected === side));
    }
    $("beat").setAttribute("aria-pressed", String(el.metronomeToggle.checked));
    $("learn").setAttribute("aria-pressed", String(el.modeSelect.value === "wait"));
    $("loop").setAttribute("aria-pressed", String(app.loopEnabled()));
    $("speed").querySelector("span").textContent = speedText(state.tempoPercent);
    const wait = el.modeSelect.value === "wait";
    const mode = {demo:"Слушаю", wait:"Разбор", practice:"С оценкой"}[el.modeSelect.value];
    $("practice").querySelector("span").textContent = mode;
    $("practice").setAttribute("aria-label", "Режим занятия · " + mode);
    $("practice").title = "Выбрать режим занятия";
    $("learn").querySelector("span").textContent = wait ? "Слушать" : "Разбор";
    $("learn").title = wait ? "Послушать без оценки" : "Разбор по нотам";
    $("learn").setAttribute("aria-label", $("learn").title);
    // Letters on the keys matter only to someone about to play them.
    document.body.classList.toggle(
      "typing",
      el.modeSelect.value !== "demo" && !midiLinked && !app.listening(),
    );
    track.sections();
  }
  function changeView(enabled) {
    if (!el.shell.classList.contains("sidebarCollapsed")) app.toggleSidebar();
    const changed = prefs.enabled !== enabled;
    prefs.enabled = enabled;
    desk.layout();
    entry.refresh();
    if (changed) app.renameNotes();
    apply();
    if (enabled) {
      $("motionTop").append(el.importPill);
      showLandscape();
      app.preview();
      songChanged();
    } else {
      importAnchor.after(el.importPill);
      setFocus(false);
    }
    app.updateTimelineUi();
  }
  /** The picture fades in whole; drawn as it arrives it would unroll in strips. */
  function showLandscape() {
    const picture = new Image();
    picture.src = landscape;
    picture
      .decode()
      .catch(() => {})
      .then(() => document.body.classList.add("scenery"));
  }
  /** The stand is set: lift the dark sheet index.html drew over it. */
  function reveal() {
    const boot = document.querySelector(".boot");
    document.body.classList.remove("booting");
    boot?.classList.add("lifted");
    setTimeout(() => boot?.remove(), 450);
  }
  function sidebar(id) {
    const shown = !el.shell.classList.contains("sidebarCollapsed");
    if (!shown) {
      sidebarOpener = document.activeElement;
      app.toggleSidebar();
    }
    if (id) $(id).click();
    desk.refresh();
    $("motionClose").focus({preventScroll:true});
  }
  function seek(beat) {
    if (!doc.arrangement) return;
    const range = app.selectedChunk();
    if (range.id !== "__full__" && (beat < range.startBeat || beat >= range.endBeat)) {
      app.resetBarSelection();
      app.setLoopEnabled(false);
      el.chunkSelect.value = "__full__";
      el.chunkSelect.dispatchEvent(new Event("change"));
    }
    app.seekToBeat(beat);
  }
  function skip(seconds) {
    if (!doc.arrangement) return;
    const map = doc.timeMap;
    const to = map.beatToSeconds(app.currentBeat()) + (seconds * state.tempoPercent) / 100;
    seek(map.secondsToBeat(Math.max(0, to)));
    if (!prefs.reduced)
      el.canvas.animate(
        [
          { translate: "0 " + (seconds < 0 ? 35 : -35) + "px", opacity: 0.5 },
          { translate: "0 0", opacity: 1 },
        ],
        { duration: 200, easing: "ease-out" },
      );
  }
  function loop(bars) {
    const start = app.barIndexAtBeat(app.currentBeat());
    const now = app.currentBeat();
    app.setLoopEnabled(!!bars);
    if (bars > 0) {
      app.selectBarRange(start, start + bars - 1);
      el.chunkSelect.dispatchEvent(new Event("change"));
      app.seekToBeat(app.selectedChunk().startBeat);
    } else {
      app.resetBarSelection();
      el.chunkSelect.value = "__full__";
      el.chunkSelect.dispatchEvent(new Event("change"));
      app.seekToBeat(now);
    }
  }
  function setFocus(value) {
    focus = value;
    document.body.classList.toggle("focus", value);
    symbol("expand", value ? "reduce" : "expand", value ? "Выйти из полноэкранного режима" : "На весь экран");
  }

  function start() {
    const popup = menus();
    popup(
      "speed",
      "speeds",
      "Скорость",
      () => [40, 50, 65, 75, 90, 100, 110, 120].map((v) => [speedText(v), v, v === state.tempoPercent]),
      app.setTempoPercent,
    );
    popup(
      "loop",
      "loops",
      "Повтор",
      () => {
        const range = state.barSelection;
        const active = !app.loopEnabled() ? 0 : range ? range.endBar - range.startBar + 1 : -1;
        return [
          ["Выключен", 0],
          ["2 такта", 2],
          ["4 такта", 4],
          ["8 тактов", 8],
          ["Вся пьеса", -1],
        ].map(([name, v]) => [name, v, v === active]);
      },
      loop,
    );
    for (const b of document.querySelectorAll(".ms [data-panel]")) {
      b.addEventListener("click", () => {
        // WebKit does not focus a mouse-clicked button. Keep the opener for Escape.
        if (b instanceof HTMLElement) b.focus({preventScroll:true});
        const name = b.getAttribute("data-panel");
        if (name === "progress") sidebar("tabPractice");
        else if (name === "midi") app.connectMidi();
        else sheets.open(name);
      });
    }
    $("motionClose").onclick = () => {
      app.toggleSidebar();
      (sidebarOpener?.isConnected && sidebarOpener.offsetWidth ? sidebarOpener : $("practice")).focus({preventScroll:true});
    };
    $("home").onclick = (e) => {
      e.preventDefault();
      if (!el.shell.classList.contains("sidebarCollapsed")) app.toggleSidebar();
      app.studio.open("home");
    };
    $("practice").onclick = () => {
      $("practice").focus({preventScroll:true});
      if (!el.shell.classList.contains("sidebarCollapsed")) app.toggleSidebar();
      sheets.open("lesson");
    };
    $("switchToMotion").onclick = () => changeView(true);
    $("play").onclick = app.togglePlayback;
    $("restart").onclick = () => {
      app.stopPlayback({ showPartial: true });
      el.chunkSelect.value = "__full__";
      app.setLoopEnabled(false);
      app.seekToBeat(0);
    };
    $("back").onclick = () => skip(-5);
    $("forward").onclick = () => skip(5);
    $("beat").onclick = () => {
      el.metronomeToggle.click();
      sync();
      app.notify(el.metronomeToggle.checked ? "Метроном включён" : "Метроном выключен");
    };
    $("left").onclick = () => el.handLeftChip.click();
    $("right").onclick = () => el.handRightChip.click();
    $("mute").onclick = () => volume(prefs.volume ? 0 : oldVolume);
    $("volume").oninput = (e) => volume(Number(/** @type {HTMLInputElement} */ (e.target).value));
    $("learn").onclick = () => {
      const wait = el.modeSelect.value !== "wait";
      const now = app.currentBeat();
      const playing = state.playing;
      if (playing || state.paused) app.stopPlayback({ keepSelection: true });
      app.setPracticeMode(wait ? "wait" : "demo");
      app.seekToBeat(now);
      if (playing || wait) app.startPlayback();
      sync();
    };
    $("expand").onclick = async () => {
      setFocus(!focus);
      try {
        if (focus) await document.documentElement.requestFullscreen?.();
        else if (document.fullscreenElement) await document.exitFullscreen();
      } catch {
        /* The compact layout remains available in embedded browsers. */
      }
    };
    document.addEventListener("fullscreenchange", () => setFocus(!!document.fullscreenElement));
    document.addEventListener("keydown", (e) => {
      if (!prefs.enabled || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (e.key === "Escape" && !el.shell.classList.contains("sidebarCollapsed")) {
        e.preventDefault();
        $("motionClose").click();
        return;
      }
      if (e.target instanceof Element && e.target.closest("#sidePanel")) return;
      if (e.key === "Escape" && focus) {
        e.preventDefault();
        setFocus(false);
        return;
      }
      if (
        state.selectedNoteId ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        el.keyboard.contains(e.target)
      )
        return;
      if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        const step = e.key === "ArrowLeft" ? -1 : 1;
        if (e.shiftKey) seek(app.currentBeat() + step);
        else skip(5 * step);
      }
    });
    volume(prefs.volume);
    try {
      changeView(prefs.enabled);
    } finally {
      reveal();
    }
  }
  return {
    desk,
    start,
    sync,
    songChanged,
    position: track.position,
    midiConnected: () => midiLinked,
    midi(connected, label) {
      midiLinked = connected;
      const button = document.querySelector(".ms .midi");
      button.classList.toggle("linked", connected);
      button.setAttribute("title", label);
      sync();
    },
  };
}
