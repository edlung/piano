import { icon } from "./icons.js";

const mark = new URL("./art/mark.svg", import.meta.url).href;
const cover = new URL("./art/moon.svg", import.meta.url).href;

function mount(parent, id, html, first = false) {
  const group = document.createElement("div");
  group.className = "ms";
  group.id = id;
  group.innerHTML = html;
  for (const node of group.querySelectorAll("[data-icon]")) {
    node.innerHTML = icon(node.getAttribute("data-icon"));
  }
  if (first) parent.prepend(group);
  else parent.append(group);
}

export function installMarkup() {
  for(const [id,name] of [
    ["audioImportYoutubeTab","link"],["audioImportFileTab","music"],["audioDropzone","upload"],
  ]) {
    const image=document.createElement("i");
    image.className="onlyMotion intakeSign";
    image.innerHTML=icon(name);
    document.getElementById(id).prepend(image);
  }
  const workspace = document.querySelector(".workspace");
  mount(
    workspace,
    "motionTop",
    `<header class="top">
    <a href="#" id="home" class="wordmark" aria-label="Piano — Мой день" title="Мой день"><img width="39" height="39" src="${mark}" alt="">Piano</a>
    <nav aria-label="Основное меню">
      <button id="practice" class="current" aria-haspopup="dialog" aria-label="Режим занятия"><i data-icon="piano"></i><span>Слушаю</span><i class="chooseMode" data-icon="down"></i></button>
      <button data-panel="library" aria-label="Библиотека"><i data-icon="books"></i><span>Библиотека</span></button>
      <button data-panel="progress" aria-label="Прогресс"><i data-icon="chart"></i><span>Прогресс</span></button>
      <button data-studio="plan" aria-label="План занятия" class="openStudio"><i data-icon="learn"></i><span>План</span></button>
    </nav>
    <div class="tools">
      <button class="midi" data-panel="midi" aria-label="Подключение MIDI" title="Подключение MIDI-клавиатуры"><span class="led"></span>MIDI</button>
      <button class="import" data-panel="import" aria-label="Импорт"><i data-icon="plus"></i><span>Импорт</span></button>
      <button data-panel="settings" class="square" title="Настройки" aria-label="Настройки"><i data-icon="settings"></i></button>
    </div>
  </header>`,
    true,
  );
  mount(
    document.querySelector("#rollArea"),
    "motionMeta",
    `<div class="overlay">
        <button class="song" data-panel="library" aria-label="Выбрать произведение" title="Выбрать произведение">
          <img src="${cover}" class="cover" alt="">
          <span class="credits">
            <span class="song-name"><strong id="title">Clair de Lune</strong><i data-icon="down"></i></span>
            <span id="composer">Claude Debussy</span>
          </span>
        </button>
        <div class="hands" aria-label="Партии">
          <button id="left" aria-pressed="true" aria-label="Левая рука" title="Левая рука"><i data-icon="hand"></i><span>Левая</span></button>
          <button id="right" aria-pressed="true" aria-label="Правая рука" title="Правая рука"><i data-icon="hand"></i><span>Правая</span></button>
        </div>
      </div>`,
  );
  mount(
    workspace,
    "motionDeck",
    `<footer>
    <div class="scrub">
      <time id="position">0:00</time>
      <div id="timeline" role="slider" tabindex="0" aria-label="Позиция" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <canvas id="wave" aria-hidden="true"></canvas>
        <div id="sections" aria-hidden="true"></div>
        <div id="loop-range" hidden><i data-edge="start" title="Потяните, чтобы сдвинуть начало"></i><i data-edge="end" title="Потяните, чтобы сдвинуть конец"></i></div>
        <div id="cursor"></div>
        <output id="hover-time" hidden></output>
      </div>
      <time id="length">0:00</time>
    </div>
    <div class="deck">
      <div class="tempo">
        <div class="popup-anchor">
          <button id="speed" class="text-button" aria-label="Скорость воспроизведения" aria-haspopup="true" aria-expanded="false" aria-controls="speeds" title="Скорость: медленнее [ , быстрее ]">
            <i data-icon="gauge"></i><span>100 %</span><i data-icon="down"></i>
          </button>
          <div class="popup" id="speeds" hidden></div>
        </div>
        <span class="divider"></span>
        <button class="text-button" id="beat" title="Метроном (M)" aria-label="Метроном" aria-pressed="false"><i data-icon="metro"></i><span id="bpm">72 уд/мин</span></button>
      </div>
      <div class="transport" aria-label="Плеер">
        <button id="restart" class="square" title="Стоп и в начало (Esc)" aria-label="Стоп и в начало"><i data-icon="start"></i></button>
        <button id="back" class="square step" title="Назад на 5 секунд (←)" aria-label="Назад на 5 секунд"><i data-icon="back"></i></button>
        <button id="play" aria-label="Воспроизвести" title="Воспроизвести (Пробел)"><i data-icon="play"></i></button>
        <button id="forward" class="square step" title="Вперёд на 5 секунд (→)" aria-label="Вперёд на 5 секунд"><i data-icon="forward"></i></button>
        <div class="popup-anchor">
          <button id="loop" class="square" title="Повтор фрагмента (R)" aria-label="Повтор фрагмента" aria-pressed="false" aria-haspopup="true" aria-expanded="false" aria-controls="loops"><i data-icon="repeat"></i></button>
          <div class="popup" id="loops" hidden></div>
        </div>
      </div>
      <div class="extras">
        <button id="learn" class="text-button" aria-pressed="false" aria-label="Разбор по нотам" title="Ждать нажатия нужных клавиш">
          <i data-icon="learn"></i><span>Разбор</span>
        </button>
        <span class="divider"></span>
        <div class="volume">
          <button class="square" id="mute" title="Выключить звук" aria-label="Выключить звук"><i data-icon="loud"></i></button>
          <input type="range" id="volume" min="0" max="100" value="70" aria-label="Громкость">
        </div>
        <button class="square" id="expand" title="На весь экран" aria-label="На весь экран"><i data-icon="expand"></i></button>
      </div>
    </div>
  </footer>`,
  );
  const close = document.createElement("button");
  close.id = "motionClose";
  close.setAttribute("aria-label", "Закрыть панель");
  close.innerHTML = icon("close");
  document.querySelector(".panelTabs").append(close);
}
