"""Inspect only a single public YouTube item, on explicit request."""

import json
import math
import re
import shutil
import sys
from urllib.parse import parse_qs, urlparse

from .audio_import import validate_youtube_url
from .managed_process import run_managed


def video_id(url):
    parsed = urlparse(validate_youtube_url(url))
    if parsed.port not in (None, 80, 443):
        raise ValueError("port")
    path = parsed.path.strip("/")
    video = parse_qs(parsed.query).get("v", [""])[0] if path == "watch" else path.split("/")[-1]
    if not re.fullmatch("[a-zA-Z0-9_-]{11}", video):
        raise ValueError("video")
    return video


def inspect_video(url):
    video = video_id(url)
    cmd = [
        sys.executable,
        "-m",
        "yt_dlp",
        "--ignore-config",
        "--no-cache-dir",
        "--no-playlist",
        "--skip-download",
        "--socket-timeout",
        "12",
        "--retries",
        "1",
        "--print",
        "%(.{id,title,duration,live_status})j",
    ]
    node = shutil.which("node")
    if node:
        cmd += ["--js-runtimes", "node:" + node]
    cmd.append("https://www.youtube.com/watch?v=" + video)
    item = json.loads(run_managed(cmd, timeout=35).stdout)
    if not isinstance(item, dict) or item.get("id") != video or item.get("live_status") not in ("not_live", "was_live"):
        raise ValueError("unsupported video")
    duration = item.get("duration")
    if type(duration) not in (float, int) or not math.isfinite(duration) or not 0 < duration <= 86400:
        raise ValueError("duration")
    return {"title": " ".join(str(item.get("title", "")).split())[:140], "duration": math.ceil(duration)}
