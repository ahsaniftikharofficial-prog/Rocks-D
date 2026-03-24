# -*- coding: utf-8 -*-
from __future__ import annotations

from dataclasses import dataclass, field
import time
import subprocess
import threading
from typing import Optional

@dataclass
class Job:
    key:   str
    url:   str
    task:  str
    ftype: str
    fmt:   str
    clip:  bool
    start: float
    end:   float
    title: str
    save:  str
    cfg:   dict
    vid_id: str = ""
    proc:       Optional[subprocess.Popen] = field(default=None, repr=False)
    paused:     bool  = False    # True = intentionally paused; worker will wait
    done:       bool  = False    # True = finished (ok or error) - do not run again
    stopped:    bool  = False    # True = user pressed Stop
    error:      str   = ""
    error_code: str   = ""
    status:     str   = "queued"
    out_path:   str   = ""
    resume_after_pause: bool = False
    pause_mode: str = ""  # "suspend" (true pause) or "restart" (kill/restart)
    retry_count: int = 0
    last_activity: float = field(default_factory=time.time, repr=False)
    last_pct:    float = 0.0
    speed:      str   = ""
    eta:        str   = ""
    speed_bps_ema: float = 0.0
    eta_sec_ema: float = 0.0
    throughput_samples: int = 0
    estimated_size: int = 0
    intent_kind: str = ""
    force_redownload: bool = False
    force_redownload_prepared: bool = False
    resume_id: str = ""
    range_checked: bool = False
    range_supported: bool = True
    merge_lock_path: str = ""
    _lock:      threading.Lock = field(default_factory=threading.Lock, repr=False)



# DOWNLOAD ROW


