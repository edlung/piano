import {catalog} from "./catalog.js";
import {node} from "../studio/elements.js";
import { icon } from "./icons.js";

/**
 * Borrow the application's actual controls. Their listeners, form values and
 * focus semantics survive switching between the studio and classic workspace.
 */
export function createSheets(app, controls) {
  const { elements: el, prefs } = app;
  const dialog = document.createElement("dialog");
  dialog.className = "motionDialog";
  dialog.setAttribute("aria-labelledby", "motionHeading");
  dialog.innerHTML =
    '<header><h2 id="motionHeading"></h2><button aria-label="Закрыть">' +
    icon("close") +
    '</button></header><div id="motionBody"></div>';
  document.body.append(dialog);
  const body = document.getElementById("motionBody");
  const pending = [];
  function restore() {
    while (pending.length) pending.pop()();
  }
  function borrow(selector) {
    const node = document.querySelector(selector);
    const marker = document.createComment(selector);
    node.before(marker);
    body.append(node);
    pending.push(() => marker.replaceWith(node));
  }
  function close() {
    restore();
    if (dialog.open) dialog.close();
  }
  dialog.querySelector("button").onclick = close;
  dialog.addEventListener("cancel", restore);
  dialog.addEventListener("click", (e) => {
    if (e.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) close();
  });
  function action(title, run, style = "", parent = body) {
    const button = document.createElement("button");
    button.className = style;
    button.innerHTML = title;
    button.onclick = () => {
      close();
      run();
    };
    parent.append(button);
  }
  function section(title) {
    node("h3",body,title,"sheetSection");
  }
  function option(name, title) {
    const label = document.createElement("label");
    label.className = "option";
    const input = document.createElement("input");
    input.type = name === "volume" ? "range" : "checkbox";
    input.checked = !!prefs[name];
    if (input.type === "range") input.value = String(prefs.volume);
    input.oninput = () => {
      if (name === "volume") controls.volume(Number(input.value));
      else {
        prefs[name] = input.checked;
        if (name === "reduced") prefs.motionOverride = input.checked;
        if (name === "economy") app.applyAudioPolicy();
        controls.apply();
      }
    };
    label.append(input, title);
    body.append(label);
  }
  function lesson() {
    const choose = (mode, beginning = false) => {
      const cursor = beginning ? 0 : app.currentBeat();
      if (app.state.playing || app.state.paused) app.stopPlayback({ keepSelection: !beginning });
      app.setPracticeMode(mode);
      if (beginning) {
        app.selectBarRange(0, 1);
        app.setLoopEnabled(false);
        el.chunkSelect.dispatchEvent(new Event("change"));
      }
      app.seekToBeat(cursor);
      app.startPlayback();
    };
    section("Режим игры");
    for (const [id, name, tip] of [
      ["demo", "Послушать", "Послушайте пьесу без оценки"],
      ["wait", "Разобрать", "Музыка ждёт, пока вы сыграете нужные ноты"],
      ["practice", "Сыграть с оценкой", "Следуйте ритму и получите результат"],
    ]) {
      action(icon(id === "demo" ? "play" : id === "wait" ? "learn" : "chart") +
        "<span><b>" + name + "</b><small>" + tip + "</small></span>", () => choose(id), "importChoice");
      body.lastElementChild.setAttribute("aria-pressed",String(el.modeSelect.value === id));
    }
    action("Разобрать с начала · 2 такта", () => choose("wait", true), "primaryButton");
    section("Программы и упражнения");
    action(icon("piano")+" Курс с нуля · от первой ноты до пьесы",()=>app.studio.open("course"));
    action(icon("learn")+" Наизусть · Игра без подсказок",()=>app.studio.open("memory"));
    action(icon("hand")+" Дуэт · Игра с другой рукой",()=>app.studio.open("duet"));
    action(icon("chart")+" План на сегодня и карта ошибок",()=>app.studio.open("plan"));
    action(icon("sound")+" Запись исполнения, микрофон и нотный стан",()=>app.studio.open("tools"));
    action(icon("music")+" Упражнения и аккорды",()=>app.studio.open("mentor"));
    if(app.doc.song?.analysis?.waveform) action(icon("sliders")+" Сравнить запись с MIDI",()=>app.studio.open("compare"));
  }
  function library() {
    app.renderStartScreen();
    action(icon("books")+"<span>Мои пьесы · Mac mini и офлайн</span>"+icon("chevron"),()=>app.studio.open("shelf"),"openShelf");
    borrow(".startInner");
    pending.push(catalog(app.examples));
    const row=node("div",body,"","fileActions");
    action(icon("plus") + " Импортировать", () => open("import"), "primaryButton",row);
    action("Мои файлы и экспорт", () => controls.sidebar("tabFiles"),"",row);
  }
  body.addEventListener("click", (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (target.closest("[data-example], #continueButton, #recentList button:not(.recentForget)")) close();
  });
  function importChoices() {
    const item = (symbol, title, description, run) =>
      action(
        icon(symbol) + "<span><b>" + title + "</b><small>" + description + "</small></span>",
        run,
        "importChoice",
      );
    section("Готовые ноты");
    item("upload", "MIDI или проект", "MIDI, MusicXML, MXL и JSON", () => el.file.click());
    section("Распознавание на Mac mini");
    item("music", "Аудиофайл", "Распознать ноты из своей записи", () => audio("file"));
    item("books","Очередь записей","Распознать несколько файлов по очереди",()=>app.studio.open("batch"));
    item("link", "Ссылка YouTube", "Из песни в занятие · выбор уровня и цены", () => audio("youtube"));
    function audio(source) {
      app.openAudioImportDialog();
      if (!app.importRunning()) app.setAudioImportSource(source);
    }
  }
  function settings() {
    action(icon("metro")+" Устройство и умный метроном",()=>app.studio.open("device"));
    action(icon("hand")+" Мой профиль и цели",()=>app.studio.open("profile"));
    section("Воспроизведение");
    borrow("#modeSegment");
    borrow(".chunkControl");
    borrow(".tempoControl");
    borrow(".zoomControls");
    borrow('label[for="countInToggle"]');
    option("volume", "Громкость");
    section("Клавиатура и дорожка");
    option("names", "Названия нот");
    option("fingers", "Подсказки пальцев · 1 — большой, 5 — мизинец");
    option("follow", "Следовать за нотами при увеличении");
    option("bg", "Ночной пейзаж");
    option("sparks", "Искры");
    section("Трафик и анимация");
    option("economy", "Экономить трафик аудио");
    option("reduced", "Уменьшить движение");
    const system = document.createElement("button");
    system.textContent = "Движение как в системе";
    system.setAttribute("aria-pressed", String(prefs.motionOverride == null));
    system.onclick = () => {
      prefs.motionOverride = null;
      prefs.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      controls.apply();
      open("settings");
    };
    body.append(system);
    section("Инструменты");
    action(icon("midi") + " MIDI-клавиатура", app.connectMidi);
    action(icon("mic") + " Обычное пианино · через микрофон", () => app.studio.open("acoustic"));
    const row = document.createElement("div");
    row.className = "fileActions";
    body.append(row);
    action("Песня и редактор", () => controls.sidebar("tabSong"), "", row);
    action("Файлы и экспорт", () => controls.sidebar("tabFiles"), "", row);
    action("Состояние Mac mini",()=>app.studio.open("host"));
    action("Горячие клавиши", app.openShortcuts);
    action("Классический интерфейс", () => controls.changeView(false));
  }
  function open(name) {
    if (app.state.playing) app.togglePause();
    close();
    body.replaceChildren();
    dialog.dataset.sheet=name;
    document.getElementById("motionHeading").textContent = {
      lesson: "Как заниматься",
      settings: "Настройки",
      library: "Библиотека",
      import: "Импорт",
    }[name];
    ({ lesson, settings, library, import: importChoices })[name]();
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  return { open, close };
}
