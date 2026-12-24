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
  function borrow(selector, parent = body) {
    const control = document.querySelector(selector);
    const marker = document.createComment(selector);
    control.before(marker);
    parent.append(control);
    pending.push(() => marker.replaceWith(control));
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
  /** A titled card of settings. */
  function group(title) {
    const block = node("section",body,"","settingGroup");
    node("h3",block,title);
    return node("div",block);
  }
  /** A titled row around borrowed controls that have no wording of their own. */
  function row(card, title, selector) {
    const line = node("div",card,"","settingRow");
    node("span",line,title);
    borrow(selector, line);
  }
  function option(card, name, title, note = "") {
    const label = document.createElement("label");
    label.className = "option";
    const text = node("span",label,title);
    if (note) node("small",text,note);
    const input = document.createElement("input");
    if (name === "volume") {
      input.type = "range";
      input.value = String(prefs.volume);
      input.style.setProperty("--level", prefs.volume + "%");
    } else {
      input.type = "checkbox";
      input.checked = !!prefs[name];
    }
    input.setAttribute("aria-label", title);
    input.oninput = () => {
      if (name === "volume") {
        controls.volume(Number(input.value));
        input.style.setProperty("--level", input.value + "%");
        return;
      }
      prefs[name] = input.checked;
      if (name === "reduced") prefs.motionOverride = input.checked;
      if (name === "economy") app.applyAudioPolicy();
      controls.apply();
      if (name === "reduced") followSystem();
    };
    label.append(input);
    card.append(label);
  }
  /** One of a few named values, all in sight. */
  function choice(card, title, options, value, pick) {
    const line = node("div",card,"","settingRow");
    line.setAttribute("role", "radiogroup");
    line.setAttribute("aria-label", title);
    node("span",line,title);
    const segments = node("div",line,"","segments");
    for (const [text, id] of options) {
      const item = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "segments-" + title;
      input.checked = id === value;
      input.onchange = () => pick(id);
      item.append(input);
      node("span",item,text);
      segments.append(item);
    }
  }
  function nameNotes(naming) {
    prefs.names = naming !== "off";
    if (prefs.names) prefs.naming = naming;
    app.renameNotes();
    controls.apply();
  }
  function link(card, symbol, title, run, value = "") {
    action(icon(symbol) + "<span></span><small></small>" + icon("chevron"), run, "settingLink", card);
    const button = card.lastElementChild;
    button.querySelector("span").textContent = title;
    button.querySelector("small").textContent = value;
  }
  /** The way back to the system's own setting, once the player chose another. */
  let followSystem = () => {};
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
    const practice = group("Занятие");
    borrow("#modeSegment", node("div",practice,"","settingRow"));
    row(practice, "Фрагмент", ".chunkControl");
    row(practice, "Темп", ".tempoControl");
    borrow('label[for="countInToggle"]', practice);
    option(practice, "volume", "Громкость");
    link(practice, "metro", "Устройство и умный метроном", () => app.studio.open("device"));

    const look = group("Клавиши и дорожка");
    row(look, "Диапазон", ".zoomControls");
    choice(
      look,
      "Названия нот",
      [
        ["Нет", "off"],
        ["C D E", "latin"],
        ["До Ре Ми", "solfege"],
      ],
      prefs.names ? prefs.naming : "off",
      nameNotes,
    );
    option(look, "fingers", "Подсказки пальцев", "1 — большой, 5 — мизинец");
    option(look, "follow", "Следовать за нотами", "Когда на экране не вся клавиатура");
    option(look, "bg", "Ночной пейзаж");
    option(look, "sparks", "Искры");

    const piano = group("Пианино");
    link(piano, "midi", "MIDI-клавиатура", app.connectMidi, controls.midiConnected() ? "Подключена" : "");
    link(piano, "mic", "Обычное пианино", () => app.studio.open("acoustic"), app.listening() ? "Слушаю" : "Через микрофон");

    const calm = group("Трафик и анимация");
    option(calm, "economy", "Экономить трафик аудио");
    option(calm, "reduced", "Уменьшить движение");
    const system = document.createElement("button");
    system.className = "settingLink";
    node("span",system,"Движение как в системе");
    system.onclick = () => {
      prefs.motionOverride = null;
      prefs.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      controls.apply();
      open("settings");
    };
    calm.append(system);
    followSystem = () => { system.hidden = prefs.motionOverride == null; };
    followSystem();

    const more = group("Ещё");
    link(more, "hand", "Мой профиль и цели", () => app.studio.open("profile"));
    link(more, "music", "Песня и редактор", () => controls.sidebar("tabSong"));
    link(more, "folder", "Файлы и экспорт", () => controls.sidebar("tabFiles"));
    link(more, "chart", "Состояние Mac mini", () => app.studio.open("host"));
    if (!matchMedia("(hover: none)").matches) link(more, "code", "Горячие клавиши", app.openShortcuts);
    link(more, "sliders", "Классический интерфейс", () => controls.changeView(false));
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
