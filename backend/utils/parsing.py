# -*- coding: utf-8 -*-
"""Parsing and formatting helpers for yt-dlp output and progress metrics."""

from __future__ import annotations

import re

_RE_DL_FULL = re.compile(
    r"\[download\]\s+([\d.]+)%\s+of\s+~?([\d.]+\S+).*?at\s+([\d.]+\S+)\s+ETA\s+(\S+)"
)
_RE_DL_PCT = re.compile(r"\[download\]\s+([\d.]+)%")
_RE_FF_TIME = re.compile(r"time=(\d+:\d+:\d+\.?\d*)")
_RE_FF_SPD = re.compile(r"speed=\s*([\d.]+)x")
_RE_YTDLP_ERR = re.compile(r"(?:ERROR|WARNING):\s*(.+)")
_RE_SPEED_VAL = re.compile(r"([\d.]+)\s*([KMG]?i?B)/s", re.I)
_RE_SIZE_VAL = re.compile(r"([\d.]+)\s*([KMG]?i?B)", re.I)


def hms_to_sec(h: str) -> float:
    try:
        h = h.strip()
        if not h:
            return 0.0
        parts = h.split(":")
        if len(parts) == 1:
            return float(parts[0])
        if len(parts) == 2:
            return float(parts[0]) * 60.0 + float(parts[1])
        return float(parts[0]) * 3600.0 + float(parts[1]) * 60.0 + float(parts[2])
    except Exception:
        return 0.0


def _parse_human_bytes(raw: str) -> float:
    """Parse a human-readable byte string (e.g. '4.5MiB', '10MB') into bytes.

    Binary prefixes (KiB/MiB/GiB) use powers of 1024.
    Decimal prefixes (KB/MB/GB)  use powers of 1000.
    The original code computed the binary multiplier first, then unconditionally
    overwrote it with the decimal one — making the binary branch dead code.
    """
    s = str(raw or "").strip()
    m = _RE_SIZE_VAL.search(s)
    if not m:
        return 0.0
    try:
        num = float(m.group(1))
    except Exception:
        return 0.0
    unit = m.group(2).upper()
    if "IB" in unit:
        # Binary: KiB=1024, MiB=1024², GiB=1024³
        if unit.startswith("K"):
            mul = 1024.0
        elif unit.startswith("M"):
            mul = 1024.0 ** 2
        elif unit.startswith("G"):
            mul = 1024.0 ** 3
        else:
            mul = 1.0
    else:
        # Decimal: KB=1000, MB=1000², GB=1000³
        if unit.startswith("K"):
            mul = 1000.0
        elif unit.startswith("M"):
            mul = 1000.0 ** 2
        elif unit.startswith("G"):
            mul = 1000.0 ** 3
        else:
            mul = 1.0
    return num * mul


def _parse_speed_bps(raw: str) -> float:
    s = str(raw or "").strip()
    m = _RE_SPEED_VAL.search(s)
    if not m:
        return 0.0
    return _parse_human_bytes(f"{m.group(1)} {m.group(2)}")


def _fmt_bytes(n: float) -> str:
    n = max(0.0, float(n or 0.0))
    units = ["B", "KiB", "MiB", "GiB", "TiB"]
    i = 0
    while n >= 1024.0 and i < len(units) - 1:
        n /= 1024.0
        i += 1
    if i == 0:
        return f"{int(n)} {units[i]}"
    return f"{n:.1f} {units[i]}"


def _fmt_speed(bps: float) -> str:
    return f"{_fmt_bytes(bps)}/s" if bps > 0 else ""


def _parse_eta_sec(raw: str) -> float:
    if not raw:
        return 0.0
    s = str(raw).strip()
    if not s:
        return 0.0
    if s.lower() in ("unknown", "na", "n/a"):
        return 0.0
    if s.isdigit():
        return float(s)
    if ":" in s:
        return hms_to_sec(s)
    total = 0.0
    m = re.findall(r"(\d+)([hms])", s, re.I)
    for val, unit in m:
        if unit.lower() == "h":
            total += float(val) * 3600
        elif unit.lower() == "m":
            total += float(val) * 60
        else:
            total += float(val)
    return total


def _sec_to_eta(sec: float) -> str:
    if sec <= 0:
        return ""
    sec = int(sec)
    h = sec // 3600
    m = (sec % 3600) // 60
    s = sec % 60
    return f"{h:02d}:{m:02d}:{s:02d}"


def _parse_ytdlp_error(stderr: str) -> str:
    """Extract the most relevant error line from yt-dlp stderr."""
    if not stderr:
        return "Unknown error"
    for line in reversed(stderr.splitlines()):
        line = line.strip()
        m = _RE_YTDLP_ERR.search(line)
        if m:
            return m.group(1)[:120]
    for line in reversed(stderr.splitlines()):
        if line.strip():
            return line.strip()[:120]
    return "Unknown error"


def _map_pass(raw_pct: float, dest_count: int) -> float:
    raw_pct = max(0.0, min(1.0, raw_pct))
    if dest_count <= 1:
        return raw_pct * 0.46
    if dest_count == 2:
        return 0.47 + raw_pct * 0.45
    return 0.93 + raw_pct * 0.06


__all__ = [
    "_RE_DL_FULL",
    "_RE_DL_PCT",
    "_RE_FF_TIME",
    "_RE_FF_SPD",
    "_RE_YTDLP_ERR",
    "_RE_SPEED_VAL",
    "_RE_SIZE_VAL",
    "hms_to_sec",
    "_parse_human_bytes",
    "_parse_speed_bps",
    "_fmt_bytes",
    "_fmt_speed",
    "_parse_eta_sec",
    "_sec_to_eta",
    "_parse_ytdlp_error",
    "_map_pass",
]
