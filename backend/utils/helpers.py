# -*- coding: utf-8 -*-
"""
Rocks D. Downloader v2 - Ahsan K. Mughal.

Changelog and release notes are maintained externally to keep this file readable.
"""

import customtkinter as ctk
import tkinter as tk
from tkinter import filedialog, messagebox, simpledialog
import threading, subprocess, os, sys, re, time, json, signal, math, shutil, traceback, platform, zipfile, hashlib
import concurrent.futures
import urllib.request, urllib.error
from io import BytesIO
from collections import OrderedDict, deque
from typing import Optional, List, Dict, Any

from utils.logging_utils import configure_logging, get_logger, log_exception
from utils.parsing import (
    _RE_DL_FULL,
    _RE_DL_PCT,
    _RE_FF_TIME,
    _RE_FF_SPD,
    hms_to_sec,
    _parse_speed_bps,
    _fmt_speed,
    _parse_eta_sec,
    _sec_to_eta,
    _parse_ytdlp_error,
    _map_pass,
)
from core.process_monitor import (
    run_sub,
    _pause_proc_tree,
    _resume_proc_tree,
    _pause_stop,
    _kill,
)
from core.job_manager import Job

APP_VERSION = "2.5.0"
CONFIG_VERSION = 3


try:
    from PIL import Image, ImageTk, ImageDraw
    _LANCZOS = getattr(Image, "Resampling", Image).LANCZOS
    PIL_OK = True
except ImportError:
    PIL_OK = False




_RE_SAFE      = re.compile(r'[\\/*?:"<>|]')
_RE_VID_ID    = re.compile(r"(?:v=|/shorts/|youtu\.be/|/embed/|/v/)([A-Za-z0-9_-]{11})")
_RE_HEIGHT_S  = re.compile(r"(\d{3,4})p")
_RE_DEST      = re.compile(
    r"\[(?:download|Merger|ExtractAudio|ThumbnailsConvertor)\].*?Destination:\s*(.+)")
_RE_MERGE_DEST= re.compile(
    r"\[(?:Merger|ExtractAudio|ThumbnailsConvertor)\].*?Destination:\s*(.+)")
_RE_ALREADY   = re.compile(r"\[download\]\s+(.+?)\s+has already been downloaded")
_RE_SPEED_LMT = re.compile(r"^\d+(\.\d+)?[KkMmGg]?[Bb]?$")
_RE_HTTP_URL  = re.compile(r"https?://[^\s\"'<>]+", re.I)
_RE_DOMAIN_URL = re.compile(r"^(?:www\.)?[a-z0-9][a-z0-9.-]+\.[a-z]{2,}(?:[/?#].*)?$", re.I)


ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(ROOT_DIR, "assets")
THUMB_PLACEHOLDER_PATH = os.path.join(ASSETS_DIR, "thumbnail_placeholder.jpeg")
PREVIEW_ICON_PATH = os.path.join(ASSETS_DIR, "icons", "lucide-png", "light", "image.png")


def _find_bin(name: str) -> str:
    here = ROOT_DIR
    scripts = os.path.join(os.path.dirname(sys.executable),
                           "Scripts" if sys.platform == "win32" else "bin")
    for d in (here, scripts):
        for ext in ("", ".exe"):
            p = os.path.join(d, name + ext)
            if os.path.isfile(p): return p
    found = shutil.which(name)
    return found if found else name

YTDLP     = _find_bin("yt-dlp")
FFMPEG    = _find_bin("ffmpeg")
ARIA2C    = _find_bin("aria2c")
ARIA2C_OK = bool(shutil.which("aria2c") or os.path.isfile(ARIA2C))

def _ytdlp_ok()  -> bool: return bool(shutil.which("yt-dlp") or os.path.isfile(YTDLP))
def _ffmpeg_ok() -> bool: return bool(shutil.which("ffmpeg") or os.path.isfile(FFMPEG))


APP_DIR = ROOT_DIR
PORTABLE_FLAG_PATH = os.path.join(APP_DIR, ".rocks_portable")
PORTABLE_MODE = os.path.isfile(PORTABLE_FLAG_PATH)

def _store_base_dir() -> str:
    return APP_DIR if PORTABLE_MODE else os.path.expanduser("~")

def _store_path(name: str) -> str:
    return os.path.join(_store_base_dir(), name)

SETTINGS_PATH = _store_path(".rocks_downloader.json")
HISTORY_PATH  = _store_path(".rocks_dl_history.json")
ERROR_LOG_PATH = _store_path(".rocks_dl_errors.log")
LOGS_DIR = os.path.join(_store_base_dir(), "logs")
DOWNLOAD_LOG_PATH = os.path.join(LOGS_DIR, "download_log.txt")
_APP_LOGGER = configure_logging(LOGS_DIR, DOWNLOAD_LOG_PATH, ERROR_LOG_PATH, app_version=APP_VERSION)
APP_LOG = get_logger("app")
QUEUE_PATH = _store_path(".rocks_dl_queue.json")
RESUME_PATH = _store_path(".rocks_dl_resume.json")
ERROR_CENTER_PATH = _store_path(".rocks_dl_error_center.json")
SPEED_PROFILE_PATH = _store_path(".rocks_dl_speed_profile.json")
DEFAULTS = {
    "config_version":    CONFIG_VERSION,
    "app_version":       APP_VERSION,
    "portable_mode":     PORTABLE_MODE,
    "save_dir":          os.path.expanduser("~/Downloads"),
    "temp_dir":          _store_path(".rocks_dl_temp"),
    "default_quality":   "1080p",
    "auto_fetch":        True,
    "fetch_mode":        "fast",
    "speed_limit":       "",
    "concurrent_frags":  4,
    "filename_template": "%(title)s",
    "container":         "mp4",
    "sub_lang":          "en",
    "encode_mode":       "stream",
    "dl_engine":         "standard",
    "embed_metadata":    False,
    "embed_chapters":    False,
    "auto_open_folder":  False,
    "notify_sound":      True,
    "auto_clean_temp_startup": True,
    "max_parallel_downloads": 2,
    "retry_count":       2,
    "stall_timeout":     45,
    "auto_resume_incomplete": True,
    "auto_resume_pref_explicit": False,
    "file_exists_behavior": "rename",
    "duplicate_job_policy": "rename",
    "low_cpu_mode":      False,
    "network_mode":      "normal",
    "delete_temp_on_success": True,
    "notification_style": "both",
    "ui_density":        "advanced",
    "verify_media_probe": True,
    "verify_hash_small": False,
    "resume_dna":        True,
    "smart_night_window": True,
    "night_window_start": 1,
    "night_window_end": 6,
    "night_heavy_mb":    1024,
    "auto_quality_guard": True,
    "quality_guard_target_minutes": 30,
    "quality_guard_data_budget_mb": 1200,
    "quality_guard_net_mbps": 0.0,
    "intent_download":   True,
    "failure_simulator": True,
    "diagnostics_include_resume": True,
    "last_trim_enabled": False,
    "last_trim_start":   0.0,
    "last_trim_end":     0.0,
    "trim_controls_visible": True,
    "batch_clip_enabled": False,
    "batch_clip_start":   "00:00:00",
    "batch_clip_end":     "00:00:30",
    "batch_encode_mode":  "stream",
}

def _sanitise_cfg(s: dict) -> dict:
    """Clamp / sanitise all settings so the rest of the app can trust them."""
    out = dict(DEFAULTS); out.update(s)
    out["config_version"] = CONFIG_VERSION
    out["app_version"] = APP_VERSION
    out["portable_mode"] = bool(out.get("portable_mode", PORTABLE_MODE))
    out.pop("theme", None)
    # speed limit
    sl = str(out.get("speed_limit","")).strip()
    if sl and not _RE_SPEED_LMT.match(sl):
        out["speed_limit"] = ""
    # concurrent frags
    try: out["concurrent_frags"] = max(1, min(16, int(out["concurrent_frags"])))
    except Exception: out["concurrent_frags"] = 4
    # container
    if out.get("container","mp4") not in ("mp4","mkv","webm"):
        out["container"] = "mp4"
    # ui density
    if out.get("ui_density","advanced") not in ("compact","advanced"):
        out["ui_density"] = "advanced"
    # filename template fallback
    if not str(out.get("filename_template","")).strip():
        out["filename_template"] = "%(title)s"

    # integer options
    try: out["max_parallel_downloads"] = max(1, min(64, int(out.get("max_parallel_downloads",2))))
    except Exception: out["max_parallel_downloads"] = 2
    try: out["retry_count"] = max(0, min(8, int(out.get("retry_count",2))))
    except Exception: out["retry_count"] = 2
    try: out["stall_timeout"] = max(10, min(300, int(out.get("stall_timeout",45))))
    except Exception: out["stall_timeout"] = 45

    # enum options
    if out.get("file_exists_behavior","rename") not in ("rename","skip","overwrite"):
        out["file_exists_behavior"] = "rename"
    if out.get("duplicate_job_policy","rename") not in ("skip","overwrite","rename","force"):
        out["duplicate_job_policy"] = "rename"
    if out.get("network_mode","normal") not in ("normal","throttled","night"):
        out["network_mode"] = "normal"
    if out.get("batch_encode_mode","stream") not in ("stream","fast"):
        out["batch_encode_mode"] = "stream"
    if out.get("fetch_mode","fast") not in ("fast","full"):
        out["fetch_mode"] = "fast"
    if out.get("notification_style") not in ("silent","sound","toast","both"):
        out["notification_style"] = "both" if out.get("notify_sound",True) else "silent"

    # bool options
    for k in ("auto_clean_temp_startup","auto_resume_incomplete",
              "low_cpu_mode","delete_temp_on_success","verify_media_probe",
              "verify_hash_small","resume_dna","smart_night_window",
              "auto_quality_guard","intent_download","failure_simulator",
              "diagnostics_include_resume","last_trim_enabled",
              "trim_controls_visible","batch_clip_enabled","auto_resume_pref_explicit"):
        out[k] = bool(out.get(k, DEFAULTS[k]))
    out["embed_metadata"] = bool(out.get("embed_metadata", DEFAULTS["embed_metadata"]))
    out["embed_chapters"] = bool(out.get("embed_chapters", DEFAULTS["embed_chapters"]))
    try:
        out["night_window_start"] = max(0, min(23, int(out.get("night_window_start", 1))))
    except Exception:
        out["night_window_start"] = 1
    try:
        out["night_window_end"] = max(0, min(23, int(out.get("night_window_end", 6))))
    except Exception:
        out["night_window_end"] = 6
    try:
        out["night_heavy_mb"] = max(128, min(10240, int(out.get("night_heavy_mb", 1024))))
    except Exception:
        out["night_heavy_mb"] = 1024
    try:
        out["quality_guard_target_minutes"] = max(2, min(600, int(out.get("quality_guard_target_minutes", 30))))
    except Exception:
        out["quality_guard_target_minutes"] = 30
    try:
        out["quality_guard_data_budget_mb"] = max(50, min(102400, int(out.get("quality_guard_data_budget_mb", 1200))))
    except Exception:
        out["quality_guard_data_budget_mb"] = 1200
    try:
        out["quality_guard_net_mbps"] = max(0.0, min(10000.0, float(out.get("quality_guard_net_mbps", 0.0))))
    except Exception:
        out["quality_guard_net_mbps"] = 0.0
    try:
        out["last_trim_start"] = max(0.0, float(out.get("last_trim_start", 0.0)))
    except Exception:
        out["last_trim_start"] = 0.0
    try:
        out["last_trim_end"] = max(0.0, float(out.get("last_trim_end", 0.0)))
    except Exception:
        out["last_trim_end"] = 0.0
    if out["last_trim_end"] and out["last_trim_end"] <= out["last_trim_start"]:
        out["last_trim_end"] = out["last_trim_start"] + 1.0
    bcs=str(out.get("batch_clip_start","00:00:00")).strip()
    bce=str(out.get("batch_clip_end","00:00:30")).strip()
    out["batch_clip_start"] = bcs if bcs else "00:00:00"
    out["batch_clip_end"] = bce if bce else "00:00:30"

    return out

def _migrate_cfg(s: dict) -> dict:
    """Best-effort settings migration across schema versions."""
    out=dict(s or {})
    try:
        ver=int(out.get("config_version",1) or 1)
    except Exception:
        ver=1
    if ver < 2:
        out.setdefault("notification_style", "both" if out.get("notify_sound",True) else "sound")
        out.setdefault("ui_density", "compact")
        out["config_version"] = 2
    if ver < 3:
        out.setdefault("duplicate_job_policy", out.get("file_exists_behavior", "rename"))
        out.setdefault("verify_media_probe", True)
        out.setdefault("verify_hash_small", False)
        out.setdefault("resume_dna", True)
        out.setdefault("smart_night_window", True)
        out.setdefault("night_window_start", 1)
        out.setdefault("night_window_end", 6)
        out.setdefault("night_heavy_mb", 1024)
        out.setdefault("auto_quality_guard", True)
        out.setdefault("quality_guard_target_minutes", 30)
        out.setdefault("quality_guard_data_budget_mb", 1200)
        out.setdefault("quality_guard_net_mbps", 0.0)
        out.setdefault("intent_download", True)
        out.setdefault("failure_simulator", True)
        out.setdefault("diagnostics_include_resume", True)
        out["config_version"] = 3
    return out

def load_settings() -> dict:
    try:
        with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
            raw=json.load(f)
        migrated=_migrate_cfg(raw)
        cfg=_sanitise_cfg(migrated)
        if cfg != raw:
            save_settings(cfg)
        return cfg
    except Exception:
        return dict(DEFAULTS)

def save_settings(s: dict):
    try:
        with open(SETTINGS_PATH, "w", encoding="utf-8") as f:
            json.dump(s, f, indent=2)
    except Exception:
        pass

def _read_json_file(path: str, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, type(default)) else default
    except Exception:
        return default

def _write_json_file(path: str, data) -> bool:
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        return True
    except Exception:
        return False

def _atomic_write_json(path: str, data) -> bool:
    try:
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        os.replace(tmp, path)
        return True
    except Exception:
        try:
            if os.path.isfile(path + ".tmp"):
                os.remove(path + ".tmp")
        except Exception:
            pass
        return False

_resume_file_lock = threading.Lock()
_error_center_lock = threading.Lock()
_speed_profile_lock = threading.Lock()
def _append_download_log(kind: str, message: str, job: Optional["Job"] = None):
    level = str(kind or "info").lower()
    extra = {
        "job_id": getattr(job, "key", "") if job else "",
        "task": getattr(job, "task", "") if job else "",
        "url": getattr(job, "url", "") if job else "",
        "title": getattr(job, "title", "") if job else "",
    }
    try:
        if level in ("error", "err", "fail", "failed"):
            APP_LOG.error(message, extra=extra)
        elif level in ("warn", "warning"):
            APP_LOG.warning(message, extra=extra)
        else:
            APP_LOG.info(message, extra=extra)
    except Exception:
        pass

def load_resume_map() -> Dict[str, Any]:
    return _read_json_file(RESUME_PATH, {})

def save_resume_map(data: Dict[str, Any]) -> bool:
    return _write_json_file(RESUME_PATH, data)

def load_error_center() -> List[dict]:
    data = _read_json_file(ERROR_CENTER_PATH, [])
    return data if isinstance(data, list) else []

def save_error_center(items: List[dict]) -> bool:
    return _write_json_file(ERROR_CENTER_PATH, items[-800:])

def load_speed_profile() -> Dict[str, Any]:
    data = _read_json_file(SPEED_PROFILE_PATH, {})
    if not isinstance(data, dict):
        return {"hours": {}, "sample_count": 0}
    data.setdefault("hours", {})
    data.setdefault("sample_count", 0)
    return data

def save_speed_profile(data: Dict[str, Any]) -> bool:
    return _write_json_file(SPEED_PROFILE_PATH, data)

def _job_resume_id(job) -> str:
    raw = "|".join([
        str(getattr(job, "url", "")),
        str(getattr(job, "task", "")),
        str(getattr(job, "save", "")),
        str(getattr(job, "vid_id", "")),
        str(getattr(job, "fmt", "")),
        str(getattr(getattr(job, "cfg", {}), "get", lambda *_a, **_k: "")("_quality_requested", "")),
        str(getattr(getattr(job, "cfg", {}), "get", lambda *_a, **_k: "")("_quality_resolved", "")),
        str(getattr(job, "start", 0.0)),
        str(getattr(job, "end", 0.0)),
        str(getattr(job, "clip", False)),
    ])
    return hashlib.sha1(raw.encode("utf-8", errors="ignore")).hexdigest()[:20]

MAX_HISTORY = 200

def load_history() -> list:
    try:
        with open(HISTORY_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except Exception:
        return []

def append_history(entry: dict):
    try:
        hist = load_history()
        hist.insert(0, entry)
        hist = hist[:MAX_HISTORY]
        with open(HISTORY_PATH, "w", encoding="utf-8") as f:
            json.dump(hist, f, indent=2, ensure_ascii=False)
    except Exception:
        pass

def clear_history():
    try:
        with open(HISTORY_PATH, "w", encoding="utf-8") as f:
            json.dump([], f)
    except Exception:
        pass

def _queue_job_to_dict(job):
    return {
        "key": job.key,
        "url": job.url,
        "task": job.task,
        "ftype": job.ftype,
        "fmt": job.fmt,
        "clip": bool(job.clip),
        "start": float(job.start),
        "end": float(job.end),
        "title": job.title,
        "vid_id": str(getattr(job,"vid_id","") or ""),
        "save": job.save,
        "cfg": dict(job.cfg),
        "paused": bool(getattr(job, "paused", False)),
        "done": bool(getattr(job, "done", False)),
        "stopped": bool(getattr(job, "stopped", False)),
        "status": str(getattr(job, "status", "queued") or "queued"),
        "error": str(getattr(job, "error", "") or ""),
        "error_code": str(getattr(job, "error_code", "") or ""),
        "out_path": str(getattr(job, "out_path", "") or ""),
        "retry_count": int(getattr(job, "retry_count", 0) or 0),
        "last_pct": float(getattr(job, "last_pct", 0.0) or 0.0),
        "speed": str(getattr(job, "speed", "") or ""),
        "eta": str(getattr(job, "eta", "") or ""),
        "speed_bps_ema": float(getattr(job, "speed_bps_ema", 0.0) or 0.0),
        "eta_sec_ema": float(getattr(job, "eta_sec_ema", 0.0) or 0.0),
        "throughput_samples": int(getattr(job, "throughput_samples", 0) or 0),
        "force_redownload": bool(getattr(job, "force_redownload", False)),
        "estimated_size": int(getattr(job, "estimated_size", 0) or 0),
        "intent_kind": str(getattr(job, "intent_kind", "") or ""),
        "resume_id": str(getattr(job, "resume_id", "") or ""),
    }

def _queue_job_from_dict(d):
    try:
        return Job(
            key=str(d.get("key") or f"{d.get('url','')}_{d.get('task','video')}_{time.time()}"),
            url=str(d.get("url","")),
            task=str(d.get("task","video")),
            ftype=str(d.get("ftype","MP4")),
            fmt=str(d.get("fmt","bestvideo+bestaudio/best")),
            clip=bool(d.get("clip",False)),
            start=float(d.get("start",0.0) or 0.0),
            end=float(d.get("end",0.0) or 0.0),
            title=str(d.get("title","video")),
            vid_id=str(d.get("vid_id","")),
            save=str(d.get("save",os.path.expanduser("~/Downloads"))),
            cfg=_sanitise_cfg(dict(d.get("cfg") or {})),
            paused=bool(d.get("paused", False)),
            done=bool(d.get("done", False)),
            stopped=bool(d.get("stopped", False)),
            status=str(d.get("status", "queued") or "queued"),
            error=str(d.get("error", "") or ""),
            error_code=str(d.get("error_code", "") or ""),
            out_path=str(d.get("out_path", "") or ""),
            retry_count=max(0, int(d.get("retry_count", 0) or 0)),
            last_pct=max(0.0, min(1.0, float(d.get("last_pct", 0.0) or 0.0))),
            speed=str(d.get("speed", "") or ""),
            eta=str(d.get("eta", "") or ""),
            speed_bps_ema=max(0.0, float(d.get("speed_bps_ema", 0.0) or 0.0)),
            eta_sec_ema=max(0.0, float(d.get("eta_sec_ema", 0.0) or 0.0)),
            throughput_samples=max(0, int(d.get("throughput_samples", 0) or 0)),
            force_redownload=bool(d.get("force_redownload", False)),
            estimated_size=max(0, int(d.get("estimated_size", 0) or 0)),
            intent_kind=str(d.get("intent_kind", "") or ""),
            resume_id=str(d.get("resume_id", "") or ""),
        )
    except Exception:
        return None

def save_queue(jobs):
    try:
        payload=[_queue_job_to_dict(j) for j in jobs if not j.stopped]
        _atomic_write_json(QUEUE_PATH, payload)
        # Keep a small backup in case of unexpected shutdown mid-write.
        _atomic_write_json(QUEUE_PATH + ".bak", payload)
    except Exception:
        pass

def load_queue():
    try:
        with open(QUEUE_PATH, "r", encoding="utf-8") as f:
            data=json.load(f)
        if not isinstance(data,list): return []
        out=[]
        for item in data:
            j=_queue_job_from_dict(item)
            if j and j.url and j.save:
                if not j.resume_id:
                    j.resume_id = _job_resume_id(j)
                out.append(j)
        return out
    except Exception:
        try:
            with open(QUEUE_PATH + ".bak", "r", encoding="utf-8") as f:
                data=json.load(f)
            if not isinstance(data, list):
                return []
            out=[]
            for item in data:
                j=_queue_job_from_dict(item)
                if j and j.url and j.save:
                    if not j.resume_id:
                        j.resume_id = _job_resume_id(j)
                    out.append(j)
            return out
        except Exception:
            return []

def clear_queue():
    try:
        _atomic_write_json(QUEUE_PATH, [])
        _atomic_write_json(QUEUE_PATH + ".bak", [])
    except Exception:
        pass

def set_portable_mode(enabled: bool) -> bool:
    try:
        if enabled:
            with open(PORTABLE_FLAG_PATH, "w", encoding="utf-8") as f:
                f.write("1\n")
        else:
            if os.path.isfile(PORTABLE_FLAG_PATH):
                os.remove(PORTABLE_FLAG_PATH)
        return True
    except Exception:
        return False

def _bin_version(cmd: str) -> str:
    if not cmd:
        return "missing"
    try:
        out=[]
        rc, se = run_sub([cmd, "--version"], on_stdout=out.append)
        if rc != 0:
            return f"error ({se[:80]})" if se else "error"
        if out:
            return out[0][:120]
        return "ok"
    except Exception as e:
        return f"error ({str(e)[:80]})"

def build_runtime_report(cfg: dict) -> str:
    lines=[
        f"App version: {APP_VERSION}",
        f"Config version: {CONFIG_VERSION}",
        f"Portable mode: {'ON' if PORTABLE_MODE else 'OFF'}",
        f"Platform: {platform.platform()}",
        f"Python: {sys.version.split()[0]}",
        f"yt-dlp: {_bin_version(YTDLP)}",
        f"ffmpeg: {_bin_version(FFMPEG)}",
        f"aria2c: {_bin_version(ARIA2C) if ARIA2C_OK else 'missing'}",
        f"Save dir: {cfg.get('save_dir','')}",
        f"Temp dir: {cfg.get('temp_dir','')}",
    ]
    return "\n".join(lines)

def startup_self_check(cfg: dict) -> List[str]:
    issues=[]
    if not _ytdlp_ok():
        issues.append("yt-dlp is missing")
    if not _ffmpeg_ok():
        issues.append("ffmpeg is missing")
    if str(cfg.get("dl_engine","standard")) == "aria2c" and not ARIA2C_OK:
        issues.append("aria2c engine selected but aria2c is missing")

    sd=str(cfg.get("save_dir","")).strip()
    td=str(cfg.get("temp_dir","")).strip()
    if not _ensure_dir(sd):
        issues.append("Save directory is not writable")
    if td and not _ensure_dir(td):
        issues.append("Temp directory is not writable")
    return issues

def create_diagnostics_bundle(cfg: dict, jobs: Optional[List[Any]] = None) -> str:
    dst=str(cfg.get("save_dir") or os.path.expanduser("~/Downloads"))
    if not _ensure_dir(dst):
        dst=os.path.expanduser("~/Downloads")
        _ensure_dir(dst)
    ts=time.strftime("%Y%m%d_%H%M%S")
    out_zip=os.path.join(dst, f"rocks_diag_{ts}.zip")

    report=build_runtime_report(cfg)
    deep=run_deep_health_check(cfg)
    deep_txt=deep_health_summary_text(deep)
    with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("report.txt", report)
        zf.writestr("deep_health_report.json", json.dumps(deep, indent=2, ensure_ascii=False))
        zf.writestr("deep_health_report.txt", deep_txt)
        for src,arc in (
            (SETTINGS_PATH,"settings.json"),
            (HISTORY_PATH,"history.json"),
            (QUEUE_PATH,"queue.json"),
            (RESUME_PATH,"resume_state.json"),
            (ERROR_CENTER_PATH,"error_center.json"),
            (SPEED_PROFILE_PATH,"speed_profile.json"),
        ):
            if os.path.isfile(src):
                zf.write(src, arcname=arc)
        if jobs:
            failed=[]
            active=[]
            for j in jobs:
                try:
                    item=_queue_job_to_dict(j)
                    active.append(item)
                    if str(getattr(j, "status", "")) == "failed" or bool(getattr(j, "error", "")):
                        failed.append(item)
                except Exception:
                    pass
            if active:
                zf.writestr("active_jobs_snapshot.json", json.dumps(active, indent=2, ensure_ascii=False))
            if failed:
                zf.writestr("failed_jobs_snapshot.json", json.dumps(failed, indent=2, ensure_ascii=False))
                lines=["FAILED JOBS REVIEW", "="*60, ""]
                for i,it in enumerate(failed[:120],start=1):
                    lines.extend([
                        f"{i}. {it.get('title','')}",
                        f"   task={it.get('task','')}  status={it.get('status','')}  code={it.get('error_code','')}",
                        f"   error={it.get('error','')}",
                        f"   out={it.get('out_path','')}",
                        f"   url={it.get('url','')}",
                        "",
                    ])
                zf.writestr("failed_jobs_review.txt", "\n".join(lines))
        if os.path.isfile(ERROR_LOG_PATH):
            try:
                with open(ERROR_LOG_PATH, "r", encoding="utf-8", errors="replace") as f:
                    tail=f.readlines()[-500:]
                zf.writestr("errors_tail.log", "".join(tail))
            except Exception:
                pass
        if os.path.isfile(DOWNLOAD_LOG_PATH):
            try:
                with open(DOWNLOAD_LOG_PATH, "r", encoding="utf-8", errors="replace") as f:
                    tail=f.readlines()[-1200:]
                zf.writestr("download_log.txt", "".join(tail))
            except Exception:
                pass
    return out_zip

def run_smoke_test(cfg: dict) -> (bool, str):
    issues=startup_self_check(cfg)
    if issues:
        return False, "Self-check failed:\n- " + "\n- ".join(issues)
    probe=os.path.join(str(cfg.get("save_dir","")), ".rocks_write_probe.tmp")
    try:
        with open(probe, "w", encoding="utf-8") as f:
            f.write("ok")
        os.remove(probe)
    except Exception as e:
        return False, f"Save directory write test failed: {e}"

    last_err=""
    for test_url in (
        "https://www.youtube.com/watch?v=jNQXAC9IVRw",
        "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
    ):
        try:
            rc,se=run_sub([YTDLP,"--skip-download","--simulate","--no-playlist",
                           "--no-warnings",test_url])
            if rc==0:
                return True, "Smoke test passed: binary checks, write access, and yt-dlp simulate are OK."
            last_err=se
        except Exception as e:
            last_err=str(e)
    return False, _parse_ytdlp_error(last_err) or "yt-dlp smoke test failed"

def run_deep_health_check(cfg: dict, source_path: str = __file__) -> dict:
    """
    Deep health check with a broad settings matrix and runtime probes.
    The report is machine-readable and designed for diagnostics bundles.
    """
    checks = []

    def add(name: str, ok: bool, detail: str = "", fix: str = ""):
        checks.append({
            "name": str(name),
            "ok": bool(ok),
            "detail": str(detail or ""),
            "fix": str(fix or ""),
        })

    cfg_in = dict(cfg or {})
    cfg_s = _sanitise_cfg(cfg_in)

    add("yt-dlp binary", _ytdlp_ok(), f"path={YTDLP}",
        "Install with: pip install yt-dlp")
    add("ffmpeg binary", _ffmpeg_ok(), f"path={FFMPEG}",
        "Install ffmpeg and ensure ffmpeg/ffprobe are in PATH")
    add("aria2c binary (optional)", ARIA2C_OK or cfg_s.get("dl_engine") != "aria2c",
        f"path={ARIA2C}",
        "Install aria2c or switch engine to Standard")

    save_dir = str(cfg_s.get("save_dir", "")).strip()
    temp_dir = str(cfg_s.get("temp_dir", "")).strip()
    add("save_dir writable", bool(save_dir) and _ensure_dir(save_dir),
        save_dir, "Choose a writable save folder")
    add("temp_dir writable", (not temp_dir) or _ensure_dir(temp_dir),
        temp_dir, "Choose a writable temp folder")

    # One check per config key (this alone yields 50+ checks in current schema).
    for k in sorted(DEFAULTS.keys()):
        in_has = (k in cfg_in)
        in_val = cfg_in.get(k, "<missing>")
        sane_val = cfg_s.get(k)
        ok = in_has and (in_val == sane_val)
        if not in_has:
            add(f"cfg:{k}", False, "missing key", f"Auto-fill with default: {sane_val!r}")
        else:
            add(f"cfg:{k}", ok, f"value={in_val!r}",
                ("" if ok else f"Sanitise to: {sane_val!r}"))

    # Settings matrix sanity for common enum combinations.
    enum_space = [
        ("container", ("mp4", "mkv", "webm", "invalid")),
        ("network_mode", ("normal", "throttled", "night", "broken")),
        ("file_exists_behavior", ("rename", "skip", "overwrite", "bad")),
        ("duplicate_job_policy", ("skip", "overwrite", "rename", "force", "bad")),
        ("ui_density", ("compact", "advanced", "dense")),
        ("batch_encode_mode", ("stream", "fast", "turbo")),
    ]
    matrix_cases = 0
    matrix_fail = 0
    for key, vals in enum_space:
        for v in vals:
            matrix_cases += 1
            t = dict(cfg_s)
            t[key] = v
            sane = _sanitise_cfg(t).get(key)
            ok = sane in vals[:-1] if v == vals[-1] else (sane == v)
            if not ok:
                matrix_fail += 1
            add(f"matrix:{key}={v}", ok, f"sanitised={sane!r}",
                "Review enum sanitisation")
    add("matrix summary", matrix_fail == 0, f"cases={matrix_cases}, failed={matrix_fail}",
        "Fix enum sanitisation regressions")

    # Source quality checks.
    try:
        with open(source_path, "r", encoding="utf-8", errors="replace") as f:
            src = f.read()
        silent_count = len(re.findall(r"except\s*:\s*pass", src))
        add("silent except count", silent_count <= 40,
            f"count={silent_count}",
            "Replace silent except blocks in critical paths with explicit logging")
        add("batch metadata fetch method present", "def _fetch_batch_meta_bg(" in src,
            "search=_fetch_batch_meta_bg", "Batch metadata workflow is missing")
        add("trim parser present", "def _parse_trim_time_strict(" in src,
            "search=_parse_trim_time_strict", "Trim validation method missing")
        add("output validator present", "def _validate_job_output(" in src,
            "search=_validate_job_output", "Output validation method missing")
    except Exception as e:
        add("source quality scan", False, str(e), "Ensure script is readable for diagnostics")

    ok_count = sum(1 for c in checks if c["ok"])
    fail_count = len(checks) - ok_count
    return {
        "generated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "total_checks": len(checks),
        "passed": ok_count,
        "failed": fail_count,
        "checks": checks,
    }

def deep_health_summary_text(report: dict, max_fail_lines: int = 14) -> str:
    total = int(report.get("total_checks", 0) or 0)
    passed = int(report.get("passed", 0) or 0)
    failed = int(report.get("failed", 0) or 0)
    lines = [
        "Deep Health Check",
        "=" * 60,
        f"Generated: {report.get('generated_at','')}",
        f"Checks: {total}  Passed: {passed}  Failed: {failed}",
        "",
    ]
    bad = [c for c in (report.get("checks") or []) if not c.get("ok")]
    if not bad:
        lines.append("All deep checks passed.")
        return "\n".join(lines)
    lines.append("Top failures:")
    for i, c in enumerate(bad[:max_fail_lines], start=1):
        lines.append(f"{i}. {c.get('name','')}: {c.get('detail','')}")
        fix = str(c.get("fix", "") or "").strip()
        if fix:
            lines.append(f"   Fix: {fix}")
    if len(bad) > max_fail_lines:
        lines.append(f"... and {len(bad)-max_fail_lines} more")
    return "\n".join(lines)


# COLOUR PALETTE

PALETTE_LIGHT = {
    "C_BG": "#F1F3F6",
    "C_CARD": "#FFFFFF",
    "C_CARD2": "#F5F7FA",
    "C_BORDER": "#D6DEE8",
    "C_GLOW": "#7B8CA6",
    "C_SHADOW": "#E2E8F0",
    "C_ACCENT": "#1E4FA8",
    "C_ACCENT2": "#163B7A",
    "C_GREEN": "#1E8E3E",
    "C_RED": "#C55C54",
    "C_ORANGE": "#D89A3D",
    "C_YELLOW": "#EAC76B",
    "C_TEXT": "#000000",
    "C_MUTED": "#6B7280",
    "C_MUTED2": "#333333",
    "C_TRACK_BG": "#A9B3C1",
    "C_DISABLED": "#ECEFF3",
    "C_DIS_TXT": "#333333",
    "C_STOPPED": "#333333",
    "C_PAUSED": "#D89A3D",
    "C_THUMB_BG": "#F0F3F7",
}

PALETTE_DARK = {
    "C_BG": "#111827",
    "C_CARD": "#1E293B",
    "C_CARD2": "#263549",
    "C_BORDER": "#425670",
    "C_GLOW": "#60A5FA",
    "C_SHADOW": "#0B111A",
    "C_ACCENT": "#3B82F6",
    "C_ACCENT2": "#2563EB",
    "C_GREEN": "#34A853",
    "C_RED": "#E57373",
    "C_ORANGE": "#E9A64A",
    "C_YELLOW": "#EAC76B",
    "C_TEXT": "#E5EDF8",
    "C_MUTED": "#AAB8CC",
    "C_MUTED2": "#7D8CA3",
    "C_TRACK_BG": "#34445C",
    "C_DISABLED": "#2B3647",
    "C_DIS_TXT": "#8393AB",
    "C_STOPPED": "#91A1B5",
    "C_PAUSED": "#D6A14B",
    "C_THUMB_BG": "#182233",
}

_PALETTE_KEYS = tuple(PALETTE_LIGHT.keys())
_COLOR_KEY_BY_VALUE: Dict[str, str] = {}
for _palette in (PALETTE_LIGHT, PALETTE_DARK):
    for _k, _v in _palette.items():
        _COLOR_KEY_BY_VALUE[str(_v).lower()] = _k
for _alias, _key in {
    "#d9e6fb": "C_CARD2",
    "#d3e1f6": "C_CARD",
    "#cddcf5": "C_CARD",
    "#c4d6f2": "C_BORDER",
    "#d8e6ff": "C_TEXT",
    "#c9d6de": "C_MUTED",
    "#e8f0fe": "C_CARD2",
}.items():
    _COLOR_KEY_BY_VALUE[_alias] = _key

def _resolve_theme_mode(theme_choice: str) -> str:
    t = str(theme_choice or "light").lower()
    if t == "dark":
        return "dark"
    if t == "system":
        try:
            return "dark" if str(ctk.get_appearance_mode()).lower() == "dark" else "light"
        except Exception:
            return "light"
    return "light"

def _apply_runtime_palette(theme_choice: str) -> str:
    mode = _resolve_theme_mode(theme_choice)
    palette = PALETTE_DARK if mode == "dark" else PALETTE_LIGHT
    g = globals()
    for k in _PALETTE_KEYS:
        g[k] = palette[k]
    return mode

def _map_palette_color(value):
    if isinstance(value, (tuple, list)):
        return [(_map_palette_color(v)) for v in value]
    if not isinstance(value, str):
        return value
    key = _COLOR_KEY_BY_VALUE.get(value.strip().lower())
    if not key:
        return value
    return globals().get(key, value)

def _repaint_widget_theme(root):
    stack = [root]
    seen = set()
    while stack:
        w = stack.pop()
        if not w:
            continue
        wid = id(w)
        if wid in seen:
            continue
        seen.add(wid)
        for opt in ("fg_color", "bg_color", "border_color", "text_color", "hover_color",
                    "button_color", "button_hover_color", "progress_color", "dropdown_fg_color",
                    "dropdown_hover_color", "dropdown_text_color", "text_color_disabled"):
            try:
                cur = w.cget(opt)
                nxt = _map_palette_color(cur)
                if nxt != cur:
                    w.configure(**{opt: nxt})
            except Exception:
                pass
        for opt in ("bg", "fg", "activebackground", "activeforeground",
                    "disabledforeground", "insertbackground", "highlightbackground"):
            try:
                cur = w.cget(opt)
                nxt = _map_palette_color(cur)
                if nxt != cur:
                    w.configure(**{opt: nxt})
            except Exception:
                pass
        try:
            stack.extend(w.winfo_children())
        except Exception:
            pass

_apply_runtime_palette("light")

FONT_UI     = "Segoe UI"
FONT_HEAD   = "Segoe UI"
FONT_MONO   = "Consolas"
CARD_BORDER_W = 1

TYPE_COLORS = {"MP4":"#2D6475","MP3":"#688A96","JPG":"#D89A3D","SRT":"#4A6B78","FILE":"#16A085"}
TYPE_ICONS  = {"MP4":"🎬",      "MP3":"🎵",      "JPG":"🖼",      "SRT":"💬",      "FILE":"📦"}
TYPE_ICON_NAMES = {"MP4":"video","MP3":"music","JPG":"image","SRT":"captions","FILE":"file"}

UI_ICONS = {
    "settings": "\u2699",
    "history": "\U0001F4DC",
    "file_props": "\U0001F4CB",
    "folder": "\U0001F4C2",
    "file": "\U0001F4C4",
    "fetch": "\U0001F50D",
    "download": "\u2B07",
    "pause": "\u23F8",
    "resume": "\u25B6",
    "stop": "\u23F9",
    "remove": "\u2716",
    "copy": "\U0001F4CB",
    "link": "\U0001F517",
    "rocket": "\U0001F680",
    "turtle": "\U0001F422",
    "queue": "\U0001F4E5",
    "single": "\U0001F3AF",
    "batch": "\U0001F4DA",
    "paste": "\U0001F4CB",
    "clear": "\U0001F9F9",
    "expand": "\u2197",
    "video": "\U0001F3AC",
    "audio": "\U0001F3B5",
    "subs": "\U0001F4DD",
    "meta": "\U0001F9FE",
    "thumb": "\U0001F5BC",
}

ICON_ALIASES = {
    "queue": "list",
    "download": "download",
    "resume": "play",
    "pause": "pause",
    "stop": "stop",
    "remove": "trash",
    "clear": "trash",
    "trash": "trash",
    "x": "x",
    "folder": "folder-open",
    "settings": "settings",
    "history": "history",
    "fetch": "search",
    "file": "file",
    "file_props": "clipboard",
    "copy": "copy",
    "paste": "clipboard",
    "link": "link",
    "rocket": "rocket",
    "turtle": "turtle",
    "single": "target",
    "batch": "layers",
    "expand": "expand",
    "video": "video",
    "audio": "music",
    "subs": "captions",
    "meta": "tag",
    "thumb": "image",
    "all": "layers",
    "grid": "grid",
}

ICON_MARK = "[icon:"

def icon_text(key: str, text: str) -> str:
    k = str(key or "").strip()
    icon = ICON_ALIASES.get(k, k)
    if not icon:
        return text
    return f"{ICON_MARK}{icon}] {text}".rstrip()


_ICON_CACHE = {}
_LUCIDE_CACHE = {}
_SVG_TEXT_CACHE = {}
_PNG_CACHE = {}
_TK_PNG_CACHE = {}

_SVG_ICON_ALIASES = {
    "play-circle": "circle-play",
    "stop": "square-stop",
    "grid": "layout-grid",
}

_LUCIDE_SVG_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "assets", "icons", "lucide")
)
_LUCIDE_PNG_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "assets", "icons", "lucide-png")
)

def _camel_to_kebab(name: str) -> str:
    out = []
    for i, ch in enumerate(name or ""):
        if ch.isupper() and i > 0:
            out.append("-")
        out.append(ch.lower())
    return "".join(out)

def _svg_path_for(icon_name: str) -> Optional[str]:
    if not icon_name:
        return None
    name = _SVG_ICON_ALIASES.get(icon_name, icon_name)
    path = os.path.join(_LUCIDE_SVG_DIR, f"{name}.svg")
    if os.path.exists(path):
        return path
    return None

def _png_path_for(icon_name: str, variant: str) -> Optional[str]:
    if not icon_name:
        return None
    name = _SVG_ICON_ALIASES.get(icon_name, icon_name)
    path = os.path.join(_LUCIDE_PNG_DIR, variant, f"{name}.png")
    if os.path.exists(path):
        return path
    return None

def _load_svg_text(icon_name: str) -> Optional[str]:
    path = _svg_path_for(icon_name)
    if not path:
        return None
    if path in _SVG_TEXT_CACHE:
        return _SVG_TEXT_CACHE[path]
    try:
        with open(path, "r", encoding="utf-8") as fh:
            text = fh.read()
    except Exception:
        return None
    _SVG_TEXT_CACHE[path] = text
    return text

def _colorize_svg(svg_text: str, color: str, stroke: int) -> str:
    if not svg_text:
        return svg_text
    out = svg_text.replace("currentColor", color)
    if stroke:
        out = re.sub(r'stroke-width="[^"]+"', f'stroke-width="{stroke}"', out)
    return out

def get_png_ctk_image(icon_name: str, size: int = 20,
                      light: str = "#2B2B2B", dark: str = "#FFFFFF"):
    if not PIL_OK:
        return None
    if light != "#2B2B2B" or dark != "#FFFFFF":
        return None
    key = (icon_name, size, light, dark)
    if key in _PNG_CACHE:
        return _PNG_CACHE[key]
    light_path = _png_path_for(icon_name, "light")
    dark_path = _png_path_for(icon_name, "dark")
    if not light_path or not dark_path:
        return None
    try:
        light_img = Image.open(light_path).convert("RGBA")
        dark_img = Image.open(dark_path).convert("RGBA")
    except Exception:
        return None
    img = ctk.CTkImage(light_image=light_img, dark_image=dark_img, size=(size, size))
    _PNG_CACHE[key] = img
    return img

def get_svg_ctk_image(icon_name: str, size: int = 20, stroke: int = 2,
                      light: str = "#2B2B2B", dark: str = "#FFFFFF"):
    if not PIL_OK:
        return None
    png_img = get_png_ctk_image(icon_name, size, light, dark)
    if png_img is not None:
        return png_img
    key = (icon_name, size, stroke, light, dark)
    if key in _LUCIDE_CACHE:
        return _LUCIDE_CACHE[key]
    svg_text = _load_svg_text(icon_name)
    if not svg_text:
        return None
    try:
        import cairosvg
    except Exception:
        return None
    try:
        svg_light = _colorize_svg(svg_text, light, stroke)
        svg_dark = _colorize_svg(svg_text, dark, stroke)
        png_light = cairosvg.svg2png(bytestring=svg_light.encode("utf-8"),
                                     output_width=size, output_height=size)
        png_dark = cairosvg.svg2png(bytestring=svg_dark.encode("utf-8"),
                                    output_width=size, output_height=size)
        light_img = Image.open(BytesIO(png_light)).convert("RGBA")
        dark_img = Image.open(BytesIO(png_dark)).convert("RGBA")
    except Exception:
        return None
    img = ctk.CTkImage(light_image=light_img, dark_image=dark_img, size=(size, size))
    _LUCIDE_CACHE[key] = img
    return img

def get_tk_png_icon(icon_name: str, size: int = 20, variant: str = "light"):
    if not PIL_OK:
        return None
    key = (icon_name, size, variant)
    if key in _TK_PNG_CACHE:
        return _TK_PNG_CACHE[key]
    path = _png_path_for(icon_name, variant)
    if not path:
        return None
    try:
        img = Image.open(path).convert("RGBA")
        if size:
            img = img.resize((size, size), _LANCZOS)
        tk_img = ImageTk.PhotoImage(img)
    except Exception:
        return None
    _TK_PNG_CACHE[key] = tk_img
    return tk_img

def _lucide_svg(icon_name: str, size: int, stroke: int, color: str) -> Optional[str]:
    icon_name = (icon_name or "").strip()
    if not icon_name:
        return None
    try:
        from lucide_python import Layers, PlayCircle, Clock, Clipboard, Rocket, Download
        _LUCIDE_CLASSES = {
            "Layers": Layers,
            "PlayCircle": PlayCircle,
            "Clock": Clock,
            "Clipboard": Clipboard,
            "Rocket": Rocket,
            "Download": Download,
        }
        cls = _LUCIDE_CLASSES.get(icon_name)
        if cls:
            try:
                icon = cls(color=color, size=size, stroke_width=stroke)
            except TypeError:
                try:
                    icon = cls(size=size, color=color, stroke_width=stroke)
                except TypeError:
                    icon = cls()
            for attr in ("to_svg", "svg", "render"):
                if hasattr(icon, attr):
                    val = getattr(icon, attr)
                    return val() if callable(val) else val
            return str(icon)
    except Exception:
        pass
    try:
        from lucide import lucide_icon
        return lucide_icon(_camel_to_kebab(icon_name), width=size, height=size,
                           stroke=color, stroke_width=stroke, fill="none")
    except Exception:
        return None

def get_lucide_ctk_image(icon_name: str, size: int = 20, stroke: int = 2,
                         light: str = "#2B2B2B", dark: str = "#FFFFFF"):
    if not PIL_OK:
        return None
    svg_img = get_svg_ctk_image(_camel_to_kebab(icon_name), size, stroke, light, dark)
    if svg_img is not None:
        return svg_img
    key = (icon_name, size, stroke, light, dark)
    if key in _LUCIDE_CACHE:
        return _LUCIDE_CACHE[key]
    svg_light = _lucide_svg(icon_name, size, stroke, light)
    svg_dark = _lucide_svg(icon_name, size, stroke, dark)
    if not svg_light or not svg_dark:
        return None
    try:
        import cairosvg
    except Exception:
        return None
    try:
        png_light = cairosvg.svg2png(bytestring=svg_light.encode("utf-8"),
                                     output_width=size, output_height=size)
        png_dark = cairosvg.svg2png(bytestring=svg_dark.encode("utf-8"),
                                    output_width=size, output_height=size)
        light_img = Image.open(BytesIO(png_light)).convert("RGBA")
        dark_img = Image.open(BytesIO(png_dark)).convert("RGBA")
    except Exception:
        return None
    img = ctk.CTkImage(light_image=light_img, dark_image=dark_img, size=(size, size))
    _LUCIDE_CACHE[key] = img
    return img

def _draw_icon(name: str, size: int, color: str, stroke: int):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = stroke
    pad = 3
    if name == "list":
        ys = [int(size*0.28), int(size*0.5), int(size*0.72)]
        for y in ys:
            d.line([(pad, y), (size-pad, y)], fill=color, width=s)
    elif name == "download":
        d.line([(pad, int(size*0.78)), (size-pad, int(size*0.78))], fill=color, width=s)
        d.line([(int(size*0.5), pad), (int(size*0.5), int(size*0.64))], fill=color, width=s)
        d.line([(int(size*0.36), int(size*0.52)), (int(size*0.5), int(size*0.66))], fill=color, width=s)
        d.line([(int(size*0.64), int(size*0.52)), (int(size*0.5), int(size*0.66))], fill=color, width=s)
    elif name == "search":
        r = int(size*0.28)
        cx, cy = int(size*0.46), int(size*0.46)
        d.ellipse([cx-r, cy-r, cx+r, cy+r], outline=color, width=s)
        d.line([(int(size*0.62), int(size*0.62)), (int(size*0.82), int(size*0.82))], fill=color, width=s)
    elif name == "settings":
        r = int(size*0.26)
        cx, cy = int(size*0.5), int(size*0.5)
        d.ellipse([cx-r, cy-r, cx+r, cy+r], outline=color, width=s)
        for ang in (0, 60, 120, 180, 240, 300):
            x1 = cx + int(r*1.2*math.cos(math.radians(ang)))
            y1 = cy + int(r*1.2*math.sin(math.radians(ang)))
            x2 = cx + int(r*1.6*math.cos(math.radians(ang)))
            y2 = cy + int(r*1.6*math.sin(math.radians(ang)))
            d.line([(x1, y1), (x2, y2)], fill=color, width=s)
    elif name == "history":
        r = int(size*0.32)
        cx, cy = int(size*0.5), int(size*0.5)
        d.ellipse([cx-r, cy-r, cx+r, cy+r], outline=color, width=s)
        d.line([(cx, cy), (cx, int(size*0.3))], fill=color, width=s)
        d.line([(cx, cy), (int(size*0.68), int(size*0.58))], fill=color, width=s)
    elif name == "play":
        p1 = (int(size*0.36), int(size*0.24))
        p2 = (int(size*0.36), int(size*0.76))
        p3 = (int(size*0.78), int(size*0.5))
        d.line([p1, p2, p3, p1], fill=color, width=s)
    elif name == "pause":
        x1 = int(size*0.34)
        x2 = int(size*0.62)
        d.line([(x1, pad), (x1, size-pad)], fill=color, width=s)
        d.line([(x2, pad), (x2, size-pad)], fill=color, width=s)
    elif name == "stop":
        d.rectangle([pad, pad, size-pad, size-pad], outline=color, width=s)
    elif name == "x":
        d.line([(pad, pad), (size-pad, size-pad)], fill=color, width=s)
        d.line([(size-pad, pad), (pad, size-pad)], fill=color, width=s)
    elif name == "trash":
        d.rectangle([int(size*0.28), int(size*0.36), int(size*0.72), int(size*0.82)],
                    outline=color, width=s)
        d.line([(int(size*0.24), int(size*0.32)), (int(size*0.76), int(size*0.32))],
               fill=color, width=s)
        d.line([(int(size*0.38), int(size*0.2)), (int(size*0.62), int(size*0.2))],
               fill=color, width=s)
        d.line([(int(size*0.46), int(size*0.44)), (int(size*0.46), int(size*0.74))],
               fill=color, width=s)
        d.line([(int(size*0.54), int(size*0.44)), (int(size*0.54), int(size*0.74))],
               fill=color, width=s)
    elif name == "folder-open":
        d.line([(pad, int(size*0.42)), (int(size*0.44), int(size*0.42))], fill=color, width=s)
        d.line([(int(size*0.44), int(size*0.42)), (int(size*0.52), int(size*0.28))], fill=color, width=s)
        d.line([(int(size*0.52), int(size*0.28)), (size-pad, int(size*0.28))], fill=color, width=s)
        d.rectangle([pad, int(size*0.42), size-pad, size-pad], outline=color, width=s)
    elif name == "file":
        d.rectangle([int(size*0.26), pad, int(size*0.76), size-pad], outline=color, width=s)
        d.line([(int(size*0.58), pad), (int(size*0.76), int(size*0.22))], fill=color, width=s)
    elif name == "clipboard":
        d.rectangle([int(size*0.3), int(size*0.24), int(size*0.74), int(size*0.82)], outline=color, width=s)
        d.rectangle([int(size*0.42), int(size*0.12), int(size*0.62), int(size*0.28)], outline=color, width=s)
    elif name == "copy":
        d.rectangle([int(size*0.34), int(size*0.26), int(size*0.78), int(size*0.72)], outline=color, width=s)
        d.rectangle([int(size*0.22), int(size*0.38), int(size*0.66), int(size*0.84)], outline=color, width=s)
    elif name == "link":
        d.ellipse([pad, int(size*0.34), int(size*0.44), int(size*0.7)], outline=color, width=s)
        d.ellipse([int(size*0.56), int(size*0.34), size-pad, int(size*0.7)], outline=color, width=s)
        d.line([(int(size*0.38), int(size*0.52)), (int(size*0.62), int(size*0.52))], fill=color, width=s)
    elif name == "rocket":
        d.line([(int(size*0.5), pad), (int(size*0.7), int(size*0.5))], fill=color, width=s)
        d.line([(int(size*0.5), pad), (int(size*0.3), int(size*0.5))], fill=color, width=s)
        d.line([(int(size*0.3), int(size*0.5)), (int(size*0.5), int(size*0.8))], fill=color, width=s)
        d.line([(int(size*0.7), int(size*0.5)), (int(size*0.5), int(size*0.8))], fill=color, width=s)
    elif name == "turtle":
        d.ellipse([int(size*0.28), int(size*0.36), int(size*0.72), int(size*0.74)], outline=color, width=s)
        d.ellipse([int(size*0.72), int(size*0.46), int(size*0.84), int(size*0.58)], outline=color, width=s)
        d.line([(int(size*0.34), int(size*0.76)), (int(size*0.34), int(size*0.86))], fill=color, width=s)
        d.line([(int(size*0.5), int(size*0.76)), (int(size*0.5), int(size*0.86))], fill=color, width=s)
        d.line([(int(size*0.66), int(size*0.76)), (int(size*0.66), int(size*0.86))], fill=color, width=s)
    elif name == "target":
        d.ellipse([pad, pad, size-pad, size-pad], outline=color, width=s)
        d.ellipse([int(size*0.32), int(size*0.32), int(size*0.68), int(size*0.68)], outline=color, width=s)
        d.line([(int(size*0.5), pad), (int(size*0.5), size-pad)], fill=color, width=s)
        d.line([(pad, int(size*0.5)), (size-pad, int(size*0.5))], fill=color, width=s)
    elif name == "layers":
        d.rectangle([int(size*0.2), int(size*0.22), int(size*0.8), int(size*0.52)], outline=color, width=s)
        d.rectangle([int(size*0.26), int(size*0.38), int(size*0.86), int(size*0.68)], outline=color, width=s)
    elif name == "expand":
        d.line([(int(size*0.3), int(size*0.7)), (int(size*0.7), int(size*0.3))], fill=color, width=s)
        d.line([(int(size*0.54), int(size*0.3)), (int(size*0.7), int(size*0.3))], fill=color, width=s)
        d.line([(int(size*0.7), int(size*0.3)), (int(size*0.7), int(size*0.46))], fill=color, width=s)
    elif name == "video":
        d.rectangle([pad, int(size*0.26), size-pad, int(size*0.74)], outline=color, width=s)
        d.line([(int(size*0.42), int(size*0.34)), (int(size*0.42), int(size*0.66))], fill=color, width=s)
        d.line([(int(size*0.42), int(size*0.34)), (int(size*0.66), int(size*0.5))], fill=color, width=s)
        d.line([(int(size*0.42), int(size*0.66)), (int(size*0.66), int(size*0.5))], fill=color, width=s)
    elif name == "music":
        d.line([(int(size*0.4), int(size*0.24)), (int(size*0.4), int(size*0.7))], fill=color, width=s)
        d.line([(int(size*0.4), int(size*0.24)), (int(size*0.7), int(size*0.3))], fill=color, width=s)
        d.ellipse([int(size*0.28), int(size*0.68), int(size*0.44), int(size*0.84)], outline=color, width=s)
    elif name == "captions":
        d.rectangle([pad, int(size*0.28), size-pad, int(size*0.72)], outline=color, width=s)
        d.line([(int(size*0.34), int(size*0.46)), (int(size*0.46), int(size*0.46))], fill=color, width=s)
        d.line([(int(size*0.54), int(size*0.54)), (int(size*0.66), int(size*0.54))], fill=color, width=s)
    elif name == "tag":
        d.polygon([(int(size*0.24), int(size*0.36)), (int(size*0.6), int(size*0.36)),
                   (int(size*0.8), int(size*0.5)), (int(size*0.6), int(size*0.64)),
                   (int(size*0.24), int(size*0.64))], outline=color, width=s)
        d.ellipse([int(size*0.34), int(size*0.44), int(size*0.44), int(size*0.54)], outline=color, width=s)
    elif name == "image":
        d.rectangle([pad, int(size*0.24), size-pad, int(size*0.76)], outline=color, width=s)
        d.line([(int(size*0.3), int(size*0.68)), (int(size*0.46), int(size*0.5))], fill=color, width=s)
        d.line([(int(size*0.46), int(size*0.5)), (int(size*0.7), int(size*0.68))], fill=color, width=s)
        d.ellipse([int(size*0.62), int(size*0.32), int(size*0.72), int(size*0.42)], outline=color, width=s)
    elif name == "grid":
        cell = int(size*0.22)
        for y in (int(size*0.26), int(size*0.52)):
            for x in (int(size*0.26), int(size*0.52)):
                d.rectangle([x, y, x+cell, y+cell], outline=color, width=s)
    else:
        d.rectangle([pad, pad, size-pad, size-pad], outline=color, width=s)
    return img

def get_ctk_icon(name: str, size: int = 20, stroke: int = 2):
    if not PIL_OK:
        return None
    key = (name, size, stroke)
    if key in _ICON_CACHE:
        return _ICON_CACHE[key]
    svg_img = get_svg_ctk_image(name, size, stroke)
    if svg_img is not None:
        _ICON_CACHE[key] = svg_img
        return svg_img
    light = _draw_icon(name, size, "#2B2B2B", stroke)
    dark = _draw_icon(name, size, "#FFFFFF", stroke)
    img = ctk.CTkImage(light_image=light, dark_image=dark, size=(size, size))
    _ICON_CACHE[key] = img
    return img

def _parse_icon_text(text: str):
    if not isinstance(text, str):
        return None, text
    if not text.startswith(ICON_MARK):
        return None, text
    try:
        end = text.index("]")
        name = text[len(ICON_MARK):end].strip()
        label = text[end+1:].lstrip()
        return (name or None), label
    except Exception:
        return None, text

def _apply_icon_kwargs(kwargs: dict):
    if "text" not in kwargs:
        return
    icon_name, label = _parse_icon_text(kwargs.get("text"))
    if not icon_name:
        return
    kwargs["text"] = label
    if kwargs.get("image") is None:
        kwargs["image"] = get_ctk_icon(icon_name, 20, 2)
    if "compound" not in kwargs:
        kwargs["compound"] = "left"

if not getattr(ctk, "_icon_patched", False):
    _orig_btn_init = ctk.CTkButton.__init__
    _orig_btn_conf = ctk.CTkButton.configure
    _orig_lbl_init = ctk.CTkLabel.__init__
    _orig_lbl_conf = ctk.CTkLabel.configure
    _orig_chk_init = ctk.CTkCheckBox.__init__
    _orig_chk_conf = ctk.CTkCheckBox.configure

    def _btn_init(self, *args, **kwargs):
        _apply_icon_kwargs(kwargs)
        _orig_btn_init(self, *args, **kwargs)

    def _btn_conf(self, *args, **kwargs):
        _apply_icon_kwargs(kwargs)
        return _orig_btn_conf(self, *args, **kwargs)

    def _lbl_init(self, *args, **kwargs):
        _apply_icon_kwargs(kwargs)
        _orig_lbl_init(self, *args, **kwargs)

    def _lbl_conf(self, *args, **kwargs):
        _apply_icon_kwargs(kwargs)
        return _orig_lbl_conf(self, *args, **kwargs)

    ctk.CTkButton.__init__ = _btn_init
    ctk.CTkButton.configure = _btn_conf
    ctk.CTkLabel.__init__ = _lbl_init
    ctk.CTkLabel.configure = _lbl_conf
    ctk._icon_patched = True



def _to_hex(c) -> Optional[str]:
    """Safely convert a CTk color value to a plain hex string, or None."""
    if isinstance(c, (list, tuple)):
        c = c[0] if c else None
    if not isinstance(c, str): return None
    c = c.strip()
    if c.startswith("#") and len(c) in (4, 7): return c
    return None   # "transparent" etc.

def lerp_hex(c1: str, c2: str, t: float) -> str:
    t = max(0.0, min(1.0, t))
    r1,g1,b1 = int(c1[1:3],16), int(c1[3:5],16), int(c1[5:7],16)
    r2,g2,b2 = int(c2[1:3],16), int(c2[3:5],16), int(c2[5:7],16)
    return (f"#{int(r1+t*(r2-r1)):02x}"
            f"{int(g1+t*(g2-g1)):02x}"
            f"{int(b1+t*(b2-b1)):02x}")

def bind_glow(widget, lo=C_BORDER, hi=C_GLOW, steps=4, ms=22):
    _job=[None]; _step=[0]; _dir=[1]
    def _tick():
        if not widget.winfo_exists(): return
        _step[0] = max(0, min(steps, _step[0] + _dir[0]))
        try: widget.configure(border_color=lerp_hex(lo, hi, _step[0]/steps))
        except Exception: return
        if 0 < _step[0] < steps:
            _job[0] = widget.after(ms, _tick)
    def enter(_):
        _dir[0]=1
        if _job[0]:
            try: widget.after_cancel(_job[0])
            except Exception: pass
        _tick()
    def leave(_):
        _dir[0]=-1
        if _job[0]:
            try: widget.after_cancel(_job[0])
            except Exception: pass
        _tick()
    widget.bind("<Enter>", enter, add="+")
    widget.bind("<Leave>", leave, add="+")


def bind_card_hover(widget, lo=C_BORDER, hi=C_GLOW, steps=7, ms=18, strength=0.35):
    """Subtle border lift animation for cards (modern hover feel)."""
    _job=[None]; _step=[0]; _dir=[1]
    def _tick():
        if not widget.winfo_exists(): return
        _step[0] = max(0, min(steps, _step[0] + _dir[0]))
        t = (_step[0]/steps) * strength
        try: widget.configure(border_color=lerp_hex(lo, hi, t))
        except Exception: return
        if 0 < _step[0] < steps:
            _job[0] = widget.after(ms, _tick)
    def enter(_):
        _dir[0]=1
        if _job[0]:
            try: widget.after_cancel(_job[0])
            except Exception: pass
        _tick()
    def leave(_):
        _dir[0]=-1
        if _job[0]:
            try: widget.after_cancel(_job[0])
            except Exception: pass
        _tick()
    widget.bind("<Enter>", enter, add="+")
    widget.bind("<Leave>", leave, add="+")


def bind_click_anim(widget, normal_col: str = C_ACCENT,
                    pressed_col: str = None, steps: int = 5, ms: int = 14):
    """Smooth press-darken -> spring-back.  Skips transparent/unknown colours."""
    if getattr(widget, "_click_anim_bound", False):
        return
    if not _to_hex(normal_col):
        return  # can't animate transparent
    _job = [None]
    _state = {"pressed": None}
    def _cancel():
        if _job[0]:
            try: widget.after_cancel(_job[0])
            except Exception: pass
            _job[0] = None
    def _current_normal():
        return _to_hex(widget.cget("fg_color")) or _to_hex(normal_col)
    def _current_pressed(base):
        if pressed_col and _to_hex(pressed_col):
            return pressed_col
        if base:
            return lerp_hex(base, "#000000", 0.25)
        return None
    def on_press(_):
        _cancel()
        if not widget.winfo_exists(): return
        base = _current_normal()
        press = _current_pressed(base)
        if not press:
            return
        _state["pressed"] = press
        try: widget.configure(fg_color=press)
        except Exception: pass
    def on_release(_):
        _cancel()
        def _start():
            if not widget.winfo_exists(): return
            target = _to_hex(widget.cget("fg_color")) or _current_normal()
            press = _state.get("pressed")
            if not (press and target):
                return
            def tick(s):
                if not widget.winfo_exists(): return
                t    = (s+1)/steps; ease = 1-(1-t)**3
                c    = lerp_hex(press, target, ease)
                try: widget.configure(fg_color=c)
                except Exception: return
                if s < steps-1: _job[0] = widget.after(ms, lambda: tick(s+1))
            tick(0)
        widget.after(1, _start)
    widget.bind("<ButtonPress-1>",   on_press,   add="+")
    widget.bind("<ButtonRelease-1>", on_release, add="+")
    try:
        widget._click_anim_bound = True
    except Exception:
        pass

def bind_click_anim_neutral(widget, normal_col: str = C_CARD2,
                            steps: int = 4, ms: int = 14):
    if not _to_hex(normal_col): return
    bind_click_anim(widget, normal_col=normal_col,
                    pressed_col=lerp_hex(normal_col,"#000000",0.18),
                    steps=steps, ms=ms)

def animate_pill_switch(pills: dict, selected_key: str,
                        active_col: str = C_ACCENT,
                        inactive_col: str = C_CARD2,
                        active_txt: str = "#ffffff",
                        inactive_txt: str = C_TEXT,
                        steps: int = 6, ms: int = 16):
    for key, btn in pills.items():
        target  = active_col   if key == selected_key else inactive_col
        t_txt   = active_txt   if key == selected_key else inactive_txt
        try:
            raw = btn.cget("fg_color")
            current = _to_hex(raw) or (inactive_col if key != selected_key else active_col)
        except Exception:
            current = inactive_col
        def _animate(b=btn, c0=current, c1=target, tt=t_txt):
            for s in range(steps):
                def _frame(step=s, bb=b, cc0=c0, cc1=c1, ttt=tt):
                    if not bb.winfo_exists(): return
                    t    = (step+1)/steps; ease = 1-(1-t)**2
                    col  = lerp_hex(cc0, cc1, ease)
                    try:
                        bb.configure(fg_color=col)
                        if step == steps-1: bb.configure(text_color=ttt)
                    except Exception: pass
                b.after(s*ms, _frame)
        _animate()

def pulse_confirm(widget, flash_col=C_GREEN, normal_col=C_ACCENT,
                  cycles=2, half_ms=120):
    if not _to_hex(normal_col): return
    total = cycles*2
    def tick(n):
        if not widget.winfo_exists(): return
        col = flash_col if n%2==0 else normal_col
        try: widget.configure(fg_color=col)
        except Exception: return
        if n < total-1: widget.after(half_ms, lambda: tick(n+1))
        else:
            try: widget.configure(fg_color=normal_col)
            except Exception: pass
    tick(0)

def fade_label(label, from_c: str, to_c: str, steps=8, ms=22):
    def tick(s):
        if not label.winfo_exists(): return
        label.configure(text_color=lerp_hex(from_c, to_c, (s+1)/steps))
        if s < steps-1: label.after(ms, lambda: tick(s+1))
    tick(0)

def fade_window(win, from_a: float, to_a: float, steps=14, ms=16, callback=None):
    def tick(s):
        if not win.winfo_exists(): return
        t    = (s+1)/steps; ease = 1-(1-t)**3
        a    = from_a+(to_a-from_a)*ease
        try: win.attributes("-alpha", max(0.0, min(1.0, a)))
        except Exception: pass
        if s < steps-1: win.after(ms, lambda: tick(s+1))
        elif callback:   callback()
    tick(0)



_HMS: dict = {}
def sec_to_hms(s) -> str:
    s = max(0, int(s or 0))
    if s in _HMS: return _HMS[s]
    r = f"{s//3600:02d}:{(s%3600)//60:02d}:{s%60:02d}"
    if len(_HMS) < 4096: _HMS[s] = r
    return r

def _ema(old: float, new: float, alpha: float = 0.24) -> float:
    old = float(old or 0.0)
    new = float(new or 0.0)
    if old <= 0.0:
        return new
    return (old * (1.0 - alpha)) + (new * alpha)

def _url_basename(url: str, fallback: str = "file") -> str:
    try:
        from urllib.parse import urlsplit
        path = urlsplit(str(url or "")).path
        base = os.path.basename(path).strip()
        return base or fallback
    except Exception:
        return fallback

def _guess_intent_kind(url: str) -> str:
    low = str(url or "").lower()
    if any(k in low for k in (
        "youtube.com","youtu.be","vimeo.com","tiktok.com","dailymotion.com",
        "instagram.com","facebook.com","fb.watch","x.com","twitter.com","twitch.tv",
        "reddit.com","pinterest.com","snapchat.com","threads.net"
    )):
        return "video"
    if any(x in low for x in (".m3u8", ".mpd", ".ism")):
        return "stream"
    if re.search(r"\.(mp3|wav|flac|m4a|aac|ogg)(\?|$)", low):
        return "audio"
    if re.search(r"\.(pdf|zip|rar|7z|docx?|xlsx?|pptx?|epub|txt|csv|json|exe|msi|apk|dmg|iso|tar|gz|bz2|xz)(\?|$)", low):
        return "file"
    if re.search(r"\.(png|jpg|jpeg|webp|gif|svg)(\?|$)", low):
        return "image"
    return "mixed"

def _coerce_url_input(raw: str) -> str:
    t=str(raw or "").strip()
    if not t:
        return ""
    if t.startswith(("http://","https://")):
        return t
    if _RE_DOMAIN_URL.match(t):
        return "https://" + t
    return t

def _protocol_segmented(proto: str) -> bool:
    p = str(proto or "").lower()
    return any(x in p for x in ("m3u8", "dash", "mpd", "ism", "f4m"))

def _list_range_contains_hour(start_h: int, end_h: int, hour: int) -> bool:
    start_h = int(start_h) % 24
    end_h = int(end_h) % 24
    hour = int(hour) % 24
    if start_h == end_h:
        return True
    if start_h < end_h:
        return start_h <= hour < end_h
    return (hour >= start_h) or (hour < end_h)

def find_json(lines: list) -> Optional[dict]:
    for ln in lines:
        s = ln.strip()
        if s.startswith("{"):
            try: return json.loads(s)
            except Exception: continue
    return None

def extract_vid_id(url: str) -> str:
    m = _RE_VID_ID.search(url); return m.group(1) if m else ""

def normalise_url(url: str) -> str:
    vid = extract_vid_id(url)
    return f"https://www.youtube.com/watch?v={vid}" if vid and "/shorts/" in url else url

def extract_urls(raw: str) -> list:
    """Extract URLs from free-form text, preserving order."""
    out=[]; seen=set()
    txt=str(raw or "")
    for ln in txt.splitlines():
        line=str(ln or "").strip()
        if not line:
            continue
        found=False
        for m in _RE_HTTP_URL.finditer(line):
            u=_coerce_url_input(m.group(0).strip().rstrip("),.;]"))
            if not u or u in seen:
                continue
            seen.add(u); out.append(u); found=True
        if not found:
            cand=_coerce_url_input(line.rstrip("),.;]"))
            if cand and cand.startswith(("http://","https://")) and cand not in seen:
                seen.add(cand); out.append(cand)
    return out

def _heights_from_text(text: str) -> set:
    out=set()
    s=str(text or "")
    for m in re.finditer(r"(?<!\d)(\d{3,4})p(?!\d)", s, flags=re.I):
        try:
            v=int(m.group(1))
            if v>0: out.add(v)
        except Exception:
            pass
    for m in re.finditer(r"(\d{3,4})x(\d{3,4})", s, flags=re.I):
        try:
            v=int(m.group(2))
            if v>0: out.add(v)
        except Exception:
            pass
    return out

def parse_max_height(info: dict) -> Optional[int]:
    heights = set()
    for fkey in ("formats","requested_formats"):
        for f in info.get(fkey,[]):
            h = f.get("height")
            if isinstance(h,(int,float)) and h>0: heights.add(int(h))
            for k in ("resolution","format_note","format","quality"):
                heights.update(_heights_from_text(f.get(k,"")))
    h = info.get("height")
    if isinstance(h,(int,float)) and h>0: heights.add(int(h))
    for k in ("resolution","format_note","format"):
        heights.update(_heights_from_text(info.get(k,"")))
    for m in _RE_HEIGHT_S.finditer(info.get("format","") or ""):
        heights.add(int(m.group(1)))
    if not heights:
        return None
    max_h=max(heights)
    # Avoid false 360 lock when extractor only exposes restricted formats.
    return None if max_h<=360 else max_h

def _duration_from_info(info: dict) -> float:
    try:
        d=float(info.get("duration") or 0.0)
        if d > 0:
            return d
    except Exception:
        pass
    ds=str(info.get("duration_string") or "").strip()
    if ds:
        try:
            d=float(hms_to_sec(ds))
            if d > 0:
                return d
        except Exception:
            pass
    for fk in ("requested_formats","formats"):
        for f in (info.get(fk) or []):
            try:
                d=float(f.get("duration") or 0.0)
                if d > 0:
                    return d
            except Exception:
                pass
    return 0.0

def log_handled_exception(scope: str, exc: Exception):
    """Best-effort logging for non-fatal exceptions."""
    try:
        log_exception(APP_LOG, f"Handled:{scope}", exc)
    except Exception:
        pass



_YT_THUMB_URLS = [
    "https://i.ytimg.com/vi/{id}/hqdefault.jpg",
    "https://i.ytimg.com/vi/{id}/mqdefault.jpg",
    "https://i.ytimg.com/vi/{id}/maxresdefault.jpg",
    "https://i.ytimg.com/vi/{id}/sddefault.jpg",
    "https://i.ytimg.com/vi/{id}/0.jpg",
]
_THUMB_HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                   "AppleWebKit/537.36 (KHTML, like Gecko) "
                   "Chrome/124.0.0.0 Safari/537.36"),
    "Accept": "image/webp,image/apng,image/*,*/*;q=0.8",
    "Referer": "https://www.youtube.com/",
}
_THUMB_CACHE_LOCK = threading.Lock()
_THUMB_CACHE_MAX = 128
_THUMB_CACHE: "OrderedDict[str, bytes]" = OrderedDict()

def fetch_thumbnail_bytes(vid_id: str, extra_urls: list = None, fast: bool = False) -> Optional[bytes]:
    if not PIL_OK: return None
    cache_key = f"id:{vid_id}" if vid_id else ""
    if cache_key:
        with _THUMB_CACHE_LOCK:
            hit = _THUMB_CACHE.get(cache_key)
            if hit:
                _THUMB_CACHE.move_to_end(cache_key)
                return hit
    urls = []
    if extra_urls:
        for u in extra_urls:
            if u and u not in urls:
                urls.append(u)
    if vid_id:
        base = [u.replace("{id}", vid_id) for u in _YT_THUMB_URLS]
        if fast:
            base = base[:2]
        for u in base:
            if u and u not in urls:
                urls.append(u)
    timeout = 1.8 if fast else 8
    for url in urls:
        try:
            req = urllib.request.Request(url, headers=_THUMB_HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
            if len(data) > 1500:
                if cache_key:
                    with _THUMB_CACHE_LOCK:
                        _THUMB_CACHE[cache_key] = data
                        _THUMB_CACHE.move_to_end(cache_key)
                        while len(_THUMB_CACHE) > _THUMB_CACHE_MAX:
                            _THUMB_CACHE.popitem(last=False)
                return data
        except Exception: continue
    return None

def bytes_to_pil(data: bytes) -> Optional["Image.Image"]:
    if not PIL_OK or not data: return None
    try:
        img = Image.open(BytesIO(data)); img.load(); return img
    except Exception: return None



def open_folder(path: str, fallback: str = ""):
    def _launch(folder: str):
        if not folder: return
        try:
            if   sys.platform=="win32":  os.startfile(folder)
            elif sys.platform=="darwin": subprocess.Popen(["open",     folder])
            else:                        subprocess.Popen(["xdg-open", folder])
        except Exception: pass

    if path and os.path.isfile(path):
        _launch(os.path.dirname(os.path.abspath(path))); return
    if path and os.path.isdir(path):
        _launch(path); return
    if path:
        parent = os.path.dirname(os.path.abspath(path))
        if os.path.isdir(parent):
            _launch(parent); return
    if fallback and os.path.isdir(fallback):
        _launch(fallback); return
    _launch(os.path.expanduser("~/Downloads"))

def open_file(path: str):
    if not path or not os.path.isfile(path): return
    try:
        if   sys.platform=="win32":  os.startfile(path)
        elif sys.platform=="darwin": subprocess.Popen(["open",     path])
        else:                        subprocess.Popen(["xdg-open", path])
    except Exception: pass

def play_notify():
    try:
        if sys.platform=="win32":
            import winsound; winsound.MessageBeep(winsound.MB_ICONASTERISK)
        elif sys.platform=="darwin":
            subprocess.Popen(["afplay","/System/Library/Sounds/Glass.aiff"])
        else:
            subprocess.Popen(["paplay",
                "/usr/share/sounds/freedesktop/stereo/complete.oga"],
                stderr=subprocess.DEVNULL)
    except Exception: pass

def _ensure_dir(path: str) -> bool:
    """Create directory if it doesn't exist. Returns True on success."""
    try:
        os.makedirs(path, exist_ok=True)
        return os.path.isdir(path) and os.access(path, os.W_OK)
    except Exception:
        return False


def _pip_install(pkg: str, log_cb=None) -> bool:
    cmd = [sys.executable, "-m", "pip", "install", pkg, "--quiet", "--upgrade"]
    flags = subprocess.CREATE_NO_WINDOW if sys.platform=="win32" else 0
    try:
        with subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=flags,
        ) as proc:
            for line in proc.stdout:
                if log_cb:
                    log_cb(line.rstrip())
            proc.wait()
            return proc.returncode == 0
    except Exception as e:
        if log_cb: log_cb(f"pip error: {e}")
        return False

def _download_ffmpeg_windows(dest_dir: str, log_cb=None) -> bool:
    import zipfile
    url = ("https://github.com/BtbN/FFmpeg-Builds/releases/download/"
           "latest/ffmpeg-master-latest-win64-gpl.zip")
    zip_path = os.path.join(dest_dir, "_ffmpeg_dl.zip")
    if log_cb: log_cb("Downloading ffmpeg...")
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=120) as resp:
            total = int(resp.getheader("Content-Length",0) or 0)
            done  = 0
            with open(zip_path, "wb") as f:
                while True:
                    chunk = resp.read(65536)
                    if not chunk: break
                    f.write(chunk); done += len(chunk)
                    if log_cb and total:
                        log_cb(f"  {done//1048576} / {total//1048576} MB")
        if log_cb: log_cb("Extracting...")
        with zipfile.ZipFile(zip_path) as zf:
            for member in zf.namelist():
                base = os.path.basename(member)
                if base in ("ffmpeg.exe","ffprobe.exe"):
                    with zf.open(member) as src, \
                         open(os.path.join(dest_dir,base),"wb") as dst:
                        dst.write(src.read())
        os.remove(zip_path)
        if log_cb: log_cb("[OK] ffmpeg installed")
        return True
    except Exception as e:
        if log_cb: log_cb(f"[X] ffmpeg failed: {e}")
        try: os.remove(zip_path)
        except Exception: pass
        return False

def check_and_install_deps(root_after) -> None:
    global YTDLP, FFMPEG
    splash = tk.Toplevel()
    splash.title("Checking dependencies...")
    splash.geometry("500x270")
    splash.resizable(False,False)
    splash.configure(bg=C_CARD)
    splash.attributes("-topmost",True)
    try: splash.attributes("-alpha",0.0); fade_window(splash,0.0,1.0,steps=8,ms=14)
    except Exception: pass

    tk.Label(splash,text="Rocks D. Downloader",
             font=("Georgia",18,"bold"),bg=C_CARD,fg=C_ACCENT2).pack(pady=(22,4))
    tk.Label(splash,text="Checking / installing required tools...",
             font=("Segoe UI",11),bg=C_CARD,fg=C_MUTED).pack()
    log_var = tk.StringVar(value="")
    tk.Label(splash,textvariable=log_var,font=("Consolas",10),
             bg=C_CARD,fg=C_TEXT,wraplength=460,justify="left"
             ).pack(padx=20,pady=(10,0),fill="x")
    bar_canvas = tk.Canvas(splash,height=8,bg=C_TRACK_BG,
                           highlightthickness=0,width=460)
    bar_canvas.pack(padx=20,pady=(10,0))
    bar_fill = bar_canvas.create_rectangle(0,0,0,8,fill=C_ACCENT,outline="")

    _pending = [None,None]
    def _flush():
        if _pending[0] is not None: log_var.set(_pending[0][:74])
        if _pending[1] is not None:
            w = bar_canvas.winfo_width() or 460
            bar_canvas.coords(bar_fill,0,0,int(w*_pending[1]),8)
    def log(msg):   _pending[0]=msg;  splash.after(0,_flush)
    def set_bar(p): _pending[1]=p;    splash.after(0,_flush)

    def worker():
        ytdlp_ok = _ytdlp_ok()
        if not ytdlp_ok:
            log("Installing yt-dlp via pip...")
            ok = _pip_install("yt-dlp",log_cb=log)
            log("[OK] yt-dlp installed" if ok else "[X] yt-dlp install failed")
        else: log("[OK] yt-dlp found")
        set_bar(0.45)
        global YTDLP; YTDLP = _find_bin("yt-dlp")

        ffmpeg_ok = _ffmpeg_ok()
        if not ffmpeg_ok:
            here = APP_DIR
            if sys.platform=="win32":
                log("ffmpeg not found - auto-downloading...")
                ok = _download_ffmpeg_windows(here,log_cb=log)
                if ok:
                    global FFMPEG; FFMPEG = _find_bin("ffmpeg")
                    log("[OK] ffmpeg ready")
                else:
                    splash.after(0,lambda: messagebox.showwarning(
                        "ffmpeg missing",
                        "Could not auto-download ffmpeg.\n\n"
                        "Install manually: https://ffmpeg.org/download.html\n"
                        "Place ffmpeg.exe next to this script.",parent=splash))
            else:
                guide = "Linux:  sudo apt install ffmpeg\nmacOS:  brew install ffmpeg"
                splash.after(0,lambda: messagebox.showinfo("Install ffmpeg",guide,parent=splash))
        else: log("[OK] ffmpeg found")
        set_bar(0.90)

        global PIL_OK, Image, ImageTk, _LANCZOS
        if not PIL_OK:
            log("Installing Pillow...")
            ok = _pip_install("Pillow",log_cb=log)
            if ok:
                try:
                    from PIL import Image as _Im, ImageTk as _ITk
                    Image=_Im; ImageTk=_ITk
                    _LANCZOS=getattr(_Im,"Resampling",_Im).LANCZOS
                    PIL_OK=True; log("[OK] Pillow installed")
                except Exception: log("[X] Pillow import failed")
        else: log("[OK] Pillow found")
        set_bar(1.0)
        splash.after(600,_finish)

    def _finish():
        fade_window(splash,1.0,0.0,steps=8,ms=14,
                    callback=lambda: (splash.destroy(), root_after()))

    threading.Thread(target=worker,daemon=True).start()
    splash.mainloop()


def repair_installation(cfg: Optional[dict] = None, log_cb=None) -> dict:
    global YTDLP, FFMPEG, ARIA2C, ARIA2C_OK
    lines = []
    changed = False

    def log(msg: str):
        txt = str(msg or "").strip()
        if not txt:
            return
        lines.append(txt)
        _append_download_log("repair", txt)
        if log_cb:
            try:
                log_cb(txt)
            except Exception:
                pass

    cfg_in = dict(cfg or load_settings() or {})
    cfg_s = _sanitise_cfg(cfg_in)
    try:
        save_settings(cfg_s)
    except Exception:
        pass

    log("Repair started")
    log(f"App directory: {APP_DIR}")

    # Ensure required folders/files exist.
    for pth, default in (
        (SETTINGS_PATH, cfg_s),
        (HISTORY_PATH, []),
        (QUEUE_PATH, []),
        (RESUME_PATH, {}),
        (ERROR_CENTER_PATH, []),
        (SPEED_PROFILE_PATH, {"hours": {}, "sample_count": 0}),
    ):
        if os.path.isfile(pth):
            log(f"Checking {os.path.basename(pth)}... OK")
            continue
        ok = _write_json_file(pth, default)
        changed = changed or ok
        log(f"Checking {os.path.basename(pth)}... {'Restored' if ok else 'Failed'}")

    if _ytdlp_ok():
        log("Checking yt-dlp... OK")
    else:
        log("Checking yt-dlp... Missing")
        ok = _pip_install("yt-dlp", log_cb=log)
        changed = changed or ok
        log("yt-dlp install: " + ("OK" if ok else "Failed"))
    YTDLP = _find_bin("yt-dlp")

    if _ffmpeg_ok():
        log("Checking ffmpeg... OK")
    else:
        log("Checking ffmpeg... Missing")
        ok = False
        if sys.platform == "win32":
            ok = _download_ffmpeg_windows(APP_DIR, log_cb=log)
        else:
            log("Auto-install ffmpeg is Windows-only. Install ffmpeg from your package manager.")
        changed = changed or ok
        log("ffmpeg repair: " + ("OK" if ok else "Failed"))
    FFMPEG = _find_bin("ffmpeg")

    ARIA2C = _find_bin("aria2c")
    ARIA2C_OK = bool(shutil.which("aria2c") or os.path.isfile(ARIA2C))
    if ARIA2C_OK:
        log("Checking aria2c... OK")
    else:
        log("Checking aria2c... Missing (optional)")
        if str(cfg_s.get("dl_engine", "standard")) == "aria2c":
            cfg_s["dl_engine"] = "standard"
            save_settings(cfg_s)
            changed = True
            log("Switched engine to Standard because aria2c is missing.")

    for key in ("save_dir", "temp_dir"):
        d = str(cfg_s.get(key, "")).strip()
        if not d:
            continue
        ok = _ensure_dir(d)
        log(f"Checking {key}... {'OK' if ok else 'Failed'}")

    ok = _ytdlp_ok() and _ffmpeg_ok()
    log("Repair complete" if ok else "Repair completed with warnings")
    return {"ok": bool(ok), "changed": bool(changed), "lines": lines, "cfg": cfg_s}


__all__ = [name for name in globals() if not name.startswith("__")]



# TOOLTIP

