# Откуда взялись приоритеты 1.7

[К плану](README.md) · [Результаты 1.6](../astra-studio-1.6/FINAL.md) · [Проверенная версия 48939e1](https://github.com/edlung/piano/tree/48939e13a4ac600e5f3673b92f82f09d377d1d5d)

## Что дошло до правой руки

В исходном опыте 1.6 оценивалось распознавание всех 1 962 нажатий до упрощения. Здесь берём только одноголосную мелодию из эталона и сопоставляем её с готовой правой рукой. Уровень «Две руки», размах 9 полутонов, без ручных правок. Для совпадения нужны та же клавиша и начало в пределах допуска. Одна нота засчитывается один раз.

| Пьеса | Нот мелодии | Локально | Astra Studio | Гибрид |
|---|---:|---:|---:|---:|
| Летний поезд | 246 | 231 | 234 | 245 |
| Старая пристань | 281 | 258 | 257 | 277 |
| Письма с моря | 221 | 203 | 195 | 219 |
| Всего при ±50 мс | 748 | 692 | 686 | 741 |

| Вариант | Нажатий правой руки | Совпало при ±25 мс | При ±50 мс | При ±100 мс |
|---|---:|---:|---:|---:|
| Локально | 768 | 656 | 692 | 692 |
| Vision | 747 | 550 | 686 | 747 |
| Studio | 747 | 550 | 686 | 747 |
| Гибрид | 747 | 696 | 741 | 747 |

При ±50 мс в гибридной версии совпали ещё 55 начал нот по сравнению со Studio. При ±100 мс различие исчезает. Здесь выигрыш связан со временем нажатия. В Studio и Vision по замыслу одна и та же правая рука. При более сложных аранжировках в правой руке может звучать гармония, которую нельзя автоматически считать ошибкой.

Все три пьесы синтезированы и уже использовались при разработке. Выбирать гибрид для любой музыки по этим цифрам пока рано. У открытых записей нет парных эталонов. Например, для Funkorama число подсказок на уровне тактов уменьшилось с 74 до 25 при переходе из Studio в гибрид. Этот счётчик не доказывает, что человеку понравится полученная версия.

### Как повторить расчёт

В корне DEV с локальными зависимостями запустить следующий фрагмент в Python. Используются [ноты до синтеза](../../tools/astra_songs/songs.py), [сопоставление](../../tools/astra_lab/five/measure.py) и [рендеринг партии](../../apps/web/src/studio/astra-score.js). Ключ и сеть не нужны. Пять чисел в строке означают число нот эталона, количество нажатий справа и три счётчика совпадений.

```python
import json, subprocess
from tools.astra_lab.five.measure import match
from tools.astra_songs.songs import SONGS, compose

js = """
import {example} from './tools/astra_songs/phrases.mjs';
import {astraScores,astraWork} from './apps/web/src/studio/astra-score.js';
const rows={};
for(const id of ["pop","swing","waltz"]){
  const {song,studio}=example(id);
  const map=studio.map;
  const scores=astraScores({song,timeMap:map,barCount:()=>map.barCount(song.durationBeats),
    beatAtBarIndex:i=>map.beatAtBar(i),barIndexAtBeat:b=>map.barAtBeat(b).bar,allNotes:()=>song.notes});
  rows[id]={};
  for(const [mode,score] of Object.entries(scores)){
    const work=astraWork(score,1,9);
    while(!work.advance()){}
    const ms=b=>Math.round(map.beatToSeconds(b)*1000);
    rows[id][mode]=work.result().notes.filter(n=>n.hand==="right").map(n=>
      [n.pitch,ms(n.startBeat),ms(n.startBeat+n.durationBeats)-ms(n.startBeat),"lead"]);
  }
}
console.log(JSON.stringify(rows));
"""
rows = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", js]))
for mode in ("local", "vision", "studio", "hybrid"):
    total = [0]*5
    for i, song in enumerate(SONGS):
        ref = [n[:4] for n in compose(i)[0] if n[3] == "lead"]
        out = rows[song.genre][mode]
        row = [len(ref), len(out), *(match(ref, out, t)["hits"] for t in (25, 50, 100))]
        total = [a+b for a,b in zip(total, row)]
        print(mode, song.genre, row)
    print(mode, "total", total)
```

## Где пользователь тратит лишние действия

Проверка проведена в Chromium на чистой странице DEV, без расширений и авторизации, с уменьшением движения. Открыть «Импорт» → «Аудиофайл» → «Astra Studio» → «Летний поезд». После подготовки версии до первой прокрутки измерить координаты кнопки «Открыть партию» и её прокручиваемого контейнера через `getBoundingClientRect()`. Все величины в пикселях CSS от верхнего края окна.

| Размер окна | Границы видимой части панели по вертикали | Верх кнопки | Кнопка в поле зрения |
|---|---|---:|---|
| 390 × 844 | 135–809 | 1 180 | Нет |
| 1280 × 820 | 138–786 | 949 | Нет |

Это наблюдение об интерфейсе. Сколько времени люди тратят на поиск кнопки, покажут только занятия с участниками.

## Что учитывать при реализации

- [Выбор версии и открытие занятия](../../apps/web/src/studio/piano-view.js) отдают приоритет гибриду, если есть пропуски мелодии. Когда их нет и есть партия Studio, открывается Studio. Нужен отдельный критерий устойчивости ритма.
- [Разметка формы](../../workers/audio_analysis/song_transcriber.py) в `_estimate_sections` чередует названия по длине блока с оценкой 0,35. [Импорт](../../workers/audio_analysis/audio_import.py) переносит название и границы. В 1.7 стоит передавать ещё основание оценки и её надёжность.
- [Редактор](../../apps/web/src/studio/phrase-plan.js) принимает от одного до восьми тактов за правку. [Обычная проверка нот](../../apps/web/src/studio/attack-review.js) и [проверка версии для пианино](../../apps/web/src/studio/review-box.js) уже содержат части будущего процесса.
- [Переход в занятие](../../apps/web/src/studio/piano-practice.js) использует постоянные значения темпа 85 и 65. [Профиль](../../apps/web/src/studio/learner.js) хранит уровень и цель, [план занятия](../../apps/web/src/studio/lesson-path.js) умеет учитывать прошлые попытки.
- [История правок аранжировки](../../apps/web/src/studio/piano-history.js) хранит до 16 вариантов и до 32 изменений в каждом на текущем устройстве. Синхронизация [библиотеки](../../apps/web/src/studio/sync.js) уже есть. Нужно переносить саму редактируемую версию вместе с решениями по тактам.
