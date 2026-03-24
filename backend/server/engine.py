# -*- coding: utf-8 -*-
"""
DownloadEngine — pure Python download logic, zero UI dependency.

This is the extracted heart of the original app.py App class.
All self._ui(...) calls are replaced with a progress_cb(dict) callback
that the FastAPI layer broadcasts over WebSocket.
All other logic (yt-dlp commands, ffmpeg, retries, pause/resume) is
kept exactly as it was in the original code.
"""
from __future__ import annotations

import os
import re
import sys
import time
import threading
import shutil
from typing import Callable, Optional, Dict, Any

from core.job_manager import Job
from core.process_monitor import run_sub, _pause_proc_tree, _resume_proc_tree, _pause_stop, _kill
from utils.helpers import (
    YTDLP, FFMPEG, ARIA2C_OK,
    _RE_SAFE, _RE_DEST, _RE_MERGE_DEST, _RE_ALREADY, _RE_SPEED_LMT,
    _ensure_dir, _ffmpeg_ok, _ema, _job_resume_id,
    load_settings, save_resume_map, load_resume_map,
    _append_download_log,
)
from utils.parsing import (
    _RE_DL_FULL, _RE_DL_PCT, _RE_FF_TIME, _RE_FF_SPD,
    _parse_ytdlp_error, _parse_speed_bps, _fmt_speed,
    _parse_eta_sec, _sec_to_eta, _map_pass, hms_to_sec,
)

# Progress callback type: receives a dict and returns None
ProgressCb = Callable[[Dict[str, Any]], None]


def _quality_to_height(quality: str) -> Optional[int]:
    """Convert a quality label like '1080p' to an integer height."""
    if not quality:
        return None
    m = re.search(r"(\d{3,4})p", str(quality))
    if m:
        return int(m.group(1))
    return None


def build_fmt(quality: Optional[str] = None) -> str:
    """Build a yt-dlp format selector string from a quality label."""
    h = _quality_to_height(quality or "1080p")
    if h:
        return (
            f"bestvideo*[height<={h}][vcodec!=none]+bestaudio/"
            f"best*[height<={h}][vcodec!=none]/bestvideo*+bestaudio/best"
        )
    return "bestvideo*+bestaudio/bestvideo+bestaudio/best"


class DownloadEngine:
    """
    Stateless download engine.  One instance is shared across all jobs.
    All UI interaction is replaced by calling progress_cb(payload_dict).
    """

    def __init__(self, cfg: dict):
        self._cfg = cfg
        self._resume_map: Dict[str, Any] = load_resume_map()
        self._resume_lock = threading.Lock()

    # ── Public API ────────────────────────────────────────────────────────────

    def start(self, job: Job, progress_cb: ProgressCb) -> bool:
        """
        Execute a job synchronously (call from a background thread).
        Streams progress via progress_cb({type, pct, status, speed, eta, ...}).
        Returns True on success, False on failure.
        """
        return self._execute_job(job, progress_cb)

    def pause(self, job: Job) -> None:
        with job._lock:
            job.paused = True
            job.status = "paused"
            job.resume_after_pause = False
        if job.proc and job.proc.poll() is None:
            _pause_proc_tree(job.proc)

    def resume(self, job: Job) -> None:
        with job._lock:
            job.paused = True
            job.resume_after_pause = True
            job.pause_mode = "restart"
            job.status = "queued"
        if job.proc and job.proc.poll() is None:
            _resume_proc_tree(job.proc)
            _pause_stop(job.proc)

    def stop(self, job: Job) -> None:
        with job._lock:
            job.stopped = True
            job.status = "stopped"
        if job.proc and job.proc.poll() is None:
            _kill(job.proc)

    # ── Internal: Job execution loop ─────────────────────────────────────────

    def _execute_job(self, job: Job, cb: ProgressCb) -> bool:
        retry_max = max(0, int(self._cfg.get("retry_count", 2)))
        if not job.resume_id:
            job.resume_id = _job_resume_id(job)

        while True:
            if job.stopped:
                self._persist(job, "stopped")
                return False

            if job.paused:
                if job.resume_after_pause:
                    p = job.proc
                    if (not p) or (p.poll() is not None):
                        with job._lock:
                            job.paused = False
                            job.resume_after_pause = False
                            job.pause_mode = ""
                            job.status = "queued"
                        cb({"type": "progress", "key": job.key,
                            "pct": job.last_pct, "status": "Resuming..."})
                        self._persist(job, "resume after pause")
                        continue
                time.sleep(0.12)
                continue

            if not self._has_disk(job.save):
                job.error_code = "DISK_SPACE"
                job.error = "Low disk space (<150 MB free)"
                job.done = True
                job.status = "failed"
                cb({"type": "error", "key": job.key, "error": job.error,
                    "error_code": job.error_code})
                self._persist(job, "failed: low disk")
                return False

            job.status = "running"
            job.pause_mode = ""
            job.last_activity = time.time()
            _append_download_log(
                "download",
                f"Start: task={job.task} title={job.title[:80]} "
                f"quality={job.cfg.get('_quality_requested','')}",
            )
            status = "Resuming..." if (job.out_path or job.last_pct > 0) else "Starting..."
            cb({"type": "progress", "key": job.key,
                "pct": job.last_pct, "status": status})
            self._persist(job, "running")

            try:
                self._run_task(job, cb)

            except Exception as exc:
                if job.paused:
                    time.sleep(0.12)
                    continue
                if job.stopped:
                    return False

                err = str(exc)[:240]
                job.error = err
                if not job.error_code:
                    job.error_code = self._classify(err)
                code = str(job.error_code or "")
                non_retryable = {
                    "GEO_BLOCK", "LOGIN_REQUIRED", "BOT_CHALLENGE",
                    "UNSUPPORTED", "PERMISSION", "DISK_IO"
                }

                if code in ("HTTP_403", "RATE_LIMIT"):
                    if job.cfg.get("dl_engine") == "aria2c":
                        job.cfg["dl_engine"] = "standard"
                    if job.retry_count < retry_max:
                        wait = min(120, 12 + job.retry_count * 20)
                        job.retry_count += 1
                        job.status = "queued"
                        cb({"type": "progress", "key": job.key,
                            "pct": job.last_pct,
                            "status": f"Rate-limited, retrying in {wait}s..."})
                        self._persist(job, f"retry in {wait}s ({code})")
                        time.sleep(wait)
                        continue

                if code in ("DNS_RESOLVE", "SSL_TLS", "JSON_PARSE"):
                    if job.retry_count < retry_max:
                        wait = min(45, 6 + job.retry_count * 9)
                        job.retry_count += 1
                        job.status = "queued"
                        cb({"type": "progress", "key": job.key,
                            "pct": job.last_pct,
                            "status": f"Transient error, retrying in {wait}s..."})
                        self._persist(job, f"retry in {wait}s ({code})")
                        time.sleep(wait)
                        continue

                if code in non_retryable:
                    job.retry_count = retry_max

                if job.retry_count < retry_max and code not in non_retryable:
                    wait = min(30, 4 + job.retry_count * 6)
                    job.retry_count += 1
                    job.status = "queued"
                    cb({"type": "progress", "key": job.key,
                        "pct": job.last_pct,
                        "status": f"Error, retrying in {wait}s..."})
                    self._persist(job, f"retry in {wait}s")
                    time.sleep(wait)
                    continue

                # All retries exhausted
                job.done = True
                job.status = "failed"
                cb({"type": "error", "key": job.key,
                    "error": err, "error_code": code})
                self._persist(job, f"failed: {code}")
                return False

            else:
                if job.paused:
                    time.sleep(0.12)
                    continue
                if job.stopped:
                    return False

                # Success
                job.done = True
                job.status = "done"
                cb({"type": "done", "key": job.key,
                    "out_path": job.out_path, "title": job.title})
                self._persist(job, "done")
                return True

    # ── Task dispatch ─────────────────────────────────────────────────────────

    def _run_task(self, job: Job, cb: ProgressCb) -> None:
        if   job.task == "video": self._do_video(job, cb)
        elif job.task == "audio": self._do_audio(job, cb)
        elif job.task == "thumb": self._do_thumb(job, cb)
        elif job.task == "subs":  self._do_subs(job, cb)
        elif job.task == "file":  self._do_file(job, cb)

    # ── Progress helpers ──────────────────────────────────────────────────────

    def _make_updater(self, job: Job, cb: ProgressCb, clip_dur: float = 0.0):
        """
        Returns an on_line(str) callback that parses yt-dlp / ffmpeg
        output and fires cb(progress_dict).
        Mirrors the original _updater() logic exactly.
        """
        last_push = [0.0]
        dest_count = [0]
        hw = float(job.last_pct or 0.0)
        high_water = [max(0.0, min(0.99, hw))]

        def push(p, status, pct_txt, speed="", eta=""):
            p = max(p, high_water[0])
            high_water[0] = p
            now = time.time()
            job.last_activity = now
            job.last_pct = max(job.last_pct, p)

            if speed:
                bps = _parse_speed_bps(speed)
                if bps > 0:
                    job.speed_bps_ema = _ema(job.speed_bps_ema, bps, alpha=0.22)
            eta_s = _parse_eta_sec(eta) if eta else 0.0
            if eta_s > 0:
                job.eta_sec_ema = _ema(job.eta_sec_ema, eta_s, alpha=0.20)
            elif job.speed_bps_ema > 0 and 0 < p < 1 and job.estimated_size > 0:
                rem = max(0.0, job.estimated_size * (1.0 - p))
                eta_calc = rem / max(1.0, job.speed_bps_ema)
                job.eta_sec_ema = _ema(job.eta_sec_ema, eta_calc, alpha=0.20)

            sp_txt  = _fmt_speed(job.speed_bps_ema) if job.speed_bps_ema > 0 else (speed or "")
            eta_txt = _sec_to_eta(job.eta_sec_ema) if job.eta_sec_ema > 0 else (eta or "")
            if sp_txt:  job.speed = sp_txt
            if eta_txt: job.eta   = eta_txt

            if now - last_push[0] < 0.20:
                return
            last_push[0] = now
            cb({
                "type":    "progress",
                "key":     job.key,
                "pct":     round(p, 4),
                "status":  status,
                "pct_txt": pct_txt,
                "speed":   sp_txt,
                "eta":     eta_txt,
            })

        def on_line(line: str):
            if _RE_DEST.search(line):
                dest_count[0] += 1

            mf = _RE_FF_TIME.search(line)
            if mf and clip_dur > 1:
                done = hms_to_sec(mf.group(1))
                pct  = min(done / clip_dur, 0.99)
                sm   = _RE_FF_SPD.search(line)
                push(pct,
                     f"Clipping at {sm.group(1) + 'x' if sm else 'variable speed'}",
                     f"{int(pct * 100)}%")
                return

            m = _RE_DL_FULL.search(line)
            if m:
                raw     = float(m.group(1)) / 100
                overall = _map_pass(raw, dest_count[0])
                spd     = m.group(3).strip()
                eta     = m.group(4)
                push(overall,
                     f"{m.group(2).strip()} | {spd} | ETA {eta}",
                     f"{int(overall * 100)}%",
                     speed=spd, eta=eta)
                return

            m2 = _RE_DL_PCT.search(line)
            if m2:
                raw     = float(m2.group(1)) / 100
                overall = _map_pass(raw, dest_count[0])
                push(overall, "", f"{int(overall * 100)}%")
                return

            if "Merging" in line:
                push(0.95, "Merging streams...", "95%")
            elif "ExtractAudio" in line or "Converting" in line:
                push(0.96, "Converting audio...", "96%")

        return on_line

    def _make_path_cb(self, job: Job):
        """Tracks output path from yt-dlp destination lines."""
        _final = [None]

        def on(line: str):
            mm = _RE_MERGE_DEST.search(line)
            if mm:
                p = mm.group(1).strip()
                if p:
                    _final[0] = p
                    job.out_path = p
                return
            md = _RE_DEST.search(line)
            if md:
                p = md.group(1).strip()
                if p and not p.endswith((".part", ".ytdl", ".vtt")):
                    low = os.path.basename(p).lower()
                    is_stream = bool(re.search(r"\.f\d{3,4}\.", low))
                    merged_expected = (job.task == "video" and "+" in str(job.fmt or ""))
                    if _final[0] is None and not (merged_expected and is_stream):
                        job.out_path = p
                return
            m2 = _RE_ALREADY.search(line)
            if m2:
                p = m2.group(1).strip()
                if p:
                    job.out_path = p

        return on

    # ── yt-dlp argument builders ──────────────────────────────────────────────

    def _base(self, job: Job) -> list:
        retry_cap = max(1, int(job.cfg.get("retry_count",
                                           self._cfg.get("retry_count", 2))) + 3)
        a = [
            "--retries", str(retry_cap),
            "--fragment-retries", str(retry_cap),
            "--socket-timeout", "30",
            "--newline", "--no-mtime",
            "--continue", "--part", "--keep-fragments",
        ]
        if sys.platform == "win32":
            a += ["--windows-filenames"]

        feb = job.cfg.get("file_exists_behavior",
                          self._cfg.get("file_exists_behavior", "rename"))
        if feb == "skip":
            a += ["--no-overwrites"]
        elif feb == "overwrite":
            a += ["--force-overwrites"]
        if getattr(job, "force_redownload", False):
            a += ["--force-overwrites"]

        sp = job.cfg.get("speed_limit", "").strip()
        if sp and _RE_SPEED_LMT.match(sp):
            a += ["--rate-limit", sp]

        cf = max(1, min(16, int(job.cfg.get("concurrent_frags", 4))))
        if job.cfg.get("low_cpu_mode", self._cfg.get("low_cpu_mode", False)):
            cf = 1
        if cf > 1:
            a += ["--concurrent-fragments", str(cf)]

        td = str(job.cfg.get("temp_dir", "")).strip()
        if td and _ensure_dir(td):
            a += ["--paths", f"temp:{td}"]

        # Engine args (aria2c turbo mode)
        if (job.cfg.get("dl_engine") == "aria2c" and ARIA2C_OK
                and job.task == "video"):
            a += [
                "--downloader", "aria2c",
                "--downloader-args",
                "aria2c:-x 16 -s 16 -k 1M --continue=true --allow-overwrite=true",
            ]
        return a

    def _meta_args(self, job: Job) -> list:
        if not _ffmpeg_ok():
            return []
        out = []
        if bool(job.cfg.get("embed_metadata", False)):
            out.append("--embed-metadata")
        if bool(job.cfg.get("embed_chapters",
                             job.cfg.get("embed_metadata", False))):
            out.append("--embed-chapters")
        return out

    def _tpl(self, job: Job, sfx: str = "") -> str:
        t = job.cfg.get("filename_template", "%(title)s") + sfx
        return os.path.join(job.save, t + ".%(ext)s")

    # ── Task implementations ──────────────────────────────────────────────────

    def _do_video(self, job: Job, cb: ProgressCb) -> None:
        cd  = job.end - job.start if job.clip else 0.0
        ol  = self._make_updater(job, cb, cd)
        pt  = self._make_path_cb(job)

        def line_cb(l):
            ol(l)
            pt(l)

        cont         = job.cfg.get("container", "mp4")
        base         = self._base(job)
        meta         = self._meta_args(job)
        primary_fmt  = str(job.fmt or build_fmt(job.cfg.get("_quality_requested")))
        fallback_fmt = str(job.cfg.get("_fmt_fallback", "")
                          or build_fmt(job.cfg.get("_quality_resolved")))

        def _video_args(fmt_value: str) -> tuple:
            if job.clip:
                safe = _RE_SAFE.sub("_", job.title)[:60]
                ss   = f"{int(job.start // 60):02d}m{int(job.start % 60):02d}s"
                es   = f"{int(job.end   // 60):02d}m{int(job.end   % 60):02d}s"
                out  = os.path.join(job.save, f"{safe}_clip_{ss}-{es}.{cont}")
                if not job.out_path:
                    job.out_path = out

                local_stream = (job.cfg.get("encode_mode", "stream") == "stream")
                cs = float(job.start or 0.0)
                ce = float(job.end   or 0.0)
                yt_out       = out
                lead = 0.0
                tmp  = ""
                fin  = ""

                if local_stream and cs > 0.0:
                    lead = min(cs, min(2.0, max(0.6, min(1.2, cs))))
                    cs   = max(0.0, cs - lead)
                    tmp  = os.path.join(job.save, f"{safe}_clipraw_{ss}-{es}.{cont}")
                    fin  = out
                    yt_out = tmp

                pp = (["--postprocessor-args",
                        "ffmpeg:-c copy -copyinkf -fflags +genpts "
                        "-avoid_negative_ts make_zero -movflags +faststart"]
                      if local_stream else
                      ["--force-keyframes-at-cuts",
                       "--postprocessor-args",
                       "ffmpeg:-preset ultrafast -crf 18 -movflags +faststart"])

                return ([YTDLP, "-f", fmt_value, "-o", yt_out,
                         "--merge-output-format", cont,
                         "--download-sections", f"*{cs:.3f}-{ce:.3f}"]
                        + pp + meta + base + [job.url],
                        local_stream, lead, tmp, fin)

            return ([YTDLP, "-f", fmt_value, "-o", self._tpl(job),
                     "--merge-output-format", cont]
                    + meta + base + [job.url],
                    False, 0.0, "", "")

        args, stream_mode, stream_lead, stream_tmp, stream_fin = _video_args(primary_fmt)
        rc, se = run_sub(args, on_stdout=line_cb, on_stderr=line_cb, job_ref=job)
        err_txt = _parse_ytdlp_error(se)

        if (rc != 0 and not job.done and not job.paused and not job.stopped
                and fallback_fmt and fallback_fmt != primary_fmt
                and "requested format" in err_txt.lower()):
            cb({"type": "progress", "key": job.key, "pct": job.last_pct,
                "status": "Format retry with safe fallback..."})
            job.fmt = fallback_fmt
            args, stream_mode, stream_lead, stream_tmp, stream_fin = _video_args(fallback_fmt)
            rc, se = run_sub(args, on_stdout=line_cb, on_stderr=line_cb, job_ref=job)

        if rc != 0 and not job.done and not job.paused and not job.stopped:
            raise RuntimeError(_parse_ytdlp_error(se) or f"yt-dlp exit {rc}")

        if (job.clip and stream_mode and stream_lead > 0.0
                and stream_tmp and stream_fin
                and os.path.isfile(stream_tmp)):
            clip_len = max(0.2, float(job.end or 0.0) - float(job.start or 0.0))
            remux = [
                FFMPEG or "ffmpeg",
                "-y", "-hide_banner", "-loglevel", "error",
                "-i", stream_tmp,
                "-ss", f"{stream_lead:.3f}",
                "-to", f"{stream_lead + clip_len:.3f}",
                "-c", "copy", "-copyinkf",
                "-fflags", "+genpts",
                "-avoid_negative_ts", "make_zero",
                "-movflags", "+faststart",
                stream_fin,
            ]
            rc2, se2 = run_sub(remux, on_stdout=line_cb, on_stderr=line_cb, job_ref=job)
            if rc2 != 0 and not job.done and not job.paused and not job.stopped:
                raise RuntimeError(_parse_ytdlp_error(se2) or f"ffmpeg remux exit {rc2}")
            job.out_path = stream_fin
            try:
                if os.path.isfile(stream_tmp):
                    os.remove(stream_tmp)
            except Exception:
                pass

    def _do_audio(self, job: Job, cb: ProgressCb) -> None:
        ol = self._make_updater(job, cb)
        pt = self._make_path_cb(job)

        def line_cb(l):
            ol(l)
            pt(l)

        base = self._base(job)
        if job.clip:
            safe = _RE_SAFE.sub("_", job.title)[:60]
            ss   = f"{int(job.start // 60):02d}m{int(job.start % 60):02d}s"
            es   = f"{int(job.end   // 60):02d}m{int(job.end   % 60):02d}s"
            out  = os.path.join(job.save, f"{safe}_audio_{ss}-{es}.mp3")
            if not job.out_path:
                job.out_path = out
            args = ([YTDLP, "-f", "bestaudio/best", "-o", out,
                     "-x", "--audio-format", "mp3", "--audio-quality", "0",
                     "--download-sections", f"*{job.start:.3f}-{job.end:.3f}",
                     "--force-keyframes-at-cuts",
                     "--postprocessor-args", "ffmpeg:-preset ultrafast"]
                    + base + [job.url])
        else:
            args = ([YTDLP, "-f", "bestaudio/best",
                     "-x", "--audio-format", "mp3", "--audio-quality", "0",
                     "-o", self._tpl(job, "_audio")]
                    + base + [job.url])

        rc, se = run_sub(args, on_stdout=line_cb, on_stderr=line_cb, job_ref=job)
        if rc != 0 and not job.done and not job.paused and not job.stopped:
            raise RuntimeError(_parse_ytdlp_error(se) or f"yt-dlp exit {rc}")

    def _do_thumb(self, job: Job, cb: ProgressCb) -> None:
        cb({"type": "progress", "key": job.key,
            "pct": 0.3, "status": "Fetching thumbnail..."})
        pt = self._make_path_cb(job)
        rc, se = run_sub(
            [YTDLP, "--skip-download", "--write-thumbnail",
             "--convert-thumbnails", "jpg",
             "-o", self._tpl(job, "_thumb")]
            + self._base(job) + [job.url],
            on_stdout=pt, on_stderr=pt, job_ref=job,
        )
        if rc != 0 and not job.done and not job.paused and not job.stopped:
            raise RuntimeError(_parse_ytdlp_error(se) or f"yt-dlp exit {rc}")

    def _do_subs(self, job: Job, cb: ProgressCb) -> None:
        cb({"type": "progress", "key": job.key,
            "pct": 0.3, "status": "Fetching subtitles..."})
        pt = self._make_path_cb(job)
        base = ([YTDLP, "--skip-download", "--write-subs", "--write-auto-subs",
                 "--convert-subs", "srt", "-o", self._tpl(job)]
                + self._base(job) + [job.url])
        lang  = str(job.cfg.get("sub_lang", "en") or "en").strip().lower()
        order = [lang] if lang in ("all", "auto") else [lang, "en", "auto"]
        seen  = []

        for i, lg in enumerate(order):
            if lg in seen:
                continue
            seen.append(lg)
            if i > 0:
                cb({"type": "progress", "key": job.key,
                    "pct": job.last_pct, "status": f"Subtitle fallback → {lg}"})
            cmd = list(base)
            if lg not in ("all", "auto"):
                cmd.insert(3, lg)
                cmd.insert(3, "--sub-lang")
            rc, se = run_sub(cmd, on_stdout=pt, on_stderr=pt, job_ref=job)
            if rc == 0 and job.out_path and os.path.isfile(job.out_path):
                return

        if not job.done and not job.paused and not job.stopped:
            job.cfg["_subs_unavailable"] = True
            cb({"type": "progress", "key": job.key,
                "pct": job.last_pct,
                "status": "No subtitles available for this video"})

    def _do_file(self, job: Job, cb: ProgressCb) -> None:
        cb({"type": "progress", "key": job.key,
            "pct": 0.1, "status": "Downloading file..."})
        ol = self._make_updater(job, cb)
        pt = self._make_path_cb(job)

        def line_cb(l):
            ol(l)
            pt(l)

        args = ([YTDLP, "-o", self._tpl(job, "_file"), "--no-playlist"]
                + self._base(job) + [job.url])
        rc, se = run_sub(args, on_stdout=line_cb, on_stderr=line_cb, job_ref=job)
        if rc != 0 and not job.done and not job.paused and not job.stopped:
            raise RuntimeError(_parse_ytdlp_error(se) or f"yt-dlp file exit {rc}")

    # ── Utilities ─────────────────────────────────────────────────────────────

    def _has_disk(self, folder: str, min_mb: int = 150) -> bool:
        try:
            return shutil.disk_usage(folder).free >= (min_mb * 1024 * 1024)
        except Exception:
            return True

    def _classify(self, msg: str) -> str:
        m = (msg or "").lower()
        if "stall" in m or "timeout" in m:            return "STALL_TIMEOUT"
        if "429" in m or "rate limit" in m:           return "RATE_LIMIT"
        if "http error 403" in m or "403" in m:       return "HTTP_403"
        if "geo-restricted" in m:                     return "GEO_BLOCK"
        if "sign in" in m or "login" in m:            return "LOGIN_REQUIRED"
        if "captcha" in m or "bot" in m:              return "BOT_CHALLENGE"
        if "ssl" in m or "tls" in m:                  return "SSL_TLS"
        if "dns" in m or "name resolution" in m:      return "DNS_RESOLVE"
        if "path too long" in m:                      return "PATH_TOO_LONG"
        if "jsondecodeerror" in m:                    return "JSON_PARSE"
        if "no space left" in m:                      return "DISK_IO"
        if "permission" in m or "access denied" in m: return "PERMISSION"
        if "unsupported url" in m:                    return "UNSUPPORTED"
        return "UNKNOWN"

    def _persist(self, job: Job, note: str) -> None:
        try:
            with self._resume_lock:
                self._resume_map[job.resume_id] = {
                    "key":      job.key,
                    "url":      job.url,
                    "task":     job.task,
                    "title":    job.title,
                    "out_path": job.out_path,
                    "last_pct": job.last_pct,
                    "status":   job.status,
                    "note":     note,
                    "ts":       time.time(),
                }
                save_resume_map(self._resume_map)
        except Exception:
            pass
