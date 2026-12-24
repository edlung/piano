# Снимок и восстановление SQLite

На [Mac mini](MAC_MINI.md) каждый экземпляр использует свою базу SQLite. Для рабочей установки версии 1.0 настроен локальный LaunchAgent пользователя. В DEV остаются ручные проверки. Инструкция для [старого развёртывания с PostgreSQL](POSTGRES_RECOVERY.md) к этому серверу не относится.

## Рабочая установка

Служба `net.piano-trainer.snapshot` запускается при входе владельца в macOS и затем раз в час. Она проверяет наличие целой копии за текущую местную дату. Если копии нет, служба создаёт её при свободной очереди. Следующая попытка после сбоя или пропуска состоится при очередном запуске. Нужен свободный объём для двух наборов файлов плюс 128 МиБ и 5 ГиБ запаса. Служба не препятствует запуску самого тренажёра.

После пробного восстановления и проверки всех файлов служба помечает копию как проверенную. Ротация оставляет семь последних исправных копий этой базы. Она пропускает чужие папки, ручные снимки, повреждённые и неотмеченные копии. Исходные файлы и рабочая база остаются на месте. Каталог `~/.piano-snapshots` приватный. Сама служба ничего не отправляет за пределы Mac mini. Копию на другом компьютере делает отдельный инструмент, описанный ниже.

```sh
cd ~/piano-trainer
launchctl print "gui/$(id -u)/net.piano-trainer.snapshot" | grep -E 'state =|last exit code|runs ='
cat ~/.piano-snapshots/status.json
.venv/bin/python -m tools.daily_snapshot storage/piano.db "$HOME/.piano-snapshots"
```

Для проверки конкретной копии выберите проверенную папку `piano-…` в этом каталоге и передайте её путь в `snapshot`. Запускайте под владельцем установки. Тест создаёт отдельный приватный каталог с копией данных.

```sh
umask 077
testdir=$(mktemp -d "$HOME/.piano-restore.XXXXXXXX")
.venv/bin/python -m tools.piano_storage check "$snapshot" --max-age-hours 36
.venv/bin/python -m tools.piano_storage restore "$snapshot" "$testdir/restored"
```

При переносе установки создайте новый файл службы только при его отсутствии. Перед отключением при откате проверьте, что создание копии завершено. Используйте `launchctl bootout "gui/$(id -u)/net.piano-trainer.snapshot"` и переместите plist из LaunchAgents в архив выпуска. Копии сохраните.

```sh
cd ~/piano-trainer
umask 077
plist="$HOME/Library/LaunchAgents/net.piano-trainer.snapshot.plist"
.venv/bin/python -m tools.daily_snapshot storage/piano.db "$HOME/.piano-snapshots" --plist "$plist"
plutil -lint "$plist" && launchctl bootstrap "gui/$(id -u)" "$plist"
```

## Копия на другом компьютере

`tools/offsite_copy.py` запускается на компьютере, который хранит копию, и только читает с Mac mini по SSH. База снимается через резервное копирование SQLite, записи забирает `rsync`. Копия публикуется после пробного восстановления и имеет тот же формат, поэтому команды `check` и `restore` из `tools.piano_storage` работают с ней без Mac mini. Неизменившиеся файлы хранятся один раз, остаются 14 последних копий. Свободное место на Mac mini для этого не требуется.

Расписание для Linux пробует раз в час и снимает одну копию в день, когда Mac mini доступен и очередь пуста. Без копии дольше трёх дней служба отмечается как неисправная. Имя SSH и пути задаются в `piano-offsite.service`.

```sh
app="$HOME/.local/share/piano-offsite"
mkdir -p "$app/tools" ~/.config/systemd/user
cp tools/offsite_copy.py tools/piano_storage.py "$app/tools/"
cp tools/offsite/piano-offsite.service tools/offsite/piano-offsite.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now piano-offsite.timer
```

Состояние записано в `status.json` рядом с копиями. Для восстановления передайте выбранную папку `piano-…` и новый каталог.

```sh
cd ~/.local/share/piano-offsite
cat ~/Piano/backups/mac-mini-daily/status.json
python3 -m tools.piano_storage check "$snapshot" --max-age-hours 48
python3 -m tools.piano_storage restore "$snapshot" "$HOME/piano-restored"
```

Отключить расписание можно командой `systemctl --user disable --now piano-offsite.timer`. Готовые копии при этом останутся.

## Проверка в изолированном каталоге DEV

Дождитесь пустой очереди в DEV. На время проверки приостановите новые загрузки в DEV. Выберите каталог с запасом места минимум для двух копий. Команды выполняются под владельцем установки на Mac mini.

```sh
cd ~/piano-trainer-dev
umask 077
export PATH="$PWD/.venv/bin:/opt/homebrew/bin:$PATH"
curl -fsS http://127.0.0.1:4174/api/ready
python tools/piano_storage.py scratch storage/piano-dev.db --hours 24
testdir=$(mktemp -d "$HOME/piano-restore-check.XXXXXXXX")
snapshot=$(python tools/piano_storage.py backup storage/piano-dev.db "$testdir/snapshots" --include-git)
python tools/piano_storage.py check "$snapshot" --max-age-hours 24
python tools/piano_storage.py restore "$snapshot" "$testdir/restored"
git bundle verify "$testdir/restored/source.bundle"
```

Снимок содержит согласованный образ SQLite через Backup API, деревья `storage/audio-import`, `storage/generated`, `storage/uploads` и манифест SHA-256. Флаг `--include-git` добавляет зафиксированные в Git исходники с историей локальных веток. Несохранённые изменения рабочего каталога туда не входят. Считайте копию приватной, поскольку в ней могут быть исходные записи и проекты.

До публикации снимка инструмент восстанавливает его во временную папку. Он проверяет контрольные суммы, целостность SQLite, число заданий, ссылки на результаты завершённых заданий и заголовки связанных MIDI. При активной очереди, отсутствующем результате или ошибке чтения команда завершится с ошибкой. Новый каталог восстановления должен отсутствовать. Абсолютные пути в копии заданий переназначаются в него. Текущая база не заменяется. Используйте только собственные проверенные копии.

Для проверки музыки откройте восстановленный MIDI из каталога задания в DEV. Сверьте ноты, начало и длительность с ожидаемым результатом. Сам тест SQLite не оценивает качество распознавания.

## Что хранится отдельно

- Среда Python, пакеты npm, модели, `.env`, связка ключей, настройки launchd и Tailscale в снимок не входят. См. [восстановление служб](MAC_MINI.md). Не копируйте рабочие секреты в DEV.
- Черновики, положение, оценки и дневник находятся в браузере. Для переноса сохраните файл проекта. В личную копию войдёт дневник всех пьес. Эту копию не передавайте другим людям.
- Снимки на том же диске помогают при ошибочном изменении данных. При потере компьютера или отказе диска поможет копия на другом компьютере.

## Временный звук

Команда `scratch` без флага удаления только считает файлы и байты. Кандидаты ограничены производными WAV, NPY и TMP старше суток внутри `attempt-*/work` завершённых заданий. Исходники, сохранённые результаты, ссылки проектов и активные задания исключаются. Действительное удаление проверяется только на искусственных файлах автоматического теста. На рабочем сервере ничего по этому отчёту автоматически не удаляется.
