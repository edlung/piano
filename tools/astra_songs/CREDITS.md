# Astra Studio 1.6 · Личное прослушивание

Откройте index.html после распаковки. Можно также послушать MP3 или открыть MIDI и MusicXML в редакторе. Кнопки плеера переключают источник с сохранением позиции.

В каждой папке source.mp3 содержит исходную фонограмму для сравнения. Она сведена в моно, 16 кГц, и перекодирована в MP3. Остальные файлы содержат экспериментальные фортепианные интерпретации, включая возможные ошибки. Тексты песен и вокальные партии отдельно не извлекались.

- **local** — распознавание ансамблем моделей на Mac mini и местное сопровождение.
- **vision** — распознавание Astra по спектрограммам и местное сопровождение.
- **studio** — та же правая рука, сопровождение от Astra с локальной проверкой размаха и одновременных нажатий.
- **hybrid** — высота по Vision, время начала нот уточнено по той же клавише из локального распознавания. В десяти фрагментах Funkorama без ведущего голоса Vision дополнительно использованы ноты правой руки с Mac mini. Проверьте их на слух.
- **reference.mid** — эталон трёх учебных пьес, мелодия, бас и гармония до синтеза звука. Ударные не входят в оценку. У трёх настоящих фонограмм проверенного MIDI нет.

В трёх учебных папках файлы с префиксом phrase- содержат первые четыре такта для сравнения. Вариант before воспроизводит исходную аранжировку Studio. Остальные пять вариантов используют ответы Astra, изменяющие левую руку. Рендеринг, проверка и экспорт выполнены локально.

## Авторы и условия использования

- [Downhearted Blues, 1923](https://commons.wikimedia.org/wiki/File:Bessie_Smith_-_Downhearted_Blues_(1923).ogg) — Bessie Smith, авторы Alberta Hunter и Lovie Austin. Wikimedia Commons указывает общественное достояние в США. Права зависят от страны.
- [Funkorama](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100474) — Kevin MacLeod, incompetech.com, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [Release](https://commons.wikimedia.org/wiki/File:Josh_Woodward_-_01_-_Release.ogg) — Josh Woodward, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- «Летний поезд», «Старая пристань», «Письма с моря» созданы специально для испытаний Piano Trainer. Ноты и синтезатор описаны в tools/astra_songs/songs.py.
- [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3) — Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Для рояля фрагменты сэмплов обрезаны, транспонированы, расставлены по времени, сведены и перекодированы. Эти сэмплы в OpenAI не отправлялись.
