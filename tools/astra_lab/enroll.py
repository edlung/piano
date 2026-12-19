"""Interactive Keychain entry only. No secret arguments, output, history or files."""

import argparse
import getpass
import os
import re
import subprocess
import sys
import warnings
from pathlib import Path

from .client import SERVICE, keychain


def enroll(replace=False):
    if sys.platform != "darwin" or Path.cwd() != Path.home() / "piano-trainer-dev" or not sys.stdin.isatty():
        raise SystemExit("Откройте DEV в Терминале Mac mini или используйте ssh -t.")
    account = getpass.getuser()
    if not re.fullmatch("[a-zA-Z0-9_.-]+", account):
        raise SystemExit("Проверьте имя пользователя.")
    if keychain() and not replace:
        print("OK · запись доступна в DEV. Внешних запросов не было.")
        return
    if replace:
        print("Будет обновлена только тестовая запись Piano Trainer для Astra.")
    warnings.simplefilter("error", getpass.GetPassWarning)
    try:
        with open("/dev/tty") as terminal:
            if not os.isatty(terminal.fileno()):
                raise OSError
        value = getpass.getpass("Вставьте только тестовый ключ OpenAI (sk-…, ввод скрыт): ").strip()
    except (getpass.GetPassWarning, OSError, EOFError, KeyboardInterrupt):
        raise SystemExit("Ввод отменён.") from None
    if not re.fullmatch(r"sk-[a-zA-Z0-9_-]{20,500}", value) or value.startswith("sk-or-"):
        raise SystemExit(
            "Формат не подходит. Запись не изменена. Нужен целый ключ OpenAI без кавычек, команды и названия."
        )
    # security -i reads the command from an anonymous pipe. The key never
    # appears in /bin/sh, the process argument list or an environment variable.
    update = "-U " if replace else ""
    line = f"add-generic-password {update}-a {account} -s {SERVICE} -w {value}\n"
    try:
        subprocess.run(
            ["/usr/bin/security", "-i"],
            input=line.encode("ascii"),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
            timeout=20,
        )
    except (OSError, subprocess.SubprocessError):
        raise SystemExit("Проверьте разблокировку login и разрешение обновить тестовую запись.") from None
    if keychain() != value.encode("ascii"):
        raise SystemExit("Не удалось подтвердить чтение ключа в DEV. Внешних запросов не было.")
    print("OK · ключ сохранён и проверен в DEV. Внешних запросов не было.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--replace", action="store_true")
    enroll(parser.parse_args().replace)
